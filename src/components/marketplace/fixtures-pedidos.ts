/**
 * Datos de prueba del carrito y de los pedidos de la tienda (SPEC-PROV-005). Solo los usan
 * los tests de componente.
 */
import type {
  CarritoValidadoDto,
  PedidoTiendaDetalleDto,
  PedidoTiendaDto,
  RenglonCarritoValidadoDto,
} from "@/hooks/useMarketplace";

export const renglonValidado = (
  articuloId: number,
  extra: Partial<RenglonCarritoValidadoDto> = {},
): RenglonCarritoValidadoDto => ({
  articuloId,
  descripcion: `Artículo ${articuloId}`,
  foto: null,
  cantidad: 2,
  unidadVenta: { nombre: "Caja", unidades: 12 },
  cantidadMinima: 1,
  multiploVenta: 1,
  precioUnitario: 14400,
  subtotal: 28800,
  disponible: null,
  aReponer: false,
  cantidadAReponer: null,
  error: null,
  ...extra,
});

export const carritoValidado = (
  extra: Partial<CarritoValidadoDto> = {},
  renglones: RenglonCarritoValidadoDto[] = [renglonValidado(5)],
): CarritoValidadoDto => ({
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  renglones,
  total: renglones.reduce((s, r) => s + r.subtotal, 0),
  percepcionEstimada: null,
  montoMinimo: 50000,
  faltante: 21200,
  puedeEnviar: false,
  motivoNoEnviar: "Te faltan $21.200 para el mínimo de $50.000",
  deuda: {
    etiqueta: "Según Distribuidora Norte",
    saldo: 85000,
    vencido: 20000,
    diasAtraso: 12,
    aCuentaDePedidos: 5000,
  },
  condicionesPago: ["CTA_CTE", "CONTRA_ENTREGA"],
  ofreceRetiro: false,
  deposito: null,
  sucursalEntregaId: 1,
  entrega: { fecha: null, tipo: "SIN_ZONAS", texto: null, zonaNombre: null },
  ...extra,
});

/** Un carrito que ya se puede enviar. */
export const carritoEnviable = (
  extra: Partial<CarritoValidadoDto> = {},
  renglones?: RenglonCarritoValidadoDto[],
) =>
  carritoValidado(
    { montoMinimo: 20000, faltante: 0, puedeEnviar: true, motivoNoEnviar: null, ...extra },
    renglones,
  );

export const pedidoFila = (
  id: number,
  extra: Partial<PedidoTiendaDto> = {},
): PedidoTiendaDto => ({
  id,
  numero: id,
  numeroTexto: `PED-${String(id).padStart(6, "0")}`,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  origen: "MARKETPLACE",
  estado: "PENDIENTE",
  estadoTexto: "Pendiente",
  resumen: {
    mercaderia: { estado: "PENDIENTE", texto: "Pendiente" },
    pago: { codigo: "SIN_FACTURA", texto: "Sin factura" },
    rendicion: null,
    texto: "Pendiente · Sin factura",
  },
  motivoRechazo: null,
  condicionPago: "CTA_CTE",
  formaEntrega: "REPARTO",
  total: 28800,
  cantidadRenglones: 2,
  hayAReponer: false,
  reservaVencida: false,
  fechaCreacion: "2026-12-16T15:00:00.000Z",
  entrega: { fecha: null, zonaId: null, zonaNombre: null, texto: null },
  ...extra,
});

export const pedidoDetalle = (
  id: number,
  extra: Partial<PedidoTiendaDetalleDto> = {},
): PedidoTiendaDetalleDto => {
  const { cantidadRenglones: _omitida, ...fila } = pedidoFila(id);
  return {
    ...fila,
    montoMinimo: 20000,
    notas: null,
    fechaAceptacion: null,
    factura: null,
    sucursalEntrega: { id: 1, nombre: "Casa Central", direccion: "San Martín 100" },
    depositoRetiro: null,
    renglones: [
      {
        id: 1,
        articuloId: 5,
        codigo: "A5",
        descripcion: "Coca-Cola 500 ml",
        unidadVenta: { nombre: "Caja", unidades: 12 },
        cantidad: 6,
        reservada: 4,
        aReponer: 2,
        precioUnitario: 14400,
        subtotal: 86400,
        cantidadFacturada: 0,
        agregadoAlFacturar: false,
      },
      {
        id: 2,
        articuloId: 6,
        codigo: "A6",
        descripcion: "Sprite 500 ml",
        unidadVenta: { nombre: "Caja", unidades: 12 },
        cantidad: 2,
        reservada: 2,
        aReponer: 0,
        precioUnitario: 13000,
        subtotal: 26000,
        cantidadFacturada: 0,
        agregadoAlFacturar: false,
      },
    ],
    hayAReponer: true,
    total: 112400,
    lineaDeTiempo: [
      {
        id: 1,
        fecha: "2026-12-16T15:00:00.000Z",
        accion: "ENVIAR",
        texto: "Enviaste el pedido",
        estadoNuevo: "PENDIENTE",
        estadoNuevoTexto: "Pendiente",
        detalle: null,
      },
      {
        id: 2,
        fecha: "2026-12-16T16:00:00.000Z",
        accion: "ACEPTAR",
        texto: "Distribuidora Norte aceptó el pedido",
        estadoNuevo: "PENDIENTE",
        estadoNuevoTexto: "Pendiente",
        detalle: null,
      },
    ],
    ...extra,
  };
};
