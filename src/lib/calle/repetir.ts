/**
 * "Repetir último pedido" (SPEC-CALLE-002 D8, PD8): lo que llevó el cliente en su último pedido
 * facturado, con los precios de hoy. Lo inactivo o sin stock vuelve marcado, sin frenar el resto.
 */
import prisma from "@/DB/prisma";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { articulosParaPedido, contextoDelCliente } from "./articulos";
import type { ContextoCalle } from "./contexto";

export async function repetirUltimoPedido(ctx: ContextoCalle, clienteId: number) {
  const contexto = await contextoDelCliente(ctx, clienteId);
  const pedido = await prisma.pedidoB2B.findFirst({
    where: {
      ProveedorTenantId: ctx.tenantId,
      PersonaClienteId: BigInt(clienteId),
      ComprobanteVentaId: { not: null },
      Estado: { not: "ANULADO" },
    },
    orderBy: [{ FechaFacturacion: "desc" }, { Id: "desc" }],
    select: {
      NumeroPedido: true,
      FechaCreacion: true,
      Detalles: {
        orderBy: { Id: "asc" },
        select: {
          ArticuloId: true,
          DescripcionSnapshot: true,
          CantidadPedida: true,
          CantidadFacturada: true,
          AgregadoAlFacturar: true,
        },
      },
    },
  });
  if (!pedido) return { pedido: null, articulos: [], exactoId: null };

  // Un artículo puede estar en dos renglones (con y sin promoción)
  const cantidades = new Map<number, number>();
  const descripciones = new Map<number, string>();
  for (const d of pedido.Detalles) {
    const id = Number(d.ArticuloId);
    const cantidad = Number(d.AgregadoAlFacturar ? d.CantidadFacturada : d.CantidadPedida);
    if (!(cantidad > 0)) continue;
    cantidades.set(id, (cantidades.get(id) ?? 0) + cantidad);
    descripciones.set(id, d.DescripcionSnapshot);
  }
  const articulos = await articulosParaPedido(
    ctx,
    contexto,
    [...cantidades].map(([articuloId, c]) => ({ articuloId, cantidad: Math.max(Math.round(c), 1) })),
  );
  return {
    pedido: {
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      fecha: pedido.FechaCreacion,
    },
    articulos: articulos.map((a) => {
      if (a.sePuedeVender || a.codigo !== null) return a;
      // Dado de baja: el núcleo ya no lo nombra, pero el pedido viejo sí
      const descripcion = descripciones.get(a.id) ?? a.descripcion;
      return { ...a, descripcion, problema: a.problema?.replace(/^El artículo /, `${descripcion} `) ?? null };
    }),
    exactoId: null,
  };
}
