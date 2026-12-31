/**
 * Lo de las cargas en el panel de preventa (SPEC-CALLE-002 D13, D15, D16, D17): las abiertas con su
 * antigüedad, lo que faltó en las vueltas del período, lo entregado sin facturar y los papeles que
 * hay que llevar.
 */
import prisma from "@/DB/prisma";
import { quedaEnCarga } from "@/lib/calle/loQueLleva";
import { redondear2 } from "@/lib/marketplace/importes";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "./preventistas";

/** Filas de cada lista; el total va aparte. */
const MAX_FILAS = 50;

const SELECT_ENTREGADO = {
  Id: true,
  NumeroPedido: true,
  FechaEntregaCalle: true,
  EntregadoPorUsuarioId: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  RemitoEntrega: { select: { Total: true } },
} as const;

export async function cargasDelPanel(p: { tenantId: bigint; rango: { desde: Date; hasta: Date } }) {
  const entregados = { ProveedorTenantId: p.tenantId, EntregadoEnCalle: true };
  const sinFacturar = { ...entregados, Estado: "PENDIENTE" as const };
  const conPapeles = { ...entregados, PapelesPendientes: true };
  const lista = {
    orderBy: { FechaEntregaCalle: "asc" as const },
    take: MAX_FILAS,
    select: SELECT_ENTREGADO,
  };

  const [vendido, abiertas, faltantes, sinFactura, totalSinFactura, papeles, totalPapeles] = await Promise.all([
    prisma.pedidoB2B.groupBy({
      by: ["CargaPreventistaId"],
      where: { ...entregados, Origen: "AUTOVENTA", CargaPreventista: { Estado: "ABIERTA" } },
      _sum: { Total: true },
    }),
    prisma.cargaPreventista.findMany({
      where: { TenantId: p.tenantId, Estado: "ABIERTA" },
      orderBy: { FechaSalida: "asc" },
      select: {
        Id: true,
        Numero: true,
        FechaSalida: true,
        Preventista: { select: SELECT_NOMBRE_USUARIO },
        Renglones: { select: { CantidadSalida: true, CantidadEntregada: true } },
      },
    }),
    prisma.cargaPreventistaRenglon.findMany({
      where: {
        CantidadFaltante: { gt: 0 },
        Carga: { TenantId: p.tenantId, FechaVuelta: { gte: p.rango.desde, lt: p.rango.hasta } },
      },
      orderBy: { Id: "desc" },
      select: {
        CantidadFaltante: true,
        CostoUnitario: true,
        Articulo: { select: { Descripcion: true } },
        Carga: { select: { Id: true, Numero: true, Preventista: { select: SELECT_NOMBRE_USUARIO } } },
      },
    }),
    prisma.pedidoB2B.findMany({ where: sinFacturar, ...lista }),
    prisma.pedidoB2B.count({ where: sinFacturar }),
    prisma.pedidoB2B.findMany({ where: conPapeles, ...lista }),
    prisma.pedidoB2B.count({ where: conPapeles }),
  ]);

  const ids = [...new Set([...sinFactura, ...papeles].flatMap((x) => x.EntregadoPorUsuarioId ?? []))];
  const usuarios = ids.length
    ? await prisma.usuario.findMany({
        where: { TenantId: p.tenantId, Id: { in: ids } },
        select: SELECT_NOMBRE_USUARIO,
      })
    : [];
  const nombres = new Map(usuarios.map((u) => [u.Id, nombreDeUsuario(u)]));
  const pedidoDe = (x: (typeof sinFactura)[number]) => ({
    id: Number(x.Id),
    numeroTexto: formatearNumeroPedido(x.NumeroPedido),
    cliente: nombreCliente(x.PersonaCliente.Persona),
    preventista: (x.EntregadoPorUsuarioId && nombres.get(x.EntregadoPorUsuarioId)) || "Preventista",
    fecha: x.FechaEntregaCalle,
    total: Number(x.RemitoEntrega?.Total ?? 0),
  });

  const detalleFaltantes = faltantes.map((f) => ({
    cargaId: Number(f.Carga.Id),
    cargaNumero: f.Carga.Numero,
    preventista: nombreDeUsuario(f.Carga.Preventista),
    descripcion: f.Articulo.Descripcion,
    cantidad: Number(f.CantidadFaltante),
    costo: redondear2(Number(f.CantidadFaltante) * Number(f.CostoUnitario ?? 0)),
  }));
  const sumar = (cantidades: number[]) => redondearCantidad(cantidades.reduce((s, n) => s + n, 0));

  return {
    abiertas: abiertas.map((c) => ({
      id: Number(c.Id),
      numero: c.Numero,
      preventista: nombreDeUsuario(c.Preventista),
      fechaSalida: c.FechaSalida,
      /** Unidades */
      salio: sumar(c.Renglones.map((r) => Number(r.CantidadSalida))),
      entregado: sumar(c.Renglones.map((r) => Number(r.CantidadEntregada))),
      queda: sumar(c.Renglones.map(quedaEnCarga)),
      /** Lo vendido por autoventa, en pesos (SPEC-CALLE-004 D11) */
      vendido: Number(vendido.find((v) => v.CargaPreventistaId === c.Id)?._sum.Total ?? 0),
    })),
    faltantes: {
      total: detalleFaltantes.length,
      costo: redondear2(detalleFaltantes.reduce((s, f) => s + f.costo, 0)),
      data: detalleFaltantes.slice(0, MAX_FILAS),
    },
    sinFacturar: { total: totalSinFactura, data: sinFactura.map(pedidoDe) },
    papeles: { total: totalPapeles, data: papeles.map(pedidoDe) },
  };
}

export type CargasDelPanel = Awaited<ReturnType<typeof cargasDelPanel>>;
