/**
 * Lo que pasó en la calle (SPEC-CALLE-002 D13, PQ4, PQ5, PD12): el resumen por preventista del
 * panel y la lista "Visitas del día". La cantidad de consultas no depende de los clientes que haya.
 */
import type { MotivoSinPedido, Prisma, ResultadoVisita } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { METROS_LEJOS, estaLejos } from "@/lib/calle/distancia";
import { linksDeFotos } from "@/lib/calle/foto";
import { redondear2 } from "@/lib/marketplace/importes";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { fechaDbAString, fechaStringADb } from "@/lib/utils/rangoFechas";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario, type Preventista } from "./preventistas";

/** Pedidos que no suman en el panel. */
export const ESTADOS_QUE_NO_SUMAN = ["CANCELADO", "RECHAZADO", "ANULADO"] as const;
/** Visitas seguidas sin pedido a partir de las que un cliente se marca. */
export const VISITAS_SIN_PEDIDO = 3;

/** Clientes cuyas últimas 3 visitas terminaron sin pedido, con la fecha de la última. */
function sinPedidoEnSusUltimasVisitas(tenantId: bigint) {
  return prisma.$queryRaw<{ PersonaClienteId: bigint; Ultima: Date }[]>`
    SELECT "PersonaClienteId", MAX("Fecha") AS "Ultima"
    FROM (
      SELECT "PersonaClienteId", "Fecha", "Resultado",
        ROW_NUMBER() OVER (PARTITION BY "PersonaClienteId" ORDER BY "FechaHora" DESC, "Id" DESC) AS n
      FROM "Visita"
      WHERE "TenantId" = ${tenantId}
    ) ultimas
    WHERE n <= ${VISITAS_SIN_PEDIDO}
    GROUP BY "PersonaClienteId"
    HAVING COUNT(*) = ${VISITAS_SIN_PEDIDO} AND BOOL_AND("Resultado" <> 'CON_PEDIDO')`;
}

/**
 * Actividad de cada preventista entre dos días (incluidos). `previstos` son los clientes que
 * tocaban ese día según la cartera actual, por preventista: solo se piden para un día (PQ5).
 */
export async function actividadPreventa(p: {
  tenantId: bigint;
  /** "AAAA-MM-DD", los dos incluidos */
  desde: string;
  hasta: string;
  /** Los mismos días, como instantes */
  rango: { desde: Date; hasta: Date };
  preventistas: Preventista[];
  previstos: Map<number, number[]> | null;
}) {
  const { tenantId, previstos } = p;
  const enElPeriodo = {
    TenantId: tenantId,
    Fecha: { gte: fechaStringADb(p.desde), lte: fechaStringADb(p.hasta) },
  } satisfies Prisma.VisitaWhereInput;

  const [visitas, lejos, pedidos, visitados, sinPedido] = await Promise.all([
    prisma.visita.groupBy({
      by: ["PreventistaUsuarioId", "Resultado", "MotivoSinPedido"],
      where: enElPeriodo,
      _count: { _all: true },
    }),
    prisma.visita.groupBy({
      by: ["PreventistaUsuarioId"],
      where: { ...enElPeriodo, DistanciaMetros: { gt: METROS_LEJOS } },
      _count: { _all: true },
    }),
    prisma.pedidoB2B.groupBy({
      by: ["PreventistaUsuarioId", "Origen", "CondicionPago"],
      where: {
        ProveedorTenantId: tenantId,
        PreventistaUsuarioId: { not: null },
        FechaCreacion: { gte: p.rango.desde, lt: p.rango.hasta },
        Estado: { notIn: [...ESTADOS_QUE_NO_SUMAN] },
      },
      _count: { _all: true },
      _sum: { Total: true },
    }),
    previstos
      ? prisma.visita.findMany({ where: enElPeriodo, select: { PersonaClienteId: true } })
      : [],
    sinPedidoEnSusUltimasVisitas(tenantId),
  ]);

  // Quien trabajó en el período y ya no es preventista también aparece
  const conocidos = new Set(p.preventistas.map((x) => x.id));
  const faltan = new Set(
    [...visitas, ...pedidos]
      .map((x) => Number(x.PreventistaUsuarioId))
      .filter((id) => !conocidos.has(id)),
  );
  const otros = faltan.size
    ? await prisma.usuario.findMany({
        where: { TenantId: tenantId, Id: { in: [...faltan].map(BigInt) } },
        select: SELECT_NOMBRE_USUARIO,
      })
    : [];
  const visitadosEseDia = new Set(visitados.map((v) => Number(v.PersonaClienteId)));

  const preventistas = [
    ...p.preventistas,
    ...otros.map((u) => ({ id: Number(u.Id), nombre: nombreDeUsuario(u) })),
  ].map(({ id, nombre }) => {
    const resultados: Record<ResultadoVisita, number> = {
      CON_PEDIDO: 0,
      SIN_PEDIDO: 0,
      CERRADO: 0,
      NO_ATENDIO: 0,
    };
    const motivos: Partial<Record<MotivoSinPedido, number>> = {};
    let total = 0;
    for (const v of visitas) {
      if (Number(v.PreventistaUsuarioId) !== id) continue;
      const cantidad = v._count._all;
      total += cantidad;
      resultados[v.Resultado] += cantidad;
      if (v.MotivoSinPedido) {
        motivos[v.MotivoSinPedido] = (motivos[v.MotivoSinPedido] ?? 0) + cantidad;
      }
    }
    const suyos = previstos?.get(id) ?? [];
    const suyosDe = (elegir: (x: (typeof pedidos)[number]) => boolean) => {
      const grupos = pedidos.filter((x) => Number(x.PreventistaUsuarioId) === id && elegir(x));
      return {
        cantidad: grupos.reduce((s, x) => s + x._count._all, 0),
        monto: redondear2(grupos.reduce((s, x) => s + Number(x._sum.Total ?? 0), 0)),
      };
    };
    const tomados = suyosDe((x) => x.Origen !== "AUTOVENTA");
    return {
      id,
      nombre,
      visitas: total,
      resultados,
      motivos,
      lejos: lejos.find((x) => Number(x.PreventistaUsuarioId) === id)?._count._all ?? 0,
      pedidosTomados: tomados.cantidad,
      montoTomado: tomados.monto,
      /** Lo vendido desde el vehículo va aparte: no son pedidos tomados (SPEC-CALLE-004 D11) */
      autoventas: {
        contado: suyosDe((x) => x.Origen === "AUTOVENTA" && x.CondicionPago !== "CTA_CTE"),
        ctaCte: suyosDe((x) => x.Origen === "AUTOVENTA" && x.CondicionPago === "CTA_CTE"),
      },
      /** `null` en semana y mes */
      previstos: previstos ? suyos.length : null,
      visitados: previstos ? suyos.filter((c) => visitadosEseDia.has(c)).length : null,
    };
  });

  return {
    preventistas,
    /** Previstos del día sin visita; `null` en semana y mes */
    noVisitados: previstos
      ? [...previstos.values()].flat().filter((c) => !visitadosEseDia.has(c))
      : null,
    sinPedido: new Map(
      sinPedido.map((x) => [Number(x.PersonaClienteId), fechaDbAString(x.Ultima)]),
    ),
  };
}

/** "Visitas del día": lo que registró cada preventista, de la última a la primera. */
export async function visitasDelDia(
  tenantId: bigint,
  f: { fecha: string; preventistaId?: number; page: number; limit: number },
) {
  const where = {
    TenantId: tenantId,
    Fecha: fechaStringADb(f.fecha),
    ...(f.preventistaId !== undefined && { PreventistaUsuarioId: BigInt(f.preventistaId) }),
  } satisfies Prisma.VisitaWhereInput;
  const [total, visitas] = await Promise.all([
    prisma.visita.count({ where }),
    prisma.visita.findMany({
      where,
      orderBy: [{ FechaHora: "desc" }, { Id: "desc" }],
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: {
        Id: true,
        FechaHora: true,
        Resultado: true,
        MotivoSinPedido: true,
        Notas: true,
        FotoPath: true,
        DistanciaMetros: true,
        FueraDeRuta: true,
        PedidoId: true,
        PersonaClienteId: true,
        PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
        Preventista: { select: SELECT_NOMBRE_USUARIO },
      },
    }),
  ]);
  const idsPedidos = visitas.flatMap((v) => (v.PedidoId === null ? [] : [v.PedidoId]));
  const [fotos, pedidos] = await Promise.all([
    linksDeFotos(
      tenantId,
      visitas.flatMap((v) => (v.FotoPath ? [v.FotoPath] : [])),
    ),
    idsPedidos.length
      ? prisma.pedidoB2B.findMany({
          where: { ProveedorTenantId: tenantId, Id: { in: idsPedidos } },
          select: { Id: true, NumeroPedido: true },
        })
      : [],
  ]);
  const numeros = new Map(pedidos.map((x) => [x.Id, formatearNumeroPedido(x.NumeroPedido)]));

  return {
    total,
    filas: visitas.map((v) => {
      const numero = v.PedidoId === null ? undefined : numeros.get(v.PedidoId);
      return {
        id: Number(v.Id),
        fechaHora: v.FechaHora,
        cliente: {
          id: Number(v.PersonaClienteId),
          nombre: nombreCliente(v.PersonaCliente.Persona),
        },
        preventista: nombreDeUsuario(v.Preventista),
        resultado: v.Resultado,
        motivo: v.MotivoSinPedido,
        notas: v.Notas,
        /** Link que vence; `null` sin foto o si no se pudo firmar */
        foto: v.FotoPath ? (fotos.get(v.FotoPath) ?? null) : null,
        distanciaMetros: v.DistanciaMetros,
        lejos: estaLejos(v.DistanciaMetros),
        fueraDeRuta: v.FueraDeRuta,
        pedido: numero ? { id: Number(v.PedidoId), numeroTexto: numero } : null,
      };
    }),
  };
}

export type VisitaDelDia = Awaited<ReturnType<typeof visitasDelDia>>["filas"][number];
