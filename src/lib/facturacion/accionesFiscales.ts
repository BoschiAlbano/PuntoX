/**
 * Acciones fiscales por estado visible y permiso (SPEC-FISC-003 T12, §8.2 de la spec).
 *
 * Funciones puras, sin Prisma ni red: las usa `CajaActual` para decidir qué botones mostrar.
 * El backend vuelve a validar permiso y sucursal en cada ruta; esto solo evita ofrecer lo
 * que no corresponde.
 *
 * | Estado          | Acciones                                                          |
 * |-----------------|-------------------------------------------------------------------|
 * | `No`/`Rechazada`| Autorizar (`comprobantes:set`)                                    |
 * | `Por verificar` | Verificar en ARCA (`comprobantes:get`), Recuperar (`comprobantes:set`) |
 * | `Inconsistente` | Verificar en ARCA (`comprobantes:get`); resolver es de supervisión |
 * | `Sí`, `Procesando`, `Pendiente`, `No aplica` | ninguna                              |
 */
import {
  ESTADOS_VISIBLES_FISCALES,
  estadoVisibleDe,
  type EstadoVisibleFiscal,
  type FacturaParaEstadoVisible,
} from "@/lib/facturacion/estadoVisible";

/** Acciones que `CajaActual` ofrece sobre un comprobante. */
export type AccionFiscalCaja = "autorizar" | "verificar" | "recuperar";

/** Lo que el usuario puede hacer sobre comprobantes (ver `permisosFiscalesDe`). */
export interface PermisosFiscales {
  /** `comprobantes:get`: verificar en ARCA (solo lectura). */
  puedeLeer: boolean;
  /** `comprobantes:set`: autorizar y recuperar. */
  puedeEscribir: boolean;
}

/** Permisos de la sesión: ADMINISTRADOR y SUPERADMIN tienen todo, el resto por permiso. */
export function permisosFiscalesDe(sesion: {
  isAdministrador?: boolean;
  isSuperAdmin?: boolean;
  permissions?: string[] | null;
}): PermisosFiscales {
  const admin = !!sesion.isAdministrador || !!sesion.isSuperAdmin;
  const tiene = (permiso: string) => !!sesion.permissions?.includes(permiso);
  // Cada acción pide exactamente su permiso: `:set` no implica `:get`
  return {
    puedeEscribir: admin || tiene("comprobantes:set"),
    puedeLeer: admin || tiene("comprobantes:get"),
  };
}

/** Acciones disponibles según el estado visible y los permisos (ver la tabla del módulo). */
export function accionesFiscalesDe(
  estado: EstadoVisibleFiscal,
  permisos: PermisosFiscales,
): AccionFiscalCaja[] {
  switch (estado) {
    case "No":
    case "Rechazada":
      return permisos.puedeEscribir ? ["autorizar"] : [];
    case "Por verificar":
      return [
        ...(permisos.puedeLeer ? (["verificar"] as const) : []),
        ...(permisos.puedeEscribir ? (["recuperar"] as const) : []),
      ];
    case "Inconsistente":
      return permisos.puedeLeer ? ["verificar"] : [];
    default:
      // Sí, Procesando, Pendiente y No aplica: nada que hacer desde Caja
      return [];
  }
}

/** Factura electrónica tal como la trae el movimiento de caja (campos opcionales según la versión del servidor). */
export interface FacturaDeMovimiento extends FacturaParaEstadoVisible {
  /** Si el servidor ya lo calculó, manda. */
  estadoVisible?: string | null;
}

/**
 * Estado visible de un comprobante de un movimiento de caja.
 *
 * - Un comprobante que no va a ARCA es `No aplica`; uno que sí va y no tiene factura, `No`
 *   (o `No aplica` si el comercio no emite con ARCA: `arcaActiva` en false, igual que el servidor).
 * - Si el servidor mandó `estadoVisible`, se usa tal cual.
 * - Con subestado técnico se usa el mapeo oficial (`estadoVisibleDe`).
 * - Sin subestado (el servidor todavía no lo manda) y con la factura `PENDIENTE`, se asume
 *   `Por verificar`: es lo conservador, porque puede haber salido a ARCA y así nunca se
 *   ofrece "Autorizar" sobre algo que podría estar autorizado.
 */
export function estadoVisibleDeMovimiento(
  fe: FacturaDeMovimiento | null | undefined,
  requiereArca: boolean,
  arcaActiva = true,
): EstadoVisibleFiscal {
  if (!requiereArca) return "No aplica";
  // Sin factura y con el comercio sin ARCA (plan o configuración): no se pidió ni se va a pedir
  if (!fe) return arcaActiva ? "No" : "No aplica";
  const dado = fe.estadoVisible as EstadoVisibleFiscal | null | undefined;
  if (dado && (ESTADOS_VISIBLES_FISCALES as readonly string[]).includes(dado)) return dado;
  if (!fe.EstadoTecnico && fe.Estado === "PENDIENTE") return "Por verificar";
  return estadoVisibleDe(fe);
}

/** ¿El texto de un error o motivo habla de una serie fiscal bloqueada esperando verificación? */
export function esSerieAguardandoVerificacion(texto: string | null | undefined): boolean {
  return !!texto && /serie[^.|]*aguardando verificaci[oó]n/i.test(texto);
}
