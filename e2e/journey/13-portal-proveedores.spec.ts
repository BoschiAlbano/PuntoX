/**
 * Fase 14 — Portal de proveedores, etapa 1: vínculos comerciales
 * (SPEC-PROV-003, ver README-fase-14.md).
 *
 * Dos comercios y dos sesiones a la vez, cada una en su contexto de navegador:
 *  - la TIENDA E2E (`admin_e2e`), la misma de las demás fases; y
 *  - el PROVEEDOR E2E (`admin_prov_e2e`), un segundo comercio de tipo PROVEEDOR
 *    que crea el `global-setup`.
 *
 * Recorrido: el proveedor invita a su cliente "Tienda E2E Vinculada" (CUIT de la
 * tienda) → la página pública no muestra datos del cliente → la tienda entra por
 * "Ya uso PuntoX: entrar", elige sucursal y proveedor local y acepta → el vínculo
 * queda aprobado de los dos lados → la invitación usada vence → el proveedor
 * suspende y reactiva con motivo → la tienda busca por CUIT → la tienda cancela y
 * vuelve a solicitar → el proveedor aprueba asociando el cliente sugerido.
 *
 * Con el vínculo aprobado, la fase sigue con SPEC-PROV-004 (publicaciones del
 * proveedor, 14.11 a 14.14): el proveedor publica dos artículos con "Publicar
 * artículos" (uno "Caja x 12", mínimo 2, múltiplo 2) → la tienda los ve en
 * Marketplace con el precio de su lista → el proveedor pausa uno y la tienda deja
 * de verlo → la página del proveedor muestra su catálogo.
 *
 * Con las publicaciones armadas, la fase sigue con SPEC-PROV-005 (pedidos con
 * reserva, 14.15 a 14.19): la tienda pide las galletitas desde el carrito y
 * reserva → cancela y se libera → con "Revisar todos los pedidos" prendido el
 * proveedor acepta uno desde la bandeja (pasa a Pendiente con reserva) → rechaza
 * otro con motivo → el POS del proveedor no vende lo reservado. Al final deja el
 * entorno limpio (sin pedidos abiertos y con la revisión apagada).
 *
 * Con SPEC-PROV-006 (del pedido a la venta, 14.20 y 14.21, D20): un pedido Pendiente
 * se factura desde el POS en modo pedido (el proveedor reduce un renglón, agrega un
 * artículo y cobra en efectivo con la caja del proveedor abierta en su depósito) →
 * queda Facturado, el stock baja lo facturado, la reserva queda en 0 y la tienda ve lo
 * facturado frente a lo pedido y el link de la factura; después, con la reserva de otro
 * pedido vencida (se le pone `ReservaVenceEn` en el pasado por Prisma y corre
 * `GET /api/cron/reservas-pedidos`), "Volver a reservar" la renueva. Los pasos dejan el
 * stock, la caja y los días de vigencia como estaban.
 *
 * Con SPEC-PROV-007 (zonas de reparto y fecha de entrega, 14.22 a 14.26, D15): el proveedor
 * crea la zona "E2E Zona" (todos los días, con la localidad que usa la tienda) desde
 * /portal-proveedor/reparto y fija el corte en 23:59 y la preparación en 1 → la vista previa
 * dice la fecha → la tienda ve en el carrito "Si pedís antes de las 23:59 h, te llega el …",
 * envía el pedido y queda con esa fecha y esa zona (Mis pedidos, bandeja y detalle del
 * proveedor) → la página del proveedor dice "Reparte en tu zona" → con retiro, "Listo para
 * retirar en … desde …". Lo esperado se calcula con `calcularFechaEntrega()` y la hora real.
 * Al final se cancelan los pedidos, se desactiva y borra la zona y se restaura la configuración:
 * el resto de la fase (y de la suite) sigue "sin zonas" (D6).
 *
 * Es repetible: al empezar, la tienda cancela el vínculo que haya quedado de una
 * corrida anterior. Un solo login por comercio para toda la fase (el límite de
 * logins es por IP y lo comparten las otras fases); el login de "Ya uso PuntoX:
 * entrar" (14.4) es el único extra y es el que prueba el `callbackUrl`.
 */
import { existsSync } from "node:fs";
import {
  expect,
  type APIResponse,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import { test, loginAsE2ETenant, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { E2E_PROVEEDOR, E2E_TENANT } from "../fixtures/e2e-tenant";
import { armarCuit, mismoCuit, soloDigitos } from "../fixtures/cuit";
import { TIPO_COMPROBANTE_COMPRA } from "../../src/lib/constants/comprobantes";
// La misma función pura que usan el carrito, el envío y la vista previa (SPEC-PROV-007, R1):
// el test calcula lo esperado con la hora real, sin depender del reloj ni de una fecha fija.
import {
  calcularFechaEntrega,
  textoCarrito,
  textoDia,
  textoPedido,
  textoZonaTienda,
  type FormaEntrega,
  type ResultadoFechaEntrega,
} from "../../src/lib/reparto/fechaEntrega";

// ── Datos de la fase ─────────────────────────────────────────────────────────

/** Cliente del proveedor que representa a la tienda E2E (su CUIT es el de la tienda). */
const CLIENTE = {
  nombre: "Tienda E2E",
  apellido: "Vinculada",
  mail: "tienda.vinculada.e2e@test.com",
  dni: E2E_TENANT.cuit,
};
const NOMBRE_CLIENTE = `${CLIENTE.nombre} ${CLIENTE.apellido}`;
/** Cómo ve la tienda al proveedor: nombre de fantasía (el nombre del comercio). */
const NOMBRE_PROVEEDOR = E2E_PROVEEDOR.tenantName;
const SUCURSAL = "Casa Central";
const MOTIVO_SUSPENSION = "Deuda vencida";
/** CUIT válido que no es de ningún comercio de prueba. */
const CUIT_INEXISTENTE = armarCuit("30", "71500003");

/** Artículos del proveedor que publica la fase (SPEC-PROV-004): nombres fijos con prefijo "E2E Pub". */
const PREFIJO_PUB = "E2E Pub";
const ARTICULOS_PUB = [
  // "Caja x 12", mínimo 2, múltiplo 2: $14.400 la caja ($1.200 por unidad)
  {
    descripcion: "E2E Pub Alfajor Triple",
    barras: "E2EPUB0001",
    costo: 10000,
    ganancia: 44,
    precio: 14400,
  },
  // Con la configuración por defecto ("Unidad", mínimo 1): $9.600 la unidad
  {
    descripcion: "E2E Pub Galletitas Dulces",
    barras: "E2EPUB0002",
    costo: 8000,
    ganancia: 20,
    precio: 9600,
  },
] as const;
const [ALFAJOR, GALLETITAS] = ARTICULOS_PUB;
const LISTA_PUB = "Lista E2E Pub";
const MARCA_PUB = "Marca E2E Pub";
const RUBRO_PUB = "Rubro E2E Pub";
const UNIDAD_PUB = "Unidad E2E Pub";
/** Las 17 claves del item del catálogo (R1): nunca el costo ni otras listas (`articuloId` la suma SPEC-PROV-005). */
const CLAVES_ITEM_CATALOGO = [
  "alicuotaIva",
  "articuloId",
  "cambioPrecio",
  "cantidadMinima",
  "codigoBarra",
  "descripcion",
  "descripcionLarga",
  "foto",
  "marca",
  "multiploVenta",
  "precio",
  "precioPorUnidad",
  "precioSinIva",
  "promoCantidad",
  "promocion",
  "proveedor",
  "publicacionId",
  "rubro",
  "stock",
  "unidadVenta",
];

// ── Estado compartido entre los tests de la fase ─────────────────────────────

let ctxTienda: BrowserContext;
let ctxProveedor: BrowserContext;
let tienda: Page;
let proveedor: Page;
/** Contexto y página de "Ya uso PuntoX: entrar" (14.3 y 14.4). */
let ctxAnonimo: BrowserContext | null = null;
let publica: Page | null = null;
let invitacion: { url: string; token: string; ruta: string } | null = null;

// ── Helpers ──────────────────────────────────────────────────────────────────

const decodificar = (r: Response) =>
  decodeURIComponent(r.url().replace(/\+/g, " "));

/** Espera un GET a esa ruta exacta de la API (no a sus subrutas). */
const esperarGet = (p: Page, ruta: string, ...partes: string[]) =>
  p.waitForResponse(
    (r) =>
      r.request().method() === "GET" &&
      new URL(r.url()).pathname === ruta &&
      partes.every((t) => decodificar(r).includes(t)),
    { timeout: 30000 },
  );

/** Espera una respuesta a esa ruta exacta de la API con ese método. */
const esperarMetodo = (p: Page, metodo: string, ruta: string) =>
  p.waitForResponse(
    (r) =>
      r.request().method() === metodo && new URL(r.url()).pathname === ruta,
    { timeout: 30000 },
  );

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

/**
 * Abre un Select y elige la opción por su texto. Las opciones de un desplegable
 * dentro de un modal quedan `aria-hidden` y HeroUI duplica las opciones en un
 * `<select>` oculto: se filtran las visibles.
 */
async function elegirOpcion(p: Page, placeholder: string, texto: string) {
  const trigger = p
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: placeholder })
    .first();
  await trigger.scrollIntoViewIfNeeded();
  await expect(trigger).toBeEnabled({ timeout: 15000 });
  await trigger.click();
  const opcion = p
    .locator("[role='option']")
    .filter({ hasText: texto })
    .filter({ visible: true })
    .first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await p.waitForTimeout(400); // animación del desplegable
  await opcion.click({ force: true, timeout: 10000 });
}

/** Login con un reintento si se agotó el límite de logins por IP. */
async function entrarConReintento(
  p: Page,
  login: (pagina: Page) => Promise<void>,
) {
  try {
    await login(p);
  } catch (error) {
    const limitado = await p
      .getByText(/Demasiados intentos/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (!limitado) throw error;
    await p.waitForTimeout(65_000);
    await login(p);
  }
}

/** Fila de una tabla visible con ese texto. */
const fila = (p: Page, texto: string) =>
  p.getByRole("row").filter({ hasText: texto }).filter({ visible: true }).first();

/** La ficha de un cliente: alta (/clientes/new). */
async function irAAlta(p: Page) {
  await p.goto("/clientes/new");
  await expect(p.getByPlaceholder("Juan")).toBeVisible({ timeout: 30000 });
  await p.waitForLoadState("networkidle");
}

async function llenarCliente(
  p: Page,
  c: { nombre: string; apellido: string; mail: string; dni: string },
) {
  await p.getByPlaceholder("Juan").fill(c.nombre);
  await p.getByPlaceholder("Pérez").fill(c.apellido);
  await p.getByPlaceholder("12345678").fill(c.dni);
  await p.getByPlaceholder("cliente@ejemplo.com").fill(c.mail);
  await p.getByPlaceholder("+54 11 1234-5678").fill("11-9999-8877");
  await p.getByPlaceholder("Calle 123").fill("Calle Vinculada 456");
  await elegirPrimera(p, "Condición frente al IVA");
  await elegirPrimera(p, "Selecciona una provincia");
  await elegirPrimera(p, "Selecciona un departamento");
  await elegirPrimera(p, "Selecciona una localidad");
}

/** Abre /clientes con la búsqueda hecha (espera la respuesta del listado). */
async function buscarCliente(p: Page, texto: string) {
  await p.goto("/clientes");
  await p.waitForLoadState("networkidle");
  const respuesta = p.waitForResponse(
    (r) =>
      r.url().includes("/api/clientes") &&
      r.request().method() === "GET" &&
      decodificar(r).includes(texto),
    { timeout: 20000 },
  );
  await p.getByPlaceholder("Buscar por nombre, email, dni").fill(texto);
  await respuesta;
  await p.waitForTimeout(500); // render
}

/** Abre la ficha de "Tienda E2E Vinculada" (proveedor) y espera a que cargue. */
async function abrirFichaCliente(p: Page) {
  await buscarCliente(p, CLIENTE.nombre);
  await fila(p, NOMBRE_CLIENTE)
    .getByRole("button", { name: /^editar$/i })
    .click();
  await p.waitForURL(/\/clientes\/\d+/, { timeout: 20000 });
  await expect(p.getByPlaceholder("cliente@ejemplo.com")).toHaveValue(
    CLIENTE.mail,
    { timeout: 20000 },
  );
  await expect(p.getByTestId("seccion-puntox")).toBeVisible({ timeout: 20000 });
}

/** Abre una pestaña de /portal-proveedor/vinculos. */
async function irAVinculos(p: Page, pestana: "Solicitudes" | "Tiendas vinculadas" | "Invitaciones") {
  await p.goto("/portal-proveedor/vinculos");
  const tab = p.getByRole("tab", { name: pestana });
  await expect(tab).toBeVisible({ timeout: 30000 });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Abre "Mis proveedores" (tienda) y espera la lista de vínculos. */
async function irAMisProveedores(p: Page) {
  const lista = esperarGet(p, "/api/marketplace/vinculos");
  await p.goto("/compras/marketplace/proveedores");
  await lista;
  await expect(
    p.getByRole("button", { name: "Buscar proveedor por CUIT" }),
  ).toBeVisible({ timeout: 30000 });
}

type VinculoTienda = {
  id: number;
  estado: string;
  proveedor: { razonSocial: string; nombreFantasia: string | null } | null;
};

/** Los vínculos de la tienda con el proveedor E2E, por la API. */
async function vinculosConElProveedor(): Promise<VinculoTienda[]> {
  const r = await tienda.request.get("/api/marketplace/vinculos?limit=100");
  expect(r.status()).toBe(200);
  const { data } = (await r.json()) as { data: VinculoTienda[] };
  return data.filter(
    (v) =>
      v.proveedor?.nombreFantasia === NOMBRE_PROVEEDOR ||
      v.proveedor?.razonSocial === E2E_PROVEEDOR.razonSocial,
  );
}

// ── Helpers de las publicaciones (SPEC-PROV-004) ─────────────────────────────

/** El cuerpo JSON de una respuesta de la API; falla con el texto si no fue 2xx. */
async function jsonOk<T>(r: APIResponse | Response): Promise<T> {
  const texto = await r.text();
  expect(r.ok(), `${r.url()} → ${r.status()} ${texto}`).toBe(true);
  return JSON.parse(texto) as T;
}

/** Id de un maestro del proveedor (marca, rubro, unidad) con esa descripción; lo crea si falta. */
async function asegurarMaestro(
  ruta: "marcas" | "rubros" | "unidades-medidas",
  descripcion: string,
  /** El comercio dueño del maestro: por defecto el proveedor (la recepción de la tienda también lo usa). */
  comercio: Page = proveedor,
): Promise<number> {
  const lista = await jsonOk<{ data: { Id: number; Descripcion: string }[] }>(
    await comercio.request.get(
      `/api/${ruta}?q=${encodeURIComponent(descripcion)}&limit=50`,
    ),
  );
  const existente = lista.data.find((m) => m.Descripcion === descripcion);
  if (existente) return existente.Id;
  const creado = await jsonOk<{ Id: number }>(
    await comercio.request.post(`/api/${ruta}`, {
      data: { Descripcion: descripcion },
    }),
  );
  return creado.Id;
}

type ListaProveedor = { Id: number; Nombre: string; PorDefecto: boolean };

/**
 * La lista de precios que le toca a la tienda (D12): la de su cliente "Tienda E2E
 * Vinculada" si tiene; si no, la por defecto; si no, la primera por nombre. Si el
 * proveedor no tiene listas, crea "Lista E2E Pub" como por defecto.
 */
async function listaDeLaTienda(): Promise<ListaProveedor> {
  const { data: listas } = await jsonOk<{ data: ListaProveedor[] }>(
    await proveedor.request.get("/api/listas-precios"),
  );
  if (listas.length === 0) {
    const creada = await jsonOk<ListaProveedor>(
      await proveedor.request.post("/api/listas-precios", {
        data: { Nombre: LISTA_PUB, PorDefecto: true },
      }),
    );
    return { Id: creada.Id, Nombre: creada.Nombre, PorDefecto: true };
  }

  const clientes = await jsonOk<{
    data: { Mail: string; Persona_Cliente: { ListaPrecioId: number | null } | null }[];
  }>(
    await proveedor.request.get(
      `/api/clientes?q=${encodeURIComponent(CLIENTE.mail)}&limit=20`,
    ),
  );
  const listaCliente = clientes.data.find((c) => c.Mail === CLIENTE.mail)
    ?.Persona_Cliente?.ListaPrecioId;
  const delCliente = listas.find((l) => l.Id === listaCliente);
  if (delCliente) return delCliente;
  const porNombre = [...listas].sort((a, b) =>
    a.Nombre.localeCompare(b.Nombre, "es", { sensitivity: "base" }),
  );
  return listas.find((l) => l.PorDefecto) ?? porNombre[0];
}

type ArticuloProveedor = {
  Id: number;
  CodigoBarra: string;
  EstaEliminado: boolean;
  PreciosLista: {
    ListaPrecioId: number;
    PorcentajeGanancia: number;
    PrecioFinal: number;
  }[];
};

/** Quita las publicaciones activas de los artículos "E2E Pub" de corridas anteriores. */
async function quitarPublicacionesPub(): Promise<number> {
  const { data } = await jsonOk<{
    data: { id: number; quitada: boolean }[];
  }>(
    await proveedor.request.get(
      `/api/portal-proveedor/publicaciones?q=${encodeURIComponent(PREFIJO_PUB)}&limit=100&incluirQuitadas=true`,
    ),
  );
  const activas = data.filter((p) => !p.quitada);
  for (const p of activas) {
    const r = await proveedor.request.delete(
      `/api/portal-proveedor/publicaciones?Id=${p.id}`,
    );
    expect(r.status(), await r.text()).toBe(200);
  }
  return activas.length;
}

/** Las tarjetas del catálogo de la tienda que tienen ese texto. */
const tarjetas = (p: Page, texto: string) =>
  p.getByTestId("tarjeta-catalogo").filter({ hasText: texto });

/** Abre el catálogo de la tienda con la búsqueda hecha; devuelve el JSON del catálogo. */
async function buscarEnCatalogo(p: Page, texto: string) {
  await p.goto("/compras/marketplace");
  const campo = p.getByLabel("Buscar artículos");
  await expect(campo).toBeVisible({ timeout: 30000 });
  const respuesta = esperarGet(p, "/api/marketplace/catalogo", texto);
  await campo.fill(texto);
  const r = await respuesta;
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as {
    data: Record<string, unknown>[];
    pagination: { total: number };
  };
}

/** Publica un artículo desde "Publicar artículos": lo busca, lo elige y confirma. */
async function publicarDesdeLaUI(
  descripcion: string,
  config?: { unidad: string; unidades: string; minimo: string; multiplo: string },
) {
  await proveedor.goto("/portal-proveedor/publicaciones");
  const nuevo = proveedor.getByRole("button", { name: "Publicar artículos" });
  await expect(nuevo).toBeVisible({ timeout: 30000 });
  await nuevo.click();
  const modal = proveedor.getByRole("dialog");
  const buscador = modal.getByLabel("Buscar artículos");
  await expect(buscador).toBeVisible({ timeout: 15000 });

  const busqueda = esperarGet(proveedor, "/api/productos", descripcion);
  await buscador.fill(descripcion);
  await busqueda;
  const opcion = modal.locator("label").filter({ hasText: descripcion }).first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await opcion.click();
  await expect(modal.getByLabel("Artículos elegidos")).toContainText(descripcion);

  if (config) {
    await modal.getByLabel("Nombre de la unidad de venta").fill(config.unidad);
    await modal.getByLabel("Unidades por bulto").fill(config.unidades);
    await modal.getByLabel("Cantidad mínima").fill(config.minimo);
    await modal.getByLabel("Múltiplo de venta").fill(config.multiplo);
  }

  const alta = esperarMetodo(proveedor, "POST", "/api/portal-proveedor/publicaciones");
  await modal.getByRole("button", { name: /^Publicar 1 artículo$/ }).click();
  const r = await alta;
  const cuerpo = await jsonOk<{
    publicadas: number;
    yaPublicadas: number;
    rechazadas: unknown[];
  }>(r);
  expect(cuerpo.publicadas).toBe(1);
  expect(cuerpo.yaPublicadas).toBe(0);
  expect(cuerpo.rechazadas).toHaveLength(0);
  await expect(proveedor.getByText("1 publicado", { exact: true }).first()).toBeVisible({
    timeout: 15000,
  });
  await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
  return r;
}

// ── Helpers de los pedidos (SPEC-PROV-005) ───────────────────────────────────

const MOTIVO_RECHAZO = "Sin reparto esa semana";

/** Lo que devuelve `POST /api/marketplace/pedidos` (`PedidoCreado`). */
type PedidoEnviado = {
  id: number;
  numeroTexto: string;
  estado: string;
  enRevision: boolean;
  motivoRevision: string | null;
  detalleRevision: string | null;
  hayAReponer: boolean;
};

/** El detalle de un pedido que ve la tienda (`GET /api/marketplace/pedidos?Id=`). */
type PedidoDeLaTienda = {
  id: number;
  numeroTexto: string;
  estado: string;
  motivoRechazo: string | null;
  renglones: {
    articuloId: number;
    descripcion: string;
    cantidad: number;
    reservada: number;
    aReponer: number;
  }[];
  lineaDeTiempo: { texto: string; detalle: string | null }[];
};

/** Stock de las galletitas en el depósito de pedidos, como lo ve el POS del proveedor. */
type StockPos = { stock: number; reservadas: number; disponible: number };

/** Depósito de pedidos del proveedor (se lee una vez). */
let depositoPedidosId: number | null = null;
/** Stock de las galletitas al empezar los pedidos, ya sin pedidos de corridas anteriores. */
let stockInicial: StockPos | null = null;
/** Los pedidos de esta corrida, para encadenar los pasos. */
let pedidoPendiente: PedidoEnviado | null = null;
let pedidoAceptado: PedidoEnviado | null = null;
/** Cantidad de galletitas del pedido aceptado (deja 1 disponible). */
let cantidadAceptada = 0;

/** El perfil comercial del proveedor, por la API. */
async function perfilDelProveedor() {
  const { perfil } = await jsonOk<{
    perfil: {
      depositoPedidosId: number | null;
      revisarTodosLosPedidos: boolean;
      diasVigenciaReserva: number;
    };
  }>(await proveedor.request.get("/api/portal-proveedor/perfil"));
  return perfil;
}

/** Stock, reservadas y disponible de un artículo "E2E Pub", por la API del POS del proveedor. */
async function stockDeArticulo(barras: string): Promise<StockPos> {
  if (depositoPedidosId === null) {
    depositoPedidosId = (await perfilDelProveedor()).depositoPedidosId;
  }
  expect(depositoPedidosId, "el proveedor necesita su depósito de pedidos").not.toBeNull();
  const { data } = await jsonOk<{
    data: {
      CodigoBarra: string;
      Stock: number;
      CantidadReservada: number;
      Disponible: number;
    }[];
  }>(
    await proveedor.request.get(
      `/api/ventas/productos?q=${encodeURIComponent(barras)}&limit=5`,
      { headers: { "x-sucursal-id": String(depositoPedidosId) } },
    ),
  );
  const a = data.find((x) => x.CodigoBarra === barras);
  expect(a, `falta el artículo ${barras}`).toBeTruthy();
  return {
    stock: Number(a!.Stock),
    reservadas: Number(a!.CantidadReservada),
    disponible: Number(a!.Disponible),
  };
}

/** Stock, reservadas y disponible de las galletitas, por la API del POS del proveedor. */
const stockDeLasGalletitas = () => stockDeArticulo(GALLETITAS.barras);

/** El detalle del pedido para la tienda, por la API. */
async function detalleDelPedido(id: number): Promise<PedidoDeLaTienda> {
  return jsonOk<PedidoDeLaTienda>(await tienda.request.get(`/api/marketplace/pedidos?Id=${id}`));
}

/** Cancela, con la sesión de la tienda, todos los pedidos que sigan en revisión o pendientes. */
async function cancelarPedidosAbiertos(): Promise<number> {
  const { data } = await jsonOk<{ data: { id: number }[] }>(
    await tienda.request.get("/api/marketplace/pedidos?estado=EN_REVISION,PENDIENTE&limit=100"),
  );
  for (const p of data) {
    const r = await tienda.request.patch("/api/marketplace/pedidos", {
      data: { id: p.id, accion: "CANCELAR" },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
  return data.length;
}

/** Sin pedidos abiertos de la tienda y con "Revisar todos los pedidos" apagado (por la API). */
async function restaurarEntornoDePedidos() {
  await cancelarPedidosAbiertos();
  if ((await perfilDelProveedor()).revisarTodosLosPedidos) {
    const r = await proveedor.request.patch("/api/portal-proveedor/perfil", {
      data: { revisarTodosLosPedidos: false },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
}

/**
 * Prende o apaga "Revisar todos los pedidos" desde el perfil comercial del proveedor
 * (la sección "Pedidos" y el botón "Guardar") y verifica que quedó guardado.
 */
async function fijarRevisarTodos(activo: boolean) {
  await proveedor.goto("/portal-proveedor/perfil");
  const interruptor = proveedor.getByRole("switch", { name: "Revisar todos los pedidos" });
  await expect(interruptor).toBeVisible({ timeout: 30000 });
  if ((await interruptor.isChecked()) !== activo) {
    await interruptor.click();
    const guardado = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/perfil");
    await proveedor.getByRole("button", { name: "Guardar", exact: true }).click();
    const r = await guardado;
    expect(r.status(), await r.text()).toBe(200);
    await expect(interruptor).toBeChecked({ checked: activo });
  }
  expect((await perfilDelProveedor()).revisarTodosLosPedidos).toBe(activo);
}

/** Vacía el carrito de la tienda (vive en su navegador: puede venir con restos). */
async function vaciarCarrito() {
  await tienda.goto("/compras/marketplace/carrito");
  const vacio = tienda.getByText("Tu carrito está vacío");
  await expect(
    vacio.or(tienda.getByRole("button", { name: /^Vaciar el carrito de/ }).first()),
  ).toBeVisible({ timeout: 30000 });
  for (let i = 0; i < 5; i++) {
    const vaciar = tienda.getByRole("button", { name: /^Vaciar el carrito de/ }).first();
    if (!(await vaciar.count())) break;
    await vaciar.click();
    await tienda.waitForTimeout(300);
  }
  await expect(vacio).toBeVisible({ timeout: 15000 });
}

/** Desde el catálogo, la tienda busca las galletitas, pone la cantidad y toca "Agregar". */
async function agregarGalletitasAlCarrito(cantidad: number) {
  await buscarEnCatalogo(tienda, GALLETITAS.descripcion);
  const tarjeta = tarjetas(tienda, GALLETITAS.descripcion);
  await expect(tarjeta).toHaveCount(1, { timeout: 30000 });
  await tarjeta.getByLabel(`Cantidad de ${GALLETITAS.descripcion}`).fill(String(cantidad));
  await tarjeta
    .getByRole("button", { name: `Agregar ${GALLETITAS.descripcion} al carrito` })
    .click();
  await expect(tienda.getByText("Agregado al carrito").first()).toBeVisible({ timeout: 15000 });
  await expect(tarjeta.getByTestId("en-carrito")).toContainText(`En tu carrito: ${cantidad}`);
}

/** En la pantalla del carrito, espera la validación y envía el pedido; devuelve el pedido creado. */
async function enviarPedidoDelCarrito(): Promise<PedidoEnviado> {
  const enviar = tienda.getByRole("button", { name: "Enviar pedido" });
  await expect(enviar).toBeEnabled({ timeout: 30000 });
  const post = esperarMetodo(tienda, "POST", "/api/marketplace/pedidos");
  await enviar.click();
  const { pedido } = await jsonOk<{ pedido: PedidoEnviado }>(await post);
  expect(pedido.numeroTexto).toMatch(/^PED-\d{6}$/);
  await tienda.waitForURL(`**/compras/marketplace/pedidos/${pedido.id}`, { timeout: 30000 });
  await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
    timeout: 30000,
  });
  return pedido;
}

/** Agrega las galletitas al carrito y envía el pedido (el carrito arranca vacío). */
async function pedirGalletitas(cantidad: number): Promise<PedidoEnviado> {
  await vaciarCarrito();
  await agregarGalletitasAlCarrito(cantidad);
  await tienda.goto("/compras/marketplace/carrito");
  const seccion = tienda.getByRole("region", { name: `Carrito de ${NOMBRE_PROVEEDOR}` });
  await expect(seccion).toContainText(GALLETITAS.descripcion, { timeout: 30000 });
  return enviarPedidoDelCarrito();
}

/** La celda de una columna del renglón de las galletitas en el detalle de un pedido. */
const celdaDelRenglon = (p: Page, columna: number) =>
  p
    .getByRole("row")
    .filter({ hasText: GALLETITAS.descripcion })
    .first()
    .getByRole("cell")
    .nth(columna);

/**
 * Abre la bandeja del proveedor en esa pestaña, busca el pedido por su número y devuelve
 * su fila. No depende de cuántos pedidos haya de otras corridas.
 */
async function filaEnLaBandeja(
  pestana: "En revisión" | "Pendientes" | "Facturados" | "Rechazados" | "Cancelados",
  numeroTexto: string,
) {
  await proveedor.goto("/portal-proveedor/pedidos");
  const tab = proveedor.getByRole("tab", { name: new RegExp(`^${pestana}`) });
  await expect(tab).toBeVisible({ timeout: 30000 });
  // Con el servidor de desarrollo lento, un clic antes de hidratar la pantalla se pierde: se reintenta.
  await expect(async () => {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 3000 });
  }).toPass({ timeout: 30000 });
  const buscador = proveedor
    .getByPlaceholder(/Buscar por número/)
    .filter({ visible: true })
    .first();
  await expect(buscador).toBeVisible({ timeout: 30000 });
  const respuesta = esperarGet(proveedor, "/api/portal-proveedor/pedidos", numeroTexto);
  await buscador.fill(numeroTexto);
  await respuesta;
  const f = fila(proveedor, numeroTexto);
  await expect(f).toBeVisible({ timeout: 30000 });
  return f;
}

/** Desde la fila de la bandeja, abre el detalle del pedido. */
async function abrirDetalleDelProveedor(f: ReturnType<typeof fila>, pedido: PedidoEnviado) {
  await f.getByRole("button", { name: `Ver pedido ${pedido.numeroTexto}` }).click();
  await proveedor.waitForURL(`**/portal-proveedor/pedidos/${pedido.id}`, { timeout: 30000 });
  await expect(proveedor.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
    timeout: 30000,
  });
}

// ── Helpers del pedido a la venta (SPEC-PROV-006, D20) ───────────────────────

/** Stock de los dos artículos antes de facturar (después de completarlo si faltaba), para dejarlo igual. */
let stockAntesDeFacturar: { galletitas: number; alfajor: number } | null = null;
/** Si la fase abrió la caja del proveedor (si ya estaba abierta no se cierra). */
let cajaAbiertaPorLaFase = false;
/** Si la fase cambió los días de vigencia de la reserva del perfil, el valor con el que estaba. */
let diasVigenciaOriginal: number | null = null;
/** Pedido facturado en 14.20 y pedido con la reserva vencida en 14.21. */
let pedidoFacturado: PedidoEnviado | null = null;
let pedidoReservaVencida: PedidoEnviado | null = null;

/** "dd/MM" en hora Argentina, como lo muestra el portal. */
const diaMes = (fecha: Date) =>
  fecha.toLocaleDateString("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
  });
const DIA_MS = 24 * 60 * 60 * 1000;
/** Días de vigencia de la reserva que usa la fase (el valor por defecto del perfil). */
const DIAS_VIGENCIA = 3;

/** Deja el stock del artículo en ese valor (en el depósito de pedidos del proveedor), por la API. */
async function fijarStock(barras: string, stock: number) {
  const { data } = await jsonOk<{ data: { Id: number; CodigoBarra: string }[] }>(
    await proveedor.request.get(`/api/productos?q=${encodeURIComponent(barras)}&limit=20`),
  );
  const articulo = data.find((a) => a.CodigoBarra === barras);
  expect(articulo, `falta el artículo ${barras}`).toBeTruthy();
  await jsonOk(
    await proveedor.request.patch("/api/productos", {
      headers: { "x-sucursal-id": String(depositoPedidosId) },
      data: { Id: articulo!.Id, Stock: stock },
    }),
  );
}

/** Deja el stock de los dos artículos como estaba antes de facturar. */
async function restaurarStockDeLaVenta() {
  if (!stockAntesDeFacturar) return;
  await fijarStock(GALLETITAS.barras, stockAntesDeFacturar.galletitas);
  await fijarStock(ALFAJOR.barras, stockAntesDeFacturar.alfajor);
}

const cajaCerradaDelProveedor = () =>
  proveedor.getByText(/^(La|Tu) caja está cerrada$/);
const botonCerrarCajaDelProveedor = () =>
  proveedor.getByRole("button", { name: "Cerrar Caja", exact: true });

/** Va a /caja del proveedor y espera a saber si está abierta o cerrada. */
async function irALaCajaDelProveedor(): Promise<"abierta" | "cerrada"> {
  await proveedor.goto("/caja");
  await expect(cajaCerradaDelProveedor().or(botonCerrarCajaDelProveedor())).toBeVisible({
    timeout: 60000,
  });
  return (await cajaCerradaDelProveedor().isVisible()) ? "cerrada" : "abierta";
}

/** Abre la caja del proveedor (la de su sucursal activa) si estaba cerrada. */
async function asegurarCajaAbiertaDelProveedor() {
  if ((await irALaCajaDelProveedor()) === "abierta") return;
  const abrir = /^Abrir (Caja|mi caja)$/;
  await proveedor.getByRole("button", { name: abrir }).first().click();
  const modal = proveedor.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: abrir })).toBeVisible();
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  await modal.getByRole("button", { name: abrir }).click();
  await expect(botonCerrarCajaDelProveedor()).toBeVisible({ timeout: 30000 });
  cajaAbiertaPorLaFase = true;
}

/** Cierra la caja del proveedor si la abrió la fase (el comercio queda sin caja abierta, como estaba). */
async function cerrarCajaSiLaAbrioLaFase() {
  if (!cajaAbiertaPorLaFase) return;
  if ((await irALaCajaDelProveedor()) === "abierta") {
    await botonCerrarCajaDelProveedor().click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Cierre de Caja")).toBeVisible({ timeout: 15000 });
    // Se cuenta lo que el Arqueo espera (apertura + efectivo cobrado): el cierre queda sin diferencia
    const arqueo = await proveedor
      .locator("div")
      .filter({ hasText: /^Efectivo esperado\s*\$[\d.,]+$/ })
      .first()
      .innerText();
    const esperado = Number(arqueo.replace(/[^\d,]/g, "").replace(",", "."));
    await modal
      .getByLabel("Efectivo contado en la caja")
      .fill(Number.isFinite(esperado) ? esperado.toFixed(2) : "5000");
    // Si no se pudo leer y lo contado no coincide, el cierre exige el motivo
    const motivo = modal.getByLabel("Motivo de la diferencia");
    await proveedor.waitForTimeout(500);
    if (await motivo.isVisible()) await motivo.fill("Cierre de prueba E2E");
    await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
    await expect(proveedor.getByText("La caja se cerró exitosamente").first()).toBeVisible({
      timeout: 30000,
    });
    await expect(cajaCerradaDelProveedor()).toBeVisible({ timeout: 30000 });
  }
  cajaAbiertaPorLaFase = false;
}

/** Fila de un artículo en la tabla de la venta del POS (hay una copia para móvil, oculta). */
const filaDelPos = (descripcion: string) =>
  proveedor.getByRole("row").filter({ hasText: descripcion }).filter({ visible: true }).first();

/** Un pedido del proveedor por la API (`GET /api/portal-proveedor/pedidos?Id=`). */
async function pedidoDelProveedor(id: number) {
  return jsonOk<{
    estado: string;
    condicionPago: "CTA_CTE" | "CONTRA_ENTREGA" | "ANTICIPADO";
    reserva: { venceEn: string | null; vencida: boolean };
    venta: {
      comprobanteId: number;
      numero: string;
      tipo: string;
      total: number;
      link: string | null;
    } | null;
    renglones: {
      descripcion: string;
      cantidad: number;
      reservada: number;
      cantidadFacturada: number;
      agregadoAlFacturar: boolean;
    }[];
  }>(await proveedor.request.get(`/api/portal-proveedor/pedidos?Id=${id}`));
}

/**
 * Hace vencer la reserva de UN pedido (el de la fase): le pone `ReservaVenceEn` en el pasado
 * directamente en la base. No hay otra forma de que venza sin esperar los días del perfil.
 * Solo toca ese pedido, por su Id y solo si sigue `PENDIENTE`.
 */
async function vencerLaReservaDelPedido(pedidoId: number, venceEn: Date) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { PrismaClient } = await import("../../prisma/generated/prisma/index.js");
  const prisma = new PrismaClient();
  try {
    const { count } = await prisma.pedidoB2B.updateMany({
      where: { Id: BigInt(pedidoId), Estado: "PENDIENTE", ReservaVencida: false },
      data: { ReservaVenceEn: venceEn },
    });
    expect(count, "el pedido tiene que estar Pendiente con la reserva vigente").toBe(1);
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Corre la tarea diaria de reservas (`GET /api/cron/reservas-pedidos`) con el `CRON_SECRET` del
 * `.env` (nunca se imprime). Recorre todos los comercios de la base: libera cualquier reserva
 * vencida, no solo la del pedido de la fase.
 */
async function correrTareaDeReservas() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const secreto = process.env.CRON_SECRET;
  const r = await proveedor.request.get("/api/cron/reservas-pedidos", {
    headers: secreto ? { Authorization: `Bearer ${secreto}` } : {},
    timeout: 120_000,
  });
  return jsonOk<{
    liberadas: number;
    avisosVencenHoy: number;
    avisosFactura: number;
    errores: unknown[];
  }>(r);
}

// ── Helpers del reparto y la fecha de entrega (SPEC-PROV-007, D15) ───────────

const URL_ZONAS = "/api/portal-proveedor/reparto/zonas";
const URL_CONFIGURACION = "/api/portal-proveedor/reparto/configuracion";
/** La zona que crea la fase: nombre fijo, para poder limpiarla aunque una corrida haya quedado cortada. */
const ZONA_E2E = "E2E Zona";
/** Corte que usa la fase: el último minuto del día, así "antes del corte" vale casi todo el día. */
const CORTE_E2E = "23:59";
const PREPARACION_E2E = 1;
const DIAS_REPARTO_E2E = [1, 2, 3, 4, 5, 6, 7];
const NOMBRES_DIA_E2E = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

type FechaSinRepartoApi = { fecha: string; motivo: string | null };
type ConfiguracionReparto = {
  horarioCorte: string | null;
  diasPreparacion: number;
  diasEntregaFueraZona: number | null;
  fechasSinReparto: FechaSinRepartoApi[];
};
type ZonaApi = {
  id: number;
  nombre: string;
  diasReparto: number[];
  localidades: { id: number; nombre: string; departamento: string; provincia: string }[];
  cantidadLocalidades: number;
  estaEliminado: boolean;
};
/** `entrega` de un pedido, como la devuelven las rutas de pedidos de los dos lados (`src/lib/pedidos/entrega.ts`). */
type EntregaApi = {
  fecha: string | null;
  zonaId: number | null;
  zonaNombre: string | null;
  texto: string | null;
};

/** Lo que la fase necesita saber de la entrega de la tienda E2E (se lee por Prisma, una vez). */
let entregaTienda: {
  proveedorTenantId: number;
  localidadId: number;
  localidad: string;
  /** "Departamento, Provincia", como lo muestra el buscador de localidades. */
  detalle: string;
  /** Nombre del depósito de pedidos del proveedor: el lugar donde se retira. */
  deposito: string;
} | null = null;
/** Lo que había antes de la fase, para restaurarlo (null = ya restaurado o sin empezar). */
let repartoOriginal: { configuracion: ConfiguracionReparto; permiteRetiro: boolean } | null = null;
let zonaE2E: ZonaApi | null = null;
let pedidoConZona: PedidoEnviado | null = null;
let pedidoParaRetirar: PedidoEnviado | null = null;

type PrismaE2E = InstanceType<
  (typeof import("../../prisma/generated/prisma/index.js"))["PrismaClient"]
>;

/** Abre un cliente de Prisma con el `.env` (como `vencerLaReservaDelPedido`) y lo cierra al terminar. */
async function conPrisma<T>(fn: (prisma: PrismaE2E) => Promise<T>): Promise<T> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { PrismaClient } = await import("../../prisma/generated/prisma/index.js");
  const prisma = new PrismaClient();
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * La localidad que usa la fecha de la tienda E2E (D3): la de la sucursal de entrega del vínculo si
 * la tiene; si no, la del cliente en el proveedor. Más el comercio del proveedor y su depósito.
 */
async function leerEntregaDeLaTienda() {
  return conPrisma(async (prisma) => {
    const vinculo = await prisma.vinculoComercial.findFirst({
      where: {
        Estado: "APROBADO",
        ProveedorTenant: { Nombre: E2E_PROVEEDOR.tenantName },
        TiendaTenant: { Nombre: E2E_TENANT.tenantName },
      },
      select: {
        ProveedorTenantId: true,
        SucursalEntrega: { select: { Localidad: { select: SELECT_LOCALIDAD } } },
        PersonaCliente: { select: { Persona: { select: { Localidad: { select: SELECT_LOCALIDAD } } } } },
      },
    });
    expect(vinculo, "tiene que haber un vínculo aprobado entre la tienda y el proveedor E2E").not.toBeNull();
    const localidad =
      vinculo!.SucursalEntrega.Localidad ?? vinculo!.PersonaCliente?.Persona.Localidad ?? null;
    expect(localidad, "la tienda E2E necesita una localidad (la de la sucursal o la del cliente)").not.toBeNull();

    const perfil = await prisma.perfilProveedor.findFirst({
      where: { TenantId: vinculo!.ProveedorTenantId },
      select: { DepositoPedidos: { select: { Nombre: true } } },
    });
    expect(perfil, "el proveedor E2E necesita su perfil comercial").not.toBeNull();
    return {
      proveedorTenantId: Number(vinculo!.ProveedorTenantId),
      localidadId: Number(localidad!.Id),
      localidad: localidad!.Descripcion,
      detalle: `${localidad!.Departamento.Descripcion}, ${localidad!.Departamento.Provincia.Descripcion}`,
      deposito: perfil!.DepositoPedidos.Nombre,
    };
  });
}

const SELECT_LOCALIDAD = {
  Id: true,
  Descripcion: true,
  Departamento: {
    select: { Descripcion: true, Provincia: { select: { Descripcion: true } } },
  },
} as const;

/**
 * Quita la zona de los pedidos que la guardaron, solo del proveedor E2E y solo de esa zona. Un pedido
 * con zona la protege del borrado definitivo (clave foránea `Restrict`): los pedidos de la fase están
 * cancelados y se les deja la fecha estimada pero sin zona, para poder borrarla del todo.
 */
async function soltarLaZonaDeLosPedidos(zonaId: number): Promise<number> {
  return conPrisma(async (prisma) => {
    const { count } = await prisma.pedidoB2B.updateMany({
      where: { ProveedorTenantId: BigInt(entregaTienda!.proveedorTenantId), ZonaRepartoId: BigInt(zonaId) },
      data: { ZonaRepartoId: null },
    });
    return count;
  });
}

async function leerConfiguracionReparto(): Promise<ConfiguracionReparto & { hayZonas: boolean; tienePerfil: boolean }> {
  return jsonOk(await proveedor.request.get(URL_CONFIGURACION));
}

/** Las zonas "E2E Zona" del proveedor, activas o no (de esta corrida o de una cortada). */
async function zonasDeLaFase(): Promise<ZonaApi[]> {
  const { data } = await jsonOk<{ data: ZonaApi[] }>(
    await proveedor.request.get(
      `${URL_ZONAS}?q=${encodeURIComponent(ZONA_E2E)}&incluirInactivos=true&limit=100`,
    ),
  );
  return data.filter((z) => z.nombre === ZONA_E2E);
}

/** Desactiva y borra de verdad las zonas de la fase (por la API; los pedidos las sueltan antes). */
async function borrarZonasDeLaFase() {
  for (const z of await zonasDeLaFase()) {
    if (!z.estaEliminado) {
      const baja = await proveedor.request.delete(`${URL_ZONAS}?Id=${z.id}`);
      expect(baja.status(), await baja.text()).toBe(200);
    }
    await soltarLaZonaDeLosPedidos(z.id);
    const borrado = await proveedor.request.delete(`${URL_ZONAS}?Id=${z.id}&permanente=true`);
    expect(borrado.status(), await borrado.text()).toBe(200);
  }
}

async function leerPermiteRetiro(): Promise<boolean> {
  const { perfil } = await jsonOk<{ perfil: { permiteRetiro: boolean } }>(
    await proveedor.request.get("/api/portal-proveedor/perfil"),
  );
  return perfil.permiteRetiro;
}

async function fijarPermiteRetiro(permiteRetiro: boolean) {
  const r = await proveedor.request.patch("/api/portal-proveedor/perfil", { data: { permiteRetiro } });
  expect(r.status(), await r.text()).toBe(200);
}

/** Deja la configuración de reparto y el retiro como estaban antes de la fase. */
async function restaurarConfiguracionDeReparto() {
  if (!repartoOriginal) return;
  const { configuracion, permiteRetiro } = repartoOriginal;
  const r = await proveedor.request.put(URL_CONFIGURACION, { data: configuracion });
  expect(r.status(), await r.text()).toBe(200);
  if ((await leerPermiteRetiro()) !== permiteRetiro) await fijarPermiteRetiro(permiteRetiro);
  repartoOriginal = null;
}

/** Zonas, configuración y retiro como estaban (red de seguridad del `afterAll` y paso de limpieza). */
async function restaurarReparto() {
  if (entregaTienda) await borrarZonasDeLaFase();
  await restaurarConfiguracionDeReparto();
}

/** El cálculo de la fecha con lo que la fase cargó (la misma función que usa el servidor). */
function calcularEsperado(ahora: Date, formaEntrega: FormaEntrega): ResultadoFechaEntrega {
  expect(entregaTienda && zonaE2E, "la zona de la fase tiene que estar creada").toBeTruthy();
  return calcularFechaEntrega({
    ahora,
    localidadId: entregaTienda!.localidadId,
    formaEntrega,
    zonas: [
      {
        id: zonaE2E!.id,
        nombre: ZONA_E2E,
        diasReparto: DIAS_REPARTO_E2E,
        localidadIds: [entregaTienda!.localidadId],
      },
    ],
    perfil: { horarioCorte: CORTE_E2E, diasPreparacion: PREPARACION_E2E, diasEntregaFueraZona: null },
    fechasSinReparto: [],
  });
}

/**
 * Lo que puede haber calculado el servidor entre `desde` y ahora. Casi siempre es un solo valor; si la
 * corrida cruza la medianoche o el corte hay dos, y cualquiera de los dos es correcto.
 */
function esperados<T>(desde: Date, formaEntrega: FormaEntrega, f: (r: ResultadoFechaEntrega) => T): T[] {
  return [...new Set([desde, new Date()].map((ahora) => f(calcularEsperado(ahora, formaEntrega))))];
}

/** El pedido de la tienda con su `entrega` (`GET /api/marketplace/pedidos?Id=`). */
const entregaDelPedidoTienda = async (id: number) =>
  (await jsonOk<{ entrega: EntregaApi }>(await tienda.request.get(`/api/marketplace/pedidos?Id=${id}`)))
    .entrega;

/** El pedido del proveedor con su `entrega` (`GET /api/portal-proveedor/pedidos?Id=`). */
const entregaDelPedidoProveedor = async (id: number) =>
  (await jsonOk<{ entrega: EntregaApi }>(await proveedor.request.get(`/api/portal-proveedor/pedidos?Id=${id}`)))
    .entrega;

/** El carrito de la tienda con las galletitas listo en la pantalla del carrito (parte vacío). */
async function armarCarritoDeGalletitas() {
  await vaciarCarrito();
  await agregarGalletitasAlCarrito(1);
  await tienda.goto("/compras/marketplace/carrito");
  const seccion = tienda.getByRole("region", { name: `Carrito de ${NOMBRE_PROVEEDOR}` });
  await expect(seccion).toContainText(GALLETITAS.descripcion, { timeout: 30000 });
  return seccion;
}

// ── Helpers de las entregas y la hoja de carga (SPEC-PROV-008, D23) ──────────

const URL_ENTREGAS = "/api/portal-proveedor/entregas";
const URL_CARGAS = `${URL_ENTREGAS}/cargas`;
const URL_PARADAS = `${URL_ENTREGAS}/paradas`;
const URL_LOCAL = `${URL_ENTREGAS}/local`;
const URL_PEDIDOS_PROVEEDOR = "/api/portal-proveedor/pedidos";
const URL_CTA_CTE = "/api/CtaCteCliente";
/** Valores de `TIPO_COMPROBANTE_VENTA` y `TIPO_PAGO` (src/lib/constants/comprobantes.ts). */
const FACTURA_B = 2;
const PAGO_EFECTIVO = 1;
const PAGO_CUENTA_CORRIENTE = 4;
/** El pedido de la fase paga contra entrega: el cliente de la tienda no tiene la cuenta corriente activada. */
const CONDICION_E2E = "CONTRA_ENTREGA";
const VEHICULO_E2E = "Camioneta E2E";
const CHOFER_E2E = "Chofer E2E";
const MOTIVO_LIMPIEZA = "Limpieza E2E";

/** `$12.400` o `$12.400,50`, como `formatearPesos()` de las pantallas. */
function pesos(valor: number): string {
  const centavos = Math.round(Math.abs(valor) * 100);
  const enteros = Math.floor(centavos / 100);
  const resto = centavos % 100;
  const miles = String(enteros).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${valor < 0 && centavos > 0 ? "-" : ""}$${miles}${resto ? `,${String(resto).padStart(2, "0")}` : ""}`;
}

const redondear2 = (n: number) => Math.round(n * 100) / 100;

type EstadoPagoApi = { estado: "PAGADA" | "PARCIAL" | "PENDIENTE"; pendiente: number };

/** Lo que usan los pasos del detalle de un pedido del proveedor (`GET /api/portal-proveedor/pedidos?Id=`). */
type PedidoEntregaApi = {
  id: number;
  estado: string;
  condicionPago: string;
  venta: { comprobanteId: number; total: number; pago: EstadoPagoApi | null } | null;
  lineaDeTiempo: { accion: string; texto: string; detalle: string | null }[];
};

/** El detalle de un pedido para la tienda (`GET /api/marketplace/pedidos?Id=`): estado y estado de pago. */
type PedidoTiendaEntregaApi = {
  estado: string;
  estadoTexto: string;
  factura: { total: number; pago: EstadoPagoApi | null } | null;
  lineaDeTiempo: { accion: string; texto: string; detalle: string | null }[];
};

type ParadaApi = {
  paradaId: number;
  orden: number;
  pedido: { id: number; numero: string };
  resultado: "PENDIENTE" | "ENTREGADO" | "ENTREGADO_PARCIAL" | "NO_ENTREGADO";
  condicionPago: string;
  montoACobrar: number;
  renglones: { detalleId: number; descripcion: string; cantidadFacturada: number }[];
};

type DetalleCargaApi = {
  carga: { id: number; numero: number; estado: "ARMADO" | "EN_CURSO" | "CERRADO" };
  totalPorArticulo: { descripcion: string; cantidad: number; unidad: string }[];
  paradas: ParadaApi[];
};

type FilaParaEntregarApi = {
  pedidoId: number;
  numero: string;
  estado: string;
  condicionPago: string;
  montoACobrar: number;
};

/** Lo que responden `PATCH …/paradas` y `POST …/local`. */
type ResultadoEntregaApi = {
  paradaId: number | null;
  pedidoId: number;
  estadoPedido: string;
  notaCredito: { id: number; numero: number; total: number; esDevolucion: boolean } | null;
  cobro: { aplicado: number; excedente: number } | null;
  pendientes: unknown[];
  bajas: number;
  cargaCerrada: boolean;
};

type CtaCteApi = {
  resumen: { saldo: number; vencido: number };
  facturasPendientes: { id: number; pendiente: number }[];
};

/** Lo que había antes de las entregas, para dejar todo como estaba (null = sin empezar o ya restaurado). */
let entregasOriginales: {
  stock: { galletitas: number; alfajor: number };
  permiteRetiro: boolean;
  aceptaContraEntrega: boolean;
} | null = null;
/** La persona cliente del proveedor que representa a la tienda E2E (el vínculo la guarda). */
let clienteDeLaTiendaId: number | null = null;

/** Id del cliente de la tienda E2E en el proveedor, del vínculo aprobado (lectura por Prisma). */
async function clienteDeLaTienda(): Promise<number> {
  if (clienteDeLaTiendaId !== null) return clienteDeLaTiendaId;
  const id = await conPrisma(async (prisma) => {
    const vinculo = await prisma.vinculoComercial.findFirst({
      where: {
        Estado: "APROBADO",
        ProveedorTenant: { Nombre: E2E_PROVEEDOR.tenantName },
        TiendaTenant: { Nombre: E2E_TENANT.tenantName },
      },
      select: { PersonaClienteId: true },
    });
    return vinculo?.PersonaClienteId ?? null;
  });
  expect(id, "el vínculo aprobado tiene que tener su cliente en el proveedor").not.toBeNull();
  clienteDeLaTiendaId = Number(id);
  return clienteDeLaTiendaId;
}

async function leerPerfilEntregas() {
  const { perfil } = await jsonOk<{
    perfil: { depositoPedidosId: number | null; permiteRetiro: boolean; aceptaContraEntrega: boolean };
  }>(await proveedor.request.get("/api/portal-proveedor/perfil"));
  if (depositoPedidosId === null) depositoPedidosId = perfil.depositoPedidosId;
  return perfil;
}

/** Header de la sucursal activa: las operaciones de caja y stock son del depósito de pedidos. */
const headerDeposito = () => ({ "x-sucursal-id": String(depositoPedidosId) });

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

/** Artículo del POS del proveedor (id, código, IVA y costo) por su código de barras. */
async function articuloDelPos(barras: string) {
  const { data } = await jsonOk<{
    data: {
      Id: number;
      Codigo: number;
      CodigoBarra: string;
      Descripcion: string;
      Iva: { Porcentaje: number | string } | null;
      PrecioCosto: number;
    }[];
  }>(
    await proveedor.request.get(`/api/ventas/productos?q=${encodeURIComponent(barras)}&limit=5`, {
      headers: headerDeposito(),
    }),
  );
  const a = data.find((x) => x.CodigoBarra === barras);
  expect(a, `falta el artículo ${barras}`).toBeTruthy();
  return {
    id: a!.Id,
    codigo: String(a!.Codigo),
    descripcion: a!.Descripcion,
    iva: Number(a!.Iva?.Porcentaje ?? 0),
    costo: Number(a!.PrecioCosto ?? 0),
  };
}

/**
 * La tienda E2E envía un pedido por la misma API que usa su carrito (valida el carrito y manda lo que
 * el servidor ofrece): contra entrega, con reparto o retiro. Tiene que quedar Pendiente (con reserva).
 */
async function enviarPedidoDeLaTienda(
  lineas: { barras: string; cantidad: number }[],
  formaEntrega: "REPARTO" | "RETIRO",
): Promise<PedidoEnviado> {
  entregaTienda ??= await leerEntregaDeLaTienda();
  const renglones = [];
  for (const l of lineas) {
    renglones.push({ articuloId: (await articuloDelPos(l.barras)).id, cantidad: l.cantidad });
  }
  const proveedorId = entregaTienda.proveedorTenantId;
  const validado = await jsonOk<{
    puedeEnviar: boolean;
    motivoNoEnviar: string | null;
    condicionesPago: string[];
    sucursalEntregaId: number | null;
    ofreceRetiro: boolean;
  }>(await tienda.request.post("/api/marketplace/carrito/validar", { data: { proveedorId, renglones, formaEntrega } }));
  expect(validado.puedeEnviar, `el carrito no se puede enviar: ${validado.motivoNoEnviar}`).toBe(true);
  expect(validado.condicionesPago, "el proveedor tiene que aceptar contra entrega").toContain(CONDICION_E2E);
  expect(validado.sucursalEntregaId, "la tienda necesita su sucursal de entrega").not.toBeNull();
  if (formaEntrega === "RETIRO") expect(validado.ofreceRetiro, "el proveedor tiene que ofrecer retiro").toBe(true);

  const { pedido } = await jsonOk<{ pedido: PedidoEnviado }>(
    await tienda.request.post("/api/marketplace/pedidos", {
      data: {
        proveedorId,
        renglones,
        condicionPago: CONDICION_E2E,
        sucursalEntregaId: validado.sucursalEntregaId,
        formaEntrega,
      },
    }),
  );
  expect(pedido.numeroTexto).toMatch(/^PED-\d{6}$/);
  expect(pedido.estado, `el pedido ${pedido.numeroTexto} tiene que quedar Pendiente (con reserva)`).toBe("PENDIENTE");
  return pedido;
}

/**
 * El proveedor factura el pedido con el mismo camino que el POS en modo pedido: lee lo que el POS
 * precarga (`?paraVenta=true`), manda la venta con `pedidoB2BId` desde el depósito del pedido, con la
 * condición del pedido (cuenta corriente por el total) y, si quiere, artículos agregados al facturar.
 */
async function facturarPedidoDelProveedor(
  pedido: PedidoEnviado,
  agregados: { barras: string; cantidad: number; precio: number }[] = [],
) {
  await leerPerfilEntregas();
  const datos = await jsonOk<{
    pedido: { facturable: boolean; condicionPago: string };
    cliente: { id: number };
    deposito: { id: number };
    renglones: { articuloId: number; cantidadPedida: number; precioUnitario: number }[];
  }>(await proveedor.request.get(`${URL_PEDIDOS_PROVEEDOR}?Id=${pedido.id}&paraVenta=true`));
  expect(datos.pedido.facturable, `${pedido.numeroTexto} tiene que estar para facturar`).toBe(true);
  expect(datos.pedido.condicionPago).toBe(CONDICION_E2E);
  expect(datos.deposito.id).toBe(depositoPedidosId);
  clienteDeLaTiendaId = datos.cliente.id;

  const porArticulo = new Map<number, Awaited<ReturnType<typeof articuloDelPos>>>();
  for (const a of ARTICULOS_PUB) {
    const dato = await articuloDelPos(a.barras);
    porArticulo.set(dato.id, dato);
  }
  const lineas = [
    ...datos.renglones.map((r) => ({ articuloId: r.articuloId, cantidad: r.cantidadPedida, precio: r.precioUnitario })),
    ...(await Promise.all(
      agregados.map(async (a) => ({
        articuloId: (await articuloDelPos(a.barras)).id,
        cantidad: a.cantidad,
        precio: a.precio,
      })),
    )),
  ];
  const detalles = lineas.map((l) => {
    const dato = porArticulo.get(l.articuloId);
    expect(dato, `falta el artículo ${l.articuloId}`).toBeTruthy();
    return {
      articuloId: l.articuloId,
      codigo: dato!.codigo,
      descripcion: dato!.descripcion,
      cantidad: l.cantidad,
      precio: l.precio,
      iva: dato!.iva,
      subtotal: redondear2(l.precio * l.cantidad),
      costo: dato!.costo,
    };
  });
  const total = redondear2(detalles.reduce((acc, d) => acc + d.subtotal, 0));

  const venta = await jsonOk<{
    comprobante: { id: number; total: number; fiscal?: { estadoVisible: string } };
    pedidoB2B: { id: number };
  }>(
    await proveedor.request.post("/api/comprobantes", {
      headers: headerDeposito(),
      data: {
        tipoComprobante: FACTURA_B,
        clienteId: datos.cliente.id,
        detalles,
        formasPago: [{ tipoPago: PAGO_CUENTA_CORRIENTE, monto: total }],
        descuento: 0,
        fecha: new Date().toISOString(),
        pedidoB2BId: pedido.id,
      },
    }),
  );
  expect(venta.pedidoB2B.id).toBe(pedido.id);
  expect(venta.comprobante.total).toBeCloseTo(total, 2);
  expect(venta.comprobante.fiscal?.estadoVisible).toBe("No aplica");
  return { comprobanteId: venta.comprobante.id, total };
}

const pedidoParaEntregas = async (id: number) =>
  jsonOk<PedidoEntregaApi>(await proveedor.request.get(`${URL_PEDIDOS_PROVEEDOR}?Id=${id}`));

const pedidoDeLaTiendaParaEntregas = async (id: number) =>
  jsonOk<PedidoTiendaEntregaApi>(await tienda.request.get(`/api/marketplace/pedidos?Id=${id}`));

const detalleDeLaCarga = async (id: number) =>
  jsonOk<DetalleCargaApi>(await proveedor.request.get(`${URL_CARGAS}?Id=${id}`));

/** La cuenta corriente de la tienda en el proveedor (saldo, vencido y facturas con algo pendiente). */
async function leerCtaCteDeLaTienda(): Promise<CtaCteApi> {
  return jsonOk<CtaCteApi>(
    await proveedor.request.get(`${URL_CTA_CTE}?clienteId=${await clienteDeLaTienda()}`),
  );
}

/**
 * Cobra por la API real de cuenta corriente (recibo en la caja abierta del depósito) lo que debe la
 * tienda, factura por factura: un contra entrega que se entregó sin cobrar vence ese día, y a la corrida
 * siguiente esa deuda vencida desviaría los pedidos a revisión (D7 de la spec 5).
 */
async function cobrarLoQueDebeLaTienda(facturaIds?: number[]): Promise<number> {
  const clienteId = await clienteDeLaTienda();
  const { facturasPendientes } = await leerCtaCteDeLaTienda();
  let cobradas = 0;
  for (const f of facturasPendientes) {
    if (f.pendiente <= 0 || (facturaIds && !facturaIds.includes(f.id))) continue;
    const r = await proveedor.request.post(URL_CTA_CTE, {
      headers: headerDeposito(),
      data: {
        clienteId,
        monto: f.pendiente,
        formasPago: [{ tipoPago: PAGO_EFECTIVO, monto: f.pendiente }],
        facturaImputadaId: f.id,
      },
    });
    expect(r.ok(), `cobro de la factura ${f.id}: ${r.status()} ${await r.text()}`).toBe(true);
    cobradas++;
  }
  return cobradas;
}

/**
 * Cierra las cargas abiertas de corridas anteriores: una armada sale y a las paradas pendientes de una en
 * curso se las marca "No entregado" (sin cobro ni NC), con lo que la carga se cierra sola y los pedidos
 * vuelven a "Para entregar".
 */
async function cerrarCargasAbiertasDeLaFase(): Promise<number> {
  const { data } = await jsonOk<{ data: { id: number; estado: string; paradas: number }[] }>(
    await proveedor.request.get(`${URL_CARGAS}?estado=ARMADO,EN_CURSO&limit=100`),
  );
  let cerradas = 0;
  for (const carga of data) {
    if (carga.paradas === 0) continue; // una armada vacía no tiene nada que cerrar
    if (carga.estado === "ARMADO") {
      const salio = await proveedor.request.patch(URL_CARGAS, { data: { id: carga.id, accion: "SALIR" } });
      expect(salio.status(), await salio.text()).toBe(200);
    }
    const { paradas } = await detalleDeLaCarga(carga.id);
    for (const p of paradas.filter((x) => x.resultado === "PENDIENTE")) {
      const r = await proveedor.request.patch(URL_PARADAS, {
        data: { paradaId: p.paradaId, resultado: "NO_ENTREGADO", motivoNoEntrega: "OTRO", detalle: MOTIVO_LIMPIEZA },
      });
      expect(r.status(), await r.text()).toBe(200);
    }
    cerradas++;
  }
  return cerradas;
}

/**
 * Deja "Para entregar" y "Para retirar" sin pedidos: lo que ya está cobrado se entrega en el local (no
 * mueve plata ni stock; el POS de 14.20 cobra en efectivo y deja el pedido Facturado) y lo que debe se
 * anula, con la NC por el total (la deuda baja y el stock vuelve). Devuelve cuántos pedidos tocó.
 */
async function vaciarParaEntregar(): Promise<number> {
  let tocados = 0;
  for (const formaEntrega of ["REPARTO", "RETIRO"] as const) {
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      const { data } = await jsonOk<{ data: FilaParaEntregarApi[] }>(
        await proveedor.request.get(`${URL_ENTREGAS}?formaEntrega=${formaEntrega}&limit=100`),
      );
      if (data.length === 0) break;
      for (const p of data) {
        const r =
          p.montoACobrar > 0
            ? await proveedor.request.patch(URL_PEDIDOS_PROVEEDOR, {
                headers: headerDeposito(),
                data: { id: p.pedidoId, accion: "ANULAR", motivo: MOTIVO_LIMPIEZA },
              })
            : await proveedor.request.post(URL_LOCAL, {
                data: { pedidoId: p.pedidoId, resultado: "ENTREGADO", retiroNombre: MOTIVO_LIMPIEZA },
              });
        expect(r.status(), `${p.numero}: ${await r.text()}`).toBe(200);
        tocados++;
      }
    }
  }
  return tocados;
}

/** Sin cargas abiertas con paradas pendientes ni pedidos para entregar, para retirar o en reparto. */
async function hayEntregasAbiertas(): Promise<{ cargas: number; pedidos: number }> {
  const cargas = await jsonOk<{ data: { id: number; paradas: number; pendientes: number }[] }>(
    await proveedor.request.get(`${URL_CARGAS}?estado=ARMADO,EN_CURSO&limit=100`),
  );
  const pedidos = await jsonOk<{ pagination: { total: number } }>(
    await proveedor.request.get(`${URL_PEDIDOS_PROVEEDOR}?estado=FACTURADO,EN_REPARTO,NO_ENTREGADO&limit=1`),
  );
  return {
    cargas: cargas.data.filter((c) => c.paradas > 0).length,
    pedidos: pedidos.pagination.total,
  };
}

/**
 * Prepara el entorno de las entregas (14.27 en adelante y la recepción de la tienda): sin pedidos ni cargas
 * abiertas, contra entrega y retiro ofrecidos, stock para facturar, la deuda de la tienda cobrada y la caja
 * del proveedor abierta. Guarda lo de antes en `entregasOriginales` para `restaurarEntregas()`.
 */
async function prepararLasEntregas() {
  await restaurarEntornoDePedidos();
  expect((await perfilDelProveedor()).revisarTodosLosPedidos).toBe(false);
  const perfil = await leerPerfilEntregas();
  expect(perfil.depositoPedidosId, "el proveedor necesita su depósito de pedidos").not.toBeNull();

  // Stock para facturar: si una corrida anterior dejó poco, se completa a 50 y se restaura al final
  for (const articulo of [GALLETITAS, ALFAJOR]) {
    const stock = await stockDeArticulo(articulo.barras);
    expect(stock.reservadas, `sin pedidos abiertos no hay reservas de ${articulo.descripcion}`).toBe(0);
    if (stock.stock < 20) await fijarStock(articulo.barras, 50);
  }
  const galletitas = await stockDeArticulo(GALLETITAS.barras);
  const alfajor = await stockDeArticulo(ALFAJOR.barras);
  expect(galletitas.stock).toBeGreaterThanOrEqual(20);
  expect(alfajor.stock).toBeGreaterThanOrEqual(20);

  // Lo de antes, para restaurarlo (también en el `afterAll`), y la configuración que usa la fase
  entregasOriginales = {
    stock: { galletitas: galletitas.stock, alfajor: alfajor.stock },
    permiteRetiro: perfil.permiteRetiro,
    aceptaContraEntrega: perfil.aceptaContraEntrega,
  };
  if (!perfil.permiteRetiro || !perfil.aceptaContraEntrega) {
    const r = await proveedor.request.patch("/api/portal-proveedor/perfil", {
      data: { permiteRetiro: true, aceptaContraEntrega: true },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
  const configurado = await leerPerfilEntregas();
  expect(configurado).toMatchObject({ permiteRetiro: true, aceptaContraEntrega: true });

  // El NC y el cobro van a la caja abierta del depósito
  await asegurarCajaAbiertaDelProveedor();

  // Corridas anteriores: cargas abiertas, pedidos facturados sin entregar (el POS de 14.20 deja uno
  // por corrida) y deuda de la tienda. La fase parte de "Para entregar" vacío y sin deuda.
  await cerrarCargasAbiertasDeLaFase();
  await vaciarParaEntregar();
  await cobrarLoQueDebeLaTienda();
  expect(await hayEntregasAbiertas()).toEqual({ cargas: 0, pedidos: 0 });
  const { facturasPendientes, resumen } = await leerCtaCteDeLaTienda();
  expect(facturasPendientes, "la tienda no tiene que deber nada al empezar").toHaveLength(0);
  expect(resumen.vencido).toBe(0);

  // Lo que dejó la limpieza (NC de pedidos con deuda) se restaura: parte de lo mismo que se midió
  await fijarStock(GALLETITAS.barras, galletitas.stock);
  await fijarStock(ALFAJOR.barras, alfajor.stock);
}

/**
 * Deja las entregas como estaban (a prueba de corridas cortadas): sin cargas abiertas ni pedidos para
 * entregar, la deuda de la tienda cobrada, el stock de los dos artículos y la configuración de pedidos
 * (retiro y contra entrega) como antes. No toca la caja: la cierra `cerrarCajaSiLaAbrioLaFase()`.
 */
async function restaurarEntregas() {
  if (!entregasOriginales) return;
  await cerrarCargasAbiertasDeLaFase();
  await vaciarParaEntregar();
  await cobrarLoQueDebeLaTienda();
  const { stock, permiteRetiro, aceptaContraEntrega } = entregasOriginales;
  await leerPerfilEntregas();
  await fijarStock(GALLETITAS.barras, stock.galletitas);
  await fijarStock(ALFAJOR.barras, stock.alfajor);
  const perfil = await leerPerfilEntregas();
  if (perfil.permiteRetiro !== permiteRetiro || perfil.aceptaContraEntrega !== aceptaContraEntrega) {
    const r = await proveedor.request.patch("/api/portal-proveedor/perfil", {
      data: { permiteRetiro, aceptaContraEntrega },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
  entregasOriginales = null;
}

// ── Helpers de la recepción en la tienda (SPEC-PROV-009, D25) ────────────────

/**
 * Artículo de la tienda E2E con el que se asocian las galletitas del proveedor. Persiste entre corridas (como los
 * "E2E Pub" del proveedor) y la limpieza lo deja siempre igual: costo $1.000, lista con 50 % y sin stock.
 */
const REC_ARTICULO = {
  descripcion: "E2E Rec Galletitas unidad",
  barras: "E2EREC0001",
  costo: 1000,
  ganancia: 50,
  precio: 1500,
} as const;
const REC_MARCA = "Marca E2E Rec";
const REC_RUBRO = "Rubro E2E Rec";
const REC_UNIDAD = "Unidad E2E Rec";
/**
 * Unidades de la tienda por cada unidad del proveedor: el proveedor publica las galletitas como "Unidad" (el factor
 * sugerido es 1) y la tienda las vende sueltas, de a 6 por paquete: cambia el factor en la recepción.
 */
const REC_FACTOR = 6;

/** Lo que usan los pasos de `GET /api/marketplace/pedidos/{id}/recepcion` (la pantalla y los pendientes de registro). */
type RecepcionApi = {
  pantalla: {
    pedido: { recepcionConfirmada: boolean; comprobanteCompraId: number | null; estadoDiferencia: string | null };
    proveedor: { local: { id: number; razonSocial: string } | null };
    conteo: { guardado: boolean };
    puedeConfirmar: boolean;
    motivoNoPuedeConfirmar: string | null;
    puedeContar: boolean;
    renglones: {
      detalleId: number;
      asociacion: "ASOCIACION" | "CODIGO_BARRAS" | "SIN_ASOCIAR";
      factor: number;
      factorSugerido: number;
      recibido: number | null;
      unidadesQueEntran: number;
      articuloTienda: { id: number } | null;
    }[];
  };
  pendientes: {
    recepcionConfirmada: boolean;
    pago: { monto: number; tipoPago: number; medio: string; cobroProveedorId: number | null } | null;
    notasCredito: { id: number; numeroTexto: string; total: number }[];
    saldoSegunProveedor: { saldo: number };
  } | null;
};

type CtaCteProveedorApi = {
  items: { id: number; tipo: string; debe: number; haber: number; pedidoB2BId?: number }[];
  saldoTotal: number;
};

const urlRecepcionApi = (pedidoId: number) => `/api/marketplace/pedidos/${pedidoId}/recepcion`;

const pantallaDeLaRecepcion = async (pedidoId: number) =>
  jsonOk<RecepcionApi>(await tienda.request.get(urlRecepcionApi(pedidoId)));

const ctaCteConElProveedor = async (proveedorLocalId: number) =>
  jsonOk<CtaCteProveedorApi>(await tienda.request.get(`/api/proveedores/cta-cte?proveedorId=${proveedorLocalId}`));

/** Pedidos de esta corrida con recepción de la tienda: la limpieza les saca la compra. */
let pedidosDeLaRecepcion: number[] = [];
/** La caja de la tienda E2E antes de la recepción (se deja igual) y lo que había en la cuenta con el proveedor. */
let cajaTiendaAlEmpezar: "abierta" | "cerrada" | null = null;

// -- La caja de la tienda (la recepción cuenta sin caja y confirma con la caja abierta) --

const cajaCerradaDeLaTienda = () => tienda.getByText(/^(La|Tu) caja está cerrada$/);
const botonCerrarCajaDeLaTienda = () => tienda.getByRole("button", { name: "Cerrar Caja", exact: true });

/** Va a /caja de la tienda y espera a saber si está abierta o cerrada. */
async function irALaCajaDeLaTienda(): Promise<"abierta" | "cerrada"> {
  await tienda.goto("/caja");
  await expect(cajaCerradaDeLaTienda().or(botonCerrarCajaDeLaTienda())).toBeVisible({ timeout: 60000 });
  return (await cajaCerradaDeLaTienda().isVisible()) ? "cerrada" : "abierta";
}

/** La caja abierta de la tienda E2E (lectura por Prisma; `null` si está cerrada). */
async function cajaAbiertaDeLaTienda() {
  return conPrisma(async (prisma) => {
    const caja = await prisma.caja.findFirst({
      where: { Tenant: { Nombre: E2E_TENANT.tenantName, Tipo: "TIENDA" }, FechaCierre: null, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { Id: true, MontoInicial: true, TotalEntradaEfectivo: true, TotalSalidaEfectivo: true },
    });
    return caja
      ? {
          id: Number(caja.Id),
          montoInicial: Number(caja.MontoInicial),
          entradaEfectivo: Number(caja.TotalEntradaEfectivo),
          salidaEfectivo: Number(caja.TotalSalidaEfectivo),
        }
      : null;
  });
}

async function abrirLaCajaDeLaTienda() {
  const abrir = /^Abrir (Caja|mi caja)$/;
  await tienda.getByRole("button", { name: abrir }).first().click();
  const modal = tienda.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: abrir })).toBeVisible();
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  await modal.getByRole("button", { name: abrir }).click();
  await expect(botonCerrarCajaDeLaTienda()).toBeVisible({ timeout: 30000 });
}

/** Cierra la caja de la tienda contando exactamente lo que el arqueo espera (como la fase 13). */
async function cerrarLaCajaDeLaTienda() {
  const caja = await cajaAbiertaDeLaTienda();
  expect(caja, "la caja de la tienda tiene que estar abierta para cerrarla").not.toBeNull();
  const esperado = Math.round((caja!.montoInicial + caja!.entradaEfectivo - caja!.salidaEfectivo) * 100) / 100;
  await botonCerrarCajaDeLaTienda().click();
  const modal = tienda.getByRole("dialog");
  await expect(modal.getByText("Cierre de Caja")).toBeVisible({ timeout: 15000 });
  // El esperado puede ser negativo si una compra o un gasto en efectivo superó lo que había: se cuenta 0
  await modal
    .getByLabel("Efectivo contado en la caja")
    .fill(String(Math.max(esperado, 0)).replace(".", ","));
  // Si lo contado no coincide, el cierre exige el motivo
  const motivo = modal.getByLabel("Motivo de la diferencia");
  await tienda.waitForTimeout(500);
  if (await motivo.isVisible()) await motivo.fill("Cierre de prueba E2E");
  await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
  await expect(tienda.getByText("La caja se cerró exitosamente").first()).toBeVisible({ timeout: 30000 });
  await expect(cajaCerradaDeLaTienda()).toBeVisible({ timeout: 30000 });
}

/** Deja la caja de la tienda como estaba antes de la recepción (abierta o cerrada). */
async function restaurarLaCajaDeLaTienda() {
  if (cajaTiendaAlEmpezar === null) return;
  const ahora = await irALaCajaDeLaTienda();
  if (cajaTiendaAlEmpezar === "abierta" && ahora === "cerrada") await abrirLaCajaDeLaTienda();
  if (cajaTiendaAlEmpezar === "cerrada" && ahora === "abierta") await cerrarLaCajaDeLaTienda();
  cajaTiendaAlEmpezar = null;
}

// -- Lo que se lee y se limpia por Prisma (la tienda E2E y su artículo de la recepción) --

/** El artículo de la tienda de la recepción: stock total, costo y precio por lista (lectura por Prisma). */
async function articuloRecDeLaTienda() {
  return conPrisma(async (prisma) => {
    const tenant = await prisma.tenant.findFirst({
      where: { Nombre: E2E_TENANT.tenantName, Tipo: "TIENDA" },
      select: { Id: true },
    });
    const articulo = await prisma.articulo.findFirst({
      where: { TenantId: tenant!.Id, CodigoBarra: REC_ARTICULO.barras },
      select: {
        Id: true,
        PrecioCosto: true,
        ArticuloStock: { select: { Stock: true } },
        Precios: { select: { PrecioFinal: true, PorcentajeGanancia: true } },
      },
    });
    expect(articulo, `falta el artículo ${REC_ARTICULO.barras} de la tienda`).toBeTruthy();
    return {
      id: Number(articulo!.Id),
      stock: articulo!.ArticuloStock.reduce((suma, s) => suma + Number(s.Stock), 0),
      costo: Number(articulo!.PrecioCosto),
      precios: articulo!.Precios.map((p) => Number(p.PrecioFinal)),
    };
  });
}

/** Comprobantes que la tienda cargó por un pedido (compra, NC de proveedor y pagos), con el cobro que registran. */
async function comprobantesDeLaTienda(pedidoId: number) {
  return conPrisma(async (prisma) => {
    const tenant = await prisma.tenant.findFirst({
      where: { Nombre: E2E_TENANT.tenantName, Tipo: "TIENDA" },
      select: { Id: true },
    });
    const filas = await prisma.comprobante.findMany({
      where: {
        TenantId: tenant!.Id,
        OR: [
          { Comprobante_Compra: { PedidoB2BId: BigInt(pedidoId) } },
          { Comprobante_CtaCteProveedor: { PedidoB2BId: BigInt(pedidoId) } },
        ],
      },
      orderBy: { Id: "asc" },
      select: {
        TipoComprobante: true,
        Total: true,
        Comprobante_Compra: { select: { Observacion: true, CompraOrigenId: true, MueveStock: true } },
        Comprobante_CtaCteProveedor: { select: { CobroProveedorId: true } },
      },
    });
    return filas.map((f) => ({
      tipo: f.TipoComprobante,
      total: Number(f.Total),
      observacion: f.Comprobante_Compra?.Observacion ?? null,
      cobroProveedorId:
        f.Comprobante_CtaCteProveedor?.CobroProveedorId != null
          ? Number(f.Comprobante_CtaCteProveedor.CobroProveedorId)
          : null,
      muevesStock: f.Comprobante_Compra?.MueveStock ?? null,
    }));
  });
}

/** Cuánto efectivo salió de la caja abierta de la tienda (lectura por la API de caja). */
const salidaEfectivoDeLaTienda = async () => (await cajaAbiertaDeLaTienda())?.salidaEfectivo ?? 0;

/** Los acumuladores de salida de la caja por medio de pago (tarjeta, cheque, efectivo y transferencia). */
const CAMPO_SALIDA_DE_CAJA = {
  1: "TotalSalidaEfectivo",
  2: "TotalSalidaTarjeta",
  3: "TotalSalidaCheque",
  5: "TotalSalidaTransf",
} as const;

/**
 * Deja la tienda como estaba antes de la recepción (a prueba de corridas cortadas): saca las compras, NC de
 * proveedor y pagos de los pedidos de la fase (los de esta corrida y los que una corrida cortada dejó con compras
 * del artículo de la fase), devuelve a la caja lo que salió en efectivo, borra las asociaciones del artículo y lo
 * deja con costo $1.000, precio de lista $1.500 y sin stock. Los pedidos quedan como recibidos sin compra.
 */
async function limpiarLaRecepcionDeLaFase() {
  return conPrisma(async (prisma) => {
    const tenant = await prisma.tenant.findFirst({
      where: { Nombre: E2E_TENANT.tenantName, Tipo: "TIENDA" },
      select: { Id: true },
    });
    const tenantId = tenant!.Id;
    const articulo = await prisma.articulo.findFirst({
      where: { TenantId: tenantId, CodigoBarra: REC_ARTICULO.barras },
      select: { Id: true },
    });
    if (!articulo) return { comprobantes: 0, asociaciones: 0 };

    const deLaCorrida = pedidosDeLaRecepcion.map((id) => BigInt(id));
    const dejadosAntes = await prisma.comprobante_Compra.findMany({
      where: {
        PedidoB2BId: { not: null },
        Comprobante: { TenantId: tenantId, DetalleComprobante: { some: { ArticuloId: articulo.Id } } },
      },
      select: { PedidoB2BId: true },
    });
    // Una corrida cortada puede dejar un pedido "En reparto" ya recibido (su carga sigue abierta: el proveedor no
    // podría cerrarla como "No entregado"): vuelve a no estar recibido, como lo dejó el proveedor
    const enReparto = await prisma.pedidoB2B.findMany({
      where: { TiendaTenantId: tenantId, Estado: "EN_REPARTO", RecepcionConfirmada: true },
      select: { Id: true },
    });
    const idsEnReparto = enReparto.map((p) => p.Id);
    const pedidoIds = [
      ...new Set<bigint>([...deLaCorrida, ...dejadosAntes.map((c) => c.PedidoB2BId as bigint), ...idsEnReparto]),
    ];

    const comprobantes = await prisma.comprobante.findMany({
      where: {
        TenantId: tenantId,
        OR: [
          { Comprobante_Compra: { PedidoB2BId: { in: pedidoIds } } },
          { Comprobante_CtaCteProveedor: { PedidoB2BId: { in: pedidoIds } } },
        ],
      },
      select: {
        Id: true,
        FormaPago: { where: { EstaEliminado: false }, select: { TipoPago: true, Monto: true } },
        Movimiento: { select: { Id: true, CajaId: true } },
      },
    });
    const ids = comprobantes.map((c) => c.Id);
    const movimientoIds = comprobantes.flatMap((c) => c.Movimiento.map((m) => m.Id));

    // Lo que salió de cada caja por medio de pago, para devolverlo
    const salidas = new Map<string, { cajaId: bigint; tipoPago: number; monto: number }>();
    for (const c of comprobantes) {
      const cajaId = c.Movimiento[0]?.CajaId;
      if (!cajaId) continue;
      for (const f of c.FormaPago) {
        if (!(f.TipoPago in CAMPO_SALIDA_DE_CAJA)) continue;
        const clave = `${cajaId}:${f.TipoPago}`;
        const actual = salidas.get(clave) ?? { cajaId, tipoPago: f.TipoPago, monto: 0 };
        actual.monto += Number(f.Monto);
        salidas.set(clave, actual);
      }
    }

    const asociaciones = await prisma.$transaction(
      async (tx) => {
        for (const s of salidas.values()) {
          const campo = CAMPO_SALIDA_DE_CAJA[s.tipoPago as keyof typeof CAMPO_SALIDA_DE_CAJA];
          await tx.caja.update({ where: { Id: s.cajaId }, data: { [campo]: { decrement: s.monto } } });
          await tx.detalleCaja.updateMany({
            where: { CajaId: s.cajaId, TipoPago: s.tipoPago, TenantId: tenantId },
            data: { Monto: { increment: s.monto } },
          });
        }
        // El pedido apunta a la compra (Restrict): se suelta antes de borrarla
        await tx.pedidoB2B.updateMany({
          where: { Id: { in: pedidoIds }, TiendaTenantId: tenantId },
          data: { ComprobanteCompraId: null },
        });
        await tx.pedidoB2B.updateMany({
          where: { Id: { in: idsEnReparto }, TiendaTenantId: tenantId },
          data: {
            RecepcionConfirmada: false,
            FechaRecepcion: null,
            UsuarioRecepcionId: null,
            EstadoDiferencia: null,
            ComentarioRechazo: null,
            NotaCreditoDiferenciaId: null,
            RecepcionContada: false,
            FechaConteo: null,
            UsuarioConteoId: null,
          },
        });
        await tx.detallePedidoB2B.updateMany({
          where: { PedidoId: { in: idsEnReparto } },
          data: { CantidadRecibida: null, MotivoDiferenciaRecepcion: null, ComentarioRecepcion: null },
        });
        await tx.movimiento_CuentaCorrienteProveedor.deleteMany({ where: { Id: { in: movimientoIds } } });
        await tx.formaPago.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.movimiento.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.detalleComprobante.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.comprobante_Compra.deleteMany({ where: { Id: { in: ids } } });
        await tx.comprobante_CtaCteProveedor.deleteMany({ where: { Id: { in: ids } } });
        await tx.comprobante.deleteMany({ where: { Id: { in: ids }, TenantId: tenantId } });

        const borradas = await tx.asociacionArticuloProveedor.deleteMany({
          where: { TenantId: tenantId, ArticuloId: articulo.Id },
        });
        await tx.articulo.update({ where: { Id: articulo.Id }, data: { PrecioCosto: REC_ARTICULO.costo } });
        await tx.articuloStock.updateMany({ where: { ArticuloId: articulo.Id }, data: { Stock: 0 } });
        await tx.precioLista.updateMany({
          where: { ArticuloId: articulo.Id },
          data: { PrecioFinal: REC_ARTICULO.precio, PorcentajeGanancia: REC_ARTICULO.ganancia },
        });
        return borradas.count;
      },
      { timeout: 60_000 },
    );
    return { comprobantes: ids.length, asociaciones };
  });
}

// ── La fase ──────────────────────────────────────────────────────────────────

test.describe.serial("Fase 14 — Portal de proveedores (etapa 1)", () => {
  test.beforeAll(async ({ browser }, testInfo) => {
    testInfo.setTimeout(240_000);
    const baseURL = testInfo.project.use.baseURL;
    ctxTienda = await browser.newContext({ baseURL });
    ctxProveedor = await browser.newContext({ baseURL });
    // "Copiar link" escribe en el portapapeles: se lo permite para poder leerlo
    await ctxProveedor.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: baseURL,
    });
    tienda = await ctxTienda.newPage();
    proveedor = await ctxProveedor.newPage();
    await entrarConReintento(tienda, loginAsE2ETenant);
    await entrarConReintento(proveedor, loginAsE2EProveedor);
  });

  test.afterAll(async ({}, testInfo) => {
    testInfo.setTimeout(240_000);
    // Red de seguridad (SPEC-PROV-005): aunque un paso haya fallado a mitad, no quedan
    // pedidos abiertos reservando stock ni la revisión de todos los pedidos prendida
    await restaurarEntornoDePedidos().catch(() => {});
    // SPEC-PROV-007 (D15): sin la zona de la fase, con la configuración de reparto y el retiro como estaban
    // (el resto de la fase y de la suite siguen "sin zonas", D6)
    await restaurarReparto().catch(() => {});
    // SPEC-PROV-009: sin compras, NC ni pagos de la recepción, sin asociaciones y con el artículo de la tienda como
    // estaba (antes de las entregas: un pedido en reparto ya recibido no se puede cerrar como "No entregado")
    await limpiarLaRecepcionDeLaFase().catch(() => {});
    // SPEC-PROV-008 (D23): sin cargas ni pedidos para entregar, la deuda de la tienda cobrada, el stock y
    // la configuración de retiro y contra entrega como estaban (antes de cerrar la caja, que usan la NC y el cobro)
    await restaurarEntregas().catch(() => {});
    // SPEC-PROV-006: el stock y los días de vigencia del perfil vuelven a como estaban
    await restaurarStockDeLaVenta().catch(() => {});
    // y la caja del proveedor, si la abrió la fase y el paso de limpieza no llegó a cerrarla
    await cerrarCajaSiLaAbrioLaFase().catch(() => {});
    // y la de la tienda, abierta o cerrada como estaba antes de la recepción
    await restaurarLaCajaDeLaTienda().catch(() => {});
    if (diasVigenciaOriginal !== null) {
      await proveedor.request
        .patch("/api/portal-proveedor/perfil", {
          data: { diasVigenciaReserva: diasVigenciaOriginal },
        })
        .catch(() => {});
    }
    await ctxAnonimo?.close();
    await ctxTienda?.close();
    await ctxProveedor?.close();
  });

  // ── Preparación (idempotente) ──────────────────────────────────────────────

  test("preparación: el proveedor E2E completa el onboarding", async () => {
    test.setTimeout(120_000);
    await proveedor.goto("/dashboard");
    await proveedor.waitForLoadState("networkidle");
    if (!/\/onboarding/.test(proveedor.url())) return; // ya lo completó

    const siguiente = proveedor.getByRole("button", { name: /siguiente paso/i });
    const finalizar = proveedor.getByRole("button", {
      name: /finalizar configuraci.n/i,
    });
    await expect(siguiente).toBeVisible({ timeout: 30000 });
    // Un comercio proveedor tiene un paso más ("Perfil comercial"): se avanza
    // hasta que aparece "Finalizar Configuración"
    for (let i = 0; i < 8 && !(await finalizar.isVisible().catch(() => false)); i++) {
      await siguiente.click();
      await proveedor.waitForTimeout(700);
    }
    await expect(finalizar).toBeVisible({ timeout: 10000 });
    await finalizar.click();
    await proveedor.waitForURL(/\/(dashboard|ventas)/, { timeout: 30000 });
  });

  test("preparación: el proveedor E2E tiene sus datos y su CUIT válido en Configuración", async () => {
    test.setTimeout(180_000);

    // Perfil del negocio: razón social, dirección y localidad
    const configuracion = esperarGet(proveedor, "/api/configuracion");
    await proveedor.goto("/configuracion");
    const { configuracion: cfg } = (await (await configuracion).json()) as {
      configuracion: {
        razonSocial: string;
        direccion: string;
        email: string;
        localidadId: number | null;
      };
    };
    await expect(proveedor.getByLabel("Razón social")).toBeVisible({
      timeout: 30000,
    });
    if (
      !cfg.localidadId ||
      !cfg.email ||
      cfg.razonSocial !== E2E_PROVEEDOR.razonSocial ||
      cfg.direccion !== E2E_PROVEEDOR.direccion
    ) {
      await proveedor.getByLabel("Razón social").fill(E2E_PROVEEDOR.razonSocial);
      await proveedor
        .getByPlaceholder(/Av\. Corrientes 1234/)
        .fill(E2E_PROVEEDOR.direccion);
      // Un comercio creado sin mail no puede guardar el perfil con el mail vacío
      // (la API rechaza "" como email inválido): se carga el del proveedor
      if (!cfg.email) {
        await proveedor
          .getByLabel("Correo electrónico")
          .fill(E2E_PROVEEDOR.adminEmail);
      }
      if (!cfg.localidadId) {
        // Cada elección carga la lista siguiente: se espera antes de abrirla
        const departamentos = esperarGet(proveedor, "/api/departamentos");
        await elegirPrimera(proveedor, "Seleccioná una provincia");
        await departamentos;
        const localidades = esperarGet(proveedor, "/api/localidades");
        await elegirPrimera(proveedor, "Seleccioná departamento");
        await localidades;
        await elegirPrimera(proveedor, "Seleccioná localidad");
      }
      const guardado = esperarMetodo(proveedor, "PUT", "/api/configuracion");
      await proveedor.getByRole("button", { name: /guardar cambios/i }).click();
      const r = await guardado;
      expect(r.status(), await r.text()).toBe(200);
    }

    // Datos fiscales: condición IVA y CUIT
    const fiscalGet = esperarGet(proveedor, "/api/configuracion/fiscal");
    await proveedor.goto("/configuracion/fiscal");
    const { fiscal } = (await (await fiscalGet).json()) as {
      fiscal: { cuit: string; condicionIvaId: number | null };
    };
    const campoCuit = proveedor.getByPlaceholder("Ej: 20-12345678-0");
    await expect(campoCuit).toBeVisible({ timeout: 30000 });
    if (!mismoCuit(fiscal.cuit, E2E_PROVEEDOR.cuit) || !fiscal.condicionIvaId) {
      if (!fiscal.condicionIvaId) {
        await elegirPrimera(proveedor, "Seleccioná condición");
      }
      await campoCuit.fill(E2E_PROVEEDOR.cuit);
      const guardado = esperarMetodo(
        proveedor,
        "PUT",
        "/api/configuracion/fiscal",
      );
      await proveedor
        .getByRole("button", { name: "Guardar datos fiscales" })
        .click();
      const r = await guardado;
      expect(r.status(), await r.text()).toBe(200);
    }

    // Quedó guardado
    const verificar = await proveedor.request.get("/api/configuracion/fiscal");
    const { fiscal: guardada } = (await verificar.json()) as {
      fiscal: { cuit: string; condicionIvaId: number | null };
    };
    expect(mismoCuit(guardada.cuit, E2E_PROVEEDOR.cuit)).toBe(true);
    expect(guardada.condicionIvaId).not.toBeNull();
  });

  test("preparación: la tienda E2E tiene un CUIT válido en Configuración", async () => {
    test.setTimeout(90_000);
    const fiscalGet = esperarGet(tienda, "/api/configuracion/fiscal");
    await tienda.goto("/configuracion/fiscal");
    const { fiscal } = (await (await fiscalGet).json()) as {
      fiscal: { cuit: string };
    };
    const campoCuit = tienda.getByPlaceholder("Ej: 20-12345678-0");
    await expect(campoCuit).toBeVisible({ timeout: 30000 });
    if (!mismoCuit(fiscal.cuit, E2E_TENANT.cuit)) {
      // Solo el CUIT: la condición IVA de la tienda no se toca (define sus facturas)
      await campoCuit.fill(E2E_TENANT.cuit);
      const guardado = esperarMetodo(tienda, "PUT", "/api/configuracion/fiscal");
      await tienda.getByRole("button", { name: "Guardar datos fiscales" }).click();
      const r = await guardado;
      expect(r.status(), await r.text()).toBe(200);
    }
    const verificar = await tienda.request.get("/api/configuracion/fiscal");
    const { fiscal: guardada } = (await verificar.json()) as {
      fiscal: { cuit: string };
    };
    expect(mismoCuit(guardada.cuit, E2E_TENANT.cuit)).toBe(true);
  });

  test("preparación: si quedó un vínculo de una corrida anterior, la tienda lo cancela", async () => {
    test.setTimeout(120_000);
    let vivos = (await vinculosConElProveedor()).filter((v) =>
      ["PENDIENTE", "APROBADO", "SUSPENDIDO", "BLOQUEADO"].includes(v.estado),
    );

    // Un vínculo bloqueado solo lo levanta el proveedor
    for (const v of vivos.filter((x) => x.estado === "BLOQUEADO")) {
      const r = await proveedor.request.patch("/api/portal-proveedor/vinculos", {
        data: { id: v.id, accion: "REACTIVAR" },
      });
      expect(r.status(), await r.text()).toBe(200);
    }
    vivos = (await vinculosConElProveedor()).filter((v) =>
      ["PENDIENTE", "APROBADO", "SUSPENDIDO"].includes(v.estado),
    );
    if (vivos.length === 0) return;

    for (const v of vivos) {
      await irAMisProveedores(tienda);
      await tienda
        .getByRole("button", {
          name: new RegExp(`^Cancelar (la solicitud a|el vínculo con) ${NOMBRE_PROVEEDOR}`),
        })
        .first()
        .click();
      const modal = tienda.getByRole("dialog");
      await modal
        .getByRole("button", { name: /^Cancelar (vínculo|solicitud)$/ })
        .click();
      await expect(tienda.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
      expect(v.id).toBeGreaterThan(0);
    }

    const restantes = (await vinculosConElProveedor()).filter((v) =>
      ["PENDIENTE", "APROBADO", "SUSPENDIDO", "BLOQUEADO"].includes(v.estado),
    );
    expect(restantes).toHaveLength(0);
  });

  // ── La fase ────────────────────────────────────────────────────────────────

  test("14.1 una tienda no ve 'Tiendas vinculadas' y un proveedor no ve 'Mis proveedores'", async () => {
    test.setTimeout(120_000);

    // Tienda: tiene "Mis proveedores", no tiene "Tiendas vinculadas"
    await tienda.goto("/dashboard");
    const menuTienda = tienda.locator("nav#Scroll");
    await expect(
      menuTienda.locator('a[href="/compras/marketplace/proveedores"]'),
    ).toHaveCount(1, { timeout: 30000 });
    await expect(menuTienda.getByText("Tiendas vinculadas")).toHaveCount(0);
    await expect(
      menuTienda.locator('a[href="/portal-proveedor/vinculos"]'),
    ).toHaveCount(0);

    // La pantalla del proveedor devuelve a la tienda al /dashboard, y su API responde 403
    await tienda.goto("/portal-proveedor/vinculos");
    await expect(tienda).toHaveURL(/\/dashboard(\?.*)?$/, { timeout: 30000 });
    await expect(tienda.getByRole("tab", { name: "Invitaciones" })).toHaveCount(0);
    const apiProveedor = await tienda.request.get("/api/portal-proveedor/vinculos");
    expect(apiProveedor.status()).toBe(403);

    // Proveedor: tiene "Tiendas vinculadas", no tiene "Mis proveedores"
    await proveedor.goto("/dashboard");
    const menuProveedor = proveedor.locator("nav#Scroll");
    await expect(
      menuProveedor.locator('a[href="/portal-proveedor/vinculos"]'),
    ).toHaveCount(1, { timeout: 30000 });
    await expect(menuProveedor.getByText("Mis proveedores")).toHaveCount(0);
    await expect(
      menuProveedor.locator('a[href="/compras/marketplace/proveedores"]'),
    ).toHaveCount(0);

    // Y a la inversa: la pantalla de la tienda lo devuelve al /dashboard, y su API responde 403
    await proveedor.goto("/compras/marketplace/proveedores");
    await expect(proveedor).toHaveURL(/\/dashboard(\?.*)?$/, { timeout: 30000 });
    await expect(
      proveedor.getByRole("button", { name: "Buscar proveedor por CUIT" }),
    ).toHaveCount(0);
    const apiTienda = await proveedor.request.get("/api/marketplace/vinculos");
    expect(apiTienda.status()).toBe(403);
  });

  test("14.2 el proveedor crea el cliente con el CUIT de la tienda y genera la invitación con 'Copiar link'", async () => {
    test.setTimeout(240_000);

    // Idempotente: "Tienda E2E Vinculada" se crea una sola vez
    await buscarCliente(proveedor, CLIENTE.nombre);
    if (!(await fila(proveedor, NOMBRE_CLIENTE).count())) {
      await irAAlta(proveedor);
      await llenarCliente(proveedor, CLIENTE);
      await proveedor.getByRole("button", { name: "Guardar" }).click();
      await expect(
        proveedor.getByText(/Cliente creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
    }

    // En la ficha, la sección "PuntoX" ofrece invitar (no hay vínculo vivo)
    await abrirFichaCliente(proveedor);
    const seccion = proveedor.getByTestId("seccion-puntox");
    await expect(seccion.getByText("PuntoX", { exact: true })).toBeVisible();
    await expect(seccion.getByText(/Tienda en PuntoX · Vinculada/)).toHaveCount(0);
    await expect(
      seccion.getByText("Cargá el CUIT del cliente para invitarlo"),
    ).toHaveCount(0);

    const creada = esperarMetodo(
      proveedor,
      "POST",
      "/api/portal-proveedor/invitaciones",
    );
    // Con el cursor ya encima: sin el hover previo el clic de Playwright abre el
    // menú y se cierra en el mismo instante (con el foco todavía en "Nombre")
    const invitar = seccion.getByRole("button", { name: /Invitar a PuntoX/ });
    await invitar.hover();
    await invitar.click();
    const copiarLink = proveedor.getByRole("menuitem", { name: /Copiar link/ });
    await expect(copiarLink).toBeVisible({ timeout: 15000 });
    await proveedor.waitForTimeout(600); // animación del menú
    await copiarLink.click();
    const respuesta = await creada;
    expect([200, 201], await respuesta.text()).toContain(respuesta.status());
    const cuerpo = (await respuesta.json()) as {
      url: string;
      token: string;
      venceEn: string;
    };
    // Token de 22 caracteres base64url (el Id nunca viaja) y link /invitacion/{token}
    expect(cuerpo.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(new URL(cuerpo.url).pathname).toBe(`/invitacion/${cuerpo.token}`);
    const dias =
      (new Date(cuerpo.venceEn).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(dias).toBeGreaterThan(29);
    expect(dias).toBeLessThanOrEqual(30.1);
    invitacion = {
      url: cuerpo.url,
      token: cuerpo.token,
      ruta: `/invitacion/${cuerpo.token}`,
    };

    // Lo que "Copiar link" dejó en el portapapeles es el mismo link
    await expect(proveedor.getByText("Link copiado").first()).toBeVisible({
      timeout: 15000,
    });
    expect(await proveedor.evaluate(() => navigator.clipboard.readText())).toBe(
      cuerpo.url,
    );

    // La pestaña Invitaciones la lista como vigente, por Link
    await irAVinculos(proveedor, "Invitaciones");
    const filaInvitacion = fila(proveedor, NOMBRE_CLIENTE);
    await expect(filaInvitacion).toBeVisible({ timeout: 30000 });
    await expect(filaInvitacion.getByText("Vigente")).toBeVisible();
    await expect(filaInvitacion.getByText("Link", { exact: true })).toBeVisible();
    await expect(
      filaInvitacion.getByRole("button", { name: "Copiar link" }),
    ).toBeVisible();
  });

  test("14.3 sin sesión, /invitacion/{token} muestra al proveedor y no los datos del cliente", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    expect(invitacion, "14.2 tiene que haber generado la invitación").not.toBeNull();
    const { ruta, token } = invitacion!;

    ctxAnonimo = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
    });
    publica = await ctxAnonimo.newPage();
    const respuesta = await publica.goto(ruta);
    expect(respuesta?.status()).toBe(200);
    await expect(publica).toHaveURL(new RegExp(`/invitacion/${token}$`));

    await expect(
      publica.getByRole("heading", {
        name: `${NOMBRE_PROVEEDOR} te invita a comprarle por PuntoX`,
      }),
    ).toBeVisible({ timeout: 30000 });
    const entrar = publica.getByRole("link", { name: "Ya uso PuntoX: entrar" });
    await expect(entrar).toBeVisible();
    // Vuelve al link de la aceptación después del login (D17)
    const href = (await entrar.getAttribute("href")) ?? "";
    expect(href).toContain("/signin");
    expect(decodeURIComponent(href)).toContain(
      `callbackUrl=/compras/marketplace/vincular/${token}`,
    );
    // "Todavía no uso PuntoX" (WhatsApp comercial) o, sin número, la ayuda del proveedor (D15)
    await expect(
      publica
        .getByText(/Todavía no uso PuntoX|Pedile a tu proveedor que te ayude a darte de alta en PuntoX/)
        .first(),
    ).toBeVisible();

    // R9: nada del cliente invitado, ni nombre, ni mail, ni CUIT
    const html = await publica.content();
    for (const dato of [
      CLIENTE.nombre,
      CLIENTE.apellido,
      CLIENTE.mail,
      soloDigitos(E2E_TENANT.cuit),
      E2E_TENANT.cuit,
    ]) {
      expect(html, `la página pública no debe mostrar "${dato}"`).not.toContain(dato);
    }
    // Y la API pública devuelve solo el nombre, el logo y la vigencia
    const api = await ctxAnonimo.request.get(`/api/publico/invitaciones/${token}`);
    expect(api.status()).toBe(200);
    const cuerpo = (await api.json()) as {
      proveedor: Record<string, unknown> | null;
      vigente: boolean;
    };
    expect(cuerpo.vigente).toBe(true);
    expect(Object.keys(cuerpo.proveedor ?? {}).sort()).toEqual(["logo", "nombre"]);
  });

  test("14.4 la tienda entra con 'Ya uso PuntoX: entrar', elige sucursal y proveedor local y acepta → vinculados", async () => {
    test.setTimeout(240_000);
    expect(invitacion && publica, "14.3 tiene que haber abierto la página pública").toBeTruthy();
    const { token } = invitacion!;
    const p = publica!;

    // "Ya uso PuntoX: entrar" → login → vuelve a /compras/marketplace/vincular/{token}
    await p.getByRole("link", { name: "Ya uso PuntoX: entrar" }).click();
    await p.waitForURL(/\/signin/, { timeout: 30000 });
    await p.getByLabel(/nombre de usuario/i).fill(E2E_TENANT.adminUsername);
    await p
      .getByLabel("Contraseña", { exact: true })
      .fill(credenciales.e2eAdminPassword);
    await p.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click();
    await p.waitForURL(`**/compras/marketplace/vincular/${token}`, {
      timeout: 60000,
    });

    // El proveedor que invita, la sucursal y el proveedor local
    await expect(
      p.getByRole("heading", {
        name: `${NOMBRE_PROVEEDOR} te invita a comprarle por PuntoX`,
      }),
    ).toBeVisible({ timeout: 30000 });
    await expect(p.getByText("La invitación vence el")).toBeVisible();
    await expect(p.getByText("Tu proveedor en PuntoX")).toBeVisible();
    const aceptar = p.getByRole("button", { name: "Aceptar" });
    await expect(aceptar).toBeDisabled(); // falta la sucursal de entrega
    await elegirOpcion(p, "Elegí la sucursal que recibe", SUCURSAL);
    await expect(aceptar).toBeEnabled();

    // Primera corrida: "Crear proveedor nuevo"; después se sugiere el ya asociado
    const enviada = esperarMetodo(
      p,
      "POST",
      `/api/marketplace/invitaciones/${token}`,
    );
    await aceptar.click();
    const r = await enviada;
    expect([200, 201], await r.text()).toContain(r.status());
    const { vinculo } = (await r.json()) as { vinculo: { estado: string } };
    // Mismo CUIT que el del cliente → queda aprobado sin esperar al proveedor (D4)
    expect(vinculo.estado).toBe("APROBADO");
    await expect(
      p.getByText(`¡Listo! Ya estás vinculado con ${NOMBRE_PROVEEDOR}.`),
    ).toBeVisible({ timeout: 20000 });
    await ctxAnonimo?.close();
    ctxAnonimo = null;
    publica = null;

    // La tienda lo ve en "Mis proveedores", vinculado y con su sucursal
    await irAMisProveedores(tienda);
    const filaTienda = fila(tienda, NOMBRE_PROVEEDOR);
    await expect(filaTienda).toBeVisible({ timeout: 30000 });
    await expect(filaTienda.getByText("Vinculado", { exact: true })).toBeVisible();
    await expect(filaTienda).toContainText(SUCURSAL);

    // El proveedor ve la tienda en "Tiendas vinculadas", vinculada, con su cliente
    await irAVinculos(proveedor, "Tiendas vinculadas");
    const filaProveedor = fila(proveedor, NOMBRE_CLIENTE);
    await expect(filaProveedor).toBeVisible({ timeout: 30000 });
    await expect(filaProveedor).toContainText(E2E_TENANT.tenantName);
    await expect(filaProveedor).toContainText(SUCURSAL);
    await expect(filaProveedor.getByText("Vinculada", { exact: true })).toBeVisible();

    // La invitación quedó usada
    await irAVinculos(proveedor, "Invitaciones");
    await expect(fila(proveedor, NOMBRE_CLIENTE).getByText("Usada")).toBeVisible({
      timeout: 30000,
    });

    // Y la ficha del cliente muestra "Tienda en PuntoX · Vinculada" (sin botón de invitar)
    await abrirFichaCliente(proveedor);
    const seccion = proveedor.getByTestId("seccion-puntox");
    await expect(seccion.getByText("Tienda en PuntoX · Vinculada")).toBeVisible();
    await expect(
      seccion.getByRole("button", { name: /Invitar a PuntoX/ }),
    ).toHaveCount(0);
  });

  test("14.5 la invitación usada abierta de nuevo muestra que venció; un proveedor no puede aceptarla", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    expect(invitacion, "14.2 tiene que haber generado la invitación").not.toBeNull();
    const { ruta, token } = invitacion!;

    // Sin sesión: la página pública
    const anonimo = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
    });
    try {
      const pagina = await anonimo.newPage();
      await pagina.goto(ruta);
      await expect(
        pagina.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
      ).toBeVisible({ timeout: 30000 });
      await expect(pagina.getByRole("link", { name: "Ya uso PuntoX: entrar" })).toHaveCount(0);
      // No distingue "usada" de "inexistente": un token inventado dice lo mismo
      await pagina.goto("/invitacion/AAAAAAAAAAAAAAAAAAAAAA");
      await expect(
        pagina.getByText("La invitación venció. Pedile una nueva a tu proveedor."),
      ).toBeVisible({ timeout: 30000 });
    } finally {
      await anonimo.close();
    }

    // La tienda, con sesión: el texto de la regla R5
    await tienda.goto(`/compras/marketplace/vincular/${token}`);
    await expect(
      tienda.getByText(/La invitación venció o ya se usó\. Pedile una nueva a tu proveedor/),
    ).toBeVisible({ timeout: 30000 });
    await expect(tienda.getByRole("button", { name: "Aceptar" })).toHaveCount(0);

    // Un proveedor que abre el link no puede aceptarlo
    await proveedor.goto(`/compras/marketplace/vincular/${token}`);
    await expect(
      proveedor.getByText("Esta función es solo para tiendas"),
    ).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  });

  test("14.6 el proveedor suspende con motivo 'Deuda vencida', la tienda lo ve; al reactivar vuelve a vinculado", async () => {
    test.setTimeout(180_000);

    // Suspender, con motivo obligatorio
    await irAVinculos(proveedor, "Tiendas vinculadas");
    const filaProveedor = fila(proveedor, NOMBRE_CLIENTE);
    await expect(filaProveedor).toBeVisible({ timeout: 30000 });
    await filaProveedor.getByRole("button", { name: "Suspender" }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Suspender vínculo")).toBeVisible();
    const confirmar = modal.getByRole("button", { name: "Suspender", exact: true });
    await expect(confirmar).toBeDisabled(); // sin motivo no se puede
    await modal.getByLabel(/Motivo/).fill(MOTIVO_SUSPENSION);
    await expect(confirmar).toBeEnabled();
    const patch = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/vinculos");
    await confirmar.click();
    expect((await patch).status()).toBe(200);
    await expect(proveedor.getByText("Vínculo suspendido").first()).toBeVisible({
      timeout: 15000,
    });
    await expect(
      fila(proveedor, NOMBRE_CLIENTE).getByText("Suspendida", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(fila(proveedor, NOMBRE_CLIENTE)).toContainText(MOTIVO_SUSPENSION);

    // La tienda ve "Suspendido: Deuda vencida"
    await irAMisProveedores(tienda);
    await expect(
      fila(tienda, NOMBRE_PROVEEDOR).getByText(`Suspendido: ${MOTIVO_SUSPENSION}`),
    ).toBeVisible({ timeout: 30000 });

    // Reactivar → vuelve a vinculado, sin motivo
    await irAVinculos(proveedor, "Tiendas vinculadas");
    const reactivar = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/vinculos");
    await fila(proveedor, NOMBRE_CLIENTE)
      .getByRole("button", { name: "Reactivar" })
      .click();
    expect((await reactivar).status()).toBe(200);
    await expect(proveedor.getByText("Vínculo reactivado").first()).toBeVisible({
      timeout: 15000,
    });
    await expect(
      fila(proveedor, NOMBRE_CLIENTE).getByText("Vinculada", { exact: true }),
    ).toBeVisible({ timeout: 15000 });

    await irAMisProveedores(tienda);
    const filaTienda = fila(tienda, NOMBRE_PROVEEDOR);
    await expect(filaTienda.getByText("Vinculado", { exact: true })).toBeVisible({
      timeout: 30000,
    });
    // (en la fila: el filtro por estado también tiene la opción "Suspendido")
    await expect(filaTienda.getByText(/Suspendido/)).toHaveCount(0);
  });

  test("14.7 la tienda busca por CUIT: no encuentra otra tienda y sí al proveedor E2E con el estado del vínculo", async () => {
    test.setTimeout(150_000);
    await irAMisProveedores(tienda);
    await tienda.getByRole("button", { name: "Buscar proveedor por CUIT" }).click();
    const modal = tienda.getByRole("dialog");
    const campo = modal.getByLabel("CUIT del proveedor");
    const buscar = modal.getByRole("button", { name: "Buscar", exact: true });
    await expect(campo).toBeVisible({ timeout: 15000 });
    await expect(buscar).toBeDisabled(); // hace falta un CUIT de 11 dígitos

    // Su propio CUIT (el de una tienda) y uno válido que no es de nadie
    for (const cuit of [E2E_TENANT.cuit, CUIT_INEXISTENTE]) {
      await campo.fill(cuit);
      const respuesta = esperarGet(tienda, "/api/marketplace/proveedores/buscar", soloDigitos(cuit));
      await buscar.click();
      expect((await respuesta).status()).toBe(200);
      await expect(
        modal.getByText("No encontramos un proveedor con ese CUIT."),
      ).toBeVisible({ timeout: 15000 });
      await expect(modal.getByText("Solicitar ser cliente")).toHaveCount(0);
    }

    // El CUIT del proveedor E2E: su perfil y el estado del vínculo (ya vinculado)
    await campo.fill(E2E_PROVEEDOR.cuit);
    const respuesta = esperarGet(
      tienda,
      "/api/marketplace/proveedores/buscar",
      soloDigitos(E2E_PROVEEDOR.cuit),
    );
    await buscar.click();
    const r = await respuesta;
    expect(r.status()).toBe(200);
    const { proveedor: perfil } = (await r.json()) as {
      proveedor: Record<string, unknown> | null;
    };
    // D10: del proveedor solo el perfil público
    expect(Object.keys(perfil ?? {}).sort()).toEqual([
      "descripcion",
      "localidad",
      "logo",
      "nombreFantasia",
      "razonSocial",
      "tenantId",
    ]);
    await expect(modal.getByText(NOMBRE_PROVEEDOR).first()).toBeVisible({
      timeout: 15000,
    });
    await expect(modal.getByText("Tu vínculo con este proveedor:")).toBeVisible();
    await expect(modal.getByText("Vinculado", { exact: true })).toBeVisible();
    await expect(
      modal.getByText("Ya tenés un vínculo con este proveedor: lo ves en tu lista."),
    ).toBeVisible();
    await expect(modal.getByText("Solicitar ser cliente")).toHaveCount(0);
    await modal.getByRole("button", { name: /^(close|cerrar)/i }).click();
    await expect(tienda.getByRole("dialog")).toHaveCount(0, { timeout: 10000 });
  });

  test("14.8 la tienda cancela el vínculo y el proveedor lo ve cancelado; su cliente sigue", async () => {
    test.setTimeout(150_000);
    await irAMisProveedores(tienda);
    await tienda
      .getByRole("button", { name: `Cancelar el vínculo con ${NOMBRE_PROVEEDOR}` })
      .click();
    const modal = tienda.getByRole("dialog");
    await expect(modal.getByText("Cancelar el vínculo")).toBeVisible();
    await modal.getByLabel(/Motivo/).fill("Prueba E2E");
    const patch = esperarMetodo(tienda, "PATCH", "/api/marketplace/vinculos");
    await modal.getByRole("button", { name: "Cancelar vínculo" }).click();
    expect((await patch).status()).toBe(200);
    await expect(tienda.getByText("Vínculo cancelado").first()).toBeVisible({
      timeout: 15000,
    });
    await expect(
      fila(tienda, NOMBRE_PROVEEDOR).getByText(/^Cancelado/),
    ).toBeVisible({ timeout: 15000 });

    // El proveedor ya no la tiene entre las vinculadas; su cliente sigue, como "Cancelada"
    await irAVinculos(proveedor, "Tiendas vinculadas");
    await expect(proveedor.getByRole("row").filter({ hasText: NOMBRE_CLIENTE })).toHaveCount(
      0,
      { timeout: 30000 },
    );
    await abrirFichaCliente(proveedor);
    const seccion = proveedor.getByTestId("seccion-puntox");
    await expect(
      seccion.getByText("Tienda en PuntoX · Cancelada. Podés invitarla de nuevo."),
    ).toBeVisible();
    await expect(
      seccion.getByRole("button", { name: /Invitar a PuntoX/ }),
    ).toBeVisible();
  });

  test("14.9 la tienda vuelve a solicitar ser cliente → el vínculo queda pendiente", async () => {
    test.setTimeout(180_000);
    await irAMisProveedores(tienda);
    await tienda.getByRole("button", { name: "Buscar proveedor por CUIT" }).click();
    const modal = tienda.getByRole("dialog");
    await modal.getByLabel("CUIT del proveedor").fill(E2E_PROVEEDOR.cuit);
    const respuesta = esperarGet(
      tienda,
      "/api/marketplace/proveedores/buscar",
      soloDigitos(E2E_PROVEEDOR.cuit),
    );
    await modal.getByRole("button", { name: "Buscar", exact: true }).click();
    await respuesta;
    // Cancelado: se puede volver a solicitar
    await expect(modal.getByText("Tu vínculo con este proveedor:")).toBeVisible({
      timeout: 15000,
    });
    await expect(modal.getByText(/^Cancelado/)).toBeVisible(); // con el motivo: "Cancelado: Prueba E2E"
    await modal.getByRole("button", { name: "Solicitar ser cliente" }).click();

    // Sucursal, mensaje y proveedor local (se sugiere el que ya quedó asociado)
    await expect(modal.getByText("Tu proveedor en PuntoX")).toBeVisible({
      timeout: 15000,
    });
    const enviar = modal.getByRole("button", { name: "Enviar solicitud" });
    await expect(enviar).toBeDisabled(); // falta la sucursal
    await elegirOpcion(tienda, "Elegí la sucursal que recibe", SUCURSAL);
    await modal.getByLabel(/Mensaje para el proveedor/).fill("Solicitud de la prueba E2E");
    await expect(enviar).toBeEnabled();
    const post = esperarMetodo(tienda, "POST", "/api/marketplace/vinculos");
    await enviar.click();
    const r = await post;
    expect([200, 201], await r.text()).toContain(r.status());
    await expect(tienda.getByText("Solicitud enviada").first()).toBeVisible({
      timeout: 15000,
    });
    await expect(tienda.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // Es la misma fila del vínculo, ahora pendiente
    await expect(
      fila(tienda, NOMBRE_PROVEEDOR).getByText("Pendiente", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const vinculos = await vinculosConElProveedor();
    expect(vinculos.filter((v) => v.estado === "PENDIENTE")).toHaveLength(1);
  });

  test("14.10 el proveedor aprueba la solicitud asociando el cliente sugerido por CUIT", async () => {
    test.setTimeout(180_000);
    await irAVinculos(proveedor, "Solicitudes");
    const solicitud = fila(proveedor, E2E_TENANT.tenantName);
    await expect(solicitud).toBeVisible({ timeout: 30000 });
    await expect(solicitud).toContainText("Solicitud"); // origen
    await expect(solicitud).toContainText("30-71500001-2"); // CUIT de la tienda

    await solicitud.getByRole("button", { name: "Aprobar" }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Aprobar solicitud")).toBeVisible({ timeout: 15000 });
    // Se sugiere el cliente con el mismo CUIT: viene elegido
    await expect(
      modal.getByText("Sugeridos por tener el mismo CUIT que la tienda."),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      modal.getByRole("radio", { name: new RegExp(NOMBRE_CLIENTE) }),
    ).toBeChecked();
    const patch = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/vinculos");
    await modal.getByRole("button", { name: "Aprobar", exact: true }).click();
    const r = await patch;
    expect(r.status(), await r.text()).toBe(200);
    await expect(proveedor.getByText("Solicitud aprobada").first()).toBeVisible({
      timeout: 15000,
    });

    // Quedó vinculada al mismo cliente
    await irAVinculos(proveedor, "Tiendas vinculadas");
    const filaProveedor = fila(proveedor, NOMBRE_CLIENTE);
    await expect(filaProveedor).toBeVisible({ timeout: 30000 });
    await expect(filaProveedor.getByText("Vinculada", { exact: true })).toBeVisible();

    // La tienda lo ve vinculado otra vez
    await irAMisProveedores(tienda);
    await expect(
      fila(tienda, NOMBRE_PROVEEDOR).getByText("Vinculado", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
  });

  // ── Publicaciones del proveedor (SPEC-PROV-004) ────────────────────────────

  test("preparación: el proveedor tiene dos artículos con precio en la lista de su cliente y sin publicaciones de corridas anteriores", async () => {
    test.setTimeout(180_000);

    // Lo que dejó una corrida anterior: se quita para publicar de cero (repetible)
    await quitarPublicacionesPub();

    const { depositoPedidosId } = (
      await jsonOk<{ perfil: { depositoPedidosId: number | null } }>(
        await proveedor.request.get("/api/portal-proveedor/perfil"),
      )
    ).perfil;
    expect(depositoPedidosId, "el proveedor necesita su depósito de pedidos").not.toBeNull();

    const lista = await listaDeLaTienda();
    const marcaId = await asegurarMaestro("marcas", MARCA_PUB);
    const rubroId = await asegurarMaestro("rubros", RUBRO_PUB);
    const unidadMedidaId = await asegurarMaestro("unidades-medidas", UNIDAD_PUB);

    for (const articulo of ARTICULOS_PUB) {
      const existentes = await jsonOk<{ data: ArticuloProveedor[] }>(
        await proveedor.request.get(
          `/api/productos?q=${encodeURIComponent(articulo.barras)}&limit=20&incluirInactivos=true`,
        ),
      );
      const actual = existentes.data.find((a) => a.CodigoBarra === articulo.barras);
      const precioLista = {
        ListaPrecioId: lista.Id,
        PorcentajeGanancia: articulo.ganancia,
        PrecioFinal: articulo.precio,
      };

      if (!actual) {
        const { ultimoCodigo } = await jsonOk<{ ultimoCodigo: number }>(
          await proveedor.request.get("/api/productos/ultimo-codigo"),
        );
        await jsonOk(
          await proveedor.request.post("/api/productos", {
            // El stock se guarda en el depósito de pedidos del proveedor (R6)
            headers: { "x-sucursal-id": String(depositoPedidosId) },
            data: {
              MarcaId: marcaId,
              RubroId: rubroId,
              UnidadMedidaId: unidadMedidaId,
              IvaId: 1,
              Codigo: ultimoCodigo,
              CodigoBarra: articulo.barras,
              Descripcion: articulo.descripcion,
              TipoVenta: "UNIDAD",
              DescuentaStock: true,
              Stock: 50,
              PrecioCosto: articulo.costo,
              PreciosLista: [precioLista],
            },
          }),
        );
        continue;
      }

      // Ya existe: se lo deja activo y con su precio en la lista de la tienda
      const precioActual = actual.PreciosLista.find((p) => p.ListaPrecioId === lista.Id);
      if (actual.EstaEliminado || precioActual?.PrecioFinal !== articulo.precio) {
        await jsonOk(
          await proveedor.request.patch("/api/productos", {
            headers: { "x-sucursal-id": String(depositoPedidosId) },
            data: {
              Id: actual.Id,
              EstaEliminado: false,
              PreciosLista: [
                ...actual.PreciosLista.filter((p) => p.ListaPrecioId !== lista.Id),
                precioLista,
              ],
            },
          }),
        );
      }
    }

    // Quedaron los dos, activos y con precio en esa lista
    const verificados = await jsonOk<{ data: ArticuloProveedor[] }>(
      await proveedor.request.get(
        `/api/productos?q=${encodeURIComponent(PREFIJO_PUB)}&limit=50`,
      ),
    );
    for (const articulo of ARTICULOS_PUB) {
      const a = verificados.data.find((x) => x.CodigoBarra === articulo.barras);
      expect(a, `falta el artículo ${articulo.descripcion}`).toBeTruthy();
      expect(
        a!.PreciosLista.find((p) => p.ListaPrecioId === lista.Id)?.PrecioFinal,
      ).toBe(articulo.precio);
    }
  });

  test("14.11 el proveedor publica dos artículos desde 'Publicar artículos' (uno 'Caja x 12', mínimo 2, múltiplo 2)", async () => {
    test.setTimeout(240_000);

    // Primera tanda: "Caja x 12", mínimo 2, múltiplo 2 (la configuración se pide para todos los elegidos)
    const r = await publicarDesdeLaUI(ALFAJOR.descripcion, {
      unidad: "Caja",
      unidades: "12",
      minimo: "2",
      multiplo: "2",
    });
    expect(r.request().postDataJSON()).toMatchObject({
      configuracion: {
        nombreUnidadVenta: "Caja",
        unidadesPorBulto: 12,
        cantidadMinima: 2,
        multiploVenta: 2,
        visibilidad: "SOLO_CLIENTES",
      },
    });

    // Segunda tanda: con la configuración por defecto ("Unidad", mínimo 1, múltiplo 1)
    await publicarDesdeLaUI(GALLETITAS.descripcion);

    // Los dos aparecen en la tabla, para clientes y con su configuración
    await proveedor.goto("/portal-proveedor/publicaciones");
    const alfajor = fila(proveedor, ALFAJOR.descripcion);
    await expect(alfajor).toBeVisible({ timeout: 30000 });
    await expect(alfajor).toContainText("Caja x 12");
    await expect(alfajor).toContainText("Mín. 2 · De a 2");
    await expect(alfajor.getByText("Para clientes", { exact: true })).toBeVisible();
    const galletitas = fila(proveedor, GALLETITAS.descripcion);
    await expect(galletitas).toBeVisible({ timeout: 15000 });
    await expect(galletitas).toContainText("Mín. 1 · De a 1");
    await expect(galletitas.getByText("Para clientes", { exact: true })).toBeVisible();
  });

  test("14.12 la tienda ve los artículos en Marketplace con 'Caja x 12', el precio de su lista y 'Mínimo 2 cajas'", async () => {
    test.setTimeout(150_000);

    const catalogo = await buscarEnCatalogo(tienda, PREFIJO_PUB);
    expect(catalogo.pagination.total).toBe(2);

    // R1: el item es una lista cerrada, sin costo ni otras listas
    for (const item of catalogo.data) {
      expect(Object.keys(item).sort()).toEqual(CLAVES_ITEM_CATALOGO);
    }
    expect(JSON.stringify(catalogo)).not.toMatch(/costo/i);

    const alfajor = tarjetas(tienda, ALFAJOR.descripcion);
    await expect(alfajor).toHaveCount(1, { timeout: 30000 });
    await expect(alfajor).toContainText("Caja x 12");
    await expect(alfajor).toContainText(/\$\s?14\.400 la caja/);
    await expect(alfajor).toContainText(/\(\$\s?1\.200 por unidad\)/);
    await expect(alfajor).toContainText("Mínimo 2 cajas");
    await expect(alfajor).toContainText("De a 2");
    await expect(alfajor).toContainText(NOMBRE_PROVEEDOR);
    await expect(alfajor.getByTestId("stock-catalogo")).toHaveText("Disponible");

    // El otro, con la configuración por defecto: "$9.600 la unidad", sin mínimo
    const galletitas = tarjetas(tienda, GALLETITAS.descripcion);
    await expect(galletitas).toHaveCount(1);
    await expect(galletitas).toContainText(/\$\s?9\.600 la unidad/);
    await expect(galletitas).not.toContainText("Mínimo");
    await expect(galletitas).not.toContainText("por unidad)");

    // El buscador del catálogo achica la lista a ese artículo
    await tienda.getByLabel("Buscar artículos").fill(ALFAJOR.descripcion);
    await expect(tarjetas(tienda, GALLETITAS.descripcion)).toHaveCount(0, {
      timeout: 15000,
    });
    await expect(tarjetas(tienda, ALFAJOR.descripcion)).toHaveCount(1);
  });

  test("14.13 el proveedor pausa uno con la acción masiva y la tienda deja de verlo", async () => {
    test.setTimeout(180_000);

    await proveedor.goto("/portal-proveedor/publicaciones");
    const filaAlfajor = fila(proveedor, ALFAJOR.descripcion);
    await expect(filaAlfajor).toBeVisible({ timeout: 30000 });
    await filaAlfajor.getByRole("checkbox").check({ force: true });
    await proveedor
      .getByRole("button", { name: "Más opciones: 1 seleccionados" })
      .click();
    const patch = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/publicaciones");
    await proveedor.getByRole("menuitem", { name: "Pausar", exact: true }).click();
    expect((await patch).status()).toBe(200);
    await expect(proveedor.getByText("Publicaciones pausadas").first()).toBeVisible({
      timeout: 15000,
    });
    await expect(
      fila(proveedor, ALFAJOR.descripcion).getByText("Pausada", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    // El otro sigue para clientes
    await expect(
      fila(proveedor, GALLETITAS.descripcion).getByText("Para clientes", { exact: true }),
    ).toBeVisible();

    // La tienda, al buscar de nuevo, ya no ve el pausado y sí el otro
    const catalogo = await buscarEnCatalogo(tienda, PREFIJO_PUB);
    expect(catalogo.pagination.total).toBe(1);
    await expect(tarjetas(tienda, GALLETITAS.descripcion)).toHaveCount(1, {
      timeout: 30000,
    });
    await expect(tarjetas(tienda, ALFAJOR.descripcion)).toHaveCount(0);
  });

  test("14.14 la página del proveedor, desde 'Ver catálogo', muestra su nombre y el artículo que sigue publicado", async () => {
    test.setTimeout(150_000);

    await irAMisProveedores(tienda);
    const filaProveedorTienda = fila(tienda, NOMBRE_PROVEEDOR);
    await expect(filaProveedorTienda).toBeVisible({ timeout: 30000 });
    // Es un Button de HeroUI que navega: se lo ubica por su etiqueta, no por el rol
    await filaProveedorTienda
      .getByLabel(`Ver el catálogo de ${NOMBRE_PROVEEDOR}`)
      .filter({ visible: true })
      .first()
      .click();
    await tienda.waitForURL(/\/compras\/marketplace\/proveedores\/\d+$/, {
      timeout: 30000,
    });

    // Cabecera: el nombre del proveedor y el estado del vínculo
    await expect(
      tienda.getByRole("heading", { name: NOMBRE_PROVEEDOR }),
    ).toBeVisible({ timeout: 30000 });
    await expect(tienda.getByText("Vinculado", { exact: true }).first()).toBeVisible();

    // Su catálogo: el artículo activo sí; el pausado no
    await expect(tarjetas(tienda, GALLETITAS.descripcion)).toHaveCount(1, {
      timeout: 30000,
    });
    await expect(tarjetas(tienda, GALLETITAS.descripcion)).toContainText(
      /\$\s?9\.600 la unidad/,
    );
    await expect(tarjetas(tienda, ALFAJOR.descripcion)).toHaveCount(0);
  });

  // ── Pedidos con reserva (SPEC-PROV-005, D27) ───────────────────────────────

  test("preparación de pedidos: sin pedidos abiertos de corridas anteriores, con la revisión apagada y stock para pedir", async () => {
    test.setTimeout(180_000);

    // Lo que dejó una corrida cortada: pedidos abiertos que reservan y la revisión prendida
    await restaurarEntornoDePedidos();
    expect((await perfilDelProveedor()).revisarTodosLosPedidos).toBe(false);

    stockInicial = await stockDeLasGalletitas();
    // La cuenta del disponible es la del servidor: sin pedidos abiertos, lo reservado es 0
    expect(stockInicial.reservadas).toBe(0);
    expect(stockInicial.disponible).toBe(stockInicial.stock);
    expect(
      stockInicial.disponible,
      "las galletitas necesitan al menos 3 unidades (el stock de la fase es 50)",
    ).toBeGreaterThanOrEqual(3);
    cantidadAceptada = Math.floor(stockInicial.disponible) - 1;
    pedidoPendiente = null;
    pedidoAceptado = null;
  });

  test("14.15 la tienda agrega las galletitas al carrito y envía el pedido → queda Pendiente con reserva y baja el disponible", async () => {
    test.setTimeout(240_000);
    expect(stockInicial, "la preparación de pedidos tiene que haber corrido").not.toBeNull();

    await vaciarCarrito();
    await agregarGalletitasAlCarrito(1);
    // El ícono del carrito cuenta el artículo y lleva a la pantalla del carrito
    await expect(tienda.getByTestId("cantidad-carrito")).toHaveText("1");
    await tienda.getByLabel(/^Ir al carrito/).click();
    await tienda.waitForURL(/\/compras\/marketplace\/carrito$/, { timeout: 30000 });
    const seccion = tienda.getByRole("region", { name: `Carrito de ${NOMBRE_PROVEEDOR}` });
    await expect(seccion).toContainText(GALLETITAS.descripcion, { timeout: 30000 });

    const pedido = await enviarPedidoDelCarrito();
    pedidoPendiente = pedido;
    // Sin revisión y sin problemas: queda pendiente y reserva
    expect(pedido.estado).toBe("PENDIENTE");
    expect(pedido.enRevision).toBe(false);
    expect(pedido.hayAReponer).toBe(false);

    // El detalle muestra el estado, lo pedido, lo reservado y el primer hecho de la línea de tiempo
    await expect(tienda.getByText("Pendiente", { exact: true }).first()).toBeVisible();
    await expect(celdaDelRenglon(tienda, 1)).toHaveText("1");
    await expect(celdaDelRenglon(tienda, 2)).toHaveText("1"); // reservado
    await expect(tienda.getByTestId("linea-de-tiempo")).toContainText("Enviaste el pedido");
    const detalle = await detalleDelPedido(pedido.id);
    expect(detalle.estado).toBe("PENDIENTE");
    expect(detalle.renglones).toHaveLength(1);
    expect(detalle.renglones[0]).toMatchObject({ cantidad: 1, reservada: 1, aReponer: 0 });

    // Lo reservado sale del disponible del proveedor (el stock físico no se toca)
    const ahora = await stockDeLasGalletitas();
    expect(ahora.stock).toBe(stockInicial!.stock);
    expect(ahora.reservadas).toBe(stockInicial!.reservadas + 1);
    expect(ahora.disponible).toBe(stockInicial!.disponible - 1);
  });

  test("14.16 la tienda cancela ese pedido → queda Cancelado y se libera lo reservado", async () => {
    test.setTimeout(240_000);
    expect(pedidoPendiente, "14.15 tiene que haber enviado el pedido").not.toBeNull();
    const pedido = pedidoPendiente!;

    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    await tienda.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
    const modal = tienda.getByRole("dialog");
    await expect(modal.getByText("Cancelar el pedido", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    await expect(modal).toContainText(pedido.numeroTexto);
    const patch = esperarMetodo(tienda, "PATCH", "/api/marketplace/pedidos");
    await modal.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
    expect((await patch).status()).toBe(200);
    await expect(tienda.getByText("Pedido cancelado", { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    await expect(tienda.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // Cancelado: sin reserva, sin el botón de cancelar y con el hecho en la línea de tiempo
    await expect(tienda.getByText("Cancelado", { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    await expect(tienda.getByRole("button", { name: "Cancelar pedido", exact: true })).toHaveCount(0);
    await expect(celdaDelRenglon(tienda, 2)).toHaveText("—");
    await expect(tienda.getByTestId("linea-de-tiempo")).toContainText("Cancelaste el pedido");
    expect((await detalleDelPedido(pedido.id)).estado).toBe("CANCELADO");

    // "Mis pedidos" lo muestra cancelado
    await tienda.goto("/compras/marketplace/pedidos");
    await tienda
      .getByPlaceholder(/Buscar en esta página/)
      .filter({ visible: true })
      .first()
      .fill(pedido.numeroTexto);
    await expect(fila(tienda, pedido.numeroTexto)).toContainText("Cancelado", {
      timeout: 30000,
    });

    // Se liberó: el disponible vuelve a ser el de antes
    const ahora = await stockDeLasGalletitas();
    expect(ahora.reservadas).toBe(stockInicial!.reservadas);
    expect(ahora.disponible).toBe(stockInicial!.disponible);

    // El proveedor lo ve en "Cancelados"
    await filaEnLaBandeja("Cancelados", pedido.numeroTexto);
    pedidoPendiente = null;
  });

  test("14.17 con 'Revisar todos los pedidos' prendido, el pedido va a revisión sin reservar; el proveedor lo acepta → Pendiente con reserva", async () => {
    test.setTimeout(300_000);
    expect(stockInicial, "la preparación de pedidos tiene que haber corrido").not.toBeNull();

    // El proveedor prende la revisión desde el perfil comercial (sección "Pedidos")
    await fijarRevisarTodos(true);

    // La tienda pide casi todo el disponible: queda uno solo para el POS (14.19)
    const pedido = await pedirGalletitas(cantidadAceptada);
    pedidoAceptado = pedido;
    expect(pedido.estado).toBe("EN_REVISION");
    expect(pedido.enRevision).toBe(true);
    expect(pedido.motivoRevision).toBe("REVISION_MANUAL");

    // La tienda ve que el proveedor tiene que revisarlo y el motivo en la línea de tiempo
    await expect(
      tienda.getByText(/El proveedor tiene que revisar el pedido antes de aceptarlo/),
    ).toBeVisible();
    await expect(tienda.getByTestId("linea-de-tiempo")).toContainText("Enviaste el pedido");
    await expect(tienda.getByTestId("linea-de-tiempo")).toContainText(
      "El proveedor revisa todos los pedidos",
    );
    await expect(celdaDelRenglon(tienda, 2)).toHaveText("—"); // todavía sin reserva

    // En revisión no reserva: el disponible sigue igual
    const enRevision = await stockDeLasGalletitas();
    expect(enRevision.reservadas).toBe(stockInicial!.reservadas);
    expect(enRevision.disponible).toBe(stockInicial!.disponible);

    // El proveedor lo ve en "En revisión" con el motivo
    const filaPedido = await filaEnLaBandeja("En revisión", pedido.numeroTexto);
    await expect(filaPedido).toContainText("Revisión manual");
    await abrirDetalleDelProveedor(filaPedido, pedido);
    await expect(proveedor.getByText("En revisión: Revisión manual")).toBeVisible({
      timeout: 15000,
    });
    await expect(
      proveedor.getByRole("status").getByText("El proveedor revisa todos los pedidos"),
    ).toBeVisible();

    // Lo acepta: pasa a Pendiente y reserva lo pedido
    const aceptar = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/pedidos");
    await proveedor.getByRole("button", { name: "Aceptar", exact: true }).click();
    expect((await aceptar).status()).toBe(200);
    await expect(proveedor.getByText("Pedido aceptado").first()).toBeVisible({ timeout: 15000 });
    await expect(proveedor.getByText("Pendiente", { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    await expect(proveedor.getByRole("button", { name: "Aceptar", exact: true })).toHaveCount(0);
    await expect(celdaDelRenglon(proveedor, 2)).toHaveText(String(cantidadAceptada));

    // La tienda lo ve pendiente, con la reserva completa
    const detalle = await detalleDelPedido(pedido.id);
    expect(detalle.estado).toBe("PENDIENTE");
    expect(detalle.renglones[0]).toMatchObject({
      cantidad: cantidadAceptada,
      reservada: cantidadAceptada,
      aReponer: 0,
    });
    expect(detalle.lineaDeTiempo.map((e) => e.texto).join(" | ")).toContain("aceptó el pedido");

    // Y el disponible del proveedor bajó lo reservado
    const ahora = await stockDeLasGalletitas();
    expect(ahora.stock).toBe(stockInicial!.stock);
    expect(ahora.reservadas).toBe(stockInicial!.reservadas + cantidadAceptada);
    expect(ahora.disponible).toBe(stockInicial!.disponible - cantidadAceptada);

    // Ya no está en "En revisión": ahora figura en "Pendientes"
    await filaEnLaBandeja("Pendientes", pedido.numeroTexto);
  });

  test("14.18 otro pedido en revisión se rechaza con motivo → la tienda lo ve Rechazado con el motivo", async () => {
    test.setTimeout(300_000);
    expect(pedidoAceptado, "14.17 tiene que haber aceptado el pedido").not.toBeNull();
    const antes = await stockDeLasGalletitas();

    // La revisión sigue prendida: el pedido de la tienda queda en revisión
    const pedido = await pedirGalletitas(1);
    expect(pedido.estado).toBe("EN_REVISION");

    // El proveedor lo abre desde "En revisión" y toca "Rechazar": el motivo es obligatorio
    const filaPedido = await filaEnLaBandeja("En revisión", pedido.numeroTexto);
    await abrirDetalleDelProveedor(filaPedido, pedido);
    await proveedor.getByRole("button", { name: "Rechazar", exact: true }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Rechazar pedido").first()).toBeVisible({ timeout: 15000 });
    const confirmar = modal.getByRole("button", { name: "Rechazar pedido", exact: true });
    await expect(confirmar).toBeDisabled();
    await modal.getByLabel(/Motivo/).fill(MOTIVO_RECHAZO);
    await expect(confirmar).toBeEnabled();
    const patch = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/pedidos");
    await confirmar.click();
    expect((await patch).status()).toBe(200);
    await expect(proveedor.getByText("Pedido rechazado").first()).toBeVisible({ timeout: 15000 });
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
    await expect(proveedor.getByText(MOTIVO_RECHAZO).first()).toBeVisible({ timeout: 15000 });

    // Quedó en "Rechazados"
    await filaEnLaBandeja("Rechazados", pedido.numeroTexto);

    // La tienda lo ve Rechazado con el motivo, en el detalle y en "Mis pedidos"
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByText(`Rechazado: ${MOTIVO_RECHAZO}`, { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(tienda.getByRole("button", { name: "Cancelar pedido", exact: true })).toHaveCount(0);
    const detalle = await detalleDelPedido(pedido.id);
    expect(detalle.estado).toBe("RECHAZADO");
    expect(detalle.motivoRechazo).toBe(MOTIVO_RECHAZO);
    await tienda.goto("/compras/marketplace/pedidos");
    await tienda
      .getByPlaceholder(/Buscar en esta página/)
      .filter({ visible: true })
      .first()
      .fill(pedido.numeroTexto);
    await expect(fila(tienda, pedido.numeroTexto)).toContainText(
      `Rechazado: ${MOTIVO_RECHAZO}`,
      { timeout: 30000 },
    );

    // Nunca reservó: el disponible no se movió
    const ahora = await stockDeLasGalletitas();
    expect(ahora.reservadas).toBe(antes.reservadas);
    expect(ahora.disponible).toBe(antes.disponible);
  });

  test("14.19 el POS del proveedor no vende lo reservado: la tarjeta muestra las reservadas y vender más que el disponible se frena", async () => {
    test.setTimeout(240_000);
    expect(pedidoAceptado, "14.17 tiene que haber aceptado el pedido").not.toBeNull();
    const stock = await stockDeLasGalletitas();
    expect(stock.reservadas).toBe(stockInicial!.reservadas + cantidadAceptada);
    expect(stock.disponible).toBe(1);

    await proveedor.goto("/ventas");
    const buscador = proveedor.locator("#product-search-input");
    await expect(buscador).toBeVisible({ timeout: 30000 });

    /** Saca de la venta lo que haya quedado de otra corrida (la venta se guarda en el navegador). */
    const vaciarVenta = async () => {
      const quitar = proveedor
        .getByRole("button", { name: /^Eliminar E2E Pub/ })
        .filter({ visible: true });
      for (let i = 0; i < 5 && (await quitar.count()); i++) {
        await quitar.first().click();
        await proveedor.waitForTimeout(300);
      }
      await expect(quitar).toHaveCount(0);
    };
    /** Busca por texto en el POS: el panel muestra las tarjetas de los artículos. */
    const buscarEnElPos = async (texto: string) => {
      await buscador.fill(texto);
      await buscador.press("Enter");
    };
    const tarjetaDelPos = (descripcion: string) =>
      proveedor
        .getByRole("button")
        .filter({ hasText: descripcion })
        .filter({ hasText: /Stock:|Disponible:/ })
        .filter({ visible: true })
        .first();

    await vaciarVenta();
    await buscarEnElPos(PREFIJO_PUB);

    // La tarjeta de las galletitas muestra el disponible y las reservadas por pedidos
    const tarjeta = tarjetaDelPos(GALLETITAS.descripcion);
    await expect(tarjeta).toBeVisible({ timeout: 30000 });
    await expect(tarjeta).toContainText(
      `Disponible: ${stock.disponible} (${stock.reservadas} reservadas)`,
    );
    // El alfajor no tiene reservas: se ve como siempre
    const tarjetaAlfajor = tarjetaDelPos(ALFAJOR.descripcion);
    await expect(tarjetaAlfajor).toContainText(/Stock: \d+/);
    await expect(tarjetaAlfajor).not.toContainText("reservada");

    // Una unidad entra (es el único disponible)...
    await tarjeta.click();
    await confirmarEnEspera(proveedor, GALLETITAS.descripcion);
    await expect(
      proveedor
        .getByRole("button", { name: `Eliminar ${GALLETITAS.descripcion}`, exact: true })
        .first(),
    ).toBeAttached({ timeout: 20000 });

    // ...la segunda no: vender más que el disponible lo frena, con las reservadas en el aviso
    // (SPEC-VENT-002: el control es al confirmar la cantidad)
    await buscarEnElPos(GALLETITAS.barras);
    const otraVez = tarjetaDelPos(GALLETITAS.descripcion);
    await expect(otraVez).toBeVisible({ timeout: 30000 });
    await otraVez.click();
    const enEspera = proveedor.getByTestId("articulo-en-espera");
    await expect(enEspera.getByText(GALLETITAS.descripcion, { exact: true })).toBeVisible({
      timeout: 30000,
    });
    const campo = proveedor.locator("#product-quantity-input");
    await expect(campo).toBeFocused();
    await campo.press("Enter");
    await expect(
      proveedor.getByText(/no tiene suficiente stock disponible/).first(),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      proveedor.getByText(`hay ${stock.reservadas} reservadas para pedidos`, { exact: false }).first(),
    ).toBeVisible();

    // El artículo sigue en espera (R5); se descarta con Escape
    await expect(enEspera).toBeVisible();
    await campo.press("Escape");
    await expect(enEspera).toHaveCount(0);

    // La venta no se ensució: sigue con una sola unidad. Se deja limpia para la próxima corrida
    await vaciarVenta();
  });

  test("limpieza: se cancela lo que quedó pendiente y se apaga 'Revisar todos los pedidos' (el entorno queda como estaba)", async () => {
    test.setTimeout(240_000);
    expect(pedidoAceptado, "14.17 tiene que haber aceptado el pedido").not.toBeNull();
    const pedido = pedidoAceptado!;

    // La tienda cancela el pedido aceptado desde su detalle: se libera la reserva
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    await tienda.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
    const modal = tienda.getByRole("dialog");
    const patch = esperarMetodo(tienda, "PATCH", "/api/marketplace/pedidos");
    await modal.getByRole("button", { name: "Cancelar pedido", exact: true }).click();
    expect((await patch).status()).toBe(200);
    await expect(tienda.getByText("Cancelado", { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    expect((await detalleDelPedido(pedido.id)).estado).toBe("CANCELADO");

    // No quedó ningún otro pedido abierto de esta corrida
    expect(await cancelarPedidosAbiertos()).toBe(0);

    // El proveedor apaga la revisión de todos los pedidos
    await fijarRevisarTodos(false);

    // Y el stock quedó como estaba: sin reservas y con el mismo disponible
    const final = await stockDeLasGalletitas();
    expect(final.stock).toBe(stockInicial!.stock);
    expect(final.reservadas).toBe(stockInicial!.reservadas);
    expect(final.disponible).toBe(stockInicial!.disponible);
    await vaciarCarrito();
  });

  // ── Del pedido a la venta (SPEC-PROV-006, D20) ─────────────────────────────

  test("preparación de la venta: sin pedidos abiertos, con stock para facturar, reserva de 3 días y la caja del proveedor abierta", async () => {
    test.setTimeout(240_000);

    await restaurarEntornoDePedidos();
    expect((await perfilDelProveedor()).revisarTodosLosPedidos).toBe(false);

    // La reserva vence a los 3 días (el valor por defecto del perfil); si estaba en otro, se cambia y se restaura al final
    const { diasVigenciaReserva } = await perfilDelProveedor();
    if (diasVigenciaReserva !== DIAS_VIGENCIA) {
      diasVigenciaOriginal = diasVigenciaReserva;
      const r = await proveedor.request.patch("/api/portal-proveedor/perfil", {
        data: { diasVigenciaReserva: DIAS_VIGENCIA },
      });
      expect(r.status(), await r.text()).toBe(200);
    }
    expect((await perfilDelProveedor()).diasVigenciaReserva).toBe(DIAS_VIGENCIA);

    // Stock para facturar: si una corrida anterior dejó poco, se completa a 50 (como lo arma la preparación de los artículos)
    stockAntesDeFacturar = null;
    for (const articulo of [GALLETITAS, ALFAJOR]) {
      const stock = await stockDeArticulo(articulo.barras);
      expect(stock.reservadas, `sin pedidos abiertos no hay reservas de ${articulo.descripcion}`).toBe(0);
      if (stock.stock < 20) await fijarStock(articulo.barras, 50);
    }
    const galletitas = await stockDeArticulo(GALLETITAS.barras);
    const alfajor = await stockDeArticulo(ALFAJOR.barras);
    expect(galletitas.stock).toBeGreaterThanOrEqual(20);
    expect(alfajor.stock).toBeGreaterThanOrEqual(20);
    stockAntesDeFacturar = { galletitas: galletitas.stock, alfajor: alfajor.stock };

    // El POS necesita la caja abierta en el depósito del pedido: se abre si estaba cerrada
    await asegurarCajaAbiertaDelProveedor();
    pedidoFacturado = null;
    pedidoReservaVencida = null;
  });

  test("14.20 el proveedor toca 'Generar venta': el POS abre en modo pedido, reduce un renglón, agrega otro artículo y cobra → el pedido queda Facturado y la tienda lo ve", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(480_000);
    expect(stockAntesDeFacturar, "la preparación de la venta tiene que haber corrido").not.toBeNull();
    const antesG = await stockDeArticulo(GALLETITAS.barras);
    const antesA = await stockDeArticulo(ALFAJOR.barras);

    // La tienda pide 3 galletitas: queda Pendiente con la reserva de 3 días
    const pedido = await pedirGalletitas(3);
    pedidoFacturado = pedido;
    expect(pedido.estado).toBe("PENDIENTE");
    expect((await stockDeArticulo(GALLETITAS.barras)).reservadas).toBe(antesG.reservadas + 3);
    const venceEsperado = diaMes(new Date(Date.now() + DIAS_VIGENCIA * DIA_MS));

    // El proveedor lo abre desde "Pendientes": ve "Reserva hasta el dd/MM" y "Generar venta"
    const filaPedido = await filaEnLaBandeja("Pendientes", pedido.numeroTexto);
    await abrirDetalleDelProveedor(filaPedido, pedido);
    await expect(
      proveedor.getByText(`Reserva hasta el ${venceEsperado}`, { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const condicion = (await pedidoDelProveedor(pedido.id)).condicionPago;

    // La venta del POS se guarda en el navegador: lo que haya quedado de un paso anterior se vacía,
    // porque con un carrito en curso el POS pide confirmar antes de cargar el pedido
    await proveedor.goto("/ventas");
    await expect(proveedor.locator("#product-search-input")).toBeVisible({ timeout: 60000 });
    const restos = await proveedor.evaluate(() => {
      const guardada = localStorage.getItem("venta-storage");
      const items = guardada ? (JSON.parse(guardada)?.state?.items ?? []) : [];
      return (items as { Descripcion?: string; cantidad?: number }[]).map(
        (i) => `${i.Descripcion} x${i.cantidad}`,
      );
    });
    if (restos.length > 0) {
      test.info().annotations.push({
        type: "resto-del-pos",
        description: `El POS tenía en el navegador: ${restos.join(", ")}`,
      });
      const quitar = proveedor.getByRole("button", { name: /^Eliminar (?!pago)/ }).filter({ visible: true });
      for (let i = 0; i < 10 && (await quitar.count()); i++) {
        await quitar.first().click();
        await proveedor.waitForTimeout(300);
      }
      await expect(quitar).toHaveCount(0);
    }
    await proveedor.goto(`/portal-proveedor/pedidos/${pedido.id}`);
    await expect(proveedor.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });

    // "Generar venta" abre el POS en modo pedido
    await proveedor.getByRole("button", { name: "Generar venta", exact: true }).click();
    await proveedor.waitForURL(new RegExp(`/ventas\\?pedido=${pedido.id}$`), { timeout: 90000 });
    const franja = proveedor.getByTestId("franja-pedido");
    await expect(franja).toContainText(`Facturando el pedido ${pedido.numeroTexto}`, {
      timeout: 90000,
    });
    await expect(franja.getByRole("button", { name: "Salir del pedido" })).toBeVisible();
    // La sucursal activa es el depósito del pedido: el cobro no queda bloqueado
    await expect(proveedor.getByText(/Cambiá de sucursal/)).toHaveCount(0);
    // El cliente del pedido está fijo
    await expect(proveedor.getByTestId("cliente-del-pedido")).toContainText("Tienda E2E", {
      timeout: 30000,
    });
    // El renglón del pedido con su cantidad pedida
    const renglonGalletitas = filaDelPos(GALLETITAS.descripcion);
    await expect(renglonGalletitas).toContainText("pedido: 3", { timeout: 30000 });
    await expect(renglonGalletitas.getByRole("spinbutton").first()).toHaveValue("3");

    // Reduce la cantidad: de 3 a 2
    await renglonGalletitas.getByRole("button", { name: "Reducir cantidad" }).click();
    await expect(renglonGalletitas.getByRole("spinbutton").first()).toHaveValue("2");

    // Agrega otro artículo con el buscador (el panel muestra su tarjeta): queda marcado "Agregado"
    const buscador = proveedor.locator("#product-search-input");
    await buscador.fill(ALFAJOR.descripcion);
    await buscador.press("Enter");
    const tarjetaAlfajor = proveedor
      .getByRole("button")
      .filter({ hasText: ALFAJOR.descripcion })
      .filter({ hasText: /Stock:|Disponible:/ })
      .filter({ visible: true })
      .first();
    await expect(tarjetaAlfajor).toBeVisible({ timeout: 30000 });
    await tarjetaAlfajor.click();
    await confirmarEnEspera(proveedor, ALFAJOR.descripcion);
    const renglonAlfajor = filaDelPos(ALFAJOR.descripcion);
    await expect(renglonAlfajor).toBeVisible({ timeout: 30000 });
    await expect(renglonAlfajor).toContainText("Agregado");
    await expect(renglonAlfajor.getByRole("spinbutton").first()).toHaveValue("1");

    // La forma de pago: una condición a cuenta corriente la precarga; se la cambia a efectivo
    // (D19: se puede, con el aviso "La condición del pedido es …") para no dejar deuda en el cliente
    if (condicion !== "ANTICIPADO") {
      await expect(proveedor.getByText("Cta. Cte.").filter({ visible: true }).first()).toBeVisible({
        timeout: 15000,
      });
      await proveedor.getByRole("button", { name: /Eliminar pago/ }).first().click();
      await elegirOpcion(proveedor, "Método", "Efectivo");
    }
    await expect(proveedor.getByLabel("Monto", { exact: true }).first()).toHaveValue(/\d/, {
      timeout: 15000,
    });
    await proveedor.getByRole("button", { name: "Agregar pago" }).click();
    if (condicion !== "ANTICIPADO") {
      await expect(proveedor.getByTestId("aviso-condicion-pedido")).toContainText(
        `La condición del pedido es ${condicion === "CONTRA_ENTREGA" ? "Contra entrega" : "Cuenta corriente"}`,
      );
    }

    // Cobra con el comprobante de siempre (Factura B, no fiscal en este comercio): "Confirmar venta"
    const venta = proveedor.waitForResponse(
      (r) => r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
      { timeout: 60000 },
    );
    await proveedor.getByRole("button", { name: "Confirmar venta" }).click();
    const creada = await venta;
    expect(creada.status(), await creada.text()).toBe(201);
    const enviado = creada.request().postDataJSON() as {
      pedidoB2BId: number;
      detalles: { cantidad: number; precio: number; subtotal: number; descripcion: string }[];
      descuento: number;
    };
    const { comprobante } = (await creada.json()) as {
      comprobante: { id: number; total: number; fiscal?: { estadoVisible: string } };
    };
    expect(enviado.pedidoB2BId).toBe(pedido.id);
    expect(enviado.detalles).toHaveLength(2);
    const dGalletitas = enviado.detalles.find((d) => d.descripcion === GALLETITAS.descripcion);
    const dAlfajor = enviado.detalles.find((d) => d.descripcion === ALFAJOR.descripcion);
    expect(dGalletitas).toMatchObject({ cantidad: 2, precio: GALLETITAS.precio });
    expect(dAlfajor).toMatchObject({ cantidad: 1 });
    const totalEnviado =
      enviado.detalles.reduce((acc, d) => acc + d.subtotal, 0) - enviado.descuento;
    expect(comprobante.total).toBeCloseTo(totalEnviado, 2);
    expect(comprobante.fiscal?.estadoVisible).toBe("No aplica");

    // Al terminar vuelve al detalle del pedido, ahora Facturado
    await proveedor.waitForURL(`**/portal-proveedor/pedidos/${pedido.id}`, { timeout: 90000 });
    await expect(proveedor.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    // Al volver del POS, el detalle ya muestra el pedido facturado (sin recargar)
    const chipFacturado = proveedor.getByText("Facturado", { exact: true }).first();
    await expect(chipFacturado).toBeVisible({ timeout: 30000 });
    // Ya no se puede generar otra venta ni rechazar, y se puede compartir el aviso
    await expect(proveedor.getByRole("button", { name: "Generar venta", exact: true })).toHaveCount(0);
    await expect(proveedor.getByRole("button", { name: "Rechazar", exact: true })).toHaveCount(0);
    await expect(proveedor.getByRole("button", { name: "Compartir aviso" })).toBeVisible();

    // La factura: tipo, número, total y "Ver factura"
    const detalleProveedor = await pedidoDelProveedor(pedido.id);
    expect(detalleProveedor.estado).toBe("FACTURADO");
    expect(detalleProveedor.venta).toMatchObject({ comprobanteId: comprobante.id });
    expect(detalleProveedor.venta!.total).toBeCloseTo(comprobante.total, 2);
    expect(detalleProveedor.venta!.link).toMatch(/\/c\/[A-Za-z0-9_-]{22}$/);
    await expect(
      proveedor.getByRole("heading", { name: "Factura", exact: true }),
    ).toBeVisible();
    await expect(proveedor.getByText(`${detalleProveedor.venta!.tipo} ${detalleProveedor.venta!.numero}`)).toBeVisible();
    await expect(proveedor.getByRole("link", { name: /Ver factura/ })).toHaveAttribute(
      "href",
      detalleProveedor.venta!.link!,
    );

    // Pedido frente a facturado: el renglón reducido (3 → 2) y el artículo agregado
    expect(detalleProveedor.renglones).toHaveLength(2);
    const rGalletitas = fila(proveedor, GALLETITAS.descripcion);
    await expect(rGalletitas.getByRole("cell").nth(1)).toHaveText("3");
    await expect(rGalletitas.getByRole("cell").nth(2)).toHaveText("2");
    await expect(rGalletitas.getByRole("cell").nth(2)).toHaveAttribute("data-diferencia", "true");
    const rAlfajor = fila(proveedor, ALFAJOR.descripcion);
    await expect(rAlfajor.getByText("Agregado", { exact: true })).toBeVisible();
    await expect(rAlfajor.getByRole("cell").nth(1)).toHaveText("—");
    await expect(rAlfajor.getByRole("cell").nth(2)).toHaveText("1");
    await expect(proveedor.getByText("Total facturado")).toBeVisible();

    // El stock bajó lo facturado y la reserva quedó en 0 (con la reserva de las 3 liberada)
    const despuesG = await stockDeArticulo(GALLETITAS.barras);
    const despuesA = await stockDeArticulo(ALFAJOR.barras);
    expect(despuesG.stock).toBe(antesG.stock - 2);
    expect(despuesG.reservadas).toBe(antesG.reservadas);
    expect(despuesG.disponible).toBe(antesG.disponible - 2);
    expect(despuesA.stock).toBe(antesA.stock - 1);
    expect(despuesA.reservadas).toBe(antesA.reservadas);

    // La bandeja del proveedor: ya no está en "Pendientes" y sí en "Facturados"
    await filaEnLaBandeja("Facturados", pedido.numeroTexto);

    // La tienda: "Mis pedidos" lo muestra Facturado
    await tienda.goto("/compras/marketplace/pedidos");
    await tienda
      .getByPlaceholder(/Buscar en esta página/)
      .filter({ visible: true })
      .first()
      .fill(pedido.numeroTexto);
    await expect(fila(tienda, pedido.numeroTexto)).toContainText("Facturado", { timeout: 30000 });

    // El detalle de la tienda: chip, la factura con su link, lo facturado frente a lo pedido y el agregado
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    await expect(tienda.getByText("Facturado", { exact: true }).first()).toBeVisible();
    const tarjetaFactura = tienda.getByTestId("tarjeta-factura");
    await expect(tarjetaFactura).toContainText(
      `${detalleProveedor.venta!.tipo} ${detalleProveedor.venta!.numero}`,
    );
    // Es un Button de HeroUI con `as="a"`: se lo ubica por la etiqueta, no por el rol
    const verFactura = tarjetaFactura.locator("a", { hasText: "Ver factura" });
    await expect(verFactura).toBeVisible();
    await expect(verFactura).toHaveAttribute("href", detalleProveedor.venta!.link!);
    const tabla = tienda.getByTestId("tabla-facturado");
    const tGalletitas = tabla.getByRole("row").filter({ hasText: GALLETITAS.descripcion });
    await expect(tGalletitas.getByRole("cell").nth(1)).toHaveText("3");
    await expect(tGalletitas.getByRole("cell").nth(2)).toHaveText("2");
    await expect(tGalletitas).toContainText("Menos de lo pedido");
    const tAlfajor = tabla.getByRole("row").filter({ hasText: ALFAJOR.descripcion });
    await expect(tAlfajor).toContainText("Agregado");
    await expect(tAlfajor.getByRole("cell").nth(1)).toHaveText("—");
    await expect(tAlfajor.getByRole("cell").nth(2)).toHaveText("1");
    // Ya no se puede cancelar un pedido facturado
    await expect(tienda.getByRole("button", { name: "Cancelar pedido", exact: true })).toHaveCount(0);
    const detalleTienda = await jsonOk<{
      estado: string;
      factura: { link: string | null; corrigiendo: boolean; total: number } | null;
    }>(await tienda.request.get(`/api/marketplace/pedidos?Id=${pedido.id}`));
    expect(detalleTienda.estado).toBe("FACTURADO");
    expect(detalleTienda.factura?.link).toBe(detalleProveedor.venta!.link);
    expect(detalleTienda.factura?.corrigiendo).toBe(false);

    // El link de la factura abre sin sesión y muestra el total
    const anonimo = await browser.newContext({ baseURL });
    try {
      const publica = await anonimo.newPage();
      await publica.goto(new URL(detalleProveedor.venta!.link!).pathname);
      await expect(publica.getByText(/Descargar PDF/).first()).toBeVisible({ timeout: 60000 });
    } finally {
      await anonimo.close();
    }
  });

  test("14.21 con la reserva vencida el proveedor ve 'Reserva vencida el dd/MM' y 'Volver a reservar' la renueva", async () => {
    test.setTimeout(420_000);
    expect(stockAntesDeFacturar, "la preparación de la venta tiene que haber corrido").not.toBeNull();
    const antes = await stockDeArticulo(GALLETITAS.barras);

    // La tienda pide 2 galletitas: Pendiente con la reserva de 3 días
    const pedido = await pedirGalletitas(2);
    pedidoReservaVencida = pedido;
    expect(pedido.estado).toBe("PENDIENTE");
    expect((await stockDeArticulo(GALLETITAS.barras)).reservadas).toBe(antes.reservadas + 2);
    const antesDelVencimiento = await pedidoDelProveedor(pedido.id);
    expect(antesDelVencimiento.reserva.vencida).toBe(false);
    expect(antesDelVencimiento.reserva.venceEn).not.toBeNull();

    // Se hace vencer la reserva de ESTE pedido (ayer) y corre la tarea diaria, que libera las vencidas
    const ayer = new Date(Date.now() - DIA_MS);
    await vencerLaReservaDelPedido(pedido.id, ayer);
    const cron = await correrTareaDeReservas();
    expect(cron.liberadas).toBeGreaterThanOrEqual(1);

    // La reserva se liberó: el disponible vuelve al de antes y el pedido sigue Pendiente, con la reserva vencida
    const liberado = await stockDeArticulo(GALLETITAS.barras);
    expect(liberado.reservadas).toBe(antes.reservadas);
    expect(liberado.disponible).toBe(antes.disponible);
    const vencido = await pedidoDelProveedor(pedido.id);
    expect(vencido.estado).toBe("PENDIENTE");
    expect(vencido.reserva.vencida).toBe(true);

    // El proveedor lo ve: "Reserva vencida el dd/MM" y "Volver a reservar"
    await proveedor.goto(`/portal-proveedor/pedidos/${pedido.id}`);
    await expect(proveedor.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    await expect(
      proveedor.getByText(`Reserva vencida el ${diaMes(ayer)}`, { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await expect(celdaDelRenglon(proveedor, 2)).toHaveText("0");

    // La tienda ve el aviso de que la reserva venció
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByTestId("aviso-reserva-vencida")).toBeVisible({ timeout: 30000 });

    // "Volver a reservar" reserva de nuevo con un vencimiento nuevo (hoy + 3 días)
    const venceEsperado = diaMes(new Date(Date.now() + DIAS_VIGENCIA * DIA_MS));
    const patch = esperarMetodo(proveedor, "PATCH", "/api/portal-proveedor/pedidos");
    await proveedor.getByRole("button", { name: "Volver a reservar" }).click();
    expect((await patch).status()).toBe(200);
    await expect(proveedor.getByText("Reserva renovada").first()).toBeVisible({ timeout: 15000 });
    await expect(
      proveedor.getByText(`Reserva hasta el ${venceEsperado}`, { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(proveedor.getByRole("button", { name: "Volver a reservar" })).toHaveCount(0);
    await expect(celdaDelRenglon(proveedor, 2)).toHaveText("2");

    // Reservó de nuevo: lo reservado vuelve a salir del disponible y la reserva ya no figura vencida
    const renovado = await stockDeArticulo(GALLETITAS.barras);
    expect(renovado.reservadas).toBe(antes.reservadas + 2);
    expect(renovado.disponible).toBe(antes.disponible - 2);
    const despues = await pedidoDelProveedor(pedido.id);
    expect(despues.estado).toBe("PENDIENTE");
    expect(despues.reserva.vencida).toBe(false);
    expect(despues.renglones[0]).toMatchObject({ cantidad: 2, reservada: 2 });

    // La tienda ya no ve el aviso y el detalle tiene la reserva completa
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({
      timeout: 30000,
    });
    await expect(tienda.getByTestId("aviso-reserva-vencida")).toHaveCount(0);
    expect((await detalleDelPedido(pedido.id)).renglones[0]).toMatchObject({
      cantidad: 2,
      reservada: 2,
      aReponer: 0,
    });
  });

  test("limpieza de la venta: se cancela el pedido con reserva, se restaura el stock y se cierra la caja que abrió la fase", async () => {
    test.setTimeout(300_000);

    // El pedido de 14.21 sigue Pendiente con reserva: la tienda lo cancela (se libera)
    expect(await cancelarPedidosAbiertos()).toBeGreaterThanOrEqual(pedidoReservaVencida ? 1 : 0);
    expect(await cancelarPedidosAbiertos()).toBe(0);
    expect((await stockDeArticulo(GALLETITAS.barras)).reservadas).toBe(0);
    expect((await stockDeArticulo(ALFAJOR.barras)).reservadas).toBe(0);

    // El stock queda como estaba antes de facturar
    await restaurarStockDeLaVenta();
    expect(stockAntesDeFacturar).not.toBeNull();
    expect((await stockDeArticulo(GALLETITAS.barras)).stock).toBe(stockAntesDeFacturar!.galletitas);
    expect((await stockDeArticulo(ALFAJOR.barras)).stock).toBe(stockAntesDeFacturar!.alfajor);

    // Los días de vigencia vuelven al valor original, si la fase los cambió
    if (diasVigenciaOriginal !== null) {
      const r = await proveedor.request.patch("/api/portal-proveedor/perfil", {
        data: { diasVigenciaReserva: diasVigenciaOriginal },
      });
      expect(r.status(), await r.text()).toBe(200);
      diasVigenciaOriginal = null;
    }

    // La caja del proveedor, si la abrió la fase, se cierra
    await cerrarCajaSiLaAbrioLaFase();
    expect(cajaAbiertaPorLaFase).toBe(false);
    await vaciarCarrito();
  });

  // ── Zonas de reparto y fecha de entrega (SPEC-PROV-007, D15) ───────────────

  test("preparación del reparto: sin zonas ni pedidos abiertos, la localidad de la tienda a la vista y el retiro ofrecido", async () => {
    test.setTimeout(240_000);

    await restaurarEntornoDePedidos();
    entregaTienda = await leerEntregaDeLaTienda();
    zonaE2E = null;
    pedidoConZona = null;
    pedidoParaRetirar = null;

    // La configuración y el retiro de antes. Si quedó una zona de la fase de una corrida cortada, la
    // configuración leída puede venir sucia (el corte de la fase): se parte de la de fábrica
    const restos = await zonasDeLaFase();
    const configuracion = await leerConfiguracionReparto();
    expect(configuracion.tienePerfil, "el proveedor E2E necesita su perfil comercial").toBe(true);
    const sucia = restos.length > 0 || configuracion.horarioCorte === CORTE_E2E;
    repartoOriginal = {
      configuracion: {
        horarioCorte: sucia ? null : configuracion.horarioCorte,
        diasPreparacion: sucia ? 1 : configuracion.diasPreparacion,
        diasEntregaFueraZona: sucia ? null : configuracion.diasEntregaFueraZona,
        fechasSinReparto: configuracion.fechasSinReparto,
      },
      permiteRetiro: await leerPermiteRetiro(),
    };

    // D6: el proveedor E2E no tiene zonas (el resto de la fase corre sin ellas)
    await borrarZonasDeLaFase();
    const { data: activas } = await jsonOk<{ data: ZonaApi[] }>(
      await proveedor.request.get(`${URL_ZONAS}?limit=100`),
    );
    expect(activas, "el proveedor E2E no debería tener zonas fuera de la fase").toHaveLength(0);
    const { hayZonas } = await leerConfiguracionReparto();
    expect(hayZonas).toBe(false);

    // El retiro lo ofrece el proveedor mientras dura el paso (se restaura al final)
    if (!repartoOriginal.permiteRetiro) await fijarPermiteRetiro(true);
    expect(await leerPermiteRetiro()).toBe(true);
  });

  test("14.22 el proveedor crea 'E2E Zona' con todos los días y la localidad de la tienda; esa localidad ya no se puede elegir en otra zona", async () => {
    test.setTimeout(240_000);
    expect(entregaTienda, "la preparación del reparto tiene que haber corrido").not.toBeNull();
    const { localidad, detalle, localidadId } = entregaTienda!;

    await proveedor.goto("/portal-proveedor/reparto");
    await expect(proveedor.getByRole("tab", { name: "Zonas" })).toHaveAttribute("aria-selected", "true", {
      timeout: 30000,
    });
    const nueva = proveedor
      .getByRole("button", { name: "Nueva zona", exact: true })
      .filter({ visible: true })
      .first();
    await expect(nueva).toBeVisible({ timeout: 30000 });
    await nueva.click();

    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Nueva zona", { exact: true })).toBeVisible({ timeout: 15000 });
    await modal.getByLabel("Nombre de la zona").fill(ZONA_E2E);
    for (const dia of NOMBRES_DIA_E2E) {
      await modal.locator("label").filter({ hasText: new RegExp(`^${dia}$`) }).click();
      await expect(modal.getByRole("checkbox", { name: dia })).toBeChecked();
    }
    // La localidad de la tienda: se busca por nombre y se elige la de su departamento y provincia
    await modal.getByLabel("Buscar localidad").fill(localidad);
    const resultados = modal.getByRole("list", { name: "Resultados de la búsqueda" });
    const opcion = resultados.getByRole("button").filter({ hasText: detalle }).first();
    await expect(opcion).toBeVisible({ timeout: 30000 });
    await opcion.click();
    await expect(modal.getByText("Localidades de la zona (1)")).toBeVisible();

    const guardado = esperarMetodo(proveedor, "POST", URL_ZONAS);
    await modal.getByRole("button", { name: "Crear zona", exact: true }).click();
    const r = await guardado;
    expect(r.status(), await r.text()).toBe(201);
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // La fila de la tabla: el nombre, los siete días y su localidad
    const filaZona = fila(proveedor, ZONA_E2E);
    await expect(filaZona).toBeVisible({ timeout: 30000 });
    await expect(filaZona).toContainText("1 localidad");
    await expect(filaZona).toContainText("Lun");
    await expect(filaZona).toContainText("Dom");

    // Quedó guardada con los siete días y con esa localidad
    const zonas = await zonasDeLaFase();
    expect(zonas).toHaveLength(1);
    zonaE2E = zonas[0];
    expect(zonaE2E.estaEliminado).toBe(false);
    expect(zonaE2E.diasReparto).toEqual(DIAS_REPARTO_E2E);
    expect(zonaE2E.localidades.map((l) => l.id)).toEqual([localidadId]);

    // Una localidad está en una sola zona: en otra zona nueva sale marcada y no se deja elegir
    await nueva.click();
    const otra = proveedor.getByRole("dialog");
    await expect(otra.getByText("Nueva zona", { exact: true })).toBeVisible({ timeout: 15000 });
    await otra.getByLabel("Buscar localidad").fill(localidad);
    const ocupada = otra
      .getByRole("list", { name: "Resultados de la búsqueda" })
      .getByRole("button")
      .filter({ hasText: detalle })
      .first();
    await expect(ocupada).toBeVisible({ timeout: 30000 });
    await expect(ocupada).toContainText(`En la zona ${ZONA_E2E}`);
    await expect(ocupada).toBeDisabled();
    await otra.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
  });

  test("14.23 en Configuración el proveedor pone corte 23:59 y preparación 1 y la vista previa dice la fecha", async () => {
    test.setTimeout(240_000);
    expect(zonaE2E, "14.22 tiene que haber creado la zona").not.toBeNull();
    const { localidad, detalle } = entregaTienda!;

    await proveedor.goto("/portal-proveedor/reparto");
    const tab = proveedor.getByRole("tab", { name: "Configuración" });
    await expect(tab).toBeVisible({ timeout: 30000 });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(proveedor.getByLabel("Horario de corte")).toBeVisible({ timeout: 30000 });
    // Con una zona cargada, el aviso de "Cargá al menos una zona" (D13) ya no sale
    await expect(
      proveedor.getByText("Cargá al menos una zona para que tus clientes vean la fecha."),
    ).toHaveCount(0);

    await proveedor.getByLabel("Horario de corte").fill(CORTE_E2E);
    await proveedor.getByLabel("Días de preparación").fill(String(PREPARACION_E2E));
    const guardado = esperarMetodo(proveedor, "PUT", URL_CONFIGURACION);
    await proveedor.getByRole("button", { name: "Guardar configuración", exact: true }).click();
    const r = await guardado;
    expect(r.status(), await r.text()).toBe(200);
    await expect(proveedor.getByText("Configuración guardada").first()).toBeVisible({ timeout: 15000 });

    const guardada = await leerConfiguracionReparto();
    expect(guardada).toMatchObject({
      horarioCorte: CORTE_E2E,
      diasPreparacion: PREPARACION_E2E,
      diasEntregaFueraZona: null,
      hayZonas: true,
    });

    // Vista previa con la localidad de la tienda y la hora de ahora: la frase dice la fecha
    const vista = proveedor.getByRole("region", { name: "Vista previa" });
    await expect(vista).toBeVisible();
    const inicio = new Date();
    await vista.getByRole("combobox", { name: /Localidad del cliente/ }).fill(localidad);
    const opcion = proveedor.getByRole("option").filter({ hasText: detalle }).first();
    await expect(opcion).toBeVisible({ timeout: 30000 });
    await opcion.click();
    const fechas = esperados(inicio, "REPARTO", (e) => e.fecha);
    await expect(vista.getByRole("status")).toContainText(`Un pedido de ${localidad} que entra hoy a las`, {
      timeout: 30000,
    });
    const frase = (await vista.getByRole("status").innerText()).replace(/\s+/g, " ");
    expect(
      fechas.some((f) => f !== null && frase.includes(` llega el ${textoDia(f)}`)),
      `la frase "${frase}" tiene que decir ${fechas.map((f) => f && textoDia(f)).join(" o ")}`,
    ).toBe(true);
    // Y lo que ve la tienda en el carrito
    const textos = esperados(inicio, "REPARTO", (e) => textoCarrito(e));
    expect(textos.some((t) => t !== null && frase.includes(t)), frase).toBe(true);

    // Momentos fijos (hora Argentina), lejos de hoy y de cualquier fecha sin reparto: el corte es
    // estricto. Un lunes a las 10 h entra ese día y llega el martes; a las 23:59 ya es del día siguiente
    for (const [momento, cuando, llega] of [
      ["2030-01-07T10:00", "el lunes 7/1 a las 10 h", "martes 8/1"],
      ["2030-01-07T23:59", "el lunes 7/1 a las 23:59 h", "miércoles 9/1"],
    ] as const) {
      await vista.getByLabel("Momento del pedido").fill(momento);
      await expect(vista.getByRole("status")).toContainText(
        `Un pedido de ${localidad} que entra ${cuando} llega el ${llega}`,
        { timeout: 30000 },
      );
    }
  });

  test("14.24 la tienda ve en el carrito 'Si pedís antes de las 23:59 h, te llega el …', envía el pedido y queda con esa fecha y esa zona", async () => {
    test.setTimeout(300_000);
    expect(zonaE2E, "14.22 tiene que haber creado la zona").not.toBeNull();

    const inicio = new Date();
    const seccion = await armarCarritoDeGalletitas();
    // El texto de entrega va debajo del total: lo calcula el servidor con la misma función
    const entrega = seccion.getByTestId("entrega-carrito");
    await expect(entrega).toBeVisible({ timeout: 30000 });
    const textoDelCarrito = (await entrega.innerText()).trim();
    expect(
      esperados(inicio, "REPARTO", (e) => textoCarrito(e)),
      "el texto del carrito",
    ).toContain(textoDelCarrito);
    expect(textoDelCarrito).toMatch(/^(Si pedís antes de las 23:59 h, te llega el|Te llega el) /);

    // Se envía y el pedido guarda la fecha y la zona (D8)
    const pedido = await enviarPedidoDelCarrito();
    pedidoConZona = pedido;
    expect(pedido.estado).toBe("PENDIENTE");
    const entregaApi = await entregaDelPedidoTienda(pedido.id);
    const fechas = esperados(inicio, "REPARTO", (e) => e.fecha);
    expect(entregaApi.fecha, "la fecha guardada").not.toBeNull();
    expect(fechas).toContain(entregaApi.fecha);
    expect(entregaApi.zonaId).toBe(zonaE2E!.id);
    expect(entregaApi.zonaNombre).toBe(ZONA_E2E);
    const textoEsperado = textoPedido({ fecha: entregaApi.fecha, formaEntrega: "REPARTO", zonaId: zonaE2E!.id });
    expect(textoEsperado).toBe(`Entrega estimada: ${textoDia(entregaApi.fecha!)}`);
    expect(entregaApi.texto).toBe(textoEsperado);
    // Lo que dijo el carrito es la misma fecha que se guardó
    expect(textoDelCarrito.endsWith(`e llega el ${textoDia(entregaApi.fecha!)}`)).toBe(true);

    // El detalle de la tienda (donde cae después de enviar) muestra "Entrega estimada: …"
    await expect(tienda.getByTestId("fecha-entrega-pedido")).toHaveText(textoEsperado!, { timeout: 30000 });

    // Mis pedidos lo muestra en la columna "Entrega"
    await tienda.goto("/compras/marketplace/pedidos");
    await tienda.getByPlaceholder(/Buscar en esta página/).filter({ visible: true }).first().fill(pedido.numeroTexto);
    const filaTienda = fila(tienda, pedido.numeroTexto);
    await expect(filaTienda).toBeVisible({ timeout: 30000 });
    await expect(filaTienda.getByTestId(`fecha-entrega-${pedido.id}`)).toHaveText(textoEsperado!);
    await expect(filaTienda).toContainText("Entrega estimada: ");

    // El proveedor lo ve en su bandeja con la fecha y la zona, y en el detalle
    const filaProveedor = await filaEnLaBandeja("Pendientes", pedido.numeroTexto);
    await expect(filaProveedor).toContainText(textoDia(entregaApi.fecha!));
    await expect(filaProveedor).toContainText(ZONA_E2E);
    expect(await entregaDelPedidoProveedor(pedido.id)).toMatchObject({
      fecha: entregaApi.fecha,
      zonaId: zonaE2E!.id,
      zonaNombre: ZONA_E2E,
      texto: textoEsperado,
    });
    await abrirDetalleDelProveedor(filaProveedor, pedido);
    await expect(proveedor.getByText(textoEsperado!, { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByText("Zona de reparto", { exact: true })).toBeVisible();
    await expect(proveedor.getByText(ZONA_E2E, { exact: true }).first()).toBeVisible();
  });

  test("14.25 la página del proveedor dice 'Reparte en tu zona: …' con los días y el corte de su zona", async () => {
    test.setTimeout(150_000);
    expect(zonaE2E, "14.22 tiene que haber creado la zona").not.toBeNull();

    // La zona no depende de la hora: lo esperado sale de la misma función
    const esperado = textoZonaTienda(calcularEsperado(new Date(), "REPARTO"));
    expect(esperado).toBe(
      "Reparte en tu zona: lunes, martes, miércoles, jueves, viernes, sábado y domingo · Corte 23:59 h",
    );

    const respuesta = esperarGet(
      tienda,
      `/api/marketplace/proveedores/${entregaTienda!.proveedorTenantId}`,
    );
    await tienda.goto(`/compras/marketplace/proveedores/${entregaTienda!.proveedorTenantId}`);
    const r = await respuesta;
    expect(r.status(), await r.text()).toBe(200);
    expect(((await r.json()) as { repartoEnTuZona: string | null }).repartoEnTuZona).toBe(esperado);
    await expect(tienda.getByRole("heading", { name: NOMBRE_PROVEEDOR })).toBeVisible({ timeout: 30000 });
    await expect(tienda.getByTestId("reparto-en-tu-zona")).toHaveText(esperado!, { timeout: 30000 });
  });

  test("14.26 con retiro en el local, el carrito dice 'Listo para retirar en … desde …' y el pedido guarda la fecha sin zona", async () => {
    test.setTimeout(300_000);
    expect(zonaE2E, "14.22 tiene que haber creado la zona").not.toBeNull();
    const { deposito } = entregaTienda!;

    const inicio = new Date();
    const seccion = await armarCarritoDeGalletitas();
    const entrega = seccion.getByTestId("entrega-carrito");
    await expect(entrega).toBeVisible({ timeout: 30000 });
    // El proveedor ofrece retiro (lo prendió la preparación): "Lo retiro en {depósito}"
    await seccion.getByRole("radio", { name: `Lo retiro en ${deposito}` }).check();
    await expect(entrega).toContainText("Listo para retirar en", { timeout: 30000 });
    const textoDelCarrito = (await entrega.innerText()).trim();
    expect(
      esperados(inicio, "RETIRO", (e) => textoCarrito(e, { sucursalRetiro: deposito })),
      "el texto del retiro",
    ).toContain(textoDelCarrito);
    expect(textoDelCarrito).toMatch(new RegExp(`^Listo para retirar en ${deposito} desde el `));

    const pedido = await enviarPedidoDelCarrito();
    pedidoParaRetirar = pedido;
    const entregaApi = await entregaDelPedidoTienda(pedido.id);
    expect(entregaApi.fecha).not.toBeNull();
    expect(esperados(inicio, "RETIRO", (e) => e.fecha)).toContain(entregaApi.fecha);
    // El retiro no usa zona (D11)
    expect(entregaApi.zonaId).toBeNull();
    expect(entregaApi.zonaNombre).toBeNull();
    const texto = `Para retirar desde el ${textoDia(entregaApi.fecha!)}`;
    expect(entregaApi.texto).toBe(texto);
    expect(textoDelCarrito).toBe(`Listo para retirar en ${deposito} desde el ${textoDia(entregaApi.fecha!)}`);
    await expect(tienda.getByTestId("fecha-entrega-pedido")).toHaveText(texto, { timeout: 30000 });
    // El proveedor lo ve en su bandeja: la fecha de retiro y ninguna zona
    const filaProveedor = await filaEnLaBandeja("Pendientes", pedido.numeroTexto);
    await expect(filaProveedor).toContainText(textoDia(entregaApi.fecha!));
    expect(await entregaDelPedidoProveedor(pedido.id)).toMatchObject({ fecha: entregaApi.fecha, zonaId: null, texto });
  });

  test("limpieza del reparto: se cancelan los pedidos, se desactiva y se borra la zona y se restaura la configuración (el resto de la fase sigue sin zonas)", async () => {
    test.setTimeout(300_000);
    expect(zonaE2E, "14.22 tiene que haber creado la zona").not.toBeNull();
    expect(pedidoConZona, "14.24 tiene que haber enviado el pedido").not.toBeNull();
    expect(pedidoParaRetirar, "14.26 tiene que haber enviado el pedido").not.toBeNull();
    const zona = zonaE2E!;

    // La tienda cancela lo que envió la fase (libera la reserva de las galletitas)
    expect(await cancelarPedidosAbiertos()).toBeGreaterThanOrEqual(2);
    expect(await cancelarPedidosAbiertos()).toBe(0);
    expect((await detalleDelPedido(pedidoConZona!.id)).estado).toBe("CANCELADO");
    expect((await detalleDelPedido(pedidoParaRetirar!.id)).estado).toBe("CANCELADO");

    // El proveedor desactiva la zona: se liberan sus localidades
    await proveedor.goto("/portal-proveedor/reparto");
    const filaZona = fila(proveedor, ZONA_E2E);
    await expect(filaZona).toBeVisible({ timeout: 30000 });
    await filaZona.getByRole("button", { name: `Desactivar ${ZONA_E2E}` }).click();
    const confirmar = proveedor.getByRole("dialog");
    await expect(confirmar).toContainText(/Se libera su localidad/, { timeout: 15000 });
    const baja = esperarMetodo(proveedor, "DELETE", URL_ZONAS);
    await confirmar.getByRole("button", { name: "Desactivar", exact: true }).click();
    const r = await baja;
    expect(r.status(), await r.text()).toBe(200);
    expect(await r.json()).toMatchObject({ estaEliminado: true, localidadesLiberadas: 1 });
    await expect(proveedor.getByText("Zona desactivada").first()).toBeVisible({ timeout: 15000 });
    const { data: ocupadas } = await jsonOk<{ data: unknown[] }>(
      await proveedor.request.get(`${URL_ZONAS}?localidades=ocupadas`),
    );
    expect(ocupadas).toHaveLength(0);

    // Con un pedido que guardó la zona, el borrado definitivo se frena con un mensaje claro (FK Restrict)
    const frenado = await proveedor.request.delete(`${URL_ZONAS}?Id=${zona.id}&permanente=true`);
    expect(frenado.status()).toBe(409);
    expect(await frenado.text()).toContain("hay pedidos que usan esta zona");
    // Los pedidos de la fase (cancelados) sueltan la zona y entonces se borra de verdad
    expect(await soltarLaZonaDeLosPedidos(zona.id)).toBe(1);
    const borrado = await proveedor.request.delete(`${URL_ZONAS}?Id=${zona.id}&permanente=true`);
    expect(borrado.status(), await borrado.text()).toBe(200);
    expect(await zonasDeLaFase()).toHaveLength(0);

    // La configuración y el retiro vuelven a como estaban
    const original = repartoOriginal!;
    await restaurarConfiguracionDeReparto();
    const restaurada = await leerConfiguracionReparto();
    expect(restaurada).toMatchObject({ ...original.configuracion, hayZonas: false });
    expect(await leerPermiteRetiro()).toBe(original.permiteRetiro);

    // D6: sin zonas, la tienda no ve fecha ni "Reparte en tu zona"
    const pagina = await jsonOk<{ repartoEnTuZona: string | null }>(
      await tienda.request.get(`/api/marketplace/proveedores/${entregaTienda!.proveedorTenantId}`),
    );
    expect(pagina.repartoEnTuZona).toBeNull();
    zonaE2E = null;
    await vaciarCarrito();
  });

  // ── Entregas y hoja de carga (SPEC-PROV-008, D23) ──────────────────────────

  type Factura = { comprobanteId: number; total: number };
  let pedidoCarga1: PedidoEnviado | null = null;
  let pedidoCarga2: PedidoEnviado | null = null;
  let facturaCarga1: Factura | null = null;
  let facturaCarga2: Factura | null = null;
  let cargaE2E: { id: number; numero: number } | null = null;
  let pedidoRetiro: PedidoEnviado | null = null;
  let facturaRetiro: Factura | null = null;

  /** Hoy en hora Argentina, "AAAA-MM-DD" (la fecha que propone "Armar carga"). */
  const hoyArgentinaE2E = () =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

  /** Mis pedidos de la tienda con la búsqueda hecha: la fila del pedido. */
  async function filaEnMisPedidos(numeroTexto: string) {
    await tienda.goto("/compras/marketplace/pedidos");
    await tienda
      .getByPlaceholder(/Buscar en esta página/)
      .filter({ visible: true })
      .first()
      .fill(numeroTexto);
    const f = fila(tienda, numeroTexto);
    await expect(f).toBeVisible({ timeout: 30000 });
    return f;
  }

  /** El detalle del pedido en el portal del proveedor, con su cabecera cargada. */
  async function abrirPedidoDelProveedor(pedido: PedidoEnviado) {
    await proveedor.goto(`/portal-proveedor/pedidos/${pedido.id}`);
    await expect(proveedor.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({ timeout: 30000 });
  }

  /** El detalle del pedido en Mis pedidos de la tienda, con su cabecera cargada. */
  async function abrirPedidoDeLaTienda(pedido: PedidoEnviado) {
    await tienda.goto(`/compras/marketplace/pedidos/${pedido.id}`);
    await expect(tienda.getByRole("heading", { name: pedido.numeroTexto })).toBeVisible({ timeout: 30000 });
  }

  /** El detalle de la carga en el portal, con su cabecera cargada. */
  async function abrirCarga(carga: { id: number; numero: number }) {
    await proveedor.goto(`/portal-proveedor/entregas/cargas/${carga.id}`);
    await expect(proveedor.getByRole("heading", { name: `Carga N.º ${carga.numero}` })).toBeVisible({
      timeout: 60000,
    });
  }

  /** Abre la pestaña "Paradas" de la carga y devuelve la parada de ese pedido. */
  async function paradaDelPedido(pedido: PedidoEnviado) {
    const tab = proveedor.getByRole("tab", { name: /^Paradas/ });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const parada = proveedor.locator('[data-testid^="parada-"]').filter({ hasText: pedido.numeroTexto });
    await expect(parada).toBeVisible({ timeout: 30000 });
    return parada;
  }

  test("preparación de las entregas: sin pedidos ni cargas abiertas, contra entrega y retiro ofrecidos, stock para facturar, la deuda de la tienda cobrada y la caja abierta", async () => {
    test.setTimeout(480_000);

    await prepararLasEntregas();

    pedidoCarga1 = pedidoCarga2 = pedidoRetiro = null;
    facturaCarga1 = facturaCarga2 = facturaRetiro = null;
    cargaE2E = null;
  });

  test("14.27 la tienda pide dos pedidos y el proveedor los factura (contra entrega, reparto): el stock baja lo facturado y quedan para entregar", async () => {
    test.setTimeout(480_000);
    expect(entregasOriginales, "la preparación de las entregas tiene que haber corrido").not.toBeNull();
    const antesG = await stockDeArticulo(GALLETITAS.barras);
    const antesA = await stockDeArticulo(ALFAJOR.barras);

    // La tienda pide 3 y 2 galletitas (Pendiente, con reserva)
    const p1 = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: 3 }], "REPARTO");
    const p2 = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: 2 }], "REPARTO");
    pedidoCarga1 = p1;
    pedidoCarga2 = p2;
    expect((await stockDeArticulo(GALLETITAS.barras)).reservadas).toBe(antesG.reservadas + 5);

    // El proveedor los factura desde su depósito: el primero suma 1 alfajor al facturar
    facturaCarga1 = await facturarPedidoDelProveedor(p1, [{ barras: ALFAJOR.barras, cantidad: 1, precio: ALFAJOR.precio }]);
    facturaCarga2 = await facturarPedidoDelProveedor(p2);
    expect(facturaCarga1.total).toBeCloseTo(3 * GALLETITAS.precio + ALFAJOR.precio, 2);
    expect(facturaCarga2.total).toBeCloseTo(2 * GALLETITAS.precio, 2);

    // Facturados: contra entrega, con la factura sin cobrar (la cuenta corriente la debe entera)
    for (const [pedido, factura] of [
      [p1, facturaCarga1],
      [p2, facturaCarga2],
    ] as const) {
      const proveedorApi = await pedidoParaEntregas(pedido.id);
      expect(proveedorApi.estado).toBe("FACTURADO");
      expect(proveedorApi.condicionPago).toBe(CONDICION_E2E);
      expect(proveedorApi.venta?.comprobanteId).toBe(factura.comprobanteId);
      expect(proveedorApi.venta?.pago?.estado).toBe("PENDIENTE");
      expect(proveedorApi.venta?.pago?.pendiente).toBeCloseTo(factura.total, 2);
      expect((await pedidoDeLaTiendaParaEntregas(pedido.id)).estado).toBe("FACTURADO");
    }

    // El stock bajó lo facturado (5 galletitas y 1 alfajor) y la reserva quedó en 0
    const despuesG = await stockDeArticulo(GALLETITAS.barras);
    const despuesA = await stockDeArticulo(ALFAJOR.barras);
    expect(despuesG.stock).toBe(antesG.stock - 5);
    expect(despuesG.reservadas).toBe(antesG.reservadas);
    expect(despuesA.stock).toBe(antesA.stock - 1);

    // Los dos aparecen en "Para entregar" con su monto a cobrar (el saldo pendiente de la factura)
    const { data } = await jsonOk<{ data: FilaParaEntregarApi[] }>(
      await proveedor.request.get(`${URL_ENTREGAS}?formaEntrega=REPARTO&limit=100`),
    );
    expect(data.map((f) => f.numero).sort()).toEqual([p1.numeroTexto, p2.numeroTexto].sort());
    expect(data.find((f) => f.pedidoId === p1.id)?.montoACobrar).toBeCloseTo(facturaCarga1.total, 2);
    expect(data.find((f) => f.pedidoId === p2.id)?.montoACobrar).toBeCloseTo(facturaCarga2.total, 2);
  });

  test("14.28 en Entregas › Para entregar elige los dos y 'Armar carga': el detalle trae el total por artículo, las paradas con 'Cobrar $…' y la hoja se imprime en A4 y en ticket", async () => {
    test.setTimeout(480_000);
    expect(pedidoCarga1 && pedidoCarga2 && facturaCarga1 && facturaCarga2, "14.27 tiene que haber facturado").toBeTruthy();
    const [p1, p2] = [pedidoCarga1!, pedidoCarga2!];
    const [f1, f2] = [facturaCarga1!, facturaCarga2!];

    await proveedor.goto("/portal-proveedor/entregas");
    const tabPara = proveedor.getByRole("tab", { name: "Para entregar" });
    await expect(tabPara).toHaveAttribute("aria-selected", "true", { timeout: 60000 });
    const fila1 = fila(proveedor, p1.numeroTexto);
    const fila2 = fila(proveedor, p2.numeroTexto);
    await expect(fila1).toBeVisible({ timeout: 60000 });
    await expect(fila2).toBeVisible({ timeout: 30000 });
    for (const [f, factura] of [
      [fila1, f1],
      [fila2, f2],
    ] as const) {
      await expect(f).toContainText("Tienda E2E");
      await expect(f).toContainText("Contra entrega");
      await expect(f).toContainText(pesos(factura.total));
    }

    // Selección masiva → "Armar carga" (modal con fecha, zona, vehículo y chofer)
    await fila1.getByRole("checkbox").check({ force: true });
    await fila2.getByRole("checkbox").check({ force: true });
    await proveedor.getByRole("button", { name: "Más opciones: 2 seleccionados" }).click();
    // Con el teclado: el menú se abre pegado al borde y a veces queda bajo el menú lateral, y un clic
    // caería sobre un enlace del sidebar.
    await proveedor.getByRole("menuitem", { name: "Armar carga", exact: true }).press("Enter");
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("2 pedidos elegidos")).toBeVisible({ timeout: 15000 });
    await modal.getByLabel("Vehículo").fill(VEHICULO_E2E);
    await modal.getByLabel("Chofer").fill(CHOFER_E2E);
    const alta = esperarMetodo(proveedor, "POST", URL_CARGAS);
    await modal.getByRole("button", { name: "Armar carga", exact: true }).click();
    const carga = await jsonOk<{ id: number; numero: number }>(await alta);
    cargaE2E = { id: carga.id, numero: carga.numero };

    // Cae en el detalle de la carga, Armada, con sus dos paradas
    await proveedor.waitForURL(`**/portal-proveedor/entregas/cargas/${carga.id}`, { timeout: 60000 });
    await expect(proveedor.getByRole("heading", { name: `Carga N.º ${carga.numero}` })).toBeVisible({
      timeout: 60000,
    });
    await expect(proveedor.getByText("Armada", { exact: true }).first()).toBeVisible();
    await expect(proveedor.getByText(VEHICULO_E2E, { exact: true })).toBeVisible();
    await expect(proveedor.getByText(CHOFER_E2E, { exact: true })).toBeVisible();

    // Los dos pedidos pasaron a En reparto (proveedor y tienda)
    const detalle = await detalleDeLaCarga(carga.id);
    expect(detalle.carga.estado).toBe("ARMADO");
    expect(detalle.paradas.map((p) => p.pedido.id).sort()).toEqual([p1.id, p2.id].sort());
    expect((await pedidoParaEntregas(p1.id)).estado).toBe("EN_REPARTO");
    expect((await pedidoParaEntregas(p2.id)).estado).toBe("EN_REPARTO");
    expect((await pedidoDeLaTiendaParaEntregas(p1.id)).estado).toBe("EN_REPARTO");

    // Pestaña "Carga": el total por artículo de lo facturado (5 galletitas y 1 alfajor)
    const tabla = proveedor.getByTestId("total-por-articulo");
    await expect(tabla).toBeVisible({ timeout: 30000 });
    const filaArticulo = (descripcion: string) =>
      tabla.getByRole("row").filter({ hasText: descripcion }).getByRole("cell").last();
    await expect(filaArticulo(GALLETITAS.descripcion)).toHaveText(/^5\b/);
    await expect(filaArticulo(ALFAJOR.descripcion)).toHaveText(/^1\b/);
    const totales = Object.fromEntries(detalle.totalPorArticulo.map((a) => [a.descripcion, a.cantidad]));
    expect(totales).toMatchObject({ [GALLETITAS.descripcion]: 5, [ALFAJOR.descripcion]: 1 });

    // Pestaña "Paradas": cada una con su cliente, su condición y "Cobrar $…"
    for (const [pedido, factura] of [
      [p1, f1],
      [p2, f2],
    ] as const) {
      const parada = await paradaDelPedido(pedido);
      await expect(parada).toContainText("Tienda E2E");
      await expect(parada).toContainText("Contra entrega");
      await expect(parada).toContainText(`Cobrar ${pesos(factura.total)}`);
    }

    // La hoja se imprime en A4 (PDF) y en ticket (HTML de 80 mm); los botones apuntan a esas URL
    await expect(proveedor.getByRole("link", { name: /Imprimir A4/ })).toHaveAttribute(
      "href",
      new RegExp(`/cargas/${carga.id}/imprimir\\?formato=a4`),
    );
    await expect(proveedor.getByRole("link", { name: /Imprimir ticket/ })).toHaveAttribute(
      "href",
      new RegExp(`/cargas/${carga.id}/imprimir\\?formato=ticket`),
    );
    const a4 = await proveedor.request.get(`${URL_CARGAS}/${carga.id}/imprimir?formato=a4`);
    expect(a4.status()).toBe(200);
    expect(a4.headers()["content-type"]).toContain("application/pdf");
    expect(a4.headers()["content-disposition"]).toContain(`hoja-de-carga-${carga.numero}.pdf`);
    const pdf = await a4.body();
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
    const ticket = await proveedor.request.get(`${URL_CARGAS}/${carga.id}/imprimir?formato=ticket`);
    expect(ticket.status()).toBe(200);
    expect(ticket.headers()["content-type"]).toContain("text/html");
    const html = await ticket.text();
    expect(html).toContain(`Hoja de carga N.º ${carga.numero}`);
    for (const [pedido, factura] of [
      [p1, f1],
      [p2, f2],
    ] as const) {
      expect(html).toContain(pedido.numeroTexto);
      expect(html).toContain(`Cobrar ${pesos(factura.total)}`);
    }
  });

  test("14.29 'Salió': la carga queda en curso y se pueden marcar sus paradas", async () => {
    test.setTimeout(300_000);
    expect(cargaE2E, "14.28 tiene que haber armado la carga").not.toBeNull();
    const carga = cargaE2E!;

    await abrirCarga(carga);
    await expect(proveedor.getByText("Armada", { exact: true }).first()).toBeVisible();
    await proveedor.getByRole("button", { name: "Salió", exact: true }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal).toContainText("La carga salió");
    const salida = esperarMetodo(proveedor, "PATCH", URL_CARGAS);
    await modal.getByRole("button", { name: "Salió", exact: true }).click();
    expect((await salida).status()).toBe(200);

    await expect(proveedor.getByText("En curso", { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await expect(proveedor.getByRole("button", { name: "Salió", exact: true })).toHaveCount(0);
    await expect(proveedor.getByRole("button", { name: "Cerrar carga", exact: true })).toBeVisible();
    const detalle = await detalleDeLaCarga(carga.id);
    expect(detalle.carga.estado).toBe("EN_CURSO");
    expect(detalle.paradas.every((p) => p.resultado === "PENDIENTE")).toBe(true);
    // Los pedidos siguen en reparto y la tienda los ve así
    expect((await pedidoParaEntregas(pedidoCarga1!.id)).estado).toBe("EN_REPARTO");
    await abrirPedidoDeLaTienda(pedidoCarga1!);
    await expect(tienda.getByText("En reparto", { exact: true }).first()).toBeVisible({ timeout: 30000 });
  });

  test("14.30 el primer pedido se marca 'Entregado' con cobro en efectivo por el total: la factura queda 'Pagada' en el proveedor y en Mis pedidos de la tienda", async () => {
    test.setTimeout(480_000);
    expect(cargaE2E && pedidoCarga1 && facturaCarga1, "14.29 tiene que haber hecho salir la carga").toBeTruthy();
    const carga = cargaE2E!;
    const [p1, f1] = [pedidoCarga1!, facturaCarga1!];

    await abrirCarga(carga);
    const parada = await paradaDelPedido(p1);
    await parada.getByRole("button", { name: /^Marcar la parada/ }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Marcar la parada", { exact: true })).toBeVisible({ timeout: 15000 });
    // Contra entrega: el cobro viene tildado, en efectivo, por lo que debe la factura
    await expect(modal.getByRole("radio", { name: "Entregado", exact: true })).toBeChecked();
    await expect(modal.getByLabel("Efectivo")).toHaveValue(String(f1.total));
    await expect(modal.getByText("Total cobrado:")).toContainText(pesos(f1.total));
    const marca = esperarMetodo(proveedor, "PATCH", URL_PARADAS);
    await modal.getByRole("button", { name: "Confirmar la parada" }).click();
    const resultado = await jsonOk<ResultadoEntregaApi>(await marca);
    expect(resultado).toMatchObject({ pedidoId: p1.id, estadoPedido: "ENTREGADO", notaCredito: null, cargaCerrada: false });
    expect(resultado.cobro?.aplicado).toBeCloseTo(f1.total, 2);
    expect(resultado.cobro?.excedente).toBe(0);
    await expect(modal.getByTestId("resultado-cobro")).toContainText(`${pesos(f1.total)} aplicados a la factura`);
    await modal.getByRole("button", { name: "Listo" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // La parada figura Entregada, la carga sigue en curso y "Cerrar carga" suma lo cobrado en efectivo
    await expect(parada).toContainText("Entregado", { timeout: 30000 });
    await expect(proveedor.getByText("En curso", { exact: true }).first()).toBeVisible();
    await proveedor.getByRole("tab", { name: "Cerrar carga" }).click();
    const totales = proveedor.getByTestId("totales-carga");
    await expect(totales).toBeVisible({ timeout: 15000 });
    await expect(totales).toContainText("Efectivo a rendir");
    await expect(totales).toContainText(pesos(f1.total));

    // El pedido del proveedor: Entregado y la factura "Pagada"
    await abrirPedidoDelProveedor(p1);
    await expect(proveedor.getByText("Entregado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByTestId("estado-pago-factura")).toHaveText("Pagada", { timeout: 30000 });
    await expect(proveedor.getByTestId("entrega-del-pedido")).toContainText("Ver la carga");
    const api = await pedidoParaEntregas(p1.id);
    expect(api.estado).toBe("ENTREGADO");
    expect(api.venta?.pago).toMatchObject({ estado: "PAGADA", pendiente: 0 });

    // La tienda lo ve Entregado y la factura Pagada, en el detalle y en la lista
    await abrirPedidoDeLaTienda(p1);
    await expect(tienda.getByText("Entregado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(tienda.getByTestId("estado-pago-factura")).toHaveText("Pagada", { timeout: 30000 });
    const enLista = await filaEnMisPedidos(p1.numeroTexto);
    await expect(enLista).toContainText("Entregado");
    const detalleTienda = await pedidoDeLaTiendaParaEntregas(p1.id);
    expect(detalleTienda.estado).toBe("ENTREGADO");
    expect(detalleTienda.factura?.pago).toMatchObject({ estado: "PAGADA", pendiente: 0 });

    // La cuenta corriente: la factura ya no debe nada
    const { facturasPendientes } = await leerCtaCteDeLaTienda();
    expect(facturasPendientes.map((f) => f.id)).not.toContain(f1.comprobanteId);
  });

  test("14.31 el segundo se marca 'Entregado parcial' con 1 unidad FALTANTE: hay NC por esa diferencia, el stock vuelve, queda 'Entregado parcial' y la carga se cierra sola", async () => {
    test.setTimeout(480_000);
    expect(cargaE2E && pedidoCarga2 && facturaCarga2, "14.29 tiene que haber hecho salir la carga").toBeTruthy();
    const carga = cargaE2E!;
    const [p2, f2] = [pedidoCarga2!, facturaCarga2!];
    const antesG = await stockDeArticulo(GALLETITAS.barras);
    const antesA = await stockDeArticulo(ALFAJOR.barras);

    await abrirCarga(carga);
    const parada = await paradaDelPedido(p2);
    await parada.getByRole("button", { name: /^Marcar la parada/ }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Marcar la parada", { exact: true })).toBeVisible({ timeout: 15000 });
    await modal.locator("label").filter({ hasText: /^Entregado parcial$/ }).click();
    await expect(modal.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
    // Entregó 1 de las 2 galletitas facturadas, por faltante; en un parcial el cobro arranca en "No cobrado"
    const renglonId = (await detalleDeLaCarga(carga.id)).paradas.find((p) => p.pedido.id === p2.id)?.renglones[0]
      .detalleId;
    expect(renglonId, "la parada tiene el renglón de las galletitas").toBeTruthy();
    await modal.getByTestId(`renglon-${renglonId}`).getByRole("textbox").fill("1", { timeout: 30000 });
    await elegirOpcion(proveedor, "Motivo", "Faltante");
    await expect(modal.getByText(/^No cobrado: lo que falta queda en la cuenta corriente/)).toBeVisible();
    const marca = esperarMetodo(proveedor, "PATCH", URL_PARADAS);
    await modal.getByRole("button", { name: "Confirmar la parada" }).click();
    const resultado = await jsonOk<ResultadoEntregaApi>(await marca);

    // La NC es por la diferencia (1 galletita, con el precio de la factura) y no hay baja (FALTANTE)
    expect(resultado).toMatchObject({ pedidoId: p2.id, estadoPedido: "ENTREGADO_PARCIAL", cobro: null, bajas: 0, cargaCerrada: true });
    expect(resultado.pendientes).toHaveLength(0);
    expect(resultado.notaCredito).not.toBeNull();
    expect(resultado.notaCredito!.esDevolucion).toBe(false);
    expect(resultado.notaCredito!.total).toBeCloseTo(GALLETITAS.precio, 2);
    const nc = resultado.notaCredito!;
    await expect(modal.getByTestId("resultado-nc")).toContainText(
      `Nota de crédito N.º ${nc.numero} por ${pesos(GALLETITAS.precio)}`,
    );
    await expect(modal.getByTestId("resultado-entrega")).toContainText("Entregado parcial");
    await expect(modal.getByTestId("resultado-entrega")).toContainText("La carga se cerró");
    await modal.getByRole("button", { name: "Listo" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // El stock de esa unidad volvió (exacto) y el alfajor no se movió
    const despuesG = await stockDeArticulo(GALLETITAS.barras);
    const despuesA = await stockDeArticulo(ALFAJOR.barras);
    expect(despuesG.stock).toBe(antesG.stock + 1);
    expect(despuesA.stock).toBe(antesA.stock);

    // La NC está en la cuenta corriente y la factura debe lo que no se entregó descontado: 1 galletita menos
    const cta = await jsonOk<{ items: { id: number; tipo: string; haber: number }[] }>(
      await proveedor.request.get(`${URL_CTA_CTE}?clienteId=${await clienteDeLaTienda()}`),
    );
    expect(cta.items.find((i) => i.id === nc.id)).toMatchObject({ tipo: "Nota de Crédito" });
    expect(cta.items.find((i) => i.id === nc.id)?.haber).toBeCloseTo(GALLETITAS.precio, 2);

    // El pedido queda "Entregado parcial", con su NC, y la factura con el saldo sin cobrar
    await abrirPedidoDelProveedor(p2);
    await expect(proveedor.getByText("Entregado parcial", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByTestId("entrega-nc")).toBeVisible({ timeout: 30000 });
    const api = await pedidoParaEntregas(p2.id);
    expect(api.estado).toBe("ENTREGADO_PARCIAL");
    // La NC se imputa a la factura: ya no debe el total pero sigue debiendo el resto ("Pago parcial")
    expect(api.venta?.pago?.estado).toBe("PARCIAL");
    expect(api.venta?.pago?.pendiente).toBeCloseTo(f2.total - GALLETITAS.precio, 2);
    await abrirPedidoDeLaTienda(p2);
    await expect(tienda.getByText("Entregado parcial", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    expect((await pedidoDeLaTiendaParaEntregas(p2.id)).estado).toBe("ENTREGADO_PARCIAL");

    // La carga se cerró sola: todas las paradas tienen resultado
    const detalle = await detalleDeLaCarga(carga.id);
    expect(detalle.carga.estado).toBe("CERRADO");
    expect(detalle.paradas.map((p) => p.resultado).sort()).toEqual(["ENTREGADO", "ENTREGADO_PARCIAL"]);
    await abrirCarga(carga);
    await expect(proveedor.getByText("Cerrada", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await proveedor.getByRole("tab", { name: "Cerrar carga" }).click();
    await expect(proveedor.getByText("La carga está cerrada: todas las paradas tienen resultado.")).toBeVisible();
    await expect(proveedor.getByRole("button", { name: "Confirmar la parada 1" })).toHaveCount(0);
  });

  test("14.32 un pedido para retirar aparece en 'Para retirar': 'Entregar en el local' sin cobro lo deja Entregado y la factura 'Pendiente'", async () => {
    test.setTimeout(480_000);
    expect(entregasOriginales, "la preparación de las entregas tiene que haber corrido").not.toBeNull();

    // La tienda pide para retirar y el proveedor factura
    const pedido = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: 1 }], "RETIRO");
    pedidoRetiro = pedido;
    facturaRetiro = await facturarPedidoDelProveedor(pedido);
    const factura = facturaRetiro;
    expect(factura.total).toBeCloseTo(GALLETITAS.precio, 2);
    expect((await pedidoParaEntregas(pedido.id)).estado).toBe("FACTURADO");

    // Un pedido para retirar no sale en el reparto: no está en "Para entregar" y una carga lo rechaza (R13)
    const reparto = await jsonOk<{ data: FilaParaEntregarApi[] }>(
      await proveedor.request.get(`${URL_ENTREGAS}?formaEntrega=REPARTO&limit=100`),
    );
    expect(reparto.data.map((f) => f.pedidoId)).not.toContain(pedido.id);
    const sinCarga = await proveedor.request.post(URL_CARGAS, {
      data: { pedidoIds: [pedido.id], fecha: hoyArgentinaE2E() },
    });
    expect(sinCarga.status()).toBe(409);
    expect(await sinCarga.text()).toContain("Este pedido es para retirar en el local");

    // "Para retirar": la fila con su cliente, la condición y lo que hay que cobrar
    await proveedor.goto("/portal-proveedor/entregas");
    const tab = proveedor.getByRole("tab", { name: "Para retirar" });
    await expect(tab).toBeVisible({ timeout: 60000 });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const filaRetiro = fila(proveedor, pedido.numeroTexto);
    await expect(filaRetiro).toBeVisible({ timeout: 60000 });
    await expect(filaRetiro).toContainText("Tienda E2E");
    await expect(filaRetiro).toContainText("Contra entrega");
    await expect(filaRetiro).toContainText(pesos(factura.total));

    // "Entregar en el local": el cobro viene tildado (contra entrega); se destilda → "No cobrado"
    await filaRetiro.getByRole("button", { name: `Entregar en el local ${pedido.numeroTexto}` }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Entregar en el local", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByLabel("Efectivo")).toHaveValue(String(factura.total));
    await modal.locator("label").filter({ hasText: "Registrar cobro" }).click();
    await expect(modal.getByText(/^No cobrado: lo que falta queda en la cuenta corriente/)).toBeVisible();
    await modal.getByLabel("Retiró (opcional)").fill("Retira E2E");
    const entrega = esperarMetodo(proveedor, "POST", URL_LOCAL);
    await modal.getByRole("button", { name: "Confirmar la entrega" }).click();
    const resultado = await jsonOk<ResultadoEntregaApi>(await entrega);
    expect(resultado).toMatchObject({
      paradaId: null,
      pedidoId: pedido.id,
      estadoPedido: "ENTREGADO",
      cobro: null,
      notaCredito: null,
      cargaCerrada: false,
    });
    await expect(modal.getByTestId("resultado-entrega")).toContainText("Entregado");
    await modal.getByRole("button", { name: "Listo" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
    // Ya no está para retirar
    await proveedor.reload();
    await proveedor.getByRole("tab", { name: "Para retirar" }).click();
    await expect(proveedor.getByRole("row").filter({ hasText: pedido.numeroTexto })).toHaveCount(0, { timeout: 30000 });

    // Entregado, con la factura "Pendiente" (sin cobro, queda en la cuenta corriente de la tienda)
    await abrirPedidoDelProveedor(pedido);
    await expect(proveedor.getByText("Entregado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByTestId("estado-pago-factura")).toHaveText("Pendiente", { timeout: 30000 });
    const api = await pedidoParaEntregas(pedido.id);
    expect(api.estado).toBe("ENTREGADO");
    expect(api.venta?.pago?.estado).toBe("PENDIENTE");
    expect(api.venta?.pago?.pendiente).toBeCloseTo(factura.total, 2);
    // La tienda lo ve entregado en el local y la factura pendiente
    await abrirPedidoDeLaTienda(pedido);
    await expect(tienda.getByText("Entregado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(tienda.getByTestId("estado-pago-factura")).toHaveText("Pendiente", { timeout: 30000 });
    await expect(tienda.getByTestId("linea-de-tiempo")).toContainText("Retiraste tu pedido en el local");
    const { facturasPendientes } = await leerCtaCteDeLaTienda();
    expect(facturasPendientes.map((f) => f.id)).toContain(factura.comprobanteId);
  });

  test("14.33 un pedido facturado que no salió se anula con 'Anular pedido': queda 'Anulado', con NC por el total y el stock de vuelta", async () => {
    test.setTimeout(480_000);
    expect(entregasOriginales, "la preparación de las entregas tiene que haber corrido").not.toBeNull();
    const antes = await stockDeArticulo(GALLETITAS.barras);

    // La tienda pide 2 galletitas y el proveedor factura: baja el stock; el pedido espera en "Para entregar"
    const pedido = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: 2 }], "REPARTO");
    const factura = await facturarPedidoDelProveedor(pedido);
    expect((await stockDeArticulo(GALLETITAS.barras)).stock).toBe(antes.stock - 2);
    const total = factura.total;

    await abrirPedidoDelProveedor(pedido);
    await expect(proveedor.getByText("Facturado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await proveedor.getByTestId("anular-pedido").click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByTestId("anular-aviso")).toContainText(`por el total del pedido (${pesos(total)})`, {
      timeout: 15000,
    });
    await modal.getByLabel("Motivo (opcional)").fill("El cliente canceló el pedido");
    const anulacion = esperarMetodo(proveedor, "PATCH", URL_PEDIDOS_PROVEEDOR);
    await modal.getByRole("button", { name: "Anular pedido", exact: true }).click();
    expect((await anulacion).status()).toBe(200);

    // La NC por el total y el pedido anulado
    await expect(modal.getByTestId("resultado-anulacion")).toContainText("El pedido quedó anulado", { timeout: 30000 });
    await expect(modal.getByTestId("anulacion-nc")).toContainText(`Nota de crédito N.º`);
    await expect(modal.getByTestId("anulacion-nc")).toContainText(`por ${pesos(total)}`);
    await modal.getByRole("button", { name: "Cerrar" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
    await expect(proveedor.getByText("Anulado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    await expect(proveedor.getByTestId("anular-pedido")).toHaveCount(0);
    await expect(proveedor.getByTestId("aviso-anulado")).toContainText("El cliente canceló el pedido");

    // El stock volvió: exactamente el de antes de facturar
    const despues = await stockDeArticulo(GALLETITAS.barras);
    expect(despues.stock).toBe(antes.stock);
    expect(despues.reservadas).toBe(antes.reservadas);

    // La NC saldó la deuda de esa factura y ya no está para entregar
    const api = await pedidoParaEntregas(pedido.id);
    expect(api.estado).toBe("ANULADO");
    const { facturasPendientes } = await leerCtaCteDeLaTienda();
    expect(facturasPendientes.map((f) => f.id)).not.toContain(factura.comprobanteId);
    const { data } = await jsonOk<{ data: FilaParaEntregarApi[] }>(
      await proveedor.request.get(`${URL_ENTREGAS}?formaEntrega=REPARTO&limit=100`),
    );
    expect(data.map((f) => f.pedidoId)).not.toContain(pedido.id);

    // La tienda lo ve Anulado
    await abrirPedidoDeLaTienda(pedido);
    await expect(tienda.getByText("Anulado", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    expect((await pedidoDeLaTiendaParaEntregas(pedido.id)).estado).toBe("ANULADO");
  });

  test("limpieza de las entregas: la tienda paga lo que quedó debiendo, sin pedidos ni cargas abiertas, stock, retiro y contra entrega como estaban, y la caja cerrada si la abrió la fase", async () => {
    test.setTimeout(480_000);
    expect(entregasOriginales, "la preparación de las entregas tiene que haber corrido").not.toBeNull();
    expect(pedidoCarga2 && facturaCarga2 && pedidoRetiro && facturaRetiro, "14.31 y 14.32 tienen que haber corrido").toBeTruthy();
    const original = entregasOriginales!;

    // La deuda que dejó la fase: el retiro sin cobro y el saldo del parcial. Se cobra por la API de cuenta
    // corriente, aplicada a cada factura (un contra entrega vence el día de la entrega: mañana sería deuda vencida)
    const facturas = [facturaRetiro!.comprobanteId, facturaCarga2!.comprobanteId];
    const deuda = await leerCtaCteDeLaTienda();
    expect(deuda.facturasPendientes.map((f) => f.id).sort()).toEqual([...facturas].sort());
    expect(await cobrarLoQueDebeLaTienda(facturas)).toBe(2);
    for (const pedido of [pedidoRetiro!, pedidoCarga2!]) {
      expect((await pedidoParaEntregas(pedido.id)).venta?.pago).toMatchObject({ estado: "PAGADA", pendiente: 0 });
      expect((await pedidoDeLaTiendaParaEntregas(pedido.id)).factura?.pago).toMatchObject({ estado: "PAGADA" });
    }
    const saldada = await leerCtaCteDeLaTienda();
    expect(saldada.facturasPendientes).toHaveLength(0);
    expect(saldada.resumen.vencido).toBe(0);

    // Sin pedidos abiertos de la tienda, sin cargas abiertas ni pedidos para entregar, retirar o en reparto
    await restaurarEntornoDePedidos();
    await restaurarEntregas();
    expect(entregasOriginales).toBeNull();
    expect(await hayEntregasAbiertas()).toEqual({ cargas: 0, pedidos: 0 });
    expect(await cancelarPedidosAbiertos()).toBe(0);
    const final = await leerCtaCteDeLaTienda();
    expect(final.facturasPendientes).toHaveLength(0);
    expect(final.resumen.vencido).toBe(0);

    // El stock de los dos artículos y la configuración de pedidos, como antes de la fase
    const galletitas = await stockDeArticulo(GALLETITAS.barras);
    const alfajor = await stockDeArticulo(ALFAJOR.barras);
    expect(galletitas).toMatchObject({ stock: original.stock.galletitas, reservadas: 0 });
    expect(alfajor).toMatchObject({ stock: original.stock.alfajor, reservadas: 0 });
    expect(await leerPerfilEntregas()).toMatchObject({
      permiteRetiro: original.permiteRetiro,
      aceptaContraEntrega: original.aceptaContraEntrega,
    });

    // La caja del proveedor, si la abrió la fase, se cierra
    await cerrarCajaSiLaAbrioLaFase();
    expect(cajaAbiertaPorLaFase).toBe(false);
  });

  // ── Recepción en la tienda (SPEC-PROV-009, D25) ────────────────────────────

  type PedidoRecibido = { pedido: PedidoEnviado; factura: Factura; carga: { id: number; numero: number } };
  let recA: PedidoRecibido | null = null;
  let recB: PedidoRecibido | null = null;
  let proveedorLocalId: number | null = null;
  /** Lo que la tienda le debía al proveedor antes de la recepción: los pasos miden contra esto. */
  let saldoAlEmpezar = 0;
  /** Lo que se recibe de la factura A: 4 galletitas facturadas, la tienda cuenta 3. */
  const FACTURADAS_A = 4;
  const RECIBIDAS_A = 3;

  const urlDelPedidoRecepcion = (pedidoId: number) => `/compras/marketplace/pedidos/${pedidoId}/recepcion`;

  /** El pedido pasa por el camino del proveedor hasta "En reparto": factura, carga armada y "Salió". */
  async function facturarYSacarAReparto(pedido: PedidoEnviado): Promise<PedidoRecibido> {
    pedidosDeLaRecepcion.push(pedido.id);
    const factura = await facturarPedidoDelProveedor(pedido);
    const carga = await jsonOk<{ id: number; numero: number }>(
      await proveedor.request.post(URL_CARGAS, {
        data: { pedidoIds: [pedido.id], fecha: hoyArgentinaE2E(), vehiculo: VEHICULO_E2E, chofer: CHOFER_E2E },
      }),
    );
    const salio = await proveedor.request.patch(URL_CARGAS, { data: { id: carga.id, accion: "SALIR" } });
    expect(salio.status(), await salio.text()).toBe(200);
    expect((await pedidoDeLaTiendaParaEntregas(pedido.id)).estado).toBe("EN_REPARTO");
    return { pedido, factura, carga };
  }

  /** La parada del pedido en su carga (para marcarla por la API). */
  async function paradaIdDe(recibido: PedidoRecibido) {
    const parada = (await detalleDeLaCarga(recibido.carga.id)).paradas.find((p) => p.pedido.id === recibido.pedido.id);
    expect(parada, `la carga ${recibido.carga.numero} tiene la parada de ${recibido.pedido.numeroTexto}`).toBeTruthy();
    return parada!.paradaId;
  }

  /** El artículo de la tienda de la recepción (marca, rubro, unidad y precio en todas sus listas), idempotente. */
  async function asegurarArticuloRec() {
    const marcaId = await asegurarMaestro("marcas", REC_MARCA, tienda);
    const rubroId = await asegurarMaestro("rubros", REC_RUBRO, tienda);
    const unidadMedidaId = await asegurarMaestro("unidades-medidas", REC_UNIDAD, tienda);
    let { data: listas } = await jsonOk<{ data: ListaProveedor[] }>(await tienda.request.get("/api/listas-precios"));
    if (listas.length === 0) {
      const creada = await jsonOk<ListaProveedor>(
        await tienda.request.post("/api/listas-precios", { data: { Nombre: "Lista E2E Rec", PorDefecto: true } }),
      );
      listas = [{ Id: creada.Id, Nombre: creada.Nombre, PorDefecto: true }];
    }
    const preciosLista = listas.map((l) => ({
      ListaPrecioId: l.Id,
      PorcentajeGanancia: REC_ARTICULO.ganancia,
      PrecioFinal: REC_ARTICULO.precio,
    }));
    const existentes = await jsonOk<{ data: { Id: number; CodigoBarra: string; EstaEliminado: boolean }[] }>(
      await tienda.request.get(
        `/api/productos?q=${encodeURIComponent(REC_ARTICULO.barras)}&limit=20&incluirInactivos=true`,
      ),
    );
    const actual = existentes.data.find((a) => a.CodigoBarra === REC_ARTICULO.barras);
    if (actual) {
      if (actual.EstaEliminado) {
        await jsonOk(
          await tienda.request.patch("/api/productos", {
            data: { Id: actual.Id, EstaEliminado: false, PreciosLista: preciosLista },
          }),
        );
      }
      return;
    }
    const { ultimoCodigo } = await jsonOk<{ ultimoCodigo: number }>(
      await tienda.request.get("/api/productos/ultimo-codigo"),
    );
    await jsonOk(
      await tienda.request.post("/api/productos", {
        data: {
          MarcaId: marcaId,
          RubroId: rubroId,
          UnidadMedidaId: unidadMedidaId,
          IvaId: 1,
          Codigo: ultimoCodigo,
          CodigoBarra: REC_ARTICULO.barras,
          Descripcion: REC_ARTICULO.descripcion,
          TipoVenta: "UNIDAD",
          DescuentaStock: true,
          Stock: 0,
          PrecioCosto: REC_ARTICULO.costo,
          PreciosLista: preciosLista,
        },
      }),
    );
  }

  /** El proveedor E2E como proveedor local de la tienda (el de la cuenta corriente donde se carga la compra). */
  async function proveedorLocalDeLaTienda(): Promise<number> {
    entregaTienda ??= await leerEntregaDeLaTienda();
    const id = await conPrisma(async (prisma) => {
      const p = await prisma.proveedor.findFirst({
        where: {
          ProveedorTenantId: BigInt(entregaTienda!.proveedorTenantId),
          Tenant: { Nombre: E2E_TENANT.tenantName },
          EstaEliminado: false,
        },
        select: { Id: true },
      });
      return p ? Number(p.Id) : null;
    });
    expect(id, "la tienda E2E tiene al proveedor E2E como proveedor local").not.toBeNull();
    return id!;
  }

  const saldoConElProveedor = async () => (await ctaCteConElProveedor(proveedorLocalId!)).saldoTotal;

  /** Abre la recepción del pedido con la tabla cargada y devuelve el id de su único renglón. */
  async function abrirRecepcion(recibido: PedidoRecibido): Promise<number> {
    await tienda.goto(urlDelPedidoRecepcion(recibido.pedido.id));
    await expect(tienda.getByTestId("tabla-recepcion")).toBeVisible({ timeout: 60000 });
    const { pantalla } = await pantallaDeLaRecepcion(recibido.pedido.id);
    expect(pantalla.renglones).toHaveLength(1);
    return pantalla.renglones[0].detalleId;
  }

  const etiquetaGalletitas = GALLETITAS.descripcion;
  const campoRecibido = () => tienda.getByLabel(`Recibido de ${etiquetaGalletitas}`, { exact: true });
  const campoFactor = () => tienda.getByLabel(`Factor de ${etiquetaGalletitas}`, { exact: true });
  const campoMotivo = () => tienda.getByLabel(`Motivo de ${etiquetaGalletitas}`, { exact: true });

  /** La tienda asocia las galletitas del proveedor con su artículo "E2E Rec": lo busca y lo elige. */
  async function asociarConElArticuloRec() {
    const buscador = tienda.getByLabel(`Buscar artículo para ${etiquetaGalletitas}`, { exact: true });
    await buscador.fill(REC_ARTICULO.descripcion);
    const opcion = tienda
      .getByRole("listbox")
      .getByRole("button", { name: new RegExp(REC_ARTICULO.descripcion) })
      .first();
    await expect(opcion).toBeVisible({ timeout: 30000 });
    await opcion.click();
    await expect(tienda.getByText("Elegido recién", { exact: false })).toBeVisible({ timeout: 15000 });
  }

  test("preparación de la recepción: sin entregas abiertas, el artículo de la tienda con su costo y sin stock, y la caja de la tienda registrada", async () => {
    test.setTimeout(480_000);

    // La tienda: el artículo y lo que dejó una corrida cortada, sin compras ni asociaciones (primero: un pedido
    // "En reparto" ya recibido no se puede cerrar como "No entregado" al limpiar las entregas)
    await asegurarArticuloRec();
    await limpiarLaRecepcionDeLaFase();
    recA = recB = null;
    pedidosDeLaRecepcion = [];

    // Pedidos, cargas, deuda y stock del proveedor como en la preparación de las entregas
    await prepararLasEntregas();
    const articulo = await articuloRecDeLaTienda();
    expect(articulo).toMatchObject({ stock: 0, costo: REC_ARTICULO.costo });
    expect(articulo.precios.length).toBeGreaterThan(0);
    expect(articulo.precios.every((p) => p === REC_ARTICULO.precio)).toBe(true);

    // La caja de la tienda: así estaba y así se deja
    cajaTiendaAlEmpezar = await irALaCajaDeLaTienda();

    proveedorLocalId = await proveedorLocalDeLaTienda();
    saldoAlEmpezar = await saldoConElProveedor();
  });

  test("14.34 el proveedor factura 4 galletitas y arma la carga: el pedido sale 'En reparto' y la tienda ve 'Tu pedido está en camino' con 'Contar / Confirmar recepción'", async () => {
    test.setTimeout(480_000);
    expect(proveedorLocalId, "la preparación de la recepción tiene que haber corrido").not.toBeNull();

    const pedido = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: FACTURADAS_A }], "REPARTO");
    recA = await facturarYSacarAReparto(pedido);
    expect(recA.factura.total).toBeCloseTo(FACTURADAS_A * GALLETITAS.precio, 2);

    await abrirPedidoDeLaTienda(pedido);
    await expect(tienda.getByText("En reparto", { exact: true }).first()).toBeVisible({ timeout: 30000 });
    const pendiente = tienda.getByTestId("recepcion-pendiente");
    await expect(pendiente).toBeVisible({ timeout: 30000 });
    await expect(pendiente).toContainText("Tu pedido está en camino");
    await expect(pendiente.getByRole("button", { name: "Contar / Confirmar recepción" })).toHaveAttribute(
      "href",
      urlDelPedidoRecepcion(pedido.id),
    );
    await expect(tienda.getByTestId("conteo-guardado")).toHaveCount(0);

    // Nada se cargó todavía: ni compra ni stock ni asociación
    const { pantalla, pendientes } = await pantallaDeLaRecepcion(pedido.id);
    expect(pantalla.pedido).toMatchObject({ recepcionConfirmada: false, comprobanteCompraId: null });
    expect(pantalla.renglones[0]).toMatchObject({ asociacion: "SIN_ASOCIAR", articuloTienda: null });
    expect(pendientes).toBeNull();
    expect(await comprobantesDeLaTienda(pedido.id)).toHaveLength(0);
    expect((await articuloRecDeLaTienda()).stock).toBe(0);
  });

  test("14.35 con la caja de la tienda cerrada se puede 'Guardar conteo' (asociar, factor 6, recibió 3 por FALTANTE) pero no confirmar", async () => {
    test.setTimeout(480_000);
    expect(recA, "14.34 tiene que haber sacado el pedido a reparto").not.toBeNull();
    const a = recA!;

    // Sin caja: si estaba abierta, se cierra (se restaura al final)
    if ((await irALaCajaDeLaTienda()) === "abierta") await cerrarLaCajaDeLaTienda();
    expect(await cajaAbiertaDeLaTienda()).toBeNull();

    const renglonId = await abrirRecepcion(a);
    await expect(tienda.getByTestId(`sin-asociar-${renglonId}`)).toBeVisible();
    // Sin asociar no se puede confirmar: lo que falta es asociar
    await expect(tienda.getByTestId("que-falta")).toContainText("Falta asociar 1 artículo");
    await expect(tienda.getByRole("button", { name: "Confirmar recepción", exact: true })).toBeDisabled();

    await asociarConElArticuloRec();
    await expect(tienda.getByTestId(`sin-asociar-${renglonId}`)).toHaveCount(0);

    // Factor 6 (cada unidad del proveedor trae 6) y recibió 3 de 4: la que falta pide motivo
    await campoFactor().fill(String(REC_FACTOR));
    await campoRecibido().fill(String(RECIBIDAS_A));
    await campoMotivo().selectOption("FALTANTE");
    await expect(tienda.getByTestId(`unidades-${renglonId}`)).toHaveText(`Entran ${RECIBIDAS_A * REC_FACTOR} unidades`);
    // El costo nuevo es lo facturado sobre las unidades que trae lo facturado: $38.400 / 24 = $1.600 (sube 60 %)
    await expect(tienda.getByTestId(`costo-${renglonId}`)).toContainText(pesos(REC_ARTICULO.costo));
    await expect(tienda.getByTestId(`costo-${renglonId}`)).toContainText(pesos(GALLETITAS.precio / REC_FACTOR));
    await expect(tienda.getByTestId(`aviso-costo-${renglonId}`)).toHaveText("Sube 60 %");

    // La caja cerrada impide confirmar, y dice quién puede
    await expect(tienda.getByTestId("motivo-no-confirma")).toContainText(/caja abierta/i);
    await expect(tienda.getByRole("button", { name: "Confirmar recepción", exact: true })).toBeDisabled();

    const guarda = esperarMetodo(tienda, "POST", urlRecepcionApi(a.pedido.id));
    await tienda.getByRole("button", { name: "Guardar conteo", exact: true }).click();
    expect((await guarda).status()).toBe(200);
    await expect(tienda.getByTestId("conteo-guardado")).toBeVisible({ timeout: 30000 });

    // Quedó guardado, sin compra, sin stock y sin caja movida
    const { pantalla } = await pantallaDeLaRecepcion(a.pedido.id);
    expect(pantalla.conteo.guardado).toBe(true);
    expect(pantalla.pedido.recepcionConfirmada).toBe(false);
    expect(pantalla.puedeContar).toBe(true);
    expect(pantalla.puedeConfirmar).toBe(false);
    expect(await comprobantesDeLaTienda(a.pedido.id)).toHaveLength(0);
    expect(await cajaAbiertaDeLaTienda()).toBeNull();
    expect((await articuloRecDeLaTienda()).stock).toBe(0);
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar, 2);

    // El detalle del pedido muestra que ya hay conteo
    await abrirPedidoDeLaTienda(a.pedido);
    await expect(tienda.getByTestId("conteo-guardado")).toContainText("Conteo guardado", { timeout: 30000 });
  });

  test("14.36 con la caja abierta, 'Confirmar recepción' estando el pedido en reparto: entran 18 unidades, sube el costo, la compra va a la cuenta corriente y el pedido sigue 'En reparto'", async () => {
    test.setTimeout(480_000);
    expect(recA, "14.35 tiene que haber guardado el conteo").not.toBeNull();
    const a = recA!;

    // Abre la caja de la tienda: ahora se puede confirmar el conteo ya cargado
    expect(await irALaCajaDeLaTienda()).toBe("cerrada");
    await abrirLaCajaDeLaTienda();
    expect(await cajaAbiertaDeLaTienda()).not.toBeNull();

    const renglonId = await abrirRecepcion(a);
    await expect(tienda.getByTestId("conteo-guardado")).toBeVisible();
    await expect(campoRecibido()).toHaveValue(String(RECIBIDAS_A));
    await expect(campoFactor()).toHaveValue(String(REC_FACTOR));
    await expect(tienda.getByTestId(`unidades-${renglonId}`)).toHaveText(`Entran ${RECIBIDAS_A * REC_FACTOR} unidades`);
    await expect(tienda.getByTestId("pago-recepcion")).toBeVisible();
    await expect(tienda.getByTestId("motivo-no-confirma")).toHaveCount(0);

    const confirmar = tienda.getByRole("button", { name: "Confirmar recepción", exact: true });
    await expect(confirmar).toBeEnabled({ timeout: 15000 });
    const confirma = esperarMetodo(tienda, "POST", urlRecepcionApi(a.pedido.id));
    await confirmar.click();
    expect((await confirma).status()).toBe(200);
    await tienda.waitForURL(`**/compras/marketplace/pedidos/${a.pedido.id}`, { timeout: 60000 });

    // El detalle: "Recibido el …", el link a la cuenta corriente y el saldo según el proveedor
    const confirmada = tienda.getByTestId("recepcion-confirmada");
    await expect(confirmada).toBeVisible({ timeout: 30000 });
    await expect(confirmada.getByTestId("recibido-el")).toContainText("Recibido el");
    await expect(confirmada.getByTestId("link-cuenta-corriente")).toBeVisible();
    await expect(confirmada.getByTestId("saldo-segun-proveedor")).toContainText(pesos(a.factura.total));
    // En reparto no hay diferencia que informar: el proveedor todavía no marcó la entrega (D22)
    await expect(confirmada.getByTestId("estado-diferencia")).toHaveCount(0);
    await expect(tienda.getByText("En reparto", { exact: true }).first()).toBeVisible();

    // Una compra por la factura completa y el stock con lo recibido por el factor
    const { pantalla } = await pantallaDeLaRecepcion(a.pedido.id);
    expect(pantalla.pedido).toMatchObject({ recepcionConfirmada: true, estadoDiferencia: null });
    expect(pantalla.pedido.comprobanteCompraId).not.toBeNull();
    const comprobantes = await comprobantesDeLaTienda(a.pedido.id);
    expect(comprobantes).toHaveLength(1);
    expect(comprobantes[0]).toMatchObject({ tipo: TIPO_COMPROBANTE_COMPRA.COMPRA });
    expect(comprobantes[0].total).toBeCloseTo(a.factura.total, 2);
    const articulo = await articuloRecDeLaTienda();
    expect(articulo.stock).toBe(RECIBIDAS_A * REC_FACTOR);
    // El costo pasó a $1.600 y el precio de cada lista a $2.400 (50 % de ganancia sobre el costo nuevo)
    expect(articulo.costo).toBeCloseTo(GALLETITAS.precio / REC_FACTOR, 2);
    expect(articulo.precios.every((p) => Math.abs(p - (GALLETITAS.precio / REC_FACTOR) * 1.5) < 0.01)).toBe(true);

    // La deuda con el proveedor subió lo facturado, y la compra lleva la marca de Marketplace
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar + a.factura.total, 2);
    const cta = await ctaCteConElProveedor(proveedorLocalId!);
    expect(cta.items.find((i) => i.pedidoB2BId === a.pedido.id)).toMatchObject({ tipo: "Compra" });
    await confirmada.getByTestId("link-cuenta-corriente").click();
    await expect(tienda.getByTestId(`marca-marketplace-${a.pedido.id}`).first()).toBeVisible({ timeout: 60000 });

    // Confirmar de nuevo se rechaza (R3) y no duplica nada
    const otra = await tienda.request.post(urlRecepcionApi(a.pedido.id), {
      data: { accion: "CONFIRMAR", renglones: [] },
    });
    expect(otra.status()).toBeGreaterThanOrEqual(400);
    expect(await comprobantesDeLaTienda(a.pedido.id)).toHaveLength(1);
    expect((await articuloRecDeLaTienda()).stock).toBe(RECIBIDAS_A * REC_FACTOR);
  });

  test("14.37 el proveedor ve 'La tienda confirmó 3 de 4', marca 'Entregado parcial' con la parada precargada y 'No entregado' bloqueado; la tienda registra la nota de crédito una sola vez", async () => {
    test.setTimeout(480_000);
    expect(recA, "14.36 tiene que haber confirmado la recepción").not.toBeNull();
    const a = recA!;
    const paradaId = await paradaIdDe(a);

    // El detalle del pedido del proveedor lo dice, con la recepción de la tienda
    await abrirPedidoDelProveedor(a.pedido);
    const tarjeta = proveedor.getByTestId("recepcion-tienda");
    await expect(tarjeta).toBeVisible({ timeout: 30000 });
    await expect(tarjeta.getByTestId("recepcion-confirmada")).toContainText("Recepción confirmada por la tienda");

    // La parada: "La tienda confirmó 3 de 4"; el modal abre precargado y sin "No entregado"
    await abrirCarga(a.carga);
    const parada = await paradaDelPedido(a.pedido);
    await expect(parada.getByTestId(`tienda-confirmo-${paradaId}`)).toHaveText(
      `La tienda confirmó ${RECIBIDAS_A} de ${FACTURADAS_A}`,
    );
    await parada.getByRole("button", { name: /^Marcar la parada/ }).click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByText("Marcar la parada", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByTestId("recepcion-tienda")).toContainText(
      `La tienda confirmó ${RECIBIDAS_A} de ${FACTURADAS_A}`,
    );
    await expect(modal.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
    await expect(modal.getByRole("radio", { name: "No entregado" })).toBeDisabled();
    await expect(modal.getByTestId("no-entregado-bloqueado")).toContainText(
      "La tienda ya confirmó la recepción: no se puede marcar como no entregado.",
    );
    const renglonParada = (await detalleDeLaCarga(a.carga.id)).paradas.find((p) => p.pedido.id === a.pedido.id)?.renglones[0]
      .detalleId;
    expect(renglonParada, "la parada tiene el renglón de las galletitas").toBeTruthy();
    await expect(modal.getByTestId(`renglon-${renglonParada}`).getByRole("textbox")).toHaveValue(String(RECIBIDAS_A));
    // Contra entrega: en un parcial el cobro arranca en "No cobrado"
    await expect(modal.getByRole("checkbox", { name: "Registrar cobro" })).not.toBeChecked();

    const marca = esperarMetodo(proveedor, "PATCH", URL_PARADAS);
    await modal.getByRole("button", { name: "Confirmar la parada" }).click();
    const resultado = await jsonOk<ResultadoEntregaApi>(await marca);
    expect(resultado).toMatchObject({
      pedidoId: a.pedido.id,
      estadoPedido: "ENTREGADO_PARCIAL",
      cobro: null,
      bajas: 0,
      cargaCerrada: true,
    });
    expect(resultado.notaCredito).not.toBeNull();
    expect(resultado.notaCredito!.total).toBeCloseTo(GALLETITAS.precio, 2);
    await modal.getByRole("button", { name: "Listo" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
    expect((await detalleDeLaCarga(a.carga.id)).carga.estado).toBe("CERRADO");

    // La tienda: la NC del proveedor está para registrar, por la diferencia
    await abrirPedidoDeLaTienda(a.pedido);
    let { pendientes } = await pantallaDeLaRecepcion(a.pedido.id);
    expect(pendientes?.notasCredito).toHaveLength(1);
    const nc = pendientes!.notasCredito[0];
    expect(nc.total).toBeCloseTo(GALLETITAS.precio, 2);
    const filaNc = tienda.getByTestId(`nc-pendiente-${nc.id}`);
    await expect(filaNc).toBeVisible({ timeout: 30000 });
    await expect(filaNc).toContainText(pesos(GALLETITAS.precio));
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar + a.factura.total, 2);

    // "Registrar nota de crédito" no mueve stock ni caja y baja lo que debe
    const salidaAntes = await salidaEfectivoDeLaTienda();
    await filaNc.getByRole("button", { name: "Registrar nota de crédito" }).click();
    const dialogo = tienda.getByRole("dialog");
    await expect(dialogo).toContainText("No mueve stock ni plata");
    const registra = esperarMetodo(tienda, "POST", `/api/marketplace/pedidos/${a.pedido.id}/nota-credito`);
    await dialogo.getByRole("button", { name: "Registrar nota de crédito" }).click();
    expect((await registra).status()).toBe(201);
    await expect(tienda.getByTestId(`nc-pendiente-${nc.id}`)).toHaveCount(0, { timeout: 30000 });

    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar + a.factura.total - GALLETITAS.precio, 2);
    expect((await articuloRecDeLaTienda()).stock).toBe(RECIBIDAS_A * REC_FACTOR);
    expect(await salidaEfectivoDeLaTienda()).toBeCloseTo(salidaAntes, 2);
    const comprobantes = await comprobantesDeLaTienda(a.pedido.id);
    expect(comprobantes.map((c) => c.tipo).sort()).toEqual(
      [TIPO_COMPROBANTE_COMPRA.COMPRA, TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR].sort(),
    );

    // Registrarla de nuevo se rechaza (R11) y no baja el saldo dos veces
    const repetida = await tienda.request.post(`/api/marketplace/pedidos/${a.pedido.id}/nota-credito`, {
      data: { ncId: nc.id },
    });
    expect(repetida.status()).toBe(409);
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar + a.factura.total - GALLETITAS.precio, 2);
    ({ pendientes } = await pantallaDeLaRecepcion(a.pedido.id));
    expect(pendientes?.notasCredito).toHaveLength(0);
  });

  test("14.38 el proveedor cobra lo que quedó debiendo la tienda: 'Registrar pago' sale de la caja de la tienda una sola vez y la deuda queda en cero", async () => {
    test.setTimeout(480_000);
    expect(recA, "14.37 tiene que haber registrado la nota de crédito").not.toBeNull();
    const a = recA!;
    const debia = a.factura.total - GALLETITAS.precio;

    // El proveedor cobra en efectivo lo que la factura todavía debe (la NC ya la bajó)
    expect(await cobrarLoQueDebeLaTienda([a.factura.comprobanteId])).toBe(1);
    expect((await pedidoParaEntregas(a.pedido.id)).venta?.pago).toMatchObject({ estado: "PAGADA", pendiente: 0 });

    await abrirPedidoDeLaTienda(a.pedido);
    const pago = tienda.getByTestId("pago-pendiente");
    await expect(pago).toBeVisible({ timeout: 30000 });
    await expect(pago).toContainText(pesos(debia));
    // Todavía debe lo mismo en su cuenta: el cobro del proveedor no cambia nada hasta que lo registre
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar + debia, 2);
    const salidaAntes = await salidaEfectivoDeLaTienda();

    await pago.getByRole("button", { name: "Registrar pago" }).click();
    const dialogo = tienda.getByRole("dialog");
    await expect(dialogo).toContainText("sale de tu caja abierta");
    await expect(dialogo.getByLabel("Monto")).toHaveValue(String(debia));
    const registra = esperarMetodo(tienda, "POST", `/api/marketplace/pedidos/${a.pedido.id}/pago`);
    await dialogo.getByRole("button", { name: "Registrar pago" }).click();
    expect((await registra).status()).toBe(201);
    await expect(tienda.getByTestId("pago-pendiente")).toHaveCount(0, { timeout: 30000 });

    // Un solo pago, atado al cobro del proveedor, que sale del efectivo de la caja; la deuda queda en cero
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar, 2);
    expect(await salidaEfectivoDeLaTienda()).toBeCloseTo(salidaAntes + debia, 2);
    const pagos = (await comprobantesDeLaTienda(a.pedido.id)).filter(
      (c) => c.tipo === TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
    );
    expect(pagos).toHaveLength(1);
    expect(pagos[0].total).toBeCloseTo(debia, 2);
    expect(pagos[0].cobroProveedorId).not.toBeNull();
    await expect(tienda.getByTestId("saldo-segun-proveedor")).toContainText(pesos(0));

    // Registrarlo otra vez se rechaza (R11): no sale otra vez de la caja ni baja el saldo
    const repetido = await tienda.request.post(`/api/marketplace/pedidos/${a.pedido.id}/pago`, { data: {} });
    expect(repetido.status()).toBe(409);
    expect(await repetido.text()).toContain("Ese pago ya está registrado");
    expect(await salidaEfectivoDeLaTienda()).toBeCloseTo(salidaAntes + debia, 2);
    expect(
      (await comprobantesDeLaTienda(a.pedido.id)).filter(
        (c) => c.tipo === TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
      ),
    ).toHaveLength(1);
  });

  test("14.39 un segundo pedido entregado con 1 galletita rota: la tienda informa la diferencia (ROTURA), el proveedor la 'Acepta con NC' (no volvió, baja) y la tienda registra la nota de crédito", async () => {
    test.setTimeout(600_000);
    expect(recA, "14.38 tiene que haber cobrado el primer pedido").not.toBeNull();
    const stockAntes = (await articuloRecDeLaTienda()).stock;
    const saldoAntes = await saldoConElProveedor();

    // 2 galletitas: el proveedor las factura, las manda y marca la entrega completa (sin cobro)
    const pedido = await enviarPedidoDeLaTienda([{ barras: GALLETITAS.barras, cantidad: 2 }], "REPARTO");
    const b = await facturarYSacarAReparto(pedido);
    recB = b;
    const marcado = await proveedor.request.patch(URL_PARADAS, {
      data: { accion: "MARCAR", paradaId: await paradaIdDe(b), resultado: "ENTREGADO" },
    });
    expect(marcado.status(), await marcado.text()).toBe(200);
    expect((await pedidoDeLaTiendaParaEntregas(pedido.id)).estado).toBe("ENTREGADO");

    // La tienda recibe 1 de 2: el renglón ya está asociado (con su factor), no se vuelve a preguntar
    const renglonId = await abrirRecepcion(b);
    await expect(tienda.getByTestId(`sin-asociar-${renglonId}`)).toHaveCount(0);
    await expect(tienda.getByText(REC_ARTICULO.descripcion, { exact: true })).toBeVisible();
    await expect(campoFactor()).toHaveValue(String(REC_FACTOR));
    await campoRecibido().fill("1");
    await campoMotivo().selectOption("ROTURA");
    await tienda.getByLabel(`Comentario de ${etiquetaGalletitas}`, { exact: true }).fill("Una caja llegó rota");
    await expect(tienda.getByTestId(`unidades-${renglonId}`)).toHaveText(`Entran ${REC_FACTOR} unidades`);
    const confirmar = tienda.getByRole("button", { name: "Confirmar recepción", exact: true });
    await expect(confirmar).toBeEnabled({ timeout: 15000 });
    const confirma = esperarMetodo(tienda, "POST", urlRecepcionApi(pedido.id));
    await confirmar.click();
    expect((await confirma).status()).toBe(200);
    await tienda.waitForURL(`**/compras/marketplace/pedidos/${pedido.id}`, { timeout: 60000 });

    // Entregado: la diferencia queda informada, entra lo recibido y la compra es por lo facturado
    const informada = tienda.getByTestId("estado-diferencia");
    await expect(informada).toBeVisible({ timeout: 30000 });
    await expect(informada).toContainText("Informada");
    expect((await articuloRecDeLaTienda()).stock).toBe(stockAntes + REC_FACTOR);
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAntes + b.factura.total, 2);
    expect((await pantallaDeLaRecepcion(pedido.id)).pantalla.pedido.estadoDiferencia).toBe("INFORMADA");

    // El proveedor ve "Diferencias informadas" con lo entregado, lo recibido y el motivo
    await abrirPedidoDelProveedor(pedido);
    const informadas = proveedor.getByTestId("diferencias-informadas");
    await expect(informadas).toBeVisible({ timeout: 30000 });
    const diferencias = informadas.getByTestId("tabla-diferencias");
    await expect(diferencias).toContainText(GALLETITAS.descripcion);
    await expect(diferencias).toContainText("Rotura");
    await expect(diferencias).toContainText("Una caja llegó rota");
    // "Aceptar con NC": la mercadería rota no volvió al depósito, así que se da de baja
    await proveedor.getByTestId("aceptar-diferencia").click();
    const modal = proveedor.getByRole("dialog");
    await expect(modal.getByTestId("aceptar-diferencia-aviso")).toBeVisible();
    await expect(modal.getByRole("button", { name: "Aceptar con NC" })).toBeDisabled();
    await modal.locator("label").filter({ hasText: /^No volvió$/ }).click();
    const acepta = proveedor.waitForResponse(
      (r) => r.request().method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/portal-proveedor/pedidos"),
      { timeout: 60000 },
    );
    await modal.getByRole("button", { name: "Aceptar con NC" }).click();
    expect((await acepta).status()).toBe(200);
    const resultado = modal.getByTestId("resultado-diferencia");
    await expect(resultado).toBeVisible({ timeout: 30000 });
    await expect(resultado.getByTestId("diferencia-nc")).toContainText(pesos(GALLETITAS.precio));
    await expect(resultado.getByTestId("diferencia-baja")).toBeVisible();
    await modal.getByRole("button", { name: "Cerrar" }).click();
    await expect(proveedor.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });

    // La tienda ve la diferencia aceptada y la NC lista para registrar
    await abrirPedidoDeLaTienda(pedido);
    await expect(tienda.getByTestId("estado-diferencia")).toContainText("Aceptada con NC", { timeout: 30000 });
    const { pendientes } = await pantallaDeLaRecepcion(pedido.id);
    expect(pendientes?.notasCredito).toHaveLength(1);
    const nc = pendientes!.notasCredito[0];
    expect(nc.total).toBeCloseTo(GALLETITAS.precio, 2);
    await tienda.getByTestId(`nc-pendiente-${nc.id}`).getByRole("button", { name: "Registrar nota de crédito" }).click();
    const dialogo = tienda.getByRole("dialog");
    const registra = esperarMetodo(tienda, "POST", `/api/marketplace/pedidos/${pedido.id}/nota-credito`);
    await dialogo.getByRole("button", { name: "Registrar nota de crédito" }).click();
    expect((await registra).status()).toBe(201);
    await expect(tienda.getByTestId(`nc-pendiente-${nc.id}`)).toHaveCount(0, { timeout: 30000 });

    // Debe lo facturado menos la NC, el stock no se movió y la diferencia sigue aceptada
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAntes + b.factura.total - GALLETITAS.precio, 2);
    expect((await articuloRecDeLaTienda()).stock).toBe(stockAntes + REC_FACTOR);
    expect((await pantallaDeLaRecepcion(pedido.id)).pantalla.pedido.estadoDiferencia).toBe("ACEPTADA");
  });

  test("14.40 'Artículos asociados' lista la asociación creada al confirmar: las galletitas del proveedor con 'E2E Rec Galletitas unidad' y factor 6", async () => {
    test.setTimeout(300_000);
    expect(recA, "14.36 tiene que haber confirmado la recepción").not.toBeNull();

    await tienda.goto("/compras/marketplace/asociaciones");
    await expect(tienda.getByRole("heading", { name: /Asociados/ })).toBeVisible({ timeout: 60000 });
    const buscador = tienda
      .getByPlaceholder(/Buscar por artículo del proveedor o tuyo/)
      .filter({ visible: true })
      .first();
    await buscador.fill(REC_ARTICULO.descripcion);
    const filaAsociacion = fila(tienda, REC_ARTICULO.descripcion);
    await expect(filaAsociacion).toBeVisible({ timeout: 30000 });
    await expect(filaAsociacion).toContainText(GALLETITAS.descripcion);
    await expect(filaAsociacion).toContainText(String(REC_FACTOR));
    await expect(filaAsociacion.getByRole("button", { name: /^Editar la asociación de/ })).toBeVisible();

    // Por la API: una sola asociación, la del proveedor E2E, con el factor elegido
    const { data } = await jsonOk<{
      data: { articulo: { descripcion: string }; factor: number; descripcionProveedor: string | null }[];
    }>(await tienda.request.get(`/api/marketplace/asociaciones?q=${encodeURIComponent(REC_ARTICULO.descripcion)}`));
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ factor: REC_FACTOR, descripcionProveedor: GALLETITAS.descripcion });
  });

  test("limpieza de la recepción: se cobra lo que debía el segundo pedido, sin compras ni asociaciones, el artículo con su costo y sin stock, y la caja de la tienda como estaba", async () => {
    test.setTimeout(480_000);
    expect(recA && recB, "14.36 y 14.39 tienen que haber corrido").toBeTruthy();

    // El proveedor cobra lo que quedó debiendo el segundo pedido; se restauran las entregas y su caja
    await restaurarEntregas();
    await restaurarEntornoDePedidos();
    await cerrarCajaSiLaAbrioLaFase();
    expect(cajaAbiertaPorLaFase).toBe(false);

    // La tienda: sin compras, NC ni pagos de los pedidos; sin asociaciones; costo, precio y stock de antes
    const limpiado = await limpiarLaRecepcionDeLaFase();
    expect(limpiado.comprobantes).toBeGreaterThanOrEqual(5);
    expect(limpiado.asociaciones).toBe(1);
    const articulo = await articuloRecDeLaTienda();
    expect(articulo).toMatchObject({ stock: 0, costo: REC_ARTICULO.costo });
    expect(articulo.precios.every((p) => p === REC_ARTICULO.precio)).toBe(true);
    for (const r of [recA!, recB!]) expect(await comprobantesDeLaTienda(r.pedido.id)).toHaveLength(0);
    expect(await saldoConElProveedor()).toBeCloseTo(saldoAlEmpezar, 2);
    const { data } = await jsonOk<{ data: unknown[] }>(
      await tienda.request.get(`/api/marketplace/asociaciones?q=${encodeURIComponent(REC_ARTICULO.descripcion)}`),
    );
    expect(data).toHaveLength(0);

    // La caja de la tienda, abierta o cerrada como estaba
    await restaurarLaCajaDeLaTienda();
    expect(cajaTiendaAlEmpezar).toBeNull();
    pedidosDeLaRecepcion = [];
    recA = recB = null;
  });
});
