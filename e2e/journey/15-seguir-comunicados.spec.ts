/**
 * Fase 15 — SPEC-PROV-012: seguir proveedores y comunicados (15.1 a 15.11). Corre DESPUÉS de
 * `14-directorio-verificacion.spec.ts`: usa a la tienda E2E como cliente aprobado del proveedor E2E
 * y las galletitas "E2E Pub" publicadas.
 *
 * La tienda deja de seguir y vuelve a seguir → el proveedor envía un aviso → la tienda lo abre desde
 * la campanita y toca un artículo → el proveedor ve 1 leído y 1 clic → la tienda silencia "Avisos" y
 * el siguiente no le llega → uno programado se cancela y se borra → el primero se retira.
 *
 * Es repetible el mismo día: sube el límite de comunicados del plan y lo devuelve. Al terminar, aun si
 * falla, retira o borra todo lo que creó: otros comercios también siguen a este proveedor.
 */
import { expect, type APIResponse, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { test, loginAsE2ETenant, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";
import { E2E_PROVEEDOR } from "../fixtures/e2e-tenant";

const PRODUCTO = "E2E Pub Galletitas Dulces";
const BARRAS = "E2EPUB0002";
/** Solo los comunicados de esta fase empiezan así: la limpieza no toca ningún otro. */
const PREFIJO = "E2E F15";
const SELLO = Date.now().toString(36).toUpperCase();
const TITULO = `${PREFIJO} aviso ${SELLO}`;
const TITULO_SILENCIADO = `${PREFIJO} silenciado ${SELLO}`;
const TITULO_PROGRAMADO = `${PREFIJO} programado ${SELLO}`;
/** Tope del límite diario de un plan. */
const LIMITE_MAXIMO = 50;

const API_COMUNICADOS = "/api/portal-proveedor/comunicados";
const API_NOVEDADES = "/api/marketplace/novedades";
const PANTALLA_NOVEDADES = "/compras/marketplace/novedades";

const contextos: BrowserContext[] = [];
let tienda: Page;
let proveedor: Page;
let admin: Page;
let proveedorId = 0;
let comunicadoId = 0;
/** Tiendas que siguen al proveedor y reciben avisos, contando a la tienda E2E. */
let alcance = 0;

type Plan = { Id: number; Nombre: string; LimiteComunicadosDiarios: number } & Record<string, unknown>;
let planOriginal: Plan | null = null;
/** Stock de las galletitas antes de dejarlas en 0; `null` si no se tocó. */
let stockOriginal: { articuloId: number; publicacionId: number; stock: number; deposito: string } | null = null;

type Estado = "BORRADOR" | "PROGRAMADO" | "ENVIADO" | "RETIRADO";
type Comunicado = { id: number; titulo: string; estado: Estado };
type Seguimiento = { silenciado: boolean; tiposSilenciados: string[] } | null;
type Novedad = { id: number; titulo: string; leida: boolean };

async function json<T>(r: APIResponse): Promise<T> {
  const texto = await r.text();
  expect(r.ok(), `${r.url()} → ${r.status()} ${texto}`).toBe(true);
  return JSON.parse(texto) as T;
}

/** El SuperAdmin no siempre aterriza en /admin: se entra por el formulario y después se navega. */
async function entrarComoSuperAdmin(page: Page) {
  await page.goto("/signin");
  await page.getByLabel(/nombre de usuario/i).fill(credenciales.saUsername);
  await page.getByLabel("Contraseña", { exact: true }).fill(credenciales.saPassword);
  await page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/signin"), { timeout: 45000 });
}

/** Hace `accion` y devuelve lo que respondió ese pedido de la pantalla. */
async function alResponder<T>(page: Page, metodo: string, ruta: string, accion: () => Promise<unknown>): Promise<T> {
  const [respuesta] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === metodo && new URL(r.url()).pathname === ruta, {
      timeout: 60000,
    }),
    accion(),
  ]);
  expect(respuesta.status(), `${metodo} ${ruta}`).toBeLessThan(300);
  return (await respuesta.json()) as T;
}

/* ------------------------------ Lecturas por la API ------------------------------ */

const comunicadosDeLaFase = async () =>
  (
    await json<{ data: Comunicado[] }>(
      await proveedor.request.get(`${API_COMUNICADOS}?q=${encodeURIComponent(PREFIJO)}&limit=100`),
    )
  ).data.filter((c) => c.titulo.startsWith(PREFIJO));

const comunicado = async (titulo: string) => (await comunicadosDeLaFase()).find((c) => c.titulo === titulo);

const novedades = async () =>
  json<{ data: Novedad[]; sinLeer: number }>(await tienda.request.get(`${API_NOVEDADES}?limit=50`));

/** Los avisos de la campanita de la tienda que son de comunicados de esta corrida. */
const avisosDeLaCampanita = async (titulo: string) =>
  (
    await json<{ data: { Titulo: string; Leida: boolean }[] }>(
      await tienda.request.get("/api/notificaciones?limit=50"),
    )
  ).data.filter((n) => n.Titulo.endsWith(titulo));

const seguimiento = async () =>
  (
    await json<{ seguimiento: Seguimiento }>(
      await tienda.request.get(`/api/marketplace/proveedores/${proveedorId}`),
    )
  ).seguimiento;

async function vinculoDeLaTienda() {
  const { data } = await json<
    { data: { estado: string; proveedor?: { tenantId?: number; razonSocial?: string | null } }[] }
  >(await tienda.request.get("/api/marketplace/vinculos?limit=100"));
  return data.find((v) => v.proveedor?.razonSocial === E2E_PROVEEDOR.razonSocial);
}

async function leerPlan(nombre: string): Promise<Plan> {
  const { data } = await json<{ data: Plan[] }>(await admin.request.get("/api/admin/planes?limit=100"));
  const plan = data.find((p) => p.Nombre === nombre);
  expect(plan, "el plan del proveedor E2E").toBeTruthy();
  return plan!;
}

const cambiarLimite = async (Id: number, LimiteComunicadosDiarios: number) =>
  json(await admin.request.patch("/api/admin/planes", { data: { Id, LimiteComunicadosDiarios } }));

const fijarStock = async (s: NonNullable<typeof stockOriginal>, stock: number) =>
  json(
    await proveedor.request.patch("/api/productos", {
      headers: { "x-sucursal-id": s.deposito },
      data: { Id: s.articuloId, Stock: stock },
    }),
  );

async function stockDelPos(deposito: string) {
  const { data } = await json<{ data: { CodigoBarra: string; Stock: number; CantidadReservada: number }[] }>(
    await proveedor.request.get(`/api/ventas/productos?q=${BARRAS}&limit=5`, {
      headers: { "x-sucursal-id": deposito },
    }),
  );
  const a = data.find((x) => x.CodigoBarra === BARRAS);
  expect(a, "las galletitas en el depósito de pedidos").toBeTruthy();
  return { stock: Number(a!.Stock), reservadas: Number(a!.CantidadReservada) };
}

/* ------------------------------ Pasos por la pantalla ------------------------------ */

const botonSiguiendo = () => tienda.getByRole("button", { name: /^Siguiendo a / });

async function abrirPaginaDelProveedor() {
  await tienda.goto(`/compras/marketplace/proveedores/${proveedorId}`);
}

/** "Elegir qué recibir" → prende o apaga "Avisos" → "Guardar". */
async function recibirAvisos(recibir: boolean) {
  await abrirPaginaDelProveedor();
  await botonSiguiendo().click({ timeout: 60000 });
  await tienda.getByRole("menuitem", { name: "Elegir qué recibir" }).click();
  const modal = tienda.getByRole("dialog").filter({ hasText: "Qué querés recibir" });
  const avisos = modal.getByRole("switch", { name: "Avisos", exact: true });
  await expect(avisos).toBeChecked({ checked: !recibir, timeout: 15000 });
  // El input del switch es transparente y queda debajo del dibujo
  await avisos.click({ force: true });
  await expect(avisos).toBeChecked({ checked: recibir });
  await alResponder(tienda, "PATCH", `/api/marketplace/proveedores/${proveedorId}/preferencias`, () =>
    modal.getByRole("button", { name: "Guardar" }).click(),
  );
  await expect(modal).toHaveCount(0);
}

const modalComunicado = () => proveedor.getByRole("dialog");

/** Abre "Nuevo comunicado" y completa tipo, título y mensaje. */
async function escribirAviso(titulo: string): Promise<Locator> {
  await proveedor.goto("/portal-proveedor/comunicados");
  await proveedor
    .getByRole("button", { name: "Nuevo comunicado" })
    .filter({ visible: true })
    .click({ timeout: 60000 });
  const modal = modalComunicado();
  await expect(modal.getByText("Nuevo comunicado")).toBeVisible({ timeout: 30000 });
  // Si el modal todavía se está acomodando, el desplegable se cierra solo
  await expect(modal.getByText(/Le llega a \d+ tiendas?|No le llega a ninguna tienda/)).toBeVisible({ timeout: 30000 });
  // "Aviso" ya viene elegido, y tocar la opción elegida no cierra la lista: se va a otra y se vuelve
  const tipo = modal.locator("[aria-haspopup='listbox']").first();
  await expect(tipo).toContainText("Aviso");
  await elegirOpcion(proveedor, tipo, "Promoción");
  await elegirOpcion(proveedor, tipo, "Aviso");
  await expect(tipo).toContainText("Aviso");
  await modal.getByLabel("Título").fill(titulo);
  await modal.getByLabel("Mensaje").fill("Mensaje de la prueba E2E. Se retira solo.");
  return modal;
}

/** Revisa y envía. Devuelve a cuántas tiendas dijo que llegaba. */
async function confirmarYEnviar(modal: Locator): Promise<number> {
  await expect(modal.getByText(/Le llega a \d+ tiendas?/)).toBeVisible({ timeout: 30000 });
  await modal.getByRole("button", { name: "Continuar" }).click();
  await expect(modal.getByText("¿Enviar el comunicado?")).toBeVisible();
  const enviar = modal.getByRole("button", { name: "Enviar ahora" });
  await expect(enviar).toBeEnabled({ timeout: 30000 });
  const texto = await modal.getByText(/Le llega a \d+ tiendas?/).innerText();
  const tiendas = Number(/Le llega a (\d+)/.exec(texto)![1]);
  const { alcanzados } = await alResponder<{ alcanzados: number }>(proveedor, "PATCH", API_COMUNICADOS, () =>
    enviar.click(),
  );
  expect(alcanzados, "llega a las tiendas que dijo").toBe(tiendas);
  await expect(modal).toHaveCount(0, { timeout: 15000 });
  return tiendas;
}

/** Botón de la fila de ese comunicado: "Ver: …", "Retirar: …", etc. */
const accionDe = (accion: string, titulo: string) =>
  proveedor.getByRole("button", { name: `${accion}: ${titulo}`, exact: true }).filter({ visible: true });

async function buscarComunicado(titulo: string) {
  await proveedor.goto("/portal-proveedor/comunicados");
  await proveedor.getByLabel("Buscar en la tabla").fill(titulo, { timeout: 60000 });
  await expect(accionDe("Ver", titulo)).toBeVisible({ timeout: 60000 });
}

const tarjetaNovedad = (titulo: string) =>
  tienda.getByRole("list", { name: "Novedades" }).getByRole("button").filter({ hasText: titulo });

async function abrirNovedades() {
  await alResponder(tienda, "GET", API_NOVEDADES, () => tienda.goto(PANTALLA_NOVEDADES));
  await expect(tienda.getByRole("switch", { name: /^Sin leer/ })).toBeVisible({ timeout: 60000 });
  await expect(tienda.getByTestId("novedades-cargando")).toHaveCount(0, { timeout: 60000 });
}

/** Abre la campanita y espera a que cargue. */
async function abrirCampanita(): Promise<Locator> {
  await tienda.getByRole("button", { name: "Ver notificaciones" }).filter({ visible: true }).click();
  const panel = tienda.getByRole("dialog").filter({ hasText: "Notificaciones" });
  await expect(panel).toBeVisible();
  return panel;
}

async function sinDesborde(page: Page) {
  const { contenido, pantalla } = await page.evaluate(() => ({
    // El marco de la pantalla se desplaza aparte: su sobrante no llega al documento
    contenido: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
      document.querySelector(".shell-content-frame")?.scrollWidth ?? 0,
    ),
    pantalla: document.documentElement.clientWidth,
  }));
  expect(contenido, "la página no se desplaza a lo ancho").toBeLessThanOrEqual(pantalla);
}

/** Que el elemento entre a lo ancho: un contenedor con el sobrante oculto no lo delata. */
async function entraALoAncho(page: Page, elemento: Locator) {
  const caja = await elemento.boundingBox();
  expect(caja).not.toBeNull();
  expect(caja!.x).toBeGreaterThanOrEqual(0);
  expect(caja!.x + caja!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe.serial("Fase 15 — SPEC-PROV-012: seguir proveedores y comunicados", () => {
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

    const vinculo = await vinculoDeLaTienda();
    expect(vinculo?.estado, "la fase 14 deja a la tienda como cliente del proveedor").toBe("APROBADO");
    proveedorId = Number(vinculo!.proveedor!.tenantId);
    expect(proveedorId).toBeGreaterThan(0);
  });

  test.afterAll(async () => {
    test.setTimeout(180_000);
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
      await paso("listar comunicados", async () => {
        for (const c of await comunicadosDeLaFase()) {
          await paso(`limpiar "${c.titulo}"`, async () => {
            if (c.estado === "RETIRADO") return;
            if (c.estado !== "BORRADOR") {
              await json(
                await proveedor.request.patch(API_COMUNICADOS, {
                  data: { id: c.id, accion: c.estado === "ENVIADO" ? "RETIRAR" : "CANCELAR" },
                }),
              );
            }
            if (c.estado !== "ENVIADO") {
              await json(await proveedor.request.delete(`${API_COMUNICADOS}?Id=${c.id}`));
            }
          });
        }
        const quedan = (await comunicadosDeLaFase()).filter((c) => c.estado !== "RETIRADO");
        expect(quedan, "comunicados sin retirar o borrar").toEqual([]);
      });
    }
    const original = stockOriginal;
    if (original) {
      await paso("quitar el aviso de reposición", async () =>
        json(
          await tienda.request.delete(`/api/marketplace/avisos-reposicion?publicacionId=${original.publicacionId}`),
        ),
      );
      await paso("stock de las galletitas", async () => {
        await fijarStock(original, original.stock);
        expect((await stockDelPos(original.deposito)).stock).toBe(original.stock);
      });
    }
    if (proveedorId > 0) {
      await paso("seguimiento de la tienda", async () => {
        const base = `/api/marketplace/proveedores/${proveedorId}`;
        await json(await tienda.request.post(`${base}/seguir`));
        await json(
          await tienda.request.patch(`${base}/preferencias`, { data: { silenciado: false, tiposSilenciados: [] } }),
        );
        expect(await seguimiento()).toEqual({ silenciado: false, tiposSilenciados: [] });
        expect((await vinculoDeLaTienda())?.estado).toBe("APROBADO");
      });
    }
    const plan = planOriginal;
    if (plan) {
      await paso("límite del plan", async () => {
        await cambiarLimite(plan.Id, plan.LimiteComunicadosDiarios);
        expect(await leerPlan(plan.Nombre)).toEqual(plan);
      });
    }
    for (const ctx of contextos) await ctx.close().catch(() => undefined);
    expect(fallas, "la limpieza quedó incompleta").toEqual([]);
  });

  test("15.1 el superadmin sube el límite de comunicados del plan, sin tocar otro dato", async () => {
    test.setTimeout(120_000);
    const { data } = await json<{ data: { id: number; plan: string }[] }>(
      await admin.request.get(
        `/api/admin/tenants?q=${encodeURIComponent(E2E_PROVEEDOR.tenantName)}&tipo=PROVEEDOR`,
      ),
    );
    const comercio = data.find((c) => c.id === proveedorId);
    expect(comercio, "el proveedor E2E en el panel").toBeTruthy();
    const plan = await leerPlan(comercio!.plan);

    const { cupo } = await json<{ cupo: { usados: number } }>(
      await proveedor.request.get(`${API_COMUNICADOS}?limit=1`),
    );
    // Los retirados de corridas anteriores siguen contando para el cupo de hoy
    const limite = Math.max(plan.LimiteComunicadosDiarios, Math.min(LIMITE_MAXIMO, cupo.usados + 5));
    expect(limite - cupo.usados, "ya no queda lugar hoy ni con el límite máximo").toBeGreaterThanOrEqual(2);
    planOriginal = plan;
    await cambiarLimite(plan.Id, limite);
    expect(await leerPlan(plan.Nombre)).toEqual({ ...plan, LimiteComunicadosDiarios: limite });
  });

  test("15.2 la tienda deja de seguir al proveedor y lo vuelve a seguir desde su página", async () => {
    test.setTimeout(180_000);
    const ruta = `/api/marketplace/proveedores/${proveedorId}/seguir`;
    // Punto de partida: lo sigue y recibe todo, aunque otra corrida se haya cortado
    await json(await tienda.request.post(ruta));
    await json(
      await tienda.request.patch(`/api/marketplace/proveedores/${proveedorId}/preferencias`, {
        data: { silenciado: false, tiposSilenciados: [] },
      }),
    );

    await abrirPaginaDelProveedor();
    await botonSiguiendo().click({ timeout: 60000 });
    await alResponder(tienda, "DELETE", ruta, () =>
      tienda.getByRole("menuitem", { name: "Dejar de seguir" }).click(),
    );
    const seguir = tienda.getByRole("button", { name: /^Seguir a / });
    await expect(seguir).toBeEnabled({ timeout: 15000 });
    expect(await seguimiento()).toBeNull();
    // Dejar de seguir no toca el vínculo
    expect((await vinculoDeLaTienda())?.estado).toBe("APROBADO");

    await alResponder(tienda, "POST", ruta, () => seguir.click());
    await expect(botonSiguiendo()).toBeVisible();
    expect(await seguimiento()).toEqual({ silenciado: false, tiposSilenciados: [] });
  });

  test("15.3 el proveedor crea un aviso con un artículo, ve a cuántas tiendas llega y lo envía", async () => {
    test.setTimeout(180_000);
    const modal = await escribirAviso(TITULO);
    await modal.getByLabel("Buscar artículo publicado").fill(PRODUCTO);
    await modal.getByRole("option").filter({ hasText: PRODUCTO }).getByRole("button").click({ timeout: 30000 });
    await expect(modal.getByLabel("Artículos elegidos")).toContainText(PRODUCTO);

    alcance = await confirmarYEnviar(modal);
    expect(alcance).toBeGreaterThanOrEqual(1);
    const enviado = await comunicado(TITULO);
    expect(enviado?.estado).toBe("ENVIADO");
    comunicadoId = enviado!.id;
  });

  test("15.4 la tienda lo abre desde la campanita, baja el contador sin leer y toca el artículo", async () => {
    test.setTimeout(240_000);
    await abrirNovedades();
    const tarjeta = tarjetaNovedad(TITULO);
    await expect(tarjeta).toContainText("Sin leer");
    const { sinLeer: antes } = await novedades();
    expect(antes).toBeGreaterThanOrEqual(1);
    await expect(tienda.getByRole("switch", { name: `Sin leer (${antes})` })).toBeVisible();

    const campanita = await abrirCampanita();
    await expect(campanita.getByText(TITULO)).toBeVisible({ timeout: 45000 });
    const lectura = tienda.waitForResponse(
      (r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === API_NOVEDADES,
      { timeout: 60000 },
    );
    await campanita.locator(`a[href="${PANTALLA_NOVEDADES}?id=${comunicadoId}"]`).click();
    await expect(tienda).toHaveURL(new RegExp(`/novedades\\?id=${comunicadoId}$`), { timeout: 60000 });
    const detalle = tienda.getByRole("dialog").filter({ hasText: TITULO });
    await expect(detalle.getByTestId("articulo-novedad")).toContainText(PRODUCTO, { timeout: 60000 });
    expect((await lectura).status()).toBe(200);

    // El contador baja sin recargar, y el aviso de la campanita queda leído
    const contador = antes > 1 ? `Sin leer (${antes - 1})` : "Sin leer";
    await expect(tienda.locator("label").filter({ hasText: /^Sin leer/ })).toHaveText(contador, { timeout: 30000 });
    expect((await novedades()).sinLeer).toBe(antes - 1);
    expect((await avisosDeLaCampanita(TITULO)).map((n) => n.Leida)).toEqual([true]);

    const clic = await alResponder<{ ok: boolean }>(tienda, "PATCH", API_NOVEDADES, () =>
      detalle.getByRole("link", { name: `Ver ${PRODUCTO}` }).click(),
    );
    expect(clic.ok).toBe(true);
    await expect(tienda).toHaveURL(new RegExp(`/compras/marketplace/productos\\?proveedor=${proveedorId}&`), {
      timeout: 60000,
    });
    await expect(tienda.getByTestId("tarjeta-catalogo").filter({ hasText: PRODUCTO })).toBeVisible({
      timeout: 60000,
    });
  });

  test("15.5 el proveedor ve 1 leído y 1 clic en ese comunicado", async () => {
    test.setTimeout(120_000);
    await buscarComunicado(TITULO);
    await accionDe("Ver", TITULO).click();
    const vista = proveedor.getByRole("dialog").filter({ hasText: TITULO });
    const alcanzados = `${alcance} ${alcance === 1 ? "alcanzado" : "alcanzados"}`;
    await expect(vista).toContainText(`${alcanzados} · 1 leído · 1 clic · 0 pedidos en 7 días`);
  });

  test("15.6 con 'Avisos' silenciado no le llega el siguiente; después vuelve a recibir todo", async () => {
    test.setTimeout(300_000);
    await recibirAvisos(false);
    expect(await seguimiento()).toEqual({ silenciado: false, tiposSilenciados: ["AVISO"] });
    const { sinLeer: antes } = await novedades();

    const modal = await escribirAviso(TITULO_SILENCIADO);
    if (alcance > 1) {
      expect(await confirmarYEnviar(modal), "una tienda menos").toBe(alcance - 1);
      expect((await comunicado(TITULO_SILENCIADO))?.estado).toBe("ENVIADO");
    } else {
      // Sin otro seguidor no hay a quién mandarlo
      await expect(modal.getByText("No le llega a ninguna tienda")).toBeVisible({ timeout: 30000 });
    }

    const recibidas = await novedades();
    expect(recibidas.data.map((n) => n.titulo)).not.toContain(TITULO_SILENCIADO);
    expect(recibidas.sinLeer).toBe(antes);
    expect(await avisosDeLaCampanita(TITULO_SILENCIADO)).toEqual([]);
    await abrirNovedades();
    await expect(tarjetaNovedad(TITULO)).toBeVisible({ timeout: 30000 });
    await expect(tarjetaNovedad(TITULO_SILENCIADO)).toHaveCount(0);

    await recibirAvisos(true);
    expect(await seguimiento()).toEqual({ silenciado: false, tiposSilenciados: [] });
    const vuelve = await json<{ tiendas: number }>(
      await proveedor.request.post(`${API_COMUNICADOS}/audiencia`, {
        data: { tipo: "AVISO", audiencia: "SEGUIDORES", refIds: [] },
      }),
    );
    expect(vuelve.tiendas, "vuelve a contar a la tienda").toBe(alcance);
  });

  test("15.7 el proveedor programa uno para mañana, lo cancela y lo borra", async () => {
    test.setTimeout(180_000);
    const manana = new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
    });
    const modal = await escribirAviso(TITULO_PROGRAMADO);
    await modal.getByRole("radio", { name: /Programar para un día/ }).check({ force: true });
    await modal.locator('input[type="date"]').fill(manana);
    await modal.getByRole("button", { name: "Continuar" }).click();
    await expect(modal.getByText("Revisá el comunicado")).toBeVisible();
    const programar = modal.getByRole("button", { name: "Programar", exact: true });
    await expect(programar).toBeEnabled({ timeout: 30000 });
    await alResponder(proveedor, "PATCH", API_COMUNICADOS, () => programar.click());
    await expect(modal).toHaveCount(0, { timeout: 15000 });
    expect((await comunicado(TITULO_PROGRAMADO))?.estado).toBe("PROGRAMADO");

    await buscarComunicado(TITULO_PROGRAMADO);
    await accionDe("Cancelar envío", TITULO_PROGRAMADO).click();
    await alResponder(proveedor, "PATCH", API_COMUNICADOS, () =>
      proveedor.getByRole("dialog").getByRole("button", { name: "Volver a borrador" }).click(),
    );
    const borrar = accionDe("Borrar", TITULO_PROGRAMADO);
    await expect(borrar).toBeVisible({ timeout: 30000 });
    expect((await comunicado(TITULO_PROGRAMADO))?.estado).toBe("BORRADOR");

    await borrar.click();
    await alResponder(proveedor, "DELETE", API_COMUNICADOS, () =>
      proveedor.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click(),
    );
    await expect(accionDe("Ver", TITULO_PROGRAMADO)).toHaveCount(0, { timeout: 30000 });
    expect(await comunicado(TITULO_PROGRAMADO)).toBeUndefined();
  });

  test("15.8 sin stock, la tienda pide 'Avisame cuando haya' y lo quita; el stock vuelve a su valor", async () => {
    test.setTimeout(240_000);
    const { perfil } = await json<{ perfil: { depositoPedidosId: number | null } }>(
      await proveedor.request.get("/api/portal-proveedor/perfil"),
    );
    expect(perfil.depositoPedidosId, "el depósito de pedidos del proveedor").not.toBeNull();
    const deposito = String(perfil.depositoPedidosId);
    const { stock, reservadas } = await stockDelPos(deposito);
    expect(reservadas, "sin pedidos abiertos no hay reservas").toBe(0);
    expect(stock, "las fases anteriores dejan stock").toBeGreaterThan(0);
    const { data } = await json<{ data: { id: number; articulo: { id: number; descripcion: string } }[] }>(
      await proveedor.request.get(`/api/portal-proveedor/publicaciones?q=${encodeURIComponent(PRODUCTO)}&limit=10`),
    );
    const publicacion = data.find((p) => p.articulo.descripcion === PRODUCTO)!;
    expect(publicacion).toBeTruthy();

    stockOriginal = { articuloId: publicacion.articulo.id, publicacionId: publicacion.id, stock, deposito };
    await fijarStock(stockOriginal, 0);

    const avisos = async () =>
      (
        await json<{ publicacionIds: number[] }>(await tienda.request.get("/api/marketplace/avisos-reposicion"))
      ).publicacionIds;
    const ruta = "/api/marketplace/avisos-reposicion";
    await tienda.goto(
      `/compras/marketplace/productos?proveedor=${proveedorId}&q=${encodeURIComponent(PRODUCTO)}`,
    );
    const pedir = tienda.getByRole("button", { name: `Avisame cuando haya ${PRODUCTO}` });
    await expect(pedir).toBeEnabled({ timeout: 60000 });
    await alResponder(tienda, "POST", ruta, () => pedir.click());
    expect(await avisos()).toContain(publicacion.id);

    const quitar = tienda.getByRole("button", { name: `Te avisamos cuando haya ${PRODUCTO}. Quitar aviso` });
    await expect(quitar).toBeEnabled({ timeout: 15000 });
    await alResponder(tienda, "DELETE", ruta, () => quitar.click());
    await expect(pedir).toBeVisible();
    expect(await avisos()).not.toContain(publicacion.id);

    await fijarStock(stockOriginal, stock);
    expect((await stockDelPos(deposito)).stock).toBe(stock);
    stockOriginal = null;
  });

  test("15.9 en celular el proveedor abre 'Nuevo comunicado' desde el menú", async () => {
    test.setTimeout(120_000);
    const escritorio = proveedor.viewportSize()!;
    await proveedor.setViewportSize({ width: 390, height: 844 });
    try {
      await proveedor.goto("/portal-proveedor/comunicados");
      const menu = proveedor.getByRole("button", { name: "Más opciones" }).filter({ visible: true });
      await expect(menu).toBeVisible({ timeout: 60000 });
      await expect(
        proveedor.getByRole("button", { name: "Nuevo comunicado" }).filter({ visible: true }),
      ).toHaveCount(0);
      await sinDesborde(proveedor);
      // Primero sin clic, hasta que termine la animación de entrada: si el botón se mueve, Playwright
      // reintenta desplazando la página, y ese desplazamiento cierra el menú recién abierto
      await menu.click({ trial: true });
      await menu.click();
      await proveedor.getByRole("menuitem", { name: "Nuevo comunicado" }).click();
      const modal = modalComunicado();
      await expect(modal.getByLabel("Título")).toBeVisible({ timeout: 30000 });
      await expect(modal.getByRole("button", { name: "Continuar" })).toBeInViewport();
      await entraALoAncho(proveedor, modal);
      await modal.getByRole("button", { name: "Cerrar", exact: true }).last().click();
      await expect(modal).toHaveCount(0);
    } finally {
      await proveedor.setViewportSize(escritorio);
    }
  });

  test("15.10 en celular la tienda ve Novedades sin desborde horizontal", async () => {
    test.setTimeout(120_000);
    const escritorio = tienda.viewportSize()!;
    await tienda.setViewportSize({ width: 390, height: 844 });
    try {
      await abrirNovedades();
      const tarjeta = tarjetaNovedad(TITULO);
      await expect(tarjeta).toBeVisible({ timeout: 30000 });
      await entraALoAncho(tienda, tarjeta);
      await sinDesborde(tienda);
      await tarjeta.click();
      const detalle = tienda.getByRole("dialog").filter({ hasText: TITULO });
      const articulo = detalle.getByTestId("articulo-novedad");
      await expect(articulo).toBeVisible({ timeout: 60000 });
      await entraALoAncho(tienda, detalle);
      await entraALoAncho(tienda, articulo);
      await sinDesborde(tienda);
    } finally {
      await tienda.setViewportSize(escritorio);
    }
  });

  test("15.11 el proveedor lo retira: desaparece de Novedades y de la campanita", async () => {
    test.setTimeout(180_000);
    expect(await avisosDeLaCampanita(TITULO)).toHaveLength(1);
    await buscarComunicado(TITULO);
    await accionDe("Retirar", TITULO).click();
    await alResponder(proveedor, "PATCH", API_COMUNICADOS, () =>
      proveedor.getByRole("dialog").getByRole("button", { name: "Retirar", exact: true }).click(),
    );
    await expect(accionDe("Retirar", TITULO)).toHaveCount(0, { timeout: 30000 });
    expect((await comunicado(TITULO))?.estado).toBe("RETIRADO");

    expect((await novedades()).data.map((n) => n.id)).not.toContain(comunicadoId);
    expect(await avisosDeLaCampanita(TITULO)).toEqual([]);
    await abrirNovedades();
    await expect(tarjetaNovedad(TITULO)).toHaveCount(0);
    const campanita = await abrirCampanita();
    await expect(campanita.getByText("Todo al día").or(campanita.getByText("Ver detalle").first())).toBeVisible({
      timeout: 45000,
    });
    await expect(campanita.getByText(TITULO)).toHaveCount(0);

    // Un link viejo explica que ya no está
    await tienda.goto(`${PANTALLA_NOVEDADES}?id=${comunicadoId}`);
    await expect(tienda.getByText("Esta novedad ya no está disponible.")).toBeVisible({ timeout: 60000 });
  });
});
