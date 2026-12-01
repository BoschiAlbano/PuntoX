/**
 * Fase 11 — Sucursales (ver README-fase-11.md).
 *
 * Crea una sucursal temporal (nombre único por corrida), la edita, le asigna
 * un empleado temporal, cambia la sucursal activa de admin_e2e y vuelve a
 * "Casa Central", y al final desactiva la sucursal.
 *
 * Diferencias con el README (la app de hoy):
 * - El botón de alta dice "Nuevo" (no "Nueva Sucursal"); el modal sí se
 *   titula "Nueva Sucursal".
 * - La columna ACCIONES de la tabla queda vacía: no hay botones de editar,
 *   eliminar ni ver detalle. La única forma de editar es enfocar la fila y
 *   apretar Enter (abre el modal "Editar Sucursal").
 * - No hay "Eliminar": la baja es el switch "Estado de Operación" del modal de
 *   edición (EstaActiva = false). La sucursal desactivada desaparece de la
 *   lista y no se puede volver a ver ni reactivar desde la UI.
 * - Los usuarios se asignan desde el alta/edición de empleados (campo
 *   "Sucursal"), no desde la sucursal.
 *
 * Ojo: cambiar la sucursal activa de admin_e2e afecta a los otros specs que
 * corren en paralelo (ventas y caja usan la sucursal por defecto). Ese cambio
 * se hace en un solo test, lo más corto posible, y siempre se vuelve a
 * "Casa Central" (también si falla: try/finally y un afterAll de respaldo).
 */
import { expect, type Browser, type Page } from "@playwright/test";
import { test, loginAsE2ETenant } from "../fixtures/auth";

const BUSCADOR = "Buscar por nombre o dirección...";
const CASA_CENTRAL = "Casa Central";
const marca = Date.now();
const SUCURSAL = {
  nombre: `Sucursal Test E2E ${marca}`,
  nombreEditado: `Sucursal E2E Editada ${marca}`,
  direccion: "Av. San Martín 500, Buenos Aires",
  telefono: "011-3333-4444",
};
// Empleado temporal para 11.8: con contraseña (no por invitación, así no se
// mandan emails). La contraseña se genera en cada corrida: no queda en el repo.
const EMPLEADO = {
  nombre: "Empleado",
  apellido: `Sucursal E2E ${marca}`,
  usuario: `emp_suc_e2e_${marca}`,
  password: `E2e-${marca}-${Math.random().toString(36).slice(2, 10)}`,
};
const nombreEmpleado = `${EMPLEADO.nombre} ${EMPLEADO.apellido}`;

/** true mientras admin_e2e pudo haber quedado en otra sucursal. */
let quizasFueraDeCasaCentral = false;

// ── Helpers ──────────────────────────────────────────────────────────────────

const fila = (page: Page, texto: string) =>
  page.getByRole("row").filter({ hasText: texto }).first();

/** Va a /sucursales y busca esperando la respuesta de la API. */
async function buscarSucursal(page: Page, texto: string) {
  await page.goto("/sucursales");
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/sucursales") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page.getByPlaceholder(BUSCADOR).fill(texto);
  await respuesta;
  await page.waitForTimeout(500); // render
}

/**
 * Abre el modal de edición. La columna ACCIONES no tiene botones, así que se
 * enfoca la fila y se aprieta Enter (único camino que ofrece la tabla).
 */
async function abrirEdicion(page: Page, texto: string) {
  const f = fila(page, texto);
  await expect(f).toBeVisible({ timeout: 20000 });
  await f
    .getByRole("button", { name: /^Editar / })
    .filter({ visible: true })
    .first()
    .click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Editar Sucursal")).toBeVisible({
    timeout: 15000,
  });
  await expect(modal.getByLabel("Nombre de la sucursal")).toHaveValue(
    new RegExp(texto),
  );
  return modal;
}

/** Hace clic en el botón del modal y espera la respuesta de la API. */
async function guardarYEsperar(
  page: Page,
  boton: string,
  metodo: "POST" | "PATCH",
) {
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/sucursales") && r.request().method() === metodo,
    { timeout: 30000 },
  );
  await page.getByRole("dialog").getByRole("button", { name: boton }).click();
  const r = await respuesta;
  expect(r.ok(), `${metodo} /api/sucursales: ${await r.text()}`).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
}

/** Botón visible por nombre accesible (la tabla duplica acciones en mobile). */
const boton = (page: Page, nombre: string) =>
  page.getByRole("button", { name: nombre, exact: true }).filter({ visible: true }).first();

/** Activa o desactiva con el botón de la columna Acciones y espera el PATCH. */
async function cambiarEstado(page: Page, nombreBoton: string) {
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/sucursales/") && r.request().method() === "PATCH",
    { timeout: 30000 },
  );
  await boton(page, nombreBoton).click();
  const r = await respuesta;
  expect(r.ok(), `PATCH /api/sucursales: ${await r.text()}`).toBe(true);
}

/** "Mostrar inactivos" / "Ocultar inactivos" del menú "Más opciones". */
async function alternarInactivos(page: Page) {
  await page
    .getByRole("button", { name: /Más opciones/i })
    .filter({ visible: true })
    .first()
    .click();
  await page
    .getByRole("menuitem", { name: /(Mostrar|Ocultar) inactivos/ })
    .click();
}

/** Desactiva desde el modal de edición (switch "Estado de Operación"). */
async function desactivar(page: Page, texto: string) {
  const modal = await abrirEdicion(page, texto);
  await expect(modal.getByText("Activa y recibiendo ventas")).toBeVisible();
  // Los switches del modal: [0] Sucursal Principal, [1] Estado de Operación
  const estado = modal.getByRole("switch").nth(1);
  await expect(estado).toBeChecked();
  await estado.click({ force: true });
  await expect(modal.getByText("Inactiva temporalmente")).toBeVisible();
  await guardarYEsperar(page, "Actualizar Cambios", "PATCH");
}

/** Botón del selector de sucursal del sidebar (muestra la sucursal activa). */
const selector = (page: Page, nombreActiva: string) =>
  page
    .getByRole("button", { name: nombreActiva, exact: true })
    .filter({ visible: true })
    .first();

/** Cambia la sucursal activa con el selector del sidebar (recarga la página). */
async function cambiarSucursal(page: Page, desde: string, hacia: string) {
  await selector(page, desde).click();
  const opcion = page
    .getByRole("button", { name: new RegExp(`^${hacia}`) })
    .filter({ visible: true })
    .first();
  await expect(opcion).toBeVisible({ timeout: 10000 });
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/sucursales/cambiar") &&
      r.request().method() === "POST",
    { timeout: 20000 },
  );
  const recarga = page.waitForEvent("load", { timeout: 30000 });
  await opcion.click();
  // El cuerpo no se puede leer: la página se recarga apenas responde
  const r = await respuesta;
  expect(r.status(), "POST /api/sucursales/cambiar").toBe(200);
  await recarga;
  await expect(selector(page, hacia)).toBeVisible({ timeout: 30000 });
}

/**
 * Respaldo: deja "Casa Central" como sucursal por defecto de admin_e2e con la
 * misma llamada que hace el selector. Solo se usa si falló la vuelta por UI.
 */
async function forzarCasaCentral(page: Page) {
  const resultado = await page.evaluate(async (nombre) => {
    const lista = await fetch(
      `/api/sucursales?q=${encodeURIComponent(nombre)}`,
    ).then((r) => r.json());
    const casa = (lista.data ?? []).find(
      (s: { nombre: string; esPrincipal: boolean }) =>
        s.nombre === nombre && s.esPrincipal,
    );
    if (!casa) return "no se encontró Casa Central";
    const r = await fetch("/api/sucursales/cambiar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sucursalId: Number(casa.Id) }),
    });
    return r.ok ? "ok" : `HTTP ${r.status}`;
  }, CASA_CENTRAL);
  expect(resultado, "volver a Casa Central").toBe("ok");
}

/** Respaldo fuera de un test: login nuevo y vuelta a Casa Central. */
async function restaurarConLoginNuevo(browser: Browser) {
  const contexto = await browser.newContext({
    baseURL: process.env.BASE_URL || "http://localhost:3000",
  });
  const page = await contexto.newPage();
  try {
    await loginAsE2ETenant(page);
    await forzarCasaCentral(page);
  } finally {
    await contexto.close();
  }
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

async function buscarEmpleado(page: Page) {
  await page.goto("/empleados");
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/empleados") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(
        EMPLEADO.usuario,
      ),
    { timeout: 20000 },
  );
  await page
    .getByPlaceholder("Buscar por nombre, usuario o DNI...")
    .fill(EMPLEADO.usuario);
  await respuesta;
  await page.waitForTimeout(500); // render
}

// ── Tests ────────────────────────────────────────────────────────────────────

test.describe.serial("Fase 11 — Sucursales", () => {
  test.afterAll(async ({ browser }) => {
    if (!quizasFueraDeCasaCentral) return;
    await restaurarConLoginNuevo(browser);
    quizasFueraDeCasaCentral = false;
  });

  test("limpieza: desactiva sucursales de prueba de corridas anteriores", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    for (const prefijo of ["Sucursal Test E2E", "Sucursal E2E Editada"]) {
      for (let i = 0; i < 5; i++) {
        await buscarSucursal(page, prefijo);
        if (!(await page.getByRole("row").filter({ hasText: prefijo }).count()))
          break;
        await desactivar(page, prefijo);
      }
    }
  });

  test("11.1, 11.2 y 11.6 lista con Casa Central, modal y validación del nombre", async ({
    e2ePage: page,
  }) => {
    await page.goto("/sucursales");
    await expect(page.getByPlaceholder(BUSCADOR)).toBeVisible({
      timeout: 30000,
    });
    await expect(fila(page, CASA_CENTRAL)).toContainText("Principal", {
      timeout: 20000,
    });

    // 11.2 el botón de alta dice "Nuevo"
    await page
      .getByRole("button", { name: "Nuevo", exact: true })
      .filter({ visible: true })
      .click();
    const modal = page.getByRole("dialog");
    await expect(modal.getByText("Nueva Sucursal")).toBeVisible();
    await expect(modal.getByLabel("Nombre de la sucursal")).toBeVisible();
    await expect(modal.getByLabel("Dirección")).toBeVisible();
    await expect(modal.getByLabel("Teléfono")).toBeVisible();

    // 11.6 sin nombre no se crea: aviso y el modal sigue abierto
    let posteo = false;
    page.on("request", (r) => {
      if (r.url().includes("/api/sucursales") && r.method() === "POST")
        posteo = true;
    });
    await modal.getByLabel("Dirección").fill(SUCURSAL.direccion);
    await modal.getByRole("button", { name: "Crear Sucursal" }).click();
    await expect(page.getByText("El nombre es requerido").first()).toBeVisible({
      timeout: 10000,
    });
    await expect(modal.getByText("Nueva Sucursal")).toBeVisible();
    expect(posteo, "no debería mandar el POST sin nombre").toBe(false);
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("11.3 crear la sucursal de prueba → aparece en la tabla", async ({
    e2ePage: page,
  }) => {
    await page.goto("/sucursales");
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: "Nuevo", exact: true })
      .filter({ visible: true })
      .click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Nombre de la sucursal").fill(SUCURSAL.nombre);
    await modal.getByLabel("Dirección").fill(SUCURSAL.direccion);
    await modal.getByLabel("Teléfono").fill(SUCURSAL.telefono);
    await guardarYEsperar(page, "Crear Sucursal", "POST");

    await buscarSucursal(page, SUCURSAL.nombre);
    const f = fila(page, SUCURSAL.nombre);
    await expect(f).toContainText(SUCURSAL.direccion);
    await expect(f).toContainText(SUCURSAL.telefono);
    await expect(f).toContainText("Operativa");
  });

  test("11.4 buscar la sucursal → solo aparece ella", async ({
    e2ePage: page,
  }) => {
    await buscarSucursal(page, SUCURSAL.nombre);
    await expect(fila(page, SUCURSAL.nombre)).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: CASA_CENTRAL })).toHaveCount(0);
  });

  test("11.5 editar el nombre de la sucursal", async ({ e2ePage: page }) => {
    await buscarSucursal(page, SUCURSAL.nombre);
    const modal = await abrirEdicion(page, SUCURSAL.nombre);
    await expect(modal.getByLabel("Dirección")).toHaveValue(SUCURSAL.direccion);
    await modal.getByLabel("Nombre de la sucursal").fill(SUCURSAL.nombreEditado);
    await guardarYEsperar(page, "Actualizar Cambios", "PATCH");

    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await expect(fila(page, SUCURSAL.nombreEditado)).toContainText(
      SUCURSAL.direccion,
    );
    await buscarSucursal(page, SUCURSAL.nombre);
    await expect(
      page.getByRole("row").filter({ hasText: SUCURSAL.nombre }),
    ).toHaveCount(0);
  });

  test("11.7 la columna Usuarios muestra al creador asignado", async ({
    e2ePage: page,
  }) => {
    // Quien crea la sucursal queda asignado automáticamente
    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await expect(fila(page, SUCURSAL.nombreEditado)).toContainText("1 usuario");
  });

  test("11.7 abrir el detalle de la sucursal → sección de usuarios", async ({
    e2ePage: page,
  }) => {
    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await boton(page, `Ver ${SUCURSAL.nombreEditado}`).click();
    await expect(page.getByText("Equipo de Trabajo").first()).toBeVisible({
      timeout: 15000,
    });
  });

  test("11.8 asignar un empleado temporal a la sucursal", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    // Alta del empleado con la sucursal de prueba (sin rol: es opcional)
    await page.goto("/empleados/new");
    await expect(
      page.getByPlaceholder("Ingrese el nombre", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState("networkidle");
    await page
      .getByPlaceholder("Ingrese el nombre", { exact: true })
      .fill(EMPLEADO.nombre);
    await page.getByPlaceholder("Ingrese el apellido").fill(EMPLEADO.apellido);
    await page.getByPlaceholder("Ingrese la dirección").fill("Calle Test 123");
    await elegirPrimera(page, "Seleccione una provincia");
    await elegirPrimera(page, "Seleccione un departamento");
    await elegirPrimera(page, "Seleccione una localidad");
    await page
      .getByPlaceholder("Ingrese el nombre de usuario")
      .fill(EMPLEADO.usuario);
    await page.getByPlaceholder("Mínimo 8 caracteres").fill(EMPLEADO.password);

    await page
      .locator("[aria-haspopup='listbox']")
      .filter({ hasText: "Seleccione las sucursales" })
      .first()
      .click();
    const opcion = page
      .locator('[role="option"]')
      .filter({ hasText: SUCURSAL.nombreEditado })
      .first();
    await opcion.waitFor({ state: "attached", timeout: 15000 });
    await opcion.click({ force: true });
    await page.keyboard.press("Escape");
    await expect(
      page
        .locator("[aria-haspopup='listbox']")
        .filter({ hasText: SUCURSAL.nombreEditado }),
    ).toHaveCount(1);

    const guardar = page.getByRole("button", { name: "Guardar", exact: true });
    await expect(guardar).toBeEnabled();
    const alta = page.waitForResponse(
      (r) =>
        r.url().includes("/api/empleados") && r.request().method() === "POST",
      { timeout: 40000 },
    );
    await guardar.click();
    const r = await alta;
    expect(r.ok(), `POST /api/empleados: ${await r.text()}`).toBe(true);

    try {
      // La sucursal ahora tiene dos usuarios: admin_e2e y el empleado
      await buscarSucursal(page, SUCURSAL.nombreEditado);
      await expect(fila(page, SUCURSAL.nombreEditado)).toContainText(
        "2 usuarios",
      );
      await buscarEmpleado(page);
      await expect(fila(page, EMPLEADO.usuario)).toBeVisible();
    } finally {
      // Baja del empleado temporal
      await buscarEmpleado(page);
      await fila(page, EMPLEADO.usuario)
        .getByRole("button", { name: `Eliminar ${nombreEmpleado}` })
        .click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Eliminar" })
        .click();
      await expect(
        page.getByText("Registro eliminado correctamente").first(),
      ).toBeVisible({ timeout: 20000 });
    }
    await buscarEmpleado(page);
    await expect(
      page.getByRole("row").filter({ hasText: EMPLEADO.usuario }),
    ).toHaveCount(0);
  });

  test("11.9 y 11.10 cambiar la sucursal activa y volver a Casa Central", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    // Se hace desde /sucursales (no toca ventas ni caja)
    await page.goto("/sucursales");
    await page.waitForLoadState("networkidle");
    await expect(selector(page, CASA_CENTRAL)).toBeVisible({ timeout: 20000 });

    quizasFueraDeCasaCentral = true;
    try {
      // 11.9 a la sucursal de prueba
      await cambiarSucursal(page, CASA_CENTRAL, SUCURSAL.nombreEditado);
      // 11.10 de vuelta a Casa Central
      await cambiarSucursal(page, SUCURSAL.nombreEditado, CASA_CENTRAL);
      quizasFueraDeCasaCentral = false;
    } finally {
      if (quizasFueraDeCasaCentral) {
        await forzarCasaCentral(page);
        quizasFueraDeCasaCentral = false;
      }
    }
    await page.reload();
    await expect(selector(page, CASA_CENTRAL)).toBeVisible({ timeout: 30000 });
  });

  test("11.11 desactivar la sucursal de prueba → desaparece de la lista", async ({
    e2ePage: page,
  }) => {
    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await cambiarEstado(page, `Desactivar ${SUCURSAL.nombreEditado}`);
    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await expect(
      page.getByRole("row").filter({ hasText: SUCURSAL.nombreEditado }),
    ).toHaveCount(0);
    // Casa Central sigue siendo la sucursal activa
    await expect(selector(page, CASA_CENTRAL)).toBeVisible();
  });

  test("11.12 la sucursal inactiva se ve con \"Mostrar inactivos\" y se reactiva", async ({
    e2ePage: page,
  }) => {
    await buscarSucursal(page, SUCURSAL.nombreEditado);
    await alternarInactivos(page);
    try {
      await expect(fila(page, SUCURSAL.nombreEditado)).toBeVisible({
        timeout: 15000,
      });
      await cambiarEstado(page, `Activar ${SUCURSAL.nombreEditado}`);
      // y se vuelve a desactivar para no dejarla ocupando el plan
      await cambiarEstado(page, `Desactivar ${SUCURSAL.nombreEditado}`);
    } finally {
      await alternarInactivos(page);
    }
  });
});
