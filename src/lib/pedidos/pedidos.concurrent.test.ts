/**
 * SPEC-PROV-005 T09 (D24, R1): concurrencia de la reserva de stock en PostgreSQL de prueba.
 *
 * Usa Prisma REAL y las funciones reales de `crearPedido.ts` (enviar, aceptar, rechazar y
 * cancelar), `stock/disponible.ts` y `crearVenta` (el POS). No se mockea la base: solo los
 * avisos (`notificarAdministradores`, que escribiría notificaciones) y el estado de ARCA
 * (`isFacturacionElectronicaHabilitada`, para que ninguna venta salga a la red).
 *
 * SE SALTEA salvo que exista `PEDIDOS_DB_TESTS=1`, para que `pnpm test` nunca toque la
 * base. Correrlo SERIAL, sin otros procesos usando la base, con el `.env` de la base de
 * prueba cargado:
 *
 *   set -a; . ./.env; set +a    (o `node --env-file=.env`)
 *   PEDIDOS_DB_TESTS=1 npx vitest run src/lib/pedidos/pedidos.concurrent.test.ts
 *
 * Datos: un proveedor y una tienda propios y aislados ("PROV-005 concurrencia proveedor"
 * y "PROV-005 concurrencia tienda"), con su depósito, perfil de proveedor, lista de
 * precios, cliente, vínculo APROBADO, un artículo publicado y un usuario administrador
 * para el POS. Se reutilizan si ya existen. NUNCA se lee ni se modifica otro comercio:
 * todo se filtra por los ids de esos dos comercios y del artículo propio. Al empezar y al
 * terminar (salvo `PEDIDOS_DB_CONSERVAR=1`) se borran los pedidos (eventos, detalles y
 * pedidos) y lo que dejaron las ventas del POS (comprobantes, movimientos, cajas...), y
 * se reinician el stock y la reserva del artículo propio. Los datos maestros quedan para
 * la próxima corrida. No se aplican migraciones ni seeds.
 *
 * Invariante que se revisa después de CADA escenario (`afterEach`): la reserva del
 * artículo nunca es negativa, nunca supera el stock y es igual a la suma de lo reservado
 * en los renglones de los pedidos.
 *
 * SPEC-PROV-006 T07 (D18, R1, R2, R4, R5): se suman los escenarios 6 a 8 (facturar el mismo
 * pedido dos veces a la vez, la tarea de reservas corrida dos veces a la vez y una venta de
 * pedido que falla). Usan los mismos comercios y el mismo artículo; las ventas son
 * PRESUPUESTOS (no fiscales, nunca van a ARCA) y la tarea de reservas se corre pedido por
 * pedido con `liberarReservaVencida()` (NO la ruta del cron, que recorre los pedidos vencidos
 * de TODOS los comercios de la base). Además de lo de arriba, la limpieza borra los
 * `Comprobante_Presupuesto` de esas ventas.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { appendFileSync } from "node:fs";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";

const ACTIVO = process.env.PEDIDOS_DB_TESTS === "1";
const TIMEOUT = 600_000;

// ---------------------------------------------------------------------------
// Mocks (solo avisos y ARCA)
// ---------------------------------------------------------------------------

vi.hoisted(() => {
  // Con tanta latencia al pooler remoto, el pool por defecto de Prisma se queda corto
  // para los escenarios paralelos: se amplía solo cuando el archivo está activo.
  if (
    process.env.PEDIDOS_DB_TESTS === "1" &&
    process.env.DATABASE_URL &&
    !process.env.DATABASE_URL.includes("connection_limit")
  ) {
    const sep = process.env.DATABASE_URL.includes("?") ? "&" : "?";
    process.env.DATABASE_URL += `${sep}connection_limit=20&pool_timeout=60`;
  }
});

// Los avisos escriben notificaciones: acá no hacen falta.
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({})),
}));
// Ninguna venta de prueba pide CAE a ARCA.
vi.mock("@/lib/services/facturacion.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/facturacion.service")>()),
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
}));

// ---------------------------------------------------------------------------
// Módulos que tocan Prisma: se importan recién cuando el archivo está activo
// ---------------------------------------------------------------------------

type PrismaCliente = typeof import("@/DB/prisma").default;
let prisma: PrismaCliente;
const M = {} as {
  crear: typeof import("@/lib/pedidos/crearPedido");
  stock: typeof import("@/lib/stock/disponible");
  crearVenta: typeof import("@/lib/ventas/crearVenta");
  servicios: typeof import("@/lib/services/comprobantes");
  handler: typeof import("@/lib/errors/handler");
  facturar: typeof import("@/lib/pedidos/facturarPedido");
  vencimiento: typeof import("@/lib/pedidos/vencimiento");
  lock: typeof import("@/lib/db/lock");
};

// ---------------------------------------------------------------------------
// Fixture: proveedor y tienda propios
// ---------------------------------------------------------------------------

const NOMBRE_PROVEEDOR = "PROV-005 concurrencia proveedor";
const NOMBRE_TIENDA = "PROV-005 concurrencia tienda";
const LOGIN_ADMIN = "prov005conc_admin";

const F = {
  proveedorId: BigInt(0),
  tiendaId: BigInt(0),
  /** Depósito del proveedor: ahí se reserva y ahí vende el POS. */
  depositoId: BigInt(0),
  /** Sucursal de entrega de la tienda. */
  sucTiendaId: BigInt(0),
  clienteId: BigInt(0),
  articuloId: BigInt(0),
  listaId: BigInt(0),
  admin: { id: BigInt(0), empleadoId: BigInt(0) },
};

/** Precio con IVA de una unidad de venta en la lista de precios de prueba. */
const PRECIO = 100;

const informe: string[] = [];
const anotar = (linea: string) => {
  informe.push(linea);
  console.info(`[PROV-005 T09] ${linea}`);
  // El reporter oculta los logs de los tests que pasan: con PEDIDOS_DB_INFORME=<archivo> queda todo.
  if (process.env.PEDIDOS_DB_INFORME) appendFileSync(process.env.PEDIDOS_DB_INFORME, `${linea}\n`);
};

/** Resultado normalizado de una operación: si salió bien y, si no, el estado HTTP que le daría la ruta. */
interface Res<T = unknown> {
  ok: boolean;
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  ms: number;
  valor?: T;
}

/** Corre una función de negocio; el error pasa por el `handleError` real (400, 409...). */
async function correr<T>(fn: () => Promise<T>): Promise<Res<T>> {
  const t0 = Date.now();
  try {
    const valor = await fn();
    return { ok: true, status: 200, body: null, ms: Date.now() - t0, valor };
  } catch (error) {
    const res = M.handler.handleError(error);
    return { ok: false, status: res.status, body: await res.json(), ms: Date.now() - t0 };
  }
}

const resumen = (rs: Res[]) => rs.map((r) => `${r.status} (${r.ms} ms)`).join(", ");

// --- acciones sobre las funciones reales ------------------------------------

type PedidoCreadoTipo = Awaited<ReturnType<typeof import("@/lib/pedidos/crearPedido").enviarPedido>>;

/** La tienda envía un pedido de `cantidad` unidades de venta del artículo propio. */
const enviar = (cantidad = 1) =>
  correr<PedidoCreadoTipo>(() =>
    M.crear.enviarPedido(prisma, {
      tiendaTenantId: F.tiendaId,
      usuarioId: F.admin.id,
      proveedorId: F.proveedorId,
      renglones: [{ articuloId: Number(F.articuloId), cantidad }],
      condicionPago: "CONTRA_ENTREGA",
      sucursalEntregaId: F.sucTiendaId,
    }),
  );

const aceptar = (pedidoId: number) =>
  correr(() =>
    M.crear.aceptarPedido(prisma, {
      pedidoId,
      proveedorTenantId: F.proveedorId,
      usuarioId: F.admin.id,
    }),
  );

const rechazar = (pedidoId: number, motivo = "Prueba de concurrencia") =>
  correr(() =>
    M.crear.rechazarPedido(prisma, {
      pedidoId,
      proveedorTenantId: F.proveedorId,
      usuarioId: F.admin.id,
      motivo,
    }),
  );

const cancelar = (pedidoId: number) =>
  correr(() =>
    M.crear.cancelarPedido(prisma, {
      pedidoId,
      tiendaTenantId: F.tiendaId,
      usuarioId: F.admin.id,
    }),
  );

/** Venta del POS (`crearVenta` real) de `cantidad` unidades del artículo propio, en efectivo. */
function venderPOS(cantidad = 1) {
  const total = PRECIO * cantidad;
  const datos = M.servicios.createComprobanteBaseSchema.parse({
    tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    clienteId: Number(F.clienteId),
    descuento: 0,
    detalles: [
      {
        articuloId: Number(F.articuloId),
        codigo: "PROV005",
        descripcion: "Artículo PROV-005",
        cantidad,
        precio: PRECIO,
        iva: 21,
        subtotal: total,
        costo: 0,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }],
  });
  ventasHechas = true;
  return correr(() =>
    M.crearVenta.crearVenta({
      tenantId: F.proveedorId,
      usuarioId: F.admin.id,
      empleadoId: F.admin.empleadoId,
      sucursalId: F.depositoId,
      datos,
      // El comprobante descuenta stock sin depender de la Configuración
      opciones: { descuentaStock: true },
    }),
  );
}

type VentaCreada = Awaited<ReturnType<typeof import("@/lib/ventas/crearVenta").crearVenta>>;

/** Dónde se fuerza una falla de la venta del pedido, ya adentro de la transacción. */
type FallaForzada = "antesDeComprobante" | "alConfirmar";

/**
 * Factura un pedido como lo hace `POST /api/comprobantes` con `pedidoB2BId` (sin la ruta):
 * `prepararVentaPedido()` -> `crearVenta()` -> `avisarFactura()`. La venta es un PRESUPUESTO
 * (no fiscal: nunca va a ARCA) en efectivo, de `cantidad` unidades del artículo propio.
 * `montoPago` permite que las formas de pago no sumen el total.
 */
function facturarPedidoPOS(
  pedidoId: number,
  opts: { cantidad?: number; montoPago?: number; fallar?: FallaForzada } = {},
) {
  const cantidad = opts.cantidad ?? 1;
  const total = PRECIO * cantidad;
  ventasHechas = true;
  return correr<VentaCreada>(async () => {
    // Un body nuevo por pedido: `crearVenta()` completa `iva` y `costo` sobre el mismo objeto
    const datos = M.servicios.createComprobanteBaseSchema.parse({
      tipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
      clienteId: Number(F.clienteId),
      descuento: 0,
      detalles: [
        {
          articuloId: Number(F.articuloId),
          codigo: "PROV005",
          descripcion: "Artículo PROV-005",
          cantidad,
          precio: PRECIO,
          iva: 21,
          subtotal: total,
          costo: 0,
        },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: opts.montoPago ?? total }],
    });
    const preparada = await M.facturar.prepararVentaPedido(prisma, {
      tenantId: F.proveedorId,
      usuarioId: F.admin.id,
      sucursalId: F.depositoId,
      pedidoId,
      datosVenta: datos,
    });

    let { opciones, alConfirmar } = preparada;
    if (opts.fallar === "antesDeComprobante") {
      // Corre el real (libera la reserva en la transacción) y recién después falla
      const real = opciones.antesDeComprobante!;
      opciones = {
        ...opciones,
        antesDeComprobante: async (tx) => {
          await real(tx);
          throw createError.conflict("Falla forzada de la prueba (después de antesDeComprobante)");
        },
      };
    }
    if (opts.fallar === "alConfirmar") {
      // Corre el real (comprobante creado, pedido FACTURADO en la transacción) y recién después falla
      const real = alConfirmar;
      alConfirmar = async (tx, comprobante) => {
        await real(tx, comprobante);
        throw createError.conflict("Falla forzada de la prueba (después de alConfirmar)");
      };
    }

    const venta = await M.crearVenta.crearVenta({
      tenantId: F.proveedorId,
      usuarioId: F.admin.id,
      empleadoId: F.admin.empleadoId,
      sucursalId: F.depositoId,
      datos,
      opciones,
      alConfirmar,
    });
    // Después del commit; nunca lanza (como en la ruta)
    await M.facturar.avisarFactura(prisma, {
      pedidoId: preparada.pedido.id,
      tenantId: F.proveedorId,
      usuarioId: F.admin.id,
      autorizado: M.facturar.facturaLista(venta.fiscal.estadoVisible),
    });
    return venta;
  });
}

/** Indica si hay que limpiar lo que dejaron las ventas del POS. */
let ventasHechas = false;

// --- lecturas de verificación -----------------------------------------------

const claveStock = () => ({
  ArticuloId_SucursalId: { ArticuloId: F.articuloId, SucursalId: F.depositoId },
});

async function estadoStock() {
  const fila = await prisma.articuloStock.findUniqueOrThrow({ where: claveStock() });
  const stock = Number(fila.Stock);
  const reservada = Number(fila.CantidadReservada);
  return { stock, reservada, disponible: Math.round((stock - reservada) * 100) / 100 };
}

/** Suma de lo reservado en los renglones de los pedidos del proveedor propio. */
async function sumaReservadaEnPedidos() {
  const r = await prisma.detallePedidoB2B.aggregate({
    _sum: { CantidadReservada: true },
    where: { ArticuloId: F.articuloId, Pedido: { ProveedorTenantId: F.proveedorId } },
  });
  return Number(r._sum.CantidadReservada ?? 0);
}

const contarPedidos = () => prisma.pedidoB2B.count({ where: { ProveedorTenantId: F.proveedorId } });

const contarComprobantes = () => prisma.comprobante.count({ where: { TenantId: F.proveedorId } });

const pedidoDe = (id: number) =>
  prisma.pedidoB2B.findUniqueOrThrow({
    where: { Id: BigInt(id) },
    include: { Detalles: true, Eventos: { orderBy: { Id: "asc" } } },
  });

const ultimoNumero = async () =>
  (await prisma.perfilProveedor.findUniqueOrThrow({ where: { TenantId: F.proveedorId } })).UltimoNumeroPedido;

/** R1: la reserva nunca es negativa, nunca supera el stock y coincide con la de los renglones. */
async function verificarInvariantes() {
  const s = await estadoStock();
  expect(s.reservada, "CantidadReservada negativa").toBeGreaterThanOrEqual(0);
  expect(s.disponible, "Stock - CantidadReservada negativo").toBeGreaterThanOrEqual(0);
  expect(s.reservada, "La reserva del stock no coincide con la de los renglones").toBeCloseTo(
    await sumaReservadaEnPedidos(),
    2,
  );
  return s;
}

// ---------------------------------------------------------------------------
// Alta del fixture y limpieza (solo filas de los comercios propios)
// ---------------------------------------------------------------------------

/** Borra los pedidos del proveedor propio: eventos, detalles y pedidos. */
async function purgarPedidos() {
  await prisma.pedidoB2BEvento.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId: F.proveedorId } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId: F.proveedorId } });
}

/** Borra lo que dejaron las ventas del POS en el proveedor propio. */
async function purgarVentas() {
  const t = F.proveedorId;
  await prisma.formaPago.deleteMany({ where: { TenantId: t } });
  await prisma.movimiento.deleteMany({ where: { TenantId: t } });
  await prisma.detalleCaja.deleteMany({ where: { TenantId: t } });
  await prisma.detalleComprobante.deleteMany({ where: { TenantId: t } });
  await prisma.enlaceComprobante.deleteMany({ where: { TenantId: t } });
  await prisma.comprobante_Factura.deleteMany({ where: { Comprobante: { TenantId: t } } });
  // Las ventas de pedido de las pruebas son presupuestos (T07)
  await prisma.comprobante_Presupuesto.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.comprobante_Remito.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.comprobante.deleteMany({ where: { TenantId: t } });
  await prisma.caja.deleteMany({ where: { TenantId: t } });
  await prisma.contador.deleteMany({ where: { TenantId: t } });
  await prisma.notificacion.deleteMany({ where: { TenantId: { in: [t, F.tiendaId] } } });
  ventasHechas = false;
}

/** Stock físico y reserva del artículo propio (la reserva siempre arranca en 0). */
async function fijarStock(stock: number) {
  await prisma.articuloStock.upsert({
    where: claveStock(),
    update: { Stock: stock, CantidadReservada: 0 },
    create: {
      ArticuloId: F.articuloId,
      SucursalId: F.depositoId,
      TenantId: F.proveedorId,
      Stock: stock,
      CantidadReservada: 0,
    },
  });
}

/** Perfil del proveedor: numeración en 0 y, si hace falta, revisión de todos los pedidos. */
async function configurarPerfil(revisarTodos = false) {
  await prisma.perfilProveedor.update({
    where: { TenantId: F.proveedorId },
    data: { UltimoNumeroPedido: 0, RevisarTodosLosPedidos: revisarTodos },
  });
}

/** Deja el proveedor propio como al empezar: sin pedidos ni ventas, stock 0 y sin revisión. */
async function resetear() {
  await purgarPedidos();
  if (ventasHechas) await purgarVentas();
  await configurarPerfil(false);
  await fijarStock(0);
}

/** Caja abierta del proveedor propio en su depósito (la exige el POS para cobrar). */
async function abrirCaja() {
  const ya = await prisma.caja.findFirst({
    where: {
      TenantId: F.proveedorId,
      SucursalId: F.depositoId,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    },
    select: { Id: true },
  });
  if (ya) return ya.Id;
  ventasHechas = true;
  const cero = 0;
  const caja = await prisma.caja.create({
    data: {
      UsuarioAperturaId: F.admin.id,
      MontoInicial: cero,
      FechaApertura: new Date(),
      TotalEntradaEfectivo: cero,
      TotalSalidaEfectivo: cero,
      TotalEntradaTarjeta: cero,
      TotalSalidaTarjeta: cero,
      TotalEntradaCheque: cero,
      TotalSalidaCheque: cero,
      TotalEntradaCtaCte: cero,
      TotalSalidaCtaCte: cero,
      TotalEntradaTransf: cero,
      TotalSalidaTransf: cero,
      EstaEliminado: false,
      TenantId: F.proveedorId,
      SucursalId: F.depositoId,
      ModalidadCaja: "TURNO_UNICO",
    },
  });
  return caja.Id;
}

async function asegurarTenant(nombre: string, tipo: "PROVEEDOR" | "TIENDA", planId: bigint) {
  let tenant = await prisma.tenant.findFirst({ where: { Nombre: nombre, Tipo: tipo } });
  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: {
        Nombre: nombre,
        Tipo: tipo,
        PlanId: planId,
        EstaActivo: true,
        OnboardingCompleto: true,
        EstaEliminado: false,
      },
    });
  } else if (!tenant.EstaActivo || tenant.EstaEliminado || tenant.FechaVencimiento) {
    // Un comercio vencido o dado de baja no recibe pedidos
    tenant = await prisma.tenant.update({
      where: { Id: tenant.Id },
      data: { EstaActivo: true, EstaEliminado: false, FechaVencimiento: null },
    });
  }
  // Salvaguarda: este archivo jamás debe trabajar sobre otro comercio.
  expect(tenant.Nombre).toBe(nombre);
  return tenant;
}

async function asegurarSucursal(tenantId: bigint, nombre: string, principal: boolean) {
  const existente = await prisma.sucursal.findFirst({ where: { TenantId: tenantId, Nombre: nombre } });
  if (!existente) {
    return prisma.sucursal.create({
      data: { TenantId: tenantId, Nombre: nombre, EsPrincipal: principal, EstaActiva: true, EstaEliminado: false },
    });
  }
  if (!existente.EstaActiva || existente.EstaEliminado) {
    return prisma.sucursal.update({
      where: { Id: existente.Id },
      data: { EstaActiva: true, EstaEliminado: false },
    });
  }
  return existente;
}

async function asegurarFixture() {
  const plan =
    (await prisma.planSaaS.findFirst({
      where: { OR: [{ TipoComercio: null }, { TipoComercio: "PROVEEDOR" }] },
      orderBy: { Id: "asc" },
    })) ?? (await prisma.planSaaS.findFirst({ orderBy: { Id: "asc" } }));
  if (!plan) throw new Error("No hay planes SaaS en la base de prueba");
  const localidad = await prisma.localidad.findFirst({ orderBy: { Id: "asc" } });
  if (!localidad) throw new Error("No hay localidades en la base de prueba");
  const condIva = await prisma.condicionIva.findFirst({
    where: { Descripcion: { contains: "Consumidor Final", mode: "insensitive" } },
  });
  if (!condIva) throw new Error("No existe la condición de IVA Consumidor Final");
  const iva21 = await prisma.iva.findFirst({ where: { Porcentaje: 21, EstaEliminado: false } });
  if (!iva21) throw new Error("No existe el IVA 21%");

  // Comercios y sucursales
  const proveedor = await asegurarTenant(NOMBRE_PROVEEDOR, "PROVEEDOR", plan.Id);
  const tienda = await asegurarTenant(NOMBRE_TIENDA, "TIENDA", plan.Id);
  const P = proveedor.Id;
  const T = tienda.Id;
  F.proveedorId = P;
  F.tiendaId = T;
  F.depositoId = (await asegurarSucursal(P, "PROV-005 Depósito", true)).Id;
  F.sucTiendaId = (await asegurarSucursal(T, "PROV-005 Local de la tienda", true)).Id;

  // Configuración del proveedor (la lee la foto de los comprobantes del POS)
  const config = await prisma.configuracion.findFirst({ where: { TenantId: P, EstaEliminado: false } });
  if (!config) {
    await prisma.configuracion.create({
      data: {
        TenantId: P,
        RazonSocial: "PROV-005 concurrencia SRL",
        Cuit: "20111111112",
        Direccion: "Prueba 123",
        LocalidadId: localidad.Id,
        FacturaDescuentaStock: true,
        PresupuestoDescuentaStock: false,
        RemitoDescuentaStock: false,
        ActualizaCostoDesdeCompra: false,
        ModificaPrecioVentaDesdeCompra: false,
        Imprimir: false,
        TipoFormaPagoPorDefectoVenta: 1,
        TipoFormaPagoPorDefectoCompra: 1,
        UnificarRenglonesIngresarMismoProducto: false,
        IngresoManualCajaInicial: true,
        PuestoCajaSeparado: false,
        ActivarRetiroDeCaja: false,
        MontoMaximoRetiroCaja: 0,
        ActivarBascula: false,
        EtiquetaPorPeso: false,
        EstaEliminado: false,
        // Sin avisos de stock bajo: no escriben nada fuera de lo que limpia este test
        NotificacionesStockBajo: false,
      },
    });
  } else if (config.NotificacionesStockBajo || config.PuestoCajaSeparado) {
    await prisma.configuracion.update({
      where: { Id: config.Id },
      data: { NotificacionesStockBajo: false, PuestoCajaSeparado: false },
    });
  }

  // Lista de precios y cliente del proveedor
  const lista =
    (await prisma.listaPrecio.findFirst({ where: { TenantId: P, Nombre: "PROV-005 lista" } })) ??
    (await prisma.listaPrecio.create({
      data: { TenantId: P, Nombre: "PROV-005 lista", PorDefecto: true, Activa: true, EstaEliminado: false },
    }));
  if (lista.EstaEliminado || !lista.Activa || !lista.PorDefecto) {
    await prisma.listaPrecio.update({
      where: { Id: lista.Id },
      data: { EstaEliminado: false, Activa: true, PorDefecto: true },
    });
  }
  F.listaId = lista.Id;

  let cliente = await prisma.persona.findFirst({
    where: { TenantId: P, Apellido: "PROV-005", Nombre: "Cliente concurrencia" },
  });
  if (!cliente) {
    cliente = await prisma.persona.create({
      data: {
        TenantId: P,
        Apellido: "PROV-005",
        Nombre: "Cliente concurrencia",
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidad.Id,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Cliente.create({
      data: {
        Id: cliente.Id,
        CondicionIvaId: condIva.Id,
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        ListaPrecioId: lista.Id,
      },
    });
  } else {
    if (cliente.EstaEliminado) {
      await prisma.persona.update({ where: { Id: cliente.Id }, data: { EstaEliminado: false } });
    }
    await prisma.persona_Cliente.update({
      where: { Id: cliente.Id },
      data: { ListaPrecioId: lista.Id, ActivarCtaCte: false, TieneLimiteCompra: false },
    });
  }
  F.clienteId = cliente.Id;

  // Artículo del proveedor: publicado, con precio y que descuenta stock
  const buscarOCrear = async <R extends { Id: bigint }>(
    buscar: () => Promise<R | null>,
    crear: () => Promise<R>,
  ) => (await buscar()) ?? (await crear());
  const marca = await buscarOCrear(
    () => prisma.marca.findFirst({ where: { TenantId: P, Descripcion: "PROV-005 marca" } }),
    () => prisma.marca.create({ data: { TenantId: P, Descripcion: "PROV-005 marca", EstaEliminado: false } }),
  );
  const rubro = await buscarOCrear(
    () => prisma.rubro.findFirst({ where: { TenantId: P, Descripcion: "PROV-005 rubro" } }),
    () => prisma.rubro.create({ data: { TenantId: P, Descripcion: "PROV-005 rubro", EstaEliminado: false } }),
  );
  const unidad = await buscarOCrear(
    () => prisma.unidadMedida.findFirst({ where: { TenantId: P, Descripcion: "PROV-005 unidad" } }),
    () => prisma.unidadMedida.create({ data: { TenantId: P, Descripcion: "PROV-005 unidad", EstaEliminado: false } }),
  );
  const articulo = await buscarOCrear(
    () => prisma.articulo.findFirst({ where: { TenantId: P, Descripcion: "Artículo PROV-005" } }),
    () =>
      prisma.articulo.create({
        data: {
          TenantId: P,
          MarcaId: marca.Id,
          RubroId: rubro.Id,
          UnidadMedidaId: unidad.Id,
          IvaId: iva21.Id,
          Codigo: 1,
          CodigoBarra: "PROV005",
          Descripcion: "Artículo PROV-005",
          PrecioCosto: 0,
          ActivarLimiteVenta: false,
          LimiteVenta: 0,
          ActivarHoraVenta: false,
          HoraLimiteVentaDesde: new Date(0),
          HoraLimiteVentaHasta: new Date(0),
          PermiteStockNegativo: false,
          DescuentaStock: true,
          StockMinimo: 0,
          VencimientoDias: 0,
          EstaEliminado: false,
        },
      }),
  );
  F.articuloId = articulo.Id;
  await prisma.articulo.update({
    where: { Id: articulo.Id },
    data: { DescuentaStock: true, PermiteStockNegativo: false, EstaEliminado: false, EsCombo: false, TipoVenta: "UNIDAD" },
  });
  await prisma.precioLista.upsert({
    where: { ArticuloId_ListaPrecioId: { ArticuloId: articulo.Id, ListaPrecioId: lista.Id } },
    update: { PrecioFinal: PRECIO, PorcentajeGanancia: 0 },
    create: { TenantId: P, ArticuloId: articulo.Id, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: PRECIO },
  });
  const publicacion = {
    Visibilidad: "SOLO_CLIENTES" as const,
    NombreUnidadVenta: "Caja",
    UnidadesPorBulto: 6,
    CantidadMinima: 1,
    MultiploVenta: 1,
    MostrarStock: "EXACTO" as const,
    PermitePedirSinStock: false,
    EstaEliminado: false,
  };
  await prisma.publicacionArticulo.upsert({
    where: { ArticuloId: articulo.Id },
    update: publicacion,
    create: { TenantId: P, ArticuloId: articulo.Id, ...publicacion },
  });

  // Perfil del proveedor (depósito de pedidos) y vínculo APROBADO con la tienda
  const perfil = {
    DepositoPedidosId: F.depositoId,
    MontoMinimoPedido: 0,
    AceptaContraEntrega: true,
    AceptaAnticipado: false,
    DiasToleranciaDeudaVencida: 0,
    RevisarTodosLosPedidos: false,
    PermiteRetiro: false,
    UltimoNumeroPedido: 0,
  };
  await prisma.perfilProveedor.upsert({
    where: { TenantId: P },
    update: perfil,
    create: { TenantId: P, ...perfil },
  });
  await prisma.vinculoComercial.upsert({
    where: { ProveedorTenantId_TiendaTenantId: { ProveedorTenantId: P, TiendaTenantId: T } },
    update: { PersonaClienteId: cliente.Id, SucursalEntregaId: F.sucTiendaId, Estado: "APROBADO" },
    create: {
      ProveedorTenantId: P,
      TiendaTenantId: T,
      PersonaClienteId: cliente.Id,
      SucursalEntregaId: F.sucTiendaId,
      Estado: "APROBADO",
      Origen: "SOLICITUD",
    },
  });

  // Usuario administrador del proveedor: lo usa el POS (el resto solo lo anota en los eventos)
  const rol =
    (await prisma.perfiles.findFirst({ where: { TenantId: P, Descripcion: "PROV-005 Administrador" } })) ??
    (await prisma.perfiles.create({
      data: { TenantId: P, Descripcion: "PROV-005 Administrador", Tipo: "ADMINISTRADOR", EstaEliminado: false },
    }));
  let usuario = await prisma.usuario.findFirst({ where: { Nombre: LOGIN_ADMIN } });
  if (usuario && usuario.TenantId !== P) {
    throw new Error(`El usuario ${LOGIN_ADMIN} existe en otro comercio: no se toca`);
  }
  if (!usuario) {
    const persona = await prisma.persona.create({
      data: {
        TenantId: P,
        Apellido: "PROV-005",
        Nombre: "Admin",
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidad.Id,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Empleado.create({ data: { Id: persona.Id, Legajo: 9101 } });
    usuario = await prisma.usuario.create({
      data: {
        EmpleadoId: persona.Id,
        Nombre: LOGIN_ADMIN,
        EstaBloqueado: false,
        EstaEliminado: false,
        TenantId: P,
        AuthUserId: "prov005-conc-admin",
      },
    });
  } else if (usuario.EstaBloqueado || usuario.EstaEliminado) {
    usuario = await prisma.usuario.update({
      where: { Id: usuario.Id },
      data: { EstaBloqueado: false, EstaEliminado: false },
    });
  }
  F.admin = { id: usuario.Id, empleadoId: usuario.EmpleadoId };
  await prisma.perfilUsuario.createMany({
    data: [{ Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId: P }],
    skipDuplicates: true,
  });
  await prisma.usuarioSucursal.createMany({
    data: [{ UsuarioId: usuario.Id, SucursalId: F.depositoId, TenantId: P, EsDefault: true }],
    skipDuplicates: true,
  });
}

// ---------------------------------------------------------------------------
// Escenarios
// ---------------------------------------------------------------------------

describe.skipIf(!ACTIVO)(
  "PROV-005 T09: concurrencia de la reserva de stock (PostgreSQL de prueba)",
  { timeout: TIMEOUT },
  () => {
    beforeAll(async () => {
      if (process.env.DATABASE_URL === "postgresql://test:test@localhost:5432/test") {
        throw new Error(
          "DATABASE_URL es el valor por defecto de los tests: cargá el .env de la base de prueba antes de correr PEDIDOS_DB_TESTS=1",
        );
      }
      ({ default: prisma } = await import("@/DB/prisma"));
      M.crear = await import("@/lib/pedidos/crearPedido");
      M.stock = await import("@/lib/stock/disponible");
      M.crearVenta = await import("@/lib/ventas/crearVenta");
      M.servicios = await import("@/lib/services/comprobantes");
      M.handler = await import("@/lib/errors/handler");
      M.facturar = await import("@/lib/pedidos/facturarPedido");
      M.vencimiento = await import("@/lib/pedidos/vencimiento");
      M.lock = await import("@/lib/db/lock");

      // Los pedidos de una corrida anterior se borran ANTES de tocar el fixture
      const previo = await prisma.tenant.findFirst({ where: { Nombre: NOMBRE_PROVEEDOR, Tipo: "PROVEEDOR" } });
      if (previo) {
        F.proveedorId = previo.Id;
        const tienda = await prisma.tenant.findFirst({ where: { Nombre: NOMBRE_TIENDA, Tipo: "TIENDA" } });
        F.tiendaId = tienda?.Id ?? BigInt(0);
        await purgarPedidos();
        await purgarVentas();
      }
      await asegurarFixture();
      await resetear();

      const host = new URL(process.env.DATABASE_URL ?? "postgresql://?").host;
      anotar(
        `entorno: ${host}; proveedor "${NOMBRE_PROVEEDOR}" Id=${F.proveedorId}, tienda "${NOMBRE_TIENDA}" Id=${F.tiendaId}, artículo Id=${F.articuloId}`,
      );
    }, TIMEOUT);

    afterAll(async () => {
      if (prisma && F.proveedorId && process.env.PEDIDOS_DB_CONSERVAR !== "1") {
        await purgarPedidos();
        await purgarVentas();
        await configurarPerfil(false);
        await fijarStock(0);
      }
      anotar("fin de la corrida");
    }, TIMEOUT);

    beforeEach(async () => {
      await resetear();
    }, TIMEOUT);

    // Escenario 5, transversal: tras CADA escenario la reserva es coherente.
    afterEach(async () => {
      await verificarInvariantes();
    }, TIMEOUT);

    // -----------------------------------------------------------------------
    describe("0. Entorno de prueba", () => {
      it("la migración está aplicada y los comercios son los propios", async () => {
        const mig = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`
          SELECT migration_name, finished_at FROM "_prisma_migrations"
          WHERE migration_name = '20261216120000_pedidos_b2b'`;
        expect(mig).toHaveLength(1);
        expect(mig[0].finished_at).not.toBeNull();

        const comercios = await prisma.tenant.findMany({
          where: { Id: { in: [F.proveedorId, F.tiendaId] } },
          select: { Nombre: true, Tipo: true },
        });
        expect(comercios.map((c) => `${c.Tipo}:${c.Nombre}`).sort()).toEqual([
          `PROVEEDOR:${NOMBRE_PROVEEDOR}`,
          `TIENDA:${NOMBRE_TIENDA}`,
        ]);
        // El artículo y su stock son del proveedor propio
        const articulo = await prisma.articulo.findUniqueOrThrow({ where: { Id: F.articuloId } });
        expect(articulo.TenantId).toBe(F.proveedorId);
        const stock = await prisma.articuloStock.findUniqueOrThrow({ where: claveStock() });
        expect(stock.TenantId).toBe(F.proveedorId);
        expect(await contarPedidos()).toBe(0);
      });
    });

    // -----------------------------------------------------------------------
    describe("1. Último stock: dos pedidos a la vez", () => {
      it("uno reserva y el otro da 400 sin dejar pedido, evento ni número consumido", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          await fijarStock(1);

          const res = await Promise.all([enviar(1), enviar(1)]);
          anotar(`1a ronda ${ronda}, dos pedidos por el último stock: ${resumen(res)}`);

          const ganadores = res.filter((r) => r.ok);
          const perdedores = res.filter((r) => !r.ok);
          expect(ganadores).toHaveLength(1);
          expect(perdedores).toHaveLength(1);
          expect(perdedores[0].status, JSON.stringify(perdedores[0].body)).toBe(400);
          expect(JSON.stringify(perdedores[0].body)).toContain("SIN_STOCK");

          const creado = ganadores[0].valor!;
          expect(creado.estado).toBe("PENDIENTE");
          expect(creado.renglones[0]).toMatchObject({ reservada: 1, aReponer: 0 });

          // Del que falló no queda nada: ni pedido, ni renglones, ni evento
          expect(await contarPedidos()).toBe(1);
          expect(await prisma.detallePedidoB2B.count({ where: { Pedido: { ProveedorTenantId: F.proveedorId } } })).toBe(1);
          expect(await prisma.pedidoB2BEvento.count({ where: { TenantId: F.proveedorId } })).toBe(1);
          // El número del pedido fallido no se consumió (la transacción lo deshizo)
          expect(await ultimoNumero()).toBe(1);
          expect(creado.numero).toBe(1);

          expect(await estadoStock()).toEqual({ stock: 1, reservada: 1, disponible: 0 });
        }
      });

      it("ráfaga de 4 pedidos por 2 unidades: nunca se reserva más de lo que hay", async () => {
        await fijarStock(2);
        const res = await Promise.all([enviar(1), enviar(1), enviar(1), enviar(1)]);
        anotar(`1b ráfaga de 4 pedidos por 2 unidades: ${resumen(res)}`);

        const ok = res.filter((r) => r.ok);
        // Un pedido que no entra da 400 (sin stock) o, si esperó más de 5 s un lock, 409; nunca 500
        for (const r of res.filter((x) => !x.ok)) expect([400, 409], JSON.stringify(r.body)).toContain(r.status);
        expect(ok.length).toBeGreaterThanOrEqual(1);
        expect(ok.length).toBeLessThanOrEqual(2);

        expect(await contarPedidos()).toBe(ok.length);
        const s = await estadoStock();
        expect(s).toEqual({ stock: 2, reservada: ok.length, disponible: 2 - ok.length });
        // Los números de los pedidos creados son consecutivos: los fallidos no consumieron ninguno
        const numeros = (await prisma.pedidoB2B.findMany({ where: { ProveedorTenantId: F.proveedorId }, select: { NumeroPedido: true } }))
          .map((p) => p.NumeroPedido)
          .sort((a, b) => a - b);
        expect(numeros).toEqual(Array.from({ length: ok.length }, (_, i) => i + 1));
      });
    });

    // -----------------------------------------------------------------------
    describe("2. Venta del POS contra lo reservado", () => {
      it("el POS rechaza con 'Stock insuficiente' lo que está reservado por un pedido", async () => {
        await fijarStock(1);
        const pedido = await enviar(1);
        expect(pedido.ok, JSON.stringify(pedido.body)).toBe(true);

        const venta = await venderPOS(1);
        anotar(`2a POS contra lo reservado: ${venta.status} ${JSON.stringify(venta.body?.error?.message ?? venta.body)}`);
        expect(venta.ok).toBe(false);
        expect(venta.status).toBe(400);
        expect(JSON.stringify(venta.body)).toMatch(/Stock insuficiente/);

        // La venta rechazada no escribió nada: ni comprobante ni descuento de stock
        expect(await contarComprobantes()).toBe(0);
        expect(await estadoStock()).toEqual({ stock: 1, reservada: 1, disponible: 0 });
      });

      it("el POS vende lo que queda disponible y rechaza el resto (Stock - Reservada)", async () => {
        await fijarStock(3);
        await abrirCaja();
        const pedido = await enviar(2);
        expect(pedido.ok, JSON.stringify(pedido.body)).toBe(true);

        // Disponible = 3 - 2 = 1: dos unidades no entran, una sí
        const dos = await venderPOS(2);
        expect(dos.status).toBe(400);
        expect(JSON.stringify(dos.body)).toMatch(/Stock insuficiente/);
        expect(await estadoStock()).toEqual({ stock: 3, reservada: 2, disponible: 1 });

        const una = await venderPOS(1);
        expect(una.ok, JSON.stringify(una.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 2, reservada: 2, disponible: 0 });
        expect(await contarComprobantes()).toBe(1);

        // Ya no queda nada disponible
        const otra = await venderPOS(1);
        expect(otra.status).toBe(400);
        expect(await estadoStock()).toEqual({ stock: 2, reservada: 2, disponible: 0 });
        expect(await contarComprobantes()).toBe(1);
      });

      it("sin reservas el POS descuenta el stock como siempre (R9)", async () => {
        await fijarStock(1);
        await abrirCaja();
        const venta = await venderPOS(1);
        expect(venta.ok, JSON.stringify(venta.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 0, reservada: 0, disponible: 0 });
        const otra = await venderPOS(1);
        expect(otra.status).toBe(400);
        expect(JSON.stringify(otra.body)).toMatch(/Stock insuficiente/);
      });

      it("al cancelar el pedido, lo reservado vuelve a estar disponible para el POS", async () => {
        await fijarStock(1);
        await abrirCaja();
        const pedido = await enviar(1);
        expect(pedido.ok).toBe(true);
        expect((await venderPOS(1)).status).toBe(400);

        const cancelado = await cancelar(pedido.valor!.id);
        expect(cancelado.ok, JSON.stringify(cancelado.body)).toBe(true);
        const venta = await venderPOS(1);
        expect(venta.ok, JSON.stringify(venta.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 0, reservada: 0, disponible: 0 });
      });

      it("pedido y venta del POS a la vez por la última unidad: se la lleva uno solo", async () => {
        const resultados: string[] = [];
        for (let ronda = 1; ronda <= 4; ronda++) {
          if (ronda > 1) await resetear();
          await fijarStock(1);
          await abrirCaja();

          const [pedido, venta] = await Promise.all([enviar(1), venderPOS(1)]);
          anotar(`2e ronda ${ronda}, pedido=${pedido.status} (${pedido.ms} ms), venta POS=${venta.status} (${venta.ms} ms)`);

          // Exactamente uno se queda con la unidad
          expect([pedido.ok, venta.ok].filter(Boolean), `pedido=${JSON.stringify(pedido.body)} venta=${JSON.stringify(venta.body)}`).toHaveLength(1);
          const perdedor = pedido.ok ? venta : pedido;
          expect([400, 409], JSON.stringify(perdedor.body)).toContain(perdedor.status);

          if (pedido.ok) {
            resultados.push("pedido");
            expect(await estadoStock()).toEqual({ stock: 1, reservada: 1, disponible: 0 });
            expect(await contarComprobantes()).toBe(0);
          } else {
            resultados.push("POS");
            expect(await estadoStock()).toEqual({ stock: 0, reservada: 0, disponible: 0 });
            expect(await contarPedidos()).toBe(0);
            expect(await contarComprobantes()).toBe(1);
          }
        }
        anotar(`2e quién se llevó la última unidad en cada ronda: ${resultados.join(", ")}`);
      });
    });

    // -----------------------------------------------------------------------
    describe("3. Cancelar y rechazar liberan la reserva", () => {
      it("cancelar libera lo reservado y deja el pedido CANCELADO con su evento", async () => {
        await fijarStock(5);
        const pedido = await enviar(3);
        expect(pedido.ok, JSON.stringify(pedido.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 3, disponible: 2 });

        const r = await cancelar(pedido.valor!.id);
        expect(r.ok, JSON.stringify(r.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 0, disponible: 5 });

        const guardado = await pedidoDe(pedido.valor!.id);
        expect(guardado.Estado).toBe("CANCELADO");
        expect(guardado.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([0]);
        expect(guardado.Eventos.map((e) => e.Accion)).toEqual(["ENVIAR", "CANCELAR"]);
      });

      it("rechazar libera lo reservado, guarda el motivo y deja el pedido RECHAZADO", async () => {
        await fijarStock(5);
        const pedido = await enviar(4);
        expect(pedido.ok).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 4, disponible: 1 });

        const r = await rechazar(pedido.valor!.id, "Sin reparto esta semana");
        expect(r.ok, JSON.stringify(r.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 0, disponible: 5 });

        const guardado = await pedidoDe(pedido.valor!.id);
        expect(guardado.Estado).toBe("RECHAZADO");
        expect(guardado.MotivoRechazo).toBe("Sin reparto esta semana");
        expect(guardado.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([0]);
        expect(guardado.Eventos.map((e) => e.Accion)).toEqual(["ENVIAR", "RECHAZAR"]);
      });

      it("dos cancelaciones simultáneas del mismo pedido: una gana, la otra da 409 y se libera una sola vez", async () => {
        await fijarStock(5);
        const a = await enviar(3);
        const b = await enviar(2);
        expect(a.ok && b.ok).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 5, disponible: 0 });

        const res = await Promise.all([cancelar(a.valor!.id), cancelar(a.valor!.id)]);
        anotar(`3c dos cancelaciones simultáneas: ${resumen(res)}`);
        expect(res.filter((r) => r.ok)).toHaveLength(1);
        const perdedora = res.find((r) => !r.ok)!;
        expect(perdedora.status, JSON.stringify(perdedora.body)).toBe(409);

        // Si se hubiera liberado dos veces, la reserva del pedido B (2) se habría comido: queda intacta
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 2, disponible: 3 });
        expect((await pedidoDe(a.valor!.id)).Estado).toBe("CANCELADO");
        expect((await pedidoDe(b.valor!.id)).Estado).toBe("PENDIENTE");
        expect(await prisma.pedidoB2BEvento.count({ where: { PedidoId: BigInt(a.valor!.id), Accion: "CANCELAR" } })).toBe(1);
      });

      it("rechazar y cancelar a la vez: gana uno, el otro da 409 y se libera una sola vez", async () => {
        await fijarStock(5);
        const a = await enviar(3);
        const b = await enviar(2);
        expect(a.ok && b.ok).toBe(true);

        const [r, c] = await Promise.all([rechazar(a.valor!.id), cancelar(a.valor!.id)]);
        anotar(`3d rechazar vs cancelar: rechazar=${r.status} (${r.ms} ms), cancelar=${c.status} (${c.ms} ms)`);
        expect([r.ok, c.ok].filter(Boolean)).toHaveLength(1);
        const perdedora = r.ok ? c : r;
        expect(perdedora.status, JSON.stringify(perdedora.body)).toBe(409);

        expect(await estadoStock()).toEqual({ stock: 5, reservada: 2, disponible: 3 });
        const estado = (await pedidoDe(a.valor!.id)).Estado;
        expect(estado).toBe(r.ok ? "RECHAZADO" : "CANCELADO");
      });
    });

    // -----------------------------------------------------------------------
    describe("4. Aceptar y cancelar a la vez (pedido en revisión)", () => {
      /** Un pedido de 3 con revisión de todos los pedidos: queda EN_REVISION y sin reserva. */
      async function pedidoEnRevision() {
        await configurarPerfil(true);
        await fijarStock(5);
        const env = await enviar(3);
        expect(env.ok, JSON.stringify(env.body)).toBe(true);
        expect(env.valor!.estado).toBe("EN_REVISION");
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 0, disponible: 5 });
        return env.valor!.id;
      }

      it("el pedido en revisión no reserva; aceptarlo reserva lo disponible", async () => {
        const id = await pedidoEnRevision();
        const r = await aceptar(id);
        expect(r.ok, JSON.stringify(r.body)).toBe(true);
        expect(r.valor!.renglones[0]).toMatchObject({ reservada: 3, aReponer: 0 });
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 3, disponible: 2 });
        expect((await pedidoDe(id)).Estado).toBe("PENDIENTE");
      });

      it("aceptar y cancelar simultáneos: nunca quedan los dos efectos ni una reserva huérfana", async () => {
        const tally = { aceptado: 0, cancelado: 0, aceptadoYCancelado: 0 };
        for (let ronda = 1; ronda <= 6; ronda++) {
          if (ronda > 1) await resetear();
          const id = await pedidoEnRevision();

          const [a, c] = await Promise.all([aceptar(id), cancelar(id)]);
          const final = await pedidoDe(id);
          const s = await estadoStock();
          anotar(
            `4b ronda ${ronda}: aceptar=${a.status} (${a.ms} ms), cancelar=${c.status} (${c.ms} ms); final=${final.Estado}; reservada=${s.reservada}`,
          );

          // Al menos uno salió; el que no salió es un 409 (nunca 500)
          expect(a.ok || c.ok, `aceptar=${JSON.stringify(a.body)} cancelar=${JSON.stringify(c.body)}`).toBe(true);
          for (const r of [a, c]) if (!r.ok) expect(r.status, JSON.stringify(r.body)).toBe(409);

          const detalle = final.Detalles.map((d) => Number(d.CantidadReservada));
          if (final.Estado === "CANCELADO") {
            // Ganó la cancelación (o se aceptó y recién después se canceló): no queda nada reservado
            expect(c.ok).toBe(true);
            expect(s.reservada).toBe(0);
            expect(detalle).toEqual([0]);
            if (a.ok) tally.aceptadoYCancelado++;
            else tally.cancelado++;
          } else {
            // Ganó la aceptación: reserva completa y la cancelación no hizo nada
            expect(final.Estado).toBe("PENDIENTE");
            expect(a.ok).toBe(true);
            expect(c.ok).toBe(false);
            expect(s.reservada).toBe(3);
            expect(detalle).toEqual([3]);
            tally.aceptado++;
          }
          // Una sola transición de cada tipo en la línea de tiempo
          const acciones = final.Eventos.map((e) => e.Accion);
          expect(acciones.filter((x) => x === "ACEPTAR").length).toBe(a.ok ? 1 : 0);
          expect(acciones.filter((x) => x === "CANCELAR").length).toBe(c.ok ? 1 : 0);
        }
        anotar(`4b resultado de las 6 rondas: ${JSON.stringify(tally)}`);
      });

      it("dos aceptaciones simultáneas: una gana, la otra da 409 y no deja reserva de más", async () => {
        const id = await pedidoEnRevision();
        const res = await Promise.all([aceptar(id), aceptar(id)]);
        anotar(`4c dos aceptaciones simultáneas: ${resumen(res)}`);
        expect(res.filter((r) => r.ok)).toHaveLength(1);
        const perdedora = res.find((r) => !r.ok)!;
        expect(perdedora.status, JSON.stringify(perdedora.body)).toBe(409);

        // Con 5 en stock, si la segunda hubiera quedado con lo que sobraba (2) la reserva sería 5
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 3, disponible: 2 });
        expect((await pedidoDe(id)).Detalles.map((d) => Number(d.CantidadReservada))).toEqual([3]);
      });
    });

    // -----------------------------------------------------------------------
    describe("5. CantidadReservada nunca negativa", () => {
      it("liberar de más no baja de 0 (GREATEST) y el pedido igual se cancela bien", async () => {
        await fijarStock(5);
        const pedido = await enviar(3);
        expect(pedido.ok).toBe(true);

        const liberarDeMas = (cantidad: number) =>
          prisma.$transaction((tx) =>
            M.stock.liberar(tx, {
              tenantId: F.proveedorId,
              articuloId: F.articuloId,
              sucursalId: F.depositoId,
              cantidad,
            }),
          );
        await liberarDeMas(100);
        expect((await estadoStock()).reservada).toBe(0);
        await liberarDeMas(1);
        expect((await estadoStock()).reservada).toBe(0);

        // El renglón todavía figura con 3 reservadas: cancelar libera 3 sobre 0 y sigue en 0
        const r = await cancelar(pedido.valor!.id);
        expect(r.ok, JSON.stringify(r.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 5, reservada: 0, disponible: 5 });
      });

      it("tormenta de cancelaciones y rechazos sobre 3 pedidos: la reserva queda igual a lo que sigue pendiente", async () => {
        await fijarStock(6);
        const pedidos = [await enviar(2), await enviar(2), await enviar(2)];
        expect(pedidos.every((p) => p.ok)).toBe(true);
        const [a, b, c] = pedidos.map((p) => p.valor!.id);
        expect(await estadoStock()).toEqual({ stock: 6, reservada: 6, disponible: 0 });

        const ops = {
          a1: cancelar(a),
          a2: cancelar(a),
          b1: rechazar(b),
          b2: rechazar(b),
          c1: cancelar(c),
          c2: rechazar(c),
        };
        const res = Object.fromEntries(
          await Promise.all(Object.entries(ops).map(async ([k, p]) => [k, await p] as const)),
        ) as Record<keyof typeof ops, Res>;
        anotar(
          `5b tormenta: ${Object.entries(res).map(([k, r]) => `${k}=${r.status}`).join(", ")}`,
        );

        // Cada pedido lo cierra como mucho una operación; las demás son 409 (nunca 500)
        for (const [k, r] of Object.entries(res)) {
          if (!r.ok) expect(r.status, `${k}: ${JSON.stringify(r.body)}`).toBe(409);
        }
        for (const [x, y] of [["a1", "a2"], ["b1", "b2"], ["c1", "c2"]] as const) {
          expect([res[x].ok, res[y].ok].filter(Boolean).length).toBeLessThanOrEqual(1);
        }

        // Lo reservado es exactamente lo que sigue PENDIENTE
        const pendientes = await prisma.pedidoB2B.findMany({
          where: { ProveedorTenantId: F.proveedorId, Estado: "PENDIENTE" },
          select: { Id: true },
        });
        const s = await estadoStock();
        expect(s.reservada).toBe(pendientes.length * 2);
        expect(s.reservada).toBeGreaterThanOrEqual(0);
        expect(s.disponible).toBe(6 - pendientes.length * 2);
      });
    });

    // -----------------------------------------------------------------------
    // SPEC-PROV-006 T07 (D18)
    // -----------------------------------------------------------------------

    /** Con caja abierta, envía un pedido PENDIENTE de `cantidad` con `stock` en el depósito. */
    async function pedidoPendiente(stock: number, cantidad: number) {
      await fijarStock(stock);
      await abrirCaja();
      const env = await enviar(cantidad);
      expect(env.ok, JSON.stringify(env.body)).toBe(true);
      expect(env.valor!.estado).toBe("PENDIENTE");
      expect(await estadoStock()).toEqual({ stock, reservada: cantidad, disponible: stock - cantidad });
      return env.valor!.id;
    }

    const acciones = (p: Awaited<ReturnType<typeof pedidoDe>>) => p.Eventos.map((e) => e.Accion);

    // -----------------------------------------------------------------------
    describe("6. Facturar el mismo pedido dos veces a la vez (D18, R2, R4)", () => {
      it("queda una sola venta, la otra da 409 'ya fue facturado', el stock baja una vez y la reserva queda en 0", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const id = await pedidoPendiente(5, 2);

          const res = await Promise.all([
            facturarPedidoPOS(id, { cantidad: 2 }),
            facturarPedidoPOS(id, { cantidad: 2 }),
          ]);
          anotar(`6a ronda ${ronda}, dos facturaciones del mismo pedido: ${resumen(res)}`);

          const ganadoras = res.filter((r) => r.ok);
          const perdedoras = res.filter((r) => !r.ok);
          expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
          expect(perdedoras).toHaveLength(1);
          expect(perdedoras[0].status, JSON.stringify(perdedoras[0].body)).toBe(409);
          expect(JSON.stringify(perdedoras[0].body)).toContain("Este pedido ya fue facturado");

          // Una sola venta
          const venta = ganadoras[0].valor!.comprobante;
          expect(await contarComprobantes()).toBe(1);

          // El stock bajó una sola vez (R9) y la reserva quedó en 0 (R4)
          expect(await estadoStock()).toEqual({ stock: 3, reservada: 0, disponible: 3 });

          // El pedido quedó FACTURADO con la factura que ganó y una sola transición FACTURAR
          const guardado = await pedidoDe(id);
          expect(guardado.Estado).toBe("FACTURADO");
          expect(guardado.ComprobanteVentaId).toBe(venta.Id);
          expect(guardado.UsuarioFacturacionId).toBe(F.admin.id);
          expect(guardado.FechaFacturacion).not.toBeNull();
          expect(guardado.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([0]);
          expect(guardado.Detalles.map((d) => Number(d.CantidadFacturada))).toEqual([2]);
          expect(acciones(guardado).filter((a) => a === "FACTURAR")).toHaveLength(1);
        }
      });

      it("ráfaga de 3 facturaciones: una gana y las otras dan 409 (nunca 500), sin doble descuento", async () => {
        const id = await pedidoPendiente(5, 2);
        const res = await Promise.all([
          facturarPedidoPOS(id, { cantidad: 2 }),
          facturarPedidoPOS(id, { cantidad: 2 }),
          facturarPedidoPOS(id, { cantidad: 2 }),
        ]);
        anotar(`6b ráfaga de 3 facturaciones del mismo pedido: ${resumen(res)}`);

        expect(res.filter((r) => r.ok), JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
        for (const r of res.filter((x) => !x.ok)) {
          expect(r.status, JSON.stringify(r.body)).toBe(409);
          expect(JSON.stringify(r.body)).toContain("Este pedido ya fue facturado");
        }
        expect(await contarComprobantes()).toBe(1);
        expect(await estadoStock()).toEqual({ stock: 3, reservada: 0, disponible: 3 });
        const guardado = await pedidoDe(id);
        expect(guardado.Estado).toBe("FACTURADO");
        expect(acciones(guardado).filter((a) => a === "FACTURAR")).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    describe("7. La tarea de reservas corrida dos veces a la vez (D18, R5)", () => {
      it("una sola liberación y un solo RESERVA_VENCIDA; el otro pedido conserva su reserva", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          await fijarStock(5);
          const a = await enviar(2);
          const b = await enviar(1);
          expect(a.ok && b.ok, JSON.stringify([a.body, b.body])).toBe(true);
          expect(await estadoStock()).toEqual({ stock: 5, reservada: 3, disponible: 2 });

          // El pedido A venció ayer; el B no vence (conserva el vencimiento del perfil)
          await prisma.pedidoB2B.update({
            where: { Id: BigInt(a.valor!.id) },
            data: { ReservaVenceEn: new Date(Date.now() - 24 * 60 * 60 * 1000), ReservaVencida: false },
          });

          // Cada corrida abre su propia transacción, como el cron
          const ahora = new Date();
          const liberar = () =>
            correr(() =>
              prisma.$transaction(
                async (tx) => {
                  await M.lock.configurarTimeoutLocks(tx);
                  return M.vencimiento.liberarReservaVencida(tx, a.valor!.id, ahora);
                },
                { timeout: 15_000, maxWait: 10_000 },
              ),
            );
          const res = await Promise.all([liberar(), liberar()]);
          anotar(`7a ronda ${ronda}, tarea de reservas dos veces a la vez: ${resumen(res)}`);

          expect(res.every((r) => r.ok), JSON.stringify(res.map((r) => r.body))).toBe(true);
          expect(res.filter((r) => r.valor?.liberado)).toHaveLength(1);

          // Se liberó una sola vez: bajaron 2 de la reserva (si fueran dos veces, el pedido B se comería)
          expect(await estadoStock()).toEqual({ stock: 5, reservada: 1, disponible: 4 });

          const A = await pedidoDe(a.valor!.id);
          expect(A.Estado).toBe("PENDIENTE");
          expect(A.ReservaVencida).toBe(true);
          expect(A.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([0]);
          expect(acciones(A).filter((x) => x === "RESERVA_VENCIDA")).toHaveLength(1);
          expect(await prisma.pedidoB2BEvento.count({ where: { TenantId: F.proveedorId, Accion: "RESERVA_VENCIDA" } })).toBe(1);

          const B = await pedidoDe(b.valor!.id);
          expect(B.Estado).toBe("PENDIENTE");
          expect(B.ReservaVencida).toBe(false);
          expect(B.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([1]);

          // Una tercera corrida, ya sin carrera, tampoco repite nada
          const otra = await liberar();
          expect(otra.ok, JSON.stringify(otra.body)).toBe(true);
          expect(otra.valor).toEqual({ liberado: false });
          expect(await estadoStock()).toEqual({ stock: 5, reservada: 1, disponible: 4 });
          expect(await prisma.pedidoB2BEvento.count({ where: { TenantId: F.proveedorId, Accion: "RESERVA_VENCIDA" } })).toBe(1);
        }
      });
    });

    // -----------------------------------------------------------------------
    describe("8. Una venta de pedido que falla no cambia nada (D18, R1)", () => {
      /** El pedido sigue PENDIENTE con su reserva, el stock no bajó y no quedó ni comprobante ni cobro. */
      async function verificarSinCambios(id: number, stock: number, cantidad: number) {
        const guardado = await pedidoDe(id);
        expect(guardado.Estado).toBe("PENDIENTE");
        expect(guardado.ComprobanteVentaId).toBeNull();
        expect(guardado.FechaFacturacion).toBeNull();
        expect(guardado.UsuarioFacturacionId).toBeNull();
        expect(guardado.ReservaVencida).toBe(false);
        // Renglones: la reserva intacta, nada facturado y ningún renglón agregado
        expect(guardado.Detalles).toHaveLength(1);
        expect(guardado.Detalles.map((d) => Number(d.CantidadReservada))).toEqual([cantidad]);
        expect(guardado.Detalles.map((d) => Number(d.CantidadFacturada))).toEqual([0]);
        // Línea de tiempo: solo el alta
        expect(acciones(guardado)).toEqual(["ENVIAR"]);
        // Stock y reserva del depósito
        expect(await estadoStock()).toEqual({ stock, reservada: cantidad, disponible: stock - cantidad });
        // Ni comprobante, ni cobro, ni link
        expect(await contarComprobantes()).toBe(0);
        expect(await prisma.formaPago.count({ where: { TenantId: F.proveedorId } })).toBe(0);
        expect(await prisma.enlaceComprobante.count({ where: { TenantId: F.proveedorId } })).toBe(0);
      }

      it("falla después de crear el comprobante y pasar el pedido a FACTURADO (alConfirmar): se revierte todo", async () => {
        const id = await pedidoPendiente(5, 2);
        const venta = await facturarPedidoPOS(id, { cantidad: 2, fallar: "alConfirmar" });
        anotar(`8a falla en alConfirmar: ${venta.status} ${JSON.stringify(venta.body?.error?.message ?? venta.body)}`);
        expect(venta.ok).toBe(false);
        expect(venta.status).toBe(409);
        expect(JSON.stringify(venta.body)).toContain("Falla forzada de la prueba");
        await verificarSinCambios(id, 5, 2);

        // El pedido sigue siendo facturable: el reintento sale bien y baja el stock una sola vez
        const reintento = await facturarPedidoPOS(id, { cantidad: 2 });
        expect(reintento.ok, JSON.stringify(reintento.body)).toBe(true);
        expect(await estadoStock()).toEqual({ stock: 3, reservada: 0, disponible: 3 });
        expect(await contarComprobantes()).toBe(1);
        expect((await pedidoDe(id)).Estado).toBe("FACTURADO");
      });

      it("falla después de liberar la reserva (antesDeComprobante): la reserva liberada vuelve", async () => {
        const id = await pedidoPendiente(5, 2);
        const venta = await facturarPedidoPOS(id, { cantidad: 2, fallar: "antesDeComprobante" });
        anotar(`8b falla en antesDeComprobante: ${venta.status} ${JSON.stringify(venta.body?.error?.message ?? venta.body)}`);
        expect(venta.ok).toBe(false);
        expect(venta.status).toBe(409);
        expect(JSON.stringify(venta.body)).toContain("Falla forzada de la prueba");
        await verificarSinCambios(id, 5, 2);
      });

      it("formas de pago que no suman el total: 400 y el pedido queda como estaba", async () => {
        const id = await pedidoPendiente(5, 2);
        const venta = await facturarPedidoPOS(id, { cantidad: 2, montoPago: 50 });
        anotar(`8c formas de pago que no suman: ${venta.status} ${JSON.stringify(venta.body?.error?.message ?? venta.body)}`);
        expect(venta.ok).toBe(false);
        expect(venta.status).toBe(400);
        expect(JSON.stringify(venta.body)).toMatch(/no coincide con el total/);
        await verificarSinCambios(id, 5, 2);
      });

      it("más cantidad que el stock con la reserva propia: 400 'Stock insuficiente' y el pedido queda como estaba", async () => {
        // Stock 2, todo reservado por este pedido: facturar 3 no alcanza ni con la reserva propia
        const id = await pedidoPendiente(2, 2);
        const venta = await facturarPedidoPOS(id, { cantidad: 3 });
        anotar(`8d sin stock: ${venta.status} ${JSON.stringify(venta.body?.error?.message ?? venta.body)}`);
        expect(venta.ok).toBe(false);
        expect(venta.status).toBe(400);
        expect(JSON.stringify(venta.body)).toMatch(/Stock insuficiente/);
        await verificarSinCambios(id, 2, 2);
      });
    });
  },
);
