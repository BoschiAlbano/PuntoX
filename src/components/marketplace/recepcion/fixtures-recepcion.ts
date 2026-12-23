/**
 * Datos de prueba de la pantalla de recepción de la tienda (SPEC-PROV-009). Solo los usan los tests
 * de componente. El ejemplo de la spec: "Gaseosa 500 ml" en "Caja x 12", 3 cajas a $12.000, asociada a
 * "Coca-Cola 500 ml" con factor 12 (entran 36 unidades, costo $1.000).
 */
import type { PantallaRecepcionDto, RenglonRecepcionDto, RespuestaRecepcionDto } from "./tipos";

export const renglonRecepcion = (
  detalleId = 1,
  extra: Partial<RenglonRecepcionDto> = {},
): RenglonRecepcionDto => ({
  detalleId,
  articuloProveedor: {
    id: 50 + detalleId,
    codigo: 7,
    descripcion: "Gaseosa 500 ml",
    codigoBarra: "7790895000997",
    codigoBarraGenerado: false,
    ivaPorcentaje: 21,
    unidadVenta: { nombre: "Caja", unidades: 12 },
  },
  facturado: 3,
  entregado: 3,
  recibido: 3,
  contado: false,
  tope: 3,
  pideMotivo: false,
  motivo: null,
  comentario: null,
  cubiertoPorNc: 0,
  diferencia: 0,
  asociacion: "ASOCIACION",
  articuloTienda: {
    id: 900 + detalleId,
    codigo: 12,
    descripcion: "Coca-Cola 500 ml",
    codigoBarra: "7790895000997",
    precioCosto: 1000,
    precios: [{ listaPrecioId: 1, lista: "Minorista", porcentajeGanancia: 50, precioActual: 1500 }],
  },
  factor: 12,
  factorSugerido: 12,
  unidadesQueEntran: 36,
  subtotalFacturado: 36000,
  precioFacturado: 12000,
  precioPedido: 12000,
  costoActual: 1000,
  costoNuevo: 1000,
  preciosNuevos: [{ listaPrecioId: 1, porcentajeGanancia: 50, precioFinal: 1500, lista: "Minorista" }],
  avisoCosto: null,
  avisoPrecio: null,
  ...extra,
});

/** Un renglón sin asociar: sin artículo de la tienda y con el factor sugerido. */
export const renglonSinAsociar = (
  detalleId = 1,
  extra: Partial<RenglonRecepcionDto> = {},
): RenglonRecepcionDto =>
  renglonRecepcion(detalleId, {
    asociacion: "SIN_ASOCIAR",
    articuloTienda: null,
    preciosNuevos: [],
    ...extra,
  });

export const pantallaRecepcion = (
  extra: Partial<PantallaRecepcionDto> = {},
  renglones: RenglonRecepcionDto[] = [renglonRecepcion()],
): PantallaRecepcionDto => ({
  pedido: {
    id: 5,
    estado: "ENTREGADO",
    enReparto: false,
    sucursalEntrega: { id: 1, nombre: "Casa Central" },
    recepcionConfirmada: false,
    fechaRecepcion: null,
    comprobanteCompraId: null,
    estadoDiferencia: null,
    comentarioRechazo: null,
  },
  proveedor: { tenantId: 100, local: { id: 8, razonSocial: "Distribuidora Norte" } },
  factura: {
    id: 77,
    tipoTexto: "Factura A",
    letra: "A",
    esFiscal: true,
    numeroTexto: "0003-00004567",
    fecha: "2026-12-05T15:00:00.000Z",
    total: 36000,
  },
  observacionCompra: "Factura A 0003-00004567 de Distribuidora Norte",
  notasCredito: [],
  ncPorEmitir: [],
  estadoPago: { estado: "PENDIENTE", pendiente: 36000 },
  cobros: [],
  pagoSugerido: { formas: [{ tipoPago: 4, monto: 36000 }], cobrado: 0, aCuentaCorriente: 36000 },
  saldoSegunProveedor: 36000,
  renglones,
  resumen: {
    renglones: renglones.length,
    sinAsociar: renglones.filter((r) => r.asociacion === "SIN_ASOCIAR").length,
    unidadesQueEntran: 36,
    suben: 0,
    bajan: 0,
    preciosDistintos: 0,
    textoSuben: null,
  },
  conteo: { guardado: false, fecha: null },
  puedeConfirmar: true,
  motivoNoPuedeConfirmar: null,
  puedeMarcarRecibido: true,
  puedeContar: true,
  compraParecida: null,
  ...extra,
});

export const respuestaRecepcion = (
  extra: Partial<PantallaRecepcionDto> = {},
  renglones?: RenglonRecepcionDto[],
): RespuestaRecepcionDto => ({ pantalla: pantallaRecepcion(extra, renglones), pendientes: null });
