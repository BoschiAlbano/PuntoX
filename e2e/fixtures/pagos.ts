import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Elige una opción de un desplegable. La lista queda fuera del árbol accesible
 * de los modales, por eso se busca por atributo.
 */
export async function elegirOpcion(page: Page, disparador: Locator, texto: string) {
  await disparador.click();
  const opcion = page
    .locator('[role="option"]')
    .filter({ hasText: new RegExp(`^${texto}$`) })
    .filter({ visible: true })
    .first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await opcion.click();
  await expect(page.locator('[role="option"]').filter({ visible: true })).toHaveCount(0);
}

/** Selector del medio en Ventas y Compras (hay copias ocultas para móvil). */
export const selectorMedio = (page: Page) =>
  page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Método" })
    .filter({ visible: true })
    .first();

export const elegirMedio = (page: Page, texto: string) =>
  elegirOpcion(page, selectorMedio(page), texto);

export async function agregarPago(page: Page, monto: string) {
  await page.getByLabel("Monto", { exact: true }).filter({ visible: true }).first().fill(monto);
  await page.getByRole("button", { name: "Agregar pago" }).click();
}

export interface CajaApi {
  Id: number;
  SucursalId: number;
  TotalEntradaTarjeta: string | number;
  TotalSalidaTarjeta: string | number;
  TotalEntradaTransf: string | number;
  TotalSalidaTransf: string | number;
}

/** La caja abierta que carga la pantalla que se abre en `abrir`. */
export async function cajaAbierta(page: Page, abrir: () => Promise<unknown>): Promise<CajaApi> {
  const respuesta = page.waitForResponse((r) => r.url().includes("/api/caja?soloAbierta=true"), {
    timeout: 30000,
  });
  await abrir();
  return (await (await respuesta).json()).caja;
}
