/**
 * Fase 18 — SPEC-CALLE-001 a SPEC-CALLE-003: módulo de preventa (18.1 a 18.7), el preventista en la calle
 * (18.8 a 18.12), el repartidor con su rendición (18.13 a 18.15) y el preventista que entrega de su carga
 * (18.16 a 18.19). Usa solo el proveedor E2E, que crea la fase 14, y su artículo "E2E Pub Alfajor Triple".
 *
 * El proveedor prende el módulo → da acceso al depósito al preventista → crea una zona → le asigna tres
 * clientes → carga una ubicación → reordena la ruta de hoy → mira el panel → cambia los días de la zona →
 * apaga el módulo, que se oculta sin perder nada.
 *
 * El preventista, en un teléfono: inicia sesión y cae en su ruta → registra una visita lejos del cliente →
 * busca a uno fuera de ruta y le toma un pedido, que sigue al recargar → la administración lo ve en Pedidos y
 * en el panel → un cliente ajeno le da 404 → con el módulo apagado, la pantalla lo explica.
 *
 * El mismo empleado, ahora como repartidor: ve su carga con ese pedido ya facturado, sale, entrega y cobra →
 * carga un gasto y rinde → la cajera lo recibe con un faltante y la caja cuadra.
 *
 * Otra vez preventista: la oficina registra lo que se lleva → toma un pedido, lo entrega de su carga y lo
 * cobra → la caja lo factura sin poder cambiarlo → la oficina registra la vuelta con un faltante y la cajera
 * recibe lo cobrado.
 *
 * La ubicación del teléfono la pone la prueba: no depende del GPS ni de la cámara.
 *
 * No depende del servicio de mapas ni del buscador de direcciones: ninguna comprobación los mira.
 *
 * Es repetible el mismo día. Al terminar, aun si falla, borra sus zonas y clientes, bloquea al preventista y
 * deja el módulo como estaba. Si la corrida se mata, la preparación de la siguiente limpia los restos.
 * Un cliente con pedidos no se puede borrar: "Despensa Calle E2E" es permanente, sale de la cartera y sus
 * pedidos quedan rechazados o entregados. La caja del depósito se cierra solo si la abrió la fase.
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
const API_ENTREGAS = "/api/portal-proveedor/entregas";
const API_RENDICIONES = "/api/rendiciones";
/** Permanente: los gastos de la caja lo usan. */
const CONCEPTO = "Nafta E2E";
const CAMBIO = 1000;
const GASTO = 500;
const FALTANTE = 200;
const API_CARGAS = `${BASE}/cargas`;
/** Unidades que se lleva el preventista, y las que no aparecen al volver. */
const SALEN = 30;
const NO_VUELVEN = 2;
/** Autoventa: lo que lleva el vendedor y las unidades de cada venta. La segunda se deshace. */
const LLEVA_VENDEDOR = 10;
const VENTAS = [2, 1];
/** Permanente: solo tiene el permiso de vender desde el vehículo. */
const ROL_VENDEDOR = "Vendedor E2E";
/** Se borra al terminar: por eso se carga y se revisa, pero no se le vende. */
const CLIENTE_NUEVO = `${PREFIJO} Cliente nuevo`;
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
let depositoId = 0;
let personaId = 0;
let cajaAbiertaPorLaFase = false;
let stockOriginal: { id: number; stock: number } | null = null;
/** Lo que se cobró en la entrega. */
let cobrado = 0;
let permisosOriginales: { entregaEnCalle: boolean; preventistaCobra: boolean; autoventa: boolean } | null = null;
type Autoventa = { pedidoId: number; numeroTexto: string; total: number; remitoNumero: number };
const autoventas: Autoventa[] = [];
/** El pedido entregado en el momento, y sus unidades. */
let entregado = { id: 0, numeroTexto: "", unidades: 0 };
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
  personaId = empleado.personaId;
}

/** El rol que solo vende desde el vehículo; lo crea la primera corrida. */
async function rolVendedor(): Promise<number> {
  const buscarlo = async () =>
    (await leer<{ data: { Id: number; nombre: string }[] }>("/api/roles?limit=100")).data.find((r) => r.nombre === ROL_VENDEDOR);
  if (!(await buscarlo())) {
    await json(
      await page.request.post("/api/roles", {
        data: { nombre: ROL_VENDEDOR, permisos: ["page", "get", "set"].map((n) => `calle_autoventa:${n}`) },
      }),
    );
  }
  return (await buscarlo())!.Id;
}

/* ------------------------------ Reparto y caja ------------------------------ */

type CajaApi = {
  UsuarioAperturaId: number;
  MontoInicial: string | number;
  TotalEntradaEfectivo: string | number;
  TotalSalidaEfectivo: string | number;
};
type RendicionApi = {
  id: number;
  estado: string;
  persona: string;
  diferencia: number | null;
  esperado: { efectivo: number };
  cobros: { id: number; esperaFactura: boolean; lineas: { id: number; tipoPago: number }[] }[];
};

const enDeposito = () => ({ "x-sucursal-id": String(depositoId) });
const centavos = (n: number) => Math.round(n * 100);
const pesos = (n: number) =>
  n.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

async function leerCaja() {
  const { caja, sesion, desfases } = await leer<{
    caja: CajaApi | null;
    sesion: { esResponsable: boolean };
    desfases?: unknown[];
  }>(`/api/caja?soloAbierta=true&sucursalId=${depositoId}`);
  return caja && { ...caja, esResponsable: sesion.esResponsable, desfases };
}
const efectivoDe = (c: CajaApi) =>
  (centavos(Number(c.MontoInicial)) + centavos(Number(c.TotalEntradaEfectivo)) - centavos(Number(c.TotalSalidaEfectivo))) / 100;

/** Abre la caja del depósito si está cerrada. La rendición la recibe quien la abrió. */
async function asegurarCaja() {
  const caja = await leerCaja();
  if (caja) {
    expect(caja.esResponsable, "la caja del depósito la tiene abierta otra persona: cerrala").toBe(true);
    return;
  }
  await json(await page.request.post(`/api/caja?sucursalId=${depositoId}`, { data: { montoInicial: 5000 } }));
  cajaAbiertaPorLaFase = true;
}

/** Con lo esperado y sin motivo: si no cuadra, la API no la cierra. */
async function cerrarCaja() {
  const caja = cajaAbiertaPorLaFase && (await leerCaja());
  if (caja) {
    await json(
      await page.request.patch(`/api/caja?accion=cerrar&sucursalId=${depositoId}`, {
        data: { montoCierre: efectivoDe(caja) },
      }),
    );
  }
  cajaAbiertaPorLaFase = false;
}

const rendicionesDelRepartidor = async (estado: string) =>
  (
    await json<{ data: RendicionApi[] }>(
      await page.request.get(`${API_RENDICIONES}?estado=${estado}&limit=100`, { headers: enDeposito() }),
    )
  ).data.filter((r) => r.persona === NOMBRE_EMPLEADO);

/** Lo que dejó una corrida cortada: pedidos facturados sin entregar y plata sin recibir. */
async function soltarReparto() {
  if (!compradorId) return;
  const sinEntregar = async () =>
    (
      await leer<{ data: { id: number }[] }>(
        `${API_PEDIDOS}?clienteId=${compradorId}&estado=FACTURADO,EN_REPARTO,NO_ENTREGADO&limit=100`,
      )
    ).data.map((p) => p.id);
  const pedidos = await sinEntregar();
  let rendiciones = await rendicionesDelRepartidor("ABIERTA,ENTREGADA");
  if (pedidos.length + rendiciones.length === 0) return;
  await asegurarCaja();
  // Lo cobrado por un pedido que se va a rechazar quedaría a favor del cliente
  const enEspera = rendiciones.flatMap((r) => r.cobros).filter((c) => c.esperaFactura);
  for (const { id } of enEspera) {
    await json(
      await page.request.patch(`${API_RENDICIONES}/cobros/${id}`, {
        headers: enDeposito(),
        data: { accion: "ANULAR", motivo: "Prueba E2E" },
      }),
    );
  }
  if (enEspera.length > 0) rendiciones = await rendicionesDelRepartidor("ABIERTA,ENTREGADA");

  const { data: cargas } = await leer<{ data: { id: number; estado: string }[] }>(
    `${API_ENTREGAS}/cargas?estado=ARMADO,EN_CURSO&limit=100`,
  );
  for (const carga of cargas) {
    const { paradas } = await leer<{ paradas: { paradaId: number; pedido: { id: number }; resultado: string }[] }>(
      `${API_ENTREGAS}/cargas?Id=${carga.id}`,
    );
    for (const p of paradas.filter((x) => pedidos.includes(x.pedido.id) && x.resultado === "PENDIENTE")) {
      if (carga.estado === "ARMADO") {
        await json(
          await page.request.patch(`${API_ENTREGAS}/cargas`, { data: { id: carga.id, accion: "SALIR" } }),
        );
        carga.estado = "EN_CURSO";
      }
      await json(
        await page.request.patch(`${API_ENTREGAS}/paradas`, {
          data: { paradaId: p.paradaId, resultado: "NO_ENTREGADO", motivoNoEntrega: "OTRO", detalle: "Prueba E2E" },
        }),
      );
    }
  }
  for (const id of pedidos) {
    await json(
      await page.request.patch(API_PEDIDOS, {
        headers: enDeposito(),
        data: { id, accion: "ANULAR", motivo: "Prueba E2E" },
      }),
    );
  }
  for (const r of rendiciones) {
    await json(
      await page.request.patch(API_RENDICIONES, {
        data: {
          id: r.id,
          accion: "RECIBIR",
          efectivoRecibido: Math.max(r.esperado.efectivo, 0),
          efectivoEsperado: r.esperado.efectivo,
          medios: r.cobros
            .flatMap((c) => c.lineas)
            .filter((l) => l.tipoPago !== 1)
            .map((l) => ({ formaPagoId: l.id, confirmado: true })),
          ...(r.estado === "ABIERTA" && { motivoSinRendir: "Prueba E2E" }),
        },
      }),
    );
  }
  expect(await sinEntregar(), "pedidos de la fase sin entregar").toEqual([]);
}

type CargaApi = {
  id: number;
  estado: string;
  renglones: {
    articuloId: number;
    descripcion: string;
    salio: number;
    entregado: number;
    queda: number;
    vuelta: number | null;
    faltante: number;
  }[];
};
const cargasDelPreventista = async (id: number, estado: string) =>
  (await leer<{ data: CargaApi[] }>(`${API_CARGAS}?estado=${estado}&preventistaId=${id}&limit=100`)).data;

/** Lo que dejó una corrida cortada: deshace lo entregado sin facturar y devuelve toda la carga. */
async function soltarCarga() {
  const empleado = await buscarEmpleado();
  if (!empleado) return;
  for (const { id } of await cargasDelPreventista(empleado.usuarioId, "ABIERTA")) {
    const { pedidos } = await leer<{ pedidos: { id: number; sePuedeDeshacer: boolean }[] }>(`${API_CARGAS}?Id=${id}`);
    for (const p of pedidos.filter((x) => x.sePuedeDeshacer)) {
      await json(
        await page.request.patch(API_CARGAS, {
          headers: enDeposito(),
          data: { id, accion: "DESHACER_ENTREGA", pedidoId: p.id },
        }),
      );
    }
    const { renglones } = await leer<CargaApi>(`${API_CARGAS}?Id=${id}`);
    await json(
      await page.request.patch(API_CARGAS, {
        headers: enDeposito(),
        data: {
          id,
          accion: "VUELTA",
          renglones: renglones.map((r) => ({ articuloId: r.articuloId, cantidadVuelta: r.queda })),
        },
      }),
    );
  }
  expect(await cargasDelPreventista(empleado.usuarioId, "ABIERTA"), "cargas de la fase sin cerrar").toEqual([]);
}

type ArticuloPos = {
  Id: number;
  Codigo: number;
  Descripcion: string;
  Stock: number | string;
  /** Lo que se puede vender: sin lo reservado ni lo que está en la calle. */
  Disponible: number | string;
  PrecioCosto: number | string | null;
  Iva: { Porcentaje: number | string } | null;
};
async function leerArticulo() {
  const { data } = await json<{ data: ArticuloPos[] }>(
    await page.request.get(`/api/ventas/productos?q=${encodeURIComponent(ARTICULO)}&limit=5`, {
      headers: enDeposito(),
    }),
  );
  const articulo = data.find((a) => a.Descripcion === ARTICULO);
  expect(articulo, `falta el artículo ${ARTICULO}`).toBeTruthy();
  return articulo!;
}
const fijarStock = async (Id: number, Stock: number) =>
  json(await page.request.patch("/api/productos", { headers: enDeposito(), data: { Id, Stock } }));

/** Factura el pedido como el POS en modo pedido: a cuenta corriente, para cobrarlo al entregar. */
async function facturar(pedidoId: number): Promise<number> {
  const datos = await leer<{
    pedido: { facturable: boolean };
    renglones: { articuloId: number; cantidadPedida: number; precioUnitario: number }[];
  }>(`${API_PEDIDOS}?Id=${pedidoId}&paraVenta=true`);
  expect(datos.pedido.facturable, "el pedido tiene que estar para facturar").toBe(true);
  const articulo = await leerArticulo();
  stockOriginal ??= { id: articulo.Id, stock: Number(articulo.Stock) };
  const detalles = datos.renglones.map((r) => ({
    articuloId: r.articuloId,
    codigo: String(articulo.Codigo),
    descripcion: articulo.Descripcion,
    cantidad: r.cantidadPedida,
    precio: r.precioUnitario,
    iva: Number(articulo.Iva?.Porcentaje ?? 0),
    subtotal: centavos(r.precioUnitario * r.cantidadPedida) / 100,
    costo: Number(articulo.PrecioCosto ?? 0),
  }));
  const total = detalles.reduce((s, d) => s + centavos(d.subtotal), 0) / 100;
  await json(
    await page.request.post("/api/comprobantes", {
      headers: enDeposito(),
      data: {
        tipoComprobante: 2,
        clienteId: compradorId,
        detalles,
        formasPago: [{ tipoPago: 4, monto: total }],
        descuento: 0,
        fecha: new Date().toISOString(),
        pedidoB2BId: pedidoId,
      },
    }),
  );
  return total;
}

const saldoDelComprador = async () =>
  (await leer<{ resumen: { saldo: number } }>(`/api/CtaCteCliente?clienteId=${compradorId}`)).resumen.saldo;

/** Con saldo a favor no habría nada para cobrar: lo gasta en una venta a cuenta corriente de una unidad. */
async function gastarSaldo() {
  const aFavor = -(await saldoDelComprador());
  if (aFavor <= 0) return;
  await asegurarCaja();
  const { Id, Codigo, Descripcion, Stock, Iva, PrecioCosto } = await leerArticulo();
  const cuentaCorriente = async (ActivarCtaCte: boolean) =>
    json(await page.request.patch("/api/clientes", { data: { Id: compradorId, ActivarCtaCte } }));
  await cuentaCorriente(true);
  try {
    await json(
      await page.request.post("/api/comprobantes", {
        headers: enDeposito(),
        data: {
          tipoComprobante: 2,
          clienteId: compradorId,
          detalles: [
            {
              articuloId: Id, codigo: String(Codigo), descripcion: Descripcion, cantidad: 1, precio: aFavor,
              iva: Number(Iva?.Porcentaje ?? 0), subtotal: aFavor, costo: Number(PrecioCosto ?? 0),
            },
          ],
          formasPago: [{ tipoPago: 4, monto: aFavor }],
          descuento: 0,
          fecha: new Date().toISOString(),
        },
      }),
    );
  } finally {
    await cuentaCorriente(false);
  }
  await fijarStock(Id, Number(Stock));
  expect(await saldoDelComprador(), "el saldo del comprador").toBe(0);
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
async function alResponderElTelefono<T>(ruta: string, accion: () => Promise<unknown>, metodo = "POST"): Promise<T> {
  const [respuesta] = await Promise.all([
    telefono.waitForResponse(
      (r) => {
        const url = new URL(r.url());
        return r.request().method() === metodo && url.pathname === ruta && !url.searchParams.has("validar");
      },
      { timeout: 60000 },
    ),
    accion(),
  ]);
  expect(respuesta.status(), `${ruta}: ${await respuesta.text()}`).toBeLessThan(300);
  return (await respuesta.json()) as T;
}

/** Rinde en el teléfono lo que cobró, la cajera lo recibe y la caja cuadra. */
async function rendirYRecibir(total: number) {
  await telefono.goto("/calle/rendicion");
  await expect(telefono.getByRole("region", { name: "Tenés que entregar" })).toContainText(pesos(total), {
    timeout: 60000,
  });
  await telefono.getByRole("button", { name: "Rendir", exact: true }).click();
  const rendir = telefono.getByRole("dialog");
  await rendir.getByRole("textbox", { name: /Efectivo que contaste/ }).fill(total.toFixed(2).replace(".", ","));
  await alResponderElTelefono(
    "/api/calle/rendicion",
    () => rendir.getByRole("button", { name: /^Rendir/ }).click(),
    "PATCH",
  );
  const recibir = page.getByRole("dialog");
  const caja = efectivoDe((await leerCaja())!);
  await page.goto("/caja/rendiciones");
  await page
    .getByRole("button", { name: `Recibir la rendición de ${NOMBRE_EMPLEADO}` })
    .click({ timeout: 60000 });
  await recibir.getByRole("textbox", { name: /Efectivo que contaste/ }).fill(total.toFixed(2).replace(".", ","));
  await alResponder("PATCH", API_RENDICIONES, () => recibir.getByRole("button", { name: "Recibir en mi caja" }).click());
  await expect(recibir).toBeHidden({ timeout: 30000 });
  const final = (await leerCaja())!;
  expect(efectivoDe(final)).toBeCloseTo(caja + total, 2);
  expect(final.desfases).toEqual([]);
  await cerrarCaja();
}

/* ------------------------------ La fase ------------------------------ */

test.describe.serial("Fase 18 — SPEC-CALLE-001 a 004: módulo de preventa, calle, rendición, entrega en el momento y autoventa", () => {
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
      await paso("carga del preventista", soltarCarga);
      await paso("entregas y rendiciones", soltarReparto);
      await paso("pedidos y cartera del comprador", soltarComprador);
      await paso("caja", cerrarCaja);
      if (stockOriginal) {
        const { id, stock } = stockOriginal;
        await paso("stock como estaba", () => fijarStock(id, stock));
      }
      await paso("clientes", borrarClientes);
      await paso("zonas", borrarZonas);
      if (permisosOriginales) {
        const data = permisosOriginales;
        await paso("entrega y cobro del preventista como estaban", async () =>
          json(await page.request.patch(API_PERFIL, { data })),
        );
      }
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
    const { perfil } = await leer<{ perfil: { aceptaContraEntrega: boolean; depositoPedidosId: number } }>(API_PERFIL);
    depositoId = perfil.depositoPedidosId;
    await soltarCarga();
    await soltarReparto();
    await soltarComprador();
    await gastarSaldo();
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
    // Si ya cobró en otra corrida del día, tiene además su fila en "Cobros en la calle"
    const fila = page.getByRole("row", { name: new RegExp(NOMBRE_EMPLEADO) }).filter({ hasText: "1 de 3" });
    await expect(fila).toHaveCount(1, { timeout: 30000 });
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

  test("18.13 el repartidor ve su carga en el teléfono, sale, entrega y cobra en efectivo", async () => {
    test.setTimeout(300_000);
    await asegurarCaja();
    const rol = (await rolesDelModulo()).find((r) => r.nombre.startsWith("Repartidor"));
    expect(rol, "prender el módulo crea el rol Repartidor").toBeTruthy();
    await json(
      await page.request.put("/api/empleados", { data: { personaId, rolId: rol!.Id, sucursalId: [depositoId] } }),
    );
    const [pedido] = await pedidosDelComprador();
    if (pedido.estado === "EN_REVISION") {
      await json(await page.request.patch(API_PEDIDOS, { data: { id: pedido.id, accion: "ACEPTAR" } }));
    }
    cobrado = await facturar(pedido.id);
    const carga = await json<{ id: number }>(
      await page.request.post(`${API_ENTREGAS}/cargas`, {
        data: { pedidoIds: [pedido.id], fecha: HOY, vehiculo: `${PREFIJO} Kangoo` },
      }),
    );
    // Se armó sin chofer: se elige al repartidor de la lista
    await page.goto(`/portal-proveedor/entregas/cargas/${carga.id}`);
    await page.getByRole("button", { name: "Elegir chofer" }).click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await elegirOpcion(page, modal.getByRole("button", { name: /Chofer/ }), NOMBRE_EMPLEADO);
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/16-chofer-computadora.png` });
    await alResponder("PATCH", `${API_ENTREGAS}/cargas`, () => modal.getByRole("button", { name: "Guardar" }).click());
    await expect(page.getByRole("button", { name: "Cambiar chofer" })).toBeVisible({ timeout: 30000 });

    // Se lleva cambio de la caja: después lo tiene que devolver
    await page.goto("/caja");
    await page.getByRole("button", { name: "Dar cambio" }).click({ timeout: 60000 });
    await elegirOpcion(page, modal.getByRole("button", { name: /A quién/ }), NOMBRE_EMPLEADO);
    await modal.getByRole("textbox", { name: /Monto/ }).fill(String(CAMBIO));
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/16-cambio-computadora.png` });
    await alResponder("POST", `${API_RENDICIONES}/cambio`, () =>
      modal.getByRole("button", { name: `Dar $${pesos(CAMBIO)}` }).click(),
    );

    await entrarComoPreventista();
    await telefono.waitForURL((url) => url.pathname === "/calle/cargas", { timeout: 60000 });
    await expect(telefono.getByText("Total para cargar (1 artículo)")).toBeVisible({ timeout: 60000 });
    // Un repartidor no tiene ruta ni cartera
    await expect(telefono.getByRole("link", { name: "Ruta", exact: true })).toHaveCount(0);
    await capturarTelefono("16-carga");
    await telefono.getByRole("button", { name: "Salí", exact: true }).click();
    await telefono.getByRole("button", { name: "Sí, salí" }).click();
    await expect(telefono.getByRole("link", { name: "Ver mi rendición" })).toBeVisible({ timeout: 60000 });

    const parada = telefono.getByRole("list", { name: "Paradas" }).getByRole("link", { name: new RegExp(COMPRADOR) });
    const id = (await parada.getAttribute("href"))!.split("/").pop();
    await parada.click();
    await telefono.getByRole("radio", { name: "Entregado completo" }).click({ timeout: 60000 });
    // El efectivo viene sugerido con lo que debe
    await expect(telefono.getByTestId("total-cobro")).toContainText(pesos(cobrado), { timeout: 30000 });
    await capturarTelefono("17-parada");
    const hecho = await alResponderElTelefono<{ estadoPedido: string; cobro: { aplicado: number; excedente: number } }>(
      `/api/calle/paradas/${id}`,
      () => telefono.getByRole("button", { name: "Confirmar entrega" }).click(),
      "PATCH",
    );
    expect(hecho).toMatchObject({ estadoPedido: "ENTREGADO", cobro: { aplicado: cobrado, excedente: 0 } });
    await expect(telefono.getByText("Parada marcada")).toBeVisible({ timeout: 30000 });
    await expect(telefono.getByText("Era la última: la carga quedó cerrada.")).toBeVisible();
    await capturarTelefono("18-entregada");
  });

  test("18.14 carga un gasto y rinde lo que tiene; la caja todavía no recibió nada", async () => {
    test.setTimeout(240_000);
    const { conceptosGasto } = await leer<{ conceptosGasto: { Descripcion: string }[] }>("/api/conceptos-gastos");
    if (!conceptosGasto.some((c) => c.Descripcion === CONCEPTO)) {
      await json(
        await page.request.post("/api/conceptos-gastos", { data: { Descripcion: CONCEPTO, EstaEliminado: false } }),
      );
    }
    const antes = efectivoDe((await leerCaja())!);
    await telefono.goto("/calle/gasto");
    await telefono.getByRole("radio", { name: CONCEPTO }).click({ timeout: 60000 });
    await telefono.getByRole("textbox", { name: /Monto/ }).fill(String(GASTO));
    await capturarTelefono("19-gasto");
    await alResponderElTelefono("/api/calle/gastos", () =>
      telefono.getByRole("button", { name: "Guardar gasto" }).click(),
    );

    await telefono.waitForURL((url) => url.pathname === "/calle/rendicion", { timeout: 60000 });
    const tiene = cobrado + CAMBIO - GASTO;
    await expect(telefono.getByText(CONCEPTO)).toBeVisible({ timeout: 60000 });
    await expect(telefono.getByRole("region", { name: "Tenés que entregar" })).toContainText(pesos(tiene));
    await capturarTelefono("20-rendicion");
    await telefono.getByRole("button", { name: "Rendir", exact: true }).click();
    const modal = telefono.getByRole("dialog");
    await modal.getByRole("textbox", { name: /Efectivo que contaste/ }).fill(tiene.toFixed(2).replace(".", ","));
    await alResponderElTelefono("/api/calle/rendicion", () => modal.getByRole("button", { name: /^Rendir/ }).click(), "PATCH");
    await expect(telefono.getByText(/La caja todavía no la recibió/)).toBeVisible({ timeout: 60000 });
    await capturarTelefono("21-entregada");
    expect(efectivoDe((await leerCaja())!)).toBe(antes);
  });

  test("18.15 la cajera la recibe con un faltante, y la caja cuadra", async () => {
    test.setTimeout(240_000);
    const [rendicion] = await rendicionesDelRepartidor("ENTREGADA");
    const esperado = cobrado + CAMBIO - GASTO;
    expect(rendicion.esperado.efectivo).toBeCloseTo(esperado, 2);
    const antes = efectivoDe((await leerCaja())!);

    // Al cerrar la caja avisa que falta recibirla, sin impedirlo (PQ5)
    await page.goto("/caja");
    await page.getByRole("button", { name: "Cerrar Caja", exact: true }).click({ timeout: 60000 });
    await expect(page.getByRole("dialog").getByRole("note")).toContainText(`${NOMBRE_EMPLEADO} entregó`, {
      timeout: 30000,
    });
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/21-cierre-computadora.png` });

    const recibir = page.getByRole("button", { name: `Recibir la rendición de ${NOMBRE_EMPLEADO}` });
    const abrir = () => page.goto("/caja/rendiciones");
    await capturar("22-rendiciones", recibir, abrir);
    await recibir.click();
    const modal = page.getByRole("dialog");
    await modal
      .getByRole("textbox", { name: /Efectivo que contaste/ })
      .fill((esperado - FALTANTE).toFixed(2).replace(".", ","));
    await expect(modal.getByRole("status")).toContainText("Faltan $");
    await expect(modal.getByRole("status")).toContainText(NOMBRE_EMPLEADO);
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/23-recibir-computadora.png` });
    await alResponder("PATCH", API_RENDICIONES, () => modal.getByRole("button", { name: "Recibir en mi caja" }).click());
    await expect(modal).toBeHidden({ timeout: 30000 });

    const recibida = (await rendicionesDelRepartidor("RECIBIDA")).find((r) => r.id === rendicion.id);
    expect(recibida?.diferencia).toBe(-FALTANTE);
    expect(efectivoDe((await leerCaja())!)).toBeCloseTo(antes + esperado - FALTANTE, 2);
    // Cuadra: en efectivo, el libro de la caja y sus totales dicen lo mismo (R8). La caja puede ser una que
    // ya estaba abierta: esa no se cierra
    expect((await leerCaja())!.desfases).toEqual([]);
    await cerrarCaja();
  });

  test("18.16 la oficina registra lo que se lleva el preventista: deja de estar disponible", async () => {
    test.setTimeout(240_000);
    const { perfil } = await leer<{ perfil: { entregaEnCalle: boolean; preventistaCobra: boolean; autoventa: boolean } }>(API_PERFIL);
    permisosOriginales = {
      entregaEnCalle: perfil.entregaEnCalle, preventistaCobra: perfil.preventistaCobra, autoventa: perfil.autoventa,
    };
    await json(await page.request.patch(API_PERFIL, { data: { entregaEnCalle: true, preventistaCobra: true } }));
    const rol = (await rolesDelModulo()).find((r) => r.nombre.startsWith("Preventista"))!;
    await json(
      await page.request.put("/api/empleados", { data: { personaId, rolId: rol.Id, sucursalId: [depositoId] } }),
    );
    await json(
      await page.request.patch(`${BASE}/cartera`, {
        data: { accion: "ASIGNAR", ids: [compradorId], preventistaId: usuarioId, diasVisita: [OTRO_DIA] },
      }),
    );
    // Que alcance para lo que sale, sin depender de lo que quedó en el depósito
    const { Id, Stock } = await leerArticulo();
    stockOriginal ??= { id: Id, stock: Number(Stock) };
    await fijarStock(Id, Number(Stock) + SALEN);
    const antes = await leerArticulo();

    await page.goto(`${PANTALLA}/cargas`);
    await page.getByRole("button", { name: "Registrar una salida" }).click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await elegirOpcion(page, modal.getByRole("button", { name: /Preventista/ }), NOMBRE_EMPLEADO);
    await modal.getByLabel("Buscar artículo").first().fill(ARTICULO);
    await modal.getByRole("option").filter({ hasText: ARTICULO }).first().click({ timeout: 30000 });
    await modal.getByRole("textbox", { name: `Unidades de ${ARTICULO}` }).fill(String(SALEN));
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/24-salida-computadora.png` });
    await alResponder("POST", API_CARGAS, () =>
      modal.getByRole("button", { name: "Registrar la salida" }).click(),
    );
    await expect(modal).toBeHidden({ timeout: 30000 });
    const tarjeta = page.getByRole("listitem").filter({ hasText: NOMBRE_EMPLEADO });
    await capturar("25-cargas", tarjeta, () => page.goto(`${PANTALLA}/cargas`));

    const despues = await leerArticulo();
    expect(Number(despues.Stock), "sigue siendo del depósito").toBe(Number(antes.Stock));
    expect(Number(despues.Disponible)).toBe(Number(antes.Disponible) - SALEN);
  });

  test("18.17 el preventista toma un pedido, lo entrega de su carga y lo cobra", async () => {
    test.setTimeout(300_000);
    await asegurarCaja();
    await telefono.goto("/calle/mas");
    await telefono.getByRole("button", { name: "Cerrar sesión" }).click({ timeout: 60000 });
    await telefono.waitForURL((url) => url.pathname.startsWith("/signin"), { timeout: 60000 });
    await entrarComoPreventista();
    await telefono.waitForURL((url) => url.pathname === "/calle", { timeout: 60000 });
    await telefono.goto("/calle/carga");
    await expect(telefono.getByRole("list", { name: "Lo que llevás" })).toContainText(`Salieron ${SALEN}`, {
      timeout: 60000,
    });
    await capturarTelefono("26-mi-carga");

    await telefono.goto(`/calle/clientes/${compradorId}/pedido`);
    await telefono.getByRole("searchbox", { name: "Buscar artículo" }).fill(ARTICULO, { timeout: 60000 });
    await telefono.getByRole("button", { name: `Agregar ${ARTICULO}` }).click({ timeout: 60000 });
    const enviar = telefono.getByRole("button", { name: "Enviar pedido" });
    await expect(telefono.getByText(/^\$/).first()).toBeVisible({ timeout: 60000 });
    for (let i = 0; i < 20 && (await telefono.getByText(/· faltan/).isVisible()); i++) {
      await telefono.getByRole("button", { name: `Sumar ${ARTICULO}` }).click();
      await telefono.waitForTimeout(1500);
    }
    await expect(enviar).toBeEnabled({ timeout: 60000 });
    const unidades = Number(await telefono.getByRole("textbox", { name: `Cantidad de ${ARTICULO}` }).inputValue());
    const enviado = await alResponderElTelefono<{ id: number; numeroTexto: string }>("/api/calle/pedidos", () =>
      enviar.click(),
    );
    entregado = { ...enviado, unidades };
    await telefono.getByRole("link", { name: "Entregar en el momento" }).click({ timeout: 60000 });

    const entrega = telefono.getByRole("region", { name: "Entregar en el momento" });
    await expect(entrega).toContainText(`en tu carga: ${SALEN}`, { timeout: 60000 });
    const cobre = entrega.getByRole("checkbox", { name: "Cobré" });
    if ((await cobre.count()) && !(await cobre.isChecked())) await cobre.click({ force: true });
    await entrega.getByRole("checkbox", { name: "El cliente quiere los papeles impresos" }).click({ force: true });
    await capturarTelefono("27-entregar");
    const hecho = await alResponderElTelefono<{
      total: number;
      remitoNumero: number;
      cobro: { aplicado: number; excedente: number };
    }>(
      `/api/calle/pedidos/${enviado.id}`,
      () => telefono.getByRole("button", { name: "Confirmar entrega" }).click(),
      "PATCH",
    );
    cobrado = hecho.total;
    expect(cobrado).toBeGreaterThan(0);
    expect(hecho.cobro.aplicado + hecho.cobro.excedente).toBeCloseTo(cobrado, 2);
    await expect(telefono.getByText("Pedido entregado")).toBeVisible({ timeout: 30000 });
    await expect(telefono.getByText(`Remito N.º ${hecho.remitoNumero}`, { exact: false })).toBeVisible();
    await expect(telefono.getByRole("link", { name: "Compartir recibo" })).toBeVisible({ timeout: 60000 });
    await capturarTelefono("28-entregado");

    // El remito que abre el cliente, sin iniciar sesión: el resumen y su PDF
    const link = await telefono.getByRole("link", { name: "Ver remito para imprimir" }).getAttribute("href");
    const visita = await contexto.browser()!.newContext({ viewport: TELEFONO });
    try {
      const hoja = await visita.newPage();
      await hoja.goto(link!);
      const comprobante = hoja.getByRole("region", { name: "Comprobante" });
      await expect(comprobante).toContainText("Remito de entrega", { timeout: 60000 });
      await expect(comprobante).toContainText(COMPRADOR);
      await expect(comprobante).toContainText("Documento no válido como factura");
      const pdf = await visita.request.get(
        new URL((await hoja.getByRole("link", { name: "Descargar PDF" }).getAttribute("href"))!, link!).href,
      );
      expect(pdf.status()).toBe(200);
      expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
      await hoja.screenshot({ path: `${CARPETA_CAPTURAS}/29-remito-telefono.png`, fullPage: true });
    } finally {
      await visita.close();
    }

    const [carga] = await cargasDelPreventista(usuarioId, "ABIERTA");
    expect(carga.renglones).toMatchObject([{ salio: SALEN, entregado: unidades, queda: SALEN - unidades }]);
  });

  test("18.18 la caja factura lo entregado sin poder cambiarlo; lo cobrado se descuenta solo", async () => {
    test.setTimeout(240_000);
    const antes = await leerArticulo();
    await page.goto(`/portal-proveedor/pedidos/${entregado.id}`);
    await expect(page.getByText("Entregado, sin facturar").first()).toBeVisible({ timeout: 60000 });
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/30-pedido-computadora.png`, fullPage: true });

    await page.goto("/caja/cobros");
    await page.getByRole("tab", { name: "Pedidos para facturar" }).click({ timeout: 60000 });
    await page
      .getByRole("button", { name: `Facturar ${entregado.numeroTexto}` })
      .filter({ visible: true })
      .first()
      .click({ timeout: 60000 });
    const franja = page.getByTestId("franja-pedido");
    await expect(franja).toContainText("Ya está entregado", { timeout: 90000 });
    await expect(page.getByTestId("pago-pedido-entregado").filter({ visible: true }).first()).toContainText(
      "El preventista ya cobró",
    );
    const renglon = page.getByRole("row").filter({ hasText: ARTICULO }).filter({ visible: true });
    await expect(renglon).toHaveCount(1, { timeout: 30000 });
    await expect(renglon.getByRole("button", { name: "Reducir cantidad" }).and(page.locator(":enabled"))).toHaveCount(0);
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/31-pos-computadora.png` });

    const [respuesta] = await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/comprobantes",
        { timeout: 60000 },
      ),
      page.getByRole("button", { name: "Confirmar venta" }).click(),
    ]);
    expect(respuesta.status(), await respuesta.text()).toBe(201);
    const { comprobante } = (await respuesta.json()) as { comprobante: { total: number } };
    expect(comprobante.total).toBeCloseTo(cobrado, 2);

    // La mercadería ya estaba en la calle: baja el stock del depósito, no lo disponible
    const despues = await leerArticulo();
    expect(Number(despues.Stock)).toBe(Number(antes.Stock) - entregado.unidades);
    expect(Number(despues.Disponible)).toBe(Number(antes.Disponible));
    const { estado } = await leer<{ estado: string }>(`${API_PEDIDOS}?Id=${entregado.id}`);
    expect(estado).toBe("ENTREGADO");

    await telefono.goto(`/calle/pedidos/${entregado.id}`);
    await expect(telefono.getByRole("link", { name: "Compartir factura" })).toBeVisible({ timeout: 60000 });
    await capturarTelefono("32-factura");
    await alResponderElTelefono(
      `/api/calle/pedidos/${entregado.id}`,
      () => telefono.getByRole("button", { name: "Papeles entregados" }).click(),
      "PATCH",
    );
    await expect(telefono.getByRole("button", { name: "Papeles entregados" })).toHaveCount(0, { timeout: 30000 });
  });

  test("18.19 la vuelta con un faltante cierra la carga, y la cajera recibe lo que cobró", async () => {
    test.setTimeout(300_000);
    const antes = await leerArticulo();
    const queda = SALEN - entregado.unidades;
    await page.goto(`${PANTALLA}/cargas`);
    const tarjeta = page.getByRole("listitem").filter({ hasText: NOMBRE_EMPLEADO });
    await tarjeta.getByRole("button", { name: "Registrar la vuelta" }).click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await modal.getByRole("textbox", { name: `Vuelven de ${ARTICULO}` }).fill(String(queda - NO_VUELVEN));
    await expect(modal.getByRole("status")).toContainText(`Faltan ${NO_VUELVEN} de ${ARTICULO}`);
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/33-vuelta-computadora.png` });
    await alResponder("PATCH", API_CARGAS, () =>
      modal.getByRole("button", { name: "Registrar con faltantes" }).click(),
    );
    await expect(modal).toBeHidden({ timeout: 30000 });

    expect(await cargasDelPreventista(usuarioId, "ABIERTA")).toEqual([]);
    const [cerrada] = await cargasDelPreventista(usuarioId, "CERRADA");
    expect(cerrada.renglones).toMatchObject([
      { salio: SALEN, entregado: entregado.unidades, vuelta: queda - NO_VUELVEN, faltante: NO_VUELVEN },
    ]);
    const despues = await leerArticulo();
    expect(Number(despues.Stock)).toBe(Number(antes.Stock) - NO_VUELVEN);
    expect(Number(despues.Disponible)).toBe(Number(antes.Disponible) + queda - NO_VUELVEN);

    const verPanel = async () => {
      await page.goto(PANTALLA);
      await page.getByRole("button", { name: "Hoy", exact: true }).click({ timeout: 60000 });
    };
    const entregas = page.getByRole("region", { name: "Entregas en el momento" });
    await capturar("34-panel-entregas", entregas, verPanel);
    await expect(entregas).toContainText(`${NO_VUELVEN} de ${ARTICULO}`);

    await rendirYRecibir(cobrado);
  });

  test("18.20 la oficina prende la venta desde el vehículo y le da una carga a un vendedor", async () => {
    test.setTimeout(240_000);
    await json(await page.request.patch(API_PERFIL, { data: { autoventa: true } }));
    const { Id: localidadId } = (await leer<{ Id: number }[]>("/api/localidades?q=San"))[0];
    await prepararPreventista(await rolVendedor(), localidadId);
    await page.goto(`${PANTALLA}/preventistas`);
    await page
      .getByRole("region", { name: "Vendedores" })
      .getByRole("button", { name: `Dar acceso al depósito a ${NOMBRE_EMPLEADO}` })
      .click({ timeout: 60000 });
    await expect(page.getByRole("region", { name: "Vendedores" })).toContainText("Con acceso al depósito", { timeout: 30000 });
    const { Id, Stock } = await leerArticulo();
    await fijarStock(Id, Number(Stock) + LLEVA_VENDEDOR);

    await page.goto(`${PANTALLA}/cargas`);
    await page.getByRole("button", { name: "Registrar una salida" }).click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await elegirOpcion(page, modal.getByRole("button", { name: /Preventista o vendedor/ }), NOMBRE_EMPLEADO);
    await modal.getByLabel("Buscar artículo").first().fill(ARTICULO);
    await modal.getByRole("option").filter({ hasText: ARTICULO }).first().click({ timeout: 30000 });
    await modal.getByRole("textbox", { name: `Unidades de ${ARTICULO}` }).fill(String(LLEVA_VENDEDOR));
    await alResponder("POST", API_CARGAS, () => modal.getByRole("button", { name: "Registrar la salida" }).click());
    await expect(modal).toBeHidden({ timeout: 30000 });
  });

  test("18.21 el vendedor carga un cliente nuevo, solo al contado, y vende dos veces de su carga", async () => {
    test.setTimeout(300_000);
    await asegurarCaja();
    await telefono.goto("/calle/mas");
    await telefono.getByRole("button", { name: "Cerrar sesión" }).click({ timeout: 60000 });
    await telefono.waitForURL((url) => url.pathname.startsWith("/signin"), { timeout: 60000 });
    await entrarComoPreventista();
    await telefono.waitForURL((url) => url.pathname === "/calle/vender", { timeout: 60000 });

    await telefono.getByRole("button", { name: "Cliente nuevo" }).click({ timeout: 60000 });
    await telefono.getByLabel("Nombre del negocio o la persona").fill(CLIENTE_NUEVO);
    await telefono.getByLabel("Dirección").fill("Calle Test 20");
    await telefono.getByRole("textbox", { name: "Localidad" }).fill("San");
    await telefono.getByRole("option").getByRole("button").first().click({ timeout: 30000 });
    await expect(telefono.getByRole("button", { name: /Condición de IVA/ })).toContainText("Consumidor Final", {
      timeout: 30000,
    });
    await capturarTelefono("35-cliente-nuevo");
    await alResponderElTelefono("/api/calle/autoventa/clientes", () =>
      telefono.getByRole("button", { name: "Guardar y venderle" }).click(),
    );
    const sumar = telefono.getByRole("button", { name: `Sumar ${ARTICULO}` });
    await sumar.click({ timeout: 60000 });
    await capturarTelefono("36-vender-articulos");
    await telefono.getByRole("button", { name: "Seguir al cobro" }).click({ timeout: 60000 });
    await expect(telefono.getByRole("radio", { name: "Cuenta corriente" })).toBeDisabled({ timeout: 30000 });
    await expect(telefono.getByText(/la oficina todavía no lo revisó/)).toBeVisible();
    await telefono.getByRole("button", { name: "Cancelar venta" }).click();

    for (const unidades of VENTAS) {
      await telefono.getByRole("searchbox", { name: "Buscar cliente" }).fill(COMPRADOR, { timeout: 60000 });
      await telefono.getByRole("button", { name: new RegExp(COMPRADOR) }).click({ timeout: 60000 });
      for (let i = 0; i < unidades; i++) await sumar.click({ timeout: 60000 });
      await telefono.getByRole("button", { name: "Seguir al cobro" }).click({ timeout: 60000 });
      await telefono.getByRole("radio", { name: "Contado" }).click();
      await capturarTelefono(`37-cobro-${unidades}`);
      const venta = await alResponderElTelefono<Autoventa>("/api/calle/autoventa", () =>
        telefono.getByRole("button", { name: "Confirmar venta" }).click(),
      );
      autoventas.push(venta);
      await expect(telefono.getByText(`Remito N.º ${venta.remitoNumero}`, { exact: false })).toBeVisible({ timeout: 30000 });
      await expect(telefono.getByRole("link", { name: "Compartir recibo" })).toBeVisible({ timeout: 60000 });
      await capturarTelefono(`38-venta-${unidades}`);
      await telefono.getByRole("button", { name: "Hacer otra venta" }).click();
    }
    const vendidas = VENTAS.reduce((s, n) => s + n, 0);
    const [carga] = await cargasDelPreventista(usuarioId, "ABIERTA");
    expect(carga.renglones).toMatchObject([
      { salio: LLEVA_VENDEDOR, entregado: vendidas, queda: LLEVA_VENDEDOR - vendidas },
    ]);
  });

  test("18.22 la oficina revisa al cliente, deshace una venta y factura la otra; vuelta y rendición", async () => {
    test.setTimeout(300_000);
    const [facturada, deshecha] = autoventas;
    await capturar("39-clientes-nuevos", page.getByRole("listitem").filter({ hasText: CLIENTE_NUEVO }), () =>
      page.goto(`${PANTALLA}/clientes-nuevos`),
    );
    await alResponder("PATCH", `${BASE}/altas`, () =>
      page.getByRole("button", { name: `Marcar revisado a ${CLIENTE_NUEVO}` }).click(),
    );
    await expect(page.getByRole("button", { name: `Marcar revisado a ${CLIENTE_NUEVO}` })).toHaveCount(0, { timeout: 30000 });

    await page.goto(`${PANTALLA}/cargas`);
    const tarjeta = page.getByRole("listitem").filter({ hasText: NOMBRE_EMPLEADO }).first();
    await tarjeta.getByRole("button", { name: /^Ver las/ }).click({ timeout: 60000 });
    await tarjeta
      .getByRole("listitem")
      .filter({ hasText: deshecha.numeroTexto })
      .getByRole("button", { name: "Deshacer venta" })
      .click({ timeout: 60000 });
    const modal = page.getByRole("dialog");
    await expect(modal).toContainText("el pedido se cancela");
    await page.screenshot({ path: `${CARPETA_CAPTURAS}/40-deshacer-venta-computadora.png` });
    await alResponder("PATCH", API_CARGAS, () => modal.getByRole("button", { name: "Deshacer venta" }).click());
    const estadoDe = async (id: number) => (await leer<{ estado: string }>(`${API_PEDIDOS}?Id=${id}`)).estado;
    expect(await estadoDe(deshecha.pedidoId)).toBe("CANCELADO");

    await page.goto("/caja/cobros");
    await page.getByRole("tab", { name: "Pedidos para facturar" }).click({ timeout: 60000 });
    await expect(page.getByText(`Autoventa · ${NOMBRE_EMPLEADO}`).filter({ visible: true }).first()).toBeVisible({ timeout: 60000 });
    const antes = await leerArticulo();
    expect(await facturar(facturada.pedidoId)).toBeCloseTo(facturada.total, 2);
    expect(await estadoDe(facturada.pedidoId)).toBe("ENTREGADO");
    const despues = await leerArticulo();
    expect(Number(despues.Stock)).toBe(Number(antes.Stock) - VENTAS[0]);
    expect(Number(despues.Disponible)).toBe(Number(antes.Disponible));

    // Vuelve todo lo que no vendió; lo cobrado en la venta deshecha también se rinde
    await soltarCarga();
    await rendirYRecibir(autoventas.reduce((s, v) => s + centavos(v.total), 0) / 100);
  });
});
