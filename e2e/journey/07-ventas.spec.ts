/**
 * Fase 8 — Venta completa, Nota de Débito y Nota de Crédito
 * (ver README-fase-08.md). Necesita la caja abierta (Fase 7), el cliente
 * "Cliente Test E2E" y "Producto E2E" (Fase 4). El comercio E2E no usa ARCA.
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";
import { fillProductForm } from "../fixtures/productos";

const P1 = { nombre: "Producto E2E", barras: "7790001110003" }; // $1500
const P2 = { nombre: "Producto E2E Dos", barras: "7790001110004" }; // $500
const CLIENTE = "Cliente Test E2E";

/** Datos de la factura emitida, para las notas de la misma corrida. */
let factura: { id: number; numero: number } | null = null;

async function buscarEnProductos(page: Page, texto: string) {
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/productos") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page
    .getByPlaceholder("Buscar por nombre, código o barras...")
    .fill(texto);
  await respuesta;
  await page.waitForTimeout(500);
}

async function sumarStock(page: Page, nombre: string, cantidad: number) {
  // Pantalla recién cargada: así la búsqueda siempre consulta a la API
  await page.goto("/productos");
  await page.waitForLoadState("networkidle");
  await buscarEnProductos(page, nombre);
  await page
    .getByRole("button", { name: `Agregar Stock ${nombre}`, exact: true })
    .first()
    .click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Stock actual")).toBeVisible();
  await modal.locator("input").fill(String(cantidad));
  await modal.getByRole("button", { name: "Sumar Stock" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
}

async function irAVentas(page: Page) {
  await page.goto("/ventas");
  await expect(page.locator("#product-search-input")).toBeVisible({
    timeout: 30000,
  });
  // Con la caja abierta, el botón de venta (no el de "Abrir Caja")
  await expect(
    page.getByRole("button", { name: /Confirmar venta|Completar pago/ }),
  ).toBeVisible({ timeout: 30000 });
}

async function agregarProducto(page: Page, p: { nombre: string; barras: string }) {
  const buscador = page.locator("#product-search-input");
  await buscador.fill(p.barras);
  await buscador.press("Enter");
  await expect(
    page.getByRole("button", { name: `Eliminar ${p.nombre}`, exact: true }).first(),
  ).toBeAttached({ timeout: 20000 });
}

async function elegirCliente(page: Page) {
  await page.locator('[data-shortcut="cliente-trigger"]').first().click();
  const modal = page.getByRole("dialog");
  await modal.getByPlaceholder("Buscar por Nombre, DNI, Email...").fill("Cliente Test");
  await modal.getByRole("row").filter({ hasText: CLIENTE }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Un importe visible en el panel de la venta (hay copias ocultas para móvil). */
const total = (page: Page, importe: string) =>
  page
    .getByText(`$${importe}`, { exact: true })
    .filter({ visible: true })
    .first();

/** Paga el total en efectivo, confirma y devuelve el comprobante creado. */
async function cobrarEnEfectivo(page: Page, importe: string) {
  await page.getByLabel("Monto", { exact: true }).first().fill(importe);
  await page.getByRole("button", { name: "Agregar pago" }).click();
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Confirmar venta" }).click();
  const creada = await respuesta;
  expect(creada.status()).toBe(201);
  const { comprobante } = await creada.json();
  // SPEC-FISC-003: la respuesta trae el estado fiscal real. El comercio E2E no usa ARCA.
  expect(comprobante.fiscal?.estadoVisible).toBe("No aplica");
  return comprobante as {
    id: number;
    numero: number;
    total: number;
    tipoComprobante: number;
    letra: string | null;
  };
}

/** Avisos fiscales de advertencia o error: con ARCA sin usar no deben aparecer nunca. */
const avisoFiscalAdverso = (page: Page) =>
  page.getByText(
    /ARCA rechazó|por verificar en ARCA|sin autorizar en ARCA|inconsistente con ARCA|pendiente en ARCA|en proceso en ARCA/i,
  );

test.describe.serial("Fase 8 — Ventas", () => {
  test("preparación: segundo producto y stock para vender", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    await page.goto("/productos");
    await page.waitForLoadState("networkidle");
    await buscarEnProductos(page, P2.nombre);
    const existe = await page
      .getByRole("button", { name: `Desactivar ${P2.nombre}`, exact: true })
      .count();
    if (!existe) {
      await page.goto("/productos/new");
      await page.waitForLoadState("networkidle");
      await fillProductForm(page, {
        descripcion: P2.nombre,
        codigoBarras: P2.barras,
        precioCosto: "500",
      });
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(
        page.getByText(/Producto creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
    }
    await sumarStock(page, P2.nombre, 10);
    await sumarStock(page, P1.nombre, 10);
  });

  test("8.1 a 8.3 y 8.16: pantalla de venta; sin productos no se puede confirmar", async ({
    e2ePage: page,
  }) => {
    await irAVentas(page);
    await expect(page.getByText("Subtotal").first()).toBeVisible();
    await expect(page.getByText("Total", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Confirmar venta|Completar pago/ }),
    ).toBeDisabled();
  });

  test("8.4 a 8.15: carrito, cliente, descuento, pago y comprobante", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    await irAVentas(page);

    // 8.4 / 8.5 producto por código de barras
    await agregarProducto(page, P1);
    await expect(total(page, "1.500,00")).toBeVisible();
    // 8.6 cantidad 2
    await page.locator('button[aria-label="Aumentar cantidad"]:visible').first().click();
    await expect(total(page, "3.000,00")).toBeVisible();
    // 8.7 / 8.8 segundo producto y quitarlo
    await agregarProducto(page, P2);
    await expect(total(page, "3.500,00")).toBeVisible();
    await page
      .locator(`button[aria-label="Eliminar ${P2.nombre}"]:visible`)
      .first()
      .click();
    await expect(total(page, "3.000,00")).toBeVisible();

    // 8.9 cliente
    await elegirCliente(page);
    await expect(
      page.getByText(CLIENTE).filter({ visible: true }).first(),
    ).toBeVisible();

    // 8.10 / 8.11 descuento
    const descuento = page.getByTestId("descuento-input");
    await descuento.fill("10");
    await expect(total(page, "2.700,00")).toBeVisible();
    await descuento.fill("0");
    await expect(total(page, "3.000,00")).toBeVisible();
    await descuento.fill("10");

    // 8.12 / 8.13 un pago mayor al total no deja confirmar (pago exacto)
    const monto = page.getByLabel("Monto", { exact: true }).first();
    await monto.fill("5000");
    await page.getByRole("button", { name: "Agregar pago" }).click();
    await expect(
      page.getByRole("button", { name: "Completar pago" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: /Eliminar pago/ }).first().click();
    await monto.fill("2700");
    await page.getByRole("button", { name: "Agregar pago" }).click();

    // 8.14 confirmar
    const respuesta = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Confirmar venta" }).click();
    const creada = await respuesta;
    expect(creada.status()).toBe(201);
    const { comprobante } = await creada.json();
    factura = { id: comprobante.id, numero: comprobante.numero };
    expect(comprobante.total).toBe(2700);
    // SPEC-FISC-003 (T11/T12): estado fiscal real en la respuesta y toast de éxito, sin avisos de ARCA
    expect(comprobante.fiscal?.estadoVisible).toBe("No aplica");
    expect(comprobante.arcaStatus ?? null).toBeNull();
    await expect(page.getByText(/Venta registrada/).first()).toBeVisible();
    await expect(avisoFiscalAdverso(page)).toHaveCount(0);

    // 8.15 el comprobante
    await page.goto(`/comprobantes/${factura.id}`);
    await expect(
      page.getByText(`#${String(factura.numero).padStart(8, "0")}`).first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(CLIENTE).first()).toBeVisible();
    await expect(page.getByText(/2\.700,00/).first()).toBeVisible();
    await expect(page.getByText(P1.nombre).first()).toBeAttached();
  });

  test("compartir la factura: el link abre sin sesión y descarga el PDF (SPEC-COMP-002)", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.skip(!factura, "Necesita la factura del test anterior");
    test.setTimeout(120_000);
    // Sin este permiso, Chromium sin pantalla no deja copiar al portapapeles
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
    await page.goto(`/comprobantes/${factura!.id}`);

    // "Compartir" › "Copiar link": la ruta sale de la respuesta del POST
    const pedido = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes/enlace") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Compartir" }).click({ timeout: 30000 });
    await page.getByRole("menuitem", { name: "Copiar link" }).click();
    const creado = await pedido;
    expect([200, 201]).toContain(creado.status());
    const { token, ruta } = await creado.json();
    // R2: 22 caracteres base64url, sin el Id ni el número
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(ruta).toBe(`/c/${token}`);
    await expect(page.getByText("Link copiado").first()).toBeVisible();

    // Sin sesión: un contexto nuevo, sin cookies
    const anonimo = await browser.newContext({ baseURL });
    try {
      const publica = await anonimo.newPage();
      await publica.goto(ruta);
      await expect(publica).toHaveURL(new RegExp(`/c/${token}$`));
      await expect(publica.getByText(/2\.700,00/).first()).toBeVisible({
        timeout: 30000,
      });
      await expect(publica.getByText(/Cliente Test/).first()).toBeVisible();

      const descarga = publica.waitForEvent("download", { timeout: 60000 });
      await publica.getByRole("link", { name: /Descargar PDF/ }).click();
      const pdf = await descarga;
      expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);

      // El PDF en sí: tipo, noindex y que empiece como un PDF
      const res = await anonimo.request.get(
        `/api/publico/comprobantes/${token}/pdf`,
      );
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("application/pdf");
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
      expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

      // Un código inventado responde el mismo 404 que uno anulado (R3)
      const inventado = await publica.goto("/c/AAAAAAAAAAAAAAAAAAAAAA");
      expect(inventado?.status()).toBe(404);
      await expect(
        publica.getByText("Este link no está disponible"),
      ).toBeVisible();
    } finally {
      await anonimo.close();
    }
  });

  test("el mismo producto en dos renglones (precio especial) se puede vender", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await irAVentas(page);
    const respuesta = page.waitForResponse(
      (r) =>
        r.url().includes("/api/ventas/productos") &&
        r.url().includes(P1.barras),
      { timeout: 30000 },
    );
    await agregarProducto(page, P1);
    const { data } = await (await respuesta).json();
    // código*precio agrega otro renglón del mismo producto
    const buscador = page.locator("#product-search-input");
    await buscador.fill(`${data[0].Codigo}*1000`);
    await buscador.press("Enter");
    await expect(total(page, "2.500,00")).toBeVisible({ timeout: 20000 });
    const venta = await cobrarEnEfectivo(page, "2500");
    expect(venta.total).toBe(2500);
  });

  test("Nota de Débito sobre la factura", async ({ e2ePage: page }) => {
    // Cuatro cargas del detalle más la emisión: con la base remota pasa de 30 s
    test.setTimeout(90_000);
    test.skip(!factura, "Necesita la factura del test anterior");
    await page.goto(`/comprobantes/${factura!.id}`);
    await page
      .getByRole("button", { name: "Nota de Débito" })
      .click({ timeout: 30000 });
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Concepto").fill("Recargo E2E");
    await modal.getByLabel(/^Importe/).fill("121");
    await modal.getByRole("radio", { name: "Efectivo" }).check({ force: true });
    const respuestaNota = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes/nota-debito") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await modal.getByRole("button", { name: /^Emitir/ }).click();
    // SPEC-FISC-003 (T11): la nota devuelve el estado fiscal real; sin ARCA, `No aplica`
    const notaDebito = await respuestaNota;
    expect(notaDebito.status(), await notaDebito.text()).toBe(201);
    expect(
      (await notaDebito.json()).comprobante.fiscal?.estadoVisible,
    ).toBe("No aplica");

    await page.waitForURL(
      (u) =>
        /\/comprobantes\/\d+$/.test(u.pathname) &&
        !u.pathname.endsWith(`/${factura!.id}`),
      { timeout: 30000 },
    );
    await expect(page.getByText(/Nota de Débito [ABC]/).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText(/Corrige a/).first()).toBeVisible();
    await expect(page.getByText(/121,00/).first()).toBeVisible();
    await expect(avisoFiscalAdverso(page)).toHaveCount(0);

    // La factura la muestra en su lista
    await page.goto(`/comprobantes/${factura!.id}`);
    await expect(page.getByText("Notas de débito")).toBeVisible({
      timeout: 30000,
    });
  });
});

test.describe("Fase 8 — Nota de Crédito", () => {
  test("se emite desde la factura: devolución parcial y sin acreditar de más", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    // Emite su propia factura para no depender de otros tests
    await irAVentas(page);
    // El punto de venta ya no ofrece Nota de Crédito
    await page.getByRole("button", { name: /Comprobante/ }).first().click();
    await expect(page.locator('[role="option"]').first()).toBeVisible();
    await expect(
      page.locator('[role="option"]').filter({ hasText: /Nota de Cr/ }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await agregarProducto(page, P1);
    await page.locator('button[aria-label="Aumentar cantidad"]:visible').first().click();
    await expect(total(page, "3.000,00")).toBeVisible();
    const venta = await cobrarEnEfectivo(page, "3000");

    await page.goto(`/comprobantes/${venta.id}`);
    await page
      .getByRole("button", { name: "Nota de Crédito" })
      .click({ timeout: 30000 });
    const modal = page.getByRole("dialog");
    const cantidad = modal.getByLabel(`Cantidad a devolver de ${P1.nombre}`);
    const emitir = modal.getByRole("button", { name: /^Emitir/ });
    await expect(cantidad).toHaveValue("2");
    await cantidad.fill("3");
    await expect(emitir).toBeDisabled(); // más de lo facturado
    await cantidad.fill("1");
    await expect(emitir).toContainText("1.500,00");
    const respuestaNota = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes/nota-credito") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await emitir.click();
    // SPEC-FISC-003 (T11): la nota devuelve el estado fiscal real; sin ARCA, `No aplica`
    const notaCredito = await respuestaNota;
    expect(notaCredito.status(), await notaCredito.text()).toBe(201);
    expect(
      (await notaCredito.json()).comprobante.fiscal?.estadoVisible,
    ).toBe("No aplica");

    // Va a la nota emitida, con la letra y la factura que corrige
    await page.waitForURL(
      (u) =>
        /\/comprobantes\/\d+$/.test(u.pathname) &&
        !u.pathname.endsWith(`/${venta.id}`),
      { timeout: 30000 },
    );
    await expect(page.getByText(/Nota de Crédito [ABC]/).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("link", {
        name: new RegExp(`#${String(venta.numero).padStart(8, "0")}`),
      }),
    ).toHaveAttribute("href", `/comprobantes/${venta.id}`);

    // En la factura queda listada y solo resta 1 por acreditar
    await page.goto(`/comprobantes/${venta.id}`);
    await expect(page.getByText("Notas de crédito")).toBeVisible({
      timeout: 30000,
    });
    await page.getByRole("button", { name: "Nota de Crédito" }).click();
    await expect(
      page.getByRole("dialog").getByLabel(`Cantidad a devolver de ${P1.nombre}`),
    ).toHaveValue("1");
  });
});
