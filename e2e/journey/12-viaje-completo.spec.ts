/**
 * Fase 13 — Viaje completo: el día de trabajo de punta a punta
 * (ver README-fase-13.md).
 *
 * Un solo login y una sola pestaña para todo el recorrido (así no se gastan
 * intentos de login: el límite es por IP y lo comparten las otras fases).
 * Login → perfil del negocio → catálogo y cliente → caja → venta → se
 * verifica stock, comprobante y movimientos de la caja → cierre de caja →
 * dashboard y analíticas → el comprobante desde el historial de la caja.
 *
 * La caja se cierra y se vuelve a abrir enseguida (las otras fases la
 * necesitan abierta); el último test la deja abierta aunque falle algo antes.
 * El nombre de fantasía del negocio se cambia y se restaura siempre.
 */
import { expect, type Page, type Response } from "@playwright/test";
import { test, credenciales } from "../fixtures/auth";
import { E2E_TENANT } from "../fixtures/e2e-tenant";
import { fillProductForm } from "../fixtures/productos";

const PRODUCTO = { nombre: "Producto E2E", barras: "7790001110003" }; // $1500
const CLIENTE = { nombre: "Cliente Test", apellido: "E2E" };
const CLIENTE_COMPLETO = `${CLIENTE.nombre} ${CLIENTE.apellido}`;
const MARCA = "Marca E2E";
const CANTIDAD = 2;
const TOTAL = 3000; // 2 × $1500

// ── Estado que se comparte entre los pasos del día ───────────────────────────
let page: Page;
let stockAntes: number | null = null;
let ventasHoyAntes: { amount: number; transactions: number } | null = null;
let cajaId: number | null = null;
let venta: { id: number; numero: number } | null = null;

// ── Helpers ──────────────────────────────────────────────────────────────────

const decodificar = (r: Response) =>
  decodeURIComponent(r.url().replace(/\+/g, " "));

/**
 * Espera un GET a esa ruta exacta de la API (no a sus subrutas) cuya URL
 * contenga además los textos indicados.
 */
const esperarGet = (p: Page, ruta: string, ...partes: string[]) =>
  p.waitForResponse(
    (r) =>
      r.request().method() === "GET" &&
      new URL(r.url()).pathname === ruta &&
      partes.every((t) => decodificar(r).includes(t)),
    { timeout: 30000 },
  );

/** "#00000123": así muestra la app el número de comprobante. */
const numeroLargo = (n: number) => `#${String(n).padStart(8, "0")}`;

/** Un importe visible (hay copias ocultas para móvil). */
const importe = (p: Page, texto: string) =>
  p.getByText(`$${texto}`, { exact: true }).filter({ visible: true }).first();

/** Elige la primera opción de un Select por el texto de su placeholder. */
async function elegirPrimera(p: Page, placeholder: string) {
  const trigger = p
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: placeholder })
    .first();
  await trigger.scrollIntoViewIfNeeded();
  await expect(trigger).toBeEnabled({ timeout: 15000 });
  await trigger.click();
  const lista = p.locator('[role="listbox"]').last();
  const opcion = lista
    .locator('[role="option"]:not([aria-disabled="true"])')
    .first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await p.waitForTimeout(400); // animación del desplegable
  await opcion.click({ force: true, timeout: 10000 });
  await lista.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

/** Busca el producto por código de barras en /productos y devuelve el activo. */
async function leerProducto(p: Page) {
  await p.goto("/productos");
  await p.waitForLoadState("networkidle");
  const respuesta = esperarGet(p, "/api/productos", PRODUCTO.barras);
  await p
    .getByPlaceholder("Buscar por nombre, código o barras...")
    .fill(PRODUCTO.barras);
  const { data } = (await (await respuesta).json()) as {
    data: {
      Descripcion: string;
      CodigoBarra: string;
      EstaEliminado: boolean;
      Stock: number;
    }[];
  };
  return (
    data.find(
      (a) =>
        a.CodigoBarra === PRODUCTO.barras &&
        a.Descripcion === PRODUCTO.nombre &&
        !a.EstaEliminado,
    ) ?? null
  );
}

async function sumarStock(p: Page, cantidad: number) {
  await p
    .getByRole("button", { name: `Agregar Stock ${PRODUCTO.nombre}`, exact: true })
    .first()
    .click();
  const modal = p.getByRole("dialog");
  await expect(modal.getByText("Stock actual")).toBeVisible();
  await modal.locator("input").fill(String(cantidad));
  await modal.getByRole("button", { name: "Sumar Stock" }).click();
  await expect(p.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
}

/** El selector "Método" del pago en la pantalla de venta. */
const selectorMetodo = (p: Page) =>
  p
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Método" })
    .filter({ visible: true })
    .first();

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

/** Carrito con el producto, listo para cobrar (pantalla de venta abierta). */
async function cargarCarrito(p: Page) {
  await p.goto("/ventas");
  const buscador = p.locator("#product-search-input");
  await expect(buscador).toBeVisible({ timeout: 30000 });
  await expect(
    p.getByRole("button", { name: /Confirmar venta|Completar pago/ }),
  ).toBeVisible({ timeout: 30000 });
  return buscador;
}

// Caja (mismo criterio que la Fase 7)
const cajaCerrada = (p: Page) => p.getByText("La caja está cerrada");
const botonCerrar = (p: Page) =>
  p.getByRole("button", { name: "Cerrar Caja", exact: true });

type CajaApi = {
  Id: number;
  MontoInicial: number | string;
  TotalEntradaEfectivo: number | string;
  TotalSalidaEfectivo: number | string;
  Movimiento: { ComprobanteId: number | null; Monto: number | string }[];
} | null;

/** Va a /caja y devuelve la caja abierta según la API (null si está cerrada). */
async function irACaja(p: Page): Promise<CajaApi> {
  const respuesta = esperarGet(p, "/api/caja", "soloAbierta=true");
  await p.goto("/caja");
  const { caja } = (await (await respuesta).json()) as { caja: CajaApi };
  await expect(cajaCerrada(p).or(botonCerrar(p))).toBeVisible({
    timeout: 30000,
  });
  return caja;
}

async function abrirCaja(p: Page) {
  await p.getByRole("button", { name: "Abrir Caja" }).first().click();
  const modal = p.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: "Abrir Caja" })).toBeVisible();
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  await modal.getByRole("button", { name: "Abrir Caja" }).click();
  await expect(botonCerrar(p)).toBeVisible({ timeout: 20000 });
}

// ── El día de trabajo ────────────────────────────────────────────────────────

test.describe.serial("Fase 13 — Viaje completo", () => {
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page?.close();
  });

  test("13.1 login con admin_e2e → entra al sistema", async () => {
    await page.goto("/signin");
    await page.getByLabel(/nombre de usuario/i).fill(E2E_TENANT.adminUsername);
    await page
      .getByLabel("Contraseña", { exact: true })
      .fill(credenciales.e2eAdminPassword);
    await page
      .getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i })
      .click();
    const demasiados = page.getByText(/Demasiados intentos/i).first();
    await page
      .waitForURL(/\/(ventas|dashboard)/, { timeout: 25000 })
      .catch(async (e) => {
        if (await demasiados.isVisible()) {
          throw new Error(
            "Límite de login alcanzado: esperá un minuto y volvé a correr la fase",
          );
        }
        throw e;
      });
    // La app entra al dashboard (el README decía /ventas)
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("13.2 el sidebar muestra todos los módulos habilitados", async () => {
    // De paso se guardan las ventas del día antes de vender (para 13.17)
    const resumen = esperarGet(page, "/api/dashboard/summary");
    await page.goto("/dashboard");
    const { todaySales } = await (await resumen).json();
    ventasHoyAntes = {
      amount: Number(todaySales?.amount ?? 0),
      transactions: Number(todaySales?.transactions ?? 0),
    };

    const nav = page.locator("nav#Scroll");
    await expect(nav).toBeVisible({ timeout: 30000 });
    for (const seccion of [
      "Principal",
      "Ventas",
      "Artículos",
      "Clientes",
      "Proveedores",
      "Analíticas",
      "Gestión",
      "Sistema",
    ]) {
      await expect(
        nav.getByRole("button", { name: seccion, exact: true }),
      ).toBeVisible();
    }
    // Con el onboarding sin completar los links quedan en "#": acá tienen ruta
    for (const ruta of [
      "/dashboard",
      "/ventas",
      "/caja",
      "/productos",
      "/clientes",
      "/proveedores",
      "/analiticas",
      "/empleados",
      "/sucursales",
      "/configuracion",
    ]) {
      await expect(nav.locator(`a[href="${ruta}"]`)).toHaveCount(1);
    }
  });

  test("13.3 y 13.4 perfil del negocio: cambia el nombre de fantasía, guarda y lo restaura", async () => {
    test.setTimeout(150_000);
    const campo = () => page.getByLabel("Nombre de fantasía");
    const guardar = async (valor: string) => {
      await campo().fill(valor);
      const respuesta = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/configuracion") &&
          r.request().method() === "PUT",
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      const r = await respuesta;
      expect(r.status(), await r.text()).toBe(200);
      await expect(
        page.getByText("Configuración guardada").first(),
      ).toBeVisible({ timeout: 15000 });
    };
    const abrirPerfil = async () => {
      const respuesta = esperarGet(page, "/api/configuracion");
      await page.goto("/configuracion");
      const { configuracion } = await (await respuesta).json();
      await expect(campo()).toBeVisible({ timeout: 30000 });
      return configuracion as {
        nombreFantasia: string;
        localidadId: number | null;
      };
    };

    const original = await abrirPerfil();
    const nombreOriginal = original.nombreFantasia ?? "";
    const nombreNuevo = `Almacén Viaje E2E ${Date.now() % 100000}`;
    let cambiado = false;
    try {
      // Guardar exige la localidad: si el comercio no la tiene, se completa
      if (!original.localidadId) {
        // Cada elección carga la lista siguiente: se espera esa respuesta
        // antes de abrirla (mientras carga, el select se deshabilita y cierra)
        const departamentos = esperarGet(page, "/api/departamentos");
        await elegirPrimera(page, "Seleccioná una provincia");
        await departamentos;
        const localidades = esperarGet(page, "/api/localidades");
        await elegirPrimera(page, "Seleccioná departamento");
        await localidades;
        await elegirPrimera(page, "Seleccioná localidad");
      }
      cambiado = true;
      await guardar(nombreNuevo);

      // 13.4 quedó guardado: al volver a entrar se ve el nombre nuevo
      const guardado = await abrirPerfil();
      expect(guardado.nombreFantasia).toBe(nombreNuevo);
      await expect(campo()).toHaveValue(nombreNuevo);
    } finally {
      if (cambiado) {
        await abrirPerfil();
        await guardar(nombreOriginal);
        expect((await abrirPerfil()).nombreFantasia).toBe(nombreOriginal);
      }
    }
  });

  test("13.4b perfil con un dato obligatorio vacío: no se guarda nada (ni el nombre del comercio)", async () => {
    test.setTimeout(90_000);
    const tenantAntes = esperarGet(page, "/api/tenant");
    await page.goto("/configuracion");
    const nombreComercio = ((await (await tenantAntes).json()) as {
      tenant: { nombre: string; dominio: string };
    }).tenant;
    const nombre = page.getByLabel("Nombre del tenant");
    await expect(nombre).toHaveValue(nombreComercio.nombre, { timeout: 30000 });

    try {
      await nombre.fill(`${nombreComercio.nombre} NO GUARDAR`);
      await page.getByLabel("Razón social").fill("");
      const respuesta = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/configuracion") &&
          r.request().method() === "PUT",
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      expect((await respuesta).status()).toBe(400);
      await expect(page.getByText("Configuración guardada")).toHaveCount(0);
    } finally {
      // El nombre del comercio no cambió en el servidor
      const r = await page.request.get("/api/tenant");
      const { tenant } = (await r.json()) as { tenant: { nombre: string } };
      if (tenant.nombre !== nombreComercio.nombre) {
        // Red de seguridad si el error volviera: restaurar el nombre
        await page.request.put("/api/tenant", {
          data: { nombre: nombreComercio.nombre },
        });
      }
      expect(tenant.nombre).toBe(nombreComercio.nombre);
    }
  });

  test("13.5 'Marca E2E' existe (o se crea)", async () => {
    await page.goto("/productos/marcas");
    const buscador = page.getByPlaceholder("Buscar marcas...");
    await expect(buscador).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState("networkidle");
    const respuesta = esperarGet(page, "/api/marcas", MARCA);
    await buscador.fill(MARCA);
    const { data } = (await (await respuesta).json()) as {
      data: { Descripcion: string }[];
    };
    if (!data.some((m) => m.Descripcion === MARCA)) {
      await buscador.clear();
      await page.getByRole("button", { name: "Nuevo" }).click();
      await page.getByPlaceholder("Nombre de la marca").fill(MARCA);
      await page.getByRole("button", { name: "Crear" }).click();
      await expect(
        page.getByText("Registro creado correctamente").first(),
      ).toBeVisible({ timeout: 15000 });
      await buscador.fill(MARCA);
    }
    await expect(
      page.getByRole("rowheader", { name: MARCA, exact: true }).first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test("13.6 'Producto E2E' existe con stock para vender (o se crea)", async () => {
    test.setTimeout(150_000);
    let producto = await leerProducto(page);
    if (!producto) {
      await page.goto("/productos/new");
      await page.waitForLoadState("networkidle");
      await fillProductForm(page, {
        descripcion: PRODUCTO.nombre,
        codigoBarras: PRODUCTO.barras,
        precioCosto: "1500",
      });
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(
        page.getByText(/Producto creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
      producto = await leerProducto(page);
    }
    expect(producto, "No se encontró el producto activo").not.toBeNull();
    if (producto!.Stock < CANTIDAD) {
      await sumarStock(page, 10);
      producto = await leerProducto(page);
    }
    await expect(
      page.getByRole("row").filter({ hasText: PRODUCTO.nombre }).first(),
    ).toBeVisible();
    stockAntes = producto!.Stock;
    expect(stockAntes).toBeGreaterThanOrEqual(CANTIDAD);
  });

  test("13.7 'Cliente Test E2E' existe (o se crea)", async () => {
    test.setTimeout(120_000);
    const buscarCliente = async () => {
      await page.goto("/clientes");
      await page.waitForLoadState("networkidle");
      const respuesta = esperarGet(page, "/api/clientes", CLIENTE.nombre);
      await page
        .getByPlaceholder("Buscar por nombre, email, dni")
        .fill(CLIENTE.nombre);
      await respuesta;
      await page.waitForTimeout(500); // render
      return page
        .getByRole("row")
        .filter({ hasText: CLIENTE.nombre })
        .filter({ hasText: CLIENTE.apellido })
        .first();
    };
    let fila = await buscarCliente();
    if (!(await fila.count())) {
      await page.goto("/clientes/new");
      await expect(page.getByPlaceholder("Juan")).toBeVisible({ timeout: 30000 });
      await page.waitForLoadState("networkidle");
      await page.getByPlaceholder("Juan").fill(CLIENTE.nombre);
      await page.getByPlaceholder("Pérez").fill(CLIENTE.apellido);
      await page.getByPlaceholder("12345678").fill("12345678");
      await page
        .getByPlaceholder("cliente@ejemplo.com")
        .fill("cliente.test.e2e@test.com");
      await page.getByPlaceholder("+54 11 1234-5678").fill("11-9999-8888");
      await page.getByPlaceholder("Calle 123").fill("Calle Test 123");
      await elegirPrimera(page, "Condición frente al IVA");
      await elegirPrimera(page, "Selecciona una provincia");
      await elegirPrimera(page, "Selecciona un departamento");
      await elegirPrimera(page, "Selecciona una localidad");
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(
        page.getByText(/Cliente creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
      fila = await buscarCliente();
    }
    await expect(fila).toBeVisible();
  });

  test("13.8 y 13.9 la caja queda abierta con su monto inicial", async () => {
    let caja = await irACaja(page);
    if (!caja) {
      await abrirCaja(page);
      caja = await irACaja(page);
    }
    expect(caja, "La caja debería estar abierta").not.toBeNull();
    await expect(botonCerrar(page)).toBeVisible();
    expect(Number.isFinite(Number(caja!.MontoInicial))).toBe(true);
    cajaId = Number(caja!.Id);
  });

  test("13.10 a 13.14 venta: producto por nombre, cantidad 2, cliente y pago en efectivo", async () => {
    test.setTimeout(150_000);
    const buscador = await cargarCarrito(page);

    // 13.10 buscar por nombre: aparece la tarjeta con el stock actual
    const busqueda = esperarGet(page, "/api/ventas/productos", PRODUCTO.nombre);
    await buscador.fill(PRODUCTO.nombre);
    await buscador.press("Enter");
    await busqueda;
    const tarjeta = page
      .locator("button")
      .filter({ has: page.locator(`p[title="${PRODUCTO.nombre}"]`) })
      .filter({ visible: true })
      .first();
    await expect(tarjeta).toBeVisible({ timeout: 20000 });
    await expect(tarjeta).toContainText(`Stock: ${stockAntes}`);
    await expect(tarjeta).toContainText("1.500,00");

    // 13.11 al carrito, cantidad 2
    await tarjeta.click();
    await confirmarEnEspera(page, PRODUCTO.nombre);
    await expect(
      page
        .getByRole("button", { name: `Eliminar ${PRODUCTO.nombre}`, exact: true })
        .first(),
    ).toBeAttached({ timeout: 20000 });
    await expect(importe(page, "1.500,00")).toBeVisible();
    await page
      .locator('button[aria-label="Aumentar cantidad"]:visible')
      .first()
      .click();
    await expect(importe(page, "3.000,00")).toBeVisible();

    // 13.12 cliente
    await page.locator('[data-shortcut="cliente-trigger"]').first().click();
    const modal = page.getByRole("dialog");
    await modal
      .getByPlaceholder("Buscar por Nombre, DNI, Email...")
      .fill(CLIENTE.nombre);
    await modal
      .getByRole("row")
      .filter({ hasText: CLIENTE_COMPLETO })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByText(CLIENTE_COMPLETO).filter({ visible: true }).first(),
    ).toBeVisible();

    // 13.13 efectivo: la venta pide el pago exacto. Con $5000 no deja
    // confirmar (no calcula vuelto), así que se cobra el total justo.
    const monto = page.getByLabel("Monto", { exact: true }).first();
    await expect(selectorMetodo(page)).toContainText("Efectivo");
    await monto.fill("5000");
    await page.getByRole("button", { name: "Agregar pago" }).click();
    await expect(
      page.getByRole("button", { name: "Completar pago" }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Eliminar pago Efectivo" })
      .first()
      .click();
    // Al quitar el pago, el método vuelve a Efectivo
    await expect(selectorMetodo(page)).toContainText("Efectivo");
    await monto.fill(String(TOTAL));
    await page.getByRole("button", { name: "Agregar pago" }).click();
    await expect(
      page.getByRole("button", { name: "Eliminar pago Efectivo" }).first(),
    ).toBeVisible();

    // 13.14 confirmar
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
    expect(comprobante.total).toBe(TOTAL);
    venta = { id: Number(comprobante.id), numero: Number(comprobante.numero) };
    await expect(page.getByText(/Venta registrada/).first()).toBeVisible();
  });

  test("después de la venta: el stock bajó en 2", async () => {
    expect(venta, "Necesita la venta del paso anterior").not.toBeNull();
    const producto = await leerProducto(page);
    expect(producto!.Stock).toBe(stockAntes! - CANTIDAD);
  });

  test("después de la venta: el comprobante tiene cliente, total y renglón", async () => {
    expect(venta, "Necesita la venta del paso anterior").not.toBeNull();
    const detalle = esperarGet(page, "/api/comprobantes", `id=${venta!.id}`);
    await page.goto(`/comprobantes/${venta!.id}`);
    await detalle;
    await expect(page.getByText(numeroLargo(venta!.numero)).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByText(CLIENTE_COMPLETO, { exact: true }).first(),
    ).toBeVisible();
    // Un solo renglón: 2 × Producto E2E a $1.500 = $3.000
    const renglones = page
      .getByRole("row")
      .filter({ hasText: "SKU:" })
      .filter({ visible: true });
    await expect(renglones).toHaveCount(1);
    const renglon = renglones.first();
    await expect(renglon).toContainText(PRODUCTO.nombre);
    await expect(renglon.getByRole("rowheader")).toHaveText(String(CANTIDAD));
    await expect(renglon).toContainText("1.500,00");
    await expect(renglon).toContainText("3.000,00");
    // Cobrada en efectivo
    await expect(page.getByText("Formas de pago recibidas")).toBeVisible();
    await expect(page.getByText("EFECTIVO", { exact: true })).toBeVisible();
    await expect(page.getByText("TARJETA", { exact: true })).toHaveCount(0);
  });

  test("después de la venta: aparece en los movimientos de la caja", async () => {
    expect(venta, "Necesita la venta del paso anterior").not.toBeNull();
    const caja = await irACaja(page);
    expect(Number(caja?.Id)).toBe(cajaId);
    const mov = caja!.Movimiento.find(
      (m) => Number(m.ComprobanteId) === venta!.id,
    );
    expect(mov, "La venta no está en los movimientos de la caja").toBeTruthy();
    expect(Number(mov!.Monto)).toBe(TOTAL);

    await page
      .getByPlaceholder("Buscar movimiento...")
      .fill(String(venta!.numero));
    const fila = page
      .getByRole("row")
      .filter({ hasText: numeroLargo(venta!.numero) })
      .first();
    await expect(fila).toBeVisible({ timeout: 15000 });
    await expect(fila).toContainText("3.000,00");
    await expect(fila).toContainText("Entrada");
  });

  test("13.15 y 13.16 cierre de caja con el efectivo contado (y se reabre enseguida)", async () => {
    test.setTimeout(120_000);
    const caja = await irACaja(page);
    expect(caja, "La caja debería estar abierta").not.toBeNull();
    const esperado =
      Math.round(
        (Number(caja!.MontoInicial) +
          Number(caja!.TotalEntradaEfectivo) -
          Number(caja!.TotalSalidaEfectivo)) *
          100,
      ) / 100;
    try {
      // 13.15 se cuenta exactamente lo esperado: la caja cuadra
      await botonCerrar(page).click();
      const modal = page.getByRole("dialog");
      await expect(modal.getByText("Cierre de Caja")).toBeVisible();
      // El esperado puede ser negativo si una compra o gasto en efectivo
      // superó lo que había (otras fases usan esta caja): se cuenta 0
      const contado = Math.max(esperado, 0);
      await modal
        .getByLabel("Efectivo contado en la caja")
        .fill(String(contado).replace(".", ","));
      await expect(
        modal.getByText(esperado >= 0 ? /cuadra perfecto/ : /hay dinero de más/),
      ).toBeVisible();
      await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
      await expect(
        page.getByText("La caja se cerró exitosamente").first(),
      ).toBeVisible({ timeout: 20000 });

      // 13.16 cerrada en la pantalla y en la API
      await expect(cajaCerrada(page)).toBeVisible({ timeout: 20000 });
      expect(await irACaja(page)).toBeNull();
      await expect(
        page.getByRole("button", { name: "Abrir Caja" }).first(),
      ).toBeVisible();
    } finally {
      // Las otras fases necesitan la caja abierta: se reabre ya
      if (!(await irACaja(page))) await abrirCaja(page);
    }
    expect(await irACaja(page)).not.toBeNull();
  });

  test("13.17 el dashboard suma la venta a las ventas del día", async () => {
    expect(venta, "Necesita la venta").not.toBeNull();
    const resumen = esperarGet(page, "/api/dashboard/summary");
    await page.goto("/dashboard");
    const { todaySales } = await (await resumen).json();
    const amount = Number(todaySales?.amount ?? 0);
    const transactions = Number(todaySales?.transactions ?? 0);
    expect(amount).toBeGreaterThanOrEqual(ventasHoyAntes!.amount + TOTAL);
    expect(transactions).toBeGreaterThanOrEqual(
      ventasHoyAntes!.transactions + 1,
    );
    await expect(page.getByText("Ventas del día").first()).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByText(`$${amount.toLocaleString("es-AR")}`).first(),
    ).toBeVisible();
    await expect(
      page.getByText(`${transactions} Transacciones`).first(),
    ).toBeVisible();
  });

  test("13.18 analíticas: KPIs y gráficos cargados", async () => {
    const kpis = esperarGet(page, "/api/analiticas/kpis");
    const graficas = esperarGet(page, "/api/analiticas/graficas");
    await page.goto("/analiticas");
    expect((await kpis).status()).toBe(200);
    expect((await graficas).status()).toBe(200);
    for (const kpi of ["Ingresos Netos", "Tickets Emitidos", "Productos Vendidos"]) {
      await expect(page.getByText(kpi).first()).toBeVisible({ timeout: 30000 });
    }
    // Los gráficos (recharts) dibujan su SVG
    await expect(page.locator(".recharts-surface").first()).toBeVisible({
      timeout: 30000,
    });
  });

  test("13.19 el comprobante se encuentra desde el historial de la caja", async () => {
    expect(venta && cajaId, "Necesita la venta y la caja").toBeTruthy();
    await page.goto(`/caja/historial/${cajaId}`);
    const buscador = page.getByPlaceholder("Buscar movimiento...");
    await expect(buscador).toBeVisible({ timeout: 30000 });
    await buscador.fill(String(venta!.numero));
    const fila = page
      .getByRole("row")
      .filter({ hasText: `Comp. #${venta!.numero}` })
      .first();
    await expect(fila).toBeVisible({ timeout: 15000 });
    await expect(fila).toContainText("3.000,00");
    await fila.getByRole("button").last().click();
    await page.waitForURL(`**/comprobantes/${venta!.id}`, { timeout: 20000 });
    await expect(page.getByText(numeroLargo(venta!.numero)).first()).toBeVisible({
      timeout: 30000,
    });
  });
});

// Error encontrado en esta fase y ya corregido (ver README-fase-13.md)
test.describe("Fase 13 — pago quitado", () => {
  test(
    "al quitar el único pago, el método vuelve a Efectivo",
    async ({ e2ePage: p }) => {
      // VentaFooter.tsx: al agregar el pago en efectivo, "Efectivo" sale de
      // las opciones y un efecto cambia el método a "Tarjeta"; al quitar el
      // pago nadie lo vuelve al predeterminado, y el siguiente "Agregar pago"
      // se registra como tarjeta sin que el cajero lo note.
      const buscador = await cargarCarrito(p);
      await buscador.fill(PRODUCTO.barras);
      await buscador.press("Enter");
      await confirmarEnEspera(p, PRODUCTO.nombre);
      await expect(importe(p, "1.500,00")).toBeVisible({ timeout: 20000 });
      await expect(selectorMetodo(p)).toContainText("Efectivo");
      await p.getByLabel("Monto", { exact: true }).first().fill("5000");
      await p.getByRole("button", { name: "Agregar pago" }).click();
      await p.getByRole("button", { name: "Eliminar pago Efectivo" }).click();
      await expect(selectorMetodo(p)).toContainText("Efectivo");
    },
  );
});

// Fuera del grupo serial: corre aunque falle algún paso del día
test.describe("Fase 13 — final", () => {
  test("final: la caja queda abierta para las otras fases", async ({
    e2ePage: p,
  }) => {
    if (!(await irACaja(p))) await abrirCaja(p);
    await expect(botonCerrar(p)).toBeVisible();
  });
});
