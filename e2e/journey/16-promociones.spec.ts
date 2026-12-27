/**
 * Fase 16 — SPEC-PROV-013: promociones del proveedor (16.1 a 16.9 y 16.1b). Corre DESPUÉS de las fases 14 y 15:
 * usa a la tienda E2E como cliente aprobado del proveedor E2E, las galletitas "E2E Pub" publicadas a
 * $9.600 y el artículo "E2E Rec" de la tienda.
 *
 * El proveedor crea una promoción del 20 % con tope de 10 por pedido y avisa a sus seguidores → la tienda la
 * encuentra en Novedades y en el catálogo, pide 12 y
 * ve los dos precios → el precio sube con el carrito abierto y el pedido no sale hasta que lo revisa → el
 * proveedor pausa la promoción y factura con los precios del pedido → la tienda recibe las 12 → resultados.
 *
 * Es repetible el mismo día: sube el límite de comunicados del plan y lo devuelve, como la fase 15. Al
 * terminar, aun si falla: el aviso retirado (le llega a todos los seguidores), promociones pausadas y terminadas (o borradas),
 * y precio, stock, perfil, cajas y artículo de la tienda como estaban. Capturas en `test-results/fase-16/`.
 */
import { expect, type APIResponse, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { test, loginAsE2ETenant, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";
import { E2E_PROVEEDOR } from "../fixtures/e2e-tenant";
import { REC_ARTICULO, articuloDeLaRecepcion, limpiarRecepcion } from "../fixtures/recepcion-tienda";

const PRODUCTO = "E2E Pub Galletitas Dulces";
const BARRAS = "E2EPUB0002";
const PRECIO = { lista: 9600, ganancia: 20 };
/** El precio que pone el proveedor con el carrito de la tienda abierto. */
const PRECIO_NUEVO = { lista: 10000, ganancia: 25 };

/** Solo las promociones de esta fase empiezan así: la limpieza no toca ninguna otra. */
const PREFIJO = "E2E F16";
const SELLO = Date.now().toString(36).toUpperCase();
const PROMO = `${PREFIJO} galletitas ${SELLO}`;
const OTRA = `${PREFIJO} otra ${SELLO}`;
const TOPE = 10;
const TOPE_TOTAL = 100;
const PEDIDAS = 12;
const RESTO = PEDIDAS - TOPE;

const API_PROMOCIONES = "/api/portal-proveedor/promociones";
const API_PEDIDOS_TIENDA = "/api/marketplace/pedidos";
const API_COMUNICADOS = "/api/portal-proveedor/comunicados";
const API_NOVEDADES = "/api/marketplace/novedades";
/** Tope del límite diario de un plan. */
const LIMITE_MAXIMO = 50;
const API_PERFIL = "/api/portal-proveedor/perfil";
const PANTALLA_PROMOCIONES = "/portal-proveedor/promociones";
const CARPETA_CAPTURAS = "test-results/fase-16";
/** `TIPO_PAGO` (src/lib/constants/comprobantes.ts). */
const PAGO_EFECTIVO = 1;
const PAGO_CUENTA_CORRIENTE = 4;

/**
 * Empleado del proveedor que solo mira las promociones. Es permanente, como el cajero de la fase 7: una
 * vez que entró, la app no deja borrarlo. Cada corrida lo desbloquea con una contraseña nueva y lo bloquea.
 */
const ROL_LECTOR = "Rol Permanente Lector Promos E2E";
const LECTOR = {
  nombre: "Lector",
  apellido: "Promos E2E",
  usuario: "lector_promos_e2e",
  password: `E2e-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
};

/* ------------------------------ Estado de la corrida ------------------------------ */

const contextos: BrowserContext[] = [];
let tienda: Page;
let proveedor: Page;
let admin: Page;
let proveedorId = 0;
let clienteId = 0;
let deposito = "";
let promoId = 0;
/** El aviso de la promoción a los seguidores. */
let comunicadoId = 0;
/** El pedido que se factura y se recibe. */
let pedidoId = 0;
let lectorId = 0;
/** Lo que había antes; `null` = no se llegó a tocar. */
let perfilOriginal: { revisarTodosLosPedidos: boolean; aceptaContraEntrega: boolean } | null = null;
let stockOriginal: number | null = null;
let precioTocado = false;
type Plan = { Id: number; Nombre: string; LimiteComunicadosDiarios: number } & Record<string, unknown>;
let planOriginal: Plan | null = null;
let recepcionTocada = false;
/** Las cajas que abrió la fase: se cierran al final. */
const cajasAbiertas: Page[] = [];

type Pedido = {
  id: number;
  estado: string;
  total: number;
  renglones: { cantidad: number; cantidadFacturada: number; precioUnitario: number; precioLista: number | null }[];
};
type Promocion = {
  Id: number;
  nombre: string;
  estado: "PROGRAMADA" | "VIGENTE" | "AGOTADA" | "PAUSADA" | "TERMINADA";
  fechaHasta: string;
  resultados: { unidades: number; pedidos: number; importeDescontado: number; unidadesUsadas: number };
};

/* ------------------------------ Textos y fechas ------------------------------ */

/** "AAAA-MM-DD" de Argentina, `dias` más adelante. */
const dia = (dias: number) =>
  new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toLocaleDateString("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  });
const HOY = dia(0);
const HASTA = dia(6);
/** "13/12". */
const diaMes = (fecha: string) => fecha.split("-").reverse().slice(0, 2).join("/");
/** "$12.400" (los importes de la fase son enteros). */
const pesos = (n: number) => `$${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
const conPromo = (lista: number) => lista * 0.8;
const totalDe = (lista: number) => TOPE * conPromo(lista) + RESTO * lista;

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

const promocionesDeLaFase = async () =>
  (
    await json<{ data: Promocion[] }>(
      await proveedor.request.get(`${API_PROMOCIONES}?q=${encodeURIComponent(PREFIJO)}&limit=100`),
    )
  ).data.filter((p) => p.nombre.startsWith(PREFIJO));

const promocion = async () => json<Promocion>(await proveedor.request.get(`${API_PROMOCIONES}?Id=${promoId}`));

const pedidoDeLaTienda = async (id: number) =>
  json<Pedido>(await tienda.request.get(`${API_PEDIDOS_TIENDA}?Id=${id}`));

const pedidosDeLaTienda = async (estados: string) =>
  (
    await json<{ data: { id: number }[] }>(
      await tienda.request.get(`${API_PEDIDOS_TIENDA}?estado=${estados}&limit=100`),
    )
  ).data;

const cantidadDePedidos = async () =>
  (await json<{ pagination: { total: number } }>(await tienda.request.get(`${API_PEDIDOS_TIENDA}?limit=1`)))
    .pagination.total;

const cambiarPromocion = async (Id: number, accion: "PAUSAR" | "TERMINAR") =>
  json(await proveedor.request.patch(API_PROMOCIONES, { data: { Id, accion } }));

/** Deja las promociones de la fase sin efecto: borradas o, con pedidos, pausadas y con hoy como último día. */
async function cerrarPromociones() {
  for (const p of await promocionesDeLaFase()) {
    const borrada = await proveedor.request.delete(`${API_PROMOCIONES}?Id=${p.Id}`);
    if (borrada.ok()) continue;
    expect(borrada.status(), `${p.nombre}: ${await borrada.text()}`).toBe(409);
    if (p.estado === "TERMINADA") continue;
    // "Terminar" sola la deja vigente hasta las 23:59: primero se pausa
    if (p.estado !== "PAUSADA") await cambiarPromocion(p.Id, "PAUSAR");
    if (p.fechaHasta > HOY) await cambiarPromocion(p.Id, "TERMINAR");
  }
  const activas = (await promocionesDeLaFase()).filter((p) => !["PAUSADA", "TERMINADA"].includes(p.estado));
  expect(activas, "promociones de la fase que siguen activas").toEqual([]);
}

/**
 * Retira los avisos de la fase que salieron, con lo que se borran sus notificaciones, y borra los que no.
 * Uno enviado no se puede borrar desde la app: queda retirado, como en la fase 15.
 */
async function retirarAvisos() {
  const deLaFase = async () =>
    (
      await json<{ data: { id: number; titulo: string; estado: string }[] }>(
        await proveedor.request.get(`${API_COMUNICADOS}?q=${encodeURIComponent(PREFIJO)}&limit=100`),
      )
    ).data.filter((c) => c.titulo.startsWith(PREFIJO) && c.estado !== "RETIRADO");
  for (const { id, estado } of await deLaFase()) {
    if (estado !== "BORRADOR") {
      const accion = estado === "ENVIADO" ? "RETIRAR" : "CANCELAR";
      await json(await proveedor.request.patch(API_COMUNICADOS, { data: { id, accion } }));
    }
    if (estado !== "ENVIADO") await json(await proveedor.request.delete(`${API_COMUNICADOS}?Id=${id}`));
  }
  expect(await deLaFase(), "avisos sin retirar o borrar").toEqual([]);
}

async function leerPlan(nombre: string): Promise<Plan> {
  const { data } = await json<{ data: Plan[] }>(await admin.request.get("/api/admin/planes?limit=100"));
  const plan = data.find((p) => p.Nombre === nombre);
  expect(plan, "el plan del proveedor E2E").toBeTruthy();
  return plan!;
}

const cambiarLimite = async (Id: number, LimiteComunicadosDiarios: number) =>
  json(await admin.request.patch("/api/admin/planes", { data: { Id, LimiteComunicadosDiarios } }));

/** Que hoy quede lugar para un aviso: los retirados de otras corridas y los de la fase 15 siguen contando. */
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

/** Las notificaciones de la campanita de la tienda por el aviso de esta corrida. */
const enLaCampanita = async () =>
  (
    await json<{ data: { Titulo: string }[] }>(await tienda.request.get("/api/notificaciones?limit=50"))
  ).data.filter((n) => n.Titulo.endsWith(PROMO));

type ArticuloApi = {
  Id: number;
  CodigoBarra: string;
  PreciosLista: { ListaPrecioId: number; PorcentajeGanancia: number; PrecioFinal: number }[];
};

async function galletitas(): Promise<ArticuloApi> {
  const { data } = await json<{ data: ArticuloApi[] }>(
    await proveedor.request.get(`/api/productos?q=${BARRAS}&limit=20`),
  );
  const a = data.find((x) => x.CodigoBarra === BARRAS);
  expect(a, `falta el artículo ${BARRAS}: lo crea la fase 14`).toBeTruthy();
  return a!;
}

/** Cambia el precio de las galletitas en las listas que lo tengan en `de.lista`; las demás quedan igual. */
async function cambiarPrecio(de: typeof PRECIO, a: typeof PRECIO) {
  const { Id, PreciosLista } = await galletitas();
  if (!PreciosLista.some((p) => p.PrecioFinal === de.lista)) return;
  await json(
    await proveedor.request.patch("/api/productos", {
      headers: { "x-sucursal-id": deposito },
      data: {
        Id,
        PreciosLista: PreciosLista.map(({ ListaPrecioId, PorcentajeGanancia, PrecioFinal }) =>
          PrecioFinal === de.lista
            ? { ListaPrecioId, PorcentajeGanancia: a.ganancia, PrecioFinal: a.lista }
            : { ListaPrecioId, PorcentajeGanancia, PrecioFinal },
        ),
      },
    }),
  );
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
  const a = data.find((x) => x.CodigoBarra === BARRAS)!;
  expect(a, "las galletitas en el depósito de pedidos").toBeTruthy();
  return { stock: Number(a.Stock), reservadas: Number(a.CantidadReservada) };
}

async function cancelarPedidosAbiertos() {
  for (const { id } of await pedidosDeLaTienda("EN_REVISION,PENDIENTE")) {
    await json(await tienda.request.patch(API_PEDIDOS_TIENDA, { data: { id, accion: "CANCELAR" } }));
  }
}

/** Entrega en el local, sin cobrar, lo que la tienda tenga facturado y sin entregar. */
async function entregarLoFacturado() {
  for (const { id } of await pedidosDeLaTienda("FACTURADO,NO_ENTREGADO")) {
    await json(
      await proveedor.request.post("/api/portal-proveedor/entregas/local", {
        data: { pedidoId: id, resultado: "ENTREGADO", retiroNombre: "Prueba E2E" },
      }),
    );
  }
}

/** Cobra en efectivo lo que debe la tienda: una factura vencida mandaría a revisión el próximo pedido. */
async function cobrarLoQueDebeLaTienda() {
  const url = `/api/CtaCteCliente?clienteId=${clienteId}`;
  type Cuenta = { facturasPendientes: { id: number; pendiente: number }[] };
  const pendientes = async () =>
    (await json<Cuenta>(await proveedor.request.get(url))).facturasPendientes.filter((f) => f.pendiente > 0);
  for (const f of await pendientes()) {
    await json(
      await proveedor.request.post("/api/CtaCteCliente", {
        headers: { "x-sucursal-id": deposito },
        data: {
          clienteId,
          monto: f.pendiente,
          formasPago: [{ tipoPago: PAGO_EFECTIVO, monto: f.pendiente }],
          facturaImputadaId: f.id,
        },
      }),
    );
  }
  expect(await pendientes(), "la tienda no queda debiendo").toEqual([]);
}

/* ------------------------------ Cajas ------------------------------ */

const cajaCerrada = (p: Page) => p.getByText(/^(La|Tu) caja está cerrada$/);
const botonCerrarCaja = (p: Page) => p.getByRole("button", { name: "Cerrar Caja", exact: true });

async function irALaCaja(p: Page): Promise<"abierta" | "cerrada"> {
  await p.goto("/caja");
  await expect(cajaCerrada(p).or(botonCerrarCaja(p))).toBeVisible({ timeout: 60000 });
  return (await cajaCerrada(p).isVisible()) ? "cerrada" : "abierta";
}

async function asegurarCajaAbierta(p: Page) {
  if ((await irALaCaja(p)) === "abierta") return;
  const abrir = /^Abrir (Caja|mi caja)$/;
  await p.getByRole("button", { name: abrir }).first().click();
  const modal = p.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: abrir })).toBeVisible();
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  cajasAbiertas.push(p);
  await modal.getByRole("button", { name: abrir }).click();
  await expect(botonCerrarCaja(p)).toBeVisible({ timeout: 30000 });
}

async function cerrarCaja(p: Page) {
  if ((await irALaCaja(p)) === "cerrada") return;
  // Se cuenta lo que espera el arqueo: el cierre queda sin diferencia
  const arqueo = await p
    .locator("div")
    .filter({ hasText: /^Efectivo esperado\s*\$[\d.,]+$/ })
    .first()
    .innerText({ timeout: 15000 });
  const esperado = Number(arqueo.replace(/[^\d,]/g, "").replace(",", "."));
  await botonCerrarCaja(p).click();
  const modal = p.getByRole("dialog");
  await expect(modal.getByText("Cierre de Caja")).toBeVisible({ timeout: 15000 });
  await modal.getByLabel("Efectivo contado en la caja").fill(esperado.toFixed(2));
  const motivo = modal.getByLabel("Motivo de la diferencia");
  await p.waitForTimeout(500);
  if (await motivo.isVisible()) await motivo.fill("Cierre de prueba E2E");
  await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
  await expect(cajaCerrada(p)).toBeVisible({ timeout: 30000 });
}

/* ------------------------------ Capturas y desborde ------------------------------ */

/** Más altas que una pantalla real: la app se desplaza por dentro y así entra más en la captura. */
const TAMANOS = {
  computadora: { width: 1280, height: 1400 },
  celular: { width: 390, height: 1600 },
} as const;

/**
 * Que nada se salga a lo ancho. `main` tiene el sobrante oculto: el documento no lo delata. Las tablas
 * anchas se desplazan dentro de su caja y no cuentan.
 */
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

/** Botón de la fila de una promoción: "Ver: …", "Pausar: …". */
const accionDe = (accion: string, nombre = PROMO, page = proveedor) =>
  page.getByRole("button", { name: `${accion}: ${nombre}`, exact: true }).filter({ visible: true });

async function buscarPromocion(nombre = PROMO, page = proveedor) {
  await page.goto(PANTALLA_PROMOCIONES);
  await page.getByLabel("Buscar en la tabla").fill(nombre, { timeout: 60000 });
  await expect(accionDe("Ver", nombre, page)).toBeVisible({ timeout: 60000 });
}

const filaDe = (nombre = PROMO) => proveedor.getByRole("row").filter({ hasText: nombre });

const urlCatalogo = (q = "") =>
  `/compras/marketplace/productos?proveedor=${proveedorId}${q && `&q=${encodeURIComponent(q)}`}`;
const tarjetas = () => tienda.getByTestId("tarjeta-catalogo");
const tarjetaProducto = () => tarjetas().filter({ hasText: PRODUCTO });
const tarjetaPromo = () => tienda.getByTestId("tarjeta-promocion").filter({ hasText: PROMO });

const seccionCarrito = () => tienda.getByRole("region", { name: `Carrito de ${E2E_PROVEEDOR.tenantName}` });
const cantidadEnElCarrito = () => seccionCarrito().getByLabel(`Cantidad de ${PRODUCTO}`);

/** Desde el catálogo, pone 12 en el carrito, lo abre y elige pagar contra entrega. */
async function armarCarrito() {
  await tienda.goto(urlCatalogo(PRODUCTO));
  await expect(tarjetaProducto()).toHaveCount(1, { timeout: 60000 });
  await tarjetaProducto().getByLabel(`Cantidad de ${PRODUCTO}`).fill(String(PEDIDAS));
  await tarjetaProducto().getByRole("button", { name: `Agregar ${PRODUCTO} al carrito` }).click();
  await expect(tarjetaProducto().getByTestId("en-carrito")).toHaveText(`En tu carrito: ${PEDIDAS}`);

  await tienda.goto("/compras/marketplace/carrito");
  await expect(cantidadEnElCarrito()).toHaveValue(String(PEDIDAS), { timeout: 60000 });
  const condicion = seccionCarrito()
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Condición de pago" })
    .first();
  await expect(condicion).toBeVisible({ timeout: 30000 });
  if (!(await condicion.innerText()).includes("Contra entrega")) {
    await elegirOpcion(tienda, condicion, "Contra entrega");
  }
}

/** Los dos precios, el total y el ahorro del carrito con ese precio de lista. */
async function comprobarCarrito(lista: number) {
  const seccion = seccionCarrito();
  await expect(seccion.getByTestId("total-carrito")).toHaveText(pesos(totalDe(lista)), { timeout: 30000 });
  const tramos = seccion.getByRole("list", { name: `Precios de ${PRODUCTO}` }).getByRole("listitem");
  await expect(tramos).toHaveCount(2);
  await expect(tramos.nth(0)).toContainText(`${TOPE} a`);
  await expect(tramos.nth(0).locator("del")).toHaveText(pesos(lista));
  await expect(tramos.nth(0)).toContainText(pesos(conPromo(lista)));
  await expect(tramos.nth(0)).toContainText(`Promo: ${PROMO} (-20 %)`);
  await expect(tramos.nth(1)).toContainText(`${RESTO} a ${pesos(lista)}`);
  await expect(tramos.nth(1)).toContainText("Sin promoción");
  await expect(tramos.nth(1).locator("del")).toHaveCount(0);
  await expect(seccion.getByTestId("ahorro-carrito")).toHaveText(
    `Ahorrás ${pesos(PEDIDAS * lista - totalDe(lista))}`,
  );
  await expect(cantidadEnElCarrito()).toHaveValue(String(PEDIDAS));
}

const botonEnviar = () => seccionCarrito().getByRole("button", { name: "Enviar pedido" });

/** Envía el pedido del carrito y espera su detalle, ya con el carrito vacío. */
async function enviarPedido(): Promise<number> {
  await expect(botonEnviar()).toBeEnabled({ timeout: 30000 });
  const { pedido } = await alResponder<{ pedido: { id: number; estado: string; numeroTexto: string } }>(
    tienda,
    "POST",
    API_PEDIDOS_TIENDA,
    () => botonEnviar().click(),
  );
  expect(pedido.estado, "sin nada para revisar, queda Pendiente").toBe("PENDIENTE");
  await tienda.waitForURL(`**/compras/marketplace/pedidos/${pedido.id}`, { timeout: 60000 });
  await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({ timeout: 30000 });
  return pedido.id;
}

/** El detalle del pedido en la tienda: un renglón con la promoción y otro sin ella. */
async function comprobarDetalle(lista: number) {
  const filas = tienda.getByRole("row").filter({ hasText: PRODUCTO });
  await expect(filas).toHaveCount(2, { timeout: 30000 });
  await expect(filas.nth(0).getByRole("cell").nth(1)).toHaveText(String(TOPE));
  await expect(filas.nth(0)).toContainText(`Promo: ${PROMO} (-20 %)`);
  await expect(filas.nth(0).locator("del")).toHaveText(pesos(lista));
  await expect(filas.nth(0)).toContainText(pesos(conPromo(lista)));
  await expect(filas.nth(1).getByRole("cell").nth(1)).toHaveText(String(RESTO));
  await expect(filas.nth(1)).toContainText(pesos(lista));
  await expect(filas.nth(1)).not.toContainText("Promo:");
  await expect(tienda.getByTestId("total-pedido")).toHaveText(pesos(totalDe(lista)));
}

/** El SuperAdmin no siempre aterriza en /admin: alcanza con que salga de /signin. */
async function entrarComoSuperAdmin(page: Page) {
  await page.goto("/signin");
  await page.getByLabel(/nombre de usuario/i).fill(credenciales.saUsername);
  await page.getByLabel("Contraseña", { exact: true }).fill(credenciales.saPassword);
  await page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/signin"), { timeout: 45000 });
}

/** Rol y empleado que solo ven, desbloqueado y con la contraseña de esta corrida. */
async function prepararLector() {
  type Empleado = { username: string | null; usuarioId: number };
  const buscarEmpleado = async () =>
    (
      await json<{ data: Empleado[] }>(
        await proveedor.request.get(`/api/empleados?q=${encodeURIComponent(LECTOR.apellido)}&limit=50`),
      )
    ).data.find((e) => e.username === LECTOR.usuario);

  const existente = await buscarEmpleado();
  if (existente) {
    lectorId = existente.usuarioId;
    await json(
      await proveedor.request.patch("/api/empleados", { data: { usuarioId: lectorId, bloquear: false } }),
    );
    await json(
      await proveedor.request.put("/api/empleados/cambiar-password", {
        data: { usuarioId: lectorId, nuevaPassword: LECTOR.password },
      }),
    );
    return;
  }

  const { data: roles } = await json<{ data: { Id: number; nombre: string }[] }>(
    await proveedor.request.get(`/api/roles?q=${encodeURIComponent(ROL_LECTOR)}`),
  );
  const rolId =
    roles.find((r) => r.nombre === ROL_LECTOR)?.Id ??
    (
      await json<{ rol: { Id: number } }>(
        await proveedor.request.post("/api/roles", {
          data: { nombre: ROL_LECTOR, tipo: "EMPLEADO", permisos: ["comunicados:page", "comunicados:get"] },
        }),
      )
    ).rol.Id;
  const [localidad] = await json<{ Id: number }[]>(await proveedor.request.get("/api/localidades?q=San"));
  await json(
    await proveedor.request.post("/api/empleados", {
      data: {
        nombre: LECTOR.nombre,
        apellido: LECTOR.apellido,
        direccion: "Calle Test 123",
        localidadId: localidad.Id,
        nombreUsuario: LECTOR.usuario,
        modoAcceso: "password",
        password: LECTOR.password,
        rolId,
        sucursalId: [Number(deposito)],
      },
    }),
  );
  lectorId = (await buscarEmpleado())!.usuarioId;
}

async function entrarComoLector(page: Page) {
  await page.goto("/signin");
  await expect(async () => {
    await page.getByLabel(/nombre de usuario/i).fill(LECTOR.usuario);
    await page.getByLabel("Contraseña", { exact: true }).fill(LECTOR.password);
    await Promise.all([
      page.waitForRequest((r) => r.url().endsWith("/api/auth/login"), { timeout: 5000 }),
      page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click({ timeout: 5000 }),
    ]);
  }).toPass({ timeout: 25000 });
  await page.waitForURL((url) => !url.pathname.startsWith("/signin"), { timeout: 45000 });
}

/* ------------------------------ La fase ------------------------------ */

test.describe.serial("Fase 16 — SPEC-PROV-013: promociones del proveedor", () => {
  let abrir: (login: (p: Page) => Promise<void>) => Promise<Page>;

  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    abrir = async (login) => {
      const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
      contextos.push(ctx);
      const page = await ctx.newPage();
      await login(page);
      return page;
    };
    tienda = await abrir(loginAsE2ETenant);
    proveedor = await abrir(loginAsE2EProveedor);
    admin = await abrir(entrarComoSuperAdmin);
  });

  test.afterAll(async () => {
    test.setTimeout(480_000);
    const fallas: string[] = [];
    // Cada paso va por separado: que uno falle no impide los demás
    const paso = async (nombre: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        fallas.push(`${nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };

    if (proveedor) await paso("aviso a los seguidores", retirarAvisos);
    const plan = planOriginal;
    if (plan) {
      await paso("límite del plan", async () => {
        await cambiarLimite(plan.Id, plan.LimiteComunicadosDiarios);
        expect(await leerPlan(plan.Nombre)).toEqual(plan);
      });
    }
    if (proveedor && deposito) {
      await paso("promociones", cerrarPromociones);
      await paso("pedidos abiertos", cancelarPedidosAbiertos);
      if (recepcionTocada) {
        await paso("recepción de la tienda", async () => {
          await limpiarRecepcion(pedidoId ? [pedidoId] : []);
          expect(await articuloDeLaRecepcion()).toEqual({ stock: 0, costo: REC_ARTICULO.costo });
        });
      }
      if (pedidoId) {
        await paso("entrega y deuda de la tienda", async () => {
          await asegurarCajaAbierta(proveedor);
          await entregarLoFacturado();
          await cobrarLoQueDebeLaTienda();
        });
      }
      if (precioTocado) {
        await paso("precio de las galletitas", async () => {
          await cambiarPrecio(PRECIO_NUEVO, PRECIO);
          expect((await galletitas()).PreciosLista.map((p) => p.PrecioFinal)).toContain(PRECIO.lista);
        });
      }
      const stock = stockOriginal;
      if (stock !== null) {
        await paso("stock de las galletitas", async () => {
          await fijarStock(stock);
          expect(await stockDelDeposito()).toEqual({ stock, reservadas: 0 });
        });
      }
      const perfil = perfilOriginal;
      if (perfil) {
        await paso("perfil del proveedor", async () =>
          json(await proveedor.request.patch(API_PERFIL, { data: perfil })),
        );
      }
      if (lectorId) {
        await paso("bloquear al empleado", async () =>
          json(await proveedor.request.patch("/api/empleados", { data: { usuarioId: lectorId, bloquear: true } })),
        );
      }
    }
    for (const p of cajasAbiertas) await paso("cerrar la caja", () => cerrarCaja(p));
    for (const ctx of contextos) await ctx.close().catch(() => undefined);
    expect(fallas, "la limpieza quedó incompleta").toEqual([]);
  });

  test("preparación: la tienda es cliente, no debe ni tiene pedidos abiertos, y las galletitas valen $9.600 con stock", async () => {
    test.setTimeout(300_000);
    const { data: vinculos } = await json<{
      data: { id: number; estado: string; proveedor?: { tenantId?: number; razonSocial?: string | null } }[];
    }>(await tienda.request.get("/api/marketplace/vinculos?limit=100"));
    const vinculo = vinculos.find((v) => v.proveedor?.razonSocial === E2E_PROVEEDOR.razonSocial);
    expect(vinculo?.estado, "la fase 14 deja a la tienda como cliente del proveedor").toBe("APROBADO");
    proveedorId = Number(vinculo!.proveedor!.tenantId);
    const { cliente } = await json<{ cliente: { id: number } | null }>(
      await proveedor.request.get(`/api/portal-proveedor/vinculos?Id=${vinculo!.id}`),
    );
    expect(cliente, "el vínculo tiene su cliente").not.toBeNull();
    clienteId = cliente!.id;

    const { perfil } = await json<{
      perfil: { depositoPedidosId: number | null; revisarTodosLosPedidos: boolean; aceptaContraEntrega: boolean };
    }>(await proveedor.request.get(API_PERFIL));
    expect(perfil.depositoPedidosId, "el depósito de pedidos del proveedor").not.toBeNull();
    deposito = String(perfil.depositoPedidosId);

    // La sigue y recibe todo, como la deja la fase 15
    const base = `/api/marketplace/proveedores/${proveedorId}`;
    await json(await tienda.request.post(`${base}/seguir`));
    await json(
      await tienda.request.patch(`${base}/preferencias`, { data: { silenciado: false, tiposSilenciados: [] } }),
    );

    // Restos de una corrida cortada
    await retirarAvisos();
    await cerrarPromociones();
    await cancelarPedidosAbiertos();
    await limpiarRecepcion([]);
    await asegurarCajaAbierta(proveedor);
    await entregarLoFacturado();
    await cobrarLoQueDebeLaTienda();
    await cambiarPrecio(PRECIO_NUEVO, PRECIO);
    expect((await galletitas()).PreciosLista.map((p) => p.PrecioFinal)).toContain(PRECIO.lista);

    const { stock, reservadas } = await stockDelDeposito();
    expect(reservadas, "sin pedidos abiertos no hay reservas").toBe(0);
    stockOriginal = stock;
    if (stock < 2 * PEDIDAS) await fijarStock(50);

    perfilOriginal = {
      revisarTodosLosPedidos: perfil.revisarTodosLosPedidos,
      aceptaContraEntrega: perfil.aceptaContraEntrega,
    };
    await json(
      await proveedor.request.patch(API_PERFIL, {
        data: { revisarTodosLosPedidos: false, aceptaContraEntrega: true },
      }),
    );
    // Antes de abrir el formulario, que muestra el cupo
    await asegurarCupo();
  });

  test("16.1 el proveedor crea la promoción del 20 % con tope por pedido, ve el aviso de superposición y avisa a sus seguidores", async () => {
    test.setTimeout(240_000);
    await json(
      await proveedor.request.post(API_PROMOCIONES, {
        data: {
          nombre: OTRA,
          tipo: "PORCENTAJE",
          porcentaje: 10,
          articulos: [{ articuloId: (await galletitas()).Id }],
          fechaDesde: HOY,
          fechaHasta: HASTA,
          audiencia: "CLIENTES",
        },
      }),
    );

    await proveedor.goto(PANTALLA_PROMOCIONES);
    await proveedor
      .getByRole("button", { name: "Nueva promoción" })
      .filter({ visible: true })
      .click({ timeout: 60000 });
    const modal = proveedor.getByRole("dialog").filter({ hasText: "Nueva promoción" });
    await modal.getByLabel("Nombre", { exact: true }).fill(PROMO, { timeout: 30000 });
    await expect(modal.getByRole("radio", { name: /^Porcentaje/ })).toBeChecked();
    await modal.getByLabel("Porcentaje de descuento").fill("20");
    await modal.getByLabel("Buscar artículo publicado").fill(PRODUCTO);
    await modal.getByRole("option").filter({ hasText: PRODUCTO }).getByRole("button").click({ timeout: 30000 });
    await expect(modal.getByRole("list", { name: "Artículos elegidos" })).toContainText(PRODUCTO);
    await modal.getByLabel("Por pedido", { exact: true }).fill(String(TOPE));
    await modal.getByLabel("Total", { exact: true }).fill(String(TOPE_TOTAL));

    // Desde mañana: las de corridas anteriores terminan hoy y no se suman al aviso
    await modal.getByLabel("Último día").fill(HASTA);
    await modal.getByLabel("Primer día").fill(dia(1));
    const aviso = modal.getByRole("status").filter({ hasText: "ya está en" });
    await expect(aviso).toContainText(`${PRODUCTO} ya está en "${OTRA}" del ${diaMes(HOY)}`, { timeout: 30000 });
    await expect(aviso).toContainText(`al ${diaMes(HASTA)}`);
    await expect(aviso).toContainText("Podés guardarla igual: cada cliente paga el menor precio, no se suman.");

    const avisar = modal.getByRole("checkbox", { name: "Avisar a mis seguidores" });
    // El input de la casilla es transparente y queda debajo del dibujo
    await avisar.click({ force: true });
    await expect(avisar).toBeChecked();
    await expect(modal.getByText(/^Le llega a \d+ tiendas?$/)).toBeVisible({ timeout: 30000 });
    await capturar(proveedor, "01-proveedor-formulario", modal);

    // Empieza hoy, así que el aviso pasa a salir hoy
    await modal.getByLabel("Primer día").fill(HOY);
    await expect(modal.getByLabel("Día del aviso")).toHaveValue(HOY);
    await expect(modal.getByText("Sale apenas guardes")).toBeVisible();
    await expect(avisar).toBeChecked();
    await expect(modal.getByLabel("Nombre", { exact: true })).toHaveValue(PROMO);
    const creada = await alResponder<{
      Id: number;
      estado: string;
      aviso: { comunicadoId: number; estado: string; alcanzados: number; problema: string | null } | null;
    }>(proveedor, "POST", API_PROMOCIONES, () => modal.getByRole("button", { name: "Crear promoción" }).click());
    promoId = creada.Id;
    expect(creada).toMatchObject({ estado: "VIGENTE", aviso: { estado: "ENVIADO", problema: null } });
    expect(creada.aviso!.alcanzados).toBeGreaterThanOrEqual(1);
    comunicadoId = creada.aviso!.comunicadoId;
    await expect(modal).toHaveCount(0, { timeout: 15000 });

    await buscarPromocion();
    await expect(filaDe()).toContainText("20 %");
    await expect(filaDe()).toContainText("Vigente");
    await expect(filaDe()).toContainText("Todos mis clientes");
    await expect(filaDe()).toContainText(`Tope: 0 de ${TOPE_TOTAL}`);
    await capturar(proveedor, "02-proveedor-listado", accionDe("Ver"), () => buscarPromocion());

    // La otra no tiene pedidos: se puede borrar
    await buscarPromocion(OTRA);
    await accionDe("Borrar", OTRA).click();
    await alResponder(proveedor, "DELETE", API_PROMOCIONES, () =>
      proveedor.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click(),
    );
    await expect(accionDe("Ver", OTRA)).toHaveCount(0, { timeout: 30000 });
  });

  test("16.1b la tienda la encuentra en Novedades con el precio tachado y la marca; al retirar el aviso, desaparece", async () => {
    test.setTimeout(180_000);
    expect(await enLaCampanita()).toHaveLength(1);
    await tienda.goto("/compras/marketplace/novedades");
    const tarjeta = tienda.getByRole("list", { name: "Novedades" }).getByRole("button").filter({ hasText: PROMO });
    await expect(tarjeta).toContainText("Sin leer", { timeout: 60000 });
    await tarjeta.click();
    const detalle = tienda.getByRole("dialog").filter({ hasText: PROMO });
    const articulo = detalle.getByTestId("articulo-novedad");
    await expect(articulo).toContainText(PRODUCTO, { timeout: 60000 });
    await expect(detalle).toContainText(`20 % en 1 artículo, del ${diaMes(HOY)} al ${diaMes(HASTA)}.`);
    const precios = articulo.getByTestId("promocion-novedad");
    await expect(precios.locator("del")).toHaveText(pesos(PRECIO.lista));
    await expect(precios).toContainText(pesos(conPromo(PRECIO.lista)));
    await expect(precios.getByTestId("marca-promo")).toContainText("-20 %");
    await expect(precios).toContainText(`Hasta el ${diaMes(HASTA)}`);
    await capturar(tienda, "10-tienda-novedad", detalle);

    // Se retira apenas se vio: le llegó a todos los seguidores. La promoción sigue igual
    await retirarAvisos();
    expect(await enLaCampanita()).toEqual([]);
    const { data } = await json<{ data: { id: number }[] }>(await tienda.request.get(`${API_NOVEDADES}?limit=50`));
    expect(data.map((n) => n.id)).not.toContain(comunicadoId);
    expect((await promocion()).estado).toBe("VIGENTE");
  });

  test("16.2 la tienda la ve en el catálogo, con el filtro 'En promoción', en el inicio y en Promociones", async () => {
    test.setTimeout(300_000);
    await tienda.goto(urlCatalogo(PRODUCTO));
    await expect(tarjetaProducto()).toHaveCount(1, { timeout: 60000 });
    await expect(tarjetaProducto().locator("del")).toHaveText(pesos(PRECIO.lista), { timeout: 30000 });
    await expect(tarjetaProducto()).toContainText(`${pesos(conPromo(PRECIO.lista))} la unidad`);
    await expect(tarjetaProducto().getByTestId("marca-promo")).toContainText("-20 %");
    await expect(tarjetaProducto().getByTestId("vigencia-promo")).toHaveText(
      `Hasta el ${diaMes(HASTA)} · Máx. ${TOPE} por pedido`,
    );
    await capturar(tienda, "03-tienda-catalogo", tarjetaProducto());

    // El filtro deja solo lo que está en promoción
    await tienda.goto(urlCatalogo());
    await expect(tarjetaProducto()).toBeVisible({ timeout: 60000 });
    const filtro = tienda.getByRole("switch", { name: "En promoción" });
    await expect(filtro).not.toBeChecked();
    // El input del switch es transparente y queda debajo del dibujo
    await filtro.click({ force: true });
    await expect(filtro).toBeChecked();
    await expect(async () => {
      const total = await tarjetas().count();
      expect(total).toBeGreaterThan(0);
      expect(await tarjetas().filter({ has: tienda.getByTestId("marca-promo") }).count()).toBe(total);
    }).toPass({ timeout: 30000 });
    await expect(tarjetaProducto()).toBeVisible();

    // El inicio del Marketplace
    await tienda.goto("/compras/marketplace");
    const enInicio = tienda.getByRole("region", { name: "Promociones", exact: true });
    await expect(enInicio.getByTestId("tarjeta-promocion").filter({ hasText: PROMO })).toBeVisible({
      timeout: 60000,
    });
    await capturar(tienda, "04-tienda-inicio", tarjetaPromo());

    // La página con todas, y de ahí a los productos del proveedor
    await tienda.goto("/compras/marketplace/promociones");
    await expect(tarjetaPromo()).toBeVisible({ timeout: 60000 });
    await expect(tarjetaPromo()).toContainText(`Hasta el ${diaMes(HASTA)} · 1 producto`);
    await expect(tarjetaPromo().getByTestId("marca-promo")).toContainText("-20 %");
    await expect(tarjetaPromo().locator("del")).toHaveText(pesos(PRECIO.lista));
    await expect(tarjetaPromo()).toContainText(pesos(conPromo(PRECIO.lista)));
    await capturar(tienda, "05-tienda-promociones", tarjetaPromo());
    await tarjetaPromo().getByLabel(/^Ver productos en promoción de /).click();
    await expect(tienda).toHaveURL(new RegExp(`/productos\\?proveedor=${proveedorId}&enPromocion=true$`), {
      timeout: 60000,
    });
    await expect(filtro).toBeChecked({ timeout: 60000 });
    await expect(tarjetaProducto()).toBeVisible({ timeout: 60000 });
  });

  test("16.3 pide 12 con un tope de 10: el carrito muestra los dos precios y 'Ahorrás', y el pedido los guarda", async () => {
    test.setTimeout(240_000);
    await armarCarrito();
    await comprobarCarrito(PRECIO.lista);
    await expect(seccionCarrito()).toContainText(`Hasta el ${diaMes(HASTA)} · Máximo ${TOPE} por pedido`);
    await capturar(tienda, "06-tienda-carrito", seccionCarrito());

    pedidoId = await enviarPedido();
    await comprobarDetalle(PRECIO.lista);
    await capturar(tienda, "07-tienda-pedido", tienda.getByTestId("linea-de-tiempo"));
    expect((await promocion()).resultados.unidadesUsadas, "el tope total cuenta solo lo que lleva la promoción").toBe(
      TOPE,
    );

    await tienda.goto("/compras/marketplace/carrito");
    await expect(tienda.getByText("Tu carrito está vacío")).toBeVisible({ timeout: 30000 });
  });

  test("16.4 al cancelar el pedido vuelve el tope; la promoción ya no se puede borrar", async () => {
    test.setTimeout(180_000);
    await tienda.goto(`/compras/marketplace/pedidos/${pedidoId}`);
    await tienda.getByRole("button", { name: "Cancelar pedido", exact: true }).click({ timeout: 60000 });
    await alResponder(tienda, "PATCH", API_PEDIDOS_TIENDA, () =>
      tienda.getByRole("dialog").getByRole("button", { name: "Cancelar pedido", exact: true }).click(),
    );
    expect((await pedidoDeLaTienda(pedidoId)).estado).toBe("CANCELADO");
    pedidoId = 0;
    expect((await promocion()).resultados.unidadesUsadas).toBe(0);

    // Sin ventas ni unidades usadas la fila ofrece borrar, pero el servidor recuerda el pedido cancelado
    await buscarPromocion();
    await accionDe("Borrar").click();
    const modal = proveedor.getByRole("dialog");
    const [respuesta] = await Promise.all([
      proveedor.waitForResponse(
        (r) => r.request().method() === "DELETE" && new URL(r.url()).pathname === API_PROMOCIONES,
        { timeout: 60000 },
      ),
      modal.getByRole("button", { name: "Borrar", exact: true }).click(),
    ]);
    expect(respuesta.status()).toBe(409);
    await expect(modal.getByRole("alert")).toHaveText(
      "La promoción ya tiene pedidos y no se puede borrar. Podés pausarla o terminarla",
    );
    await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(modal).toHaveCount(0);
    expect((await promocion()).estado).toBe("VIGENTE");
  });

  test("16.5 el precio sube con el carrito abierto: avisa, no crea el pedido, recalcula y después se envía", async () => {
    test.setTimeout(300_000);
    await armarCarrito();
    await comprobarCarrito(PRECIO.lista);
    await expect(botonEnviar()).toBeEnabled({ timeout: 30000 });
    const antes = await cantidadDePedidos();

    precioTocado = true;
    await cambiarPrecio(PRECIO, PRECIO_NUEVO);
    // La pantalla sigue mostrando el total viejo
    await expect(seccionCarrito().getByTestId("total-carrito")).toHaveText(pesos(totalDe(PRECIO.lista)));

    const [respuesta] = await Promise.all([
      tienda.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === API_PEDIDOS_TIENDA,
        { timeout: 60000 },
      ),
      botonEnviar().click(),
    ]);
    expect(respuesta.status()).toBe(409);
    expect(await respuesta.text()).toContain("PRECIOS_CAMBIARON");
    await expect(seccionCarrito().getByRole("alert")).toContainText(
      `Cambiaron los precios o se agotó una promoción: el total ahora es ${pesos(totalDe(PRECIO_NUEVO.lista))}`,
    );
    expect(await cantidadDePedidos(), "no se creó ningún pedido").toBe(antes);
    expect((await promocion()).resultados.unidadesUsadas, "no se usó el tope").toBe(0);

    // Mismas cantidades, con los precios nuevos
    await comprobarCarrito(PRECIO_NUEVO.lista);
    pedidoId = await enviarPedido();
    await comprobarDetalle(PRECIO_NUEVO.lista);
    expect(await cantidadDePedidos()).toBe(antes + 1);
  });

  test("16.6 el proveedor pausa la promoción y factura: la venta conserva los dos precios del pedido", async () => {
    test.setTimeout(420_000);
    await buscarPromocion();
    await accionDe("Pausar").click();
    await alResponder(proveedor, "PATCH", API_PROMOCIONES, () =>
      proveedor.getByRole("dialog").getByRole("button", { name: "Pausar", exact: true }).click(),
    );
    await expect(accionDe("Reanudar")).toBeVisible({ timeout: 30000 });
    await expect(filaDe()).toContainText("Pausada");

    // La tienda deja de verla en el momento, pero su pedido no cambia
    await tienda.goto(urlCatalogo(PRODUCTO));
    await expect(tarjetaProducto()).toContainText(`${pesos(PRECIO_NUEVO.lista)} la unidad`, { timeout: 60000 });
    await expect(tarjetaProducto().getByTestId("marca-promo")).toHaveCount(0);
    expect((await pedidoDeLaTienda(pedidoId)).total).toBe(totalDe(PRECIO_NUEVO.lista));

    await proveedor.goto(`/portal-proveedor/pedidos/${pedidoId}`);
    await proveedor.getByRole("button", { name: "Generar venta", exact: true }).click({ timeout: 60000 });
    await proveedor.waitForURL(new RegExp(`/ventas\\?pedido=${pedidoId}$`), { timeout: 90000 });
    const franja = proveedor.getByTestId("franja-pedido");
    await expect(franja).toContainText("Facturando el pedido", { timeout: 90000 });
    const renglones = proveedor.getByRole("row").filter({ hasText: PRODUCTO }).filter({ visible: true });
    await expect(renglones).toHaveCount(2, { timeout: 30000 });
    await expect(renglones.nth(0)).toContainText("Precio del pedido (promo)");
    await expect(renglones.nth(0)).toContainText(`pedido: ${TOPE}`);
    await expect(renglones.nth(0)).toContainText(pesos(conPromo(PRECIO_NUEVO.lista)));
    await expect(renglones.nth(1)).not.toContainText("Precio del pedido (promo)");
    await expect(renglones.nth(1)).toContainText(`pedido: ${RESTO}`);
    await expect(renglones.nth(1)).toContainText(pesos(PRECIO_NUEVO.lista));
    await capturar(proveedor, "08-proveedor-pos", franja);

    // Contra entrega: el POS ya trae la cuenta corriente por el total
    await expect(proveedor.getByText("Cta. Cte.").filter({ visible: true }).first()).toBeVisible({ timeout: 15000 });
    const [respuesta] = await Promise.all([
      proveedor.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/comprobantes",
        { timeout: 60000 },
      ),
      proveedor.getByRole("button", { name: "Confirmar venta" }).click(),
    ]);
    expect(respuesta.status(), await respuesta.text()).toBe(201);
    const enviado = respuesta.request().postDataJSON() as { detalles: { cantidad: number; precio: number }[] };
    expect(enviado.detalles.map(({ cantidad, precio }) => ({ cantidad, precio }))).toEqual([
      { cantidad: TOPE, precio: conPromo(PRECIO_NUEVO.lista) },
      { cantidad: RESTO, precio: PRECIO_NUEVO.lista },
    ]);
    const { comprobante } = (await respuesta.json()) as {
      comprobante: { total: number; fiscal?: { estadoVisible: string } };
    };
    expect(comprobante.total).toBe(totalDe(PRECIO_NUEVO.lista));
    expect(comprobante.fiscal?.estadoVisible, "el proveedor E2E no usa ARCA").toBe("No aplica");
    await proveedor.waitForURL(`**/portal-proveedor/pedidos/${pedidoId}`, { timeout: 90000 });

    const facturado = await pedidoDeLaTienda(pedidoId);
    expect(facturado.estado).toBe("FACTURADO");
    expect(facturado.renglones).toMatchObject([
      { cantidadFacturada: TOPE, precioUnitario: conPromo(PRECIO_NUEVO.lista), precioLista: PRECIO_NUEVO.lista },
      { cantidadFacturada: RESTO, precioUnitario: PRECIO_NUEVO.lista },
    ]);
    await tienda.goto(`/compras/marketplace/pedidos/${pedidoId}`);
    await expect(tienda.getByTestId("tabla-facturado")).toBeVisible({ timeout: 60000 });
    await comprobarDetalle(PRECIO_NUEVO.lista);
    await expect(tienda.getByText("Menos de lo pedido")).toHaveCount(0);
  });

  test("16.7 la tienda recibe las 12 por el importe de la factura, sin aviso falso de precio", async () => {
    test.setTimeout(420_000);
    await entregarLoFacturado();
    expect((await pedidoDeLaTienda(pedidoId)).estado).toBe("ENTREGADO");
    await asegurarCajaAbierta(tienda);
    const total = totalDe(PRECIO_NUEVO.lista);

    type Recepcion = {
      pantalla: {
        pedido: { recepcionConfirmada: boolean; comprobanteCompraId: number | null; estadoDiferencia: string | null };
        proveedor: { local: { id: number } | null };
        renglones: { detalleId: number; avisoPrecio: unknown }[];
      };
    };
    const rutaApi = `${API_PEDIDOS_TIENDA}/${pedidoId}/recepcion`;
    const recepcion = async () => (await json<Recepcion>(await tienda.request.get(rutaApi))).pantalla;
    const { proveedor: enLaTienda, renglones } = await recepcion();
    expect(renglones.map((r) => r.avisoPrecio)).toEqual([null, null]);
    const deuda = async () =>
      (
        await json<{ saldoTotal: number }>(
          await tienda.request.get(`/api/proveedores/cta-cte?proveedorId=${enLaTienda.local!.id}`),
        )
      ).saldoTotal;
    const deudaAntes = await deuda();

    await tienda.goto(`/compras/marketplace/pedidos/${pedidoId}/recepcion`);
    await expect(tienda.getByTestId("tabla-recepcion")).toBeVisible({ timeout: 60000 });
    await expect(tienda.getByTestId("tarjeta-factura")).toContainText(pesos(total));

    // Se asocia en un renglón y vale para los dos, que son del mismo artículo
    const nombre = (campo: string) => tienda.getByLabel(`${campo} de ${PRODUCTO}`, { exact: true });
    await tienda
      .getByLabel(`Buscar artículo para ${PRODUCTO}`, { exact: true })
      .first()
      .fill(REC_ARTICULO.descripcion);
    await tienda
      .getByRole("listbox")
      .getByRole("button", { name: new RegExp(REC_ARTICULO.descripcion) })
      .first()
      .click({ timeout: 30000 });
    await expect(tienda.getByText("Elegido recién", { exact: false })).toHaveCount(2, { timeout: 15000 });
    await expect(tienda.getByTestId(/^sin-asociar-/)).toHaveCount(0);
    // Cambiar el factor en uno también lo cambia en el otro
    await nombre("Factor").first().fill("1");
    await expect(nombre("Factor").nth(1)).toHaveValue("1");

    await expect(nombre("Recibido").nth(0)).toHaveValue(String(TOPE));
    await expect(nombre("Recibido").nth(1)).toHaveValue(String(RESTO));
    await expect(tienda.getByTestId("resumen-recepcion")).toContainText(`${PEDIDAS} unidades entran al stock`);
    await expect(tienda.getByText(/a otro precio/)).toHaveCount(0);
    await expect(tienda.getByTestId(/^aviso-precio-/)).toHaveCount(0);
    // A cuenta corriente: no sale plata de la caja de la tienda
    await expect(tienda.getByLabel("Medio de pago 1", { exact: true })).toHaveValue(String(PAGO_CUENTA_CORRIENTE));
    await expect(tienda.getByTestId("suma-pago")).toHaveText(`Suma ${pesos(total)}: está completo`);
    await capturar(tienda, "09-tienda-recepcion", tienda.getByTestId("resumen-recepcion"));

    const confirmar = tienda.getByRole("button", { name: "Confirmar recepción", exact: true });
    await expect(confirmar).toBeEnabled({ timeout: 15000 });
    recepcionTocada = true;
    await alResponder(tienda, "POST", rutaApi, () => confirmar.click());
    await tienda.waitForURL(`**/compras/marketplace/pedidos/${pedidoId}`, { timeout: 60000 });
    await expect(tienda.getByTestId("recepcion-confirmada")).toBeVisible({ timeout: 30000 });

    const { pedido } = await recepcion();
    expect(pedido).toMatchObject({ recepcionConfirmada: true, estadoDiferencia: null });
    expect(pedido.comprobanteCompraId, "cargó la compra").not.toBeNull();
    expect(await deuda()).toBeCloseTo(deudaAntes + total, 2);
    const articulo = await articuloDeLaRecepcion();
    expect(articulo.stock).toBe(PEDIDAS);
    // El promedio de los dos precios
    expect(articulo.costo).toBeCloseTo(total / PEDIDAS, 2);
  });

  test("16.8 los resultados cuentan solo lo vendido con la promoción, y sigue sin poder borrarse", async () => {
    test.setTimeout(120_000);
    const descuento = TOPE * (PRECIO_NUEVO.lista - conPromo(PRECIO_NUEVO.lista));
    expect((await promocion()).resultados).toEqual({
      unidades: TOPE,
      pedidos: 1,
      importeDescontado: descuento,
      unidadesUsadas: TOPE,
    });

    await buscarPromocion();
    await expect(filaDe()).toContainText(`1 pedido · ${TOPE} u.`);
    await expect(filaDe()).toContainText(`Tope: ${TOPE} de ${TOPE_TOTAL}`);
    await expect(accionDe("Borrar")).toHaveCount(0);
    const borrar = await proveedor.request.delete(`${API_PROMOCIONES}?Id=${promoId}`);
    expect(borrar.status(), await borrar.text()).toBe(409);

    await accionDe("Ver").click();
    const resultados = proveedor.getByRole("dialog").getByRole("region", { name: "Resultados" });
    const importe = `${descuento.toLocaleString("es-AR")},00`;
    await expect(resultados).toContainText(new RegExp(`Unidades vendidas\\s*${TOPE}`), { timeout: 15000 });
    await expect(resultados).toContainText(/Pedidos\s*1/);
    await expect(resultados).toContainText(new RegExp(`Importe descontado\\s*\\$\\s*${importe.replace(".", "\\.")}`));
    await expect(resultados).toContainText(new RegExp(`Usadas del tope\\s*${TOPE} de ${TOPE_TOTAL}`));
  });

  test("16.9 un empleado sin 'comunicados:set' solo mira, y una tienda no entra a la pantalla", async () => {
    test.setTimeout(240_000);
    await prepararLector();
    const lector = await abrir(entrarComoLector);
    await buscarPromocion(PROMO, lector);
    await expect(lector.getByRole("button", { name: "Nueva promoción" })).toHaveCount(0);
    for (const accion of ["Editar", "Pausar", "Reanudar", "Terminar hoy", "Borrar"]) {
      await expect(lector.getByRole("button", { name: new RegExp(`^${accion}: `) })).toHaveCount(0);
    }
    const reanudar = await lector.request.patch(API_PROMOCIONES, { data: { Id: promoId, accion: "REANUDAR" } });
    expect(reanudar.status()).toBe(403);
    expect((await promocion()).estado).toBe("PAUSADA");

    await tienda.goto(PANTALLA_PROMOCIONES);
    await expect(tienda).toHaveURL(/\/dashboard(\?.*)?$/, { timeout: 60000 });
    expect((await tienda.request.get(API_PROMOCIONES)).status()).toBe(403);
  });
});
