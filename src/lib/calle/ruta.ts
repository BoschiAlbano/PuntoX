/**
 * La ruta de hoy con lo que ya pasó en cada cliente, y la búsqueda en toda la cartera
 * (SPEC-CALLE-002 D2, D3, D12). La cantidad de consultas no depende de los clientes que haya.
 */
import type { Prisma, ResultadoVisita } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente";
import { textoEstado } from "@/lib/pedidos/estado";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { leerRuta, listarCartera } from "@/lib/preventa/cartera";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import type { ContextoCalle } from "./contexto";

type Db = Prisma.TransactionClient;

/** Cómo está hoy cada cliente de la ruta: el resultado de su visita, o todavía sin visitar. */
export type EstadoEnRuta = "POR_VISITAR" | ResultadoVisita;

export interface PedidoPrevio {
  id: number;
  numeroTexto: string;
  estado: string;
  estadoTexto: string;
  total: number;
  fecha: Date;
}

/**
 * D12: pedidos que la tienda mandó sola por el Marketplace desde la última visita y todavía no se
 * facturaron, por cliente. La visita de hoy no cuenta como "última": si no, el pedido previo
 * desaparecería apenas se registra la visita y no se le podría agregar nada.
 */
export async function pedidosPreviosDe(
  db: Db,
  tenantId: bigint,
  clienteIds: bigint[],
  hoy: string,
): Promise<Map<number, PedidoPrevio[]>> {
  const porCliente = new Map<number, PedidoPrevio[]>();
  if (clienteIds.length === 0) return porCliente;
  const [pedidos, visitas] = await Promise.all([
    db.pedidoB2B.findMany({
      where: {
        ProveedorTenantId: tenantId,
        PersonaClienteId: { in: clienteIds },
        Origen: "MARKETPLACE",
        Estado: { in: ["EN_REVISION", "PENDIENTE"] },
        ComprobanteVentaId: null,
        // A lo ya entregado no se le agrega nada (D9)
        EntregadoEnCalle: false,
      },
      orderBy: { Id: "desc" },
      select: {
        Id: true,
        PersonaClienteId: true,
        NumeroPedido: true,
        Estado: true,
        Total: true,
        FechaCreacion: true,
      },
    }),
    db.visita.groupBy({
      by: ["PersonaClienteId"],
      where: {
        TenantId: tenantId,
        PersonaClienteId: { in: clienteIds },
        Fecha: { lt: fechaStringADb(hoy) },
      },
      _max: { FechaHora: true },
    }),
  ]);
  const ultima = new Map(visitas.map((v) => [v.PersonaClienteId, v._max.FechaHora]));
  for (const p of pedidos) {
    const visita = ultima.get(p.PersonaClienteId);
    if (visita && p.FechaCreacion <= visita) continue;
    const lista = porCliente.get(Number(p.PersonaClienteId)) ?? [];
    lista.push({
      id: Number(p.Id),
      numeroTexto: formatearNumeroPedido(p.NumeroPedido),
      estado: p.Estado,
      estadoTexto: textoEstado(p.Estado),
      total: Number(p.Total),
      fecha: p.FechaCreacion,
    });
    porCliente.set(Number(p.PersonaClienteId), lista);
  }
  return porCliente;
}

/** Las visitas que el preventista ya registró hoy. */
const visitasDeHoy = (ctx: ContextoCalle, hoy: string) =>
  prisma.visita.findMany({
    where: {
      TenantId: ctx.tenantId,
      PreventistaUsuarioId: ctx.usuarioId,
      Fecha: fechaStringADb(hoy),
    },
    orderBy: { FechaHora: "asc" },
    select: {
      PersonaClienteId: true,
      Resultado: true,
      PersonaCliente: {
        select: { Persona: { select: { Nombre: true, Apellido: true, Direccion: true } } },
      },
    },
  });

/** La ruta de hoy, en orden, con su avance; aparte, lo que visitó fuera de ruta. */
export async function rutaDeHoy(ctx: ContextoCalle) {
  const hoy = hoyArgentina();
  const [ruta, visitas] = await Promise.all([
    leerRuta(ctx.tenantId, Number(ctx.usuarioId), hoy),
    visitasDeHoy(ctx, hoy),
  ]);
  const ids = ruta.clientes.map((c) => BigInt(c.id));
  const [estados, previos] = await Promise.all([
    estadoDeClientes(prisma, ctx.tenantId, ids, hoy),
    pedidosPreviosDe(prisma, ctx.tenantId, ids, hoy),
  ]);
  const resultado = new Map(visitas.map((v) => [Number(v.PersonaClienteId), v.Resultado]));

  const clientes = ruta.clientes.map((c) => ({
    id: c.id,
    nombre: c.nombre,
    direccion: c.direccion,
    localidad: c.localidad.nombre,
    horarioAtencion: c.horarioAtencion,
    linkMaps: c.linkMaps,
    estado: (resultado.get(c.id) ?? "POR_VISITAR") as EstadoEnRuta,
    pedidoPrevio: previos.has(c.id),
    vencido: estados.get(String(c.id))?.vencido ?? 0,
  }));
  const enRuta = new Set(clientes.map((c) => c.id));
  return {
    fecha: hoy,
    preventista: ruta.preventista.nombre,
    deposito: ctx.deposito.nombre,
    clientesEnCartera: ruta.clientesEnCartera,
    visitados: clientes.filter((c) => c.estado !== "POR_VISITAR").length,
    total: clientes.length,
    clientes,
    fueraDeRuta: visitas
      .filter((v) => !enRuta.has(Number(v.PersonaClienteId)))
      .map((v) => ({
        id: Number(v.PersonaClienteId),
        nombre: nombreCliente(v.PersonaCliente.Persona),
        direccion: v.PersonaCliente.Persona.Direccion,
        estado: v.Resultado as EstadoEnRuta,
      })),
  };
}

export type RutaDeHoy = Awaited<ReturnType<typeof rutaDeHoy>>;

/** Busca en toda la cartera del preventista, y en ninguna otra. */
export async function buscarEnMiCartera(
  ctx: ContextoCalle,
  f: { q?: string; page: number; limit: number },
) {
  const hoy = hoyArgentina();
  const [{ total, filas }, visitas] = await Promise.all([
    listarCartera(ctx.tenantId, { ...f, preventistaId: Number(ctx.usuarioId) }),
    visitasDeHoy(ctx, hoy),
  ]);
  const resultado = new Map(visitas.map((v) => [Number(v.PersonaClienteId), v.Resultado]));
  return {
    total,
    filas: filas.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      direccion: c.direccion,
      localidad: c.localidad.nombre,
      vencido: c.vencido,
      estado: (resultado.get(c.id) ?? "POR_VISITAR") as EstadoEnRuta,
    })),
  };
}

export type ClienteBuscado = Awaited<ReturnType<typeof buscarEnMiCartera>>["filas"][number];
