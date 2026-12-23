/**
 * Credenciales fijas de los comercios E2E.
 *
 * Importar desde cualquier spec o fixture:
 *   import { E2E_TENANT, E2E_PROVEEDOR } from "../fixtures/e2e-tenant";
 *
 * El global-setup crea estos comercios si no existen antes de que corran los tests.
 */
export const E2E_TENANT = {
  /** Nombre visible de la tienda en el panel admin */
  tenantName: "Tienda E2E PuntoX",
  /** Username para login en el tenant E2E */
  adminUsername: "admin_e2e",
  /** Email del admin del tenant E2E */
  adminEmail: "admin.e2e@puntox-test.com",
  /** Nombre de pila del admin */
  adminNombre: "Admin",
  /** Apellido del admin */
  adminApellido: "E2E",
  /**
   * CUIT válido de la tienda (SPEC-PROV-003, Fase 14). La tienda E2E nace con el
   * placeholder "00000000000": la Fase 14 lo reemplaza por este (idempotente).
   */
  cuit: "30-71500001-2",
} as const;

/**
 * Segundo comercio de prueba, de tipo PROVEEDOR (SPEC-PROV-003, Fase 14).
 * La contraseña del administrador es la misma que la de `admin_e2e`
 * (`credenciales.e2eAdminPassword`, de `.env.e2e`).
 */
export const E2E_PROVEEDOR = {
  /** Nombre del comercio (también su nombre de fantasía) */
  tenantName: "Proveedor E2E PuntoX",
  /** Razón social que se carga en la Configuración */
  razonSocial: "Proveedor E2E S.R.L.",
  /** Dirección que se carga en la Configuración */
  direccion: "Av. Proveedor 456, Buenos Aires",
  /** Username del administrador */
  adminUsername: "admin_prov_e2e",
  /** Email del administrador y del comercio (mismo dominio de prueba) */
  adminEmail: "admin.prov.e2e@puntox-test.com",
  adminNombre: "Admin",
  adminApellido: "Proveedor E2E",
  /** CUIT válido del proveedor (distinto del de la tienda y de los de la Fase 6) */
  cuit: "30-71500002-0",
} as const;
