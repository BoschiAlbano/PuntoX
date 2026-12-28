/**
 * Fase 17 — SPEC-PREC-001: cambios de precio programados (17.1 a 17.6). Corre DESPUÉS de las fases 14 a 16:
 * usa a la tienda E2E como cliente aprobado del proveedor E2E y las galletitas "E2E Pub" publicadas a $9.600.
 *
 * El proveedor programa +10 % al costo y avisa a sus clientes → la tienda lo ve en Novedades, el catálogo y
 * el carrito, y envía un pedido al precio de hoy → el proveedor aplica el cambio desde la pantalla y el pedido
 * conserva su precio (R5) → programa otro, que baja, y lo cancela → los dos quedan en "Cambios de precio".
 *
 * No llama a `/api/cron/precios-programados`: recorre todos los comercios de la base y podría aplicar
 * cambios ajenos. Lo que hace la tarea lo cubren sus tests y los de concurrencia.
 *
 * Es repetible el mismo día: si hace falta, sube el límite de comunicados del plan y lo devuelve. Al terminar,
 * aun si falla: aviso retirado, cambios aplicados o cancelados, pedido cancelado, y costo, precios, stock y
 * perfil como estaban. Los programa para dentro de dos meses o más: si la corrida se corta, la siguiente los cancela
 * mucho antes de que la tarea diaria los aplique. Capturas en `test-results/fase-17/`.
 */
import { expect, type APIResponse, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { test, loginAsE2ETenant, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";
import { E2E_PROVEEDOR } from "../fixtures/e2e-tenant";

const PRODUCTO = "E2E Pub Galletitas Dulces";
const BARRAS = "E2EPUB0002";
/** Cómo la dejan las fases 14 y 16 en la lista de la tienda. */
const PRECIO = { lista: 9600, ganancia: 20 };
const PEDIDAS = 12;

/** Solo los cambios de esta fase empiezan así: la limpieza no toca ningún otro. */
const PREFIJO = "E2E F17";
const SELLO = Date.now().toString(36).toUpperCase();
const SUBA = 10;
const BAJA = 5;

const API_CAMBIOS = "/api/precios/cambios";
const API_ACTUALIZAR = "/api/precios/actualizar-masivo";
const API_PEDIDOS_TIENDA = "/api/marketplace/pedidos";
const API_COMUNICADOS = "/api/portal-proveedor/comunicados";
const API_NOVEDADES = "/api/marketplace/novedades";
const API_PERFIL = "/api/portal-proveedor/perfil";
/** Tope del límite diario de un plan. */
const LIMITE_MAXIMO = 50;
const CARPETA_CAPTURAS = "test-results/fase-17";

/* ------------------------------ Textos y fechas ------------------------------ */

/** "AAAA-MM-DD" de Argentina, `dias` más adelante. */
const dia = (dias: number) =>
  new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toLocaleDateString("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  });
const FECHA_SUBA = dia(60);
const FECHA_BAJA = dia(75);
/** "26/02". */
const diaMes = (fecha: string) => fecha.split("-").reverse().slice(0, 2).join("/");
/** "viernes 26/02". */
const textoDia = (fecha: string) =>
  `${new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" })} ${diaMes(fecha)}`;
/** El título lo pone el servidor y no nombra a la fase. */
const tituloAviso = (fecha: string) => `Cambio de precios desde el ${textoDia(fecha)}`;

/** La fecha va en la descripción para poder encontrar el aviso aunque el cambio ya se haya aplicado. */
const DESCRIPCION_SUBA = `${PREFIJO} aumento ${SELLO} ${FECHA_SUBA}`;
const DESCRIPCION_BAJA = `${PREFIJO} baja ${SELLO} ${FECHA_BAJA}`;

const redondear = (n: number) => Math.round(n * 100) / 100;
/** "$10.560"; con centavos, "$10.560,50". */
const pesos = (n: number) => {
  const [enteros, centavos] = n.toFixed(2).split(".");
  return `$${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${centavos === "00" ? "" : `,${centavos}`}`;
};
/** "10.560,00", como lo muestra el detalle del cambio. */
const conCentavos = (n: number) =>
  n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" });

/* ------------------------------ Estado de la corrida ------------------------------ */

type PrecioDeLista = { ListaPrecioId: number; PorcentajeGanancia: number; PrecioFinal: number };
type Precios = { costo: number; listas: PrecioDeLista[] };
type Cambio = {
  Id: number;
  numero: number;
  fecha: string;
  descripcion: string | null;
  estado: "PROGRAMADO" | "APLICADO" | "CANCELADO";
  enCurso: boolean;
  articulos: number;
  omitidos: number;
  habiaCambiado: number;
};
type Renglon = {
  articuloId: number;
  listaPrecioId: number | null;
  precioAnterior: number;
  precioNuevo: number;
  resultado: string | null;
};
type Pedido = {
  estado: string;
  total: number;
  renglones: { cantidad: number; precioUnitario: number }[];
};
type Plan = { Id: number; Nombre: string; LimiteComunicadosDiarios: number } & Record<string, unknown>;

const contextos: BrowserContext[] = [];
let tienda: Page;
let proveedor: Page;
let admin: Page;
let proveedorId = 0;
let deposito = "";
let articuloId = 0;
let suba = { id: 0, numero: 0 };
let baja = { id: 0, numero: 0 };
let comunicadoId = 0;
let pedidoId = 0;
let pedidoAlEnviar: Pedido | null = null;
/** Lo que había antes; `null` = no se llegó a tocar. */
let preciosOriginales: Precios | null = null;
let stockOriginal: number | null = null;
let contraEntregaOriginal: boolean | null = null;
let planOriginal: Plan | null = null;
/** Precio de la lista de la tienda después de cada cambio. */
let listaConSuba = 0;
let listaConBaja = 0;

/* ------------------------------ API ------------------------------ */

async function json<T>(r: APIResponse): Promise<T> {
  const texto = await r.text();
  expect(r.ok(), `${r.url()} → ${r.status()} ${texto}`).toBe(true);
  return JSON.parse(texto) as T;
}

/** Hace `accion` y devuelve lo que respondió ese pedido de la pantalla. */
async function alResponder<T>(page: Page, metodo: string, ruta: string, accion: () => Promise<unknown>): Promise<T> {
  const [respuesta] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === metodo && new URL(r.url()).pathname === ruta, {
      timeout: 60000,
    }),
    accion(),
  ]);
  expect(respuesta.status(), `${metodo} ${ruta}: ${await respuesta.text()}`).toBeLessThan(300);
  return (await respuesta.json()) as T;
}

/** Del más nuevo al más viejo. */
const cambiosDeLaFase = async () =>
  (
    await json<{ data: Cambio[] }>(
      await proveedor.request.get(`${API_CAMBIOS}?q=${encodeURIComponent(PREFIJO)}&limit=100`),
    )
  ).data.filter((c) => c.descripcion?.startsWith(PREFIJO));

const detalleDelCambio = async (id: number) =>
  json<{ cambio: Cambio; data: Renglon[] }>(await proveedor.request.get(`${API_CAMBIOS}?Id=${id}&limit=100`));

async function galletitas(): Promise<{ Id: number } & Precios> {
  const { data } = await json<
    { data: { Id: number; CodigoBarra: string; PrecioCosto: number; PreciosLista: PrecioDeLista[] }[] }
  >(await proveedor.request.get(`/api/productos?q=${BARRAS}&limit=20`));
  const a = data.find((x) => x.CodigoBarra === BARRAS);
  expect(a, `falta el artículo ${BARRAS}: lo crea la fase 14`).toBeTruthy();
  return {
    Id: a!.Id,
    costo: Number(a!.PrecioCosto),
    listas: a!.PreciosLista.map((p) => ({
      ListaPrecioId: p.ListaPrecioId,
      PorcentajeGanancia: Number(p.PorcentajeGanancia),
      PrecioFinal: Number(p.PrecioFinal),
    })).sort((x, y) => x.ListaPrecioId - y.ListaPrecioId),
  };
}

const precios = async (): Promise<Precios> => {
  const { costo, listas } = await galletitas();
  return { costo, listas };
};

const fijarPrecios = async ({ costo, listas }: Precios) =>
  json(
    await proveedor.request.patch("/api/productos", {
      headers: { "x-sucursal-id": deposito },
      data: { Id: (await galletitas()).Id, PrecioCosto: costo, PreciosLista: listas },
    }),
  );

/** Un cambio al costo: las listas se recalculan con su misma ganancia. */
const conCambioDeCosto = ({ costo, listas }: Precios, porcentaje: number): Precios => {
  const nuevo = redondear(costo * (1 + porcentaje / 100));
  return {
    costo: nuevo,
    listas: listas.map((l) => ({ ...l, PrecioFinal: redondear(nuevo * (1 + l.PorcentajeGanancia / 100)) })),
  };
};

/** Ninguno de la fase queda programado: se cancela o, si ya empezó a aplicarse, se termina. */
async function cerrarCambios() {
  for (const c of await cambiosDeLaFase()) {
    if (c.estado !== "PROGRAMADO") continue;
    await json(
      await proveedor.request.patch(API_CAMBIOS, {
        data: { id: c.Id, accion: c.enCurso ? "APLICAR_AHORA" : "CANCELAR" },
      }),
    );
  }
  expect((await cambiosDeLaFase()).filter((c) => c.estado === "PROGRAMADO"), "cambios sin cerrar").toEqual([]);
}

/**
 * Deshace lo que dejó aplicado una corrida cortada, con los precios anteriores que guarda el historial.
 * Solo toca un precio si sigue siendo el que puso ese cambio.
 */
async function deshacerCambiosCortados() {
  const recientes = (await cambiosDeLaFase()).filter((c) => c.estado === "APLICADO").slice(0, 3);
  const { costo, listas } = await precios();
  const recuperados: Precios = { costo, listas: listas.map((l) => ({ ...l })) };
  for (const { Id } of recientes) {
    for (const r of (await detalleDelCambio(Id)).data) {
      if (r.listaPrecioId === null) {
        if (recuperados.costo === r.precioNuevo) recuperados.costo = r.precioAnterior;
        continue;
      }
      const lista = recuperados.listas.find((l) => l.ListaPrecioId === r.listaPrecioId);
      if (lista?.PrecioFinal === r.precioNuevo) lista.PrecioFinal = r.precioAnterior;
    }
  }
  if (JSON.stringify(recuperados) !== JSON.stringify({ costo, listas })) await fijarPrecios(recuperados);
}

/**
 * Retira los avisos de la fase, con lo que se borran sus notificaciones. Los busca por el título, que sale
 * de la fecha guardada en la descripción del cambio. Uno enviado no se puede borrar: queda retirado.
 */
async function retirarAvisos() {
  const titulos = new Set([tituloAviso(FECHA_SUBA)]);
  for (const c of await cambiosDeLaFase()) {
    const fecha = / aumento .*(\d{4}-\d{2}-\d{2})$/.exec(c.descripcion ?? "")?.[1];
    if (fecha) titulos.add(tituloAviso(fecha));
  }
  for (const titulo of titulos) {
    const pendientes = async () =>
      (
        await json<{ data: { id: number; titulo: string; estado: string }[] }>(
          await proveedor.request.get(`${API_COMUNICADOS}?q=${encodeURIComponent(titulo)}&limit=100`),
        )
      ).data.filter((c) => c.titulo === titulo && c.estado !== "RETIRADO");
    for (const { id, estado } of await pendientes()) {
      if (estado !== "BORRADOR") {
        const accion = estado === "ENVIADO" ? "RETIRAR" : "CANCELAR";
        await json(await proveedor.request.patch(API_COMUNICADOS, { data: { id, accion } }));
      }
      if (estado !== "ENVIADO") await json(await proveedor.request.delete(`${API_COMUNICADOS}?Id=${id}`));
    }
    expect(await pendientes(), "avisos sin retirar o borrar").toEqual([]);
  }
}

async function leerPlan(nombre: string): Promise<Plan> {
  const { data } = await json<{ data: Plan[] }>(await admin.request.get("/api/admin/planes?limit=100"));
  const plan = data.find((p) => p.Nombre === nombre);
  expect(plan, "el plan del proveedor E2E").toBeTruthy();
  return plan!;
}

const cambiarLimite = async (Id: number, LimiteComunicadosDiarios: number) =>
  json(await admin.request.patch("/api/admin/planes", { data: { Id, LimiteComunicadosDiarios } }));

/** Que hoy quede lugar para un aviso: los retirados de otras corridas y los de las fases 15 y 16 siguen contando. */
async function asegurarCupo() {
  const cupo = async () =>
    (await json<{ cupo: { usados: number; limite: number } }>(await proveedor.request.get(`${API_COMUNICADOS}?limit=1`)))
      .cupo;
  const { usados, limite } = await cupo();
  if (limite > usados) return;
  expect(usados, "ya no queda lugar hoy ni con el límite máximo").toBeLessThan(LIMITE_MAXIMO);
  const { data } = await json<{ data: { id: number; plan: string }[] }>(
    await admin.request.get(`/api/admin/tenants?q=${encodeURIComponent(E2E_PROVEEDOR.tenantName)}&tipo=PROVEEDOR`),
  );
  const comercio = data.find((c) => c.id === proveedorId);
  expect(comercio, "el proveedor E2E en el panel").toBeTruthy();
  planOriginal = await leerPlan(comercio!.plan);
  await cambiarLimite(planOriginal.Id, usados + 1);
  expect((await cupo()).limite).toBe(usados + 1);
}

const fijarStock = async (Stock: number) =>
  json(
    await proveedor.request.patch("/api/productos", {
      headers: { "x-sucursal-id": deposito },
      data: { Id: (await galletitas()).Id, Stock },
    }),
  );

async function stockDelDeposito() {
  const { data } = await json<{ data: { CodigoBarra: string; Stock: number; CantidadReservada: number }[] }>(
    await proveedor.request.get(`/api/ventas/productos?q=${BARRAS}&limit=5`, {
      headers: { "x-sucursal-id": deposito },
    }),
  );
  const a = data.find((x) => x.CodigoBarra === BARRAS);
  expect(a, "las galletitas en el depósito de pedidos").toBeTruthy();
  return { stock: Number(a!.Stock), reservadas: Number(a!.CantidadReservada) };
}

/** Los pedidos sin aceptar de la tienda E2E a este proveedor. */
async function cancelarPedidosAbiertos() {
  const { data } = await json<{ data: { id: number }[] }>(
    await tienda.request.get(
      `${API_PEDIDOS_TIENDA}?estado=EN_REVISION,PENDIENTE&proveedorId=${proveedorId}&limit=100`,
    ),
  );
  for (const { id } of data) {
    await json(await tienda.request.patch(API_PEDIDOS_TIENDA, { data: { id, accion: "CANCELAR" } }));
  }
}

const pedidoDeLaTienda = async (): Promise<Pedido> => {
  const { estado, total, renglones } = await json<Pedido>(
    await tienda.request.get(`${API_PEDIDOS_TIENDA}?Id=${pedidoId}`),
  );
  return {
    estado,
    total,
    renglones: renglones.map(({ cantidad, precioUnitario }) => ({ cantidad, precioUnitario })),
  };
};

type ItemCatalogo = {
  descripcion: string;
  precio: number;
  promocion: unknown;
  cambioPrecio: { fecha: string; precio: number; sube: boolean } | null;
};

/** Las galletitas como las ve la tienda. */
async function enElCatalogo(): Promise<Pick<ItemCatalogo, "precio" | "promocion" | "cambioPrecio">> {
  const { data } = await json<{ data: ItemCatalogo[] }>(
    await tienda.request.get(
      `/api/marketplace/catalogo?proveedorId=${proveedorId}&q=${encodeURIComponent(PRODUCTO)}`,
    ),
  );
  const item = data.find((x) => x.descripcion === PRODUCTO);
  expect(item, "la tienda ve las galletitas publicadas").toBeTruthy();
  const { precio, promocion, cambioPrecio } = item!;
  return { precio, promocion, cambioPrecio };
}

/** Las notificaciones de la campanita de la tienda por el aviso de esta corrida. */
const enLaCampanita = async () =>
  (
    await json<{ data: { Titulo: string }[] }>(await tienda.request.get("/api/notificaciones?limit=50"))
  ).data.filter((n) => n.Titulo.endsWith(tituloAviso(FECHA_SUBA)));

/* ------------------------------ Capturas y desborde ------------------------------ */

/** Más altas que una pantalla real: la app se desplaza por dentro y así entra más en la captura. */
const TAMANOS = {
  computadora: { width: 1280, height: 1400 },
  celular: { width: 390, height: 1600 },
} as const;

/** `main` tiene el sobrante oculto: el documento no lo delata. */
async function sinDesborde(page: Page, donde: string) {
  const medidas = await page.evaluate(() =>
    [document.documentElement, document.body, ...document.querySelectorAll("main")].map((e) => ({
      elemento: e.tagName,
      sobra: e.scrollWidth - e.clientWidth,
    })),
  );
  // Un pixel de diferencia es redondeo
  expect(medidas.filter((m) => m.sobra > 1), `${donde}: la página se desborda a lo ancho`).toEqual([]);
}

/**
 * Captura la pantalla en computadora y en celular, y controla que `principal` se vea y entre a lo ancho.
 * `alCambiar` vuelve a abrir la pantalla en cada tamaño: las tablas eligen sus columnas al montarse.
 */
async function capturar(page: Page, nombre: string, principal: Locator, alCambiar?: () => Promise<void>) {
  const original = page.viewportSize()!;
  try {
    for (const [tamano, medidas] of Object.entries(TAMANOS)) {
      const donde = `${nombre} en ${tamano}`;
      await page.setViewportSize(medidas);
      await alCambiar?.();
      await expect(principal, donde).toBeVisible({ timeout: 30000 });
      await page.waitForTimeout(600); // animaciones y cambio de disposición
      // Antes de controlar: si se desborda, la captura muestra dónde
      await page.screenshot({ path: `${CARPETA_CAPTURAS}/${nombre}-${tamano}.png` });
      await sinDesborde(page, donde);
      const caja = (await principal.boundingBox())!;
      expect(caja.x, donde).toBeGreaterThanOrEqual(-1);
      expect(caja.x + caja.width, donde).toBeLessThanOrEqual(medidas.width + 1);
    }
  } finally {
    await page.setViewportSize(original);
  }
}

/* ------------------------------ Pasos por la pantalla ------------------------------ */

/** Actualizar precios: elige las galletitas, el ajuste al costo y abre la confirmación en "Programar para". */
async function prepararCambio(tipo: "+%" | "-%", porcentaje: number, fecha: string, descripcion: string) {
  await proveedor.goto("/productos/actualizar-precios");
  await proveedor.getByLabel("Buscar en la tabla").fill(BARRAS, { timeout: 60000 });
  await expect(proveedor.getByText("1 de 1 registros")).toBeVisible({ timeout: 60000 });
  const casilla = proveedor.getByRole("row").filter({ hasText: BARRAS }).getByRole("checkbox");
  // El input de la casilla es transparente y queda debajo del dibujo
  await casilla.click({ force: true });
  await expect(casilla).toBeChecked();

  // "Precio de costo" ya viene elegido
  await expect(proveedor.getByText("Modifica el costo y recalcula cada lista con su markup.")).toBeVisible();
  await proveedor.getByRole("button", { name: new RegExp(`^\\${tipo[0]}%`) }).click();
  await proveedor.getByRole("spinbutton", { name: "Porcentaje" }).fill(String(porcentaje));
  await proveedor.getByRole("button", { name: "Ver Vista Previa" }).click();
  await proveedor.getByRole("button", { name: "Aplicar a 1 seleccionados" }).click();

  const modal = proveedor.getByRole("dialog").filter({ hasText: "Confirmar Actualización" });
  await expect(modal.getByText("1 artículo cambia de precio")).toBeVisible({ timeout: 30000 });
  await expect(modal.getByRole("radio", { name: "Aplicar ahora" })).toBeChecked();
  await modal.getByRole("radio", { name: "Programar para" }).check({ force: true });
  await modal.getByLabel("Fecha", { exact: true }).fill(fecha);
  await modal.getByLabel("Descripción (opcional)").fill(descripcion);
  await expect(modal.getByText("1 artículo cambia de precio")).toBeVisible({ timeout: 30000 });
  return modal;
}

type Programado = {
  cambioId: number;
  numero: number;
  vigenteDesde: string;
  articulos: number;
  omitidos: number;
  aviso: { comunicadoId: number; estado: string; alcanzados?: number; problema: string | null } | null;
};

async function confirmarPrograma(modal: Locator): Promise<Programado> {
  const programado = await alResponder<Programado>(proveedor, "PATCH", API_ACTUALIZAR, () =>
    modal.getByRole("button", { name: "Programar cambio" }).click(),
  );
  await expect(modal).toHaveCount(0, { timeout: 15000 });
  return programado;
}

const filaDelCambio = (descripcion: string) => proveedor.getByRole("row").filter({ hasText: descripcion });
const verCambio = (numero: number) =>
  proveedor.getByRole("button", { name: `Ver el cambio N.º ${numero}`, exact: true }).filter({ visible: true });
const accionDelCambio = (accion: "Aplicar ahora" | "Cancelar", numero: number) =>
  proveedor
    .getByRole("button", { name: `${accion}: cambio N.º ${numero}`, exact: true })
    .filter({ visible: true });

async function buscarCambio(texto: string, numero: number) {
  await proveedor.goto("/productos/cambios-precio");
  await proveedor.getByLabel("Buscar en la tabla").fill(texto, { timeout: 60000 });
  await expect(verCambio(numero)).toBeVisible({ timeout: 60000 });
}

const tarjetaProducto = () => tienda.getByTestId("tarjeta-catalogo").filter({ hasText: PRODUCTO });

async function abrirCatalogo() {
  await tienda.goto(
    `/compras/marketplace/productos?proveedor=${proveedorId}&q=${encodeURIComponent(PRODUCTO)}`,
  );
  await expect(tarjetaProducto()).toHaveCount(1, { timeout: 60000 });
}

const seccionCarrito = () => tienda.getByRole("region", { name: `Carrito de ${E2E_PROVEEDOR.tenantName}` });

/** El SuperAdmin no siempre aterriza en /admin: alcanza con que salga de /signin. */
async function entrarComoSuperAdmin(page: Page) {
  await page.goto("/signin");
  await page.getByLabel(/nombre de usuario/i).fill(credenciales.saUsername);
  await page.getByLabel("Contraseña", { exact: true }).fill(credenciales.saPassword);
  await page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/signin"), { timeout: 45000 });
}

/* ------------------------------ La fase ------------------------------ */

test.describe.serial("Fase 17 — SPEC-PREC-001: cambios de precio programados", () => {
  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    const abrir = async (login: (p: Page) => Promise<void>) => {
      const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
      contextos.push(ctx);
      const page = await ctx.newPage();
      await login(page);
      return page;
    };
    tienda = await abrir(loginAsE2ETenant);
    proveedor = await abrir(loginAsE2EProveedor);
    admin = await abrir(entrarComoSuperAdmin);
    // Actualizar precios muestra la tabla y la regla a la vez recién desde 1280 px
    await proveedor.setViewportSize({ width: 1440, height: 1000 });
  });

  test.afterAll(async () => {
    test.setTimeout(300_000);
    const fallas: string[] = [];
    // Cada paso va por separado: que uno falle no impide los demás
    const paso = async (nombre: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        fallas.push(`${nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };

    if (proveedor) {
      // Antes que los precios: uno a medio aplicar se termina y después se deshace
      await paso("cambios programados", cerrarCambios);
      await paso("aviso a los clientes", retirarAvisos);
    }
    const original = preciosOriginales;
    if (original) {
      await paso("costo y precios de las galletitas", async () => {
        await fijarPrecios(original);
        expect(await precios()).toEqual(original);
      });
    }
    const plan = planOriginal;
    if (plan) {
      await paso("límite del plan", async () => {
        await cambiarLimite(plan.Id, plan.LimiteComunicadosDiarios);
        expect(await leerPlan(plan.Nombre)).toEqual(plan);
      });
    }
    if (tienda && proveedorId) await paso("pedidos abiertos", cancelarPedidosAbiertos);
    const stock = stockOriginal;
    if (stock !== null) {
      await paso("stock de las galletitas", async () => {
        if ((await stockDelDeposito()).stock !== stock) await fijarStock(stock);
        expect(await stockDelDeposito()).toEqual({ stock, reservadas: 0 });
      });
    }
    const aceptaContraEntrega = contraEntregaOriginal;
    if (aceptaContraEntrega !== null) {
      await paso("perfil del proveedor", async () =>
        json(await proveedor.request.patch(API_PERFIL, { data: { aceptaContraEntrega } })),
      );
    }
    for (const ctx of contextos) await ctx.close().catch(() => undefined);
    expect(fallas, "la limpieza quedó incompleta").toEqual([]);
  });

  test("preparación: la tienda es cliente y sigue al proveedor, y las galletitas valen $9.600 sin promoción ni cambios programados", async () => {
    test.setTimeout(300_000);
    const { data: vinculos } = await json<{
      data: { estado: string; proveedor?: { tenantId?: number; razonSocial?: string | null } }[];
    }>(await tienda.request.get("/api/marketplace/vinculos?limit=100"));
    const vinculo = vinculos.find((v) => v.proveedor?.razonSocial === E2E_PROVEEDOR.razonSocial);
    expect(vinculo?.estado, "la fase 14 deja a la tienda como cliente del proveedor").toBe("APROBADO");
    proveedorId = Number(vinculo!.proveedor!.tenantId);

    const { perfil } = await json<{
      perfil: { depositoPedidosId: number | null; aceptaContraEntrega: boolean };
    }>(await proveedor.request.get(API_PERFIL));
    expect(perfil.depositoPedidosId, "el depósito de pedidos del proveedor").not.toBeNull();
    deposito = String(perfil.depositoPedidosId);

    // Lo sigue y recibe todo, como la deja la fase 15
    const base = `/api/marketplace/proveedores/${proveedorId}`;
    await json(await tienda.request.post(`${base}/seguir`));
    await json(
      await tienda.request.patch(`${base}/preferencias`, { data: { silenciado: false, tiposSilenciados: [] } }),
    );

    // Restos de una corrida cortada
    await cerrarCambios();
    await retirarAvisos();
    await cancelarPedidosAbiertos();
    await deshacerCambiosCortados();

    const { Id, costo, listas } = await galletitas();
    articuloId = Id;
    const deLaTienda = (p: Precios) => p.listas.find((l) => l.ListaPrecioId === listaId)!.PrecioFinal;
    const listaId = listas.find(
      (l) => l.PrecioFinal === PRECIO.lista && l.PorcentajeGanancia === PRECIO.ganancia,
    )?.ListaPrecioId;
    expect(listaId, "las fases 14 y 16 dejan las galletitas a $9.600 con 20 % de ganancia").toBeDefined();
    expect(await enElCatalogo(), "sin promociones vigentes ni cambios programados de otro origen").toEqual({
      precio: PRECIO.lista,
      promocion: null,
      cambioPrecio: null,
    });
    preciosOriginales = { costo, listas };
    const conSuba = conCambioDeCosto(preciosOriginales, SUBA);
    listaConSuba = deLaTienda(conSuba);
    listaConBaja = deLaTienda(conCambioDeCosto(conSuba, -BAJA));
    expect(listaConSuba, `con un costo de ${costo}, la lista tiene que subir`).toBeGreaterThan(PRECIO.lista);

    const { stock, reservadas } = await stockDelDeposito();
    expect(reservadas, "sin pedidos abiertos no hay reservas").toBe(0);
    stockOriginal = stock;
    if (stock < PEDIDAS) await fijarStock(50);

    if (!perfil.aceptaContraEntrega) {
      contraEntregaOriginal = false;
      await json(await proveedor.request.patch(API_PERFIL, { data: { aceptaContraEntrega: true } }));
    }
    await asegurarCupo();
  });

  test("17.1 el proveedor programa +10 % al costo y avisa a sus clientes: queda Programado y los precios de hoy no cambian", async () => {
    test.setTimeout(240_000);
    const modal = await prepararCambio("+%", SUBA, FECHA_SUBA, DESCRIPCION_SUBA);
    const avisar = modal.getByRole("checkbox", { name: "Avisar a mis clientes" });
    await expect(avisar).toBeEnabled({ timeout: 30000 });
    await expect(avisar).not.toBeChecked();
    await avisar.click({ force: true });
    await expect(avisar).toBeChecked();
    await expect(modal.getByText(/Le llega a \d+ tiendas?/)).toBeVisible({ timeout: 30000 });
    await capturar(proveedor, "01-proveedor-confirmar", modal);

    const programado = await confirmarPrograma(modal);
    suba = { id: programado.cambioId, numero: programado.numero };
    expect(programado).toMatchObject({
      vigenteDesde: FECHA_SUBA,
      articulos: 1,
      omitidos: 0,
      aviso: { estado: "ENVIADO", problema: null },
    });
    comunicadoId = programado.aviso!.comunicadoId;
    expect(programado.aviso!.alcanzados).toBeGreaterThanOrEqual(1);

    // Guarda el precio anterior y el nuevo del costo y de cada lista, y no toca los de hoy
    const original = preciosOriginales!;
    const nuevos = conCambioDeCosto(original, SUBA);
    const { cambio, data } = await detalleDelCambio(suba.id);
    expect(cambio).toMatchObject({ estado: "PROGRAMADO", fecha: FECHA_SUBA, descripcion: DESCRIPCION_SUBA });
    expect(data.every((r) => r.articuloId === articuloId && r.resultado === null)).toBe(true);
    const renglon = (listaPrecioId: number | null) => data.find((r) => r.listaPrecioId === listaPrecioId);
    expect(renglon(null)).toMatchObject({ precioAnterior: original.costo, precioNuevo: nuevos.costo });
    const deLaTienda = data.find((r) => r.listaPrecioId !== null && r.precioAnterior === PRECIO.lista);
    expect(deLaTienda?.precioNuevo).toBe(listaConSuba);
    expect(await precios()).toEqual(original);

    await buscarCambio(DESCRIPCION_SUBA, suba.numero);
    await expect(filaDelCambio(DESCRIPCION_SUBA)).toContainText("Programado");
    await expect(filaDelCambio(DESCRIPCION_SUBA)).toContainText(`+${SUBA} % al costo`);
    await capturar(proveedor, "07-proveedor-programado", accionDelCambio("Cancelar", suba.numero), () =>
      buscarCambio(DESCRIPCION_SUBA, suba.numero),
    );
  });

  test("17.2 la tienda lo ve en Novedades con el precio de antes y el nuevo de su lista, sin el costo ni la regla", async () => {
    test.setTimeout(180_000);
    const titulo = tituloAviso(FECHA_SUBA);
    expect(await enLaCampanita()).toHaveLength(1);
    await tienda.goto("/compras/marketplace/novedades");
    const tarjeta = tienda.getByRole("list", { name: "Novedades" }).getByRole("button").filter({ hasText: titulo });
    await expect(tarjeta).toContainText("Sin leer", { timeout: 60000 });
    await tarjeta.click();

    const detalle = tienda.getByRole("dialog").filter({ hasText: titulo });
    await expect(detalle.getByTestId("estado-cambio-precio")).toHaveText(`Desde el ${textoDia(FECHA_SUBA)}`, {
      timeout: 60000,
    });
    await expect(detalle).toContainText("Actualizamos el precio de 1 artículo.");
    const fila = detalle.getByTestId("fila-cambio-precio");
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText(PRODUCTO);
    await expect(fila.getByRole("cell").nth(1)).toContainText(pesos(PRECIO.lista));
    await expect(fila.getByRole("cell").nth(2)).toContainText(pesos(listaConSuba));
    await expect(fila.getByRole("cell").nth(2)).toContainText("Sube");

    // C2: ni el costo, ni la regla, ni la descripción interna
    const respuesta = await tienda.request.get(`${API_NOVEDADES}?Id=${comunicadoId}`);
    expect(respuesta.ok()).toBe(true);
    const crudo = await respuesta.text();
    expect(crudo).toContain('"cambioPrecio"');
    expect(crudo).not.toMatch(/costo|regla|ganancia|usuario/i);
    expect(crudo).not.toContain(PREFIJO);
    await capturar(tienda, "02-tienda-novedad", detalle);

    // Se retira apenas se vio: le llegó a todos los clientes. El cambio sigue programado
    await retirarAvisos();
    expect(await enLaCampanita()).toEqual([]);
    const { data } = await json<{ data: { id: number }[] }>(await tienda.request.get(`${API_NOVEDADES}?limit=50`));
    expect(data.map((n) => n.id)).not.toContain(comunicadoId);
    expect((await detalleDelCambio(suba.id)).cambio.estado).toBe("PROGRAMADO");
  });

  test("17.3 el catálogo y el carrito dicen 'Sube el…', y la tienda envía el pedido con el precio de hoy", async () => {
    test.setTimeout(240_000);
    const aviso = `Sube el ${diaMes(FECHA_SUBA)} a ${pesos(listaConSuba)}`;
    await abrirCatalogo();
    await expect(tarjetaProducto()).toContainText(`${pesos(PRECIO.lista)} la unidad`);
    await expect(tarjetaProducto().getByTestId("aviso-cambio-precio")).toHaveText(aviso);
    await capturar(tienda, "03-tienda-catalogo", tarjetaProducto());

    await tarjetaProducto().getByLabel(`Cantidad de ${PRODUCTO}`).fill(String(PEDIDAS));
    await tarjetaProducto().getByRole("button", { name: `Agregar ${PRODUCTO} al carrito` }).click();
    await expect(tarjetaProducto().getByTestId("en-carrito")).toHaveText(`En tu carrito: ${PEDIDAS}`);

    await tienda.goto("/compras/marketplace/carrito");
    const seccion = seccionCarrito();
    await expect(seccion.getByLabel(`Cantidad de ${PRODUCTO}`)).toHaveValue(String(PEDIDAS), { timeout: 60000 });
    await expect(seccion.getByTestId("aviso-cambio-precio")).toHaveText(aviso, { timeout: 30000 });
    await expect(seccion.getByTestId("total-carrito")).toHaveText(pesos(PEDIDAS * PRECIO.lista));
    const condicion = seccion
      .locator("[aria-haspopup='listbox']")
      .filter({ hasText: "Condición de pago" })
      .first();
    await expect(condicion).toBeVisible({ timeout: 30000 });
    if (!(await condicion.innerText()).includes("Contra entrega")) {
      await elegirOpcion(tienda, condicion, "Contra entrega");
    }
    await capturar(tienda, "04-tienda-carrito", seccion);

    const enviar = seccion.getByRole("button", { name: "Enviar pedido" });
    await expect(enviar).toBeEnabled({ timeout: 30000 });
    const { pedido } = await alResponder<{ pedido: { id: number } }>(tienda, "POST", API_PEDIDOS_TIENDA, () =>
      enviar.click(),
    );
    pedidoId = pedido.id;
    await tienda.waitForURL(`**/compras/marketplace/pedidos/${pedidoId}`, { timeout: 60000 });
    await expect(tienda.getByTestId("total-pedido")).toHaveText(pesos(PEDIDAS * PRECIO.lista), { timeout: 30000 });

    pedidoAlEnviar = await pedidoDeLaTienda();
    // Enviado y sin aceptar: a este comercio le puede tocar revisión, que no cambia los precios
    expect(["PENDIENTE", "EN_REVISION"]).toContain(pedidoAlEnviar.estado);
    expect(pedidoAlEnviar).toMatchObject({
      total: PEDIDAS * PRECIO.lista,
      renglones: [{ cantidad: PEDIDAS, precioUnitario: PRECIO.lista }],
    });
  });

  test("17.4 el proveedor aplica el cambio: rigen los precios anunciados y el pedido enviado conserva el suyo (R1, R5)", async () => {
    test.setTimeout(240_000);
    await buscarCambio(DESCRIPCION_SUBA, suba.numero);
    await accionDelCambio("Aplicar ahora", suba.numero).click();
    const confirmar = proveedor.getByRole("dialog").filter({ hasText: `¿Aplicar ahora el cambio N.º ${suba.numero}?` });
    const aplicado = await alResponder(proveedor, "PATCH", API_CAMBIOS, () =>
      confirmar.getByRole("button", { name: "Aplicar ahora", exact: true }).click(),
    );
    expect(aplicado).toMatchObject({ estado: "APLICADO", articulosActualizados: 1, habiaCambiado: 0, omitidos: 0 });
    await expect(confirmar).toHaveCount(0, { timeout: 15000 });

    await expect(filaDelCambio(DESCRIPCION_SUBA)).toContainText("Todos aplicados", { timeout: 30000 });
    await expect(accionDelCambio("Aplicar ahora", suba.numero)).toHaveCount(0);
    await expect(accionDelCambio("Cancelar", suba.numero)).toHaveCount(0);

    // Rige lo que se anunció
    const nuevos = conCambioDeCosto(preciosOriginales!, SUBA);
    const ahora = await precios();
    expect(ahora.costo).toBe(nuevos.costo);
    expect(ahora.listas.map((l) => l.PrecioFinal)).toContain(listaConSuba);
    expect(await enElCatalogo()).toEqual({ precio: listaConSuba, promocion: null, cambioPrecio: null });
    await abrirCatalogo();
    await expect(tarjetaProducto()).toContainText(`${pesos(listaConSuba)} la unidad`);
    await expect(tarjetaProducto().getByTestId("aviso-cambio-precio")).toHaveCount(0);

    // El pedido no cambió, ni para la tienda ni para el proveedor
    expect(await pedidoDeLaTienda()).toEqual(pedidoAlEnviar);
    const delProveedor = await json<{ total: number }>(
      await proveedor.request.get(`/api/portal-proveedor/pedidos?Id=${pedidoId}`),
    );
    expect(delProveedor.total).toBe(PEDIDAS * PRECIO.lista);
    await tienda.goto(`/compras/marketplace/pedidos/${pedidoId}`);
    await expect(tienda.getByTestId("total-pedido")).toHaveText(pesos(PEDIDAS * PRECIO.lista), { timeout: 60000 });
    const renglon = tienda.getByRole("row").filter({ hasText: PRODUCTO });
    await expect(renglon).toContainText(pesos(PRECIO.lista));
    await expect(renglon).not.toContainText(pesos(listaConSuba));
  });

  test("17.5 programa otro que baja y lo cancela: la tienda deja de ver el aviso, el precio no cambia y ya no se puede aplicar", async () => {
    test.setTimeout(240_000);
    const antes = await precios();
    const modal = await prepararCambio("-%", BAJA, FECHA_BAJA, DESCRIPCION_BAJA);
    // Sin marcar el aviso, no sale ningún comunicado
    await expect(modal.getByRole("checkbox", { name: "Avisar a mis clientes" })).not.toBeChecked();
    const programado = await confirmarPrograma(modal);
    baja = { id: programado.cambioId, numero: programado.numero };
    expect(programado).toMatchObject({ vigenteDesde: FECHA_BAJA, articulos: 1, aviso: null });

    // D11: el catálogo avisa igual
    await abrirCatalogo();
    await expect(tarjetaProducto().getByTestId("aviso-cambio-precio")).toHaveText(
      `Baja el ${diaMes(FECHA_BAJA)} a ${pesos(listaConBaja)}`,
    );

    await buscarCambio(DESCRIPCION_BAJA, baja.numero);
    await accionDelCambio("Cancelar", baja.numero).click();
    const confirmar = proveedor.getByRole("dialog").filter({ hasText: `¿Cancelar el cambio N.º ${baja.numero}?` });
    const cancelado = await alResponder(proveedor, "PATCH", API_CAMBIOS, () =>
      confirmar.getByRole("button", { name: "Cancelar el cambio" }).click(),
    );
    expect(cancelado).toMatchObject({ estado: "CANCELADO" });
    await expect(confirmar).toHaveCount(0, { timeout: 15000 });
    await expect(filaDelCambio(DESCRIPCION_BAJA)).toContainText("Cancelado", { timeout: 30000 });

    const aplicar = await proveedor.request.patch(API_CAMBIOS, { data: { id: baja.id, accion: "APLICAR_AHORA" } });
    expect(aplicar.status(), await aplicar.text()).toBe(409);
    expect(await precios()).toEqual(antes);
    await abrirCatalogo();
    await expect(tarjetaProducto()).toContainText(`${pesos(listaConSuba)} la unidad`);
    await expect(tarjetaProducto().getByTestId("aviso-cambio-precio")).toHaveCount(0);
  });

  test("17.6 los dos quedan en 'Cambios de precio' con su detalle, y la tienda no los ve (R7)", async () => {
    test.setTimeout(180_000);
    const abrirListado = () => buscarCambio(SELLO, suba.numero);
    await abrirListado();
    await expect(verCambio(baja.numero)).toBeVisible();
    await expect(filaDelCambio(SELLO)).toHaveCount(2);
    await expect(filaDelCambio(DESCRIPCION_SUBA)).toContainText("Aplicado");
    await expect(filaDelCambio(DESCRIPCION_BAJA)).toContainText("Cancelado");
    await expect(filaDelCambio(DESCRIPCION_BAJA)).toContainText(`-${BAJA} % al costo`);
    await capturar(proveedor, "05-proveedor-listado", verCambio(suba.numero), abrirListado);

    await abrirListado();
    await verCambio(suba.numero).click();
    const detalle = proveedor.getByRole("dialog").filter({ hasText: `Cambio de precios N.º ${suba.numero}` });
    const original = preciosOriginales!;
    const costo = detalle.getByRole("table", { name: "Artículos del cambio" }).getByRole("row").filter({ hasText: "Costo" });
    await expect(costo).toContainText(conCentavos(original.costo), { timeout: 30000 });
    await expect(costo).toContainText(conCentavos(conCambioDeCosto(original, SUBA).costo));
    await expect(costo).toContainText("Aplicado");
    const lista = detalle.getByRole("row").filter({ hasText: conCentavos(PRECIO.lista) }).first();
    await expect(lista).toContainText(conCentavos(listaConSuba));
    await capturar(proveedor, "06-proveedor-detalle", detalle);

    const ajenos = await json<{ data: unknown[] }>(await tienda.request.get(`${API_CAMBIOS}?q=${SELLO}`));
    expect(ajenos.data).toEqual([]);
    expect((await tienda.request.get(`${API_CAMBIOS}?Id=${suba.id}`)).status()).toBe(404);
  });
});
