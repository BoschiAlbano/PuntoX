/** Helpers del formulario de producto, compartidos entre fases. */
import { expect, type Page } from "@playwright/test";

export async function fillAutocomplete(
  page: Page,
  placeholder: string,
  searchText: string,
) {
  const input = page.getByPlaceholder(placeholder);
  await input.click();
  await input.fill(searchText);
  // Esperar listbox de sugerencias
  await page.waitForSelector('[role="option"]', { timeout: 8000 });
  await page
    .locator('[role="option"]')
    .filter({ hasText: searchText })
    .first()
    .click();
  await page.waitForTimeout(300);
}

// ── Helper: llenar todos los campos requeridos del formulario de producto ─────
export async function fillProductForm(
  page: Page,
  opts: {
    descripcion: string;
    codigoBarras: string;
    precioCosto?: string;
  },
) {
  // Descripcion (placeholder: "Nombre del producto")
  await page.getByPlaceholder("Nombre del producto").fill(opts.descripcion);

  // Codigo de Barras (placeholder: "Ej: 7790001234567") — requerido
  await page.getByPlaceholder("Ej: 7790001234567").fill(opts.codigoBarras);

  // Marca (Autocomplete)
  await fillAutocomplete(page, "Seleccione una marca", "Marca E2E");

  // Rubro (Autocomplete)
  await fillAutocomplete(page, "Seleccione un rubro", "Rubro E2E");

  // Unidad de Medida (Autocomplete)
  await fillAutocomplete(page, "Seleccione unidad", "Un");

  // IVA (Select con portal dialog)
  const ivaButton = page.getByPlaceholder(/Seleccione IVA/i);
  if (await ivaButton.isVisible().catch(() => false)) {
    await ivaButton.click();
  } else {
    // El trigger del Select de IVA es un button con aria-haspopup
    const ivaTrigger = page.locator('[aria-haspopup="listbox"]').filter({
      has: page.locator(':text("IVA"), :text("Seleccione IVA")'),
    });
    if (await ivaTrigger.isVisible().catch(() => false)) {
      await ivaTrigger.click();
    } else {
      // Fallback: el primer select sin valor aun
      await page
        .locator('[aria-haspopup="listbox"]')
        .first()
        .click({ force: true });
    }
  }
  // Las opciones del select IVA aparecen en dialog portal o listbox
  const ivaOption = page.locator('[role="option"]').first();
  await expect(ivaOption).toBeVisible({ timeout: 8000 });
  await ivaOption.click();
  await page.waitForTimeout(300);

  // Precio Costo
  if (opts.precioCosto) {
    const precioCostoInput = page.locator('input[placeholder="0,00"]').first();
    await precioCostoInput.click({ clickCount: 3 }); // Seleccionar todo
    await precioCostoInput.fill(opts.precioCosto);
    await page.waitForTimeout(300);
  }
}
