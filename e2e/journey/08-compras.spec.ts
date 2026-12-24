/**
 * Fase 9 — Compras (ver README-fase-09.md). Cobertura liviana: esta parte va a
 * cambiar con el Portal de Proveedores. Necesita la caja abierta, "Proveedor
 * Test E2E" (Fase 6) y "Producto E2E Dos" (costo $500, Fase 8).
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";
import { agregarPago, cajaAbierta, elegirMedio } from "../fixtures/pagos";

const PRODUCTO = { nombre: "Producto E2E Dos", barras: "7790001110004" };
const PROVEEDOR = "Proveedor Test E2E";

async function irACompras(page: Page) {
  await page.goto("/compras");
  await expect(page.locator("#product-search-compras-input")).toBeVisible({
    timeout: 30000,
  });
  // Con la caja abierta (si no, el botón sería "Abrir Caja")
  await expect(
    page.getByRole("button", {
      name: /Seleccionar proveedor|Completar pago|Confirmar compra/,
    }),
  ).toBeVisible({ timeout: 30000 });
}

/** Agrega por código de barras y devuelve el stock actual del producto. */
async function agregarProducto(page: Page): Promise<number> {
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/compras/productos") &&
      r.url().includes(PRODUCTO.barras),
    { timeout: 30000 },
  );
  const buscador = page.locator("#product-search-compras-input");
  await buscador.fill(PRODUCTO.barras);
  await buscador.press("Enter");
  const { data } = await (await respuesta).json();
  await expect(
    page.getByText(PRODUCTO.nombre).filter({ visible: true }).first(),
  ).toBeVisible({ timeout: 15000 });
  return Number(data[0].Stock);
}

async function elegirProveedor(page: Page) {
  await page.getByRole("button", { name: "Buscar proveedor..." }).click();
  const modal = page.getByRole("dialog");
  await modal
    .getByPlaceholder("Buscar por Razón Social, CUIT...")
    .fill(PROVEEDOR);
  await modal.getByRole("row").filter({ hasText: PROVEEDOR }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const total = (page: Page, importe: string) =>
  page.getByText(`$${importe}`, { exact: true }).filter({ visible: true }).first();

test.describe.serial("Fase 9 — Compras", () => {
  test("9.1 y 9.2 la pantalla de compra carga y no deja confirmar vacía", async ({
    e2ePage: page,
  }) => {
    await irACompras(page);
    await expect(
      page.getByRole("button", { name: /Seleccionar proveedor/ }),
    ).toBeDisabled();
  });

  test("9.3 a 9.7: compra con proveedor → suma stock", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    // La caja que carga la pantalla (para saber el efectivo disponible)
    const respuestaCaja = page.waitForResponse(
      (r) => r.url().includes("/api/caja?soloAbierta=true"),
      { timeout: 30000 },
    );
    await irACompras(page);
    const stockAntes = await agregarProducto(page);

    // 9.7 sin proveedor no se puede confirmar
    await expect(
      page.getByRole("button", { name: /Seleccionar proveedor/ }),
    ).toBeDisabled();

    // 9.4 / 9.5 cantidad 10 a $500
    const cantidad = page.locator('input[placeholder="0"]:visible').first();
    await cantidad.fill("10");
    await page.locator('input[aria-label="Costo unitario"]:visible').first().fill("500");
    await expect(total(page, "5.000,00")).toBeVisible();
    // 9.8 cantidad 0: no se aplica, la compra no queda en cero
    await cantidad.fill("0");
    await expect(total(page, "5.000,00")).toBeVisible();
    await cantidad.fill("10");

    await elegirProveedor(page); // 9.3
    // Pago en efectivo de $5000: si supera el efectivo de la caja, avisa
    await page.getByRole("button", { name: "Agregar pago" }).click();
    const { caja } = await (await respuestaCaja).json();
    const disponible =
      Number(caja.MontoInicial) +
      Number(caja.TotalEntradaEfectivo) -
      Number(caja.TotalSalidaEfectivo);
    const aviso = page.getByText(/El pago en efectivo supera lo que hay en la caja/);
    if (disponible < 5000) await expect(aviso).toBeVisible();
    else await expect(aviso).toHaveCount(0);

    const respuesta = page.waitForResponse(
      (r) => r.url().endsWith("/api/compras") && r.request().method() === "POST",
      { timeout: 40000 },
    );
    await page.getByRole("button", { name: "Confirmar compra" }).click(); // 9.6
    const creada = await respuesta;
    expect(creada.status()).toBe(201);
    expect((await creada.json()).comprobante.total).toBe(5000);
    await expect(page.getByText("Compra registrada").first()).toBeVisible();

    // El stock subió en 10
    await irACompras(page);
    expect(await agregarProducto(page)).toBe(stockAntes + 10);
  });

  test("9.9 compra con tarjeta y transferencia, y cierre de caja con esos importes (SPEC-PAGO-001)", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(180_000);
    const antes = await cajaAbierta(page, () => irACompras(page));
    await agregarProducto(page);
    await page.locator('input[placeholder="0"]:visible').first().fill("2");
    await page.locator('input[aria-label="Costo unitario"]:visible').first().fill("500");
    await expect(total(page, "1.000,00")).toBeVisible();
    await elegirProveedor(page);
    await elegirMedio(page, "Tarjeta");
    await page.getByRole("button", { name: "Crédito", exact: true }).click();
    await agregarPago(page, "600");
    await elegirMedio(page, "Transferencia");
    await agregarPago(page, "400");
    const respuesta = page.waitForResponse(
      (r) => r.url().endsWith("/api/compras") && r.request().method() === "POST",
      { timeout: 40000 },
    );
    await page.getByRole("button", { name: "Confirmar compra" }).click();
    const creada = await respuesta;
    expect(creada.status(), await creada.text()).toBe(201);
    expect(creada.request().postDataJSON().formasPago).toEqual([
      { tipoPago: 2, monto: 600, tipoTarjeta: "CREDITO" },
      { tipoPago: 5, monto: 400 },
    ]);

    // Cierre de la caja
    await page.goto("/caja");
    const cerrar = page.getByRole("button", { name: "Cerrar Caja", exact: true });
    await cerrar.click({ timeout: 30000 });
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Efectivo contado en la caja").fill("0");
    const motivo = modal.getByLabel("Motivo de la diferencia");
    if (await motivo.isVisible()) await motivo.fill("Cierre de prueba E2E");
    await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
    await expect(page.getByText("La caja se cerró exitosamente").first()).toBeVisible({ timeout: 20000 });

    // Se reabre enseguida: las fases que siguen necesitan la caja abierta
    await page.getByRole("button", { name: "Abrir Caja", exact: true }).first().click({ timeout: 20000 });
    const apertura = page.getByRole("dialog");
    const inicial = apertura.getByLabel("Monto inicial para abrir la caja");
    if (await inicial.isEnabled()) await inicial.fill("5000");
    await apertura.getByRole("button", { name: "Abrir Caja", exact: true }).click();
    await expect(cerrar).toBeVisible({ timeout: 20000 });

    const res = await page.request.get(
      `/api/caja?id=${antes.Id}&historial=true&sucursalId=${antes.SucursalId}`,
    );
    expect(res.status(), await res.text()).toBe(200);
    const { caja: cerrada } = await res.json();
    expect(Number(cerrada.TotalSalidaTarjeta) - Number(antes.TotalSalidaTarjeta)).toBeCloseTo(600, 2);
    expect(Number(cerrada.TotalSalidaTransf) - Number(antes.TotalSalidaTransf)).toBeCloseTo(400, 2);
    expect(Number(cerrada.TotalEntradaTarjeta)).toBe(Number(antes.TotalEntradaTarjeta));
  });
});
