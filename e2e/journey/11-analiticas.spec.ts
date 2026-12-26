/**
 * Fase 12 — Dashboard y Analíticas (ver README-fase-12.md).
 *
 * Solo lectura: no crea ni modifica datos. Otros specs pueden estar vendiendo
 * y abriendo/cerrando la caja en paralelo con el mismo usuario, así que no
 * hay aserciones sobre valores absolutos: cada número de la pantalla se
 * compara con la respuesta de la API que esa misma carga recibió, y los
 * cruces entre APIs se reintentan hasta que coinciden (si entra una venta
 * entre dos consultas, la siguiente vuelta ya la ve en las dos).
 *
 * Se inicia sesión una sola vez para toda la fase (página compartida): el
 * login tiene límite de intentos por usuario y lo comparten los otros specs.
 *
 * Los `test.fixme` del final documentan errores de la app: comparan la API
 * contra la base (consulta de solo lectura con Prisma). Ver el detalle en
 * README-fase-12.md.
 */
import { existsSync } from "node:fs";
import { expect, type Page, type Response } from "@playwright/test";
import { test, loginAsE2ETenant } from "../fixtures/auth";
import { E2E_TENANT } from "../fixtures/e2e-tenant";

// ── Tipos de las respuestas ──────────────────────────────────────────────────

type Variable = { valor: number; variacion: number; periodoAnterior: number };
type Kpis = {
  periodo: { desde: string; hasta: string };
  kpis: {
    ingresosNetos: Variable;
    margenGanancia: Variable;
    tickets: Variable;
    productosVendidos: Variable;
    clientesActivos: Variable;
    ivaFacturado: Variable;
    descuentos: Variable;
    notasCredito: { valor: number; periodoAnterior: number };
  };
};
type Complementarios = { gastos?: { total: number; totalGanancia: number } };
type PuntoIngresos = {
  fecha: string;
  ingresos: number;
  descuentos: number;
  facturas: number;
  todos: number;
};
type Pago = { nombre: string; monto: number };
type ProductoGrafica = { nombre: string; cantidad: number; monto: number };
type Graficas<T> = { tipo: string; datos: T[] };
type Resumen = {
  todaySales: { amount: number; transactions: number; percentage: number };
  lowStock: { count: number };
  todayExpenses: { amount: number; count: number };
};
type TopProductos = {
  totalUnidades: number;
  topProducts: Array<{ name: string; uds: number; pct: number }>;
};
type MediosDePago = {
  totalTransacciones: number;
  paymentMethods: Array<{ name: string; pct: number; money: number; count: number }>;
};
type StockBajo = { totalCount: number; lowStockItems: { name: string }[] };

/** Respuestas de una carga de /analiticas. */
type CargaAnaliticas = {
  params: { fechaDesde: string; fechaHasta: string };
  kpis: Kpis;
  ingresos: Graficas<PuntoIngresos>;
  pagos: Graficas<Pago>;
  productos: Graficas<ProductoGrafica>;
  complementarios: Complementarios;
};

// ── Fechas ───────────────────────────────────────────────────────────────────

/** Fecha de hoy en Argentina ("YYYY-MM-DD"), que es como la interpreta la API. */
const hoyAR = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());

/** Mismo criterio que src/lib/utils/rangoFechas.ts (Argentina, UTC-3). */
const inicioDelDia = (fecha: string) => new Date(`${fecha}T00:00:00.000-03:00`);
const finDelDia = (fecha: string) => new Date(`${fecha}T23:59:59.999-03:00`);

const DIA_MS = 24 * 60 * 60 * 1000;

// ── Red ──────────────────────────────────────────────────────────────────────

/** Espera un GET a `ruta` cuyos parámetros incluyan `params`. */
function esperarApi(
  page: Page,
  ruta: string,
  params: Record<string, string> = {},
): Promise<Response> {
  return page.waitForResponse(
    (r) => {
      const url = new URL(r.url());
      return (
        url.pathname === ruta &&
        r.request().method() === "GET" &&
        Object.entries(params).every(([k, v]) => url.searchParams.get(k) === v)
      );
    },
    { timeout: 60_000 },
  );
}

async function json<T>(respuesta: Promise<Response>): Promise<T> {
  const r = await respuesta;
  if (r.status() !== 200) {
    const cuerpo = await r.text().catch(() => "(sin cuerpo)");
    expect(r.status(), `${r.url()}: ${cuerpo}`).toBe(200);
  }
  try {
    return (await r.json()) as T;
  } catch {
    // El navegador puede descartar el cuerpo si la pantalla vuelve a pedir la misma ruta:
    // se repite el GET con la misma sesión y la misma sucursal (sin el header
    // x-sucursal-id, las rutas del dashboard responden 400 "Sucursal no especificada")
    const sucursal = r.request().headers()["x-sucursal-id"];
    const otra = await r
      .frame()
      .page()
      .request.get(r.url(), sucursal ? { headers: { "x-sucursal-id": sucursal } } : undefined);
    expect(otra.status(), `${r.url()}: ${await otra.text()}`).toBe(200);
    return (await otra.json()) as T;
  }
}

/** GET con la sesión de la página (mismas cookies que la pantalla). */
async function pedir<T>(
  page: Page,
  ruta: string,
  params: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<T> {
  const query = new URLSearchParams(params).toString();
  const r = await page.request.get(query ? `${ruta}?${query}` : ruta, { headers });
  expect(r.status(), `${ruta}: ${await r.text()}`).toBe(200);
  return (await r.json()) as T;
}

/** Prepara la espera de las 5 consultas que hace /analiticas para un rango. */
function esperarAnaliticas(
  page: Page,
  fechas?: { fechaDesde: string; fechaHasta: string },
) {
  const p = fechas ?? {};
  const kpis = esperarApi(page, "/api/analiticas/kpis", p);
  const ingresos = esperarApi(page, "/api/analiticas/graficas", { ...p, tipo: "ingresos" });
  const pagos = esperarApi(page, "/api/analiticas/graficas", { ...p, tipo: "pagos" });
  const productos = esperarApi(page, "/api/analiticas/graficas", { ...p, tipo: "productos" });
  const complementarios = esperarApi(page, "/api/analiticas/complementarios", p);

  return async (): Promise<CargaAnaliticas> => {
    const respuestaKpis = await kpis;
    const url = new URL(respuestaKpis.url());
    const params = {
      fechaDesde: url.searchParams.get("fechaDesde") ?? "",
      fechaHasta: url.searchParams.get("fechaHasta") ?? "",
    };
    const carga: CargaAnaliticas = {
      params,
      kpis: await json<Kpis>(Promise.resolve(respuestaKpis)),
      ingresos: await json(ingresos),
      pagos: await json(pagos),
      productos: await json(productos),
      complementarios: await json(complementarios),
    };
    // Las cinco consultas tienen que pedir el mismo período
    for (const r of [await ingresos, await pagos, await productos, await complementarios]) {
      const u = new URL(r.url());
      expect(u.searchParams.get("fechaDesde"), r.url()).toBe(params.fechaDesde);
      expect(u.searchParams.get("fechaHasta"), r.url()).toBe(params.fechaHasta);
    }
    return carga;
  };
}

// ── Formatos (se calculan en el navegador, con el mismo Intl que la app) ────

type Formato = "pesosDashboard" | "moneda" | "monedaCentavos" | "numero";

function formatear(page: Page, valor: number, formato: Formato) {
  return page.evaluate(
    ([v, f]) => {
      switch (f) {
        case "pesosDashboard": // StatCard: `$${n.toLocaleString("es-AR")}`
          return `$${v.toLocaleString("es-AR")}`;
        case "moneda": // KPICard format="currency"
          return new Intl.NumberFormat("es-AR", {
            style: "currency",
            currency: "ARS",
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
          }).format(v);
        case "monedaCentavos": // GraficaProductos
          return new Intl.NumberFormat("es-AR", {
            style: "currency",
            currency: "ARS",
          }).format(v);
        default: // KPICard format="number"
          return new Intl.NumberFormat("es-AR").format(v);
      }
    },
    [valor, formato] as const,
  );
}

const variacionTexto = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
const centavos = (n: number) => Math.round(n * 100);
const sumar = <T,>(lista: T[], campo: (x: T) => number) =>
  lista.reduce((s, x) => s + campo(x), 0);

// ── Selectores ───────────────────────────────────────────────────────────────

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Título de una tarjeta (StatCard o KPICard): un <p> con ese texto exacto. */
const tituloTarjeta = (page: Page, titulo: string) =>
  page
    .locator("p")
    .filter({ hasText: new RegExp(`^${escapar(titulo)}$`) })
    .filter({ visible: true });

/** Dashboard: el valor grande (h3) y el subtítulo de una StatCard. */
const valorStat = (page: Page, titulo: string) =>
  tituloTarjeta(page, titulo).locator("xpath=following-sibling::h3[1]");
const subtituloStat = (page: Page, titulo: string) =>
  tituloTarjeta(page, titulo).locator("xpath=following-sibling::p[1]");

/** Analíticas: el valor de una KPICard y el bloque título+valor+variación. */
const valorKpi = (page: Page, titulo: string) =>
  tituloTarjeta(page, titulo).locator("xpath=following-sibling::p[1]");
const bloqueKpi = (page: Page, titulo: string) =>
  tituloTarjeta(page, titulo).locator("xpath=..");

/** Panel de un gráfico de /analiticas, por su título. */
const panel = (page: Page, titulo: string) =>
  page
    .locator("div.backdrop-blur-xl")
    .filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });

/** Escribe una fecha en el DateRangePicker (segmentos día/mes/año de react-aria). */
async function escribirFecha(page: Page, extremo: "start" | "end", fecha: string) {
  const [anio, mes, dia] = fecha.split("-");
  const campo = page.locator(`[data-slot="${extremo}-input"]`);
  for (const [tipo, valor] of [
    ["year", anio],
    ["month", mes],
    ["day", dia],
  ] as const) {
    const segmento = campo.locator(`[role="spinbutton"][data-type="${tipo}"]`);
    await segmento.click();
    await page.keyboard.type(valor);
    await expect(segmento).toHaveAttribute("aria-valuenow", String(Number(valor)));
  }
  await expect(campo).toHaveAttribute("value", fecha);
}

/** Elige un rango, aprieta "Aplicar" y devuelve lo que respondió la API. */
async function filtrarPorFechas(page: Page, desde: string, hasta: string) {
  await escribirFecha(page, "start", desde);
  await escribirFecha(page, "end", hasta);
  const carga = esperarAnaliticas(page, { fechaDesde: desde, fechaHasta: hasta });
  await page.getByRole("button", { name: /Aplicar/ }).click();
  return carga();
}

// ── Verificaciones de pantalla contra API ───────────────────────────────────

async function verificarKpis(page: Page, { kpis, complementarios }: CargaAnaliticas) {
  const k = kpis.kpis;
  const nc = k.notasCredito;
  const tarjetas: Array<[string, number, Formato, number | null]> = [
    ["Ingresos Netos", k.ingresosNetos.valor, "moneda", k.ingresosNetos.variacion],
    [
      "Margen de Ganancia (Ventas)",
      k.margenGanancia.valor,
      "moneda",
      k.margenGanancia.variacion,
    ],
    ["Tickets Emitidos", k.tickets.valor, "numero", k.tickets.variacion],
    [
      "Productos Vendidos",
      k.productosVendidos.valor,
      "numero",
      k.productosVendidos.variacion,
    ],
    ["Clientes Activos", k.clientesActivos.valor, "numero", k.clientesActivos.variacion],
    ["IVA Facturado", k.ivaFacturado.valor, "moneda", k.ivaFacturado.variacion],
    ["Descuentos Aplicados", k.descuentos.valor, "moneda", k.descuentos.variacion],
    [
      "Notas de Crédito",
      nc.valor,
      "numero",
      // Igual que la página: la variación de NC se calcula en el front
      nc.periodoAnterior > 0
        ? ((nc.valor - nc.periodoAnterior) / nc.periodoAnterior) * 100
        : 0,
    ],
  ];
  if (complementarios.gastos) {
    tarjetas.push(
      ["Total Gastos", complementarios.gastos.total, "moneda", null],
      ["Ganancia de Cajas", complementarios.gastos.totalGanancia, "moneda", null],
    );
  }
  for (const [titulo, valor, formato, variacion] of tarjetas) {
    await expect(valorKpi(page, titulo), titulo).toHaveText(
      await formatear(page, valor, formato),
      { timeout: 30_000 },
    );
    if (variacion !== null) {
      await expect(bloqueKpi(page, titulo), `${titulo} (variación)`).toContainText(
        variacionTexto(variacion),
      );
    }
  }
}

async function verificarGraficos(page: Page, carga: CargaAnaliticas) {
  // Ingresos: gráfico de áreas o mensaje de vacío
  const ingresos = panel(page, "Ingresos Totales");
  await expect(ingresos).toBeVisible();
  if (carga.ingresos.datos.length) {
    await expect(ingresos.locator("svg.recharts-surface").first()).toBeVisible();
    await expect(ingresos.locator(".recharts-area")).toHaveCount(2);
    const leyenda = await ingresos.locator(".recharts-legend-item-text").allTextContents();
    expect(leyenda.sort()).toEqual(["Descuentos", "Ingresos Netos"]);
    // Cada fecha del eje X es un punto que mandó la API
    const fechas = carga.ingresos.datos.map((d) => d.fecha.split("T")[0]);
    // (recharts 3 dibuja las etiquetas de los ejes en otra capa del svg)
    const etiquetasX = ingresos
      .locator("svg text")
      .filter({ hasText: /^\s*\d{4}-\d{2}-\d{2}\s*$/ });
    await expect(etiquetasX.first()).toBeVisible();
    for (const t of await etiquetasX.allTextContents()) {
      expect(fechas).toContain(t.trim());
    }
  } else {
    await expect(
      ingresos.getByText("No hay datos disponibles para el período seleccionado"),
    ).toBeVisible();
  }

  // Medios de pago: una porción y una entrada de leyenda por medio con monto
  const pagos = panel(page, "Mix de Medios de Pago");
  await expect(pagos).toBeVisible();
  const conMonto = carga.pagos.datos.filter((d) => d.monto > 0).map((d) => d.nombre);
  if (conMonto.length) {
    await expect(pagos.locator(".recharts-pie-sector")).toHaveCount(conMonto.length);
    const leyenda = await pagos.locator(".recharts-legend-item-text").allTextContents();
    expect(leyenda.sort()).toEqual([...conMonto].sort());
  } else {
    await expect(
      pagos.getByText("No hay datos de pagos para el período seleccionado"),
    ).toBeVisible();
  }

  // Ranking de productos: mismo orden, montos y unidades que la API
  const top = carga.productos.datos.slice(0, 10);
  if (top.length) {
    const ranking = panel(page, "Ranking de Productos por Ventas");
    await expect(ranking.locator("span.font-medium.text-slate-700")).toHaveText(
      top.map((p) => p.nombre),
    );
    const montos: string[] = [];
    for (const p of top) montos.push(await formatear(page, p.monto, "monedaCentavos"));
    await expect(ranking.locator("span.font-bold.text-slate-800")).toHaveText(montos);
    await expect(ranking.locator("span.text-slate-400", { hasText: "un." })).toHaveText(
      top.map((p) => `${p.cantidad} un.`),
    );
  } else {
    await expect(
      panel(page, "Top 10 Productos por Ventas").getByText(
        "No hay datos de productos vendidos para el período seleccionado",
      ),
    ).toBeVisible();
  }
}

// ── Base de datos (solo lectura, únicamente para los test.fixme) ────────────

/** Sumas por tipo de comprobante del comercio E2E en el rango (y sucursal, si se pasa). */
async function totalesEnBase(desde: Date, hasta: Date, sucursalId?: number) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { PrismaClient } = await import("../../prisma/generated/prisma/index.js");
  const prisma = new PrismaClient();
  try {
    const { TenantId } = await prisma.usuario.findUniqueOrThrow({
      where: { Nombre: E2E_TENANT.adminUsername },
      select: { TenantId: true },
    });
    const rango = { gte: desde, lte: hasta };
    const sucursal = sucursalId ? { SucursalId: BigInt(sucursalId) } : {};
    const comprobantes = await prisma.comprobante.groupBy({
      by: ["TipoComprobante"],
      where: { TenantId, EstaEliminado: false, Fecha: rango, ...sucursal },
      _sum: { Total: true, Iva21: true, Iva105: true },
    });
    const pagos = await prisma.formaPago.findMany({
      where: {
        TenantId,
        EstaEliminado: false,
        Comprobante: { EstaEliminado: false, Fecha: rango, ...sucursal },
      },
      select: { TipoPago: true, Monto: true, Comprobante: { select: { TipoComprobante: true } } },
    });
    const total = (tipos: number[]) =>
      sumar(
        comprobantes.filter((c) => tipos.includes(c.TipoComprobante)),
        (c) => Number(c._sum.Total ?? 0),
      );
    const iva = (tipos: number[]) =>
      sumar(
        comprobantes.filter((c) => tipos.includes(c.TipoComprobante)),
        (c) => Number(c._sum.Iva21 ?? 0) + Number(c._sum.Iva105 ?? 0),
      );
    const pagado = (tipoPago: number, tipos: number[]) =>
      sumar(
        pagos.filter(
          (p) =>
            p.TipoPago === tipoPago &&
            p.Comprobante !== null &&
            tipos.includes(p.Comprobante.TipoComprobante),
        ),
        (p) => Number(p.Monto),
      );
    return { total, iva, pagado };
  } finally {
    await prisma.$disconnect();
  }
}

// TipoComprobante (src/lib/constants/comprobantes.ts)
const VENTAS = [1, 2, 3, 4, 5]; // Facturas A/B/C, Presupuesto, Remito
// Créditos que restan: Notas de Crédito y Devoluciones (SPEC-COMP-003)
const NOTA_CREDITO = [6, 11];
const NOTA_DEBITO = [10];

// ── Tests ────────────────────────────────────────────────────────────────────

test.describe.serial("Fase 12 — Dashboard y Analíticas", () => {
  let page: Page;
  const erroresDePagina: string[] = [];
  const apiConError: string[] = [];
  /** Lo que mostró /analiticas con el rango por defecto (lo usan 12.8 a 12.12). */
  let cargaInicial: CargaAnaliticas;

  test.beforeAll(async ({ browser }, testInfo) => {
    testInfo.setTimeout(150_000);
    const contexto = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
    });
    page = await contexto.newPage();
    page.on("pageerror", (e) => erroresDePagina.push(e.message));
    page.on("response", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/") && r.status() >= 400) {
        apiConError.push(`${r.status()} ${r.request().method()} ${r.url()}`);
      }
    });
    try {
      await loginAsE2ETenant(page);
    } catch (error) {
      // Límite de logins (compartido con los otros specs): un solo reintento
      const limitado = await page
        .getByText(/Demasiados intentos/)
        .first()
        .isVisible()
        .catch(() => false);
      if (!limitado) throw error;
      await page.waitForTimeout(65_000);
      await loginAsE2ETenant(page);
    }
    // Que termine de cargar la pantalla de llegada antes de navegar
    await page.waitForLoadState("networkidle");
  });

  test.beforeEach(() => {
    erroresDePagina.length = 0;
    apiConError.length = 0;
  });

  test.afterEach(() => {
    expect(erroresDePagina, "errores de JavaScript en la página").toEqual([]);
    expect(apiConError, "respuestas de la API con error").toEqual([]);
  });

  test.afterAll(async () => {
    await page?.context().close();
  });

  // ── Dashboard ──────────────────────────────────────────────────────────────

  test("12.1 a 12.5 el dashboard carga y sus tarjetas coinciden con la API", async () => {
    test.setTimeout(90_000);
    const resumenP = esperarApi(page, "/api/dashboard/summary");
    const topP = esperarApi(page, "/api/dashboard/top-products");
    const mediosP = esperarApi(page, "/api/dashboard/payment-methods");
    const stockP = esperarApi(page, "/api/dashboard/low-stock");
    await page.goto("/dashboard");

    // 12.1 la página y sus secciones
    await expect(page.getByRole("heading", { name: "Caja actual" })).toBeVisible({
      timeout: 30_000,
    });
    for (const seccion of ["Caja del día", "Inventario", "Comprobantes"]) {
      await expect(page.getByRole("heading", { name: seccion, exact: true })).toBeVisible();
    }

    const resumen = await json<Resumen>(resumenP);
    const top = await json<TopProductos>(topP);
    const medios = await json<MediosDePago>(mediosP);
    const stock = await json<StockBajo>(stockP);

    // 12.2 ventas del día
    await expect(valorStat(page, "Ventas del día")).toHaveText(
      await formatear(page, resumen.todaySales.amount, "pesosDashboard"),
    );
    await expect(subtituloStat(page, "Ventas del día")).toHaveText(
      `${resumen.todaySales.transactions} Transacciones`,
    );
    await expect(valorStat(page, "Emitidas")).toHaveText(
      String(resumen.todaySales.transactions),
    );
    // Gastos del día: de todas las cajas de la sucursal (antes, solo la abierta)
    await expect(valorStat(page, "Gastos del día")).toHaveText(
      await formatear(page, resumen.todayExpenses.amount, "pesosDashboard"),
    );
    await expect(subtituloStat(page, "Gastos del día")).toHaveText(
      `${resumen.todayExpenses.count} gastos`,
    );
    // "Neto del día" = ventas del día − gastos del día
    await expect(valorStat(page, "Neto del día")).toHaveText(
      await formatear(
        page,
        resumen.todaySales.amount - resumen.todayExpenses.amount,
        "pesosDashboard",
      ),
    );

    // 12.4 medios de pago: "Cobranza del día" es la suma de los medios
    const cobranza = sumar(medios.paymentMethods, (m) => Number(m.money));
    await expect(valorStat(page, "Cobranza del día")).toHaveText(
      await formatear(page, cobranza, "pesosDashboard"),
    );
    await expect(subtituloStat(page, "Cobranza del día")).toHaveText(
      `${medios.totalTransacciones} pagos`,
    );
    // Coherencia interna de la API: cantidades y porcentajes por medio
    expect(sumar(medios.paymentMethods, (m) => m.count)).toBe(medios.totalTransacciones);
    if (medios.totalTransacciones > 0) {
      expect(sumar(medios.paymentMethods, (m) => m.pct)).toBeCloseTo(100, 0);
    }

    // 12.3 top productos
    const primero = top.topProducts[0];
    await expect(valorStat(page, "Top vendido")).toHaveText(primero?.name ?? "Sin ventas");
    await expect(subtituloStat(page, "Top vendido")).toHaveText(
      primero ? `${primero.uds} unidades` : "Sin ventas aún",
    );
    await expect(valorStat(page, "Productos vendidos")).toHaveText(
      String(top.totalUnidades),
    );
    const unidades = top.topProducts.map((p) => p.uds);
    expect(unidades, "ranking ordenado de mayor a menor").toEqual(
      [...unidades].sort((a, b) => b - a),
    );
    expect(sumar(top.topProducts, (p) => p.uds)).toBeLessThanOrEqual(top.totalUnidades);

    // 12.5 stock bajo: la tarjeta, las alertas y el acceso a la lista
    await expect(valorStat(page, "Stock bajo")).toHaveText(String(resumen.lowStock.count));
    await expect(valorStat(page, "Alertas")).toHaveText(String(stock.totalCount));
    expect(stock.totalCount).toBe(stock.lowStockItems.length);
    if (stock.totalCount < 50) {
      // Misma condición en las dos APIs (low-stock corta en 50 filas)
      expect(stock.totalCount).toBe(resumen.lowStock.count);
    }
    await expect(
      page.getByRole("link", { name: "Ver todos" }).filter({ visible: true }),
    ).toHaveAttribute("href", "/productos?bajoStock=true");
  });

  // ── Analíticas ─────────────────────────────────────────────────────────────

  test("12.6 y 12.7 /analiticas carga y los KPIs coinciden con la API", async () => {
    test.setTimeout(120_000);
    const carga = esperarAnaliticas(page);
    await page.goto("/analiticas");
    await expect(page.getByRole("heading", { name: "Filtro de fechas" })).toBeVisible({
      timeout: 30_000,
    });
    cargaInicial = await carga();

    // Rango por defecto: últimos 30 días, y es lo que muestra el selector
    const { fechaDesde, fechaHasta } = cargaInicial.params;
    expect(Date.parse(fechaHasta) - Date.parse(fechaDesde)).toBe(30 * DIA_MS);
    await expect(page.locator('[data-slot="start-input"]')).toHaveAttribute(
      "value",
      fechaDesde,
    );
    await expect(page.locator('[data-slot="end-input"]')).toHaveAttribute(
      "value",
      fechaHasta,
    );
    // La API interpreta las fechas como días completos de Argentina
    expect(cargaInicial.kpis.periodo.desde).toBe(inicioDelDia(fechaDesde).toISOString());
    expect(cargaInicial.kpis.periodo.hasta).toBe(finDelDia(fechaHasta).toISOString());

    await verificarKpis(page, cargaInicial);
    await expect(
      page.getByRole("heading", { name: "Visualización de Datos" }),
    ).toBeVisible();
  });

  test("12.8 y 12.9 gráficos de ingresos, medios de pago y productos", async () => {
    await verificarGraficos(page, cargaInicial);
  });

  test("12.7 los KPIs son coherentes con los gráficos del mismo período", async () => {
    test.setTimeout(120_000);
    const params = cargaInicial.params;
    // Se piden juntos y se reintenta: si entra una venta entre dos consultas,
    // la vuelta siguiente la ve en las dos.
    await expect
      .poll(
        async () => {
          const [kpis, ingresos, productos] = await Promise.all([
            pedir<Kpis>(page, "/api/analiticas/kpis", params),
            pedir<Graficas<PuntoIngresos>>(page, "/api/analiticas/graficas", {
              ...params,
              tipo: "ingresos",
            }),
            pedir<Graficas<ProductoGrafica>>(page, "/api/analiticas/graficas", {
              ...params,
              tipo: "productos",
            }),
          ]);
          const k = kpis.kpis;
          const d = ingresos.datos;
          return {
            ingresos: centavos(sumar(d, (x) => x.ingresos)) - centavos(k.ingresosNetos.valor),
            descuentos:
              centavos(sumar(d, (x) => x.descuentos)) - centavos(k.descuentos.valor),
            tickets: sumar(d, (x) => x.todos) - k.tickets.valor,
            facturasDentroDeTickets: sumar(d, (x) => x.facturas) <= k.tickets.valor,
            topDentroDeVendidos:
              // En milésimas: al sumar cantidades por peso quedan restos como 661,0600000000001
              Math.round(sumar(productos.datos, (p) => p.cantidad) * 1000) <=
              Math.round(k.productosVendidos.valor * 1000),
          };
        },
        { timeout: 90_000, intervals: [2_000, 5_000, 10_000] },
      )
      .toEqual({
        ingresos: 0,
        descuentos: 0,
        tickets: 0,
        facturasDentroDeTickets: true,
        topDentroDeVendidos: true,
      });
  });

  test("12.12 hay ventas en el período por defecto", async () => {
    const k = cargaInicial.kpis.kpis;
    expect(k.tickets.valor).toBeGreaterThan(0);
    expect(k.ingresosNetos.valor).toBeGreaterThan(0);
    expect(cargaInicial.ingresos.datos.length).toBeGreaterThan(0);
    await expect(valorKpi(page, "Tickets Emitidos")).not.toHaveText("0");
  });

  test("12.10 filtro de fechas \"hoy\": consulta nueva con ese día y pantalla actualizada", async () => {
    test.setTimeout(120_000);
    const hoy = hoyAR();
    const carga = await filtrarPorFechas(page, hoy, hoy);
    expect(carga.params).toEqual({ fechaDesde: hoy, fechaHasta: hoy });
    expect(carga.kpis.periodo.desde).toBe(inicioDelDia(hoy).toISOString());
    expect(carga.kpis.periodo.hasta).toBe(finDelDia(hoy).toISOString());
    // (No se verifica la fecha de cada punto del gráfico: la API agrupa por
    // día UTC y después de las 21 h las ventas caen en "mañana"; ver README.)
    await verificarKpis(page, carga);
    await verificarGraficos(page, carga);
  });

  test("12.10 rango sin movimientos: KPIs en cero y gráficos vacíos", async () => {
    test.setTimeout(120_000);
    // Enero de 2020: el comercio E2E no existía, no puede haber datos
    const carga = await filtrarPorFechas(page, "2020-01-01", "2020-01-31");
    const k = carga.kpis.kpis;
    for (const v of [
      k.ingresosNetos.valor,
      k.tickets.valor,
      k.productosVendidos.valor,
      k.clientesActivos.valor,
      k.notasCredito.valor,
    ]) {
      expect(v).toBe(0);
    }
    expect(carga.ingresos.datos).toEqual([]);
    expect(carga.productos.datos).toEqual([]);
    expect(carga.pagos.datos.every((p) => p.monto === 0)).toBe(true);
    await verificarKpis(page, carga);
    await verificarGraficos(page, carga);
  });

  test("12.11 filtro por sucursal en /analiticas", async () => {
    // El filtro va como ?sucursal=<Id> (independiente de la sucursal activa
    // del header). La sucursal activa del usuario se toma del dashboard.
    const hoy = hoyAR();
    const consulta = esperarApi(page, "/api/dashboard/summary");
    await page.goto("/dashboard");
    const sucursal = (await consulta).request().headers()["x-sucursal-id"];
    expect(sucursal, "header x-sucursal-id").toMatch(/^\d+$/);

    // Con sucursal: ventas netas de esa sucursal según la base
    await expect
      .poll(
        async () => {
          const kpis = await pedir<Kpis>(page, "/api/analiticas/kpis", {
            fechaDesde: hoy,
            fechaHasta: hoy,
            sucursal,
          });
          const base = await totalesEnBase(
            inicioDelDia(hoy),
            finDelDia(hoy),
            Number(sucursal),
          );
          const esperado =
            base.total(VENTAS) - base.total(NOTA_CREDITO) + base.total(NOTA_DEBITO);
          return centavos(kpis.kpis.ingresosNetos.valor) - centavos(esperado);
        },
        { timeout: 60_000, intervals: [2_000, 5_000] },
      )
      .toBe(0);

    // Una sucursal que no es del comercio se rechaza
    const ajena = await page.request.get(
      "/api/analiticas/kpis?sucursal=999999999",
    );
    expect(ajena.status()).toBe(404);

    // El selector aparece solo si el comercio tiene más de una sucursal
    const sucursales = await pedir<{ data: unknown[] }>(page, "/api/sucursales", {});
    await page.goto("/analiticas");
    await expect(page.getByLabel("Rango de fechas").filter({ visible: true })).toBeVisible({
      timeout: 30_000,
    });
    const selector = page.getByLabel("Sucursal", { exact: true }).filter({ visible: true });
    if (sucursales.data.length > 1) {
      await expect(selector).toBeVisible();
    } else {
      await expect(selector).toHaveCount(0);
    }
  });

  // ── Errores de la app encontrados (ver README-fase-12.md) ──────────────────

  test("Ingresos Netos = ventas − Notas de Crédito + Notas de Débito, sin restar dos veces el descuento", async () => {
    // Comprobante.Total ya trae el descuento (services/comprobantes.ts:166-170)
    // pero api/analiticas/kpis/route.ts:109-111 vuelve a restar Descuento, y
    // no resta las NC (tipo 6) ni suma las ND (tipo 10).
    const hoy = hoyAR();
    await expect
      .poll(
        async () => {
          const kpis = await pedir<Kpis>(page, "/api/analiticas/kpis", {
            fechaDesde: hoy,
            fechaHasta: hoy,
          });
          const base = await totalesEnBase(inicioDelDia(hoy), finDelDia(hoy));
          const esperado =
            base.total(VENTAS) - base.total(NOTA_CREDITO) + base.total(NOTA_DEBITO);
          return centavos(kpis.kpis.ingresosNetos.valor) - centavos(esperado);
        },
        { timeout: 60_000, intervals: [2_000, 5_000] },
      )
      .toBe(0);
  });

  test("IVA Facturado resta el IVA de las Notas de Crédito", async () => {
    // api/analiticas/kpis/route.ts:131-164 suma Iva21+Iva105 de TODOS los
    // comprobantes (también NC y compras) en vez de ventas − NC + ND.
    const hoy = hoyAR();
    await expect
      .poll(
        async () => {
          const kpis = await pedir<Kpis>(page, "/api/analiticas/kpis", {
            fechaDesde: hoy,
            fechaHasta: hoy,
          });
          const base = await totalesEnBase(inicioDelDia(hoy), finDelDia(hoy));
          const esperado =
            base.iva(VENTAS) - base.iva(NOTA_CREDITO) + base.iva(NOTA_DEBITO);
          return centavos(kpis.kpis.ivaFacturado.valor) - centavos(esperado);
        },
        { timeout: 60_000, intervals: [2_000, 5_000] },
      )
      .toBe(0);
  });

  test("Mix de Medios de Pago no cuenta pagos de compras ni devoluciones de NC como cobros", async () => {
    // api/analiticas/graficas/route.ts:136-152 (tipo "pagos") toma todas las
    // FormaPago del período sin filtrar TipoComprobante: suma los pagos a
    // proveedores (compras, tipo 8) y las devoluciones de NC como cobros.
    const hoy = hoyAR();
    const medios: Array<[number, string]> = [
      [1, "Efectivo"],
      [2, "Tarjeta"],
      [3, "Cheque"],
      [4, "Cuenta Corriente"],
      [5, "Transferencia"],
    ];
    await expect
      .poll(
        async () => {
          const pagos = await pedir<Graficas<Pago>>(page, "/api/analiticas/graficas", {
            tipo: "pagos",
            fechaDesde: hoy,
            fechaHasta: hoy,
          });
          const base = await totalesEnBase(inicioDelDia(hoy), finDelDia(hoy));
          return medios.map(([tipo, nombre]) => {
            const esperado =
              base.pagado(tipo, [...VENTAS, ...NOTA_DEBITO]) - base.pagado(tipo, NOTA_CREDITO);
            const mostrado = pagos.datos.find((p) => p.nombre === nombre)?.monto ?? 0;
            return `${nombre}: ${centavos(mostrado) - centavos(esperado)}`;
          });
        },
        { timeout: 60_000, intervals: [2_000, 5_000] },
      )
      .toEqual(medios.map(([, nombre]) => `${nombre}: 0`));
  });

  test("\"Ventas del día\" del dashboard descuenta las Notas de Crédito y suma las de Débito", async () => {
    // api/dashboard/summary/route.ts:51-57 solo suma facturas, presupuestos y
    // remitos. El dashboard es de la sucursal activa, que la app manda en el
    // header x-sucursal-id: se toma de la consulta que hace la pantalla.
    const hoy = hoyAR();
    const consulta = esperarApi(page, "/api/dashboard/summary");
    await page.goto("/dashboard");
    const sucursal = (await consulta).request().headers()["x-sucursal-id"];
    expect(sucursal, "header x-sucursal-id").toMatch(/^\d+$/);
    await expect
      .poll(
        async () => {
          const resumen = await pedir<Resumen>(
            page,
            "/api/dashboard/summary",
            {},
            { "x-sucursal-id": sucursal },
          );
          const base = await totalesEnBase(
            inicioDelDia(hoy),
            finDelDia(hoy),
            Number(sucursal),
          );
          const esperado =
            base.total(VENTAS) - base.total(NOTA_CREDITO) + base.total(NOTA_DEBITO);
          return centavos(resumen.todaySales.amount) - centavos(esperado);
        },
        { timeout: 60_000, intervals: [2_000, 5_000] },
      )
      .toBe(0);
  });

  test("12.5b la tarjeta \"Alertas\" abre la lista de inventario crítico", async () => {
    // Antes era test.fixme: useDisclosure() sin onOpen, el modal nunca abría
    const stockP = esperarApi(page, "/api/dashboard/low-stock");
    await page.goto("/dashboard");
    const stock = await json<StockBajo>(stockP);
    await page
      .getByRole("button", { name: "Ver alertas de stock" })
      .filter({ visible: true })
      .first()
      .click();
    const modal = page.getByRole("dialog");
    await expect(modal.getByText("Alertas de Inventario Crítico")).toBeVisible({
      timeout: 15_000,
    });
    await expect(modal.getByText(`Total: ${stock.totalCount}`)).toBeVisible();
    if (stock.lowStockItems[0]) {
      await expect(
        modal.getByText(stock.lowStockItems[0].name, { exact: true }).first(),
      ).toBeVisible();
    } else {
      await expect(modal.getByText("No hay alertas críticas de stock")).toBeVisible();
    }
    await modal.getByRole("button", { name: "Cerrar" }).last().click();
    await expect(modal).toHaveCount(0);
  });

  test("12.5c estado de ARCA y contadores fiscales coinciden con la API", async () => {
    // Antes eran fijas: 0, 0 y "OK"
    const arcaP = esperarApi(page, "/api/dashboard/arca");
    await page.goto("/dashboard");
    const arca = await json<{
      estado: string;
      produccion: boolean;
      diasParaVencer: number | null;
      pendientes: number | null;
      rechazadas: number | null;
      porEstado: Record<string, number> | null;
    }>(arcaP);

    // FISC-003 (T10): el administrador tiene permiso (200 en `json`); la respuesta trae el
    // desglose por los 8 estados visibles solo si el comercio emite con ARCA
    const ESTADOS = [
      "Sí",
      "No",
      "Pendiente",
      "Procesando",
      "Rechazada",
      "Por verificar",
      "Inconsistente",
      "No aplica",
    ];
    if (arca.estado === "activa" || arca.estado === "vence-pronto") {
      expect(Object.keys(arca.porEstado ?? {}).sort()).toEqual([...ESTADOS].sort());
      expect(arca.pendientes).toBe(
        (arca.porEstado!["No"] ?? 0) + (arca.porEstado!["Pendiente"] ?? 0),
      );
      expect(arca.rechazadas).toBe(arca.porEstado!["Rechazada"]);
    } else {
      // El comercio E2E no usa ARCA: no hay nada que contar
      expect(arca.porEstado).toBeNull();
      expect(arca.pendientes).toBeNull();
      expect(arca.rechazadas).toBeNull();
    }

    const estado: Record<string, string> = {
      activa: "Activa",
      "vence-pronto": `Vence en ${arca.diasParaVencer} d`,
      vencida: "Vencida",
      "sin-plan": "No incluida",
      "no-habilitada": "Inactiva",
    };
    await expect(valorStat(page, "Estado")).toHaveText(estado[arca.estado]);

    // Con facturación electrónica activa, cada contador lleva al listado filtrado; sin ella no hay
    const contadores = page.getByRole("list", { name: "Comprobantes por estado fiscal" });
    if (arca.porEstado) {
      await expect(contadores.getByTestId("contador-fiscal-rechazada")).toContainText(
        String(arca.porEstado["Rechazada"]),
      );
      await contadores.getByTestId("contador-fiscal-rechazada").getByRole("link").click();
      await expect(page).toHaveURL(/\/comprobantes\?estado=rechazada/, { timeout: 30_000 });
    } else {
      await expect(contadores).toHaveCount(0);
    }
  });
});
