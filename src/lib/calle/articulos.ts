/**
 * Artículos para el pedido de un cliente, con SU precio, sus promociones y el disponible del
 * depósito (SPEC-CALLE-002 D7). Nunca trae el costo ni la ganancia.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import {
  armarRenglones,
  contextoInterno,
  tramosParaMostrar,
  type ContextoPedido,
  type ModoPedido,
  type RenglonEntrada,
} from "@/lib/pedidos/carrito";
import { clienteDeMiCartera, type ContextoCalle } from "./contexto";

export const MAXIMO_RESULTADOS = 30;
/** `Articulo.Codigo` es un entero de 32 bits. */
const CODIGO_MAXIMO = 2_147_483_647;

/** Cada artículo como lo ve el preventista, para la cantidad pedida. */
export async function articulosParaPedido(
  ctx: Pick<ContextoCalle, "usuarioId">,
  contexto: ContextoPedido,
  renglones: readonly RenglonEntrada[],
  modo: Extract<ModoPedido, "PREVENTISTA" | "AUTOVENTA"> = "PREVENTISTA",
) {
  const armados = await armarRenglones(prisma, {
    contexto,
    renglones,
    modo,
    preventistaUsuarioId: ctx.usuarioId,
  });
  return armados.map((r) => ({
    id: r.articuloId,
    descripcion: r.descripcion,
    codigo: r.articulo?.codigo ?? null,
    foto: r.articulo?.foto ?? null,
    unidad: r.unidad,
    cantidad: r.cantidad,
    cantidadMinima: r.cantidadMinima,
    multiploVenta: r.multiploVenta,
    precioLista: r.precioLista,
    tramos: tramosParaMostrar(r.tramos),
    promocion: r.tramos[0]?.promocion ?? null,
    /** `null`: no controla stock */
    disponible: r.disponible,
    /** Lo que lleva en su carga, además del depósito (PQ1) */
    enTuCarga: r.enCarga,
    permitePedirSinStock: r.permitePedirSinStock,
    /** Por qué no se puede pedir así; `null` si está bien */
    problema: r.error?.texto ?? null,
    sePuedeVender: r.error?.codigo !== "SIN_PRECIO" && r.error?.codigo !== "NO_DISPONIBLE",
  }));
}

export type ArticuloCalle = Awaited<ReturnType<typeof articulosParaPedido>>[number];

export const contextoDelCliente = async (ctx: ContextoCalle, id: number) =>
  contextoInterno(prisma, {
    proveedorTenantId: ctx.tenantId,
    clienteId: await clienteDeMiCartera(prisma, ctx, id),
  });

/** Por descripción, código o código de barras. */
export function filtroDeBusqueda(q: string): Prisma.ArticuloWhereInput[] {
  const codigo = /^\d{1,10}$/.test(q) && Number(q) <= CODIGO_MAXIMO ? Number(q) : null;
  return [
    { Descripcion: { contains: q, mode: "insensitive" } },
    { CodigoBarra: { contains: q, mode: "insensitive" } },
    ...(codigo !== null ? [{ Codigo: codigo }] : []),
  ];
}

/** Busca por descripción, código o código de barras entre lo que se vende por unidad. */
export async function buscarArticulos(ctx: ContextoCalle, clienteId: number, q: string) {
  const contexto = await contextoDelCliente(ctx, clienteId);
  const encontrados = await prisma.articulo.findMany({
    where: {
      TenantId: ctx.tenantId,
      EstaEliminado: false,
      TipoVenta: "UNIDAD",
      EsCombo: false,
      ...(q && { OR: filtroDeBusqueda(q) }),
    },
    orderBy: [{ Descripcion: "asc" }, { Id: "asc" }],
    take: MAXIMO_RESULTADOS,
    select: { Id: true, CodigoBarra: true, Publicacion: { select: { CantidadMinima: true, EstaEliminado: true } } },
  });
  const articulos = await articulosParaPedido(
    ctx,
    contexto,
    encontrados.map((a) => ({
      articuloId: Number(a.Id),
      cantidad: a.Publicacion && !a.Publicacion.EstaEliminado ? a.Publicacion.CantidadMinima : 1,
    })),
  );
  // Un código de barras leído con la cámara se agrega solo si es exactamente ese artículo
  const exacto = encontrados.find((a) => q !== "" && a.CodigoBarra === q);
  return { articulos, exactoId: exacto ? Number(exacto.Id) : null };
}
