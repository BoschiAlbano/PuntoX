// Cuenta corriente de clientes (SPEC-CTA-001): único lugar donde se calcula un saldo.
export {
  estadoCuentaCorriente,
  type EstadoCtaCte,
  type EstadoPagoCtaCte,
  type MovimientoCtaCte,
  type PendienteCtaCte,
} from "./estado";
export {
  estadoDeClientes,
  hoyArgentina,
  leerMovimientosCtaCte,
  TIPOS_DEBE_CTA_CTE,
  type DbCtaCte,
} from "./movimientos";
export { fijarVencimientoPago, type FijarVencimientoPagoArgs } from "./vencimiento";
export {
  resolverCobrosDelPedido,
  resolverCobrosEnEspera,
  type ResolverCobrosEnEsperaArgs,
} from "./cobrosEnEspera";
