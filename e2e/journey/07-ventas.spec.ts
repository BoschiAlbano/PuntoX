/**
 * Fase 8 — Venta completa, Nota de Débito y Nota de Crédito
 * (ver README-fase-08.md). Necesita la caja abierta (Fase 7), el cliente
 * "Cliente Test E2E" y "Producto E2E" (Fase 4). El comercio E2E no usa ARCA.
 * La venta a cuenta corriente (SPEC-CTA-001) necesita además a
 * "Cliente CtaCte E2E" con cuenta corriente y plazo de 15 días (Fase 5, 5.12).
 * La Devolución no fiscal (SPEC-COMP-003, 8.24 a 8.29) emite su propio
 * presupuesto y lee el stock y el comprobante de la base con Prisma (solo lectura).
 * Cantidad y peso (SPEC-VENT-002, 8.30 a 8.34): crea "Producto E2E Peso" y, para la
 * etiqueta, activa la báscula del comercio y la deja como estaba.
 */
import { existsSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";
import { E2E_TENANT } from "../fixtures/e2e-tenant";
import { agregarPago, cajaAbierta, elegirMedio, elegirOpcion, selectorMedio } from "../fixtures/pagos";
import { fillProductForm } from "../fixtures/productos";

const P1 = { nombre: "Producto E2E", barras: "7790001110003" }; // $1500
const P2 = { nombre: "Producto E2E Dos", barras: "7790001110004" }; // $500
const PESO = { nombre: "Producto E2E Peso", barras: "7790001110005" }; // $8000 el kilo
const CLIENTE = "Cliente Test E2E";
/** Cliente de la Fase 5 con cuenta corriente activa y 15 días de plazo (SPEC-CTA-001). */
const CLIENTE_CTACTE = "Cliente CtaCte E2E";
const PLAZO_DIAS = 15;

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

/**
 * SPEC-VENT-002: el artículo encontrado queda en espera con el foco en
 * Cantidad / Peso; con Enter entra a la venta y el foco vuelve al buscador.
 * Sin `cantidad` se confirma el valor inicial.
 */
async function confirmarEnEspera(p: Page, nombre: string, cantidad?: string) {
  const espera = p.getByTestId("articulo-en-espera");
  await expect(espera.getByText(nombre, { exact: true })).toBeVisible({ timeout: 20000 });
  const campo = p.locator("#product-quantity-input");
  await expect(campo).toBeFocused();
  if (cantidad !== undefined) await campo.fill(cantidad);
  await campo.press("Enter");
  await expect(espera).toHaveCount(0);
  await expect(p.locator("#product-search-input")).toBeFocused();
}

async function agregarProducto(
  page: Page,
  p: { nombre: string; barras: string },
  cantidad?: string,
) {
  const buscador = page.locator("#product-search-input");
  await buscador.fill(p.barras);
  await buscador.press("Enter");
  await confirmarEnEspera(page, p.nombre, cantidad);
  await expect(
    page.getByRole("button", { name: `Eliminar ${p.nombre}`, exact: true }).first(),
  ).toBeAttached({ timeout: 20000 });
}

async function elegirCliente(
  page: Page,
  busqueda = "Cliente Test",
  nombre = CLIENTE,
) {
  await page.locator('[data-shortcut="cliente-trigger"]').first().click();
  const modal = page.getByRole("dialog");
  await modal.getByPlaceholder("Buscar por Nombre, DNI, Email...").fill(busqueda);
  await modal.getByRole("row").filter({ hasText: nombre }).first().click();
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
  const { detalles } = creada.request().postDataJSON();
  return { ...comprobante, detalles } as {
    id: number;
    numero: number;
    total: number;
    tipoComprobante: number;
    letra: string | null;
    /** Renglones que mandó el POS. */
    detalles: { cantidad: number; precio: number; subtotal: number; descripcion: string }[];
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

    // SPEC-FISC-004 (PD8): el ticket de una factura sin CAE lo dice; sin ARCA no habla de autorización
    const leyenda = page.getByTestId("ticket-no-valido").first();
    await expect(leyenda).toContainText("DOCUMENTO NO VÁLIDO COMO FACTURA");
    await expect(leyenda).not.toContainText("ARCA");
  });

  test("8.38 la factura aparece en Comprobantes filtrando por cliente y pago (SPEC-FISC-004)", async ({
    e2ePage: page,
  }) => {
    test.skip(!factura, "Necesita la factura del test anterior");
    await page.goto(`/comprobantes?q=${encodeURIComponent(CLIENTE)}&pago=cobrado&limit=100`);
    await expect(
      page.locator(`a[href="/comprobantes/${factura!.id}"]`).filter({ visible: true }).first(),
    ).toBeVisible({ timeout: 30_000 });
    // Con un filtro que no le corresponde, no está
    await page.getByRole("combobox", { name: "Pago", exact: true }).selectOption("cuenta-corriente");
    await expect(page).toHaveURL(/pago=cuenta-corriente/);
    await expect(
      page.locator(`a[href="/comprobantes/${factura!.id}"]`).filter({ visible: true }),
    ).toHaveCount(0, { timeout: 30_000 });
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
    // El precio especial se conserva al pasar por el campo de cantidad
    await expect(page.getByTestId("articulo-en-espera")).toContainText("$1.000,00");
    await confirmarEnEspera(page, P1.nombre);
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
    // El aviso "… emitida" cumple lo anterior antes de que cargue el detalle
    await expect(page.getByText(/Corrige a/).first()).toBeVisible({ timeout: 30000 });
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
    ).toHaveAttribute("href", `/comprobantes/${venta.id}`, { timeout: 30000 });

    // En la factura queda listada y solo resta 1 por acreditar
    await page.goto(`/comprobantes/${venta.id}`);
    await expect(page.getByText("Notas de crédito")).toBeVisible({
      timeout: 30000,
    });
    await page.getByRole("button", { name: "Nota de Crédito" }).click();
    await expect(
      page.getByRole("dialog").getByLabel(`Cantidad a devolver de ${P1.nombre}`),
    ).toHaveValue("1");

    // SPEC-FISC-005: sin ARCA (y en automático) no se ofrece dejarla para después…
    await expect(
      page.getByRole("dialog").getByRole("button", { name: /^Emitir/ }),
    ).toBeEnabled({ timeout: 30000 });
    await expect(page.getByText("Solicitar autorización en ARCA")).toHaveCount(0);

    // …y forzarlo en el pedido se rechaza en las cuatro operaciones, sin guardar nada
    const consulta = await page.request.get("/api/configuracion/fiscal/politica");
    expect(consulta.status(), await consulta.text()).toBe(200);
    const { politica } = await consulta.json();
    expect(politica.comercio.modalidad, "de fábrica, automática").toBe("AUTOMATICA");
    const sucursal = String(
      politica.sucursales.find((s: { nombre: string }) => s.nombre === "Casa Central").sucursalId,
    );
    const headers = { "x-sucursal-id": sucursal };
    const estado = async () => {
      const [lista, caja, detalle, producto] = await Promise.all([
        page.request.get("/api/comprobantes?page=1&limit=1", { headers }),
        page.request.get(`/api/caja?soloAbierta=true&sucursalId=${sucursal}`, { headers }),
        page.request.get(`/api/comprobantes?id=${venta.id}&detalle=true`, { headers }),
        page.request.get(`/api/ventas/productos?q=${P1.barras}&limit=5`, { headers }),
      ]);
      for (const r of [lista, caja, detalle, producto]) expect(r.status(), await r.text()).toBe(200);
      return {
        total: (await lista.json()).pagination.total as number,
        caja: await caja.json(),
        detalle: await detalle.json(),
        producto: (await producto.json()).data,
      };
    };
    const antes = await estado();
    const [linea] = antes.detalle.DetalleComprobante;
    expect(antes.producto).toHaveLength(1);
    const pagoEfectivo = [{ tipoPago: 1, monto: 1500 }];
    const pedidos: [string, Record<string, unknown>][] = [
      [
        "/api/comprobantes/nota-credito",
        { facturaId: venta.id, items: [{ detalleId: Number(linea.Id), cantidad: 1 }], tipoPago: 1 },
      ],
      [
        "/api/comprobantes/nota-debito",
        { facturaId: venta.id, concepto: "Recargo E2E", importe: 121, alicuotaIva: 21, tipoPago: 1 },
      ],
      [
        "/api/comprobantes",
        {
          tipoComprobante: antes.detalle.TipoComprobante,
          detalles: [
            {
              articuloId: Number(linea.ArticuloId),
              codigo: linea.Codigo,
              descripcion: linea.Descripcion,
              cantidad: 1,
              precio: 1500,
              iva: 21,
              subtotal: 1500,
            },
          ],
          formasPago: pagoEfectivo,
        },
      ],
      [`/api/cobros/${venta.id}`, { formasPago: pagoEfectivo }],
    ];
    for (const [ruta, data] of pedidos) {
      const res = await page.request.post(ruta, {
        headers,
        data: { ...data, solicitarArca: false },
      });
      const cuerpo = await res.text();
      expect(res.status(), `${ruta}: ${cuerpo}`).toBe(400);
      // Rechazado por esta regla, no por otro dato del pedido
      expect(cuerpo, ruta).toMatch(/autorización fiscal inmediata|no tiene ARCA habilitada/);
    }
    const despues = await estado();
    expect(despues.total).toBe(antes.total);
    expect(despues.caja).toEqual(antes.caja);
    // El artículo, con su stock
    expect(despues.producto).toEqual(antes.producto);
  });
});

// ── SPEC-VENT-002: cantidad escrita, peso a mano y etiqueta de balanza ──

type ConfiguracionApi = Record<string, unknown> & {
  activarBascula: boolean;
  etiquetaPorPeso: boolean;
  codigoBascula: string;
};

async function leerConfiguracion(page: Page): Promise<ConfiguracionApi> {
  const res = await page.request.get("/api/configuracion");
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()).configuracion;
}

/** Guarda la báscula por la API, con el resto de la configuración como está. */
async function guardarBascula(
  page: Page,
  bascula: { activarBascula: boolean; etiquetaPorPeso: boolean; codigoBascula: string },
) {
  const actual = await leerConfiguracion(page);
  // No se reenvían: la modalidad de caja toma locks y la foto no cambia
  const { modalidadCajaPredeterminada, foto, ShowFoto, email, ...resto } = actual;
  void modalidadCajaPredeterminada;
  void foto;
  void ShowFoto;
  const res = await page.request.put("/api/configuracion", {
    data: { ...resto, email: email || null, ...bascula },
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await leerConfiguracion(page)).toMatchObject(bascula);
}

/** EAN-13 de balanza: prefijo 20 + código (5) + gramos (5) + dígito verificador. */
function etiquetaDePeso(codigo: number, gramos: number) {
  const base = `20${String(codigo).padStart(5, "0")}${String(gramos).padStart(5, "0")}`;
  const suma = [...base].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${base}${(10 - (suma % 10)) % 10}`;
}

/** Artículo por peso tal como lo ve el POS. */
async function articuloPeso(page: Page) {
  const respuesta = page.waitForResponse(
    (r) => r.url().includes("/api/ventas/productos") && r.url().includes(PESO.barras),
    { timeout: 30000 },
  );
  const buscador = page.locator("#product-search-input");
  await buscador.fill(PESO.barras);
  await buscador.press("Enter");
  const { data } = await (await respuesta).json();
  expect(data).toHaveLength(1);
  expect(data[0].TipoVenta, `"${PESO.nombre}" tiene que venderse por peso`).toBe("PESO");
  return data[0] as { Codigo: number };
}

/** Cantidades guardadas de los renglones de un comprobante. */
async function cantidadesGuardadas(id: number) {
  return leerBase(async (prisma, tenantId) => {
    const filas = await prisma.detalleComprobante.findMany({
      where: { ComprobanteId: BigInt(id), TenantId: tenantId },
      select: { Cantidad: true },
    });
    return filas.map((f) => Number(f.Cantidad));
  });
}

/** Stock guardado de "Producto E2E Peso", en milésimas enteras (SPEC-STOCK-002). */
async function stockPesoEnMilesimas() {
  const { porSucursal } = await stockDe(PESO.barras);
  return Object.values(porSucursal).reduce((suma, n) => suma + Math.round(n * 1000), 0);
}

test.describe.serial("Fase 8 — Cantidad y peso (SPEC-VENT-002)", () => {
  test("preparación: artículo por peso y stock", async ({ e2ePage: page }) => {
    test.setTimeout(150_000);
    await page.goto("/productos");
    await page.waitForLoadState("networkidle");
    await buscarEnProductos(page, PESO.nombre);
    const existe = await page
      .getByRole("button", { name: `Desactivar ${PESO.nombre}`, exact: true })
      .count();
    if (!existe) {
      await page.goto("/productos/new");
      await page.waitForLoadState("networkidle");
      await fillProductForm(page, {
        descripcion: PESO.nombre,
        codigoBarras: PESO.barras,
        precioCosto: "8000",
      });
      // El desplegable se puede cerrar solo si la pantalla se desplaza al abrirlo:
      // se centra antes y se reintenta hasta que quede elegido
      const tipoVenta = page.getByRole("button", { name: /Tipo de Venta/ });
      await expect(async () => {
        await tipoVenta.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(400);
        await tipoVenta.click();
        await page
          .getByRole("option", { name: "PESO", exact: true })
          .click({ timeout: 3000 });
        await expect(tipoVenta).toContainText("PESO", { timeout: 2000 });
      }).toPass({ timeout: 40000 });
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(
        page.getByText(/Producto creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
    }
    await sumarStock(page, PESO.nombre, 10);
  });

  test("8.30 cantidad escrita: 3 unidades", async ({ e2ePage: page }) => {
    test.setTimeout(120_000);
    await irAVentas(page);
    await agregarProducto(page, P1, "3");
    await expect(total(page, "4.500,00")).toBeVisible();
    const venta = await cobrarEnEfectivo(page, "4500");
    expect(venta.total).toBe(4500);
    expect(venta.detalles).toHaveLength(1);
    expect(venta.detalles[0]).toMatchObject({ cantidad: 3, subtotal: 4500 });
    expect(await cantidadesGuardadas(venta.id)).toEqual([3]);
  });

  test("8.31 peso escrito a mano: 0,355 kg", async ({ e2ePage: page }) => {
    test.setTimeout(120_000);
    await irAVentas(page);
    await articuloPeso(page);
    const espera = page.getByTestId("articulo-en-espera");
    const campo = page.locator("#product-quantity-input");
    await expect(espera).toContainText("$8.000,00 / kg");
    await expect(campo).toBeFocused();
    await expect(campo).toHaveValue("");
    // Sin peso no entra nada
    await campo.press("Enter");
    await expect(page.getByText("Escribí el peso.").first()).toBeVisible();
    await expect(espera).toBeVisible();
    await campo.fill("0,355");
    await expect(espera).toContainText("Total $2.840,00");
    await confirmarEnEspera(page, PESO.nombre);

    await expect(total(page, "2.840,00")).toBeVisible();
    const stockAntes = await stockPesoEnMilesimas();
    const venta = await cobrarEnEfectivo(page, "2840");
    expect(venta.total).toBe(2840);
    expect(venta.detalles).toHaveLength(1);
    expect(venta.detalles[0]).toMatchObject({ cantidad: 0.355, subtotal: 2840 });
    expect(await cantidadesGuardadas(venta.id)).toEqual([0.355]);
    // El stock baja los 355 g exactos (SPEC-STOCK-002, A1)
    expect(await stockPesoEnMilesimas()).toBe(stockAntes - 355);
  });
});

test.describe("Fase 8 — Balanza simulada (SPEC-VENT-002, Etapa B)", () => {
  // La configuración queda en el navegador del test y se va con él.
  const pesar = (page: Page, gramos: string) =>
    page.getByTestId("balanza-simulada").getByLabel("Gramos").fill(gramos);
  const cable = (page: Page) =>
    page.getByTestId("balanza-simulada").getByLabel("Cable enchufado");

  /** Conecta la balanza simulada y pasa la prueba de peso (§7.4). */
  async function configurarBalanza(page: Page) {
    await page.goto("/configuracion/ventas");
    await page
      .getByRole("switch", { name: "Usar una balanza simulada" })
      .click({ timeout: 30000 });
    await page.getByRole("button", { name: "Conectar balanza" }).click();
    const lectura = page.getByTestId("balanza-lectura");
    await expect(lectura).toHaveText("0,000 kg · estable");
    await page.getByRole("button", { name: "Comprobar vacía" }).click();
    const peso = page.getByLabel("Peso que muestra la balanza (kg)");
    for (const [gramos, kilos] of [["500", "0,500"], ["1250", "1,250"]]) {
      await pesar(page, gramos);
      await expect(lectura).toHaveText(`${kilos} kg · estable`);
      await peso.fill(kilos);
      await page.getByRole("button", { name: "Comparar" }).click();
    }
    await expect(page.getByTestId("balanza-habilitada")).toHaveText("Habilitada para las ventas");
  }

  test("8.33 y 8.34 configurar, vender por peso y seguir a mano sin conexión", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(180_000);
    await configurarBalanza(page);
    await irAVentas(page);
    await articuloPeso(page);

    // 8.33 el peso de la balanza, sin escribir nada
    const espera = page.getByTestId("articulo-en-espera");
    const estado = page.getByTestId("estado-balanza");
    const campo = page.locator("#product-quantity-input");
    await pesar(page, "355");
    await expect(campo).toHaveAttribute("placeholder", "0,355");
    await expect(estado).toHaveText("Estable");
    await expect(espera).toContainText("Total $2.840,00");
    await campo.press("Enter");
    await expect(espera).toHaveCount(0);
    await expect(total(page, "2.840,00")).toBeVisible();

    // 8.34 se corta el cable: el segundo artículo se termina a mano.
    // La segunda búsqueda sale de la caché: no hay respuesta de la API que esperar
    const buscador = page.locator("#product-search-input");
    await buscador.fill(PESO.barras);
    await buscador.press("Enter");
    await expect(estado).toHaveText("Vaciá la balanza");
    await cable(page).uncheck();
    await expect(estado).toHaveText("Balanza sin conexión");
    // El foco quedó en el panel de la balanza simulada
    await campo.click();
    await confirmarEnEspera(page, PESO.nombre, "0,25");
    await expect(total(page, "4.840,00")).toBeVisible();

    const stockAntes = await stockPesoEnMilesimas();
    const venta = await cobrarEnEfectivo(page, "4840");
    expect(venta.total).toBe(4840);
    expect(await stockPesoEnMilesimas()).toBe(stockAntes - 605);
  });
});

test.describe("Fase 8 — Etiqueta de balanza (SPEC-VENT-002)", () => {
  /** Báscula del comercio antes del test, para dejarla como estaba aunque falle. */
  let original: ConfiguracionApi | null = null;

  test.afterEach(async ({ e2ePage: page }) => {
    if (!original) return;
    test.setTimeout(90_000);
    await guardarBascula(page, {
      activarBascula: original.activarBascula,
      etiquetaPorPeso: original.etiquetaPorPeso,
      codigoBascula: original.codigoBascula,
    });
    original = null;
  });

  test("8.32 etiqueta con peso: entra directo, sin pasar por el campo", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    original = await leerConfiguracion(page);
    test.info().annotations.push({
      type: "bascula-original",
      description: `activa=${original.activarBascula} porPeso=${original.etiquetaPorPeso} prefijo="${original.codigoBascula}"`,
    });
    await guardarBascula(page, {
      activarBascula: true,
      etiquetaPorPeso: true,
      codigoBascula: "20",
    });

    // El buscador lee la etiqueta con la configuración: hay que esperar a que cargue
    // (la de /ventas y leída al llegar: la de la pantalla anterior se pierde al navegar)
    const configurada = page
      .waitForResponse(
        (r) =>
          r.url().endsWith("/api/configuracion") &&
          r.request().method() === "GET" &&
          r.frame().url().includes("/ventas"),
        { timeout: 30000 },
      )
      .then((r) => r.json());
    await irAVentas(page);
    expect((await configurada).configuracion.activarBascula).toBe(true);
    const { Codigo } = await articuloPeso(page);
    const campo = page.locator("#product-quantity-input");
    await expect(campo).toBeFocused();
    await campo.press("Escape");
    await expect(page.getByTestId("articulo-en-espera")).toHaveCount(0);

    const buscador = page.locator("#product-search-input");
    await buscador.fill(etiquetaDePeso(Codigo, 250));
    await buscador.press("Enter");
    await expect(
      page.getByRole("button", { name: `Eliminar ${PESO.nombre}`, exact: true }).first(),
    ).toBeAttached({ timeout: 20000 });
    await expect(page.getByTestId("articulo-en-espera")).toHaveCount(0);
    await expect(buscador).toBeFocused();
    await expect(total(page, "2.000,00")).toBeVisible();

    const stockAntes = await stockPesoEnMilesimas();
    const venta = await cobrarEnEfectivo(page, "2000");
    expect(venta.total).toBe(2000);
    expect(venta.detalles).toHaveLength(1);
    expect(venta.detalles[0]).toMatchObject({ cantidad: 0.25, subtotal: 2000 });
    expect(await cantidadesGuardadas(venta.id)).toEqual([0.25]);
    expect(await stockPesoEnMilesimas()).toBe(stockAntes - 250);
  });
});

// ── SPEC-CTA-001: venta a cuenta corriente con plazo y cobro aplicado a la factura ──

/** El selector "Método" del pago en la pantalla de venta. */
const selectorMetodo = (page: Page) =>
  page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Método" })
    .filter({ visible: true })
    .first();

/**
 * Hoy (más `sumarDias`) en hora Argentina, como "AAAA-MM-DD" y como "dd/mm/aaaa"
 * (el formato de la columna "Vence"). No usa la zona del navegador ni la del servidor.
 */
function diaArgentina(sumarDias = 0) {
  const [anio, mes, dia] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .split("-")
    .map(Number);
  const iso = new Date(Date.UTC(anio, mes - 1, dia + sumarDias))
    .toISOString()
    .slice(0, 10);
  const [a, m, d] = iso.split("-");
  return { iso, ui: `${d}/${m}/${a}` };
}

type MovimientoCtaCteApi = {
  id: number;
  vencimiento: string | null;
  estadoPago: "PAGADA" | "PARCIAL" | "PENDIENTE" | null;
  pendiente: number | null;
  vencida: boolean;
};
type CtaCteApi = {
  items: MovimientoCtaCteApi[];
  resumen: { saldo: number; vencido: number; diasAtraso: number; enEspera: number };
  facturasPendientes: { id: number }[];
};

/** Abre cuentas corrientes con "Cliente CtaCte E2E" elegido y devuelve lo que respondió la API. */
async function abrirCuentaCorriente(page: Page): Promise<CtaCteApi> {
  await page.goto("/clientes/cuentas-corrientes");
  const buscador = page.getByPlaceholder(/Buscar por nombre o DNI/);
  await expect(buscador).toBeVisible({ timeout: 30000 });
  await buscador.fill("Cliente CtaCte");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/CtaCteCliente") &&
      r.url().includes("clienteId=") &&
      r.request().method() === "GET",
    { timeout: 30000 },
  );
  await buscador.press("Enter");
  await page
    .getByRole("dialog")
    .getByText(CLIENTE_CTACTE)
    .first()
    .click({ timeout: 20000 });
  const datos = (await (await respuesta).json()) as CtaCteApi;
  await expect(page.getByTestId("tarjetas-ctacte")).toBeVisible({
    timeout: 20000,
  });
  return datos;
}

/** Fila más nueva de los movimientos con ese vencimiento (la tabla va de la más nueva a la más vieja). */
const filaConVencimiento = (page: Page, ui: string) =>
  page.getByRole("row").filter({ hasText: ui }).first();

/** Factura de la venta a cuenta corriente de la corrida, para los tests siguientes. */
let ventaCtaCte: { id: number; numero: number } | null = null;

test.describe.serial("Fase 8 — Venta a cuenta corriente (SPEC-CTA-001)", () => {
  test("8.21 venta a cuenta corriente al cliente con plazo desde el POS", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    await irAVentas(page);
    await agregarProducto(page, P1);
    await expect(total(page, "1.500,00")).toBeVisible();
    await elegirCliente(page, "Cliente CtaCte", CLIENTE_CTACTE);

    // El POS ofrece "Cta. Corriente" solo a quien la tiene activa
    await selectorMetodo(page).click();
    const opcion = page.getByRole("option", { name: "Cta. Corriente" });
    await expect(
      opcion,
      "El cliente 'Cliente CtaCte E2E' no tiene la cuenta corriente activa: falta correr la Fase 5 (5.12)",
    ).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(400); // animación del desplegable
    await opcion.click({ force: true });
    await expect(selectorMetodo(page)).toContainText("Cta. Corriente");

    await page.getByLabel("Monto", { exact: true }).first().fill("1500");
    await page.getByRole("button", { name: "Agregar pago" }).click();
    const respuesta = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Confirmar venta" }).click();
    const creada = await respuesta;
    expect(creada.status(), await creada.text()).toBe(201);
    const { comprobante } = await creada.json();
    expect(comprobante.total).toBe(1500);
    expect(comprobante.fiscal?.estadoVisible).toBe("No aplica");
    await expect(page.getByText(/Venta registrada/).first()).toBeVisible();
    await expect(avisoFiscalAdverso(page)).toHaveCount(0);
    ventaCtaCte = { id: comprobante.id, numero: comprobante.numero };
  });

  test("8.22 cuentas corrientes: la venta vence hoy + 15 días (hora Argentina) y está Pendiente", async ({
    e2ePage: page,
  }) => {
    test.skip(!ventaCtaCte, "Necesita la venta a cuenta corriente del test anterior");
    test.setTimeout(90_000);
    // Se calcula después de la venta: si se cruzó la medianoche, el test falla en vez de dar un falso verde
    const vence = diaArgentina(PLAZO_DIAS);
    const datos = await abrirCuentaCorriente(page);

    // Lo que dice la API: vencimiento con el plazo del cliente y sin pagar
    const movimiento = datos.items.find((m) => m.id === ventaCtaCte!.id);
    expect(movimiento, "la venta figura en los movimientos").toBeTruthy();
    expect(movimiento!.vencimiento).toBe(vence.iso);
    expect(movimiento!.estadoPago).toBe("PENDIENTE");
    expect(movimiento!.pendiente).toBe(1500);
    expect(movimiento!.vencida).toBe(false);
    expect(datos.facturasPendientes.map((f) => f.id)).toContain(ventaCtaCte!.id);

    // Lo que ve el usuario: columna "Vence" y Estado "Pendiente" (todavía no vence)
    const fila = filaConVencimiento(page, vence.ui);
    await expect(fila).toBeVisible({ timeout: 20000 });
    await expect(fila).toContainText("Pendiente");
    await expect(fila).not.toContainText("Vencida");
    await expect(fila).not.toContainText("Pagada");

    // Con deuda sin vencer, lo vencido no crece: las tres tarjetas siguen mostrándose
    await expect(page.getByTestId("tarjeta-saldo")).toContainText("$");
    await expect(page.getByTestId("tarjeta-vencido")).toContainText("$");
    await expect(page.getByTestId("tarjeta-atraso")).toHaveText(/^\d+ días?$/);
  });

  test("8.23 cobro por el total aplicado a la factura: queda Pagada", async ({
    e2ePage: page,
  }) => {
    test.skip(!ventaCtaCte, "Necesita la venta a cuenta corriente del test anterior");
    test.setTimeout(120_000);
    const vence = diaArgentina(PLAZO_DIAS);
    const antes = await abrirCuentaCorriente(page);
    expect(antes.facturasPendientes.map((f) => f.id)).toContain(ventaCtaCte!.id);

    await page
      .getByRole("button", { name: "Nuevo Pago" })
      .filter({ visible: true })
      .first()
      .click({ timeout: 20000 });
    const modal = page.getByRole("dialog");
    await modal.getByPlaceholder("0.00").fill("1500");

    // "Aplicar a la factura" = la factura de la venta (por su número)
    const selectorFactura = modal
      .locator("[aria-haspopup='listbox']")
      .filter({ hasText: "A lo más viejo" })
      .first();
    await expect(selectorFactura).toBeVisible({ timeout: 15000 });
    await selectorFactura.click();
    const numero = `#${String(ventaCtaCte!.numero).padStart(8, "0")}`;
    // El desplegable se dibuja fuera del modal, que lo deja aria-hidden: getByRole no lo ve.
    // Se busca por atributo y solo lo visible (HeroUI deja además un <select> oculto).
    const opcionFactura = page
      .locator("[role='option']")
      .filter({ hasText: numero })
      .filter({ visible: true })
      .first();
    await expect(opcionFactura).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(400); // animación del desplegable
    await opcionFactura.click({ force: true });
    // Elegida la factura, el selector deja de decir "A lo más viejo" y muestra su número
    await expect(
      modal.locator("[aria-haspopup='listbox']").filter({ hasText: numero }),
    ).toHaveCount(1);
    // El cobro es igual a lo pendiente de la factura: no hay sobrante que avisar
    await expect(page.getByTestId("aviso-sobrante")).toHaveCount(0);

    const pago = page.waitForResponse(
      (r) =>
        r.url().includes("/api/CtaCteCliente") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await modal.getByRole("button", { name: "Registrar Pago" }).click();
    const registrado = await pago;
    expect(registrado.status(), await registrado.text()).toBe(201);
    expect(registrado.request().postDataJSON().facturaImputadaId).toBe(
      ventaCtaCte!.id,
    );
    await expect(
      page.getByText("Pago registrado exitosamente").first(),
    ).toBeVisible({ timeout: 20000 });

    // La factura queda Pagada y el saldo baja lo cobrado (diferencia, no monto absoluto)
    const fila = filaConVencimiento(page, vence.ui);
    await expect(fila).toContainText("Pagada", { timeout: 20000 });
    await expect(fila).not.toContainText("Pendiente");
    const despues = await abrirCuentaCorriente(page);
    const movimiento = despues.items.find((m) => m.id === ventaCtaCte!.id);
    expect(movimiento!.estadoPago).toBe("PAGADA");
    expect(movimiento!.pendiente).toBe(0);
    expect(despues.facturasPendientes.map((f) => f.id)).not.toContain(
      ventaCtaCte!.id,
    );
    expect(despues.resumen.saldo).toBeCloseTo(antes.resumen.saldo - 1500, 2);
  });
});

// ── SPEC-COMP-003: Devolución no fiscal de un presupuesto ──

type PrismaE2E = InstanceType<
  typeof import("../../prisma/generated/prisma/index.js").PrismaClient
>;

/** Lectura de la base del comercio E2E (solo lectura, para el stock y el `DescontoStock`). */
async function leerBase<T>(consulta: (prisma: PrismaE2E, tenantId: bigint) => Promise<T>) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { PrismaClient } = await import("../../prisma/generated/prisma/index.js");
  const prisma = new PrismaClient();
  try {
    const { TenantId } = await prisma.usuario.findUniqueOrThrow({
      where: { Nombre: E2E_TENANT.adminUsername },
      select: { TenantId: true },
    });
    return await consulta(prisma, TenantId);
  } finally {
    await prisma.$disconnect();
  }
}

/** Stock de un artículo en cada sucursal y si descuenta stock (por código de barras). */
async function stockDe(barras: string) {
  return leerBase(async (prisma, tenantId) => {
    const articulo = await prisma.articulo.findFirstOrThrow({
      where: { TenantId: tenantId, CodigoBarra: barras, EstaEliminado: false },
      select: { Id: true, DescuentaStock: true },
    });
    const filas = await prisma.articuloStock.findMany({
      where: { ArticuloId: articulo.Id, TenantId: tenantId },
      select: { SucursalId: true, Stock: true },
    });
    return {
      descuentaStock: articulo.DescuentaStock,
      porSucursal: Object.fromEntries(
        filas.map((f) => [String(f.SucursalId), Number(f.Stock)]),
      ) as Record<string, number>,
    };
  });
}

/** Sucursal y `DescontoStock` con que se emitió un comprobante. */
async function datosDeComprobante(id: number) {
  return leerBase(async (prisma, tenantId) => {
    const c = await prisma.comprobante.findFirstOrThrow({
      where: { Id: BigInt(id), TenantId: tenantId },
      select: { SucursalId: true, DescontoStock: true },
    });
    return { sucursalId: String(c.SucursalId), descontoStock: c.DescontoStock };
  });
}

const nroOchoDigitos = (n: number) => String(n).padStart(8, "0");
const CANTIDAD_PRESUPUESTO = 2;
const CANTIDAD_DEVUELTA = 1;

/** Datos del presupuesto y la devolución de la corrida, para los pasos siguientes. */
const devolucionE2E: {
  presupuesto: { id: number; numero: number; total: number } | null;
  devolucion: { id: number; numero: number } | null;
  /** Header `x-sucursal-id` que mandó la pantalla (para las llamadas por API). */
  sucursalHeader: string | null;
  /** Stock del artículo en la sucursal del comprobante, antes y después de cada paso. */
  stock: { antes: number; trasPresupuesto: number; trasDevolucion?: number } | null;
  descuentaStock: boolean | null;
} = {
  presupuesto: null,
  devolucion: null,
  sucursalHeader: null,
  stock: null,
  descuentaStock: null,
};

test.describe.serial("Fase 8 — Devolución no fiscal (SPEC-COMP-003)", () => {
  test("8.24 presupuesto en efectivo a un cliente identificado, con 2 unidades", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    const antes = await stockDe(P1.barras);

    await irAVentas(page);
    await agregarProducto(page, P1);
    await page.locator('button[aria-label="Aumentar cantidad"]:visible').first().click();
    const totalEsperado = 1500 * CANTIDAD_PRESUPUESTO;
    await expect(total(page, "3.000,00")).toBeVisible();
    await elegirCliente(page);

    // Tipo de comprobante: Presupuesto
    await page.getByRole("button", { name: /Comprobante/ }).first().click();
    const opcion = page.locator('[role="option"]').filter({ hasText: "Presupuesto" });
    await expect(opcion).toBeVisible();
    await page.waitForTimeout(400); // animación del desplegable
    await opcion.click({ force: true });
    await expect(
      page.getByRole("button", { name: /Presupuesto/ }).first(),
    ).toBeVisible();

    await page.getByLabel("Monto", { exact: true }).first().fill(String(totalEsperado));
    await page.getByRole("button", { name: "Agregar pago" }).click();
    const respuesta = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Confirmar venta" }).click();
    const creada = await respuesta;
    expect(creada.status(), await creada.text()).toBe(201);
    const { comprobante } = await creada.json();
    expect(comprobante.total).toBe(totalEsperado);
    devolucionE2E.presupuesto = {
      id: comprobante.id,
      numero: comprobante.numero,
      total: comprobante.total,
    };

    // La base dice qué hizo el presupuesto con el stock (según la configuración del comercio)
    const emitido = await datosDeComprobante(comprobante.id);
    const despues = await stockDe(P1.barras);
    const descuenta = emitido.descontoStock === true && despues.descuentaStock;
    devolucionE2E.descuentaStock = descuenta;
    const stockAntes = antes.porSucursal[emitido.sucursalId] ?? 0;
    const stockDespues = despues.porSucursal[emitido.sucursalId] ?? 0;
    devolucionE2E.stock = { antes: stockAntes, trasPresupuesto: stockDespues };
    expect(stockDespues).toBe(
      descuenta ? stockAntes - CANTIDAD_PRESUPUESTO : stockAntes,
    );

    // Detalle del presupuesto: sin devoluciones todavía
    await page.goto(`/comprobantes/${comprobante.id}`);
    await expect(
      page.getByText(`#${nroOchoDigitos(comprobante.numero)}`).first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(page.getByText("Presupuesto", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Devolución" })).toBeVisible();
    await expect(page.getByText(/Devuelto: \d+ de/)).toHaveCount(0);
  });

  test("8.25 Devolución de 1 unidad en efectivo desde el detalle del presupuesto", async ({
    e2ePage: page,
  }) => {
    test.skip(!devolucionE2E.presupuesto, "Necesita el presupuesto del test anterior");
    test.setTimeout(120_000);
    const presupuesto = devolucionE2E.presupuesto!;
    await page.goto(`/comprobantes/${presupuesto.id}`);
    await page
      .getByRole("button", { name: "Devolución" })
      .click({ timeout: 30000 });

    const modal = page.getByRole("dialog");
    await expect(modal.getByRole("heading", { name: "Devolución" })).toBeVisible();
    await expect(modal).toContainText(`Sobre el Presupuesto #${nroOchoDigitos(presupuesto.numero)}`);
    const cantidad = modal.getByLabel(`Cantidad a devolver de ${P1.nombre}`);
    const emitir = modal.getByRole("button", { name: /^Emitir/ });
    // Sin tocar nada se devuelve todo lo disponible
    await expect(cantidad).toHaveValue(String(CANTIDAD_PRESUPUESTO));
    // Más de lo vendido: no deja emitir
    await cantidad.fill(String(CANTIDAD_PRESUPUESTO + 1));
    await expect(emitir).toBeDisabled();
    await cantidad.fill(String(CANTIDAD_DEVUELTA));
    await expect(emitir).toContainText("1.500,00");
    // Al Consumidor Final no se le ofrece cuenta corriente; a este cliente identificado, sí
    await expect(modal.getByRole("radio", { name: "Cuenta corriente" })).toBeAttached();
    await modal.getByRole("radio", { name: "Efectivo" }).check({ force: true });

    const respuestaDev = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/comprobantes/devolucion") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await emitir.click();
    const dev = await respuestaDev;
    expect(dev.status(), await dev.text()).toBe(201);
    devolucionE2E.sucursalHeader =
      dev.request().headers()["x-sucursal-id"] ?? null;
    const { comprobante } = await dev.json();
    expect(comprobante.total).toBe(1500 * CANTIDAD_DEVUELTA);
    devolucionE2E.devolucion = { id: comprobante.id, numero: comprobante.numero };

    // Toast y navegación al detalle de la devolución
    await expect(
      page.getByText(`Devolución N.º ${nroOchoDigitos(comprobante.numero)} emitida`).first(),
    ).toBeVisible({ timeout: 20000 });
    await page.waitForURL(
      (u) => u.pathname === `/comprobantes/${comprobante.id}`,
      { timeout: 30000 },
    );
    await expect(
      page.getByText("Devolución", { exact: true }).first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      page.getByText(
        `Devolución del Presupuesto N.º ${nroOchoDigitos(presupuesto.numero)}`,
      ).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: `Presupuesto N.º ${nroOchoDigitos(presupuesto.numero)}`,
      }),
    ).toHaveAttribute("href", `/comprobantes/${presupuesto.id}`);
    await expect(avisoFiscalAdverso(page)).toHaveCount(0);
  });

  test("8.26 el presupuesto muestra lo devuelto y la devolución en su lista", async ({
    e2ePage: page,
  }) => {
    test.skip(
      !devolucionE2E.presupuesto || !devolucionE2E.devolucion,
      "Necesita la devolución del test anterior",
    );
    test.setTimeout(90_000);
    const { presupuesto, devolucion } = devolucionE2E;
    await page.goto(`/comprobantes/${presupuesto!.id}`);
    await expect(
      // El renglón se dibuja dos veces (escritorio y móvil): solo una copia está visible
      page
        .getByText(`Devuelto: ${CANTIDAD_DEVUELTA} de ${CANTIDAD_PRESUPUESTO}`)
        .filter({ visible: true })
        .first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(page.getByText("Devoluciones", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: new RegExp(`Devolución #${nroOchoDigitos(devolucion!.numero)}`),
      }),
    ).toHaveAttribute("href", `/comprobantes/${devolucion!.id}`);
    // Queda 1 por devolver: el botón sigue
    await expect(page.getByRole("button", { name: "Devolución" })).toBeVisible();
  });

  test("8.27 link público de la devolución: no válida como factura y con su presupuesto", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.skip(
      !devolucionE2E.presupuesto || !devolucionE2E.devolucion,
      "Necesita la devolución del test anterior",
    );
    test.setTimeout(120_000);
    const { presupuesto, devolucion } = devolucionE2E;
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
    await page.goto(`/comprobantes/${devolucion!.id}`);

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
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(ruta).toBe(`/c/${token}`);
    await expect(page.getByText("Link copiado").first()).toBeVisible();

    const anonimo = await browser.newContext({ baseURL });
    try {
      const publica = await anonimo.newPage();
      await publica.goto(ruta);
      const comprobante = publica.getByRole("region", { name: "Comprobante" });
      await expect(comprobante).toBeVisible({ timeout: 30000 });
      await expect(comprobante.getByText("Devolución", { exact: true })).toBeVisible();
      await expect(
        comprobante.getByText(nroOchoDigitos(devolucion!.numero), { exact: true }),
      ).toBeVisible();
      await expect(
        comprobante.getByText(
          `Devolución del Presupuesto N.º ${nroOchoDigitos(presupuesto!.numero)}`,
        ),
      ).toBeVisible();
      await expect(
        comprobante.getByText("Documento no válido como factura"),
      ).toBeVisible();
      // Sin CAE: no es una factura autorizada
      await expect(publica.getByText(/CAE/)).toHaveCount(0);
      await expect(publica.getByText(/1\.500,00/).first()).toBeVisible();
    } finally {
      await anonimo.close();
    }
  });

  test("8.28 stock espejo: la devolución repone lo que el presupuesto descontó", async () => {
    test.skip(
      !devolucionE2E.presupuesto || !devolucionE2E.devolucion || !devolucionE2E.stock,
      "Necesita la devolución del test anterior",
    );
    const { presupuesto, stock, descuentaStock } = devolucionE2E;
    const emitido = await datosDeComprobante(presupuesto!.id);
    const ahora = await stockDe(P1.barras);
    const stockAhora = ahora.porSucursal[emitido.sucursalId] ?? 0;
    // Con `DescontoStock` true (y el artículo descontando) vuelve +1 en la sucursal; si no, no cambia
    expect(descuentaStock).toBe(emitido.descontoStock === true && ahora.descuentaStock);
    expect(stockAhora).toBe(
      descuentaStock
        ? stock!.trasPresupuesto + CANTIDAD_DEVUELTA
        : stock!.trasPresupuesto,
    );
    devolucionE2E.stock = { ...stock!, trasDevolucion: stockAhora };
  });

  test("8.29 límites por API: más de lo que queda, y una factura", async ({
    e2ePage: page,
  }) => {
    test.skip(!devolucionE2E.presupuesto, "Necesita el presupuesto del test anterior");
    test.setTimeout(90_000);
    // Misma sucursal que usa la pantalla
    await page.goto("/ventas");
    const headers: Record<string, string> = devolucionE2E.sucursalHeader
      ? { "x-sucursal-id": devolucionE2E.sucursalHeader }
      : {};
    const presupuesto = devolucionE2E.presupuesto!;

    // Lo que queda por devolver, según la API
    const consulta = await page.request.get(
      `/api/comprobantes/devolucion?comprobanteId=${presupuesto.id}`,
      { headers },
    );
    expect(consulta.status(), await consulta.text()).toBe(200);
    const { renglones } = (await consulta.json()) as {
      renglones: { detalleId: number; descripcion: string; vendido: number; devuelto: number; disponible: number }[];
    };
    expect(renglones).toHaveLength(1);
    const renglon = renglones[0];
    expect(renglon.vendido).toBe(CANTIDAD_PRESUPUESTO);
    expect(renglon.devuelto).toBe(CANTIDAD_DEVUELTA);
    expect(renglon.disponible).toBe(CANTIDAD_PRESUPUESTO - CANTIDAD_DEVUELTA);

    // Más de lo que queda: 400 con el máximo, y no se emite nada
    const demasiado = await page.request.post("/api/comprobantes/devolucion", {
      headers,
      data: {
        comprobanteId: presupuesto.id,
        items: [{ detalleId: renglon.detalleId, cantidad: renglon.disponible + 1 }],
        tipoPago: 1,
      },
    });
    const cuerpo = await demasiado.text();
    expect(demasiado.status(), cuerpo).toBe(400);
    expect(cuerpo).toContain(`como máximo ${renglon.disponible}`);
    const sinCambios = await (
      await page.request.get(
        `/api/comprobantes/devolucion?comprobanteId=${presupuesto.id}`,
        { headers },
      )
    ).json();
    expect(sinCambios.renglones[0].disponible).toBe(renglon.disponible);

    // Una factura se corrige con Nota de Crédito (D15)
    if (factura) {
      const deFactura = await page.request.post("/api/comprobantes/devolucion", {
        headers,
        data: {
          comprobanteId: factura.id,
          items: [{ detalleId: renglon.detalleId, cantidad: 1 }],
          tipoPago: 1,
        },
      });
      const textoFactura = await deFactura.text();
      expect(deFactura.status(), textoFactura).toBe(400);
      expect(textoFactura).toContain("Las facturas se corrigen con una Nota de Crédito");
    }
  });
});

test.describe.serial("Fase 8 — Medios de pago (SPEC-PAGO-001)", () => {
  const PLATAFORMA = "Plataforma E2E";
  let plataformaId: number | null = null;
  /** Medios del comercio antes del test, para dejarlos como estaban aunque falle. */
  let mediosOriginales: number[] | null = null;

  const mediosGuardados = async (page: Page): Promise<number[]> =>
    (await leerConfiguracion(page) as unknown as { mediosPagoHabilitados: number[] })
      .mediosPagoHabilitados;

  /** Prende o apaga un medio desde Configuración › Ventas. */
  async function cambiarMedio(page: Page, medio: string, activo: boolean) {
    await page.goto("/configuracion/ventas");
    const interruptor = page.getByRole("switch", { name: medio, exact: true });
    await expect(interruptor).toBeEnabled({ timeout: 30000 });
    if ((await interruptor.isChecked()) !== activo) {
      await page.locator("label").filter({ has: interruptor }).click();
    }
    await expect(interruptor).toBeChecked({ checked: activo });
    const guardado = page.waitForResponse(
      (r) => r.url().includes("/api/configuracion") && r.request().method() === "PUT",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Guardar caja" }).click();
    const respuesta = await guardado;
    expect(respuesta.ok(), await respuesta.text()).toBe(true);
  }

  async function confirmar(page: Page) {
    const respuesta = page.waitForResponse(
      (r) => r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Confirmar venta" }).click();
    const creada = await respuesta;
    expect(creada.status(), await creada.text()).toBe(201);
    return {
      id: (await creada.json()).comprobante.id as number,
      formasPago: creada.request().postDataJSON().formasPago,
    };
  }

  test.afterEach(async ({ e2ePage: page }) => {
    if (!mediosOriginales) return;
    test.setTimeout(150_000);
    const cheque = mediosOriginales.includes(3);
    if ((await mediosGuardados(page)).includes(3) !== cheque) await cambiarMedio(page, "Cheque", cheque);
    expect(await mediosGuardados(page)).toEqual(mediosOriginales);
    mediosOriginales = null;
  });

  test("8.35 venta mixta: dos transferencias, una con plataforma, y débito", async ({ e2ePage: page }) => {
    test.setTimeout(150_000);
    const lista = await page.request.get(
      `/api/plataformas-pago?incluirInactivos=true&limit=100&q=${encodeURIComponent(PLATAFORMA)}`,
    );
    expect(lista.status(), await lista.text()).toBe(200);
    const existente = (await lista.json()).data.find(
      (p: { Nombre: string }) => p.Nombre === PLATAFORMA,
    );
    if (!existente) {
      const alta = await page.request.post("/api/plataformas-pago", { data: { Nombre: PLATAFORMA } });
      expect(alta.status(), await alta.text()).toBe(201);
      plataformaId = (await alta.json()).Id;
    } else {
      plataformaId = existente.Id;
      if (existente.EstaEliminado) {
        expect((await page.request.delete(`/api/plataformas-pago?Id=${plataformaId}`)).ok()).toBe(true);
      }
    }

    await sumarStock(page, P1.nombre, 3);
    const antes = await cajaAbierta(page, () => irAVentas(page));
    await agregarProducto(page, P1, "2");
    await expect(total(page, "3.000,00")).toBeVisible();

    await elegirMedio(page, "Transferencia");
    await agregarPago(page, "1000");
    // El medio ya usado se puede repetir
    await elegirMedio(page, "Transferencia");
    await page.getByRole("button", { name: "Agregar plataforma" }).click();
    await elegirOpcion(
      page,
      page.locator("[aria-haspopup='listbox']").filter({ hasText: "Plataforma" }).filter({ visible: true }).first(),
      PLATAFORMA,
    );
    await page.getByRole("button", { name: "Listo" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await agregarPago(page, "800");
    await elegirMedio(page, "Tarjeta");
    await agregarPago(page, "1200");
    await expect(
      page.getByText("Indicá si la tarjeta es de crédito o de débito").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Débito", exact: true }).click();
    await agregarPago(page, "1200");

    const venta = await confirmar(page);
    expect(venta.formasPago).toEqual([
      { tipoPago: 5, monto: 1000 },
      { tipoPago: 5, monto: 800, plataformaPagoId: plataformaId },
      { tipoPago: 2, monto: 1200, tipoTarjeta: "DEBITO" },
    ]);

    // La caja suma por medio, igual que antes
    const despues = await cajaAbierta(page, () => irAVentas(page));
    expect(despues.Id).toBe(antes.Id);
    expect(Number(despues.TotalEntradaTransf) - Number(antes.TotalEntradaTransf)).toBeCloseTo(1800, 2);
    expect(Number(despues.TotalEntradaTarjeta) - Number(antes.TotalEntradaTarjeta)).toBeCloseTo(1200, 2);

    await page.goto(`/comprobantes/${venta.id}`);
    await expect(page.getByText(`Transferencia · ${PLATAFORMA}`).first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByText("Tarjeta de débito", { exact: true }).first()).toBeVisible();
  });

  test("8.36 crédito en tres cuotas", async ({ e2ePage: page }) => {
    test.setTimeout(120_000);
    await irAVentas(page);
    await agregarProducto(page, P1);
    await elegirMedio(page, "Tarjeta");
    await page.getByRole("button", { name: "Crédito", exact: true }).click();
    await page.getByRole("button", { name: "Agregar detalle" }).click();
    await page.getByLabel("Cuotas").filter({ visible: true }).fill("3");
    await page.getByRole("button", { name: "Listo" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await agregarPago(page, "1500");
    const venta = await confirmar(page);
    expect(venta.formasPago).toEqual([
      { tipoPago: 2, monto: 1500, tipoTarjeta: "CREDITO", cantidadCuotas: 3 },
    ]);
    await page.goto(`/comprobantes/${venta.id}`);
    await expect(page.getByText("Tarjeta de crédito · 3 cuotas").first()).toBeVisible({ timeout: 30000 });
  });

  test("8.37 Cheque deshabilitado no se ofrece, y al habilitarlo vuelve", async ({ e2ePage: page }) => {
    test.setTimeout(180_000);
    mediosOriginales = await mediosGuardados(page);
    const opciones = async () => {
      const cargados = page.waitForResponse((r) => r.url().includes("/api/medios-pago"), { timeout: 30000 });
      await irAVentas(page);
      await cargados;
      await agregarProducto(page, P1);
      await selectorMedio(page).click();
      const visibles = page.locator('[role="option"]').filter({ visible: true });
      await expect(visibles.first()).toBeVisible();
      return visibles.allTextContents();
    };
    await cambiarMedio(page, "Cheque", false);
    const sinCheque = await opciones();
    expect(sinCheque).toContain("Transferencia");
    expect(sinCheque).not.toContain("Cheque");
    await cambiarMedio(page, "Cheque", true);
    expect(await opciones()).toContain("Cheque");
  });

  test("limpieza: la plataforma de prueba queda desactivada", async ({ e2ePage: page }) => {
    test.skip(!plataformaId, "No se llegó a crear");
    const baja = await page.request.delete(`/api/plataformas-pago?Id=${plataformaId}`);
    expect(baja.status(), await baja.text()).toBe(200);
    const medios = await (await page.request.get("/api/medios-pago")).json();
    expect(medios.plataformas.map((p: { nombre: string }) => p.nombre)).not.toContain(PLATAFORMA);
  });
});
