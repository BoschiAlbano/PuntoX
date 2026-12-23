/**
 * Fase 10 — Empleados y Roles (ver README-fase-10.md).
 *
 * Crea un rol y un empleado temporales y los elimina al final (el empleado
 * se crea con contraseña, no por invitación, para no enviar emails). La
 * contraseña se genera en cada corrida: no queda en el repo.
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";

const marca = Date.now();
const ROL = `Rol Test E2E ${marca}`;
const EMPLEADO = {
  nombre: "Empleado",
  apellido: `Test E2E ${marca}`,
  usuario: `emp_e2e_${marca}`,
  password: `E2e-${marca}-${Math.random().toString(36).slice(2, 10)}`,
  passwordNueva: `E2e-nueva-${Math.random().toString(36).slice(2, 12)}`,
};
const nombreEmpleado = `${EMPLEADO.nombre} ${EMPLEADO.apellido}`;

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

/** Abre una lista y espera la respuesta de la búsqueda en la API. */
async function buscar(
  page: Page,
  ruta: string,
  api: string,
  placeholder: string,
  texto: string,
) {
  await page.goto(ruta);
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes(api) &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page.getByPlaceholder(placeholder).fill(texto);
  await respuesta;
  await page.waitForTimeout(500); // render
}

const buscarRol = (page: Page) =>
  buscar(page, "/empleados/roles", "/api/roles", "Buscar rol por nombre", ROL);
const buscarEmpleado = (page: Page) =>
  buscar(
    page,
    "/empleados",
    "/api/empleados",
    "Buscar por nombre, usuario o DNI...",
    EMPLEADO.usuario,
  );
/**
 * Hace clic y espera la respuesta de la API. Las pantallas de alta y edición
 * vuelven atrás (router.back) al guardar, así que el aviso puede no llegar a
 * verse.
 */
async function guardarYEsperar(
  page: Page,
  boton: string,
  api: string,
  metodo: string,
) {
  const respuesta = page.waitForResponse(
    (r) => r.url().includes(api) && r.request().method() === metodo,
    { timeout: 40000 },
  );
  await page.getByRole("button", { name: boton }).click();
  const r = await respuesta;
  expect(r.ok(), `${metodo} ${api}: ${await r.text()}`).toBe(true);
}

const fila = (page: Page, texto: string) =>
  page.getByRole("row").filter({ hasText: texto }).first();

test.describe.serial("Fase 10 — Empleados y Roles", () => {
  test("10.1 y 10.2 la lista de roles carga", async ({ e2ePage: page }) => {
    await page.goto("/empleados/roles");
    await expect(page.getByPlaceholder("Buscar rol por nombre")).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByRole("row").nth(1)).toBeVisible({ timeout: 20000 });
  });

  test("10.6 sin nombre no se puede crear el rol", async ({ e2ePage: page }) => {
    await page.goto("/empleados/roles/nuevo");
    await expect(page.getByPlaceholder("Ej: Supervisor de turno")).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByRole("button", { name: "Crear rol" })).toBeDisabled();
  });

  test("10.17 el formulario de roles ofrece los permisos fiscales nuevos (FISC-003 T02)", async ({
    e2ePage: page,
  }) => {
    await page.goto("/empleados/roles/nuevo");
    await expect(page.getByPlaceholder("Ej: Supervisor de turno")).toBeVisible({
      timeout: 30000,
    });
    const modulos = [
      {
        nombre: "Comprobantes",
        ayuda: /reprocesar rechazados, autorizar pendientes y recuperar autorizaciones/,
      },
      {
        nombre: "Facturación",
        ayuda: /elegir cuándo solicitar la autorización en ARCA/,
      },
      {
        nombre: "Supervisión fiscal",
        ayuda: /resolver inconsistencias fiscales con motivo obligatorio/,
      },
    ];
    for (const { nombre, ayuda } of modulos) {
      // Fila del módulo: casilla de la fila, ayuda y los tres niveles (Página, Leer, Escribir)
      await expect(
        page.getByRole("checkbox", { name: nombre, exact: true }),
      ).toBeVisible();
      await expect(page.getByText(ayuda)).toBeVisible();
      for (const nivel of ["Página", "Leer", "Escribir"]) {
        const celda = page.getByRole("button", { name: `${nombre}: ${nivel}`, exact: true });
        await expect(celda).toBeVisible();
        await expect(celda).toHaveAttribute("aria-pressed", "false");
      }
    }

    // Marcar la fila de "Comprobantes" activa sus tres niveles; no toca los otros módulos fiscales
    await page.getByRole("checkbox", { name: "Comprobantes", exact: true }).check();
    for (const nivel of ["Página", "Leer", "Escribir"]) {
      await expect(
        page.getByRole("button", { name: `Comprobantes: ${nivel}`, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("button", { name: `Supervisión fiscal: ${nivel}`, exact: true }),
      ).toHaveAttribute("aria-pressed", "false");
    }
    // Sin guardar: el rol no se crea (la limpieza no tiene nada que borrar)
  });

  test("10.18 el editor de roles de una tienda no ofrece módulos de proveedor (SPEC-PROV-002 y PROV-003)", async ({
    e2ePage: page,
  }) => {
    await page.goto("/empleados/roles/nuevo");
    await expect(page.getByPlaceholder("Ej: Supervisor de turno")).toBeVisible({
      timeout: 30000,
    });
    // Los 17 módulos comunes (con Transferencias, SPEC-STOCK-001) más "Marketplace", que es solo de tiendas (SPEC-PROV-003)
    const modulos = [
      "Ventas",
      "Caja",
      "Supervisión de caja",
      "Comprobantes",
      "Facturación",
      "Supervisión fiscal",
      "Productos",
      "Proveedores",
      "Compras",
      "Empleados",
      "Clientes",
      "Reportes",
      "Configuracion",
      "Sucursales",
      "Transferencias de stock",
      "Auditoria",
      "Analiticas",
      "Marketplace",
    ];
    for (const nombre of modulos) {
      await expect(
        page.getByRole("checkbox", { name: nombre, exact: true }),
      ).toBeVisible();
    }
    await expect(page.locator("tbody input[type='checkbox']")).toHaveCount(
      modulos.length,
    );
    // Nada de proveedor (el módulo "Proveedores" es el de la tienda)
    await expect(
      page.getByRole("checkbox", { name: "Proveedor", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText(/perfil comercial|portal de proveedor/i)).toHaveCount(0);
    // "Vínculos comerciales" es solo de proveedores (SPEC-PROV-003)
    await expect(
      page.getByRole("checkbox", { name: "Vínculos comerciales", exact: true }),
    ).toHaveCount(0);
  });

  test("10.3 y 10.4 crear un rol con permisos → aparece en la tabla", async ({
    e2ePage: page,
  }) => {
    await page.goto("/empleados/roles/nuevo");
    await page.getByPlaceholder("Ej: Supervisor de turno").fill(ROL);
    await page.getByRole("checkbox", { name: "Productos" }).check();
    await page.getByRole("checkbox", { name: "Clientes" }).check();
    await guardarYEsperar(page, "Crear rol", "/api/roles", "POST");
    await buscarRol(page);
    await expect(fila(page, ROL)).toContainText("6 permisos");
  });

  test("10.5 editar el rol: agregar un permiso", async ({ e2ePage: page }) => {
    await buscarRol(page);
    await fila(page, ROL).getByRole("button", { name: "Editar" }).click();
    await page.waitForURL(/\/empleados\/roles\/\d+/, { timeout: 20000 });
    const ventas = page.getByRole("checkbox", { name: "Ventas" });
    await expect(page.getByRole("checkbox", { name: "Productos" })).toBeChecked({
      timeout: 20000,
    });
    await ventas.check();
    await guardarYEsperar(page, "Guardar cambios", "/api/roles", "PATCH");
    await buscarRol(page);
    await expect(fila(page, ROL)).toContainText("9 permisos");
  });

  test("10.7 la lista de empleados muestra al administrador", async ({
    e2ePage: page,
  }) => {
    await page.goto("/empleados");
    await expect(fila(page, "admin_e2e")).toBeVisible({ timeout: 30000 });
  });

  test("10.8, 10.11, 10.9 y 10.10 crear un empleado con el rol", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/empleados/new");
    await expect(page.getByPlaceholder("Ingrese el nombre", { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await page.waitForLoadState("networkidle");
    const guardar = page.getByRole("button", { name: "Guardar" });

    await page.getByPlaceholder("Ingrese el nombre", { exact: true }).fill(EMPLEADO.nombre);
    await page.getByPlaceholder("Ingrese el apellido").fill(EMPLEADO.apellido);
    await page.getByPlaceholder("Ingrese la dirección").fill("Calle Test 123");
    await elegirPrimera(page, "Seleccione una provincia");
    await elegirPrimera(page, "Seleccione un departamento");
    await elegirPrimera(page, "Seleccione una localidad");
    await page.getByPlaceholder("Mínimo 8 caracteres").fill(EMPLEADO.password);
    await expect(guardar).toBeDisabled(); // 10.11 falta el usuario
    await page
      .getByPlaceholder("Ingrese el nombre de usuario")
      .fill(EMPLEADO.usuario);

    // Rol: el creado en esta corrida
    await page
      .locator("[aria-haspopup='listbox']")
      .filter({ hasText: "Seleccione un rol" })
      .first()
      .click();
    // El desplegable queda cerca del borde: se elige sin esperar animación
    const opcionRol = page.locator('[role="option"]').filter({ hasText: ROL }).first();
    await opcionRol.waitFor({ state: "attached", timeout: 15000 });
    await opcionRol.click({ force: true });
    await expect(
      page.locator("[aria-haspopup='listbox']").filter({ hasText: ROL }),
    ).toHaveCount(1);
    await elegirPrimera(page, "Seleccione las sucursales");
    await page.keyboard.press("Escape");

    await expect(guardar).toBeEnabled();
    await guardarYEsperar(page, "Guardar", "/api/empleados", "POST");

    await buscarEmpleado(page);
    await expect(fila(page, EMPLEADO.usuario)).toContainText(ROL);
  });

  test("10.12 cambiar la contraseña del empleado", async ({ e2ePage: page }) => {
    await buscarEmpleado(page);
    await fila(page, EMPLEADO.usuario)
      .getByRole("button", { name: "Cambiar contraseña" })
      .click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Nueva Contraseña").fill(EMPLEADO.passwordNueva);
    await modal.getByLabel("Confirmar Contraseña").fill(EMPLEADO.passwordNueva);
    await modal.getByRole("button").filter({ hasText: /Guardar|Cambiar|Actualizar/ }).first().click();
    await expect(
      page.getByText("Contraseña actualizada correctamente").first(),
    ).toBeVisible({ timeout: 20000 });
  });

  test("10.13 y 10.14 la auditoría registra el rol creado", async ({
    e2ePage: page,
  }) => {
    await buscar(
      page,
      "/empleados/auditoria",
      "/api/auditoria-empleados",
      "Buscar por usuario, acción o IP...",
      "admin_e2e",
    );
    await expect(page.getByRole("row").nth(1)).toBeVisible({ timeout: 20000 });
    await expect(
      page.getByRole("row").filter({ hasText: ROL }).first(),
    ).toBeVisible();
  });

  test("10.15 eliminar el empleado", async ({ e2ePage: page }) => {
    await buscarEmpleado(page);
    await fila(page, EMPLEADO.usuario)
      .getByRole("button", { name: `Eliminar ${nombreEmpleado}` })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar" }).click();
    await expect(
      page.getByText("Registro eliminado correctamente").first(),
    ).toBeVisible({ timeout: 20000 });
    await buscarEmpleado(page);
    await expect(page.getByRole("row").filter({ hasText: EMPLEADO.usuario })).toHaveCount(0);
  });

  test("10.16 eliminar el rol (ya sin usuarios)", async ({ e2ePage: page }) => {
    await buscarRol(page);
    await fila(page, ROL).getByRole("button", { name: "Eliminar" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Eliminar" }).click();
    await expect(
      page.getByText("Registro eliminado correctamente").first(),
    ).toBeVisible({ timeout: 20000 });
    await buscarRol(page);
    await expect(page.getByRole("row").filter({ hasText: ROL })).toHaveCount(0);
  });

  test("limpieza: roles de prueba de corridas anteriores", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await buscar(
      page,
      "/empleados/roles",
      "/api/roles",
      "Buscar rol por nombre",
      "Rol Test E2E",
    );
    for (let i = 0; i < 10; i++) {
      const borrar = page
        .getByRole("row")
        .filter({ hasText: "Rol Test E2E" })
        .getByRole("button", { name: "Eliminar" })
        .and(page.locator(":enabled"))
        .first();
      if (!(await borrar.count())) break;
      await borrar.click();
      await page.getByRole("dialog").getByRole("button", { name: "Eliminar" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 20000 });
      await page.waitForTimeout(800);
    }
  });
});
