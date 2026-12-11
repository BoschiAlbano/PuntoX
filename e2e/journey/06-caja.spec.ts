/**
 * Fase 7 — Operación de Caja (ver README-fase-07.md).
 * Al terminar la caja queda ABIERTA para la Fase 8 (Ventas).
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";

const CONCEPTO = "Concepto E2E";
const GASTO = `Gasto Test E2E ${Date.now()}`;

const cajaCerrada = (page: Page) => page.getByText("La caja está cerrada");
const botonCerrar = (page: Page) =>
  page.getByRole("button", { name: "Cerrar Caja", exact: true });

/** Va a /caja y espera a saber si está abierta o cerrada. */
async function irACaja(page: Page): Promise<"abierta" | "cerrada"> {
  await page.goto("/caja");
  await expect(cajaCerrada(page).or(botonCerrar(page))).toBeVisible({
    timeout: 30000,
  });
  return (await cajaCerrada(page).isVisible()) ? "cerrada" : "abierta";
}

/** Abre el modal de apertura desde el estado "caja cerrada". */
async function abrirModalApertura(page: Page) {
  await page.getByRole("button", { name: "Abrir Caja" }).first().click();
  const modal = page.getByRole("dialog");
  await expect(
    modal.getByRole("heading", { name: "Abrir Caja" }),
  ).toBeVisible();
  return modal;
}

async function abrirCaja(page: Page) {
  const modal = await abrirModalApertura(page);
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  await modal.getByRole("button", { name: "Abrir Caja" }).click();
  await expect(botonCerrar(page)).toBeVisible({ timeout: 20000 });
}

async function cerrarCaja(page: Page, montoContado: string) {
  await botonCerrar(page).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Cierre de Caja")).toBeVisible();
  await modal.getByLabel("Efectivo contado en la caja").fill(montoContado);
  // SPEC-CAJA-001: si el contado no coincide con el esperado, el cierre exige motivo.
  const motivo = modal.getByLabel("Motivo de la diferencia");
  if (await motivo.isVisible()) {
    await motivo.fill("Cierre de prueba E2E");
  }
  await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
  await expect(
    page.getByText("La caja se cerró exitosamente").first(),
  ).toBeVisible({ timeout: 20000 });
  await expect(cajaCerrada(page)).toBeVisible({ timeout: 20000 });
}

test.describe.serial("Fase 7 — Caja", () => {
  test("7.1 /caja muestra el estado (abierta o cerrada)", async ({
    e2ePage: page,
  }) => {
    const estado = await irACaja(page);
    // Se parte de una caja cerrada para probar la apertura
    if (estado === "abierta") await cerrarCaja(page, "0");
  });

  test("7.2 'Abrir Caja' abre el modal", async ({ e2ePage: page }) => {
    await irACaja(page);
    const modal = await abrirModalApertura(page);
    await expect(
      modal.getByLabel("Monto inicial para abrir la caja"),
    ).toBeVisible();
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("7.5 monto inicial vacío → validación (o fijo en 0 si no se permite cargarlo)", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    const modal = await abrirModalApertura(page);
    const monto = modal.getByLabel("Monto inicial para abrir la caja");
    if (await monto.isEnabled()) {
      await monto.fill("");
      await modal.getByRole("button", { name: "Abrir Caja" }).click();
      await expect(page.getByText("Monto inicial inválido").first()).toBeVisible();
    } else {
      await expect(
        modal.getByText("El monto inicial está configurado en 0."),
      ).toBeVisible();
    }
  });

  test("7.3 y 7.4 abrir la caja → aparece 'Cerrar Caja'", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    await abrirCaja(page);
    await expect(cajaCerrada(page)).toHaveCount(0);
  });

  test("7.6 /caja/gastos muestra la tabla", async ({ e2ePage: page }) => {
    await page.goto("/caja/gastos");
    await expect(page.getByPlaceholder("Buscar gasto...")).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("button", { name: "Nuevo Gasto" }).first(),
    ).toBeVisible();
  });

  test("7.9, 7.10, 7.7 y 7.8 gasto: validaciones, alta y aparece en la lista", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/caja/gastos");
    await page.getByRole("button", { name: "Nuevo Gasto" }).first().click();
    const modal = page.getByRole("dialog").filter({ hasText: "Registrar Gasto" });
    await expect(modal).toBeVisible({ timeout: 10000 });
    const guardar = modal.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeDisabled();

    // Concepto: se crea la primera vez
    const select = modal.getByRole("button", { name: /Concepto/ }).first();
    await select.click();
    // El desplegable queda fuera del árbol accesible del modal: se busca por
    // atributo y texto (getByRole no lo encuentra)
    const opcion = page
      .locator('[role="option"]')
      .filter({ hasText: CONCEPTO })
      .first();
    const existe = await opcion
      .waitFor({ state: "visible", timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (!existe) {
      await page.keyboard.press("Escape");
      await modal.getByRole("button", { name: "Nuevo concepto" }).click();
      const nuevo = page.getByRole("dialog").filter({ hasText: "Nuevo Concepto" });
      await nuevo.getByLabel("Descripción").fill(CONCEPTO);
      await nuevo.getByRole("button", { name: "Guardar" }).click();
      await expect(page.getByText("Concepto creado").first()).toBeVisible({
        timeout: 15000,
      });
      await select.click();
    }
    await opcion.click();

    // Monto: sin descripción o con monto 0 no se puede guardar
    await modal.getByRole("button", { name: "Agregar Pago" }).click();
    const monto = modal.getByLabel("Monto");
    await monto.fill("200");
    await expect(guardar).toBeDisabled(); // 7.9: falta la descripción
    await modal.getByLabel("Descripción").fill(GASTO);
    await monto.fill("0");
    await expect(guardar).toBeDisabled(); // 7.10: monto 0
    await monto.fill("200");
    await expect(guardar).toBeEnabled();
    // La caja abrió en $0: avisa que el efectivo no alcanza, pero deja guardar
    await expect(
      modal.getByText(/El pago en efectivo supera lo que hay en la caja/),
    ).toBeVisible();

    await guardar.click();
    await expect(page.getByText("Gasto registrado").first()).toBeVisible({
      timeout: 20000,
    });
    const fila = page.getByRole("row").filter({ hasText: GASTO });
    await expect(fila).toBeVisible({ timeout: 15000 });
    await expect(fila).toContainText("200,00");
  });

  test("7.11 /caja/cobros carga", async ({ e2ePage: page }) => {
    await page.goto("/caja/cobros");
    await expect(page).toHaveURL(/\/caja\/cobros/);
    await expect(page.getByPlaceholder(/buscar/i).first()).toBeVisible({
      timeout: 30000,
    });
  });

  test("7.12 y 7.15 cierre: exige el monto, no acepta letras y muestra la diferencia", async ({
    e2ePage: page,
  }) => {
    expect(await irACaja(page)).toBe("abierta");
    await botonCerrar(page).click();
    const modal = page.getByRole("dialog");
    await expect(modal.getByText("Cierre de Caja")).toBeVisible();
    const conteo = modal.getByLabel("Efectivo contado en la caja");
    const confirmar = modal.getByRole("button", { name: "Confirmar Cierre" });
    await expect(confirmar).toBeDisabled(); // vacío: no se puede cerrar
    await conteo.pressSequentially("abc");
    await expect(conteo).toHaveValue("");
    await conteo.fill("100");
    await expect(modal.getByText(/Diferencia:/)).toBeVisible();
    await conteo.fill("0"); // 0 es un monto válido
    await expect(confirmar).toBeEnabled();
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(botonCerrar(page)).toBeVisible();
  });

  test("7.13 y 7.14 cerrar la caja → vuelve 'Abrir Caja'", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    await cerrarCaja(page, "0");
    await expect(
      page.getByRole("button", { name: "Abrir Caja" }).first(),
    ).toBeVisible();
  });

  test("7.16 el historial muestra la caja cerrada", async ({
    e2ePage: page,
  }) => {
    await page.goto("/caja/historial");
    await expect(
      page.getByRole("row").filter({ hasText: /cerrada/i }).first(),
    ).toBeVisible({ timeout: 30000 });
  });

  test("final: la caja queda abierta para la Fase 8", async ({
    e2ePage: page,
  }) => {
    if ((await irACaja(page)) === "cerrada") await abrirCaja(page);
    await expect(botonCerrar(page)).toBeVisible();
  });
});
