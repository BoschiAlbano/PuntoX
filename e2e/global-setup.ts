/**
 * Playwright Global Setup
 *
 * Corre UNA VEZ antes de toda la suite E2E.
 * Responsabilidades, para cada comercio de prueba (la tienda E2E y el
 * proveedor E2E de SPEC-PROV-003):
 *  1. Intentar login con las credenciales del comercio.
 *     - Si funciona: el comercio ya existe → no hace nada más.
 *  2. Si el login falla: entra como SuperAdmin y crea el comercio
 *     en /admin/tenants/new con credenciales fijas y el tipo que corresponde.
 *
 * Los datos de los comercios están en e2e/fixtures/e2e-tenant.ts y las
 * contraseñas en .env.e2e (e2e/fixtures/credenciales.ts).
 *
 * Un comercio nuevo cae en /onboarding: dejarlo usable (completar el wizard y
 * cargar su CUIT) es tarea de la fase que lo usa (Fase 14).
 */

import { chromium, type Browser } from "@playwright/test";
import { E2E_PROVEEDOR, E2E_TENANT } from "./fixtures/e2e-tenant";
// Las contraseñas salen de .env.e2e (ver fixtures/credenciales.ts)
import { credenciales } from "./fixtures/credenciales";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

type TipoComercio = "TIENDA" | "PROVEEDOR";

type DatosComercio = {
  tipo: TipoComercio;
  tenantName: string;
  adminUsername: string;
  adminEmail: string;
  adminNombre: string;
  adminApellido: string;
};

/**
 * Se asegura de que el comercio exista: prueba el login y, si falla, lo crea
 * por la UI del SuperAdmin. Idempotente.
 */
async function asegurarComercio(browser: Browser, comercio: DatosComercio) {
  console.log(
    `\n🔧 [global-setup] Verificando ${comercio.tipo === "PROVEEDOR" ? "proveedor" : "tienda"} E2E (${comercio.adminUsername})...`,
  );

  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();

  try {
    // ── Paso 1: Probar login con credenciales del comercio E2E ───────────────
    await page.goto("/signin");
    // Wait for the signin form to be ready
    await page.waitForSelector('input[placeholder="juan"]', { timeout: 15000 });
    await page
      .locator('input[placeholder="juan"]')
      .fill(comercio.adminUsername);
    await page
      .locator('input[placeholder="••••••••"]')
      .fill(credenciales.e2eAdminPassword);
    await page.locator('button:has-text("Iniciar sesión")').click();

    // Salir de /signin hacia cualquier destino válido post-login significa que el
    // comercio existe (/onboarding y /not-branches también lo son). Si sigue en
    // /signin o hay un error, no existe.
    let loginResult = "fail";
    try {
      await page.waitForURL(/\/(ventas|dashboard|onboarding|not-branches)/, {
        timeout: 24000,
      });
      loginResult = "ok";
    } catch {
      // Still on /signin or on an error page — el comercio no existe
    }

    if (loginResult === "ok") {
      console.log(
        `✅ [global-setup] El comercio E2E ya existe (${comercio.adminUsername}). Nada que hacer.`,
      );
      return;
    }

    console.log(
      `⚠️  [global-setup] Comercio E2E no encontrado (${comercio.adminUsername}). Creando vía SuperAdmin...`,
    );

    // ── Paso 2: Login como SuperAdmin ────────────────────────────────────────
    await page.goto("/signin");
    await page.waitForSelector('input[placeholder="juan"]', { timeout: 15000 });
    await page.locator('input[placeholder="juan"]').fill(credenciales.saUsername);
    await page.locator('input[placeholder="••••••••"]').fill(credenciales.saPassword);
    await page.locator('button:has-text("Iniciar sesión")').click();

    // SuperAdmin puede redirigir a /admin o /dashboard — esperamos cualquiera
    try {
      await page.waitForURL((url) => /^\/(admin|dashboard)/.test(url.pathname), {
        timeout: 25000,
      });
    } catch {
      const rechazado = await page
        .getByText(/usuario o contraseña incorrectos/i)
        .first()
        .isVisible()
        .catch(() => false);
      throw new Error(
        rechazado
          ? "El login del SuperAdmin fue rechazado: revisá SA_USERNAME y SA_PASSWORD en .env.e2e (hace falta para crear el comercio)."
          : "El login del SuperAdmin no llegó a /admin ni a /dashboard.",
      );
    }
    console.log("✅ [global-setup] SuperAdmin logueado.");

    // ── Paso 3: Ir a crear nuevo comercio ────────────────────────────────────
    await page.goto("/admin/tenants/new");
    await page.waitForLoadState("networkidle");
    // Wait for the plan select to be ready (plans load async via React Query)
    await page.waitForTimeout(2000);

    // ── Paso 3b: Tipo de comercio (SPEC-PROV-002) ────────────────────────────
    // "Tienda" ya viene marcada por defecto; se asegura explícitamente por si el
    // default cambiara. Es un RadioGroup (no un desplegable): el primer
    // [aria-haspopup="listbox"] de la página sigue siendo el plan. Al cambiar de
    // tipo se vuelven a pedir los planes del tipo: se espera esa respuesta.
    const radioTipo = page.locator(
      `input[type="radio"][name="tipo"][value="${comercio.tipo}"]`,
    );
    if (!(await radioTipo.isChecked().catch(() => false))) {
      const planes = page
        .waitForResponse(
          (r) =>
            r.url().includes("/api/admin/planes") &&
            r.url().includes(`tipo=${comercio.tipo}`),
          { timeout: 15000 },
        )
        .catch(() => null);
      await page
        .locator(`label:has(input[name="tipo"][value="${comercio.tipo}"])`)
        .click();
      await planes;
      await page.waitForTimeout(800);
    }

    // ── Paso 4: Elegir plan (HeroUI Select usa un portal para las opciones) ──
    const planTrigger = page.locator('[aria-haspopup="listbox"]').first();
    await planTrigger.click({ force: true });
    await page.waitForTimeout(800);
    // Options render in a dialog portal — click "Plan Básico"
    const planBasico = page
      .locator('[role="dialog"] [role="option"], dialog [role="option"]')
      .filter({ hasText: "Plan Básico" });
    const planVisible = await planBasico.isVisible().catch(() => false);
    if (planVisible) {
      await planBasico.click();
    } else {
      // Fallback: click the first option available (los planes de un proveedor
      // pueden llamarse distinto)
      const firstOption = page.locator('[role="dialog"] [role="option"], dialog [role="option"]').first();
      await firstOption.waitFor({ timeout: 5000 });
      await firstOption.click();
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // ── Paso 5: Datos del comercio ────────────────────────────────────────────
    await page
      .locator('input[placeholder="Ej: Kiosco San Martín"]')
      .fill(comercio.tenantName);
    await page
      .locator('input[placeholder="kiosco@example.com"]')
      .fill(comercio.adminEmail)
      .catch(() => {
        /* campo opcional */
      });

    // ── Paso 6: Datos del administrador ──────────────────────────────────────
    await page
      .locator('input[placeholder="Juan"]')
      .fill(comercio.adminNombre);
    await page
      .locator('input[placeholder="Pérez"]')
      .fill(comercio.adminApellido);
    await page
      .locator('input[placeholder="juan.perez@example.com"]')
      .fill(comercio.adminEmail);
    await page
      .locator('input[placeholder="jperez"]')
      .fill(comercio.adminUsername);
    // El formulario invita por email por defecto: se elige definir la contraseña
    // ahora para que aparezca el campo de contraseña inicial.
    await page
      .locator('label:has(input[name="modoAcceso"][value="password"])')
      .click();
    await page
      .locator('input[placeholder="Mínimo 6 caracteres"]')
      .fill(credenciales.e2eAdminPassword);

    // ── Paso 7: Enviar formulario ─────────────────────────────────────────────
    await page.locator('button:has-text("Crear comercio")').click();

    // Esperar redirección a /admin/tenants tras crear exitosamente
    await page.waitForURL("**/admin/tenants", { timeout: 30000 });
    console.log(
      `✅ [global-setup] Comercio E2E creado (${comercio.tipo}): "${comercio.tenantName}" / usuario: ${comercio.adminUsername}`,
    );
  } catch (err) {
    console.error("❌ [global-setup] Error durante la configuración:", err);
    // No tiramos el error para que los tests no fallen por el setup;
    // los tests individuales manejarán el caso de comercio no disponible.
  } finally {
    await context.close();
  }
}

async function globalSetup() {
  console.log("\n🔧 [global-setup] Verificando comercios E2E...");

  const browser = await chromium.launch({ headless: true });

  try {
    // La tienda primero (la usan todas las fases); después el proveedor (Fase 14)
    await asegurarComercio(browser, { tipo: "TIENDA", ...E2E_TENANT });
    await asegurarComercio(browser, { tipo: "PROVEEDOR", ...E2E_PROVEEDOR });
  } finally {
    await browser.close();
    console.log("🔧 [global-setup] Finalizado.\n");
  }
}

export default globalSetup;
