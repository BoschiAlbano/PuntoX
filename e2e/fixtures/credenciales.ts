/**
 * Credenciales de los E2E. Salen de `.env.e2e` (no se sube a git: el repo es
 * público). playwright.config.ts carga ese archivo; ver `.env.e2e.example`.
 *
 * Si falta una variable, el test que la usa falla con un mensaje claro en vez
 * de intentar con un valor por defecto.
 */
function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) {
    throw new Error(
      `Falta ${nombre} en .env.e2e (copiá .env.e2e.example y completalo).`,
    );
  }
  return valor;
}

export const credenciales = {
  /** SuperAdmin (panel /admin y creación del tenant E2E). */
  get saUsername() {
    return process.env.SA_USERNAME || "superadmin";
  },
  get saPassword() {
    return requerida("SA_PASSWORD");
  },
  /** Administrador del tenant E2E (admin_e2e). */
  get e2eAdminPassword() {
    return requerida("E2E_ADMIN_PASSWORD");
  },
  /** Usuario de los tests viejos (fuera de journey/). */
  get legacyUser() {
    return requerida("E2E_USER");
  },
  get legacyPassword() {
    return requerida("E2E_PASSWORD");
  },
};
