/**
 * Fase 7 — Operación de Caja (ver README-fase-07.md).
 * Al terminar la caja queda ABIERTA para la Fase 8 (Ventas).
 *
 * Al final de la fase (7.17 a 7.30) va el bloque "Caja por usuario"
 * (SPEC-CAJA-002, Tarea 16): el comercio E2E pasa a POR_USUARIO desde la
 * configuración, dos cajeros abren, venden y cierran cada uno su caja, y el
 * administrador las supervisa. Al terminar vuelve a la modalidad original y
 * deja la caja abierta; si algo falla a mitad, `afterAll` deshace todo.
 */
import { expect, type Browser, type Page } from "@playwright/test";
import { test, loginAsE2ETenant } from "../fixtures/auth";
import { E2E_TENANT } from "../fixtures/e2e-tenant";
import { elegirOpcion } from "../fixtures/pagos";

const CONCEPTO = "Concepto E2E";
const GASTO = `Gasto Test E2E ${Date.now()}`;

// "Tu caja está cerrada" es lo que ve quien no tiene caja propia en POR_USUARIO.
const cajaCerrada = (page: Page) => page.getByText(/^(La|Tu) caja está cerrada$/);
const BOTON_ABRIR = /^Abrir (Caja|mi caja)$/;
const botonCerrar = (page: Page) =>
  page.getByRole("button", { name: "Cerrar Caja", exact: true });

/** Va a /caja y espera a saber si está abierta o cerrada. */
async function irACaja(page: Page): Promise<"abierta" | "cerrada"> {
  await page.goto("/caja");
  await expect(cajaCerrada(page).or(botonCerrar(page))).toBeVisible({
    timeout: 30000,
  });
  return (await cajaCerrada(page).isVisible()) ? "cerrada" : "abierta";
}

/** Abre el modal de apertura desde el estado "caja cerrada". */
async function abrirModalApertura(page: Page) {
  await page.getByRole("button", { name: BOTON_ABRIR }).first().click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: BOTON_ABRIR })).toBeVisible();
  return modal;
}

async function abrirCaja(page: Page) {
  const modal = await abrirModalApertura(page);
  const monto = modal.getByLabel("Monto inicial para abrir la caja");
  // Solo se puede escribir si "Ingreso manual de caja inicial" está activado
  if (await monto.isEnabled()) await monto.fill("5000");
  await modal.getByRole("button", { name: BOTON_ABRIR }).click();
  await expect(botonCerrar(page)).toBeVisible({ timeout: 20000 });
}

async function cerrarCaja(page: Page, montoContado: string) {
  await botonCerrar(page).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Cierre de Caja")).toBeVisible();
  await modal.getByLabel("Efectivo contado en la caja").fill(montoContado);
  // SPEC-CAJA-001: si el contado no coincide con el esperado, el cierre exige motivo.
  const motivo = modal.getByLabel("Motivo de la diferencia");
  if (await motivo.isVisible()) {
    await motivo.fill("Cierre de prueba E2E");
  }
  await modal.getByRole("button", { name: "Confirmar Cierre" }).click();
  await expect(
    page.getByText("La caja se cerró exitosamente").first(),
  ).toBeVisible({ timeout: 20000 });
  await expect(cajaCerrada(page)).toBeVisible({ timeout: 20000 });
}

// ── Bloque "Caja por usuario" (SPEC-CAJA-002, Tarea 16) ─────────────────────

type Modalidad = "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";
const ETIQUETA_MODALIDAD: Record<Modalidad, string> = {
  TURNO_UNICO: "Turno único",
  COMPARTIDA: "Caja compartida",
  POR_USUARIO: "Caja por usuario",
};

// El cajero es PERMANENTE (mismo usuario y rol en todas las corridas): una vez que
// inició sesión o vendió, la app no deja eliminarlo (409 "tiene ventas, movimientos
// de caja o registros de auditoría asociados"), así que no se crea uno nuevo por
// corrida. En cada corrida se lo desbloquea y se le pone una contraseña nueva
// (generada, no queda en el repo), y al terminar se lo bloquea de nuevo.
const ROL_CAJERO = "Rol Permanente Cajero E2E";
const CAJERO = {
  nombre: "Cajero",
  apellido: "Caja E2E",
  usuario: "cajero_e2e",
  password: `E2e-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
};
const NOMBRE_CAJERO = `${CAJERO.nombre} ${CAJERO.apellido}`;
const NOMBRE_ADMIN = `${E2E_TENANT.adminNombre} ${E2E_TENANT.adminApellido}`;
const PRODUCTO = { nombre: "Producto E2E", barras: "7790001110003", precio: 1500 };

/** Estado compartido entre los tests del bloque (corren en serie). */
const bloque = {
  /** Se puso en marcha: a partir de acá `afterAll` tiene algo que deshacer. */
  iniciado: false,
  modalidadOriginal: null as Modalidad | null,
  sucursalId: 0,
  cajaAdmin: null as { id: number; fondo: number } | null,
  cajaCajero: null as { id: number; fondo: number } | null,
  ventaAdmin: null as { id: number; numero: number; total: number } | null,
  /** La caja del cajero, ya cerrada: la busca 7.31. */
  cajaCerradaId: null as number | null,
  ventaCajero: null as { id: number; numero: number; total: number } | null,
  cajero: null as { page: Page; cerrar: () => Promise<void> } | null,
};

/** A qué modalidad se vuelve: la original; si ya era POR_USUARIO (resto de una corrida rota), TURNO_UNICO. */
const modalidadDestino = (): Modalidad =>
  bloque.modalidadOriginal && bloque.modalidadOriginal !== "POR_USUARIO"
    ? bloque.modalidadOriginal
    : "TURNO_UNICO";

const importe = (n: number) =>
  n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Llama a la API desde la página (el fetch de la app agrega la sucursal activa). */
async function api(
  page: Page,
  url: string,
  init?: { method?: string; body?: unknown },
) {
  return page.evaluate(
    async ({ url, init }) => {
      const r = await fetch(url, {
        method: init?.method ?? "GET",
        headers: init?.body ? { "Content-Type": "application/json" } : undefined,
        body: init?.body ? JSON.stringify(init.body) : undefined,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let body: any = null;
      try {
        body = await r.json();
      } catch {
        /* sin cuerpo */
      }
      return { status: r.status, body };
    },
    { url, init },
  );
}

/** La caja abierta propia de quien navega (id y fondo), o null si no tiene. */
async function miCaja(page: Page) {
  const r = await api(
    page,
    `/api/caja?soloAbierta=true&sucursalId=${bloque.sucursalId}`,
  );
  expect(r.status).toBe(200);
  return r.body as {
    caja: { Id: number; Movimiento?: { ComprobanteId: number | null }[] } | null;
    sesion: { modalidad?: string; modalidadCajasAbiertas?: string } | null;
  };
}

async function monitor(page: Page) {
  const r = await api(page, "/api/cajas/abiertas");
  expect(r.status).toBe(200);
  return r.body.data as {
    id: number;
    titular: { nombre: string | null };
    modalidad: Modalidad;
    estado: string;
    fondoInicial: number;
    efectivoEsperado: number;
  }[];
}

/** Login de un usuario común en un contexto aparte (sin pasar por el fixture del admin). */
async function loginComo(page: Page, usuario: string, password: string) {
  await page.goto("/signin");
  await page.getByLabel(/nombre de usuario/i).fill(usuario);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: /ingresar|iniciar sesi[oó]n/i }).click();
  await page.waitForURL(/\/(ventas|dashboard|not-branches|caja)/, {
    timeout: 30000,
  });
}

/** Abre (una sola vez) la sesión del cajero en su propio contexto. */
async function paginaCajero(browser: Browser, baseURL: string | undefined) {
  if (bloque.cajero) return bloque.cajero.page;
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await loginComo(page, CAJERO.usuario, CAJERO.password);
  bloque.cajero = { page, cerrar: () => context.close() };
  return page;
}

/** Cambia la modalidad del comercio desde Configuración › Ventas y espera el guardado. */
async function cambiarModalidad(page: Page, modalidad: Modalidad) {
  await page.goto("/configuracion/ventas");
  const grupo = page.getByRole("radiogroup", {
    name: "Modalidad de caja del comercio",
  });
  const opcion = page.getByRole("radio", { name: ETIQUETA_MODALIDAD[modalidad] });
  await expect(opcion).toBeEnabled({ timeout: 30000 }); // la configuración ya cargó
  if (await opcion.isChecked()) return;
  await grupo
    .locator("label")
    .filter({ hasText: new RegExp(`^${ETIQUETA_MODALIDAD[modalidad]}`) })
    .click();
  await page.getByRole("button", { name: "Guardar caja" }).click();
  await expect(page.getByText("Cambiar la modalidad de caja")).toBeVisible();
  const guardado = page.waitForResponse(
    (r) => r.url().includes("/api/configuracion") && r.request().method() === "PUT",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Confirmar cambio" }).click();
  const respuesta = await guardado;
  expect(respuesta.ok(), `PUT /api/configuracion: ${await respuesta.text()}`).toBe(true);
}

/** Modalidad del comercio que muestra la pantalla de configuración. */
async function modalidadConfigurada(page: Page): Promise<Modalidad> {
  await page.goto("/configuracion/ventas");
  const marcada = page.getByRole("radio", { checked: true });
  await expect(marcada).toBeEnabled({ timeout: 30000 });
  return (await marcada.inputValue()) as Modalidad;
}

async function elegirPrimera(page: Page, placeholder: string) {
  const trigger = page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: placeholder })
    .first();
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const lista = page.locator('[role="listbox"]').last();
  const opcion = lista.locator('[role="option"]').first();
  await expect(opcion).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400); // animación del desplegable
  await opcion.click({ force: true });
  await lista.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

async function guardarYEsperar(page: Page, boton: string, url: string, metodo: string) {
  const respuesta = page.waitForResponse(
    (r) => r.url().includes(url) && r.request().method() === metodo,
    { timeout: 40000 },
  );
  await page.getByRole("button", { name: boton }).click();
  const r = await respuesta;
  expect(r.ok(), `${metodo} ${url}: ${await r.text()}`).toBe(true);
}

/** Va a una lista, busca el texto y espera la respuesta de la API. */
async function buscarEnLista(
  page: Page,
  ruta: string,
  url: string,
  placeholder: string,
  texto: string,
) {
  await page.goto(ruta);
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes(url) &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page.getByPlaceholder(placeholder).fill(texto);
  await respuesta;
  await page.waitForTimeout(500); // render
}

const filaCon = (page: Page, texto: string) =>
  page.getByRole("row").filter({ hasText: texto }).first();

const botonDeFila = (page: Page, texto: string, nombre: string) =>
  page.getByRole("row").filter({ hasText: texto }).getByRole("button", { name: nombre });

/** Deja listo al cajero: rol y empleado creados, desbloqueado y con la contraseña de esta corrida. */
async function prepararCajero(page: Page) {
  // Rol (se crea sólo si no existe)
  await buscarEnLista(page, "/empleados/roles", "/api/roles", "Buscar rol por nombre", ROL_CAJERO);
  if (!(await page.getByRole("row").filter({ hasText: ROL_CAJERO }).count())) {
    await page.goto("/empleados/roles/nuevo");
    await page.getByPlaceholder("Ej: Supervisor de turno").fill(ROL_CAJERO);
    for (const modulo of ["Ventas", "Caja", "Productos", "Clientes"]) {
      await page.getByRole("checkbox", { name: modulo, exact: true }).check();
    }
    await guardarYEsperar(page, "Crear rol", "/api/roles", "POST");
  }

  await buscarEnLista(
    page,
    "/empleados",
    "/api/empleados",
    "Buscar por nombre, usuario o DNI...",
    CAJERO.usuario,
  );
  if (await page.getByRole("row").filter({ hasText: CAJERO.usuario }).count()) {
    // Ya existe: se lo desbloquea (si hace falta) y se le cambia la contraseña
    const desbloquear = botonDeFila(page, CAJERO.usuario, "Desbloquear acceso");
    if (await desbloquear.count()) {
      await desbloquear.first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Desbloquear", exact: true }).click();
      await expect(page.getByText("Cuenta desbloqueada").first()).toBeVisible({
        timeout: 20000,
      });
    }
    await botonDeFila(page, CAJERO.usuario, "Cambiar contraseña").first().click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Nueva Contraseña").fill(CAJERO.password);
    await modal.getByLabel("Confirmar Contraseña").fill(CAJERO.password);
    await modal
      .getByRole("button")
      .filter({ hasText: /Guardar|Cambiar|Actualizar/ })
      .first()
      .click();
    await expect(
      page.getByText("Contraseña actualizada correctamente").first(),
    ).toBeVisible({ timeout: 20000 });
    return;
  }

  // No existe: se crea con contraseña (sin invitación, así no se manda ningún email)
  await page.goto("/empleados/new");
  await expect(
    page.getByPlaceholder("Ingrese el nombre", { exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await page.waitForLoadState("networkidle");
  await page.getByPlaceholder("Ingrese el nombre", { exact: true }).fill(CAJERO.nombre);
  await page.getByPlaceholder("Ingrese el apellido").fill(CAJERO.apellido);
  await page.getByPlaceholder("Ingrese la dirección").fill("Calle Test 123");
  await elegirPrimera(page, "Seleccione una provincia");
  await elegirPrimera(page, "Seleccione un departamento");
  await elegirPrimera(page, "Seleccione una localidad");
  await page.getByPlaceholder("Mínimo 8 caracteres").fill(CAJERO.password);
  await page.getByPlaceholder("Ingrese el nombre de usuario").fill(CAJERO.usuario);
  await page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Seleccione un rol" })
    .first()
    .click();
  const opcionRol = page.locator('[role="option"]').filter({ hasText: ROL_CAJERO }).first();
  await opcionRol.waitFor({ state: "attached", timeout: 15000 });
  await opcionRol.click({ force: true });
  await expect(
    page.locator("[aria-haspopup='listbox']").filter({ hasText: ROL_CAJERO }),
  ).toHaveCount(1);
  // Sucursal: se elige y se cierra la lista con un clic afuera (Escape deshace la selección)
  const sucursal = page
    .locator("[aria-haspopup='listbox']")
    .filter({ hasText: "Seleccione las sucursales" })
    .first();
  await sucursal.scrollIntoViewIfNeeded();
  await sucursal.click();
  const opcionSucursal = page.locator('[role="listbox"]').last().locator('[role="option"]').first();
  await expect(opcionSucursal).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400); // animación del desplegable
  await opcionSucursal.click({ force: true });
  await page.getByRole("heading", { name: "Nuevo Empleado" }).click();
  await expect(
    page.locator("[aria-haspopup='listbox']").filter({ hasText: "Casa Central" }),
  ).toHaveCount(1);
  await guardarYEsperar(page, "Guardar", "/api/empleados", "POST");
}

/** Bloquea al cajero (si existe y está activo): queda sin acceso hasta la próxima corrida. */
async function bloquearCajero(page: Page) {
  await buscarEnLista(
    page,
    "/empleados",
    "/api/empleados",
    "Buscar por nombre, usuario o DNI...",
    CAJERO.usuario,
  );
  const bloquear = botonDeFila(page, CAJERO.usuario, "Bloquear acceso");
  if (!(await bloquear.count())) return;
  await bloquear.first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear", exact: true }).click();
  await expect(page.getByText("Cuenta bloqueada").first()).toBeVisible({ timeout: 20000 });
}

/** Suma stock al producto de la venta (la caja de esta fase no depende de la Fase 8). */
async function sumarStock(page: Page, cantidad: number) {
  await page.goto("/productos");
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/productos") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(PRODUCTO.nombre),
    { timeout: 20000 },
  );
  await page
    .getByPlaceholder("Buscar por nombre, código o barras...")
    .fill(PRODUCTO.nombre);
  await respuesta;
  await page.waitForTimeout(500);
  await page
    .getByRole("button", { name: `Agregar Stock ${PRODUCTO.nombre}`, exact: true })
    .first()
    .click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Stock actual")).toBeVisible();
  await modal.locator("input").fill(String(cantidad));
  await modal.getByRole("button", { name: "Sumar Stock" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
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

/** Vende `unidades` del producto al contado, en efectivo, desde la caja propia. */
async function vender(page: Page, unidades: number) {
  await page.goto("/ventas");
  await expect(page.locator("#product-search-input")).toBeVisible({ timeout: 30000 });
  await expect(
    page.getByRole("button", { name: /Confirmar venta|Completar pago/ }),
  ).toBeVisible({ timeout: 30000 });
  const buscador = page.locator("#product-search-input");
  await buscador.fill(PRODUCTO.barras);
  await buscador.press("Enter");
  await confirmarEnEspera(page, PRODUCTO.nombre);
  await expect(
    page
      .getByRole("button", { name: `Eliminar ${PRODUCTO.nombre}`, exact: true })
      .first(),
  ).toBeAttached({ timeout: 20000 });
  for (let i = 1; i < unidades; i++) {
    await page
      .locator('button[aria-label="Aumentar cantidad"]:visible')
      .first()
      .click();
  }
  const total = PRODUCTO.precio * unidades;
  await page.getByLabel("Monto", { exact: true }).first().fill(String(total));
  await page.getByRole("button", { name: "Agregar pago" }).click();
  const respuesta = page.waitForResponse(
    (r) => r.url().endsWith("/api/comprobantes") && r.request().method() === "POST",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Confirmar venta" }).click();
  const creada = await respuesta;
  expect(creada.status(), await creada.text()).toBe(201);
  const { comprobante } = await creada.json();
  expect(comprobante.total).toBe(total);
  // SPEC-FISC-003: la venta devuelve el estado fiscal real; el comercio E2E no usa ARCA
  expect(comprobante.fiscal?.estadoVisible).toBe("No aplica");
  return { id: Number(comprobante.id), numero: Number(comprobante.numero), total };
}

/**
 * Limpieza de `afterAll`: si el bloque se cortó a mitad, cierra las cajas
 * POR_USUARIO que quedaron abiertas, vuelve a la modalidad original, bloquea
 * al cajero y deja una caja abierta para la Fase 8.
 */
async function limpiarBloque(browser: Browser, baseURL: string | undefined) {
  if (!bloque.iniciado) return;
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await loginAsE2ETenant(page);
    await page.goto("/caja");
    await irACaja(page);
    const abiertas = await monitor(page);
    for (const c of abiertas.filter((a) => a.modalidad === "POR_USUARIO")) {
      await api(page, `/api/caja?accion=cerrar&sucursalId=${bloque.sucursalId}`, {
        method: "PATCH",
        body: {
          cajaId: c.id,
          montoCierre: c.efectivoEsperado,
          motivoCierreExcepcional: "Limpieza del E2E de caja por usuario",
        },
      });
    }
    if ((await modalidadConfigurada(page)) !== modalidadDestino()) {
      await cambiarModalidad(page, modalidadDestino());
    }
    await bloquearCajero(page);
    await page.goto("/caja");
    if ((await irACaja(page)) === "cerrada") await abrirCaja(page);
  } finally {
    await bloque.cajero?.cerrar().catch(() => {});
    await context.close();
  }
}

test.describe.serial("Fase 7 — Caja", () => {
  test("7.1 /caja muestra el estado (abierta o cerrada)", async ({
    e2ePage: page,
  }) => {
    const estado = await irACaja(page);
    // Se parte de una caja cerrada para probar la apertura
    if (estado === "abierta") await cerrarCaja(page, "0");
  });

  test("7.2 'Abrir Caja' abre el modal", async ({ e2ePage: page }) => {
    await irACaja(page);
    const modal = await abrirModalApertura(page);
    await expect(
      modal.getByLabel("Monto inicial para abrir la caja"),
    ).toBeVisible();
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("7.5 monto inicial vacío → validación (o fijo en 0 si no se permite cargarlo)", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    const modal = await abrirModalApertura(page);
    const monto = modal.getByLabel("Monto inicial para abrir la caja");
    if (await monto.isEnabled()) {
      await monto.fill("");
      await modal.getByRole("button", { name: "Abrir Caja" }).click();
      await expect(page.getByText("Monto inicial inválido").first()).toBeVisible();
    } else {
      await expect(
        modal.getByText("El monto inicial está configurado en 0."),
      ).toBeVisible();
    }
  });

  test("7.3 y 7.4 abrir la caja → aparece 'Cerrar Caja'", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    await abrirCaja(page);
    await expect(cajaCerrada(page)).toHaveCount(0);
  });

  test("7.6 /caja/gastos muestra la tabla", async ({ e2ePage: page }) => {
    await page.goto("/caja/gastos");
    await expect(page.getByPlaceholder("Buscar gasto...")).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("button", { name: "Nuevo Gasto" }).first(),
    ).toBeVisible();
  });

  test("7.9, 7.10, 7.7 y 7.8 gasto: validaciones, alta y aparece en la lista", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/caja/gastos");
    await page.getByRole("button", { name: "Nuevo Gasto" }).first().click();
    const modal = page.getByRole("dialog").filter({ hasText: "Registrar Gasto" });
    await expect(modal).toBeVisible({ timeout: 10000 });
    const guardar = modal.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeDisabled();

    // Concepto: se crea la primera vez
    const select = modal.getByRole("button", { name: /Concepto/ }).first();
    await select.click();
    // El desplegable queda fuera del árbol accesible del modal: se busca por
    // atributo y texto (getByRole no lo encuentra)
    const opcion = page
      .locator('[role="option"]')
      .filter({ hasText: CONCEPTO })
      .first();
    const existe = await opcion
      .waitFor({ state: "visible", timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (!existe) {
      await page.keyboard.press("Escape");
      await modal.getByRole("button", { name: "Nuevo concepto" }).click();
      const nuevo = page.getByRole("dialog").filter({ hasText: "Nuevo Concepto" });
      await nuevo.getByLabel("Descripción").fill(CONCEPTO);
      await nuevo.getByRole("button", { name: "Guardar" }).click();
      await expect(page.getByText("Concepto creado").first()).toBeVisible({
        timeout: 15000,
      });
      await select.click();
    }
    await opcion.click();

    // Monto: sin descripción o con monto 0 no se puede guardar
    await modal.getByRole("button", { name: "Agregar Pago" }).click();
    const monto = modal.getByLabel("Monto");
    await monto.fill("200");
    await expect(guardar).toBeDisabled(); // 7.9: falta la descripción
    await modal.getByLabel("Descripción").fill(GASTO);
    await monto.fill("0");
    await expect(guardar).toBeDisabled(); // 7.10: monto 0
    await monto.fill("200");
    await expect(guardar).toBeEnabled();
    // La caja abrió en $0: avisa que el efectivo no alcanza, pero deja guardar
    await expect(
      modal.getByText(/El pago en efectivo supera lo que hay en la caja/),
    ).toBeVisible();

    await guardar.click();
    await expect(page.getByText("Gasto registrado").first()).toBeVisible({
      timeout: 20000,
    });
    const fila = page.getByRole("row").filter({ hasText: GASTO });
    await expect(fila).toBeVisible({ timeout: 15000 });
    await expect(fila).toContainText("200,00");
  });

  test("7.10b gasto con tarjeta: pide crédito o débito y el detalle se conserva al editar", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/caja/gastos");
    await page.getByRole("button", { name: "Nuevo Gasto" }).first().click();
    const modal = page.getByRole("dialog").filter({ hasText: "Registrar Gasto" });
    await elegirOpcion(page, modal.getByRole("button", { name: /Concepto/ }).first(), CONCEPTO);
    const descripcion = `${GASTO} tarjeta`;
    await modal.getByLabel("Descripción").fill(descripcion);
    await modal.getByRole("button", { name: "Agregar Pago" }).click();
    const tipo = modal.locator("[aria-haspopup='listbox']").filter({ hasText: "Tipo" }).first();
    await elegirOpcion(page, tipo, "Tarjeta");
    await modal.getByLabel("Monto").fill("150");
    await modal.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText("Indicá si la tarjeta es de crédito o de débito").first(),
    ).toBeVisible();
    await modal.getByRole("button", { name: "Crédito", exact: true }).click();
    await modal.getByRole("button", { name: "Agregar detalle" }).click();
    await modal.getByLabel("Cuotas").fill("3");
    const alta = page.waitForResponse(
      (r) => r.url().includes("/api/gastos") && r.request().method() === "POST",
      { timeout: 30000 },
    );
    await modal.getByRole("button", { name: "Guardar" }).click();
    expect((await alta).ok()).toBe(true);
    const fila = page.getByRole("row").filter({ hasText: descripcion });
    await expect(fila).toContainText("Tarjeta de crédito · 3 cuotas", { timeout: 15000 });

    // Editar sin tocar el pago no pierde el detalle
    await fila.getByRole("button").first().click();
    const edicion = page.getByRole("dialog").filter({ hasText: "Editar Gasto" });
    await expect(edicion.getByLabel("Cuotas")).toHaveValue("3");
    await edicion.getByLabel("Descripción").fill(`${descripcion} editado`);
    await edicion.getByRole("button", { name: "Actualizar" }).click();
    await expect(
      page.getByRole("row").filter({ hasText: `${descripcion} editado` }),
    ).toContainText("Tarjeta de crédito · 3 cuotas", { timeout: 20000 });
  });

  test("7.11 /caja/cobros carga", async ({ e2ePage: page }) => {
    await page.goto("/caja/cobros");
    await expect(page).toHaveURL(/\/caja\/cobros/);
    await expect(page.getByPlaceholder(/buscar/i).first()).toBeVisible({
      timeout: 30000,
    });
  });

  test("7.12 y 7.15 cierre: exige el monto, no acepta letras y muestra la diferencia", async ({
    e2ePage: page,
  }) => {
    expect(await irACaja(page)).toBe("abierta");
    await botonCerrar(page).click();
    const modal = page.getByRole("dialog");
    await expect(modal.getByText("Cierre de Caja")).toBeVisible();
    const conteo = modal.getByLabel("Efectivo contado en la caja");
    const confirmar = modal.getByRole("button", { name: "Confirmar Cierre" });
    await expect(confirmar).toBeDisabled(); // vacío: no se puede cerrar
    await conteo.pressSequentially("abc");
    await expect(conteo).toHaveValue("");
    await conteo.fill("100");
    await expect(modal.getByText(/Diferencia:/)).toBeVisible();
    await conteo.fill("0"); // 0 es un monto válido
    await expect(confirmar).toBeEnabled();
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(botonCerrar(page)).toBeVisible();
  });

  test("7.13 y 7.14 cerrar la caja → vuelve 'Abrir Caja'", async ({
    e2ePage: page,
  }) => {
    await irACaja(page);
    await cerrarCaja(page, "0");
    await expect(
      page.getByRole("button", { name: "Abrir Caja" }).first(),
    ).toBeVisible();
  });

  test("7.16 el historial muestra la caja cerrada", async ({
    e2ePage: page,
  }) => {
    await page.goto("/caja/historial");
    await expect(
      page.getByRole("row").filter({ hasText: /cerrada/i }).first(),
    ).toBeVisible({ timeout: 30000 });
  });

  test("final: la caja queda abierta para la Fase 8", async ({
    e2ePage: page,
  }) => {
    if ((await irACaja(page)) === "cerrada") await abrirCaja(page);
    await expect(botonCerrar(page)).toBeVisible();
  });

  // ── Caja por usuario (SPEC-CAJA-002 T16) ──────────────────────────────────
  // Escenarios de la spec: 3 (dos cajas abiertas en la misma sucursal), 9
  // (usuario sin caja propia), 10 (venta en caja propia), 26 a 29 (supervisión
  // y consolidado) y 30 (cierre de una caja con otra operativa).

  test.afterAll(async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    await limpiarBloque(browser, baseURL);
  });

  test("7.17 POR_USUARIO — preparación: se cierra la caja, se guarda la modalidad original y hay stock", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    bloque.iniciado = true;
    if ((await irACaja(page)) === "abierta") await cerrarCaja(page, "0");
    bloque.modalidadOriginal = await modalidadConfigurada(page);

    const sucursales = await api(page, "/api/sucursales");
    expect(sucursales.status).toBe(200);
    bloque.sucursalId = Number(sucursales.body.data[0].Id);
    expect(bloque.sucursalId).toBeGreaterThan(0);

    await sumarStock(page, 5);
  });

  test("7.18 POR_USUARIO — el cajero de prueba queda listo (rol, empleado, contraseña de la corrida)", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    await prepararCajero(page);
    await buscarEnLista(
      page,
      "/empleados",
      "/api/empleados",
      "Buscar por nombre, usuario o DNI...",
      CAJERO.usuario,
    );
    const fila = filaCon(page, CAJERO.usuario);
    await expect(fila).toContainText(ROL_CAJERO);
    await expect(fila).toContainText(/activo/i);
  });

  test("7.19 POR_USUARIO — el comercio pasa a 'Caja por usuario' desde la configuración", async ({
    e2ePage: page,
  }) => {
    await cambiarModalidad(page, "POR_USUARIO");
    // Persistió: al recargar sigue elegida y la sucursal la hereda
    expect(await modalidadConfigurada(page)).toBe("POR_USUARIO");
    const sucursales = await api(page, "/api/sucursales");
    expect(sucursales.body.data[0].modalidadCajaEfectiva).toBe("POR_USUARIO");
  });

  test("7.20 POR_USUARIO — el administrador abre su caja (escenario 3, primera caja)", async ({
    e2ePage: page,
  }) => {
    expect(await irACaja(page)).toBe("cerrada");
    await abrirCaja(page);
    await expect(page.getByText("Caja por usuario").first()).toBeVisible();
    await expect(page.getByText("Es tu caja").first()).toBeVisible();
    const { caja, sesion } = await miCaja(page);
    expect(caja).not.toBeNull();
    expect(sesion?.modalidad).toBe("POR_USUARIO");
    const fila = (await monitor(page)).find((c) => c.id === Number(caja!.Id));
    expect(fila?.titular.nombre).toBe(NOMBRE_ADMIN);
    bloque.cajaAdmin = { id: Number(caja!.Id), fondo: fila!.fondoInicial };
  });

  test("7.21 POR_USUARIO — un cajero sin caja propia ve 'Abrir mi caja' y no la del administrador (escenario 9)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const page = await paginaCajero(browser, baseURL);
    expect(await irACaja(page)).toBe("cerrada");
    await expect(page.getByText("Tu caja está cerrada")).toBeVisible();
    await expect(
      page.getByText("No tenés una caja abierta en esta sucursal. Abrí tu caja para operar."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Abrir mi caja" })).toBeVisible();
    // Nunca se le muestra la caja ajena
    await expect(page.getByText(/Abierta por/)).toHaveCount(0);
    await expect(botonCerrar(page)).toHaveCount(0);

    // Sin caja propia no puede cobrar: la venta le ofrece abrir la caja, no confirmar
    await page.goto("/ventas");
    await expect(page.locator("#product-search-input")).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole("button", { name: "Abrir Caja" }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("button", { name: /Confirmar venta|Completar pago/ }),
    ).toHaveCount(0);

    // La API tampoco le entrega la caja del administrador
    const propia = await miCaja(page);
    expect(propia.caja).toBeNull();
  });

  test("7.22 POR_USUARIO — el cajero abre su propia caja en la misma sucursal (escenario 3)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const page = await paginaCajero(browser, baseURL);
    await irACaja(page);
    const modal = await abrirModalApertura(page);
    await expect(
      modal.getByText(/Otras personas de la sucursal ya tienen su caja abierta/),
    ).toBeVisible();
    await modal.getByRole("button", { name: "Abrir mi caja" }).click();
    await expect(botonCerrar(page)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Es tu caja").first()).toBeVisible();

    const { caja } = await miCaja(page);
    expect(caja).not.toBeNull();
    expect(Number(caja!.Id)).not.toBe(bloque.cajaAdmin!.id);
    bloque.cajaCajero = { id: Number(caja!.Id), fondo: 0 };
  });

  test("7.23 POR_USUARIO — cada uno vende en su caja (escenario 10)", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    bloque.ventaAdmin = await vender(page, 1);
    const cajero = await paginaCajero(browser, baseURL);
    bloque.ventaCajero = await vender(cajero, 2);
    expect(bloque.ventaAdmin.id).not.toBe(bloque.ventaCajero.id);
  });

  test("7.24 POR_USUARIO — cada venta impacta sólo en su caja y el cajero no ve ni cierra la ajena", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const cajero = await paginaCajero(browser, baseURL);
    await page.goto("/caja");
    await irACaja(page);
    await irACaja(cajero);

    // Movimientos: cada caja tiene su comprobante y no el del otro
    const deAdmin = await miCaja(page);
    const deCajero = await miCaja(cajero);
    expect(Number(deAdmin.caja!.Id)).toBe(bloque.cajaAdmin!.id);
    expect(Number(deCajero.caja!.Id)).toBe(bloque.cajaCajero!.id);
    const comprobantes = (c: typeof deAdmin) =>
      (c.caja?.Movimiento ?? []).map((m) => Number(m.ComprobanteId));
    expect(comprobantes(deAdmin)).toContain(bloque.ventaAdmin!.id);
    expect(comprobantes(deAdmin)).not.toContain(bloque.ventaCajero!.id);
    expect(comprobantes(deCajero)).toContain(bloque.ventaCajero!.id);
    expect(comprobantes(deCajero)).not.toContain(bloque.ventaAdmin!.id);

    // Efectivo esperado: fondo + lo vendido en esa caja, nada más
    const cajas = await monitor(page);
    const a = cajas.find((c) => c.id === bloque.cajaAdmin!.id)!;
    const c = cajas.find((x) => x.id === bloque.cajaCajero!.id)!;
    expect(a.efectivoEsperado).toBe(a.fondoInicial + bloque.ventaAdmin!.total);
    expect(c.efectivoEsperado).toBe(c.fondoInicial + bloque.ventaCajero!.total);
    bloque.cajaAdmin!.fondo = a.fondoInicial;
    bloque.cajaCajero!.fondo = c.fondoInicial;

    // Sin supervisión, el cajero no entra al monitor ni lee o cierra la caja del administrador
    const monitorAjeno = await api(cajero, "/api/cajas/abiertas");
    expect(monitorAjeno.status).toBe(403);
    const lecturaAjena = await api(
      cajero,
      `/api/caja?id=${bloque.cajaAdmin!.id}&historial=true&sucursalId=${bloque.sucursalId}`,
    );
    expect([403, 404]).toContain(lecturaAjena.status);
    const cierreAjeno = await api(
      cajero,
      `/api/caja?accion=cerrar&sucursalId=${bloque.sucursalId}`,
      {
        method: "PATCH",
        body: {
          cajaId: bloque.cajaAdmin!.id,
          montoCierre: 0,
          motivoDiferencia: "Intento ajeno",
          motivoCierreExcepcional: "Intento sin permiso de supervisión",
        },
      },
    );
    expect(cierreAjeno.status).toBe(403);
    // La caja del administrador sigue abierta y con su efectivo
    const despues = (await monitor(page)).find((x) => x.id === bloque.cajaAdmin!.id);
    expect(despues?.efectivoEsperado).toBe(a.efectivoEsperado);
  });

  test("7.24b POR_USUARIO — el estado fiscal de cada venta se ve en la columna FE y las acciones fiscales dependen del permiso (FISC-003 T12)", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const cajero = await paginaCajero(browser, baseURL);
    await page.goto("/caja");
    await irACaja(page);
    await irACaja(cajero);

    // El comercio E2E no emite con ARCA: la fila de Caja dice `No aplica`, igual que la
    // respuesta de la venta, y nadie (ni el administrador) ve "Autorizar".
    const SIN_ACTIVIDAD_FISCAL = "No aplica";
    const filaDeVenta = (pagina: Page, numero: number) =>
      pagina
        .getByRole("row")
        .filter({ visible: true })
        .filter({ hasText: `#${String(numero).padStart(8, "0")}` })
        .first();

    for (const [pagina, venta] of [
      [page, bloque.ventaAdmin!],
      [cajero, bloque.ventaCajero!],
    ] as const) {
      await expect(
        pagina.getByRole("columnheader", { name: "FE" }).filter({ visible: true }).first(),
      ).toBeVisible({ timeout: 30000 });
      const fila = filaDeVenta(pagina, venta.numero);
      await expect(fila).toBeVisible({ timeout: 30000 });
      await expect(fila.getByTestId("estado-fiscal-chip")).toHaveAttribute(
        "data-estado",
        SIN_ACTIVIDAD_FISCAL,
      );
      // Verificar y Recuperar solo existen para `Por verificar` / `Inconsistente`
      await expect(fila.getByRole("button", { name: "Verificar en ARCA" })).toHaveCount(0);
      await expect(fila.getByRole("button", { name: "Recuperar" })).toHaveCount(0);
      // Sin ARCA no se ofrece Autorizar a nadie (el administrador tampoco)
      await expect(fila.getByRole("button", { name: "Autorizar" })).toHaveCount(0);
    }

    // El estado fiscal llega en la API de la caja: la FE no existe y el comprobante es fiscal
    const deAdmin = await miCaja(page);
    const movimiento = (deAdmin.caja?.Movimiento ?? []).find(
      (m) => Number(m.ComprobanteId) === bloque.ventaAdmin!.id,
    ) as { Comprobante?: { FacturaElectronica?: unknown } } | undefined;
    expect(movimiento).toBeTruthy();
    expect(movimiento!.Comprobante?.FacturaElectronica ?? null).toBeNull();
  });

  test("7.25 POR_USUARIO — el administrador ve las dos cajas en el monitor y el consolidado (escenarios 27 a 29)", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/caja/supervision");
    await expect(
      page.getByRole("heading", { name: "Supervisión de caja" }),
    ).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole("tab", { name: "Cajas abiertas" })).toBeVisible();

    // Monitor: una fila por caja, las dos activas y en "Caja por usuario"
    const filaAdmin = page.getByRole("row").filter({ hasText: NOMBRE_ADMIN });
    const filaCajero = page.getByRole("row").filter({ hasText: NOMBRE_CAJERO });
    await expect(filaAdmin).toHaveCount(1, { timeout: 30000 });
    await expect(filaCajero).toHaveCount(1);
    for (const fila of [filaAdmin, filaCajero]) {
      await expect(fila).toContainText("Caja por usuario");
      await expect(fila).toContainText("Activa");
      await expect(fila).toContainText("Casa Central");
    }
    const esperadoAdmin = bloque.cajaAdmin!.fondo + bloque.ventaAdmin!.total;
    const esperadoCajero = bloque.cajaCajero!.fondo + bloque.ventaCajero!.total;
    await expect(filaAdmin).toContainText(importe(esperadoAdmin));
    await expect(filaCajero).toContainText(importe(esperadoCajero));
    // Es de sólo lectura: ver y cierre excepcional, nada para operar
    await expect(
      page.getByRole("button", { name: `Ver la caja de ${NOMBRE_CAJERO}` }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Cierre excepcional de la caja de ${NOMBRE_CAJERO}` }),
    ).toBeVisible();

    // Consolidado: tres bloques separados y el efectivo de las dos cajas sumado una sola vez
    await page.getByRole("tab", { name: "Consolidados" }).click();
    const bloqueA = page.getByRole("region", { name: /A\. Cajas abiertas ahora/ });
    await expect(bloqueA).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole("region", { name: /B\. / })).toBeVisible();
    await expect(page.getByRole("region", { name: /C\. Arqueos de cajas cerradas/ })).toBeVisible();
    const abiertas = await monitor(page);
    const sumaEsperado = abiertas.reduce((t, c) => t + c.efectivoEsperado, 0);
    expect(abiertas.length).toBeGreaterThanOrEqual(2);
    const consolidado = await api(page, "/api/cajas/consolidado");
    expect(consolidado.status).toBe(200);
    const totalA = consolidado.body.data.cajasAbiertas.total;
    expect(totalA.cantidad).toBe(abiertas.length);
    expect(totalA.efectivoEsperado).toBe(sumaEsperado);
    await expect(bloqueA).toContainText(importe(sumaEsperado));
    // El detalle por caja del consolidado coincide con el de cada caja
    const porCaja = consolidado.body.data.cajasAbiertas.cajas as {
      id: number;
      efectivoEsperado: number;
    }[];
    expect(porCaja.find((c) => c.id === bloque.cajaAdmin!.id)?.efectivoEsperado).toBe(
      esperadoAdmin,
    );
    expect(porCaja.find((c) => c.id === bloque.cajaCajero!.id)?.efectivoEsperado).toBe(
      esperadoCajero,
    );
  });

  test("7.26 POR_USUARIO — el cajero cierra su caja y la del administrador sigue abierta (escenario 30)", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const cajero = await paginaCajero(browser, baseURL);
    await irACaja(cajero);
    const esperado = bloque.cajaCajero!.fondo + bloque.ventaCajero!.total;
    // Cuenta exactamente lo esperado: cierra sin diferencia
    await cerrarCaja(cajero, String(esperado));
    await expect(cajero.getByText("Tu caja está cerrada")).toBeVisible();
    await expect(cajero.getByRole("button", { name: "Abrir mi caja" })).toBeVisible();

    // El administrador sigue con su caja y su efectivo
    expect(await irACaja(page)).toBe("abierta");
    const restantes = await monitor(page);
    expect(restantes.map((c) => c.id)).toContain(bloque.cajaAdmin!.id);
    expect(restantes.map((c) => c.id)).not.toContain(bloque.cajaCajero!.id);

    // Monitor: ya no aparece el cajero; consolidado: su arqueo en el bloque C
    await page.goto("/caja/supervision");
    await expect(page.getByRole("row").filter({ hasText: NOMBRE_ADMIN })).toHaveCount(1, {
      timeout: 60000,
    });
    await expect(page.getByRole("row").filter({ hasText: NOMBRE_CAJERO })).toHaveCount(0);
    await page.getByRole("tab", { name: "Consolidados" }).click();
    const bloqueC = page.getByRole("region", { name: /C\. Arqueos de cajas cerradas/ });
    const filaArqueo = bloqueC
      .getByRole("row")
      .filter({ hasText: `#${bloque.cajaCajero!.id}` });
    await expect(filaArqueo).toHaveCount(1, { timeout: 30000 });
    await expect(filaArqueo).toContainText(NOMBRE_CAJERO);
    await expect(filaArqueo).toContainText(importe(esperado));
  });

  test("7.27 POR_USUARIO — el administrador cierra su caja", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    expect(await irACaja(page)).toBe("abierta");
    await cerrarCaja(page, String(bloque.cajaAdmin!.fondo + bloque.ventaAdmin!.total));
    const restantes = await monitor(page);
    expect(restantes.filter((c) => c.modalidad === "POR_USUARIO")).toHaveLength(0);
    bloque.cajaAdmin = null;
    bloque.cajaCerradaId = bloque.cajaCajero!.id;
    bloque.cajaCajero = null;
  });

  test("7.28 POR_USUARIO — se vuelve a la modalidad original del comercio", async ({
    e2ePage: page,
  }) => {
    await cambiarModalidad(page, modalidadDestino());
    expect(await modalidadConfigurada(page)).toBe(modalidadDestino());
    const sucursales = await api(page, "/api/sucursales");
    expect(sucursales.body.data[0].modalidadCajaEfectiva).toBe(modalidadDestino());
  });

  test("7.31 Comprobantes: se encuentra la venta de una caja ya cerrada y solo entra quien tiene permiso (SPEC-FISC-004)", async ({
    e2ePage: page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const venta = bloque.ventaCajero!;
    // La caja del cajero está cerrada: antes, esta venta solo se veía en el historial
    await page.goto(`/comprobantes?cajaId=${bloque.cajaCerradaId}`);
    await expect(page.getByRole("button", { name: /Caja #/ })).toBeVisible({ timeout: 30_000 });
    const buscador = page.getByPlaceholder("N.º, cliente, CUIT o CAE").filter({ visible: true }).first();
    await buscador.fill(String(venta.numero));
    await expect(page).toHaveURL(new RegExp(`q=${venta.numero}`), { timeout: 15_000 });
    const enlace = page.locator(`a[href="/comprobantes/${venta.id}"]`).filter({ visible: true }).first();
    await expect(enlace).toBeVisible({ timeout: 30_000 });
    // El comercio E2E no usa ARCA: nada fiscal a la vista
    await expect(page.getByTestId("estado-fiscal-chip")).toHaveCount(0);
    await expect(page.getByText("Actividad fiscal")).toHaveCount(0);

    // Los filtros quedan en la dirección: al recargar siguen
    await page.reload();
    await expect(enlace).toBeVisible({ timeout: 30_000 });
    await enlace.click();
    await expect(page).toHaveURL(new RegExp(`/comprobantes/${venta.id}$`), { timeout: 30_000 });
    await expect(page.getByText(`#${String(venta.numero).padStart(8, "0")}`).first()).toBeVisible({
      timeout: 30_000,
    });

    // El cajero no tiene el permiso: ni el listado ni la API; el detalle de su venta sí
    const cajero = await paginaCajero(browser, baseURL);
    expect((await api(cajero, "/api/comprobantes?page=1")).status).toBe(403);
    await cajero.goto("/comprobantes");
    await expect(cajero).toHaveURL(/\/dashboard/, { timeout: 30_000 });
    await cajero.goto(`/comprobantes/${venta.id}`);
    await expect(cajero.getByText(`#${String(venta.numero).padStart(8, "0")}`).first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("7.29 POR_USUARIO — limpieza: el cajero de prueba queda bloqueado", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await bloque.cajero?.cerrar();
    bloque.cajero = null;
    await bloquearCajero(page);
    await expect(
      botonDeFila(page, CAJERO.usuario, "Desbloquear acceso"),
    ).toBeVisible();
    await expect(filaCon(page, CAJERO.usuario)).toContainText(/suspendido/i);
  });

  test("7.30 POR_USUARIO — final: la caja queda abierta para la Fase 8", async ({
    e2ePage: page,
  }) => {
    if ((await irACaja(page)) === "cerrada") await abrirCaja(page);
    await expect(botonCerrar(page)).toBeVisible();
    bloque.iniciado = false; // todo en orden: nada que deshacer en afterAll
  });

  test("7.32 Caja Actual enlaza a los comprobantes de esa caja (SPEC-FISC-004)", async ({ e2ePage: page }) => {
    await irACaja(page);
    await page.getByRole("link", { name: "Ver todos los comprobantes de esta caja" }).click();
    await expect(page).toHaveURL(/\/comprobantes\?cajaId=\d+/, { timeout: 30_000 });
    await expect(page.getByRole("button", { name: /Caja #\d+/ })).toBeVisible({ timeout: 30_000 });
  });
});
