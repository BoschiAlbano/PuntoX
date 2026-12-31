/**
 * Panel de preventa (SPEC-CALLE-001 D11, R7, C4, C8; SPEC-CALLE-002 D13). Una consulta por dato para toda la cartera
 * y después se agrupa: la cantidad de consultas no depende de cuántos clientes haya.
 *
 * "Vendido a su cartera" es todo lo que compraron sus clientes de hoy, también en el local. No es
 * lo que vendió el preventista: eso está en `actividad` (visitas y pedidos que tomó).
 */
import prisma from "@/DB/prisma";
import { plataEnLaCalle } from "@/lib/calle/resumen";
import { ventasPorCliente } from "@/lib/analiticas/ventas";
import { estadoDeClientes } from "@/lib/cuentaCorriente";
import {
  fechaArgentina,
  fechaDbAString,
  parseFechaDesde,
  rangoDiaArgentina,
  rangoMesArgentina,
  sumarDias,
} from "@/lib/utils/rangoFechas";
import type { PeriodoPanel } from "@/lib/validations/preventa.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { altasSinRevisar } from "./altas";
import { cargasDelPanel } from "./cargasPanel";
import { clientesDeCartera } from "./cartera";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario, preventistasDelComercio } from "./preventistas";
import { diaDeSemana, tocaVisita } from "./ruta";
import { ESTADOS_QUE_NO_SUMAN, actividadPreventa } from "./visitas";

/** Un cliente "sin compras" lleva más de estos días sin comprar. */
export const DIAS_SIN_COMPRAS = 30;
/** Filas de cada tabla del panel; el total va aparte. */
export const MAX_FILAS_PANEL = 100;

/** Hoy, la semana (desde el lunes) o el mes en curso, en hora Argentina. */
export function rangoDelPeriodo(periodo: PeriodoPanel, ahora: Date) {
  const hoy = rangoDiaArgentina(ahora);
  if (periodo === "mes") return { desde: rangoMesArgentina(ahora).desde, hasta: hoy.hasta };
  if (periodo === "semana") {
    const lunes = sumarDias(hoy.fecha, 1 - diaDeSemana(hoy.fecha));
    return { desde: parseFechaDesde(lunes), hasta: hoy.hasta };
  }
  return { desde: hoy.desde, hasta: hoy.hasta };
}

const centavos = (v: number) => Math.round(v * 100) / 100;

export async function panelPreventa(params: {
  tenantId: bigint;
  periodo: PeriodoPanel;
  /** Un día pasado en vez del período: "AAAA-MM-DD" */
  fecha?: string;
  /** Solo las tablas de clientes; las tarjetas son siempre de todos. */
  preventistaId?: number;
  ahora?: Date;
}) {
  const { tenantId, periodo } = params;
  const ahora = params.ahora ?? new Date();
  const hoy = fechaArgentina(ahora);
  const rango = params.fecha
    ? { desde: parseFechaDesde(params.fecha), hasta: parseFechaDesde(sumarDias(params.fecha, 1)) }
    : rangoDelPeriodo(periodo, ahora);
  const dia = params.fecha ?? hoy;

  const [preventistas, cartera, clientesTotales, ventas, historial, pedidos] = await Promise.all([
    preventistasDelComercio(prisma, tenantId),
    prisma.carteraCliente.findMany({
      where: {
        TenantId: tenantId,
        PersonaCliente: { Persona: clientesDeCartera(tenantId) },
      },
      select: {
        PersonaClienteId: true,
        DiasVisita: true,
        FrecuenciaSemanas: true,
        FechaReferencia: true,
        Preventista: { select: SELECT_NOMBRE_USUARIO },
        PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
      },
    }),
    prisma.persona.count({ where: clientesDeCartera(tenantId) }),
    ventasPorCliente({ tenantId, ...rango }),
    ventasPorCliente({ tenantId }),
    prisma.pedidoB2B.groupBy({
      by: ["PersonaClienteId"],
      where: {
        ProveedorTenantId: tenantId,
        FechaCreacion: { gte: rango.desde, lt: rango.hasta },
        Estado: { notIn: [...ESTADOS_QUE_NO_SUMAN] },
      },
      _count: { _all: true },
    }),
  ]);
  const estados = await estadoDeClientes(
    prisma,
    tenantId,
    cartera.map((c) => c.PersonaClienteId),
    hoy,
  );

  const vendidoA = new Map(ventas.map((v) => [v.clienteId, v.vendido]));
  const ultimaVentaA = new Map(historial.map((v) => [v.clienteId, v.ultimaVenta]));
  const pedidosDe = new Map(pedidos.map((p) => [Number(p.PersonaClienteId), p._count._all]));
  const vigentes = new Set(preventistas.map((p) => p.id));
  const limite = sumarDias(hoy, -DIAS_SIN_COMPRAS);

  const clientes = cartera.map((c) => {
    const id = Number(c.PersonaClienteId);
    const estado = estados.get(c.PersonaClienteId.toString());
    const ultima = ultimaVentaA.get(id) ?? null;
    const ultimaCompra = ultima ? fechaArgentina(ultima) : null;
    const toca = (fecha: string) =>
      tocaVisita(
        {
          diasVisita: c.DiasVisita,
          frecuenciaSemanas: c.FrecuenciaSemanas,
          fechaReferencia: fechaDbAString(c.FechaReferencia),
        },
        fecha,
      );
    return {
      id,
      nombre: nombreCliente(c.PersonaCliente.Persona),
      preventista: c.Preventista && {
        id: Number(c.Preventista.Id),
        nombre: nombreDeUsuario(c.Preventista),
      },
      visitaHoy: toca(hoy),
      previsto: toca(dia),
      vendido: vendidoA.get(id) ?? 0,
      pedidos: pedidosDe.get(id) ?? 0,
      vencido: estado?.vencido ?? 0,
      diasAtraso: estado?.diasAtraso ?? 0,
      ultimaCompra,
      sinCompras: ultimaCompra === null || ultimaCompra < limite,
    };
  });
  type Cliente = (typeof clientes)[number];

  const porPreventista = new Map<number, Cliente[]>();
  for (const c of clientes) {
    if (!c.preventista) continue;
    const lista = porPreventista.get(c.preventista.id);
    if (lista) lista.push(c);
    else porPreventista.set(c.preventista.id, [c]);
  }
  const sumar = (lista: Cliente[], de: (c: Cliente) => number) =>
    centavos(lista.reduce((total, c) => total + de(c), 0));

  const [altasNuevas, calle, cargas] = await Promise.all([
    prisma.carteraCliente.count({ where: altasSinRevisar(tenantId) }),
    plataEnLaCalle({ tenantId, rango, mes: rangoMesArgentina(ahora) }),
    cargasDelPanel({ tenantId, rango }),
  ]);
  const actividad = await actividadPreventa({
    tenantId,
    desde: periodo === "hoy" ? dia : fechaArgentina(rango.desde),
    hasta: dia,
    rango,
    preventistas,
    previstos:
      periodo === "hoy"
        ? new Map(
            [...porPreventista].map(([id, suyos]) => [
              id,
              suyos.filter((c) => c.previsto).map((c) => c.id),
            ]),
          )
        : null,
  });

  const deLaTabla = clientes.filter(
    (c) => params.preventistaId === undefined || c.preventista?.id === params.preventistaId,
  );
  const conDeuda = deLaTabla.filter((c) => c.vencido > 0).sort((a, b) => b.vencido - a.vencido);
  const sinCompras = deLaTabla
    .filter((c) => c.sinCompras)
    // Primero los que nunca compraron, después los que hace más que no compran
    .sort((a, b) => (a.ultimaCompra ?? "").localeCompare(b.ultimaCompra ?? ""));
  const nombres = (c: Cliente) => ({
    id: c.id,
    nombre: c.nombre,
    preventista: c.preventista?.nombre ?? null,
  });

  const noVisitados =
    actividad.noVisitados && deLaTabla.filter((c) => actividad.noVisitados!.includes(c.id));
  const sinPedido = deLaTabla
    .filter((c) => actividad.sinPedido.has(c.id))
    .map((c) => ({ ...nombres(c), ultimaVisita: actividad.sinPedido.get(c.id)! }))
    .sort((a, b) => a.ultimaVisita.localeCompare(b.ultimaVisita));

  return {
    periodo,
    fecha: hoy,
    /** Cobros, gastos y rendiciones de cada persona (SPEC-CALLE-003 D13) */
    calle,
    /** Mercadería en la calle, faltantes, entregado sin facturar y papeles (SPEC-CALLE-002) */
    cargas,
    /** Lo que pasó en la calle en el período, o en `dia` si es uno solo (SPEC-CALLE-002 D13) */
    actividad: {
      dia: periodo === "hoy" ? dia : null,
      preventistas: actividad.preventistas,
      /** `null` en semana y mes: se calculan con la cartera actual (PQ5) */
      noVisitados: noVisitados && {
        total: noVisitados.length,
        data: noVisitados.slice(0, MAX_FILAS_PANEL).map(nombres),
      },
      sinPedido: { total: sinPedido.length, data: sinPedido.slice(0, MAX_FILAS_PANEL) },
    },
    preventistas: preventistas.map((p) => {
      const suyos = porPreventista.get(p.id) ?? [];
      const deudores = suyos.filter((c) => c.vencido > 0);
      return {
        ...p,
        clientes: suyos.length,
        visitasHoy: suyos.filter((c) => c.visitaHoy).length,
        pedidos: sumar(suyos, (c) => c.pedidos),
        vendido: sumar(suyos, (c) => c.vendido),
        conDeudaVencida: deudores.length,
        deudaVencida: sumar(deudores, (c) => c.vencido),
        sinCompras: suyos.filter((c) => c.sinCompras).length,
      };
    }),
    avisos: {
      /** Clientes nuevos de la calle sin revisar (SPEC-CALLE-004 D5) */
      altasNuevas,
      /** Clientes que nunca se sumaron a la cartera. */
      sinCartera: Math.max(0, clientesTotales - clientes.length),
      /** En la cartera, pero sin preventista: el suyo se borró o nunca se eligió. */
      sinPreventista: clientes.filter((c) => !c.preventista).length,
      /** Con alguien bloqueado, dado de baja o que perdió el permiso. */
      yaNoSonPreventistas: [...porPreventista]
        .filter(([id]) => !vigentes.has(id))
        .map(([id, lista]) => ({
          id,
          nombre: lista[0].preventista!.nombre,
          clientes: lista.length,
        })),
    },
    deudaVencida: {
      total: conDeuda.length,
      data: conDeuda
        .slice(0, MAX_FILAS_PANEL)
        .map((c) => ({ ...nombres(c), vencido: c.vencido, diasAtraso: c.diasAtraso })),
    },
    sinCompras: {
      total: sinCompras.length,
      data: sinCompras
        .slice(0, MAX_FILAS_PANEL)
        .map((c) => ({ ...nombres(c), ultimaCompra: c.ultimaCompra })),
    },
  };
}

export type PanelPreventa = Awaited<ReturnType<typeof panelPreventa>>;
