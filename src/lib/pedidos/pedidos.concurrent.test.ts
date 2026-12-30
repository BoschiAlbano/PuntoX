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
 *
 * SPEC-PROV-008 T13 (R1, R9, R11, R12, D15, D18): la sección 9 prueba contra la base real las
 * entregas: dos marcas de la misma parada, dos entregas en el local, las dos últimas paradas
 * de una carga, el rollback de una parada y dos resoluciones del mismo pendiente para la caja.
 * Las ventas de esa sección son FACTURAS B a cuenta corriente (contra entrega, sin ARCA: está
 * mockeada como deshabilitada) para que haya una factura que cobrar y una NC que emitir. Además
 * de lo de arriba, la limpieza borra, solo del proveedor propio, los pendientes para la caja,
 * las paradas y las cargas (antes que los pedidos), y lo que dejan las NC y los recibos
 * (`Comprobante_NotaCredito`, `Comprobante_CuentaCorriente`, `FormaPago_CtaCte`...) y las
 * bajas (`BajaArticulo` y `MotivoBajas`) junto con las ventas. La numeración de cargas
 * (`UltimoNumeroCarga`) se reinicia con la de pedidos. Necesita aplicada la migración
 * `20261217180000_entregas`.
 *
 * SPEC-PROV-009 T14 (R3, R11, D15, D16, D21): la sección 10 prueba contra la base real la recepción en la
 * tienda: dos "Confirmar recepción" simultáneas del mismo pedido (y una ráfaga de tres) dejan una sola
 * compra, un solo movimiento de stock y un solo evento `RECEPCION_CONFIRMADA`; y dos "Registrar pago"
 * simultáneos del mismo cobro del proveedor dejan un solo pago (tipo 9) con su `CobroProveedorId`. Usan
 * `confirmarRecepcion()` y `registrarPagoPendiente()` reales sobre los mismos comercios propios. Como la
 * tienda propia no tenía datos, la sección CREA los suyos (artículo, proveedor local, administrador con
 * su perfil, caja y asociación) y los BORRA todos al terminar (salvo `PEDIDOS_DB_CONSERVAR=1`): la tienda
 * queda sin artículos, usuarios, compras, cajas ni asociaciones, como antes. Un perdedor puede salir por
 * el mensaje de la regla ("Este pedido ya se recibió", "Ese pago ya está registrado") o, con la latencia
 * de la base remota, por el tiempo de espera de un lock (409 de concurrencia): las dos son válidas.
 *
 * SPEC-STOCK-002 T10 (A2, R1 a R3): la sección 11 comprueba que la base descuenta, reserva y
 * libera cantidades de 3 decimales exactas, y que dos ventas a la vez por 0,355 con 0,355 en
 * stock las gana una sola. Usa el mismo artículo propio y la misma limpieza. Necesita aplicada
 * la migración `20261222230000_stock_tres_decimales`.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { appendFileSync } from "node:fs";
import { TIPO_COMPROBANTE_COMPRA, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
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
  // SPEC-PROV-008 T13
  parada: typeof import("@/lib/entregas/parada");
  cargas: typeof import("@/lib/entregas/carga");
  pendientes: typeof import("@/lib/entregas/pendientes");
  cc: typeof import("@/lib/cuentaCorriente");
  // SPEC-CALLE-003 T13
  paradaCalle: typeof import("@/lib/calle/parada");
  // SPEC-PROV-009 T14
  recepcion: typeof import("@/lib/marketplace/recepcion/confirmar");
  pendientesTienda: typeof import("@/lib/marketplace/recepcion/pendientes");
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
  return { stock, reservada, disponible: Math.round((stock - reservada) * 1000) / 1000 };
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

/**
 * Borra los pedidos del proveedor propio: lo que cuelga de ellos (pendientes para la caja y
 * paradas, SPEC-PROV-008), eventos, detalles, pedidos y, ya sin pedidos que las apunten, las cargas.
 * Va ANTES de `purgarVentas()`: las paradas y los pedidos apuntan a la NC, al cobro y a la factura.
 */
async function purgarPedidos() {
  await prisma.pendienteCaja.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.operacionCalle.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.paradaReparto.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.pedidoB2BEvento.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId: F.proveedorId } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId: F.proveedorId } });
  await prisma.reparto.deleteMany({ where: { TenantId: F.proveedorId } });
}

/** Borra lo que dejaron las ventas del POS en el proveedor propio. */
async function purgarVentas() {
  const t = F.proveedorId;
  // Entregas (T13): lo de la cuenta corriente va antes que las formas de pago y los movimientos
  await prisma.formaPago_CtaCte.deleteMany({ where: { FormaPago: { TenantId: t } } });
  await prisma.comprobante_CuentaCorriente.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.rendicionCalle.deleteMany({ where: { TenantId: t } });
  await prisma.movimiento_CuentaCorriente.deleteMany({ where: { Movimiento: { TenantId: t } } });
  await prisma.formaPago.deleteMany({ where: { TenantId: t } });
  await prisma.movimiento.deleteMany({ where: { TenantId: t } });
  await prisma.detalleCaja.deleteMany({ where: { TenantId: t } });
  await prisma.detalleComprobante.deleteMany({ where: { TenantId: t } });
  await prisma.enlaceComprobante.deleteMany({ where: { TenantId: t } });
  // Las NC y las devoluciones de las entregas apuntan a la factura y a sí mismas (T13)
  await prisma.comprobante_NotaCredito.deleteMany({
    where: { Comprobante_Comprobante_NotaCredito_IdToComprobante: { TenantId: t } },
  });
  await prisma.comprobante_Devolucion.deleteMany({
    where: { Comprobante_Comprobante_Devolucion_IdToComprobante: { TenantId: t } },
  });
  await prisma.comprobante_Factura.deleteMany({ where: { Comprobante: { TenantId: t } } });
  // Las ventas de pedido de las pruebas son presupuestos (T07)
  await prisma.comprobante_Presupuesto.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.comprobante_Remito.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.comprobante.deleteMany({ where: { TenantId: t } });
  await prisma.caja.deleteMany({ where: { TenantId: t } });
  await prisma.contador.deleteMany({ where: { TenantId: t } });
  // Bajas de rotura y vencido en reparto (T13): primero las bajas, después sus motivos
  await prisma.bajaArticulo.deleteMany({ where: { TenantId: t } });
  await prisma.motivoBajas.deleteMany({ where: { TenantId: t } });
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
    // Las cargas del proveedor propio se borran con los pedidos: la numeración también arranca en 0
    data: { UltimoNumeroPedido: 0, UltimoNumeroCarga: 0, RevisarTodosLosPedidos: revisarTodos },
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
      M.parada = await import("@/lib/entregas/parada");
      M.paradaCalle = await import("@/lib/calle/parada");
      M.cargas = await import("@/lib/entregas/carga");
      M.pendientes = await import("@/lib/entregas/pendientes");
      M.cc = await import("@/lib/cuentaCorriente");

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
          verificarPerdedor(perdedoras[0], /Este pedido ya fue facturado/, `6a ronda ${ronda}`);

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

      it("el preventista agrega mientras la caja factura: nunca queda algo agregado sin control ni reservado (SPEC-CALLE-002)", async () => {
        const { agregarAlPedido } = await import("@/lib/pedidos/agregar");
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const id = await pedidoPendiente(5, 2);
          const agregar = () =>
            correr(() =>
              prisma.$transaction(
                (tx) =>
                  agregarAlPedido(tx, {
                    proveedorTenantId: F.proveedorId,
                    pedidoId: BigInt(id),
                    usuarioId: F.admin.id,
                    renglones: [{ articuloId: Number(F.articuloId), cantidad: 1 }],
                  }),
                { timeout: 30_000, maxWait: 20_000 },
              ),
            );
          const [factura, agregado] = await Promise.all([facturarPedidoPOS(id, { cantidad: 2 }), agregar()]);
          anotar(`6c ronda ${ronda}, facturar y agregar a la vez: ${resumen([factura, agregado])}`);

          expect(factura.ok, JSON.stringify(factura.body)).toBe(true);
          if (!agregado.ok) verificarPerdedor(agregado, /factur/i, `6c ronda ${ronda}`);
          const guardado = await pedidoDe(id);
          expect(guardado.Estado).toBe("FACTURADO");
          expect(guardado.Detalles.reduce((t, d) => t + Number(d.CantidadPedida), 0)).toBe(agregado.ok ? 3 : 2);
          expect(await contarComprobantes()).toBe(1);
          // Lo que no entró en la factura no queda reservado
          expect(await estadoStock()).toEqual({ stock: 3, reservada: 0, disponible: 3 });
          // Con el pedido ya facturado, siempre 409
          verificarPerdedor(await agregar(), /factur/i, `6c ronda ${ronda}, después`);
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
          verificarPerdedor(r, /Este pedido ya fue facturado/, "6b");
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

    // -----------------------------------------------------------------------
    // SPEC-PROV-008 T13 (R1, R9, R11, R12, D15, D18): entregas
    // -----------------------------------------------------------------------

    /** Las transacciones de armar y sacar una carga: con la latencia de la base remota, 5 s no alcanzan. */
    const TX_LARGA = { timeout: 60_000, maxWait: 30_000 };

    type ParamsMarcar = Parameters<typeof import("@/lib/entregas/parada").marcarParada>[0];
    type ResultadoMarca = Awaited<ReturnType<typeof import("@/lib/entregas/parada").marcarParada>>;

    /** Marca una parada como lo hace la ruta: el usuario administrador del proveedor propio. */
    const marcar = (paradaId: number, p: Omit<ParamsMarcar, "tenantId" | "usuarioId" | "paradaId">) =>
      correr<ResultadoMarca>(() =>
        M.parada.marcarParada({ tenantId: F.proveedorId, usuarioId: F.admin.id, paradaId, ...p }),
      );

    /** Entrega en el local (sin carga ni parada). */
    const entregarLocal = (
      pedidoId: number,
      p: { cobro?: { monto: number; formasPago: { tipoPago: number; monto: number }[] } | null } = {},
    ) =>
      correr(() =>
        M.parada.entregarEnLocal({
          tenantId: F.proveedorId,
          usuarioId: F.admin.id,
          pedidoId,
          resultado: "ENTREGADO",
          cobro: p.cobro ?? null,
          retiroNombre: "Ana",
        }),
      );

    /** Resuelve un pendiente para la caja con la caja abierta del depósito. */
    const resolver = (pendienteId: number | bigint) =>
      correr(() =>
        M.pendientes.resolverPendiente({
          tenantId: F.proveedorId,
          usuarioId: F.admin.id,
          sucursalId: F.depositoId,
          pendienteId,
        }),
      );

    /** Cobro en efectivo por `monto`. */
    const efectivo = (monto: number) => ({ monto, formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto }] });

    /**
     * Factura B a cuenta corriente de `cantidad` unidades del artículo propio, como la deja el POS para
     * un pedido contra entrega (`permitirCtaCteSinActivar` y sin vencimiento): hay una deuda que cobrar
     * y una factura que acreditar. Va por `prepararVentaPedido()` + `crearVenta()` reales, sin ARCA.
     */
    function facturarParaEntrega(pedidoId: number, cantidad: number) {
      const total = PRECIO * cantidad;
      ventasHechas = true;
      return correr<VentaCreada>(async () => {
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
          formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: total }],
        });
        const preparada = await M.facturar.prepararVentaPedido(prisma, {
          tenantId: F.proveedorId,
          usuarioId: F.admin.id,
          sucursalId: F.depositoId,
          pedidoId,
          datosVenta: datos,
        });
        return M.crearVenta.crearVenta({
          tenantId: F.proveedorId,
          usuarioId: F.admin.id,
          empleadoId: F.admin.empleadoId,
          sucursalId: F.depositoId,
          datos,
          opciones: preparada.opciones,
          alConfirmar: preparada.alConfirmar,
        });
      });
    }

    /**
     * Un pedido FACTURADO por cada cantidad (contra entrega, factura B a cuenta corriente), con la caja
     * del depósito abierta y `sobrante` unidades que no entran en ningún pedido.
     */
    async function pedidosFacturados(cantidades: number[], sobrante = 3) {
      const total = cantidades.reduce((s, c) => s + c, 0);
      await fijarStock(total + sobrante);
      const cajaId = await abrirCaja();
      const ids: number[] = [];
      for (const c of cantidades) {
        const env = await enviar(c);
        expect(env.ok, JSON.stringify(env.body)).toBe(true);
        ids.push(env.valor!.id);
      }
      const facturas: bigint[] = [];
      for (const [i, id] of ids.entries()) {
        const venta = await facturarParaEntrega(id, cantidades[i]);
        expect(venta.ok, JSON.stringify(venta.body)).toBe(true);
        facturas.push(venta.valor!.comprobante.Id);
      }
      // La factura bajó el stock una sola vez y la reserva quedó en 0
      expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
      return { ids, facturas, cajaId, sobrante };
    }

    /** Arma una carga con esos pedidos y la saca ("Salió"): queda EN_CURSO con una parada por pedido. */
    async function cargaEnCurso(pedidoIds: number[]) {
      const armada = await prisma.$transaction(
        (tx) =>
          M.cargas.armarCarga(tx, {
            tenantId: F.proveedorId,
            usuarioId: F.admin.id,
            pedidoIds,
            fecha: M.cc.hoyArgentina(),
          }),
        TX_LARGA,
      );
      await prisma.$transaction(
        (tx) => M.cargas.salioCarga(tx, { tenantId: F.proveedorId, repartoId: armada.reparto.Id }),
        TX_LARGA,
      );
      const paradas = await prisma.paradaReparto.findMany({
        where: { RepartoId: armada.reparto.Id },
        select: { Id: true, PedidoId: true },
      });
      const paradaDe = (pedidoId: number) => Number(paradas.find((p) => p.PedidoId === BigInt(pedidoId))!.Id);
      return { repartoId: armada.reparto.Id, paradaDe };
    }

    // --- lecturas de verificación de las entregas ---

    const paradaFila = (id: number) => prisma.paradaReparto.findUniqueOrThrow({ where: { Id: BigInt(id) } });
    const cargaFila = (id: bigint) => prisma.reparto.findUniqueOrThrow({ where: { Id: id } });
    const cajaFila = (id: bigint) => prisma.caja.findUniqueOrThrow({ where: { Id: id } });
    const facturaFila = (id: bigint) => prisma.comprobante.findUniqueOrThrow({ where: { Id: id } });
    const contarTipo = (tipo: number) =>
      prisma.comprobante.count({ where: { TenantId: F.proveedorId, TipoComprobante: tipo } });
    const contarRecibos = () => contarTipo(TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE);
    const contarNC = () => contarTipo(TIPO_COMPROBANTE_VENTA.NOTA_CREDITO);
    const contarBajas = () => prisma.bajaArticulo.count({ where: { TenantId: F.proveedorId } });
    const contarMotivosBaja = () => prisma.motivoBajas.count({ where: { TenantId: F.proveedorId } });
    const contarPendientes = () => prisma.pendienteCaja.count({ where: { TenantId: F.proveedorId } });
    const contarEventos = (pedidoId: number, accion: string) =>
      prisma.pedidoB2BEvento.count({
        where: { TenantId: F.proveedorId, PedidoId: BigInt(pedidoId), Accion: accion as never },
      });
    const detalleIdDe = async (pedidoId: number) => Number((await pedidoDe(pedidoId)).Detalles[0].Id);

    /** Lo cobrado y aplicado a esa factura (recibos con `FacturaImputadaId`). */
    async function cobrosDeFactura(facturaId: bigint) {
      const filas = await prisma.comprobante_CuentaCorriente.findMany({
        where: { FacturaImputadaId: facturaId },
        select: { Id: true, Comprobante: { select: { Total: true } } },
      });
      return { cantidad: filas.length, total: filas.reduce((s, f) => s + Number(f.Comprobante.Total), 0) };
    }

    /** Lo que falta cobrar de la factura del pedido (el "monto a cobrar" de la lista de entregas, PD5). */
    async function aCobrar(pedidoId: number) {
      const p = await pedidoDe(pedidoId);
      const montos = await M.cargas.montosACobrar(prisma, F.proveedorId, [
        {
          pedidoId: p.Id,
          clienteId: p.PersonaClienteId,
          comprobanteId: p.ComprobanteVentaId,
          condicionPago: p.CondicionPago,
        },
      ]);
      return montos.get(p.Id.toString()) ?? 0;
    }

    /**
     * El que pierde la carrera: 409 sin haber registrado nada. Lleva el mensaje de la regla ("Ya estaba
     * marcada por…") salvo que haya esperado más de 5 s el lock de la fila o de la caja: entonces
     * `handleError` lo convierte en el 409 de concurrencia, que también es válido y se anota.
     */
    function verificarPerdedor(r: Res, mensaje: RegExp, etiqueta: string) {
      expect(r.ok, `${etiqueta}: tendría que haber perdido`).toBe(false);
      expect(r.status, `${etiqueta}: ${JSON.stringify(r.body)}`).toBe(409);
      if (r.body?.error?.details?.motivo === "CONCURRENCIA") {
        anotar(`${etiqueta}: el perdedor salió por el tiempo de espera de un lock (${r.ms} ms), no por el mensaje de la regla`);
      } else {
        expect(JSON.stringify(r.body), etiqueta).toMatch(mensaje);
      }
    }

    // -----------------------------------------------------------------------
    describe("9. Entregas: paradas, entrega en el local y pendientes para la caja (T13)", () => {
      it("la migración de entregas está aplicada", async () => {
        const mig = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`
          SELECT migration_name, finished_at FROM "_prisma_migrations"
          WHERE migration_name = '20261217180000_entregas'`;
        expect(mig).toHaveLength(1);
        expect(mig[0].finished_at).not.toBeNull();
        expect(await contarPendientes()).toBe(0);
        expect(await prisma.reparto.count({ where: { TenantId: F.proveedorId } })).toBe(0);
      });

      // ---------------------------------------------------------------------
      it("9a. dos marcas simultáneas 'Entregado' con cobro en efectivo: gana una, la otra da 409 y la factura se cobra una sola vez (R9)", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const { ids, facturas, cajaId, sobrante } = await pedidosFacturados([2]);
          const [id] = ids;
          const facturaId = facturas[0];
          const { repartoId, paradaDe } = await cargaEnCurso(ids);
          const paradaId = paradaDe(id);
          expect(await aCobrar(id)).toBe(200);

          const marca = () => marcar(paradaId, { resultado: "ENTREGADO", cobro: efectivo(200) });
          const res = await Promise.all([marca(), marca()]);
          anotar(`9a ronda ${ronda}, dos marcas de la misma parada con cobro: ${resumen(res)}`);

          const ganadoras = res.filter((r) => r.ok);
          expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
          verificarPerdedor(res.find((r) => !r.ok)!, /Ya estaba marcada por/, "9a");

          // Lo que devolvió la que ganó: entregado, cobrado entero, sin NC ni pendientes y carga cerrada
          const gano = ganadoras[0].valor!;
          expect(gano.estadoPedido).toBe("ENTREGADO");
          expect(gano.notaCredito).toBeNull();
          expect(gano.pendientes).toEqual([]);
          expect(gano.bajas).toBe(0);
          expect(gano.cobro).toMatchObject({ aplicado: 200, excedente: 0, excedenteId: null });
          expect(gano.cobro!.aplicadoId).not.toBeNull();
          expect(gano.cargaCerrada).toBe(true);

          // Un solo recibo, aplicado a la factura, y la factura queda en 0 (no se cobra dos veces)
          expect(await contarRecibos()).toBe(1);
          expect(await cobrosDeFactura(facturaId)).toEqual({ cantidad: 1, total: 200 });
          expect(await aCobrar(id)).toBe(0);
          // El efectivo entró una sola vez en la caja del depósito (la venta fue a cuenta corriente)
          expect(Number((await cajaFila(cajaId)).TotalEntradaEfectivo)).toBe(200);

          // La parada y el pedido, una sola vez
          const parada = await paradaFila(paradaId);
          expect(parada.Resultado).toBe("ENTREGADO");
          expect(parada.UsuarioResultadoId).toBe(F.admin.id);
          expect(parada.FechaResultado).not.toBeNull();
          expect(parada.NotaCreditoId).toBeNull();
          expect(parada.CobroId).toBe(BigInt(gano.cobro!.aplicadoId!));
          const pedido = await pedidoDe(id);
          expect(pedido.Estado).toBe("ENTREGADO");
          expect(pedido.UsuarioEntregaId).toBe(F.admin.id);
          expect(pedido.Detalles.map((d) => Number(d.CantidadEntregada))).toEqual([2]);
          expect(acciones(pedido).filter((a) => a === "ENTREGAR")).toHaveLength(1);
          expect(acciones(pedido).filter((a) => a === "COBRO_REGISTRADO")).toHaveLength(1);

          // R10: el contra entrega vence el día de la entrega
          const factura = await facturaFila(facturaId);
          expect(factura.FechaVencimientoPago).not.toBeNull();
          expect(M.cc.hoyArgentina()).toBe(factura.FechaVencimientoPago!.toISOString().slice(0, 10));

          // D3: la carga se cerró sola con la última parada
          const carga = await cargaFila(repartoId);
          expect(carga.Estado).toBe("CERRADO");
          expect(carga.FechaCierre).not.toBeNull();

          // Sin otros efectos: el stock quedó como lo dejó la factura
          expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
          expect(await contarNC()).toBe(0);
          expect(await contarBajas()).toBe(0);
          expect(await contarPendientes()).toBe(0);
        }
      });

      // ---------------------------------------------------------------------
      it("9a bis. la oficina y el teléfono marcan la misma parada: gana uno y se cobra una sola vez (SPEC-CALLE-003 D17)", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const { ids, facturas, cajaId } = await pedidosFacturados([2]);
          const [id] = ids;
          const { repartoId, paradaDe } = await cargaEnCurso(ids);
          const paradaId = paradaDe(id);
          // La carga es del mismo usuario que está en la oficina: es el que tiene empleado
          await prisma.reparto.update({
            where: { Id: repartoId },
            data: { ChoferEmpleadoId: F.admin.empleadoId },
          });
          const ctx = {
            tenantId: F.proveedorId,
            usuarioId: F.admin.id,
            deposito: { id: F.depositoId, nombre: "PROV-005 Depósito" },
            isAdministrador: true,
            permissions: [],
          };
          const [oficina, telefono] = await Promise.all([
            marcar(paradaId, { resultado: "ENTREGADO", cobro: efectivo(200) }),
            correr(() =>
              M.paradaCalle.marcarMiParada(
                ctx,
                paradaId,
                { clave: `parada-ronda-${ronda}`, resultado: "ENTREGADO", cobro: efectivo(200) } as Parameters<
                  typeof M.paradaCalle.marcarMiParada
                >[2],
                null,
              ),
            ),
          ]);
          anotar(`9a bis ronda ${ronda}, oficina y teléfono: ${resumen([oficina, telefono])}`);
          const gano = oficina.ok ? "oficina" : "telefono";
          expect([oficina, telefono].filter((r) => r.ok)).toHaveLength(1);
          verificarPerdedor(oficina.ok ? telefono : oficina, /Ya estaba marcada por/, "9a bis");

          expect(await contarRecibos()).toBe(1);
          expect(await cobrosDeFactura(facturas[0])).toEqual({ cantidad: 1, total: 200 });
          expect(await aCobrar(id)).toBe(0);
          expect((await paradaFila(paradaId)).Resultado).toBe("ENTREGADO");
          // R1: el teléfono nunca usa la caja; la oficina no abre una rendición
          const rendiciones = await prisma.rendicionCalle.count({ where: { TenantId: F.proveedorId } });
          expect([gano, Number((await cajaFila(cajaId)).TotalEntradaEfectivo), rendiciones]).toEqual(
            gano === "oficina" ? ["oficina", 200, 0] : ["telefono", 0, 1],
          );
        }
      });

      // ---------------------------------------------------------------------
      it("9b. dos marcas simultáneas de un parcial con ROTURA: una sola NC, una sola baja y el stock se mueve una sola vez (R9, R11)", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const { ids, facturas, sobrante } = await pedidosFacturados([2]);
          const [id] = ids;
          const facturaId = facturas[0];
          const { paradaDe } = await cargaEnCurso(ids);
          const paradaId = paradaDe(id);
          const detalleId = await detalleIdDe(id);
          // Sobran 3 y la factura descontó 2: una caja se rompe en el camino
          const stockAntes = await estadoStock();
          expect(stockAntes).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });

          const marca = () =>
            marcar(paradaId, {
              resultado: "ENTREGADO_PARCIAL",
              renglones: [{ detalleId, cantidadEntregada: 1, motivo: "ROTURA" }],
            });
          const res = await Promise.all([marca(), marca()]);
          anotar(`9b ronda ${ronda}, dos marcas de un parcial con rotura: ${resumen(res)}`);

          const ganadoras = res.filter((r) => r.ok);
          expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
          verificarPerdedor(res.find((r) => !r.ok)!, /Ya estaba marcada por/, "9b");

          const gano = ganadoras[0].valor!;
          expect(gano.estadoPedido).toBe("ENTREGADO_PARCIAL");
          expect(gano.bajas).toBe(1);
          expect(gano.pendientes).toEqual([]);
          expect(gano.cobro).toBeNull();
          expect(gano.notaCredito).toMatchObject({ esDevolucion: false });
          expect(gano.notaCredito!.total).toBeGreaterThan(0);

          // Una sola NC, ni una devolución más
          expect(await contarNC()).toBe(1);
          expect(await contarTipo(TIPO_COMPROBANTE_VENTA.DEVOLUCION)).toBe(0);
          const nc = await prisma.comprobante.findFirstOrThrow({
            where: { TenantId: F.proveedorId, TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO },
          });
          expect(Number(nc.Id)).toBe(gano.notaCredito!.id);
          expect(Number(nc.Total)).toBeCloseTo(gano.notaCredito!.total, 2);

          // Una sola baja, con su motivo, por la caja rota
          expect(await contarBajas()).toBe(1);
          expect(await contarMotivosBaja()).toBe(1);
          const baja = await prisma.bajaArticulo.findFirstOrThrow({
            where: { TenantId: F.proveedorId },
            include: { MotivoBajas: true },
          });
          expect(Number(baja.Cantidad)).toBe(1);
          expect(baja.MotivoBajas.Descripcion).toBe("Rotura en reparto");
          expect(baja.ArticuloId).toBe(F.articuloId);
          expect(baja.SucursalId).toBe(F.depositoId);
          expect(baja.UsuarioId).toBe(F.admin.id);

          // El stock se movió una vez: la NC devolvió la caja (+1) y la baja la sacó (-1)
          expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });

          // La NC acreditó una vez la factura y quedó en la parada y en el pedido
          const factura = await facturaFila(facturaId);
          expect(await aCobrar(id)).toBeCloseTo(Number(factura.Total) - Number(nc.Total), 2);
          const parada = await paradaFila(paradaId);
          expect(parada.Resultado).toBe("ENTREGADO_PARCIAL");
          expect(parada.NotaCreditoId).toBe(nc.Id);
          const pedido = await pedidoDe(id);
          expect(pedido.Estado).toBe("ENTREGADO_PARCIAL");
          expect(pedido.NotaCreditoId).toBe(nc.Id);
          expect(pedido.Detalles.map((d) => Number(d.CantidadEntregada))).toEqual([1]);
          expect(pedido.Detalles.map((d) => d.MotivoDiferencia)).toEqual(["ROTURA"]);
          expect(acciones(pedido).filter((a) => a === "ENTREGAR_PARCIAL")).toHaveLength(1);
          expect(acciones(pedido).filter((a) => a === "NC_EMITIDA")).toHaveLength(1);
          expect(await contarRecibos()).toBe(0);
        }
      });

      // ---------------------------------------------------------------------
      it("9c. dos entregas en el local simultáneas del mismo pedido: gana una, la otra da 409 y se cobra una sola vez (R12, D18)", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          const { ids, facturas, cajaId, sobrante } = await pedidosFacturados([2]);
          const [id] = ids;
          const facturaId = facturas[0];
          expect((await pedidoDe(id)).Estado).toBe("FACTURADO");

          const entrega = () => entregarLocal(id, { cobro: efectivo(200) });
          const res = await Promise.all([entrega(), entrega()]);
          anotar(`9c ronda ${ronda}, dos entregas en el local: ${resumen(res)}`);

          const ganadoras = res.filter((r) => r.ok);
          expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
          verificarPerdedor(res.find((r) => !r.ok)!, /no se puede entregar en el local/, "9c");

          const gano = ganadoras[0].valor as ResultadoMarca;
          expect(gano).toMatchObject({ paradaId: null, estadoPedido: "ENTREGADO", cargaCerrada: false });
          expect(gano.cobro).toMatchObject({ aplicado: 200, excedente: 0 });

          // Un solo recibo, aplicado a la factura: la deuda queda en 0 y el efectivo entró una vez
          expect(await contarRecibos()).toBe(1);
          expect(await cobrosDeFactura(facturaId)).toEqual({ cantidad: 1, total: 200 });
          expect(await aCobrar(id)).toBe(0);
          expect(Number((await cajaFila(cajaId)).TotalEntradaEfectivo)).toBe(200);

          // El pedido: entregado en el local una sola vez, sin carga ni parada
          const pedido = await pedidoDe(id);
          expect(pedido.Estado).toBe("ENTREGADO");
          expect(pedido.EntregaEnLocal).toBe(true);
          expect(pedido.RetiroNombre).toBe("Ana");
          expect(pedido.RepartoId).toBeNull();
          expect(pedido.UsuarioEntregaId).toBe(F.admin.id);
          expect(acciones(pedido).filter((a) => a === "ENTREGAR_EN_LOCAL")).toHaveLength(1);
          expect(acciones(pedido).filter((a) => a === "COBRO_REGISTRADO")).toHaveLength(1);
          expect(await prisma.paradaReparto.count({ where: { TenantId: F.proveedorId } })).toBe(0);
          expect(await prisma.reparto.count({ where: { TenantId: F.proveedorId } })).toBe(0);
          expect((await facturaFila(facturaId)).FechaVencimientoPago).not.toBeNull();
          expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
        }
      });

      // ---------------------------------------------------------------------
      describe("9d. Las dos últimas paradas de una carga marcadas a la vez (D3, R9)", () => {
        const variantes: Array<{ nombre: string; a: "ENTREGADO" | "NO_ENTREGADO"; b: "ENTREGADO" | "NO_ENTREGADO" }> = [
          { nombre: "las dos entregadas", a: "ENTREGADO", b: "ENTREGADO" },
          { nombre: "una entregada y una no entregada", a: "ENTREGADO", b: "NO_ENTREGADO" },
          { nombre: "las dos no entregadas", a: "NO_ENTREGADO", b: "NO_ENTREGADO" },
        ];

        for (const v of variantes) {
          it(`${v.nombre}: las dos quedan marcadas y la carga queda CERRADO, nunca EN_CURSO`, async () => {
            // Tres paradas: la primera se marca sola y la carga sigue EN_CURSO; las otras dos, a la vez
            const { ids } = await pedidosFacturados([1, 1, 1]);
            const { repartoId, paradaDe } = await cargaEnCurso(ids);
            const [primero, segundo, tercero] = ids;

            const primera = await marcar(paradaDe(primero), { resultado: "ENTREGADO" });
            expect(primera.ok, JSON.stringify(primera.body)).toBe(true);
            expect(primera.valor!.cargaCerrada).toBe(false);
            expect((await cargaFila(repartoId)).Estado).toBe("EN_CURSO");

            const orden = (resultado: "ENTREGADO" | "NO_ENTREGADO", paradaId: number) =>
              marcar(
                paradaId,
                resultado === "ENTREGADO" ? { resultado } : { resultado, motivoNoEntrega: "CERRADO" },
              );
            const res = await Promise.all([
              orden(v.a, paradaDe(segundo)),
              orden(v.b, paradaDe(tercero)),
            ]);
            anotar(`9d ${v.nombre}: ${resumen(res)}`);

            expect(res.every((r) => r.ok), JSON.stringify(res.map((r) => r.body))).toBe(true);
            // Una sola de las dos transacciones cierra la carga (la que toma el lock de la carga última)
            expect(res.filter((r) => r.valor!.cargaCerrada)).toHaveLength(1);

            const carga = await cargaFila(repartoId);
            expect(carga.Estado).toBe("CERRADO");
            expect(carga.FechaCierre).not.toBeNull();
            expect(await prisma.paradaReparto.count({ where: { RepartoId: repartoId, Resultado: "PENDIENTE" } })).toBe(0);

            for (const [pedidoId, esperado] of [
              [segundo, v.a],
              [tercero, v.b],
            ] as const) {
              const parada = await paradaFila(paradaDe(pedidoId));
              expect(parada.Resultado).toBe(esperado);
              expect(parada.UsuarioResultadoId).toBe(F.admin.id);
              const pedido = await pedidoDe(pedidoId);
              expect(pedido.Estado).toBe(esperado);
              // Un no entregado vuelve a "Para entregar": ya no está en la carga
              if (esperado === "NO_ENTREGADO") expect(pedido.RepartoId).toBeNull();
              expect(acciones(pedido).filter((a) => a === (esperado === "ENTREGADO" ? "ENTREGAR" : "NO_ENTREGAR"))).toHaveLength(1);
            }
            expect((await pedidoDe(primero)).Estado).toBe("ENTREGADO");
          });
        }
      });

      // ---------------------------------------------------------------------
      it("9e. rollback (R1): si falla el cobro después de la NC y la baja, no queda nada de esa parada", async () => {
        const { ids, facturas, cajaId, sobrante } = await pedidosFacturados([2]);
        const [id] = ids;
        const facturaId = facturas[0];
        const { repartoId, paradaDe } = await cargaEnCurso(ids);
        const paradaId = paradaDe(id);
        const detalleId = await detalleIdDe(id);

        const antes = {
          caja: JSON.stringify(await cajaFila(cajaId)),
          factura: JSON.stringify(await facturaFila(facturaId)),
          stock: await estadoStock(),
          eventos: (await pedidoDe(id)).Eventos.length,
          comprobantes: await contarComprobantes(),
        };
        expect(antes.stock).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
        expect((await facturaFila(facturaId)).FechaVencimientoPago).toBeNull();

        const renglones = [{ detalleId, cantidadEntregada: 1, motivo: "ROTURA" as const }];
        // Después de la NC (100) la factura debe 100: ese cobro con un cheque que no existe falla recién
        // al registrar el recibo, o sea DESPUÉS de la cantidad, el vencimiento, la NC, la baja y su evento
        const roto = await marcar(paradaId, {
          resultado: "ENTREGADO_PARCIAL",
          renglones,
          cobro: { monto: 100, formasPago: [{ tipoPago: TIPO_PAGO.CHEQUE, monto: 100, chequeId: 999_999_999 }] },
        });
        anotar(`9e el cobro falla: ${roto.status} ${JSON.stringify(roto.body?.error?.message ?? roto.body)} (${roto.ms} ms)`);
        expect(roto.ok).toBe(false);
        expect(roto.status, JSON.stringify(roto.body)).toBe(400);
        expect(JSON.stringify(roto.body)).toMatch(/Cheque no válido/);

        // La parada, el pedido y la carga, como estaban
        const parada = await paradaFila(paradaId);
        expect(parada).toMatchObject({
          Resultado: "PENDIENTE",
          UsuarioResultadoId: null,
          FechaResultado: null,
          NotaCreditoId: null,
          CobroId: null,
          MotivoNoEntrega: null,
        });
        const pedido = await pedidoDe(id);
        expect(pedido.Estado).toBe("EN_REPARTO");
        expect(pedido.RepartoId).toBe(repartoId);
        expect(pedido.FechaEntrega).toBeNull();
        expect(pedido.UsuarioEntregaId).toBeNull();
        expect(pedido.NotaCreditoId).toBeNull();
        expect(pedido.Detalles.map((d) => d.CantidadEntregada)).toEqual([null]);
        expect(pedido.Detalles.map((d) => d.MotivoDiferencia)).toEqual([null]);
        expect(pedido.Eventos).toHaveLength(antes.eventos);
        expect((await cargaFila(repartoId)).Estado).toBe("EN_CURSO");

        // Ni NC, ni baja (ni el motivo que la baja habría creado), ni recibo, ni pendiente
        expect(await contarNC()).toBe(0);
        expect(await contarBajas()).toBe(0);
        expect(await contarMotivosBaja()).toBe(0);
        expect(await contarRecibos()).toBe(0);
        expect(await contarPendientes()).toBe(0);
        expect(await contarComprobantes()).toBe(antes.comprobantes);
        // Stock, caja y vencimiento de la factura, como estaban
        expect(await estadoStock()).toEqual(antes.stock);
        expect(JSON.stringify(await cajaFila(cajaId))).toBe(antes.caja);
        expect(JSON.stringify(await facturaFila(facturaId))).toBe(antes.factura);
        expect((await facturaFila(facturaId)).FechaVencimientoPago).toBeNull();

        // La parada sigue pendiente de verdad: se puede marcar de nuevo y entonces sí queda todo, una vez
        const reintento = await marcar(paradaId, { resultado: "ENTREGADO_PARCIAL", renglones });
        expect(reintento.ok, JSON.stringify(reintento.body)).toBe(true);
        expect(reintento.valor).toMatchObject({ estadoPedido: "ENTREGADO_PARCIAL", bajas: 1, cargaCerrada: true });
        expect(await contarNC()).toBe(1);
        expect(await contarBajas()).toBe(1);
        expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
        expect((await facturaFila(facturaId)).FechaVencimientoPago).not.toBeNull();
        expect((await paradaFila(paradaId)).Resultado).toBe("ENTREGADO_PARCIAL");
      });

      // ---------------------------------------------------------------------
      describe("9f. Resolver dos veces a la vez el mismo pendiente para la caja (R9, D15)", () => {
        /** Cierra la caja del depósito: quien marca la parada no puede usarla y queda un pendiente. */
        const cerrarCaja = (cajaId: bigint) =>
          prisma.caja.update({
            where: { Id: cajaId },
            data: { FechaCierre: new Date(), UsuarioCierreId: F.admin.id },
          });

        it("un cobro por registrar: un solo recibo aplicado a la factura y el otro da 409", async () => {
          for (let ronda = 1; ronda <= 2; ronda++) {
            if (ronda > 1) await resetear();
            const { ids, facturas, cajaId, sobrante } = await pedidosFacturados([2]);
            const [id] = ids;
            const facturaId = facturas[0];
            const { paradaDe } = await cargaEnCurso(ids);
            const paradaId = paradaDe(id);

            // Sin la caja del depósito: la parada se marca y el cobro queda por registrar (D15)
            await cerrarCaja(cajaId);
            const marca = await marcar(paradaId, { resultado: "ENTREGADO", cobro: efectivo(200) });
            expect(marca.ok, JSON.stringify(marca.body)).toBe(true);
            expect(marca.valor!.cobro).toBeNull();
            expect(marca.valor!.pendientes).toHaveLength(1);
            expect(marca.valor!.pendientes[0]).toMatchObject({ tipo: "COBRO_POR_REGISTRAR", esperaArca: false });
            expect(await contarRecibos()).toBe(0);
            expect((await facturaFila(facturaId)).FechaVencimientoPago).not.toBeNull();
            expect(await aCobrar(id)).toBe(200);
            const pendienteId = marca.valor!.pendientes[0].id;

            // Vuelve la caja: dos cajeras lo resuelven a la vez
            await abrirCaja();
            const res = await Promise.all([resolver(pendienteId), resolver(pendienteId)]);
            anotar(`9f cobro, ronda ${ronda}, dos resoluciones del mismo pendiente: ${resumen(res)}`);

            const ganadoras = res.filter((r) => r.ok);
            expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
            verificarPerdedor(res.find((r) => !r.ok)!, /ya está resuelto/, "9f cobro");

            const gano = ganadoras[0].valor as Awaited<ReturnType<typeof M.pendientes.resolverPendiente>>;
            expect(gano.tipo).toBe("COBRO_POR_REGISTRAR");
            expect(gano.cobro).toMatchObject({ aplicado: 200, excedente: 0, excedenteId: null });
            expect(gano.notaCredito).toBeNull();

            // Un solo recibo, aplicado a la factura; la deuda queda en 0
            expect(await contarRecibos()).toBe(1);
            expect(await cobrosDeFactura(facturaId)).toEqual({ cantidad: 1, total: 200 });
            expect(await aCobrar(id)).toBe(0);

            const pendiente = await prisma.pendienteCaja.findUniqueOrThrow({ where: { Id: BigInt(pendienteId) } });
            expect(pendiente.Estado).toBe("RESUELTO");
            expect(pendiente.UsuarioResolvioId).toBe(F.admin.id);
            expect(pendiente.FechaResuelto).not.toBeNull();
            expect(pendiente.ComprobanteId).toBe(BigInt(gano.cobro!.aplicadoId!));
            expect((await paradaFila(paradaId)).CobroId).toBe(pendiente.ComprobanteId);
            expect(await contarEventos(id, "COBRO_REGISTRADO")).toBe(1);
            expect(await contarPendientes()).toBe(1);
            expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
          }
        });

        it("una NC por emitir: una sola NC con su baja, el stock se mueve una vez y el otro da 409 (R11)", async () => {
          for (let ronda = 1; ronda <= 2; ronda++) {
            if (ronda > 1) await resetear();
            const { ids, cajaId, sobrante } = await pedidosFacturados([2]);
            const [id] = ids;
            const { paradaDe } = await cargaEnCurso(ids);
            const paradaId = paradaDe(id);
            const detalleId = await detalleIdDe(id);

            // Sin la caja del depósito: el parcial se marca, la NC y la baja esperan juntas (D15, R11)
            await cerrarCaja(cajaId);
            const marca = await marcar(paradaId, {
              resultado: "ENTREGADO_PARCIAL",
              renglones: [{ detalleId, cantidadEntregada: 1, motivo: "ROTURA" }],
            });
            expect(marca.ok, JSON.stringify(marca.body)).toBe(true);
            expect(marca.valor).toMatchObject({ notaCredito: null, bajas: 0 });
            expect(marca.valor!.pendientes).toHaveLength(1);
            expect(marca.valor!.pendientes[0]).toMatchObject({ tipo: "NC_POR_EMITIR", esperaArca: false });
            expect(await contarNC()).toBe(0);
            expect(await contarBajas()).toBe(0);
            expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });
            const pendienteId = marca.valor!.pendientes[0].id;

            await abrirCaja();
            const res = await Promise.all([resolver(pendienteId), resolver(pendienteId)]);
            anotar(`9f NC, ronda ${ronda}, dos resoluciones del mismo pendiente: ${resumen(res)}`);

            const ganadoras = res.filter((r) => r.ok);
            expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
            verificarPerdedor(res.find((r) => !r.ok)!, /ya está resuelto/, "9f NC");

            const gano = ganadoras[0].valor as Awaited<ReturnType<typeof M.pendientes.resolverPendiente>>;
            expect(gano.tipo).toBe("NC_POR_EMITIR");
            expect(gano.bajas).toBe(1);
            expect(gano.notaCredito).toMatchObject({ esDevolucion: false });

            // Una sola NC y una sola baja; el stock: +1 de la NC y -1 de la baja
            expect(await contarNC()).toBe(1);
            expect(await contarBajas()).toBe(1);
            expect(await contarMotivosBaja()).toBe(1);
            expect(await estadoStock()).toEqual({ stock: sobrante, reservada: 0, disponible: sobrante });

            const nc = await prisma.comprobante.findFirstOrThrow({
              where: { TenantId: F.proveedorId, TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO },
            });
            expect(Number(nc.Id)).toBe(gano.notaCredito!.id);
            const pendiente = await prisma.pendienteCaja.findUniqueOrThrow({ where: { Id: BigInt(pendienteId) } });
            expect(pendiente.Estado).toBe("RESUELTO");
            expect(pendiente.ComprobanteId).toBe(nc.Id);
            expect((await paradaFila(paradaId)).NotaCreditoId).toBe(nc.Id);
            const pedido = await pedidoDe(id);
            expect(pedido.NotaCreditoId).toBe(nc.Id);
            expect(acciones(pedido).filter((a) => a === "NC_EMITIDA")).toHaveLength(1);
          }
        });
      });

      // ---------------------------------------------------------------------
      it("9g. un parcial con NC y cobro y un entregado con cobro de otro pedido a la vez: cada parada es entera o no es nada (R1)", async () => {
        const { ids, facturas, cajaId } = await pedidosFacturados([2, 2], 4);
        const [idA, idB] = ids;
        const { repartoId, paradaDe } = await cargaEnCurso(ids);
        const detalleId = await detalleIdDe(idA);

        // A: NC por la caja rota (100) y cobro de lo que queda (100). B: entregado y cobrado entero (200).
        // La NC toma la fila de la caja y recién después el número del recibo; un cobro solo toma el número
        // del recibo y recién después la fila de la caja: si se cruzan, Postgres corta una con 40P01.
        const marcaA = () =>
          marcar(paradaDe(idA), {
            resultado: "ENTREGADO_PARCIAL",
            renglones: [{ detalleId, cantidadEntregada: 1, motivo: "ROTURA" }],
            cobro: efectivo(100),
          });
        const marcaB = () => marcar(paradaDe(idB), { resultado: "ENTREGADO", cobro: efectivo(200) });
        const res = await Promise.all([marcaA(), marcaB()]);
        anotar(`9g parcial con NC y cobro contra entregado con cobro: A=${res[0].status} (${res[0].ms} ms), B=${res[1].status} (${res[1].ms} ms)`);

        // Un perdedor solo puede ser un 409 de concurrencia (deadlock o lock vencido), nunca un 500 ni algo a medias
        for (const [r, nombre] of [[res[0], "A"], [res[1], "B"]] as const) {
          if (!r.ok) {
            expect(r.status, `${nombre}: ${JSON.stringify(r.body)}`).toBe(409);
            expect(r.body?.error?.details?.motivo, `${nombre}: ${JSON.stringify(r.body)}`).toBe("CONCURRENCIA");
            anotar(`9g ${nombre} perdió por concurrencia (deadlock o lock vencido): ${JSON.stringify(r.body?.error?.message)}`);
          }
        }
        const [aOk, bOk] = [res[0].ok, res[1].ok];

        // Lo que quedó es de las que salieron bien y nada más
        const parA = await paradaFila(paradaDe(idA));
        const parB = await paradaFila(paradaDe(idB));
        expect(parA.Resultado).toBe(aOk ? "ENTREGADO_PARCIAL" : "PENDIENTE");
        expect(parB.Resultado).toBe(bOk ? "ENTREGADO" : "PENDIENTE");
        expect((await pedidoDe(idA)).Estado).toBe(aOk ? "ENTREGADO_PARCIAL" : "EN_REPARTO");
        expect((await pedidoDe(idB)).Estado).toBe(bOk ? "ENTREGADO" : "EN_REPARTO");
        expect(await contarNC()).toBe(aOk ? 1 : 0);
        expect(await contarBajas()).toBe(aOk ? 1 : 0);
        expect((await cobrosDeFactura(facturas[0])).cantidad).toBe(aOk ? 1 : 0);
        expect((await cobrosDeFactura(facturas[1])).cantidad).toBe(bOk ? 1 : 0);
        expect(await contarRecibos()).toBe(Number(aOk) + Number(bOk));
        expect(Number((await cajaFila(cajaId)).TotalEntradaEfectivo)).toBe((aOk ? 100 : 0) + (bOk ? 200 : 0));
        // La baja y la NC se anulan en el stock: (stock 4 de sobrante) en cualquier caso
        expect(await estadoStock()).toEqual({ stock: 4, reservada: 0, disponible: 4 });
        expect((await cargaFila(repartoId)).Estado).toBe(aOk && bOk ? "CERRADO" : "EN_CURSO");

        // Las que no salieron se pueden marcar de nuevo, una detrás de otra, y todo queda entero
        if (!aOk) {
          const otra = await marcaA();
          expect(otra.ok, JSON.stringify(otra.body)).toBe(true);
        }
        if (!bOk) {
          const otra = await marcaB();
          expect(otra.ok, JSON.stringify(otra.body)).toBe(true);
        }
        expect(await contarNC()).toBe(1);
        expect(await contarBajas()).toBe(1);
        expect(await contarRecibos()).toBe(2);
        expect(await cobrosDeFactura(facturas[0])).toEqual({ cantidad: 1, total: 100 });
        expect(await cobrosDeFactura(facturas[1])).toEqual({ cantidad: 1, total: 200 });
        expect(Number((await cajaFila(cajaId)).TotalEntradaEfectivo)).toBe(300);
        expect(await aCobrar(idA)).toBe(0);
        expect(await aCobrar(idB)).toBe(0);
        expect((await cargaFila(repartoId)).Estado).toBe("CERRADO");
      });
    });

    // -----------------------------------------------------------------------
    // SPEC-PROV-009 T14 (R3, R11, D15, D16, D21): recepción en la tienda
    // -----------------------------------------------------------------------

    const LOGIN_ADMIN_TIENDA = "prov009conc_admin";
    const DESCRIPCION_ARTICULO_TIENDA = "Artículo PROV-009 de la tienda";
    /** Unidades de la tienda por cada caja del proveedor (el factor de la asociación). */
    const FACTOR = 6;

    /** Lo que se crea para la tienda propia: se borra entero al terminar la sección. */
    const T9 = {
      admin: { id: BigInt(0), empleadoId: BigInt(0) },
      articuloId: BigInt(0),
      proveedorLocalId: BigInt(0),
    };

    /** Todo lo que cuelga de la tienda propia y deja la confirmación, el pago y la NC. Va DESPUÉS de borrar los pedidos. */
    async function purgarComprasDeLaTienda() {
      const t = F.tiendaId;
      await prisma.movimiento_CuentaCorrienteProveedor.deleteMany({ where: { Movimiento: { TenantId: t } } });
      await prisma.formaPago.deleteMany({ where: { TenantId: t } });
      await prisma.movimiento.deleteMany({ where: { TenantId: t } });
      await prisma.detalleCaja.deleteMany({ where: { TenantId: t } });
      await prisma.detalleComprobante.deleteMany({ where: { Comprobante: { TenantId: t } } });
      await prisma.comprobante_Compra.deleteMany({ where: { Comprobante: { TenantId: t } } });
      await prisma.comprobante_CtaCteProveedor.deleteMany({ where: { Comprobante: { TenantId: t } } });
      await prisma.comprobante.deleteMany({ where: { TenantId: t } });
      await prisma.caja.deleteMany({ where: { TenantId: t } });
      await prisma.contador.deleteMany({ where: { TenantId: t } });
      await prisma.asociacionArticuloProveedor.deleteMany({ where: { TenantId: t } });
      await prisma.articuloStock.deleteMany({ where: { TenantId: t } });
      await prisma.notificacion.deleteMany({ where: { TenantId: t } });
      if (T9.articuloId !== BigInt(0)) {
        await prisma.articulo.update({ where: { Id: T9.articuloId }, data: { PrecioCosto: 0 } });
      }
    }

    /** Borra los datos maestros de la tienda propia (articulo, proveedor local, usuario...): la deja como estaba. */
    async function purgarMaestrosDeLaTienda() {
      const t = F.tiendaId;
      await prisma.perfilUsuario.deleteMany({ where: { TenantId: t } });
      await prisma.usuarioSucursal.deleteMany({ where: { TenantId: t } });
      const usuarios = await prisma.usuario.findMany({ where: { TenantId: t }, select: { Id: true, EmpleadoId: true } });
      await prisma.usuario.deleteMany({ where: { TenantId: t } });
      await prisma.persona_Empleado.deleteMany({ where: { Id: { in: usuarios.map((u) => u.EmpleadoId) } } });
      await prisma.persona.deleteMany({ where: { TenantId: t } });
      await prisma.perfiles.deleteMany({ where: { TenantId: t } });
      await prisma.precioLista.deleteMany({ where: { TenantId: t } });
      await prisma.articulo.deleteMany({ where: { TenantId: t } });
      await prisma.marca.deleteMany({ where: { TenantId: t } });
      await prisma.rubro.deleteMany({ where: { TenantId: t } });
      await prisma.unidadMedida.deleteMany({ where: { TenantId: t } });
      await prisma.proveedor.deleteMany({ where: { TenantId: t } });
      T9.articuloId = BigInt(0);
      T9.proveedorLocalId = BigInt(0);
    }

    /** Los datos de la tienda propia: un artículo, el proveedor local y un administrador con acceso a su sucursal. */
    async function asegurarMaestrosDeLaTienda() {
      const t = F.tiendaId;
      const localidad = await prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } });
      const condIva = await prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } });
      const iva21 = await prisma.iva.findFirstOrThrow({ where: { Porcentaje: 21, EstaEliminado: false } });

      const marca = await prisma.marca.create({ data: { TenantId: t, Descripcion: "PROV-009 marca", EstaEliminado: false } });
      const rubro = await prisma.rubro.create({ data: { TenantId: t, Descripcion: "PROV-009 rubro", EstaEliminado: false } });
      const unidad = await prisma.unidadMedida.create({
        data: { TenantId: t, Descripcion: "PROV-009 unidad", EstaEliminado: false },
      });
      const articulo = await prisma.articulo.create({
        data: {
          TenantId: t,
          MarcaId: marca.Id,
          RubroId: rubro.Id,
          UnidadMedidaId: unidad.Id,
          IvaId: iva21.Id,
          Codigo: 1,
          CodigoBarra: "PROV009T",
          Descripcion: DESCRIPCION_ARTICULO_TIENDA,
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
      });
      T9.articuloId = articulo.Id;

      // El proveedor local que ya tiene la tienda por el vínculo (D7): se arma acá para no depender del CUIT ni del mail
      const proveedorLocal = await prisma.proveedor.create({
        data: {
          TenantId: t,
          ProveedorTenantId: F.proveedorId,
          RazonSocial: "PROV-005 concurrencia SRL",
          CUIT: "20111111112",
          Direccion: "Prueba 123",
          Mail: "prov009conc@example.com",
          LocalidadId: localidad.Id,
          CondicionIvaId: condIva.Id,
          EstaEliminado: false,
        },
      });
      T9.proveedorLocalId = proveedorLocal.Id;

      // Administrador de la tienda: abre la caja y confirma
      const rol = await prisma.perfiles.create({
        data: { TenantId: t, Descripcion: "PROV-009 Administrador", Tipo: "ADMINISTRADOR", EstaEliminado: false },
      });
      if (await prisma.usuario.findFirst({ where: { Nombre: LOGIN_ADMIN_TIENDA } })) {
        throw new Error(`El usuario ${LOGIN_ADMIN_TIENDA} ya existe: no se toca`);
      }
      const persona = await prisma.persona.create({
        data: {
          TenantId: t,
          Apellido: "PROV-009",
          Nombre: "Admin tienda",
          Direccion: "Prueba de concurrencia",
          LocalidadId: localidad.Id,
          EstaEliminado: false,
        },
      });
      await prisma.persona_Empleado.create({ data: { Id: persona.Id, Legajo: 9102 } });
      const usuario = await prisma.usuario.create({
        data: {
          EmpleadoId: persona.Id,
          Nombre: LOGIN_ADMIN_TIENDA,
          EstaBloqueado: false,
          EstaEliminado: false,
          TenantId: t,
          AuthUserId: "prov009-conc-admin",
        },
      });
      T9.admin = { id: usuario.Id, empleadoId: usuario.EmpleadoId };
      await prisma.perfilUsuario.create({ data: { Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId: t } });
      await prisma.usuarioSucursal.create({
        data: { UsuarioId: usuario.Id, SucursalId: F.sucTiendaId, TenantId: t, EsDefault: true },
      });
    }

    /** Caja abierta de la tienda propia en su sucursal de entrega: la exigen confirmar y "Registrar pago" (`CAJA-3`). */
    async function abrirCajaDeLaTienda() {
      const cero = 0;
      const caja = await prisma.caja.create({
        data: {
          UsuarioAperturaId: T9.admin.id,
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
          TenantId: F.tiendaId,
          SucursalId: F.sucTiendaId,
          ModalidadCaja: "TURNO_UNICO",
        },
      });
      return caja.Id;
    }

    /** Un pedido de `cajas` cajas facturado a cuenta corriente y EN_REPARTO (la carga ya salió). */
    async function pedidoEnReparto(cajas: number) {
      const { ids, facturas } = await pedidosFacturados([cajas]);
      const { paradaDe } = await cargaEnCurso(ids);
      return { pedidoId: ids[0], facturaId: facturas[0], paradaId: paradaDe(ids[0]), total: PRECIO * cajas };
    }

    type ParamsConfirmarTienda = Parameters<typeof import("@/lib/marketplace/recepcion/confirmar").confirmarRecepcion>[0];

    /** "Confirmar recepción" de la tienda propia, con la sesión de su administrador y su sucursal de entrega. */
    async function confirmarTienda(
      pedidoId: number,
      p: { cantidadRecibida: number; formasPago: { tipoPago: number; monto: number }[] },
    ) {
      const detalleId = await detalleIdDe(pedidoId);
      const params: ParamsConfirmarTienda = {
        tiendaTenantId: F.tiendaId,
        usuarioId: T9.admin.id,
        empleadoId: T9.admin.empleadoId,
        sucursalId: F.sucTiendaId,
        pedidoId,
        renglones: [
          { detalleId, articuloId: Number(T9.articuloId), factor: FACTOR, cantidadRecibida: p.cantidadRecibida },
        ],
        formasPago: p.formasPago,
      };
      return correr(() => M.recepcion.confirmarRecepcion(params));
    }

    /** "Registrar pago" de la tienda propia: todo lo pendiente, con el medio sugerido. */
    const registrarPagoTienda = (pedidoId: number) =>
      correr(() =>
        M.pendientesTienda.registrarPagoPendiente({
          tiendaTenantId: F.tiendaId,
          usuarioId: T9.admin.id,
          empleadoId: T9.admin.empleadoId,
          sucursalId: F.sucTiendaId,
          pedidoId,
        }),
      );

    // --- lecturas de verificación de la recepción ---

    const claveStockTienda = () => ({
      ArticuloId_SucursalId: { ArticuloId: T9.articuloId, SucursalId: F.sucTiendaId },
    });
    const stockDeLaTienda = async () => Number((await prisma.articuloStock.findUnique({ where: claveStockTienda() }))?.Stock ?? 0);
    const contarDeLaTienda = (tipo: number) =>
      prisma.comprobante.count({ where: { TenantId: F.tiendaId, TipoComprobante: tipo } });
    const movimientosDeLaTienda = () => prisma.movimiento.count({ where: { TenantId: F.tiendaId } });
    const salidaEfectivoDeLaTienda = async () =>
      Number((await prisma.caja.findFirstOrThrow({ where: { TenantId: F.tiendaId } })).TotalSalidaEfectivo);
    const comprasDelPedido = (pedidoId: number) =>
      prisma.comprobante_Compra.count({ where: { PedidoB2BId: BigInt(pedidoId), Comprobante: { TenantId: F.tiendaId } } });
    const pagosDelPedido = (pedidoId: number) =>
      prisma.comprobante_CtaCteProveedor.findMany({
        where: { PedidoB2BId: BigInt(pedidoId), Comprobante: { TenantId: F.tiendaId } },
        select: { Id: true, CobroProveedorId: true },
      });
    const asociacionesDeLaTienda = () =>
      prisma.asociacionArticuloProveedor.findMany({ where: { TenantId: F.tiendaId } });

    // -----------------------------------------------------------------------
    describe("10. Recepción en la tienda: confirmar y registrar pago (SPEC-PROV-009 T14, R3, R11)", () => {
      beforeAll(async () => {
        M.recepcion = await import("@/lib/marketplace/recepcion/confirmar");
        M.pendientesTienda = await import("@/lib/marketplace/recepcion/pendientes");
        // Si una corrida anterior se cortó, se parte de cero
        await resetear();
        await purgarComprasDeLaTienda();
        await purgarMaestrosDeLaTienda();
        await asegurarMaestrosDeLaTienda();
      }, TIMEOUT);

      afterAll(async () => {
        if (process.env.PEDIDOS_DB_CONSERVAR === "1") return;
        // Primero los pedidos del proveedor (apuntan a la compra), después todo lo de la tienda
        await resetear();
        await purgarComprasDeLaTienda();
        await purgarMaestrosDeLaTienda();
      }, TIMEOUT);

      beforeEach(async () => {
        // El `beforeEach` de arriba ya dejó al proveedor sin pedidos
        await purgarComprasDeLaTienda();
      }, TIMEOUT);

      it("los comercios son los propios y la tienda parte sin compras ni asociaciones", async () => {
        const articulo = await prisma.articulo.findUniqueOrThrow({ where: { Id: T9.articuloId } });
        expect(articulo.TenantId).toBe(F.tiendaId);
        const proveedorLocal = await prisma.proveedor.findUniqueOrThrow({ where: { Id: T9.proveedorLocalId } });
        expect(proveedorLocal.TenantId).toBe(F.tiendaId);
        expect(proveedorLocal.ProveedorTenantId).toBe(F.proveedorId);
        expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.COMPRA)).toBe(0);
        expect(await asociacionesDeLaTienda()).toHaveLength(0);
        expect(await stockDeLaTienda()).toBe(0);
      });

      // ---------------------------------------------------------------------
      it("10a. dos 'Confirmar recepción' simultáneas del mismo pedido: una sola compra, un solo movimiento de stock y un solo evento (R3)", async () => {
        const rondas = [
          { nombre: "a cuenta corriente", formas: (t: number) => [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: t }], salida: 0 },
          { nombre: "en efectivo", formas: (t: number) => [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: t }], salida: 200 },
        ];
        for (const [i, ronda] of rondas.entries()) {
          if (i > 0) {
            await resetear();
            await purgarComprasDeLaTienda();
          }
          const cajaTienda = await abrirCajaDeLaTienda();
          const { pedidoId, total } = await pedidoEnReparto(2);
          expect(total).toBe(200);

          const confirmar = () => confirmarTienda(pedidoId, { cantidadRecibida: 2, formasPago: ronda.formas(total) });
          const res = await Promise.all([confirmar(), confirmar()]);
          anotar(`10a confirmar ${ronda.nombre}: ${resumen(res)}`);

          const [gano, perdio] = res.filter((r) => r.ok).length === 1 ? [res.find((r) => r.ok)!, res.find((r) => !r.ok)!] : [res[0], res[1]];
          expect(gano.ok, `${ronda.nombre}: ${JSON.stringify(res.map((r) => r.body))}`).toBe(true);
          verificarPerdedor(perdio, /ya se recibi[óo]|cambi[óo] mientras lo confirmabas/i, `10a ${ronda.nombre}`);

          // Una sola compra de la tienda, con el pedido de origen
          expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.COMPRA)).toBe(1);
          expect(await comprasDelPedido(pedidoId)).toBe(1);
          expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR)).toBe(0);
          // Un solo movimiento de stock: entran las 2 cajas × el factor, una sola vez
          expect(await stockDeLaTienda()).toBe(2 * FACTOR);
          // Un solo evento y la caja se mueve una sola vez
          expect(await contarEventos(pedidoId, "RECEPCION_CONFIRMADA")).toBe(1);
          expect(await movimientosDeLaTienda()).toBe(1);
          expect(await salidaEfectivoDeLaTienda()).toBe(ronda.salida);
          // El pedido apunta a la compra ganadora y la asociación se guardó una vez
          const pedido = await pedidoDe(pedidoId);
          expect(pedido.RecepcionConfirmada).toBe(true);
          expect(pedido.ComprobanteCompraId).toBe(gano.valor!.compraId === null ? null : BigInt(gano.valor!.compraId));
          const asociaciones = await asociacionesDeLaTienda();
          expect(asociaciones).toHaveLength(1);
          expect(Number(asociaciones[0].Factor)).toBe(FACTOR);

          // Una tercera confirmación, ya sin carrera, también da 409 y no cambia nada
          const tercera = await confirmar();
          verificarPerdedor(tercera, /ya se recibi[óo]/i, `10a ${ronda.nombre} (tercera)`);
          expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.COMPRA)).toBe(1);
          expect(await stockDeLaTienda()).toBe(2 * FACTOR);
          expect(await contarEventos(pedidoId, "RECEPCION_CONFIRMADA")).toBe(1);
          expect(cajaTienda).toBeTruthy();
        }
      });

      it("10b. ráfaga de 3 'Confirmar recepción' del mismo pedido: una gana y las otras dan 409, nunca 500", async () => {
        await abrirCajaDeLaTienda();
        const { pedidoId, total } = await pedidoEnReparto(2);
        const confirmar = () =>
          confirmarTienda(pedidoId, {
            cantidadRecibida: 2,
            formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: total }],
          });
        const res = await Promise.all([confirmar(), confirmar(), confirmar()]);
        anotar(`10b ráfaga de 3 confirmaciones: ${resumen(res)}`);

        expect(res.filter((r) => r.ok)).toHaveLength(1);
        for (const r of res.filter((x) => !x.ok)) {
          verificarPerdedor(r, /ya se recibi[óo]|cambi[óo] mientras lo confirmabas/i, "10b");
        }
        expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.COMPRA)).toBe(1);
        expect(await stockDeLaTienda()).toBe(2 * FACTOR);
        expect(await contarEventos(pedidoId, "RECEPCION_CONFIRMADA")).toBe(1);
        expect(await movimientosDeLaTienda()).toBe(1);
      });

      // ---------------------------------------------------------------------
      it("10c. dos 'Registrar pago' simultáneos del mismo cobro del proveedor: un solo pago en la cuenta corriente y el otro da 409 (R11)", async () => {
        await abrirCajaDeLaTienda();
        const { pedidoId, paradaId, total } = await pedidoEnReparto(2);

        // La tienda confirma con la deuda en cuenta corriente y recién después el proveedor cobra en efectivo
        const conf = await confirmarTienda(pedidoId, {
          cantidadRecibida: 2,
          formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: total }],
        });
        expect(conf.ok, JSON.stringify(conf.body)).toBe(true);
        const marca = await marcar(paradaId, { resultado: "ENTREGADO", cobro: efectivo(total) });
        expect(marca.ok, JSON.stringify(marca.body)).toBe(true);

        const antes = await M.pendientesTienda.calcularPendientes(prisma, { tiendaTenantId: F.tiendaId, pedidoId });
        expect(antes.pago).toMatchObject({ monto: total, tipoPago: TIPO_PAGO.EFECTIVO });
        const cobroId = antes.pago!.cobroProveedorId;
        expect(cobroId).not.toBeNull();
        expect(await pagosDelPedido(pedidoId)).toHaveLength(0);
        expect(await salidaEfectivoDeLaTienda()).toBe(0);

        const res = await Promise.all([registrarPagoTienda(pedidoId), registrarPagoTienda(pedidoId)]);
        anotar(`10c registrar pago: ${resumen(res)}`);

        expect(res.filter((r) => r.ok), JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
        verificarPerdedor(res.find((r) => !r.ok)!, /Ese pago ya est[áa] registrado/i, "10c");

        // Un solo pago tipo 9 con el cobro del proveedor, una sola salida de la caja
        const pagos = await pagosDelPedido(pedidoId);
        expect(pagos).toHaveLength(1);
        expect(Number(pagos[0].CobroProveedorId)).toBe(cobroId);
        expect(await contarDeLaTienda(TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR)).toBe(1);
        expect(await salidaEfectivoDeLaTienda()).toBe(total);
        // La compra (cuenta corriente) y el pago: dos movimientos en total
        expect(await movimientosDeLaTienda()).toBe(2);
        // Lo registrado no vuelve a aparecer como pendiente (R11)
        const despues = await M.pendientesTienda.calcularPendientes(prisma, { tiendaTenantId: F.tiendaId, pedidoId });
        expect(despues.pago).toBeNull();

        // Otro intento, ya sin carrera, también da 409 y no suma otro pago
        const otro = await registrarPagoTienda(pedidoId);
        verificarPerdedor(otro, /Ese pago ya est[áa] registrado/i, "10c (tercero)");
        expect(await pagosDelPedido(pedidoId)).toHaveLength(1);
        expect(await salidaEfectivoDeLaTienda()).toBe(total);
      });
    });

    // -----------------------------------------------------------------------
    // SPEC-STOCK-002 T10
    // -----------------------------------------------------------------------
    describe("11. Cantidades con 3 decimales (SPEC-STOCK-002)", () => {
      it("11a. dos ventas simultáneas por 0,355 con 0,355 en stock: gana una y el stock queda en 0", async () => {
        for (let ronda = 1; ronda <= 3; ronda++) {
          if (ronda > 1) await resetear();
          await fijarStock(0.355);
          await abrirCaja();

          const ventas = await Promise.all([venderPOS(0.355), venderPOS(0.355)]);
          anotar(`11a ronda ${ronda}: ${resumen(ventas)}`);

          const detalle = JSON.stringify(ventas.map((v) => v.body));
          expect(ventas.filter((v) => v.ok), detalle).toHaveLength(1);
          expect([400, 409], detalle).toContain(ventas.find((v) => !v.ok)!.status);
          expect(await estadoStock()).toEqual({ stock: 0, reservada: 0, disponible: 0 });
          expect(await contarComprobantes()).toBe(1);
        }
      });

      it("11b. con 0,354 en stock no se venden 0,355 (R3)", async () => {
        await fijarStock(0.354);
        await abrirCaja();
        const venta = await venderPOS(0.355);
        expect(venta.status).toBe(400);
        expect(JSON.stringify(venta.body)).toMatch(/Requerido: 0\.355, Disponible: 0\.354/);
        expect(await estadoStock()).toEqual({ stock: 0.354, reservada: 0, disponible: 0.354 });
        expect(await contarComprobantes()).toBe(0);
      });

      it("11c. reservar y liberar 0,355 deja la reserva en 0 y el stock igual (R2)", async () => {
        await fijarStock(1);
        const params = {
          tenantId: F.proveedorId,
          articuloId: F.articuloId,
          sucursalId: F.depositoId,
          cantidad: 0.355,
        };
        // Todo en una transacción: la reserva sin pedido no queda visible para nadie
        await prisma.$transaction(async (tx) => {
          expect(await M.stock.reservar(tx, params)).toEqual({ alcanzo: true, reservado: 0.355 });
          const fila = await tx.articuloStock.findUniqueOrThrow({ where: claveStock() });
          expect(Number(fila.CantidadReservada)).toBe(0.355);
          expect(M.stock.disponible(fila)).toBe(0.645);
          await M.stock.liberar(tx, params);
        }, { timeout: 60_000 });
        expect(await estadoStock()).toEqual({ stock: 1, reservada: 0, disponible: 1 });
      });

      it("11d. mil descuentos de 0,355 sobre 1.000 kg dejan 645 kg exactos (A2)", async () => {
        await fijarStock(1000);
        // El mismo UPDATE condicional de la venta, mil veces. Mil ventas completas tardarían
        // demasiado contra la base remota; la venta completa la cubre 11a.
        const cantidad = 0.355;
        let descontadas = 0;
        for (let tanda = 0; tanda < 10; tanda++) {
          const filas = await prisma.$transaction(
            Array.from({ length: 100 }, () => prisma.$executeRaw`
              UPDATE "ArticuloStock"
              SET "Stock" = "Stock" - ${cantidad}::numeric, "FechaActualizacion" = now()
              WHERE "TenantId" = ${F.proveedorId}
                AND "ArticuloId" = ${F.articuloId}
                AND "SucursalId" = ${F.depositoId}
                AND "Stock" - "CantidadReservada" >= ${cantidad}::numeric`),
          );
          descontadas += filas.reduce((a, b) => a + b, 0);
        }
        expect(descontadas).toBe(1000);
        const fila = await prisma.articuloStock.findUniqueOrThrow({ where: claveStock() });
        expect(fila.Stock.toFixed(3)).toBe("645.000");
      });
    });
  },
);
