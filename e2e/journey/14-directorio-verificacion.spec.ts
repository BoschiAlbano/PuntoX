/**
 * Fase 14, segunda parte — SPEC-PROV-011: verificación, directorio y catálogo público
 * (14.41 en adelante). Corre DESPUÉS de `13-portal-proveedores.spec.ts`, que deja listos los
 * comercios E2E (onboarding y CUIT válidos) y los artículos "E2E Pub".
 *
 * El superadmin verifica al proveedor → el proveedor aparece en el directorio y hace pública una
 * publicación → la tienda, sin vínculo, lo encuentra sin ver precios ni cantidades y solicita ser
 * cliente → bloqueada, deja de verlo → da de baja un rubro con productos públicos moviéndolos.
 *
 * Es repetible. Al terminar el vínculo queda APROBADO y el proveedor, verificado y publicado.
 */
import { expect, type APIResponse, type BrowserContext, type Page } from "@playwright/test";
import { test, loginAsE2ETenant, loginAsE2EProveedor, credenciales } from "../fixtures/auth";
import { elegirOpcion } from "../fixtures/pagos";
import { E2E_PROVEEDOR, E2E_TENANT } from "../fixtures/e2e-tenant";

const PRODUCTO = "E2E Pub Galletitas";
const RUBRO_DESTINO = "Rubro E2E Directorio";

let contextos: BrowserContext[] = [];
let tienda: Page;
let proveedor: Page;
let admin: Page;
let proveedorId = 0;
let publicacionId = 0;
let rubroOriginal = { id: 0, nombre: "" };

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
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin/);
}

async function publicacion() {
  const { data } = await json<{ data: { id: number; quitada: boolean; articulo?: unknown }[] }>(
    await proveedor.request.get(
      `/api/portal-proveedor/publicaciones?q=${encodeURIComponent(PRODUCTO)}&limit=10&incluirQuitadas=true`,
    ),
  );
  expect(data.length, "la fase 14 tiene que haber publicado las galletitas").toBeGreaterThan(0);
  return data[0];
}

type Vinculo = { id: number; estado: string; proveedor?: { tenantId?: number; razonSocial?: string | null } };

async function vinculoDeLaTienda(): Promise<Vinculo | undefined> {
  const { data } = await json<{ data: Vinculo[] }>(
    await tienda.request.get("/api/marketplace/vinculos?limit=100"),
  );
  return data.find((v) => v.proveedor?.razonSocial === E2E_PROVEEDOR.razonSocial);
}

async function accionDelProveedor(accion: "APROBAR" | "BLOQUEAR" | "REACTIVAR") {
  const { data } = await json<{ data: { id: number; estado: string; tienda?: { razonSocial?: string | null; nombre?: string | null } }[] }>(
    await proveedor.request.get("/api/portal-proveedor/vinculos?limit=100"),
  );
  const origen = accion === "APROBAR" ? "PENDIENTE" : accion === "BLOQUEAR" ? "APROBADO" : "BLOQUEADO";
  const vinculo = data.find((v) => v.estado === origen);
  expect(vinculo, `un vínculo ${origen} para ${accion}`).toBeTruthy();
  // Aprobar exige decir qué cliente es: el ya asociado, el sugerido por CUIT o uno nuevo
  let cliente: { personaClienteId: number } | { crear: true } | undefined;
  if (accion === "APROBAR") {
    const detalle = await json<{ cliente: { id: number } | null; clientesSugeridos: { id: number }[] }>(
      await proveedor.request.get(`/api/portal-proveedor/vinculos?Id=${vinculo!.id}`),
    );
    const id = detalle.cliente?.id ?? detalle.clientesSugeridos[0]?.id;
    cliente = id ? { personaClienteId: id } : { crear: true };
  }
  await json(
    await proveedor.request.patch("/api/portal-proveedor/vinculos", {
      data: {
        id: vinculo!.id,
        accion,
        ...(cliente ? { cliente } : {}),
        ...(accion === "BLOQUEAR" ? { motivo: "Bloqueo de prueba E2E" } : {}),
      },
    }),
  );
}

async function enElDirectorio(): Promise<boolean> {
  const { data } = await json<{ data: { id: number }[] }>(
    await tienda.request.get("/api/marketplace/proveedores?q=Proveedor%20E2E"),
  );
  return data.some((p) => p.id === proveedorId);
}

async function rubros(q: string) {
  const { data } = await json<{ data: { Id: number; Descripcion: string; EstaEliminado: boolean }[] }>(
    await proveedor.request.get(`/api/rubros?q=${encodeURIComponent(q)}&limit=50`),
  );
  return data;
}

/** Da de baja un rubro desde la pantalla, moviendo todos sus productos a otro. */
async function bajaDeRubroMoviendo(origen: string, destinoId: number) {
  await proveedor.goto("/productos/rubros");
  await proveedor.getByRole("button", { name: `Desactivar ${origen}`, exact: true }).first().click({ timeout: 60000 });
  const modal = proveedor.getByRole("dialog").filter({ hasText: "producto" });
  await expect(modal).toBeVisible({ timeout: 30000 });
  await modal.getByRole("button", { name: "Mover todos…" }).click();
  await modal.getByRole("combobox", { name: "Rubro de destino" }).selectOption(String(destinoId));
  await expect(modal.getByTestId("resumen-baja")).toBeVisible();
  const respuesta = proveedor.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/portal-proveedor/rubros/baja",
  );
  await modal.getByRole("button", { name: "Confirmar baja del rubro" }).click();
  expect((await respuesta).status()).toBe(200);
}

test.describe.serial("Fase 14 — SPEC-PROV-011: verificación y directorio", () => {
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
  });

  test.afterAll(async () => {
    // La fase del portal parte de "sin plazo fuera de zona": se devuelve para poder repetir la suite
    await json(
      await proveedor.request.put("/api/portal-proveedor/reparto/configuracion", {
        data: { horarioCorte: null, diasPreparacion: 1, diasEntregaFueraZona: null, fechasSinReparto: [] },
      }),
    );
    for (const ctx of contextos) await ctx.close();
    contextos = [];
  });

  test("14.41 el proveedor completa su perfil y pide la verificación; el superadmin la aprueba", async () => {
    test.setTimeout(240_000);
    const { data: comercios } = await json<{ data: { Id?: number; id?: number; Nombre?: string; nombre?: string }[] }>(
      await admin.request.get(`/api/admin/tenants?q=${encodeURIComponent(E2E_PROVEEDOR.tenantName)}&tipo=PROVEEDOR`),
    );
    proveedorId = Number(comercios[0]?.Id ?? comercios[0]?.id);
    expect(proveedorId).toBeGreaterThan(0);

    // Lo que exige la verificación: descripción, logo, entrega y una publicación
    await json(
      await proveedor.request.patch("/api/portal-proveedor/perfil", {
        data: { descripcion: "Distribuidora de prueba E2E" },
      }),
    );
    // Teléfono en Configuración (sin reenviar la modalidad de caja ni la foto, como la fase 8)
    const leida = await json<{ configuracion: Record<string, unknown> }>(
      await proveedor.request.get("/api/configuracion"),
    );
    const { modalidadCajaPredeterminada, foto, ShowFoto, email, ...resto } = leida.configuracion;
    void modalidadCajaPredeterminada;
    void foto;
    void ShowFoto;
    await json(
      await proveedor.request.put("/api/configuracion", {
        data: { ...resto, email: email || null, telefono: "3794000000" },
      }),
    );
    await json(
      await proveedor.request.put("/api/configuracion/branding", {
        multipart: {
          logo: {
            name: "logo.png",
            mimeType: "image/png",
            buffer: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
              "base64",
            ),
          },
        },
      }),
    );
    await json(
      await proveedor.request.put("/api/portal-proveedor/reparto/configuracion", {
        data: { horarioCorte: null, diasPreparacion: 1, diasEntregaFueraZona: 3, fechasSinReparto: [] },
      }),
    );

    const pub = await publicacion();
    publicacionId = pub.id;
    if (pub.quitada) await json(await proveedor.request.delete(`/api/portal-proveedor/publicaciones?Id=${pub.id}`));
    await json(
      await proveedor.request.patch("/api/portal-proveedor/publicaciones", {
        data: { id: publicacionId, visibilidad: "SOLO_CLIENTES" },
      }),
    );

    // Repetible: si quedó verificado de una corrida anterior, se le quita para recorrer todo el flujo
    const estadoVerificacion = async () =>
      (
        await json<{ perfil: { estadoVerificacion: string } }>(
          await proveedor.request.get("/api/portal-proveedor/perfil"),
        )
      ).perfil.estadoVerificacion;
    if ((await estadoVerificacion()) === "VERIFICADO") {
      await json(
        await admin.request.patch(`/api/admin/tenants/${proveedorId}/verificacion`, {
          data: { accion: "QUITAR", observacion: "Reinicio de la prueba E2E" },
        }),
      );
    }
    if ((await estadoVerificacion()) !== "PENDIENTE") {
      await json(await proveedor.request.post("/api/portal-proveedor/perfil/verificacion"));
    }
    await admin.goto(`/admin/tenants/${proveedorId}`);
    await admin.getByRole("button", { name: "Verificar", exact: true }).click({ timeout: 60000 });
    const confirmar = admin.getByRole("dialog").getByRole("button", { name: "Confirmar", exact: true });
    const respuesta = admin.waitForResponse(
      (r) => r.request().method() === "PATCH" && r.url().includes("/verificacion"),
    );
    await confirmar.click();
    expect((await respuesta).status()).toBe(200);
    await proveedor.goto("/portal-proveedor/perfil");
    await expect(proveedor.getByText("Directorio y verificación")).toBeVisible({ timeout: 60000 });
  });

  test("14.42 el proveedor aparece en el directorio, categoriza el rubro y publica para todos", async () => {
    test.setTimeout(180_000);
    await json(
      await proveedor.request.patch("/api/portal-proveedor/perfil", {
        data: { mostrarEnDirectorio: true, preciosPublicos: "OCULTOS" },
      }),
    );

    type Categorias = {
      rubros: { rubroId: number; nombre: string; categoria: { id: number } | null }[];
      categorias: { id: number; nombre: string }[];
    };
    const leer = async () => json<Categorias>(await proveedor.request.get("/api/portal-proveedor/categorias"));

    if (!(await rubros(RUBRO_DESTINO)).some((r) => r.Descripcion === RUBRO_DESTINO)) {
      await json(await proveedor.request.post("/api/rubros", { data: { Descripcion: RUBRO_DESTINO } }));
    }
    const { rubros: lista, categorias } = await leer();
    const almacen = categorias.find((c) => c.nombre === "Almacén")!;
    const conArticulo = lista.find((r) => r.nombre === "Rubro E2E Pub")!;
    rubroOriginal = { id: conArticulo.rubroId, nombre: conArticulo.nombre };
    const destino = lista.find((r) => r.nombre === RUBRO_DESTINO)!;
    await json(
      await proveedor.request.put("/api/portal-proveedor/categorias", {
        data: {
          asignaciones: [conArticulo, destino].map((r) => ({ rubroId: r.rubroId, categoriaId: almacen.id })),
        },
      }),
    );

    await proveedor.goto("/portal-proveedor/categorias");
    await expect(proveedor.getByRole("heading", { name: "Categorías del Marketplace" })).toBeVisible({
      timeout: 60000,
    });
    await json(
      await proveedor.request.patch("/api/portal-proveedor/publicaciones", {
        data: { id: publicacionId, visibilidad: "PUBLICA" },
      }),
    );
  });

  test("14.43 la tienda sin vínculo lo encuentra, no ve precios ni cantidades y solicita ser cliente", async () => {
    test.setTimeout(240_000);
    const actual = await vinculoDeLaTienda();
    if (actual && ["PENDIENTE", "APROBADO", "SUSPENDIDO"].includes(actual.estado)) {
      await json(
        await tienda.request.patch("/api/marketplace/vinculos", { data: { id: actual.id, accion: "CANCELAR" } }),
      );
    }

    await tienda.goto("/compras/marketplace/proveedores?tab=explorar");
    await expect(tienda.getByTestId(`proveedor-${proveedorId}`)).toBeVisible({ timeout: 60000 });

    const catalogo = await json<{ data: Record<string, unknown>[] }>(
      await tienda.request.get(`/api/marketplace/productos?q=${encodeURIComponent(PRODUCTO)}`),
    );
    expect(catalogo.data).toHaveLength(1);
    expect(catalogo.data[0].relacion).toBe("NO_CLIENTE");
    expect(Object.keys(catalogo.data[0].stock as object).sort()).toEqual(["texto", "tipo"]);
    expect(Object.keys(catalogo.data[0]).filter((k) => /^precio/i.test(k))).toEqual([]);

    await tienda.goto("/compras/marketplace/productos");
    await tienda.getByLabel("Buscar productos").fill(PRODUCTO);
    const tarjeta = tienda.getByTestId("tarjeta-producto-publico").filter({ hasText: PRODUCTO });
    await expect(tarjeta).toBeVisible({ timeout: 60000 });
    await expect(tarjeta.getByTestId("sin-precio")).toHaveText("Pedí ser cliente para ver precios");
    // La tarjeta lleva a la página del proveedor (D11), que lista sus productos públicos
    const solicitarDesdeTarjeta = tarjeta.getByRole("button", { name: /^Solicitar ser cliente de/ });
    await solicitarDesdeTarjeta.click();
    const paginaProveedor = new RegExp("/compras/marketplace/proveedores/\\d+\\?desde=catalogo$");
    await expect(tienda).toHaveURL(paginaProveedor, { timeout: 60000 });
    await expect(tienda.getByRole("heading", { name: "Productos públicos" })).toBeVisible({ timeout: 60000 });
    await expect(tarjeta).toBeVisible({ timeout: 60000 });
    await expect(tarjeta.getByTestId("sin-precio")).toHaveText("Pedí ser cliente para ver precios");
    await expect(tienda.getByRole("button", { name: /agregar|carrito/i })).toHaveCount(0);

    // Se puede volver al catálogo y entrar de nuevo
    await tienda.getByRole("button", { name: "Volver a Todos los productos" }).click();
    await expect(tienda).toHaveURL(/\/compras\/marketplace\/productos$/, { timeout: 60000 });
    await tienda.getByLabel("Buscar productos").fill(PRODUCTO);
    await solicitarDesdeTarjeta.click();
    await expect(tienda).toHaveURL(paginaProveedor, { timeout: 60000 });

    // En la página del proveedor, la tarjeta abre la solicitud
    await solicitarDesdeTarjeta.click();
    const envio = tienda.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/marketplace/vinculos",
    );
    await elegirOpcion(
      tienda,
      tienda.getByRole("dialog").locator("[aria-haspopup='listbox']").filter({ hasText: "Elegí la sucursal que recibe" }),
      "Casa Central",
    );
    await tienda.getByRole("dialog").getByRole("button", { name: "Enviar solicitud" }).click();
    expect((await envio).ok()).toBe(true);
    expect((await vinculoDeLaTienda())?.estado).toBe("PENDIENTE");
    await tienda.reload();
    await expect(tarjeta).toBeVisible({ timeout: 60000 });
    await expect(tienda.getByRole("button", { name: /Solicitar ser cliente/ })).toHaveCount(0);
  });

  test("14.44 bloqueada, la tienda deja de ver al proveedor; al reactivarla vuelve a ser cliente", async () => {
    test.setTimeout(180_000);
    await accionDelProveedor("APROBAR");
    await accionDelProveedor("BLOQUEAR");
    expect(await enElDirectorio()).toBe(false);
    const catalogo = await json<{ data: unknown[] }>(
      await tienda.request.get(`/api/marketplace/productos?q=${encodeURIComponent(PRODUCTO)}`),
    );
    expect(catalogo.data).toHaveLength(0);
    await accionDelProveedor("REACTIVAR");
    expect(await enElDirectorio()).toBe(true);
  });

  test("14.45 dar de baja un rubro con productos públicos obliga a resolverlos; movidos, la tienda los sigue viendo", async () => {
    test.setTimeout(300_000);
    const destino = (await rubros(RUBRO_DESTINO)).find((r) => r.Descripcion === RUBRO_DESTINO)!;
    await bajaDeRubroMoviendo(rubroOriginal.nombre, destino.Id);

    const ver = async () =>
      (
        await json<{ data: unknown[] }>(
          await tienda.request.get(`/api/marketplace/catalogo?q=${encodeURIComponent(PRODUCTO)}`),
        )
      ).data.length;
    expect(await ver()).toBe(1);

    // Se deja como estaba: se reactiva el rubro original y los productos vuelven
    await json(await proveedor.request.delete(`/api/rubros?Id=${rubroOriginal.id}`));
    await bajaDeRubroMoviendo(RUBRO_DESTINO, rubroOriginal.id);
    await json(await proveedor.request.delete(`/api/rubros?Id=${destino.Id}`));
    expect(await ver()).toBe(1);
  });

  test("14.46 la tienda E2E sigue siendo cliente del proveedor E2E al terminar", async () => {
    expect((await vinculoDeLaTienda())?.estado).toBe("APROBADO");
    expect(E2E_TENANT.tenantName).toBeTruthy();
  });
});
