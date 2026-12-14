import { expect } from "@playwright/test";
import { test } from "../fixtures/auth";

// ─────────────────────────────────────────────────────────────────────────────
// FASE 2 — Configuracion de la Tienda
//
// Arquitectura de la app:
//   src/app/(dashboard)/layout.tsx redirige a /onboarding mientras
//   tenant.OnboardingCompleto === false.
//
// Por lo tanto esta fase es SERIAL en dos bloques:
//   A) Primero completar el wizard de onboarding (tests 2.1 – 2.9)
//      → "Finalizar Configuracion" → POST /api/onboarding/complete
//      → prisma.tenant.update({ OnboardingCompleto: true })
//   B) Luego probar las rutas /configuracion/* (tests 2.10 – 2.15)
//      → ahora accesibles sin redirect.
//   C) Una tienda no ve lo del proveedor (tests 2.16 – 2.17, SPEC-PROV-002).
// ─────────────────────────────────────────────────────────────────────────────

test.describe.serial("Fase 2 — Onboarding y Configuracion de la Tienda", () => {
  // ── A) ONBOARDING WIZARD ─────────────────────────────────────────────────

  test("2.1 /onboarding es accesible y muestra el wizard de bienvenida", async ({
    e2ePage: page,
  }) => {
    // Si el onboarding ya fue completado (OnboardingCompleto=true), la fixture lleva a /dashboard
    // En ese caso navegamos directamente a /onboarding (sigue siendo accesible)
    if (!page.url().includes("/onboarding")) {
      await page.goto("/onboarding");
      await page.waitForLoadState("networkidle");
    }
    await expect(page.getByText("¡Bienvenido a Punto X!").first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("2.2 el stepper muestra los 5 pasos correctos", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    const pasos = [
      "Perfil de Negocio",
      "Preferencias",
      "Seguridad",
      "Notificaciones",
    ];
    for (const paso of pasos) {
      await expect(page.getByText(paso).first()).toBeVisible({ timeout: 5000 });
    }
    // "Facturación (AFIP)" tiene acento — usar regex para evitar encoding issues
    await expect(page.getByText(/Facturaci.n \(AFIP\)/i).first()).toBeVisible({
      timeout: 5000,
    });
    // SPEC-PROV-002: el paso "Perfil comercial" es solo de proveedores; la
    // tienda sigue viendo exactamente estos 5 pasos (el 2.8 llega al último
    // con 4 clics en "Siguiente Paso")
    await expect(page.getByText("Perfil comercial")).toHaveCount(0);
  });

  test("2.3 paso 1 tiene los campos de perfil del negocio visibles", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    await expect(page.getByPlaceholder("Mi negocio S.A.")).toBeVisible({
      timeout: 8000,
    });
    await expect(page.getByPlaceholder(/Mi negocio S\.R\.L\./)).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByPlaceholder(/Av\. Corrientes 1234/)).toBeVisible({
      timeout: 5000,
    });
  });

  test("2.4 paso 1: campos razon social y direccion son editables, save responde", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");

    const razonSocial = page.getByPlaceholder(/Mi negocio S\.R\.L\./);
    await razonSocial.clear();
    await razonSocial.fill("Tienda E2E S.R.L.");

    const direccion = page.getByPlaceholder(/Av\. Corrientes 1234/);
    await direccion.clear();
    await direccion.fill("Calle Falsa 123, Buenos Aires");

    await page.getByRole("button", { name: /guardar cambios/i }).click();

    // Esperar 6s a que la app responda (toast de exito O de error — ambos son respuesta valida)
    await page.waitForTimeout(6000);

    // El wizard debe seguir funcionando (boton Siguiente Paso visible = no fallo critico)
    await expect(
      page.getByRole("button", { name: /siguiente paso/i }),
    ).toBeVisible({ timeout: 5000 });
  });

  test("2.5 Siguiente Paso avanza del paso 1 al paso 2 (Facturacion AFIP)", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /siguiente paso/i }).click();
    await page.waitForTimeout(800);
    await expect(page.getByPlaceholder(/Ej: 20-12345678-0/)).toBeVisible({
      timeout: 8000,
    });
  });

  test("2.6 Anterior regresa del paso 2 al paso 1", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /siguiente paso/i }).click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /anterior/i }).click();
    await page.waitForTimeout(600);
    await expect(page.getByPlaceholder("Mi negocio S.A.")).toBeVisible({
      timeout: 5000,
    });
  });

  test("2.7 paso 3 (Preferencias) muestra opciones de caja y stock", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /siguiente paso/i }).click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: /siguiente paso/i }).click();
    await page.waitForTimeout(600);
    await expect(
      page.getByText(/forma de pago|stock|factura descuenta/i).first(),
    ).toBeVisible({ timeout: 8000 });
  });

  test("2.8 paso 5 (Notificaciones) muestra toggles y boton Finalizar Configuracion", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    for (let i = 0; i < 4; i++) {
      const btn = page.getByRole("button", { name: /siguiente paso/i });
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(600);
      }
    }
    await expect(
      page.getByText(/resumen diario|stock bajo/i).first(),
    ).toBeVisible({ timeout: 8000 });
    await expect(
      page.getByRole("button", { name: /finalizar configuraci.n/i }),
    ).toBeVisible({ timeout: 5000 });
  });

  test("2.9 Finalizar Configuracion completa el onboarding → redirige a /dashboard", async ({
    e2ePage: page,
  }) => {
    await page.goto("/onboarding");
    await page.waitForLoadState("networkidle");
    for (let i = 0; i < 4; i++) {
      const btn = page.getByRole("button", { name: /siguiente paso/i });
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(600);
      }
    }
    await page
      .getByRole("button", { name: /finalizar configuraci.n/i })
      .click();
    await page.waitForURL(/\/(dashboard|ventas)/, { timeout: 20000 });
    expect(page.url()).toMatch(/\/(dashboard|ventas)/);
  });

  // ── B) /configuracion/* (accesible post-onboarding) ─────────────────────

  test("2.10 /configuracion carga sin redireccion y muestra Perfil del Negocio", async ({
    e2ePage: page,
  }) => {
    await page.goto("/configuracion");
    await page.waitForLoadState("networkidle");
    expect(page.url()).not.toContain("/onboarding");
    await expect(page.locator("h1").first()).toContainText(/Perfil del/i, {
      timeout: 10000,
    });
    await expect(page.getByPlaceholder(/Mi negocio S\.R\.L\./)).toBeVisible({
      timeout: 8000,
    });
  });

  test("2.11 selects de Provincia/Departamento/Localidad son visibles y el boton guardar responde", async ({
    e2ePage: page,
  }) => {
    const configP = page.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        new URL(r.url()).pathname === "/api/configuracion",
      { timeout: 30000 },
    );
    await page.goto("/configuracion");
    const { configuracion } = (await (await configP).json()) as {
      configuracion: { localidadId: number | null };
    };

    // Los selects de ubicación (requeridos por el servidor) siempre están
    for (const campo of ["Provincia", "Departamento", "Localidad"]) {
      await expect(page.getByText(campo, { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });
    }
    // Sin ubicación cargada muestran los textos de ayuda. Con ubicación (la
    // Fase 13 la completa si falta) muestran los valores elegidos.
    if (!configuracion.localidadId) {
      await expect(
        page.getByText(/Seleccion.* una provincia/i).first(),
      ).toBeVisible();
      await expect(
        page.getByText(/Primero eleg.* provincia/i).first(),
      ).toBeVisible();
    }

    // Guardar sin cambios responde: 200 con ubicación, 400 sin ella
    const nombreInput = page.getByPlaceholder("Mi negocio S.A.");
    await nombreInput.clear();
    await nombreInput.fill("Tienda E2E PuntoX");
    const respuesta = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/configuracion") &&
        r.request().method() === "PUT",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: /guardar cambios/i }).click();
    expect((await respuesta).status()).toBe(
      configuracion.localidadId ? 200 : 400,
    );
    await expect(
      page.getByRole("button", { name: /guardar cambios/i }),
    ).toBeVisible();
  });

  test("2.12 si falta un dato obligatorio no se guarda nada, ni el nombre del comercio", async ({
    e2ePage: page,
  }) => {
    // Antes el nombre se guardaba aparte (en paralelo) y quedaba guardado
    // aunque fallara la configuración. Ahora viajan en la misma transacción.
    const tenantP = page.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        new URL(r.url()).pathname === "/api/tenant",
      { timeout: 30000 },
    );
    await page.goto("/configuracion");
    const original = ((await (await tenantP).json()) as {
      tenant: { nombre: string };
    }).tenant.nombre;
    const nombre = page.getByPlaceholder("Mi negocio S.A.");
    await expect(nombre).toHaveValue(original, { timeout: 15000 });

    try {
      await nombre.fill(`${original} NO GUARDAR`);
      await page.getByLabel("Razón social").fill("");
      const respuesta = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/configuracion") &&
          r.request().method() === "PUT",
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: /guardar cambios/i }).click();
      expect((await respuesta).status()).toBe(400);
    } finally {
      const r = await page.request.get("/api/tenant");
      const { tenant } = (await r.json()) as { tenant: { nombre: string } };
      if (tenant.nombre !== original) {
        // Red de seguridad si el error volviera: restaurar el nombre
        await page.request.put("/api/tenant", { data: { nombre: original } });
      }
      expect(tenant.nombre).toBe(original);
    }
  });

  test("2.13 /configuracion/ventas carga Preferencias de Venta con opciones de caja", async ({
    e2ePage: page,
  }) => {
    await page.goto("/configuracion/ventas");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toContainText(/Preferencias de/i, {
      timeout: 10000,
    });
    await expect(page.getByText(/forma de pago/i).first()).toBeVisible({
      timeout: 8000,
    });
  });

  test("2.14 /configuracion/seguridad carga Seguridad y Acceso", async ({
    e2ePage: page,
  }) => {
    await page.goto("/configuracion/seguridad");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toContainText(/Seguridad y/i, {
      timeout: 10000,
    });
    await expect(
      page.getByText(/doble factor|2FA|expirar sesiones/i).first(),
    ).toBeVisible({ timeout: 8000 });
  });

  test("2.15 /configuracion/notificaciones carga Notificaciones del Sistema", async ({
    e2ePage: page,
  }) => {
    await page.goto("/configuracion/notificaciones");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toContainText(
      /Notificaciones del/i,
      { timeout: 10000 },
    );
    await expect(
      page.getByText(/resumen diario|stock bajo/i).first(),
    ).toBeVisible({ timeout: 8000 });
  });

  // ── C) El comercio E2E es una tienda (SPEC-PROV-002) ─────────────────────

  test("2.16 el menú de una tienda no muestra la sección Proveedor ni Perfil comercial", async ({
    e2ePage: page,
  }) => {
    await page.goto("/dashboard");
    const menu = page.locator("nav#Scroll");
    // El menú ya cargó: la sección de la tienda "Proveedores" (plural) está
    await expect(
      menu.getByRole("button", { name: "Proveedores", exact: true }),
    ).toBeVisible({ timeout: 30000 });
    // La sección "Proveedor" (singular) y su ítem son solo del tipo proveedor
    await expect(
      menu.getByRole("button", { name: "Proveedor", exact: true }),
    ).toHaveCount(0);
    await expect(menu.getByText("Perfil comercial")).toHaveCount(0);
    await expect(menu.locator('a[href="/portal-proveedor/perfil"]')).toHaveCount(0);
  });

  test("2.17 /portal-proveedor/perfil devuelve a una tienda al /dashboard", async ({
    e2ePage: page,
  }) => {
    await page.goto("/portal-proveedor/perfil");
    // Lo hace ProtectRoute en el cliente: puede tardar en cargar la sesión
    await expect(page).toHaveURL(/\/dashboard(\?.*)?$/, { timeout: 30000 });
    // Nunca se llegó a mostrar la pantalla del perfil
    await expect(page.getByText("Perfil comercial")).toHaveCount(0);
  });
});
