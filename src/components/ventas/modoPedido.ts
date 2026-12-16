/**
 * Ayudas del POS en modo pedido (SPEC-PROV-006, PD6): arman el carrito y el
 * cliente a partir de `DatosParaVenta` y dan los textos de la condición.
 */
import type { Cliente } from "@/lib/validations/cliente.schema";
import type { Producto } from "@/lib/validations/producto.schema";
import type {
  CondicionPagoPedido,
  Item,
  PedidoEnVenta,
} from "@/store/ventaStore";
import { disponiblePos } from "@/lib/ventas/disponiblePos";

/** Lo que devuelven `?paraVenta=true` y `caja/pedidos-para-facturar?Id=`. */
export interface DatosParaVentaPos {
  pedido: {
    id: number;
    numero: number;
    numeroTexto: string;
    estado: string;
    facturable: boolean;
    condicionPago: CondicionPagoPedido;
    formaEntrega: string;
    origen: string;
    total: number;
  };
  cliente: {
    id: number;
    nombre: string;
    listaPrecio: { id: number; nombre: string } | null;
    activarCtaCte: boolean;
    diasPlazoPago: number | null;
  };
  deposito: { id: number; nombre: string };
  tienda: { tenantId: number; nombre: string } | null;
  renglones: Array<{
    articuloId: number;
    codigo: number;
    descripcion: string;
    unidad: string;
    cantidadPedida: number;
    cantidadReservada: number;
    precioUnitario: number;
    subtotal: number;
    descuentaStock: boolean;
  }>;
}

/** Texto de la condición de pago para la franja y el aviso. */
export const TEXTO_CONDICION_PEDIDO: Record<CondicionPagoPedido, string> = {
  CTA_CTE: "Cuenta corriente",
  CONTRA_ENTREGA: "Contra entrega",
  ANTICIPADO: "Pago anticipado",
};

/** `true` si la condición se cobra en cuenta corriente (D19). */
export function condicionVaACtaCte(condicion: CondicionPagoPedido): boolean {
  return condicion === "CTA_CTE" || condicion === "CONTRA_ENTREGA";
}

/** Estado del pedido en el store a partir de los datos del servidor. */
export function armarPedidoEnVenta(
  datos: DatosParaVentaPos,
  desde: "caja" | "pedido",
): PedidoEnVenta {
  const cantidadesPedidas: Record<number, number> = {};
  const cantidadesReservadas: Record<number, number> = {};
  for (const r of datos.renglones) {
    cantidadesPedidas[r.articuloId] =
      (cantidadesPedidas[r.articuloId] ?? 0) + r.cantidadPedida;
    cantidadesReservadas[r.articuloId] =
      (cantidadesReservadas[r.articuloId] ?? 0) + r.cantidadReservada;
  }
  return {
    id: datos.pedido.id,
    numeroTexto: datos.pedido.numeroTexto,
    tiendaNombre: datos.tienda?.nombre ?? datos.cliente.nombre,
    condicionPago: datos.pedido.condicionPago,
    depositoId: datos.deposito.id,
    depositoNombre: datos.deposito.nombre,
    desde,
    cantidadesPedidas,
    cantidadesReservadas,
  };
}

/** Cliente del POS (misma forma que arma `ClienteSearch`). `completo` es la fila de `/api/ventas/clientes`. */
export function armarClienteDePedido(
  datos: DatosParaVentaPos,
  completo?: any,
): Partial<Cliente> {
  const base = datos.cliente;
  return {
    Id: base.id,
    Nombre: base.nombre,
    Apellido: "",
    Dni: completo?.dni,
    Mail: completo?.mail,
    Telefono: completo?.telefono ?? null,
    Direccion: completo?.direccion,
    ListaPrecioId: base.listaPrecio?.id ?? completo?.ListaPrecioId ?? null,
    CondicionIvaId: completo?.condicionIvaId ?? null,
    Persona_Cliente: {
      ActivarCtaCte: base.activarCtaCte,
      TieneLimiteCompra: completo?.tieneLimiteCompra ?? false,
      MontoMaximoCtaCte: completo?.montoMaximoCtaCte ?? 0,
      SaldoActual: completo?.saldoActual ?? 0,
      Vencido: completo?.vencido ?? 0,
      DiasAtraso: completo?.diasAtraso ?? 0,
      MargenDisponible: completo?.margenDisponible ?? 0,
    },
  } as Partial<Cliente>;
}

/**
 * Renglones del carrito: cantidad y precio del pedido (con el precio fijado,
 * para que subir o bajar la cantidad no lo recalcule). El disponible suma lo
 * que el propio pedido tiene reservado.
 */
export function armarItemsDePedido(
  datos: DatosParaVentaPos,
  productos: Producto[],
): Item[] {
  return datos.renglones.map((r) => {
    const encontrado = productos.find(
      (p) => Number(p.Id) === r.articuloId || Number(p.Codigo) === r.codigo,
    );
    const producto = (encontrado ?? {
      Id: r.articuloId,
      Codigo: r.codigo,
      CodigoBarra: "",
      Descripcion: r.descripcion,
      DescuentaStock: r.descuentaStock,
      PermiteStockNegativo: false,
      ActivarLimiteVenta: false,
      LimiteVenta: 0,
      ActivarHoraVenta: false,
      PrecioCosto: 0,
      PreciosLista: [],
      PromocionesCantidad: [],
      Stock: 0,
      TipoVenta: "UNIDAD",
      Iva: { Id: 0, Porcentaje: 0, Descripcion: "" },
    }) as Producto;
    const disponible = encontrado
      ? disponiblePos(producto) + r.cantidadReservada
      : undefined;
    return {
      ...producto,
      ...(disponible !== undefined && { Disponible: disponible }),
      Id: r.articuloId,
      ArticuloId: r.articuloId,
      cantidad: r.cantidadPedida,
      precio: r.precioUnitario,
      subtotal: r.precioUnitario * r.cantidadPedida,
      origenPrecio: "normal",
      precioOverride: r.precioUnitario,
      esPromo: false,
      porcentajeDescuentoAplicado: 0,
    } as Item;
  });
}
