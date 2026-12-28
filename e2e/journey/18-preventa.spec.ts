/**
 * Fase 18 — SPEC-CALLE-001: módulo de preventa (18.1 a 18.7). Usa solo el proveedor E2E, que crea la fase 14.
 *
 * El proveedor prende el módulo → da acceso al depósito al preventista → crea una zona → le asigna tres
 * clientes → carga una ubicación → reordena la ruta de hoy → mira el panel → cambia los días de la zona →
 * apaga el módulo, que se oculta sin perder nada.
 *
 * No depende del servicio de mapas ni del buscador de direcciones: ninguna comprobación los mira.
 *
 * Es repetible el mismo día. Al terminar, aun si falla, borra sus zonas y clientes, bloquea al preventista y
 * deja el módulo como estaba. Si la corrida se mata, la preparación de la siguiente limpia los restos.
 */
import { expect, type APIResponse, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { test, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";

/** Solo lo de esta fase empieza así: la limpieza no toca nada más. */
const PREFIJO = "E2E F18";
const ZONA = `${PREFIJO} Centro`;
const CLIENTES = ["Almacén", "Bazar", "Kiosco"].map((n) => `${PREFIJO} ${n}`);
const EMPLEADO = { nombre: "Juan", apellido: "Preventista F18", usuario: "preventista_f18_e2e" };
const NOMBRE_EMPLEADO = `${EMPLEADO.nombre} ${EMPLEADO.apellido}`;
const UBICACION = { latitud: -38.7183, longitud: -62.2663 };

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

/* ------------------------------ La fase ------------------------------ */

test.describe.serial("Fase 18 — SPEC-CALLE-001: módulo de preventa", () => {
  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    contexto = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: { width: 1440, height: 1000 },
    });
    page = await contexto.newPage();
    await loginAsE2EProveedor(page);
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
});
