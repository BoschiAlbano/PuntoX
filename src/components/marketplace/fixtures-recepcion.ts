/**
 * Datos de prueba de la recepción en la tienda (SPEC-PROV-009): `GET /api/marketplace/pedidos/[id]/recepcion`.
 * Solo los usan los tests de componente.
 */
import type {
  PantallaRecepcionResumenDto,
  PendientesRecepcionDto,
  RecepcionDelPedidoDto,
} from "@/hooks/useRecepcionTienda";

export const pantallaRecepcion = (
  pedido: Partial<PantallaRecepcionResumenDto["pedido"]> = {},
  extra: Partial<Omit<PantallaRecepcionResumenDto, "pedido">> = {},
): PantallaRecepcionResumenDto => ({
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
    ...pedido,
  },
  proveedor: { tenantId: 100, local: { id: 31, razonSocial: "Distribuidora Norte S.R.L." } },
  notasCredito: [],
  conteo: { guardado: false, fecha: null },
  ...extra,
});

export const pendientesRecepcion = (
  extra: Partial<PendientesRecepcionDto> = {},
): PendientesRecepcionDto => ({
  recepcionConfirmada: true,
  proveedor: "Distribuidora Norte",
  pago: null,
  notasCredito: [],
  saldoSegunProveedor: { proveedor: "Distribuidora Norte", saldo: 120000 },
  ...extra,
});

/** Una recepción ya confirmada el 5/12 con su compra cargada. */
export const recepcionConfirmada = (
  pedido: Partial<PantallaRecepcionResumenDto["pedido"]> = {},
  pendientes: Partial<PendientesRecepcionDto> | null = {},
  extra: Partial<Omit<PantallaRecepcionResumenDto, "pedido">> = {},
): RecepcionDelPedidoDto => ({
  pantalla: pantallaRecepcion(
    {
      recepcionConfirmada: true,
      fechaRecepcion: "2026-12-05T15:00:00.000Z",
      comprobanteCompraId: 900,
      ...pedido,
    },
    extra,
  ),
  pendientes: pendientes === null ? null : pendientesRecepcion(pendientes),
});
