import { expect, test as base } from "@playwright/test";
import { E2E_PROVEEDOR, E2E_TENANT } from "./e2e-tenant";

import { credenciales } from "./credenciales";

// Las contraseñas salen de .env.e2e (ver fixtures/credenciales.ts).

// ── Helpers de login ─────────────────────────────────────────────────────────

/**
 * Completa y envía el formulario. Si el clic llega antes de que React active la página, el
 * navegador lo envía por su cuenta (`/signin?`) y el login nunca sale: solo en ese caso, repite.
 */
async function enviarLogin(page: import("@playwright/test").Page, usuario: string, clave: string) {
  await expect(async () => {
    await page.getByLabel(/nombre de usuario/i).fill(usuario);
    await page.getByLabel("Contraseña", { exact: true }).fill(clave);
    await Promise.all([
      page.waitForRequest(
        (r) => r.url().endsWith("/api/auth/login") && r.method() === "POST",
        { timeout: 5000 },
      ),
      page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click({ timeout: 5000 }),
    ]);
  }).toPass({ timeout: 25000 });
}

/** Login como administrador del tenant E2E creado en el globalSetup. */
async function loginAsE2ETenant(page: import("@playwright/test").Page) {
  await page.goto("/signin");
  await enviarLogin(page, E2E_TENANT.adminUsername, credenciales.e2eAdminPassword);
  await page.waitForURL(/\/(ventas|dashboard|not-branches)/, {
    timeout: 25000,
  });
}

/**
 * Login como administrador del comercio proveedor E2E (SPEC-PROV-003, Fase 14).
 * Usa la misma contraseña que `admin_e2e`. Un comercio recién creado cae en
 * /onboarding: se lo acepta como destino válido.
 */
async function loginAsE2EProveedor(page: import("@playwright/test").Page) {
  await page.goto("/signin");
  await enviarLogin(page, E2E_PROVEEDOR.adminUsername, credenciales.e2eAdminPassword);
  await page.waitForURL(/\/(ventas|dashboard|not-branches|onboarding)/, {
    timeout: 25000,
  });
}

/** Login como SuperAdmin (panel /admin). */
async function loginAsSuperAdmin(page: import("@playwright/test").Page) {
  await page.goto("/signin");
  await enviarLogin(page, credenciales.saUsername, credenciales.saPassword);
  await page.waitForURL(/\/admin/, { timeout: 25000 });
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

type AuthFixtures = {
  /** Página autenticada como admin del tenant E2E. Usar en todos los tests nuevos de journey/. */
  e2ePage: import("@playwright/test").Page;
  /** Página autenticada como SuperAdmin. Usar solo en tests de admin panel. */
  superAdminPage: import("@playwright/test").Page;
  /**
   * Página autenticada como admin del comercio PROVEEDOR E2E (`admin_prov_e2e`),
   * en un contexto de navegador propio: se puede usar junto a `e2ePage` (tienda)
   * sin que se pisen las sesiones.
   */
  proveedorPage: import("@playwright/test").Page;
};

export const test = base.extend<AuthFixtures>({
  e2ePage: async ({ page }, use) => {
    await loginAsE2ETenant(page);
    await use(page);
  },

  superAdminPage: async ({ page }, use) => {
    await loginAsSuperAdmin(page);
    await use(page);
  },

  proveedorPage: async ({ browser }, use, testInfo) => {
    const context = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
    });
    const page = await context.newPage();
    try {
      await loginAsE2EProveedor(page);
      await use(page);
    } finally {
      await context.close();
    }
  },
});

export { loginAsE2ETenant, loginAsE2EProveedor, loginAsSuperAdmin, credenciales };
