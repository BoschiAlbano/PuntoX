// Constantes para tipos de comprobante
export const TIPO_COMPROBANTE_VENTA = {
  FACTURA_A: 1,
  FACTURA_B: 2,
  FACTURA_C: 3,
  PRESUPUESTO: 4,
  REMITO: 5,
  NOTA_CREDITO: 6,
  CUENTA_CORRIENTE_CLIENTE: 7,
  /** Recargo sobre una factura (8 y 9 son de compras). */
  NOTA_DEBITO: 10,
  /** Devolución no fiscal de presupuestos y remitos (SPEC-COMP-003). */
  DEVOLUCION: 11,
  /** Lo entregado en la calle (SPEC-CALLE-002 D14): no es una venta y no se carga a mano. */
  REMITO_ENTREGA: 12,
} as const;

/**
 * Tipos que restan de las ventas y acreditan al cliente: la Nota de Crédito
 * fiscal y la Devolución no fiscal (SPEC-COMP-003).
 */
export const TIPOS_CREDITO_VENTA: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
  TIPO_COMPROBANTE_VENTA.DEVOLUCION,
];

export const TIPO_COMPROBANTE_COMPRA = {
  COMPRA: 8,
  CTA_CORRIENTE_PROVEEDOR: 9,
  /** Nota de crédito del proveedor (SPEC-PROV-009, D18). El 11 es la devolución y el 12, el remito de entrega. */
  NOTA_CREDITO_PROVEEDOR: 13,
} as const;

// Constantes para tipos de pago
export const TIPO_PAGO = {
  EFECTIVO: 1,
  TARJETA: 2,
  CHEQUE: 3,
  CUENTA_CORRIENTE: 4,
  TRANSFERENCIA: 5,
} as const;

// Constantes para estados de factura
export const ESTADO_FACTURA = {
  PENDIENTE: 1,
  CONFIRMADO: 2,
  ANULADO: 3,
} as const;

// Constantes para tipos de movimiento
export const TIPO_MOVIMIENTO = {
  ENTRADA: 1,
  SALIDA: 2,
} as const;
// Permisos — re-exportado desde el módulo canónico
export {
  PERMISSIONS,
  PERMISSION_DEFINITIONS,
  PAGE_PERMISSIONS,
  GET_PERMISSIONS,
  SET_PERMISSIONS,
  PERMISSION_MODULES,
  PERMISSION_MODULE_LABELS,
  ALL_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  getModuleLabel,
  getPermissionDescription,
  getModulePermissions,
  WRITABLE_MODULES,
} from "@/lib/constants/permissions";
export type {
  Permission,
  PagePermission,
  GetPermission,
  SetPermission,
  PermissionModule,
  WritablePermissionModule,
} from "@/lib/constants/permissions";

// Tipos de perfil
export const TIPO_PERFIL = {
  ADMINISTRADOR: "ADMINISTRADOR",
  EMPLEADO: "EMPLEADO",
  SUPERADMIN: "SUPERADMIN",
} as const;

export type TipoPerfil = (typeof TIPO_PERFIL)[keyof typeof TIPO_PERFIL];

export const TIPO_PAGO_LABELS: Record<number, string> = {
  [TIPO_PAGO.EFECTIVO]: "Efectivo",
  [TIPO_PAGO.TARJETA]: "Tarjeta",
  [TIPO_PAGO.CHEQUE]: "Cheque",
  [TIPO_PAGO.CUENTA_CORRIENTE]: "Cuenta Corriente",
  [TIPO_PAGO.TRANSFERENCIA]: "Transferencia",
};

export const TIPO_MOVIMIENTO_LABELS: Record<number, string> = {
  [TIPO_MOVIMIENTO.ENTRADA]: "Entrada",
  [TIPO_MOVIMIENTO.SALIDA]: "Salida",
};

export const TIPO_COMPROBANTE_VENTA_LABELS: Record<number, string> = {
  [TIPO_COMPROBANTE_VENTA.FACTURA_A]: "Factura A",
  [TIPO_COMPROBANTE_VENTA.FACTURA_B]: "Factura B",
  [TIPO_COMPROBANTE_VENTA.FACTURA_C]: "Factura C",
  [TIPO_COMPROBANTE_VENTA.PRESUPUESTO]: "Presupuesto",
  [TIPO_COMPROBANTE_VENTA.REMITO]: "Remito",
  [TIPO_COMPROBANTE_VENTA.NOTA_CREDITO]: "Nota de Crédito",
  [TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE]: "Cuenta Corriente Cliente",
  [TIPO_COMPROBANTE_VENTA.NOTA_DEBITO]: "Nota de Débito",
  [TIPO_COMPROBANTE_VENTA.DEVOLUCION]: "Devolución",
  [TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA]: "Remito de entrega",
};

export const TIPO_COMPROBANTE_COMPRA_LABELS: Record<number, string> = {
  [TIPO_COMPROBANTE_COMPRA.COMPRA]: "Compra",
  [TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR]:
    "Cuenta Corriente Proveedor",
  [TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR]: "Nota de crédito",
};

export const ESTADO_FACTURA_LABELS: Record<number, string> = {
  [ESTADO_FACTURA.PENDIENTE]: "Pendiente",
  [ESTADO_FACTURA.CONFIRMADO]: "Confirmado",
  [ESTADO_FACTURA.ANULADO]: "Anulado",
};
