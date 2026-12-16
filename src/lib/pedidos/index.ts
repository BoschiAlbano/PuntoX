/**
 * Núcleo de los pedidos B2B (SPEC-PROV-005). Reúne lo que no necesita la base de datos
 * ni las notificaciones: la tabla de estados, el número visible y los motivos de revisión.
 *
 * `carrito.ts`, `crearPedido.ts`, `vencimiento.ts` y `facturarPedido.ts` (con acceso a
 * Prisma, al link público y a las notificaciones) no se re-exportan acá, así los componentes
 * del navegador pueden importar de este archivo: las rutas los importan directo. De
 * `facturarPedido.ts` solo salen los tipos (se borran al compilar y no arrastran el servidor).
 */
export * from "./estado";
export * from "./numero";
export { motivosRevision, ORDEN_MOTIVOS } from "./revision";
export type {
  AvisarFacturaParams,
  DatosParaVenta,
  PrepararVentaPedidoParams,
  RenglonFacturado,
  ResultadoAvisoFactura,
  VentaPedidoPreparada,
} from "./facturarPedido";
export type {
  DatosRevision,
  MotivoConDetalle,
  ResultadoRevision,
  SituacionCliente,
} from "./revision";
