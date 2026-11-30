/**
 * Fase 6 — Proveedores (ver README-fase-06.md). Cobertura liviana: esta parte
 * va a cambiar con el Portal de Proveedores.
 *
 * "Proveedor Test E2E" queda activo (lo usa la Fase 9, Compras); la edición y
 * la baja usan un proveedor temporal.
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";

const BUSCADOR = "Buscar por Razón Social, CUIT o Email";
const PERMANENTE = {
  razonSocial: "Proveedor Test E2E",
  cuit: "30-99887766-7",
  mail: "proveedor.test@e2e.com",
};
const marca = Date.now();
const TEMPORAL = {
  razonSocial: `Proveedor Temporal ${marca}`,
  cuit: "30-50001091-2",
  mail: `proveedor.temporal.${marca}@e2e.com`,
};

async function elegirPrimera(page: Page, placeholder: string) {
  const trigger = page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: placeholder })
    .first();
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const lista = page.locator('[role="listbox"]').last();
  const opcion = lista.locator('[role="option"]').first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400); // animación del desplegable
  await opcion.click({ force: true });
  await lista.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

async function irAAlta(page: Page) {
  await page.goto("/proveedores/new");
  await expect(page.getByPlaceholder("Empresa S.A.")).toBeVisible({
    timeout: 30000,
  });
  await page.waitForLoadState("networkidle");
}

async function crear(page: Page, p: typeof PERMANENTE) {
  await irAAlta(page);
  await page.getByPlaceholder("Empresa S.A.").fill(p.razonSocial);
  await page.getByPlaceholder("30-12345678-9").fill(p.cuit);
  await page.getByPlaceholder("contacto@empresa.com").fill(p.mail);
  await page.getByPlaceholder("+54 11 1234-5678").fill("011-4444-5555");
  await page.getByPlaceholder("Calle 123").fill("Av. Corrientes 1234");
  await elegirPrimera(page, "Selecciona una provincia");
  await elegirPrimera(page, "Selecciona un departamento");
  await elegirPrimera(page, "Selecciona una localidad");
  await elegirPrimera(page, "Condición frente al IVA");
  await page.getByRole("button", { name: "Guardar" }).click();
}

async function buscar(page: Page, texto: string) {
  await page.goto("/proveedores");
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/proveedores") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page.getByPlaceholder(BUSCADOR).fill(texto);
  await respuesta;
  await page.waitForTimeout(500); // render
}

const fila = (page: Page, texto: string) =>
  page.getByRole("row").filter({ hasText: texto }).first();

test.describe.serial("Fase 6 — Proveedores", () => {
  test("6.1 /proveedores muestra la tabla con buscador", async ({
    e2ePage: page,
  }) => {
    await page.goto("/proveedores");
    await expect(page.getByPlaceholder(BUSCADOR)).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("button", { name: "Nuevo Proveedor" }),
    ).toBeVisible();
  });

  test("6.2 y 6.6 el formulario exige los datos obligatorios", async ({
    e2ePage: page,
  }) => {
    await irAAlta(page);
    for (const p of ["30-12345678-9", "contacto@empresa.com", "Calle 123"]) {
      await expect(page.getByPlaceholder(p)).toBeVisible();
    }
    const guardar = page.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeDisabled();
    await page.getByPlaceholder("30-12345678-9").fill(TEMPORAL.cuit);
    await expect(guardar).toBeDisabled(); // sin razón social
  });

  test("CUIT: no acepta letras ni un dígito verificador incorrecto", async ({
    e2ePage: page,
  }) => {
    await irAAlta(page);
    const cuit = page.getByPlaceholder("30-12345678-9");
    await cuit.pressSequentially("30abc5");
    await expect(cuit).toHaveValue("305");
    await cuit.fill("30-99887766-5");
    await expect(page.getByText(/El CUIT no es válido/)).toBeVisible();
    await cuit.fill(PERMANENTE.cuit);
    await expect(page.getByText(/El CUIT no es válido/)).toHaveCount(0);
  });

  test("asegura el proveedor permanente 'Proveedor Test E2E' (Fase 9)", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await buscar(page, PERMANENTE.razonSocial);
    if (await fila(page, PERMANENTE.razonSocial).count()) return;
    await crear(page, PERMANENTE);
    await expect(
      page.getByText(/Proveedor creado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });
  });

  test("6.3 y 6.4 crear un proveedor → se encuentra por nombre y CUIT", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await crear(page, TEMPORAL);
    await expect(
      page.getByText(/Proveedor creado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });
    await buscar(page, TEMPORAL.razonSocial);
    await expect(fila(page, TEMPORAL.razonSocial)).toBeVisible();
    await buscar(page, TEMPORAL.cuit);
    await expect(fila(page, TEMPORAL.razonSocial)).toBeVisible();
  });

  test("un email ya registrado no se puede repetir", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await crear(page, { ...TEMPORAL, razonSocial: "Repetido E2E" });
    await expect(
      page.getByText("El correo ya está registrado para otro proveedor").first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test("6.5 editar el teléfono: carga ese proveedor y se ve en la tabla", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await buscar(page, TEMPORAL.razonSocial);
    await fila(page, TEMPORAL.razonSocial)
      .getByRole("button", { name: "Editar Proveedor" })
      .click();
    await page.waitForURL(/\/proveedores\/\d+/, { timeout: 20000 });
    await expect(page.getByPlaceholder("Empresa S.A.")).toHaveValue(
      TEMPORAL.razonSocial,
      { timeout: 20000 },
    );
    await expect(page.getByPlaceholder("contacto@empresa.com")).toHaveValue(
      TEMPORAL.mail,
    );
    const actualizar = page.getByRole("button", { name: "Actualizar" });
    await expect(actualizar).toBeEnabled();
    await page.getByPlaceholder("+54 11 1234-5678").fill("011-2222-3333");
    await actualizar.click();
    await expect(
      page.getByText(/actualizado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });

    await buscar(page, TEMPORAL.razonSocial);
    await expect(fila(page, TEMPORAL.razonSocial)).toContainText("011-2222-3333");
  });

  test("6.7 'Más opciones' muestra acciones", async ({ e2ePage: page }) => {
    await page.goto("/proveedores");
    await page
      .getByRole("button", { name: /Más opciones/i })
      .first()
      .click({ timeout: 30000 });
    await expect(page.getByRole("menuitem").first()).toBeVisible();
  });

  test("6.8 y 6.9 la cuenta corriente del proveedor se abre desde la tabla", async ({
    e2ePage: page,
  }) => {
    await buscar(page, PERMANENTE.razonSocial);
    await fila(page, PERMANENTE.razonSocial)
      .getByRole("button", { name: /cuenta corriente/i })
      .click();
    await page.waitForURL(/cuentas-corrientes\?proveedorId=\d+/, {
      timeout: 20000,
    });
    // Queda elegido en el buscador y se puede registrar un pago
    await expect(
      page.getByPlaceholder(/Buscar por Razón Social o CUIT/),
    ).toHaveValue(PERMANENTE.razonSocial, { timeout: 30000 });
    await expect(
      page.getByRole("button", { name: "Pagar Cta. Cte." }),
    ).toBeVisible();
  });

  test("6.10 desactivar el proveedor temporal → desaparece de la tabla", async ({
    e2ePage: page,
  }) => {
    await buscar(page, TEMPORAL.razonSocial);
    await fila(page, TEMPORAL.razonSocial)
      .getByRole("button", { name: "Desactivar Proveedor" })
      .click();
    await expect(
      page.getByText("Proveedor desactivado correctamente").first(),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("row").filter({ hasText: TEMPORAL.razonSocial }),
    ).toHaveCount(0, { timeout: 15000 });
  });
});
