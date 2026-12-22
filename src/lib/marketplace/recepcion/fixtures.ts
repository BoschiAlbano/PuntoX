/**
 * Datos de prueba de la recepción en la tienda (solo para los tests de `pantalla`, `contar` y
 * `confirmar`): una lectura del proveedor armada con el ejemplo de la spec (§6), que cada test
 * modifica a su gusto.
 */
import type {
  FacturaLeida,
  LecturaFactura,
  NotaCreditoLeida,
  PedidoRecepcionLeido,
  RenglonLeido,
  RenglonPedidoLeido,
} from "./lectura";

export const PROVEEDOR_TENANT = 7;
export const ARTICULO_PROVEEDOR = 500;

/** "Gaseosa 500 ml" — Caja x 12, $12.000 la caja, 3 cajas pedidas, facturadas y entregadas. */
export function renglonPedido(sobre: Partial<RenglonPedidoLeido> = {}): RenglonPedidoLeido {
  return {
    detalleId: 11,
    articuloId: ARTICULO_PROVEEDOR,
    codigo: 1001,
    descripcion: "Gaseosa 500 ml",
    codigoBarra: "7790895000997",
    codigoBarraGenerado: false,
    unidadVenta: { nombre: "Caja x 12", unidades: 12 },
    precioUnitario: 12000,
    cantidadFacturada: 3,
    cantidadEntregada: 3,
    cantidadRecibida: null,
    motivo: null,
    comentario: null,
    ...sobre,
  };
}

export function renglonFactura(sobre: Partial<RenglonLeido> = {}): RenglonLeido {
  return {
    articuloId: ARTICULO_PROVEEDOR,
    cantidad: 3,
    iva: 21,
    precio: 12000,
    subtotal: 36000,
    subtotalConDescuento: 36000,
    ...sobre,
  };
}

export function facturaLeida(sobre: Partial<FacturaLeida> = {}): FacturaLeida {
  return {
    id: 900,
    tipo: 1,
    tipoTexto: "Factura A",
    letra: "A",
    esFiscal: true,
    puntoVenta: 3,
    numero: "00004567",
    numeroTexto: "0003-00004567",
    fecha: new Date("2026-12-10T15:00:00Z"),
    total: 36000,
    renglones: [renglonFactura()],
    ...sobre,
  };
}

export function notaCreditoLeida(sobre: Partial<NotaCreditoLeida> = {}): NotaCreditoLeida {
  return {
    id: 910,
    origen: "PARADA",
    esDevolucion: false,
    tipoTexto: "Nota de Crédito",
    puntoVenta: 3,
    numero: "00000890",
    numeroTexto: "0003-00000890",
    fecha: new Date("2026-12-11T15:00:00Z"),
    total: 24000,
    renglones: [renglonFactura({ cantidad: 2, subtotal: 24000, subtotalConDescuento: 24000 })],
    ...sobre,
  };
}

export function pedidoLeido(sobre: Partial<PedidoRecepcionLeido> = {}): PedidoRecepcionLeido {
  return {
    id: 1,
    estado: "ENTREGADO",
    proveedorTenantId: PROVEEDOR_TENANT,
    sucursalEntregaId: 3,
    recepcionConfirmada: false,
    fechaRecepcion: null,
    comprobanteCompraId: null,
    estadoDiferencia: null,
    comentarioRechazo: null,
    recepcionContada: false,
    fechaConteo: null,
    renglones: [renglonPedido()],
    ...sobre,
  };
}

/** La lectura del ejemplo de §6: 3 cajas facturadas a $12.000, pendiente de pago, sin NC. */
export function lecturaLeida(sobre: Partial<LecturaFactura> = {}): LecturaFactura {
  return {
    pedido: pedidoLeido(),
    factura: facturaLeida(),
    notasCredito: [],
    ncPorEmitir: [],
    cobros: [],
    estadoPago: { estado: "PENDIENTE", pendiente: 36000 },
    saldoTienda: 36000,
    ...sobre,
  };
}
