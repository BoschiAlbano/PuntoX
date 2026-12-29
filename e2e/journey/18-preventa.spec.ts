/**
 * Fase 18 — SPEC-CALLE-001 y SPEC-CALLE-002: módulo de preventa (18.1 a 18.7) y el preventista en la calle
 * (18.8 a 18.12). Usa solo el proveedor E2E, que crea la fase 14, y su artículo "E2E Pub Alfajor Triple".
 *
 * El proveedor prende el módulo → da acceso al depósito al preventista → crea una zona → le asigna tres
 * clientes → carga una ubicación → reordena la ruta de hoy → mira el panel → cambia los días de la zona →
 * apaga el módulo, que se oculta sin perder nada.
 *
 * El preventista, en un teléfono: inicia sesión y cae en su ruta → registra una visita lejos del cliente →
 * busca a uno fuera de ruta y le toma un pedido, que sigue al recargar → la administración lo ve en Pedidos y
 * en el panel → un cliente ajeno le da 404 → con el módulo apagado, la pantalla lo explica.
 *
 * La ubicación del teléfono la pone la prueba: no depende del GPS ni de la cámara.
 *
 * No depende del servicio de mapas ni del buscador de direcciones: ninguna comprobación los mira.
 *
 * Es repetible el mismo día. Al terminar, aun si falla, borra sus zonas y clientes, bloquea al preventista y
 * deja el módulo como estaba. Si la corrida se mata, la preparación de la siguiente limpia los restos.
 * Un cliente con pedidos no se puede borrar: "Despensa Calle E2E" es permanente, sale de la cartera y sus
 * pedidos quedan rechazados.
 */
import { expect, type APIResponse, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { test, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";

/** Solo lo de esta fase empieza así: la limpieza no toca nada más. */
const PREFIJO = "E2E F18";
const ZONA = `${PREFIJO} Centro`;
const CLIENTES = ["Almacén", "Bazar", "Kiosco"].map((n) => `${PREFIJO} ${n}`);
/** Exclusivo de la fase: con clientes cargados a mano, los números del panel no darían. */
const EMPLEADO = { nombre: "Marcos", apellido: "Calle E2E", usuario: "preventista_calle_e2e" };
const NOMBRE_EMPLEADO = `${EMPLEADO.nombre} ${EMPLEADO.apellido}`;
const UBICACION = { latitud: -38.7183, longitud: -62.2663 };

/** Recibe los pedidos de la fase. No empieza con el prefijo: la limpieza no lo borra. */
const COMPRADOR = "Despensa Calle E2E";
/** Lo crea la fase 14, con stock y precio. */
const ARTICULO = "E2E Pub Alfajor Triple";
const TELEFONO = { width: 360, height: 780 };
/** A 1,2 km del cliente con ubicación. */
const LEJOS = { latitude: UBICACION.latitud + 0.0108, longitude: UBICACION.longitud };
const NOTA = `${PREFIJO} vuelve el lunes`;

const API_PEDIDOS = "/api/portal-proveedor/pedidos";
const BASE = "/api/portal-proveedor/preventa";
const API_PERFIL = "/api/portal-proveedor/perfil";
const PANTALLA = "/portal-proveedor/preventa";
const CARPETA_CAPTURAS = "test-results/fase-18";

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
/** De 1 (lunes) a 7 (domingo). */
const DIA_HOY = new Date(`${HOY}T12:00:00Z`).getUTCDay() || 7;
const OTRO_DIA = (DIA_HOY % 7) + 1;

type ClienteCartera = {
  id: number;
  nombre: string;
  enCartera: boolean;
  diasVisita: number[];
  latitud: number | null;
  longitud: number | null;
  zona: { nombre: string } | null;
  preventista: { nombre: string } | null;
};
type Empleado = { personaId: number; usuarioId: number; username: string | null };

let contexto: BrowserContext;
let page: Page;
let usuarioId = 0;
let moduloOriginal: boolean | null = null;
let contraEntregaOriginal: boolean | null = null;
let compradorId = 0;
/** El teléfono del preventista. */
let telefono: Page;

/* ------------------------------ API ------------------------------ */

async function json<T>(r: APIResponse): Promise<T> {
  const texto = await r.text();
  expect(r.ok(), `${r.url()} → ${r.status()} ${texto}`).toBe(true);
  return JSON.parse(texto) as T;
}
const leer = async <T>(url: string) => json<T>(await page.request.get(url));
const buscar = encodeURIComponent(PREFIJO);

/** Hace `accion` y espera la respuesta de ese pedido. */
async function alResponder(metodo: string, ruta: string, accion: () => Promise<unknown>) {
  const [respuesta] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === metodo && new URL(r.url()).pathname === ruta, {
      timeout: 60000,
    }),
    accion(),
  ]);
  expect(respuesta.status(), `${metodo} ${ruta}: ${await respuesta.text()}`).toBeLessThan(300);
}

const moduloActivo = async () =>
  (await leer<{ perfil: { moduloPreventaActivo: boolean } }>(API_PERFIL)).perfil.moduloPreventaActivo;
const fijarModulo = async (moduloPreventaActivo: boolean) =>
  json(await page.request.patch(API_PERFIL, { data: { moduloPreventaActivo } }));

const cartera = async () =>
  (await leer<{ data: ClienteCartera[] }>(`${BASE}/cartera?q=${buscar}&limit=100`)).data;
const rolesDelModulo = async () =>
  (await leer<{ data: { Id: number; nombre: string; predefinido?: boolean }[] }>("/api/roles?limit=100")).data
    .filter((r) => r.predefinido)
    .map(({ Id, nombre }) => ({ Id, nombre }))
    .sort((a, b) => a.Id - b.Id);
const rutaDeHoy = async () =>
  (await leer<{ clientes: { nombre: string }[] }>(`${BASE}/ruta?preventistaId=${usuarioId}&fecha=${HOY}`)).clientes.map(
    (c) => c.nombre,
  );

/** Borra los clientes de la fase, y con ellos su cartera. */
async function borrarClientes() {
  const { data } = await leer<{ data: { Id: number; Nombre: string; EstaEliminado: boolean }[] }>(
    `/api/clientes?q=${buscar}&limit=100&incluirInactivos=true`,
  );
  for (const c of data.filter((x) => x.Nombre.startsWith(PREFIJO))) {
    if (!c.EstaEliminado) await json(await page.request.delete(`/api/clientes?Id=${c.Id}`));
    await json(await page.request.delete(`/api/clientes?Id=${c.Id}&permanente=true`));
  }
}

/** El cliente permanente que recibe los pedidos, activo y fuera de la cartera. */
async function prepararComprador(datos: Record<string, unknown>) {
  const url = `/api/clientes?q=${encodeURIComponent(COMPRADOR)}&limit=20&incluirInactivos=true`;
  const buscarlo = async () =>
    (await leer<{ data: { Id: number; Nombre: string; EstaEliminado: boolean }[] }>(url)).data.find(
      (c) => c.Nombre === COMPRADOR,
    );
  let comprador = await buscarlo();
  if (!comprador) {
    await json(
      await page.request.post("/api/clientes", {
        data: { ...datos, Nombre: COMPRADOR, Mail: "despensa-calle@puntox-test.com" },
      }),
    );
    comprador = (await buscarlo())!;
  } else if (comprador.EstaEliminado) {
    await json(await page.request.delete(`/api/clientes?Id=${comprador.Id}`));
  }
  compradorId = comprador.Id;
}

const pedidosDelComprador = async () =>
  (
    await leer<{ data: { id: number; estado: string; origen: string; preventista?: string; numeroTexto: string }[] }>(
      `${API_PEDIDOS}?clienteId=${compradorId}&estado=EN_REVISION,PENDIENTE&limit=100`,
    )
  ).data;

/** Rechaza los pedidos abiertos, para liberar lo reservado, y saca al cliente de la cartera. */
async function soltarComprador() {
  if (!compradorId) return;
  for (const { id } of await pedidosDelComprador()) {
    await json(
      await page.request.patch(API_PEDIDOS, { data: { id, accion: "RECHAZAR", motivo: "Prueba E2E" } }),
    );
  }
  expect(await pedidosDelComprador(), "pedidos de la fase sin rechazar").toEqual([]);
  await json(await page.request.patch(`${BASE}/cartera`, { data: { accion: "QUITAR", ids: [compradorId] } }));
}

/** Necesita el módulo prendido y sus clientes ya borrados. */
async function borrarZonas() {
  const { data } = await leer<{ data: { id: number; nombre: string; estaEliminado: boolean }[] }>(
    `${BASE}/zonas?q=${buscar}&limit=100&incluirInactivos=true`,
  );
  for (const z of data.filter((x) => x.nombre.startsWith(PREFIJO))) {
    if (!z.estaEliminado) await json(await page.request.delete(`${BASE}/zonas?Id=${z.id}`));
    await json(await page.request.delete(`${BASE}/zonas?Id=${z.id}&permanente=true`));
  }
}

const buscarEmpleado = async () =>
  (
    await leer<{ data: Empleado[] }>(`/api/empleados?q=${encodeURIComponent(EMPLEADO.apellido)}&limit=50`)
  ).data.find((e) => e.username === EMPLEADO.usuario);

/** El empleado con el rol del módulo, desbloqueado y sin ninguna sucursal. */
async function prepararPreventista(rolId: number, localidadId: number) {
  let empleado = await buscarEmpleado();
  if (!empleado) {
    await json(
      await page.request.post("/api/empleados", {
        data: {
          nombre: EMPLEADO.nombre,
          apellido: EMPLEADO.apellido,
          direccion: "Calle Test 123",
          localidadId,
          nombreUsuario: EMPLEADO.usuario,
          modoAcceso: "password",
          password: credenciales.e2eAdminPassword,
          rolId,
        },
      }),
    );
    empleado = (await buscarEmpleado())!;
  } else {
    await json(
      await page.request.patch("/api/empleados", { data: { usuarioId: empleado.usuarioId, bloquear: false } }),
    );
    await json(
      await page.request.put("/api/empleados", {
        data: { personaId: empleado.personaId, rolId, sucursalId: [] },
      }),
    );
  }
  usuarioId = empleado.usuarioId;
}

/* ------------------------------ Pantalla ------------------------------ */

const TAMANOS = {
  computadora: { width: 1280, height: 1200 },
  celular: { width: 390, height: 1600 },
} as const;

/** Captura en los dos tamaños y controla que nada se desborde a lo ancho. */
async function capturar(nombre: string, principal: Locator, alCambiar: () => Promise<unknown>) {
  const original = page.viewportSize()!;
  try {
    for (const [tamano, medidas] of Object.entries(TAMANOS)) {
      await page.setViewportSize(medidas);
      // Las tablas eligen sus columnas al montarse
      await alCambiar();
      await expect(principal, `${nombre} en ${tamano}`).toBeVisible({ timeout: 60000 });
      await page.waitForTimeout(nombre.includes("ruta") ? 4000 : 600);
      await page.screenshot({ path: `${CARPETA_CAPTURAS}/${nombre}-${tamano}.png` });
      const sobra = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("main")].map((e) => e.scrollWidth - e.clientWidth),
      );
      expect(Math.max(...sobra), `${nombre} en ${tamano}: se desborda a lo ancho`).toBeLessThanOrEqual(1);
    }
  } finally {
    await page.setViewportSize(original);
  }
}

const seccionPreventa = () => page.getByRole("button", { name: "Preventa", exact: true });
const interruptor = () => page.getByRole("switch", { name: "Usar el módulo de preventa" });

/** Prende o apaga desde Perfil comercial. */
async function cambiarDesdeElPerfil() {
  await page.goto("/portal-proveedor/perfil");
  await expect(interruptor()).toBeAttached({ timeout: 60000 });
  await interruptor().click({ force: true });
  await alResponder("PATCH", API_PERFIL, () => page.getByRole("button", { name: "Guardar", exact: true }).click());
}

async function abrirCartera() {
  await page.goto(`${PANTALLA}/cartera`);
  await page.getByLabel("Buscar en la tabla").fill(PREFIJO, { timeout: 60000 });
  await expect(filaDe(CLIENTES[0])).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole("grid").getByRole("row")).toHaveCount(CLIENTES.length + 1, { timeout: 30000 });
}
const filaDe = (nombre: string) => page.getByRole("grid").getByRole("row").filter({ hasText: nombre });

/* ------------------------------ Teléfono ------------------------------ */

async function entrarComoPreventista() {
  await telefono.goto("/signin");
  await expect(async () => {
    await telefono.getByLabel(/nombre de usuario/i).fill(EMPLEADO.usuario);
    await telefono.getByLabel("Contraseña", { exact: true }).fill(credenciales.e2eAdminPassword);
    await Promise.all([
      telefono.waitForRequest((r) => r.url().endsWith("/api/auth/login"), { timeout: 5000 }),
      telefono.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click({ timeout: 5000 }),
    ]);
  }).toPass({ timeout: 25000 });
}

/** Captura del teléfono: nada se desborda a 360 px y lo que se toca mide 44 px o más (T09). */
async function capturarTelefono(nombre: string) {
  await telefono.waitForTimeout(600);
  await telefono.screenshot({ path: `${CARPETA_CAPTURAS}/${nombre}-telefono.png` });
  const { sobra, chicos } = await telefono.evaluate(() => {
    const visible = (e: Element) => e.getClientRects().length > 0;
    return {
      sobra: [document.documentElement, ...document.querySelectorAll("main")].map((e) => e.scrollWidth - e.clientWidth),
      chicos: [...document.querySelectorAll("main a, main button, nav a, [role=dialog] section button")]
        // El botón de limpiar vive adentro del campo, que ya es alto; la cruz del modal es de HeroUI
        .filter((e) => visible(e) && !e.closest("[data-slot=input-wrapper]") && e.getAttribute("aria-label") !== "Close")
        .filter((e) => Math.round(e.getBoundingClientRect().height) < 44)
        .map((e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").trim()),
    };
  });
  expect(Math.max(...sobra), `${nombre}: se desborda a lo ancho`).toBeLessThanOrEqual(1);
  expect(chicos, `${nombre}: botones de menos de 44 px`).toEqual([]);
}

/** Toca y espera lo que respondió la API de la calle. */
async function alResponderElTelefono<T>(ruta: string, accion: () => Promise<unknown>): Promise<T> {
  const [respuesta] = await Promise.all([
    telefono.waitForResponse(
      (r) => {
        const url = new URL(r.url());
        return r.request().method() === "POST" && url.pathname === ruta && !url.searchParams.has("validar");
      },
      { timeout: 60000 },
    ),
    accion(),
  ]);
  expect(respuesta.status(), `${ruta}: ${await respuesta.text()}`).toBeLessThan(300);
  return (await respuesta.json()) as T;
}

/* ------------------------------ La fase ------------------------------ */

test.describe.serial("Fase 18 — SPEC-CALLE-001 y 002: módulo de preventa y calle", () => {
  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    contexto = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: { width: 1440, height: 1000 },
    });
    page = await contexto.newPage();
    await loginAsE2EProveedor(page);
    const delTelefono = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: TELEFONO,
      hasTouch: true,
      geolocation: LEJOS,
      permissions: ["geolocation"],
    });
    telefono = await delTelefono.newPage();
  });

  test.afterAll(async () => {
    test.setTimeout(180_000);
    const fallas: string[] = [];
    const paso = async (nombre: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        fallas.push(`${nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    if (moduloOriginal !== null) {
      const original = moduloOriginal;
      await paso("prender para limpiar", () => fijarModulo(true));
      await paso("pedidos y cartera del comprador", soltarComprador);
      await paso("clientes", borrarClientes);
      await paso("zonas", borrarZonas);
      if (usuarioId) {
        await paso("preventista", async () =>
          json(await page.request.patch("/api/empleados", { data: { usuarioId, bloquear: true } })),
        );
      }
      await paso("módulo como estaba", async () => {
        await fijarModulo(original);
        expect(await moduloActivo()).toBe(original);
      });
    }
    if (contraEntregaOriginal !== null) {
      await paso("contra entrega como estaba", async () =>
        json(await page.request.patch(API_PERFIL, { data: { aceptaContraEntrega: contraEntregaOriginal } })),
      );
    }
    await telefono?.context().close().catch(() => undefined);
    await contexto?.close().catch(() => undefined);
    expect(fallas, "la limpieza quedó incompleta").toEqual([]);
  });

  test("preparación: sin restos de otra corrida, con tres clientes y un preventista sin depósito", async () => {
    test.setTimeout(180_000);
    moduloOriginal = await moduloActivo();
    await fijarModulo(true);
    await borrarClientes();
    await borrarZonas();

    const [localidad] = await leer<{ Id: number }[]>("/api/localidades?q=San");
    const [condicion] = await leer<{ id: number }[]>("/api/condiciones-iva");
    for (const [i, Nombre] of CLIENTES.entries()) {
      await json(
        await page.request.post("/api/clientes", {
          data: {
            Nombre,
            Apellido: "-",
            Direccion: `Calle Test ${i + 1}`,
            Mail: `f18-cliente-${i + 1}@puntox-test.com`,
            LocalidadId: localidad.Id,
            CondicionIvaId: condicion.id,
          },
        }),
      );
    }
    await prepararComprador({
      Apellido: "-",
      Direccion: "Calle Test 10",
      LocalidadId: localidad.Id,
      CondicionIvaId: condicion.id,
    });
    await soltarComprador();
    const { perfil } = await leer<{ perfil: { aceptaContraEntrega: boolean } }>(API_PERFIL);
    if (!perfil.aceptaContraEntrega) {
      contraEntregaOriginal = false;
      await json(await page.request.patch(API_PERFIL, { data: { aceptaContraEntrega: true } }));
    }
    const rol = (await rolesDelModulo()).find((r) => r.nombre.startsWith("Preventista"));
    expect(rol, "prender el módulo crea el rol Preventista").toBeTruthy();
    await prepararPreventista(rol!.Id, localidad.Id);
    await fijarModulo(false);
  });

  test("18.1 apagado no se ve ni responde; al prenderlo aparece el menú sin volver a iniciar sesión", async () => {
    test.setTimeout(180_000);
    expect((await page.request.get(`${BASE}/cartera`)).status()).toBe(403);
    await page.goto(`${PANTALLA}/cartera`);
    await expect(page).not.toHaveURL(/preventa/, { timeout: 60000 });
    await expect(seccionPreventa()).toHaveCount(0);

    await cambiarDesdeElPerfil();
    await expect(seccionPreventa()).toBeVisible({ timeout: 30000 });
    expect(await rolesDelModulo()).toHaveLength(2);
    await capturar("01-perfil", interruptor().locator("xpath=ancestor::*[self::label or self::div][1]"), () =>
      interruptor().scrollIntoViewIfNeeded(),
    );
  });

  test("18.2 el preventista sin acceso al depósito lo recibe con un clic", async () => {
    test.setTimeout(120_000);
    await page.goto(`${PANTALLA}/preventistas`);
    const tarjeta = page.getByRole("listitem").filter({ hasText: NOMBRE_EMPLEADO });
    await expect(tarjeta.getByText("Sin acceso al depósito")).toBeVisible({ timeout: 60000 });
    await alResponder("PATCH", `${BASE}/preventistas`, () =>
      tarjeta.getByRole("button", { name: `Dar acceso al depósito a ${NOMBRE_EMPLEADO}` }).click(),
    );
    await expect(tarjeta.getByText("Con acceso al depósito")).toBeVisible({ timeout: 30000 });
    await capturar("02-preventistas", tarjeta, () => page.reload());
  });

  test("18.3 crea la zona con su preventista y sus días", async () => {
    test.setTimeout(120_000);
    await page.goto(`${PANTALLA}/zonas`);
    await page.getByRole("button", { name: "Nueva zona" }).filter({ visible: true }).first().click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await modal.getByRole("textbox", { name: /Nombre/ }).fill(ZONA);
    await elegirOpcion(page, modal.getByRole("button", { name: /Preventista/ }), NOMBRE_EMPLEADO);
    await modal.getByRole("checkbox", { name: DIAS[DIA_HOY - 1] }).click({ force: true });
    await modal.getByRole("checkbox", { name: DIAS[OTRO_DIA - 1] }).click({ force: true });
    await alResponder("POST", `${BASE}/zonas`, () => modal.getByRole("button", { name: /Crear|Guardar/ }).click());
    await expect(modal).toHaveCount(0, { timeout: 15000 });
    await capturar("03-zonas", filaDe(ZONA), () => page.reload());
  });

  test("18.4 asigna la zona a los tres clientes juntos: quedan con su preventista y sus días", async () => {
    test.setTimeout(180_000);
    await abrirCartera();
    for (const nombre of CLIENTES) {
      const casilla = filaDe(nombre).getByRole("checkbox");
      await casilla.click({ force: true });
      await expect(casilla).toBeChecked();
    }
    await page.getByRole("button", { name: "Más opciones: 3 seleccionados" }).filter({ visible: true }).click();
    await page.getByRole("menuitem", { name: "Asignar zona, preventista o días" }).click();
    const modal = page.getByRole("dialog").filter({ hasText: "Asignar 3 clientes" });
    await elegirOpcion(page, modal.getByRole("button", { name: /Zona de venta/ }), ZONA);
    await expect(modal.getByRole("checkbox", { name: DIAS[DIA_HOY - 1] })).toBeChecked();
    await expect(modal.getByRole("button", { name: /Preventista/ })).toContainText(NOMBRE_EMPLEADO);
    await alResponder("PATCH", `${BASE}/cartera`, () =>
      modal.getByRole("button", { name: "Asignar", exact: true }).click(),
    );
    await expect(modal).toHaveCount(0, { timeout: 15000 });

    const dias = [DIA_HOY, OTRO_DIA].sort((a, b) => a - b);
    const filas = await cartera();
    expect(filas).toHaveLength(CLIENTES.length);
    for (const c of filas) {
      expect(c).toMatchObject({
        enCartera: true, zona: { nombre: ZONA }, preventista: { nombre: NOMBRE_EMPLEADO }, diasVisita: dias,
      });
    }
    await capturar("04-cartera", filaDe(CLIENTES[0]), abrirCartera);
  });

  test("18.5 pegar un link de Google Maps le carga la ubicación al cliente", async () => {
    test.setTimeout(120_000);
    await abrirCartera();
    // El worker del mapa lo sirve PuntoX: si no está, el mapa no carga nunca, funcione o no el servicio
    const worker = page.waitForResponse((r) => r.url().includes("maplibre-gl-worker"), { timeout: 60000 });
    await page.getByRole("button", { name: `Editar ${CLIENTES[1]}` }).filter({ visible: true }).click();
    expect((await worker).status(), "el worker del mapa").toBe(200);
    const modal = page.getByRole("dialog");
    await modal
      .getByLabel(/Link de Google Maps/)
      .fill(`https://www.google.com/maps?q=${UBICACION.latitud},${UBICACION.longitud}`);
    await alResponder("POST", `${BASE}/ubicacion`, () => modal.getByRole("button", { name: "Usar link" }).click());
    await expect(modal.getByText(`${UBICACION.latitud}, ${UBICACION.longitud}`)).toBeVisible();
    await page.waitForTimeout(4000); // que el mapa llegue a verse en la captura
    // Si el servicio no respondió, en su lugar está el aviso
    const mapa = modal.locator(".maplibregl-map");
    if (await mapa.count()) expect((await mapa.boundingBox())!.height, "el alto del mapa").toBeGreaterThan(150);
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/05-cliente-computadora.png` });
    await alResponder("PATCH", `${BASE}/cartera`, () => modal.getByRole("button", { name: "Guardar cambios" }).click());
    await expect(modal).toHaveCount(0, { timeout: 15000 });
    expect((await cartera()).find((c) => c.nombre.startsWith(CLIENTES[1]))).toMatchObject(UBICACION);
  });

  test("18.6 reordena la ruta de hoy, avisa que cambia en el otro día, y el panel la cuenta", async () => {
    test.setTimeout(180_000);
    const abrirRuta = async () => {
      await page.goto(`${PANTALLA}/ruta`);
      const selector = page.getByRole("button", { name: /Preventista/ }).filter({ hasText: /./ }).first();
      await expect(selector).toBeVisible({ timeout: 60000 });
      if (!(await selector.textContent())?.includes(NOMBRE_EMPLEADO)) {
        await elegirOpcion(page, selector, NOMBRE_EMPLEADO);
      }
      await expect(page.locator("[data-cliente]")).toHaveCount(3, { timeout: 60000 });
    };
    await abrirRuta();
    await expect(page.getByText("2 clientes sin ubicación", { exact: false })).toBeVisible();
    const antes = await rutaDeHoy();
    await page.locator('[data-cliente] [data-sentido="bajar"]').first().click();
    await expect(page.getByText("También cambia en sus otras visitas", { exact: false })).toBeVisible();
    await alResponder("PATCH", `${BASE}/ruta`, () => page.getByRole("button", { name: "Guardar orden" }).click());
    expect(await rutaDeHoy()).toEqual([antes[1], antes[0], antes[2]]);
    await capturar("06-ruta", page.locator("[data-cliente]").first(), abrirRuta);

    const { preventistas } = await leer<{
      preventistas: { id: number; clientes: number; visitasHoy: number; vendido: number }[];
    }>(`${BASE}/panel?periodo=hoy`);
    expect(preventistas.find((p) => p.id === usuarioId)).toMatchObject({ clientes: 3, visitasHoy: 3, vendido: 0 });
    await capturar("07-panel", page.getByText(NOMBRE_EMPLEADO).filter({ visible: true }).first(), () =>
      page.goto(PANTALLA),
    );
  });

  test("18.7 cambiar los días de la zona pregunta por sus clientes; apagar el módulo no pierde nada", async () => {
    test.setTimeout(240_000);
    await page.goto(`${PANTALLA}/zonas`);
    await page.getByRole("button", { name: `Editar ${ZONA}` }).filter({ visible: true }).click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await modal.getByRole("checkbox", { name: DIAS[OTRO_DIA - 1] }).click({ force: true });
    await alResponder("PATCH", `${BASE}/zonas`, () => modal.getByRole("button", { name: "Guardar cambios" }).click());
    await expect(page.getByText(/tiene 3 clientes/)).toBeVisible({ timeout: 30000 });
    // Todavía no cambió ninguno
    expect((await cartera()).every((c) => c.diasVisita.length === 2)).toBe(true);
    await alResponder("PATCH", `${BASE}/zonas`, () =>
      page.getByRole("button", { name: "Pasar a los clientes" }).click(),
    );
    const guardada = await cartera();
    expect(guardada.every((c) => c.diasVisita.length === 1 && c.diasVisita[0] === DIA_HOY)).toBe(true);
    const orden = await rutaDeHoy();
    const roles = await rolesDelModulo();

    await cambiarDesdeElPerfil();
    await expect(seccionPreventa()).toHaveCount(0, { timeout: 30000 });
    expect((await page.request.get(`${BASE}/cartera`)).status()).toBe(403);

    await cambiarDesdeElPerfil();
    await expect(seccionPreventa()).toBeVisible({ timeout: 30000 });
    expect(await cartera()).toEqual(guardada);
    expect(await rutaDeHoy()).toEqual(orden);
    expect(await rolesDelModulo()).toEqual(roles);
  });

  test("18.8 el preventista inicia sesión en el teléfono y cae en su ruta de hoy", async () => {
    test.setTimeout(180_000);
    await entrarComoPreventista();
    await telefono.waitForURL((url) => url.pathname === "/calle", { timeout: 60000 });
    await expect(telefono.getByText("0 de 3", { exact: true })).toBeVisible({ timeout: 60000 });
    const lista = telefono.getByRole("list", { name: "Clientes de hoy" }).getByRole("listitem");
    await expect(lista).toHaveCount(3);
    // El mismo orden que dejó la oficina
    const orden = await rutaDeHoy();
    for (const [i, nombre] of orden.entries()) await expect(lista.nth(i)).toContainText(nombre);
    await capturarTelefono("08-ruta");
    await telefono.getByRole("link", { name: "Más" }).click();
    await expect(telefono.getByRole("button", { name: "Cerrar sesión" })).toBeVisible({ timeout: 60000 });
    await capturarTelefono("09-mas");
  });

  test("18.9 registra una visita sin pedido: avisa que está lejos y deja guardar", async () => {
    test.setTimeout(180_000);
    await telefono.goto("/calle");
    await telefono.getByRole("link", { name: new RegExp(CLIENTES[1]) }).click({ timeout: 60000 });
    await expect(telefono.getByRole("heading", { name: new RegExp(CLIENTES[1]) })).toBeVisible({ timeout: 60000 });
    await capturarTelefono("10-ficha");
    await telefono.getByRole("button", { name: "Registrar visita" }).click();
    await expect(telefono.getByText(/Estás a 1,2 km de/)).toBeVisible({ timeout: 30000 });
    await telefono.getByRole("radio", { name: "Sin pedido" }).click();
    await telefono.getByRole("radio", { name: "Tiene stock" }).click();
    await telefono.getByRole("textbox", { name: /Notas/ }).fill(NOTA);
    await capturarTelefono("11-visita");
    const visita = await alResponderElTelefono<{ lejos: boolean; resultado: string }>("/api/calle/visitas", () =>
      telefono.getByRole("button", { name: "Guardar visita" }).click(),
    );
    expect(visita).toMatchObject({ lejos: true, resultado: "SIN_PEDIDO" });
    await telefono.getByRole("link", { name: "Volver a la ruta" }).click();
    await expect(telefono.getByText("1 de 3", { exact: true })).toBeVisible({ timeout: 60000 });
    await expect(telefono.getByRole("link", { name: new RegExp(CLIENTES[1]) })).toContainText("Sin pedido");
  });

  test("18.10 le toma un pedido a un cliente fuera de ruta; el borrador sigue al recargar", async () => {
    test.setTimeout(240_000);
    await json(
      await page.request.patch(`${BASE}/cartera`, {
        data: { accion: "ASIGNAR", ids: [compradorId], preventistaId: usuarioId, diasVisita: [OTRO_DIA] },
      }),
    );
    await telefono.goto("/calle");
    await telefono.getByRole("searchbox", { name: "Buscar otro cliente" }).fill(COMPRADOR, { timeout: 60000 });
    await telefono.getByRole("link", { name: new RegExp(COMPRADOR) }).click({ timeout: 60000 });
    await telefono.getByRole("link", { name: "Tomar pedido" }).click({ timeout: 60000 });
    await telefono.getByRole("searchbox", { name: "Buscar artículo" }).fill(ARTICULO, { timeout: 60000 });
    await telefono.getByRole("button", { name: `Agregar ${ARTICULO}` }).click({ timeout: 60000 });
    const cantidad = telefono.getByRole("textbox", { name: `Cantidad de ${ARTICULO}` });
    await expect(cantidad).toBeVisible();
    const pedida = await cantidad.inputValue();

    await telefono.reload();
    await expect(cantidad).toHaveValue(pedida, { timeout: 60000 });
    const enviar = telefono.getByRole("button", { name: "Enviar pedido" });
    // Si no llega al mínimo del proveedor, suma hasta llegar
    await expect(telefono.getByText(/^\$/).first()).toBeVisible({ timeout: 60000 });
    for (let i = 0; i < 20 && (await telefono.getByText(/· faltan/).isVisible()); i++) {
      await telefono.getByRole("button", { name: `Sumar ${ARTICULO}` }).click();
      await telefono.waitForTimeout(1500);
    }
    await expect(enviar).toBeEnabled({ timeout: 60000 });
    await capturarTelefono("12-pedido");
    const enviado = await alResponderElTelefono<{ id: number; numeroTexto: string }>("/api/calle/pedidos", () =>
      enviar.click(),
    );
    await expect(telefono.getByText(`Pedido ${enviado.numeroTexto} enviado`)).toBeVisible({ timeout: 30000 });
    await capturarTelefono("13-enviado");

    await telefono.goto("/calle/mas");
    await telefono.getByRole("button", { name: new RegExp(enviado.numeroTexto) }).click({ timeout: 60000 });
    await expect(telefono.getByRole("link", { name: "Agregar a este pedido" })).toBeVisible({ timeout: 60000 });

    expect((await pedidosDelComprador()).find((p) => p.id === enviado.id)).toMatchObject({
      origen: "PREVENTISTA",
      preventista: NOMBRE_EMPLEADO,
    });
  });

  test("18.11 la oficina ve el pedido y las visitas; un cliente ajeno le da 404 al preventista", async () => {
    test.setTimeout(240_000);
    const [pedido] = await pedidosDelComprador();
    await page.goto(`/portal-proveedor/pedidos/${pedido.id}`);
    await expect(page.getByText(`Preventista: ${NOMBRE_EMPLEADO}`)).toBeVisible({ timeout: 60000 });
    await expect(page.getByText("Pedido tomado por el preventista")).toBeVisible();

    const verElDia = async () => {
      await page.goto(PANTALLA);
      await page.getByRole("button", { name: "Hoy", exact: true }).click({ timeout: 60000 });
      await expect(page.getByText(NOTA)).toBeVisible({ timeout: 60000 });
    };
    await verElDia();
    const visitas = page.getByRole("region", { name: /Visitas del día/ });
    await expect(visitas.getByText("A 1,2 km del cliente")).toBeVisible();
    await expect(visitas.getByRole("link", { name: pedido.numeroTexto })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(NOMBRE_EMPLEADO) })).toContainText("1 de 3");
    await capturar("14-panel-dia", visitas, verElDia);

    // Sale de la cartera: deja de ser suyo
    await json(await page.request.patch(`${BASE}/cartera`, { data: { accion: "QUITAR", ids: [compradorId] } }));
    expect((await telefono.request.get(`/api/calle/clientes/${compradorId}`)).status()).toBe(404);
    // Ni entra a las pantallas de la oficina
    expect((await telefono.request.get(`${BASE}/cartera`)).status()).toBe(403);
    await telefono.goto("/dashboard");
    await telefono.waitForURL((url) => url.pathname === "/calle", { timeout: 60000 });
  });

  test("18.12 con el módulo apagado, la calle lo explica y deja cerrar sesión", async () => {
    test.setTimeout(180_000);
    await fijarModulo(false);
    await telefono.goto("/calle");
    await expect(telefono.getByRole("heading", { name: "La pantalla de calle está apagada" })).toBeVisible({
      timeout: 60000,
    });
    expect(new URL(telefono.url()).pathname).toBe("/calle");
    await capturarTelefono("15-apagado");
    await telefono.getByRole("button", { name: "Cerrar sesión" }).click();
    await telefono.waitForURL((url) => url.pathname.startsWith("/signin"), { timeout: 60000 });
    await fijarModulo(true);
  });
});
