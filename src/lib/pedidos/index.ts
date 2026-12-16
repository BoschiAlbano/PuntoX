/**
 * Núcleo de los pedidos B2B (SPEC-PROV-005). Reúne lo que no necesita la base de datos
 * ni las notificaciones: la tabla de estados, el número visible y los motivos de revisión.
 *
 * `carrito.ts` y `crearPedido.ts` (con acceso a Prisma y a las notificaciones) no se
 * re-exportan acá, así los componentes del navegador pueden importar de este archivo:
 * las rutas los importan directo.
 */
export * from "./estado";
export * from "./numero";
export { motivosRevision, ORDEN_MOTIVOS } from "./revision";
export type {
  DatosRevision,
  MotivoConDetalle,
  ResultadoRevision,
  SituacionCliente,
} from "./revision";
