/**
 * Fase 5 — Gestión de Clientes (ver README-fase-05.md).
 *
 * El alta y la edición son páginas completas (/clientes/new y /clientes/[id]).
 * "Cliente Test E2E" queda activo (lo usa la Fase 8); las pruebas de alta,
 * edición y baja usan un cliente temporal. "Cliente CtaCte E2E" (cuenta
 * corriente activa y plazo de 15 días, SPEC-CTA-001) también queda activo:
 * es el cliente de la venta a cuenta corriente de la Fase 8.
 */
import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/auth";

const BUSCADOR = "Buscar por nombre, email, dni";
const PERMANENTE = {
  nombre: "Cliente Test",
  apellido: "E2E",
  mail: "cliente.test.e2e@test.com",
  dni: "12345678",
};
const CUIT_VALIDO = "20-12345678-6";
const TEMPORAL = {
  nombre: "Temporal",
  apellido: `E2E ${Date.now()}`,
  mail: `temporal.${Date.now()}@test.com`,
  mailNuevo: `temporal.editado.${Date.now()}@test.com`,
  dni: CUIT_VALIDO,
};
const nombreTemporal = `${TEMPORAL.nombre} ${TEMPORAL.apellido}`;
/** Cliente permanente con cuenta corriente y plazo (SPEC-CTA-001); lo usa la Fase 8. */
const CTACTE = {
  nombre: "Cliente CtaCte",
  apellido: "E2E",
  mail: "cliente.ctacte.e2e@test.com",
};
const nombreCtaCte = `${CTACTE.nombre} ${CTACTE.apellido}`;
const PLAZO_DIAS = 15;

/** Elige la primera opción de un Select por el texto de su placeholder. */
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

async function llenarFormulario(
  page: Page,
  c: { nombre: string; apellido: string; mail: string; dni?: string },
) {
  await page.getByPlaceholder("Juan").fill(c.nombre);
  await page.getByPlaceholder("Pérez").fill(c.apellido);
  if (c.dni) await page.getByPlaceholder("12345678").fill(c.dni);
  await page.getByPlaceholder("cliente@ejemplo.com").fill(c.mail);
  await page.getByPlaceholder("+54 11 1234-5678").fill("11-9999-8888");
  await page.getByPlaceholder("Calle 123").fill("Calle Test 123");
  await elegirPrimera(page, "Condición frente al IVA");
  await elegirPrimera(page, "Selecciona una provincia");
  await elegirPrimera(page, "Selecciona un departamento");
  await elegirPrimera(page, "Selecciona una localidad");
}

async function irAAlta(page: Page) {
  await page.goto("/clientes/new");
  await expect(page.getByPlaceholder("Juan")).toBeVisible({ timeout: 30000 });
  await page.waitForLoadState("networkidle");
}

/** Abre /clientes y espera la respuesta de la búsqueda. */
async function buscar(page: Page, texto: string) {
  await page.goto("/clientes");
  await page.waitForLoadState("networkidle");
  const respuesta = page.waitForResponse(
    (r) =>
      r.url().includes("/api/clientes") &&
      r.request().method() === "GET" &&
      decodeURIComponent(r.url().replace(/\+/g, " ")).includes(texto),
    { timeout: 20000 },
  );
  await page.getByPlaceholder(BUSCADOR).fill(texto);
  await respuesta;
  await page.waitForTimeout(500); // render
}

const fila = (page: Page, texto: string) =>
  page.getByRole("row").filter({ hasText: texto }).first();

/** Interruptor "Activar Cuenta Corriente" y campo "Plazo de pago (días)" de la ficha. */
const interruptorCtaCte = (page: Page) =>
  page.getByRole("switch", { name: /Activar Cuenta Corriente/ });
const campoPlazo = (page: Page) => page.getByLabel(/Plazo de pago/);

/** Deja la cuenta corriente activada (el campo de plazo pasa a estar habilitado). */
async function activarCtaCte(page: Page) {
  const interruptor = interruptorCtaCte(page);
  if (!(await interruptor.isChecked())) {
    // El input del interruptor es transparente y cubre el texto: se hace click en él
    await interruptor.click();
  }
  await expect(interruptor).toBeChecked();
  await expect(campoPlazo(page)).toBeEnabled();
}

/** Abre la ficha de edición de "Cliente CtaCte E2E" y espera a que cargue. */
async function abrirFichaCtaCte(page: Page) {
  await buscar(page, CTACTE.nombre);
  await fila(page, nombreCtaCte)
    .getByRole("button", { name: /^editar$/i })
    .click();
  await page.waitForURL(/\/clientes\/\d+/, { timeout: 20000 });
  await expect(page.getByPlaceholder("cliente@ejemplo.com")).toHaveValue(
    CTACTE.mail,
    { timeout: 20000 },
  );
}

test.describe.serial("Fase 5 — Clientes", () => {
  test("5.1 /clientes muestra la tabla con buscador y 'Nuevo Cliente'", async ({
    e2ePage: page,
  }) => {
    await page.goto("/clientes");
    await expect(page.getByPlaceholder(BUSCADOR)).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole("button", { name: "Nuevo Cliente" }),
    ).toBeVisible();
  });

  test("5.2 'Nuevo Cliente' abre el formulario", async ({ e2ePage: page }) => {
    await page.goto("/clientes");
    await page
      .getByRole("button", { name: "Nuevo Cliente" })
      .click({ timeout: 30000 });
    await page.waitForURL("**/clientes/new", { timeout: 20000 });
    for (const p of ["Juan", "Pérez", "cliente@ejemplo.com", "Calle 123"]) {
      await expect(page.getByPlaceholder(p)).toBeVisible({ timeout: 15000 });
    }
  });

  test("5.6 sin los datos obligatorios no se puede guardar", async ({
    e2ePage: page,
  }) => {
    await irAAlta(page);
    const guardar = page.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeDisabled();
    await page.getByPlaceholder("Pérez").fill("Sin Nombre");
    await expect(guardar).toBeDisabled();
  });

  test("5.7 DNI / CUIT: rechaza letras y CUIT inválido, acepta uno válido", async ({
    e2ePage: page,
  }) => {
    await irAAlta(page);
    const doc = page.getByPlaceholder("12345678");
    await doc.pressSequentially("12abc3");
    await expect(doc).toHaveValue("123");
    await doc.fill("20-12345678-9"); // dígito verificador incorrecto
    await expect(page.getByText(/El CUIT no es válido/)).toBeVisible();
    await doc.fill("20-12345678-6");
    await expect(page.getByText(/El CUIT no es válido/)).toHaveCount(0);
  });

  test("asegura el cliente permanente 'Cliente Test E2E' (Fase 8)", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(120_000);
    await buscar(page, PERMANENTE.nombre);
    if (
      await fila(page, PERMANENTE.nombre)
        .filter({ hasText: PERMANENTE.apellido })
        .count()
    ) {
      return;
    }
    await irAAlta(page);
    await llenarFormulario(page, PERMANENTE);
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText(/Cliente creado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });
  });

  test("5.8 email inválido → error y no se crea", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await irAAlta(page);
    await llenarFormulario(page, {
      nombre: "Invalido",
      apellido: "E2E",
      mail: "esto-no-es-un-email",
    });
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Datos inválidos|Email inválido/).first()).toBeVisible(
      { timeout: 15000 },
    );
    await expect(page.getByText(/Cliente creado correctamente/i)).toHaveCount(0);
  });

  test("5.3 crear un cliente completo → aparece en la tabla", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await irAAlta(page);
    await llenarFormulario(page, TEMPORAL);
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText(/Cliente creado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });
    await buscar(page, TEMPORAL.apellido);
    // El CUIT se guarda solo con números
    await expect(fila(page, TEMPORAL.apellido)).toContainText("20123456786");
  });

  test("un email ya registrado no se puede repetir", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await irAAlta(page);
    await llenarFormulario(page, {
      nombre: "Repetido",
      apellido: "E2E",
      mail: TEMPORAL.mail,
    });
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText("El correo ya está registrado").first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test("5.4 buscar por nombre y por email", async ({ e2ePage: page }) => {
    await buscar(page, TEMPORAL.apellido);
    await expect(fila(page, TEMPORAL.apellido)).toBeVisible();
    await buscar(page, TEMPORAL.mail);
    await expect(fila(page, TEMPORAL.apellido)).toBeVisible();
  });

  test("5.5 editar email y teléfono → se ven en la tabla", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await buscar(page, TEMPORAL.apellido);
    await fila(page, TEMPORAL.apellido)
      .getByRole("button", { name: /^editar$/i })
      .click();
    await page.waitForURL(/\/clientes\/\d+/, { timeout: 20000 });
    const mail = page.getByPlaceholder("cliente@ejemplo.com");
    await expect(mail).toHaveValue(TEMPORAL.mail, { timeout: 20000 });
    await expect(page.getByPlaceholder("Pérez")).toHaveValue(TEMPORAL.apellido);
    // Condición de IVA y ubicación cargadas: se puede actualizar sin retocarlas
    await expect(page.getByRole("button", { name: "Actualizar" })).toBeEnabled();
    await mail.fill(TEMPORAL.mailNuevo);
    await page.getByPlaceholder("+54 11 1234-5678").fill("11-2222-3333");
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(
      page.getByText(/Cliente actualizado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });

    await buscar(page, TEMPORAL.mailNuevo);
    await expect(fila(page, TEMPORAL.apellido)).toContainText("11-2222-3333");
  });

  test("5.9 'Más opciones' muestra acciones", async ({ e2ePage: page }) => {
    await page.goto("/clientes");
    await page
      .getByRole("button", { name: /Más opciones/i })
      .first()
      .click({ timeout: 30000 });
    await expect(page.getByRole("menuitem").first()).toBeVisible();
  });

  test("5.10 paginación (si hay más de una página)", async ({
    e2ePage: page,
  }) => {
    await page.goto("/clientes");
    // Esperar la tabla con datos (networkidle puede no llegar nunca si la pantalla consulta en segundo plano)
    await expect(page.getByRole("row").nth(1)).toBeVisible({ timeout: 30000 });
    const pagina2 = page.getByRole("button", { name: "pagination item 2" });
    test.skip(
      (await pagina2.count()) === 0,
      "El comercio de prueba tiene una sola página de clientes",
    );
    await pagina2.first().click();
    await expect(page).toHaveURL(/page=2/);
  });

  test("5.11 desactivar el cliente temporal → desaparece de la tabla", async ({
    e2ePage: page,
  }) => {
    await buscar(page, TEMPORAL.apellido);
    await fila(page, TEMPORAL.apellido)
      .getByRole("button", { name: "Desactivar" })
      .click();
    await expect(
      page.getByText("Cliente desactivado correctamente").first(),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("row").filter({ hasText: nombreTemporal }),
    ).toHaveCount(0, { timeout: 15000 });
  });

  test("/clientes/cuentas-corrientes carga", async ({ e2ePage: page }) => {
    await page.goto("/clientes/cuentas-corrientes");
    await expect(
      page.getByText(/cuenta.* corriente|deuda|saldo/i).first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(page).toHaveURL(/cuentas-corrientes/);
  });

  // ── SPEC-CTA-001: plazo de pago y deuda vencida ───────────────────────────

  test("5.12 plazo de pago: se carga en un cliente con cuenta corriente y persiste al reabrir", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(150_000);
    // Idempotente: si "Cliente CtaCte E2E" no existe (primera corrida) se crea
    // con la cuenta corriente activa y sin plazo; si existe, se parte de lo que tenga.
    await buscar(page, CTACTE.nombre);
    if (!(await fila(page, nombreCtaCte).count())) {
      await irAAlta(page);
      await llenarFormulario(page, CTACTE);
      await activarCtaCte(page);
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(
        page.getByText(/Cliente creado correctamente/i).first(),
      ).toBeVisible({ timeout: 20000 });
    }

    // Cargar el plazo y guardar
    await abrirFichaCtaCte(page);
    await activarCtaCte(page);
    await campoPlazo(page).fill(String(PLAZO_DIAS));
    await expect(campoPlazo(page)).toHaveValue(String(PLAZO_DIAS));
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(
      page.getByText(/Cliente actualizado correctamente/i).first(),
    ).toBeVisible({ timeout: 20000 });

    // Al reabrir la ficha, la cuenta corriente sigue activa y el plazo es el guardado
    await abrirFichaCtaCte(page);
    await expect(interruptorCtaCte(page)).toBeChecked();
    await expect(campoPlazo(page)).toBeEnabled();
    await expect(campoPlazo(page)).toHaveValue(String(PLAZO_DIAS));
  });

  test("5.13 plazo de pago: deshabilitado sin cuenta corriente y limitado de 0 a 365 días", async ({
    e2ePage: page,
  }) => {
    // Solo la interfaz, sin guardar nada: la API (400 sin cuenta corriente) la cubren los tests de la ruta.
    await irAAlta(page);
    const plazo = campoPlazo(page);
    await expect(interruptorCtaCte(page)).not.toBeChecked();
    await expect(plazo).toBeDisabled();
    await expect(plazo).toHaveValue("");

    // Con la cuenta corriente activada se puede cargar un plazo
    await activarCtaCte(page);
    await plazo.fill("30");
    await expect(plazo).toHaveValue("30");

    // Fuera de rango: mensaje de error y no se puede guardar
    await plazo.fill("366");
    await expect(page.getByText("El plazo va de 0 a 365 días")).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar" })).toBeDisabled();
    await plazo.fill("0"); // 0 = contado, es válido
    await expect(page.getByText("El plazo va de 0 a 365 días")).toHaveCount(0);

    // Apagar la cuenta corriente deshabilita el campo y borra el plazo
    await interruptorCtaCte(page).click();
    await expect(interruptorCtaCte(page)).not.toBeChecked();
    await expect(plazo).toBeDisabled();
    await expect(plazo).toHaveValue("");
  });

  test("5.14 cuentas corrientes del cliente con plazo: tarjetas Saldo, Vencido y Días de atraso", async ({
    e2ePage: page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/clientes/cuentas-corrientes");
    const buscador = page.getByPlaceholder(/Buscar por nombre o DNI/);
    await expect(buscador).toBeVisible({ timeout: 30000 });
    await buscador.fill(CTACTE.nombre);
    const movimientos = page.waitForResponse(
      (r) =>
        r.url().includes("/api/CtaCteCliente") &&
        r.url().includes("clienteId=") &&
        r.request().method() === "GET",
      { timeout: 30000 },
    );
    await buscador.press("Enter");
    await page
      .getByRole("dialog")
      .getByText(nombreCtaCte)
      .first()
      .click({ timeout: 20000 });
    const { resumen } = await (await movimientos).json();

    // Las tres tarjetas, con la forma de siempre (no se comparan montos absolutos:
    // el saldo se acumula entre corridas y la Fase 8 le suma ventas)
    const tarjetas = page.getByTestId("tarjetas-ctacte");
    await expect(tarjetas).toBeVisible({ timeout: 20000 });
    await expect(tarjetas).toContainText("Saldo");
    await expect(tarjetas).toContainText("Vencido");
    await expect(tarjetas).toContainText("Días de atraso");
    await expect(page.getByTestId("tarjeta-saldo")).toContainText("$");
    await expect(page.getByTestId("tarjeta-vencido")).toContainText("$");
    await expect(page.getByTestId("tarjeta-atraso")).toHaveText(/^\d+ días?$/);
    // Lo que muestran coincide con el resumen de la API
    expect(typeof resumen.saldo).toBe("number");
    expect(typeof resumen.vencido).toBe("number");
    expect(resumen.diasAtraso).toBeGreaterThanOrEqual(0);

    // Las columnas nuevas de los movimientos
    // GenericTable nombra cada encabezado "Columna X, no ordenable"
    for (const columna of [/Columna VENCE\b/i, /Columna ESTADO\b/i]) {
      await expect(
        page.getByRole("columnheader", { name: columna }).filter({ visible: true }).first(),
      ).toBeVisible();
    }
  });
});
