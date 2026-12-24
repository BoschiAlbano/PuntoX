/**
 * Tests de crearVenta() (SPEC-VENT-001, tarea 4).
 *
 * Se llama a la función directo (sin pasar por la ruta). Cubren lo que agrega la
 * extracción: sucursal explícita (R5), gancho `alConfirmar` dentro de la
 * transacción (R2, R3, R7), reglas del POS para cualquier flujo (R6), opción
 * `descuentaStock` (D3), errores de negocio como `AppErrorClass` (D5), la
 * corrección E12 y multi-tenant (R4).
 * El comportamiento fino de la ruta ya lo fija `src/app/api/comprobantes/route.test.ts`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { crearVenta } from "./crearVenta";
import prisma from "@/DB/prisma";
import {
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createPresupuesto,
  createRemito,
  createCuentaCorrienteCliente,
  ensureConsumerFinal,
  createComprobanteBaseSchema,
} from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { exigirCajaParaEscritura, resolverSesionCaja } from "@/lib/caja/sesionCaja";
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import { AppErrorClass, ErrorCode, createError } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    usuarioSucursal: { findFirst: vi.fn(), findMany: vi.fn() },
    persona: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    facturaElectronica: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
// Se mockean los creadores y ensureConsumerFinal; el schema Zod y el resto del
// módulo siguen reales.
vi.mock("@/lib/services/comprobantes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/comprobantes")>()),
  createFacturaA: vi.fn(),
  createFacturaB: vi.fn(),
  createFacturaC: vi.fn(),
  createPresupuesto: vi.fn(),
  createRemito: vi.fn(),
  createCuentaCorrienteCliente: vi.fn(),
  ensureConsumerFinal: vi.fn(),
}));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(),
}));
vi.mock("@/lib/services/notificaciones", () => ({
  triggerStockBajoNotifications: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
// CAJA-001 T07: el timeout de locks y la sesión de caja (auth + lock de sucursal +
// caja abierta) se mockean; se prueba el orden y los argumentos con que se llaman.
vi.mock("@/lib/db/lock", () => ({ bloquearClave: vi.fn(), configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({
  exigirCajaParaEscritura: vi.fn(),
  resolverSesionCaja: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Datos de prueba
// ---------------------------------------------------------------------------

const TENANT_ID = 1n;
const USUARIO_ID = 7n;
const EMPLEADO_ID = 3n;
const CENTRO = 42n; // sucursal con stock
const NORTE = 43n; // sucursal sin stock
const CAJA_ID = 20n;
const CLIENTE_ID = 5;
const CLIENTE_FINAL_ID = 99;
const ARTICULO_ID = 50n;
const COMPROBANTE_ID = 100n;
const NUMERO = 15;

const T = TIPO_COMPROBANTE_VENTA;

const MSG_STOCK = "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 0";
const MSG_SIN_CUIT =
  "Para hacer una Factura A, el cliente necesita un CUIT válido. Cargalo en Clientes (campo DNI / CUIT) y confirmá la venta de nuevo.";
const MSG_LETRA_A =
  "La Factura A es solo para clientes Responsables Inscriptos o monotributistas. Elegí el cliente o emití una Factura B.";
const MSG_NC = "La Nota de Crédito se emite desde el detalle de la factura";

type ArticuloBase = Record<string, unknown> & { Id: bigint };

function articuloBase(overrides: Record<string, unknown> = {}): ArticuloBase {
  return {
    Id: ARTICULO_ID,
    Descripcion: "Yerba 1kg",
    DescuentaStock: true,
    PermiteStockNegativo: false,
    EsCombo: false,
    ArticulosCombo: [],
    Iva: { Porcentaje: "21" },
    PrecioCosto: "60",
    ...overrides,
  };
}

function configuracion(overrides: Record<string, unknown> = {}) {
  return {
    FacturaDescuentaStock: true,
    PresupuestoDescuentaStock: false,
    RemitoDescuentaStock: false,
    PuestoCajaSeparado: false,
    NotificacionesStockBajo: true,
    ...overrides,
  };
}

/** Body ya validado: 2 unidades de $100 = $200, en efectivo. */
function datosOk(overrides: Record<string, unknown> = {}) {
  return createComprobanteBaseSchema.parse({
    tipoComprobante: T.FACTURA_B,
    clienteId: null,
    detalles: [
      {
        articuloId: 50,
        codigo: "A-001",
        descripcion: "Yerba 1kg",
        cantidad: 2,
        precio: 100,
        iva: 21,
        subtotal: 200,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }],
    ...overrides,
  });
}

/** Autorización releída en la tx de un usuario con ventas:set y acceso a la sucursal. */
function autorizacionVentas(overrides: Record<string, unknown> = {}) {
  return {
    usuarioActivo: true,
    accesoSucursal: true,
    sucursalActiva: true,
    esSuperAdmin: false,
    esAdministrador: false,
    permisos: ["ventas:set"],
    operarCaja: false,
    ...overrides,
  };
}

const receptorConCuit = {
  Dni: "20123456786",
  Persona_Cliente: { CondicionIva: { Descripcion: "Monotributista" } },
};

// ---------------------------------------------------------------------------
// tx simulado. Todo lo que se escribe pasa por `log`; `confirmado` es lo que
// "quedó en la base": solo se vuelca si el callback de $transaction no rechaza.
// ---------------------------------------------------------------------------

type Tx = ReturnType<typeof crearTx>;

let log: string[];
let confirmado: string[];
let tx: Tx;
let stock: Map<bigint, number>;
/** Reservado por pedidos B2B por sucursal (PROV-005); vacío = sin reservas. */
let reservado: Map<bigint, number>;
let articulosEnBase: ArticuloBase[];
let comprobanteDevuelto: Record<string, unknown>;

function crearTx() {
  return {
    persona: {
      findFirst: vi.fn(async () => ({ Id: BigInt(CLIENTE_ID), TenantId: TENANT_ID })),
    },
    // Cuenta corriente y plazo del cliente (SPEC-CTA-001): por defecto activa y sin plazo
    persona_Cliente: {
      findFirst: vi.fn(async (): Promise<unknown> => ({ ActivarCtaCte: true, DiasPlazoPago: null })),
    },
    // Tabla propia del "flujo que llama" (la usa el gancho en los tests)
    pedidoPropio: {
      create: vi.fn(async () => {
        log.push("pedidoPropio.create");
      }),
    },
  };
}

function creador(nombre: string) {
  return async () => {
    log.push(nombre);
    return comprobanteDevuelto as never;
  };
}

function prepararCaminoFeliz() {
  comprobanteDevuelto = { Id: COMPROBANTE_ID, Numero: NUMERO, Total: "200" };
  stock = new Map([
    [CENTRO, 10],
    [NORTE, 0],
  ]);
  reservado = new Map();
  articulosEnBase = [articuloBase()];

  vi.mocked(prisma.persona.findFirst).mockResolvedValue(receptorConCuit as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(configuracion() as never);
  vi.mocked(configurarTimeoutLocks).mockImplementation(async () => {
    log.push("timeout");
  });
  vi.mocked(exigirCajaParaEscritura).mockImplementation((async () => {
    log.push("auth+caja");
    return { caja: { Id: CAJA_ID } };
  }) as never);
  vi.mocked(resolverSesionCaja).mockImplementation((async () => {
    log.push("auth+sucursal");
    return { caja: null, autorizacion: autorizacionVentas() };
  }) as never);
  vi.mocked(prisma.articulo.findMany).mockImplementation((async (arg: {
    include: { ArticuloStock: { where: { SucursalId: bigint } } };
  }) => {
    const sucursal = arg.include.ArticuloStock.where.SucursalId;
    return articulosEnBase.map((a) => ({
      ...a,
      ArticuloStock: stock.has(sucursal)
        ? [
            {
              ArticuloId: a.Id,
              SucursalId: sucursal,
              Stock: stock.get(sucursal),
              CantidadReservada: reservado.get(sucursal) ?? 0,
            },
          ]
        : [],
    }));
  }) as never);

  vi.mocked(getNextNumeroComprobante).mockImplementation(async () => {
    log.push("numero");
    return NUMERO;
  });
  vi.mocked(ensureConsumerFinal).mockImplementation(async () => {
    log.push("ensureConsumerFinal");
    return CLIENTE_FINAL_ID;
  });
  vi.mocked(createFacturaA).mockImplementation(creador("createFacturaA"));
  vi.mocked(createFacturaB).mockImplementation(creador("createFacturaB"));
  vi.mocked(createFacturaC).mockImplementation(creador("createFacturaC"));
  vi.mocked(createPresupuesto).mockImplementation(creador("createPresupuesto"));
  vi.mocked(createRemito).mockImplementation(creador("createRemito"));
  vi.mocked(createCuentaCorrienteCliente).mockImplementation(
    creador("createCuentaCorrienteCliente"),
  );

  vi.mocked(triggerStockBajoNotifications).mockResolvedValue(undefined as never);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) => {
    const resultado = await cb(tx); // si rechaza, no se confirma nada
    confirmado.push(...log);
    return resultado;
  }) as never);
}

function parametros(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: USUARIO_ID,
    empleadoId: EMPLEADO_ID,
    sucursalId: CENTRO,
    datos: datosOk(),
    ...overrides,
  } as Parameters<typeof crearVenta>[0];
}

/** Ejecuta y devuelve el error rechazado (falla el test si no rechaza). */
async function rechazo(p: Parameters<typeof crearVenta>[0]) {
  try {
    await crearVenta(p);
  } catch (e) {
    return e;
  }
  throw new Error("crearVenta debía rechazar y resolvió");
}

function expectErrorDeNegocio(e: unknown, mensaje: string, statusCode: number, code: ErrorCode) {
  expect(e).toBeInstanceOf(AppErrorClass);
  expect(e).toMatchObject({ message: mensaje, statusCode, code });
}

/** Argumentos de la primera llamada a un creador. */
function args(fn: unknown): unknown[] {
  return vi.mocked(fn as (...a: unknown[]) => unknown).mock.calls[0] as unknown[];
}

function expectSinEfectos(alConfirmar?: ReturnType<typeof vi.fn>) {
  if (alConfirmar) expect(alConfirmar).not.toHaveBeenCalled();
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
  expect(autorizarComprobante).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  log = [];
  confirmado = [];
  tx = crearTx();
  prepararCaminoFeliz();
});

// ---------------------------------------------------------------------------
// Venta en una sucursal dada (R5, D6)
// ---------------------------------------------------------------------------

describe("crearVenta — venta en una sucursal dada (R5)", () => {
  it("con la sucursal Centro valida contra el stock de Centro y la vende", async () => {
    const r = await crearVenta(parametros({ sucursalId: CENTRO }));
    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("lee el ArticuloStock de los artículos y de los componentes de combo solo de la sucursal recibida", async () => {
    await crearVenta(parametros({ sucursalId: CENTRO }));
    const arg = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as {
      include: {
        ArticuloStock: { where: unknown };
        ArticulosCombo: {
          include: { Componente: { include: { ArticuloStock: { where: unknown } } } };
        };
      };
    };
    expect(arg.include.ArticuloStock.where).toEqual({ SucursalId: CENTRO });
    expect(arg.include.ArticulosCombo.include.Componente.include.ArticuloStock.where).toEqual({
      SucursalId: CENTRO,
    });
  });

  it("le pasa la sucursal recibida al creador del comprobante", async () => {
    await crearVenta(parametros({ sucursalId: CENTRO }));
    // (tx, data, tenantId, usuarioId, empleadoId, numero, clienteId, iva21, iva105,
    //  descuentaStock, sucursalId, cajaId, esDiferido)
    const a = args(createFacturaB);
    expect(a[0]).toBe(tx);
    expect(a[10]).toBe(CENTRO);
  });

  it("avisa el stock bajo en la sucursal recibida", async () => {
    await crearVenta(parametros({ sucursalId: CENTRO }));
    expect(triggerStockBajoNotifications).toHaveBeenCalledWith(TENANT_ID, CENTRO, [ARTICULO_ID]);
  });

  it("no consulta usuario ni usuarioSucursal: usa solo la sucursal recibida", async () => {
    await crearVenta(parametros({ sucursalId: CENTRO }));
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.usuarioSucursal.findFirst).not.toHaveBeenCalled();
    expect(prisma.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });

  it("con la sucursal Norte (stock 0) la misma venta se rechaza por stock y no escribe nada", async () => {
    const e = await rechazo(parametros({ sucursalId: NORTE }));
    expectErrorDeNegocio(e, MSG_STOCK, 400, ErrorCode.VALIDATION_ERROR);
    expectSinEfectos();
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("un artículo sin fila de ArticuloStock en la sucursal cuenta como stock 0", async () => {
    stock.delete(NORTE);
    const e = await rechazo(parametros({ sucursalId: NORTE }));
    expectErrorDeNegocio(e, MSG_STOCK, 400, ErrorCode.VALIDATION_ERROR);
  });

  it("un artículo que permite stock negativo se vende aunque no haya stock en la sucursal", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    await expect(crearVenta(parametros({ sucursalId: NORTE }))).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("un combo valida el stock de sus componentes en la sucursal recibida", async () => {
    articulosEnBase = [
      articuloBase({
        Descripcion: "Combo Kiosco",
        EsCombo: true,
        ArticulosCombo: [
          {
            CantidadRequerida: "2",
            Componente: {
              Id: 60n,
              Descripcion: "Gaseosa",
              PermiteStockNegativo: false,
              ArticuloStock: [{ SucursalId: CENTRO, Stock: 1 }],
            },
          },
        ],
      }),
    ];
    const e = await rechazo(parametros({ sucursalId: CENTRO }));
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Gaseosa (requerido por: Combo Kiosco). Requerido: 4, Disponible: 1",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
  });
});

// ---------------------------------------------------------------------------
// Gancho alConfirmar (R2, R3, R7)
// ---------------------------------------------------------------------------

const TIPOS = [
  { nombre: "Factura A", tipo: T.FACTURA_A, creador: createFacturaA, paso: "createFacturaA" },
  { nombre: "Factura B", tipo: T.FACTURA_B, creador: createFacturaB, paso: "createFacturaB" },
  { nombre: "Factura C", tipo: T.FACTURA_C, creador: createFacturaC, paso: "createFacturaC" },
  { nombre: "Presupuesto", tipo: T.PRESUPUESTO, creador: createPresupuesto, paso: "createPresupuesto" },
  { nombre: "Remito", tipo: T.REMITO, creador: createRemito, paso: "createRemito" },
  {
    nombre: "Cuenta corriente de cliente",
    tipo: T.CUENTA_CORRIENTE_CLIENTE,
    creador: createCuentaCorrienteCliente,
    paso: "createCuentaCorrienteCliente",
  },
] as const;

describe("crearVenta — gancho alConfirmar dentro de la transacción", () => {
  it.each(TIPOS)(
    "$nombre: corre con el mismo tx y recibe el comprobante que devolvió el creador",
    async ({ tipo, creador: fnCreador }) => {
      const alConfirmar = vi.fn(async () => {});
      const r = await crearVenta(
        parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }), alConfirmar }),
      );
      expect(fnCreador).toHaveBeenCalledTimes(1);
      expect(alConfirmar).toHaveBeenCalledTimes(1);
      const [txRecibido, comprobante] = alConfirmar.mock.calls[0] as unknown as [unknown, unknown];
      expect(txRecibido).toBe(tx);
      expect(comprobante).toBe(comprobanteDevuelto);
      expect(r.comprobante).toBe(comprobanteDevuelto);
    },
  );

  it.each(TIPOS)(
    "$nombre: lo que escribe el gancho queda confirmado junto con la venta, y al final",
    async ({ tipo, paso }) => {
      const alConfirmar = vi.fn(async (t: Tx) => {
        await t.pedidoPropio.create();
      });
      await crearVenta(
        parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }), alConfirmar }),
      );
      expect(confirmado).toContain(paso);
      expect(confirmado).toContain("pedidoPropio.create");
      expect(confirmado.indexOf("pedidoPropio.create")).toBeGreaterThan(confirmado.indexOf(paso));
      expect(confirmado[confirmado.length - 1]).toBe("pedidoPropio.create");
    },
  );

  it("el gancho es opcional: sin él la venta se registra igual", async () => {
    await expect(crearVenta(parametros())).resolves.toMatchObject({ esDiferido: false });
    expect(confirmado).toContain("createFacturaB");
  });
});

describe("crearVenta — si el gancho falla no queda nada", () => {
  it("rechaza con el error del gancho (el mismo objeto) y no se confirma nada", async () => {
    const falla = new Error("el pedido ya no estaba reservado");
    const alConfirmar = vi.fn(async (t: Tx) => {
      await t.pedidoPropio.create();
      throw falla;
    });
    // La config pide stock bajo y la Factura B se autoriza en ARCA: si el gancho
    // fallara "tarde", se verían las dos llamadas
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const e = await rechazo(parametros({ alConfirmar }));

    expect(e).toBe(falla);
    expect(alConfirmar).toHaveBeenCalledTimes(1);
    // el creador y el número se ejecutaron, pero nada llegó a confirmarse
    expect(log).toEqual(expect.arrayContaining(["numero", "createFacturaB", "pedidoPropio.create"]));
    expect(confirmado).toEqual([]);
  });

  it("no llama a ARCA ni al aviso de stock bajo", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    const alConfirmar = vi.fn(async () => {
      throw new Error("falla");
    });
    await rechazo(parametros({ alConfirmar }));
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it.each(TIPOS)("$nombre: si el gancho falla no se confirma el comprobante", async ({ tipo }) => {
    const alConfirmar = vi.fn(async () => {
      throw new Error("falla");
    });
    await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }), alConfirmar }),
    );
    expect(confirmado).toEqual([]);
  });

  it("si el gancho lanza un AppErrorClass lo propaga con su código y mensaje", async () => {
    const alConfirmar = vi.fn(async () => {
      throw new AppErrorClass(ErrorCode.CONFLICT, "Pedido ya facturado", 409);
    });
    const e = await rechazo(parametros({ alConfirmar }));
    expectErrorDeNegocio(e, "Pedido ya facturado", 409, ErrorCode.CONFLICT);
  });
});

// ---------------------------------------------------------------------------
// Validaciones: ninguna corre el gancho ni abre la transacción (R3, R6)
// ---------------------------------------------------------------------------

describe("crearVenta — si una validación falla no corre el gancho", () => {
  const casos: {
    nombre: string;
    preparar?: () => void;
    datos: () => ReturnType<typeof datosOk>;
    mensaje: string;
    status: number;
    code: ErrorCode;
  }[] = [
    {
      nombre: "stock insuficiente",
      preparar: () => stock.set(CENTRO, 0),
      datos: () => datosOk(),
      mensaje: MSG_STOCK,
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
    },
    {
      nombre: "Nota de Crédito",
      datos: () => datosOk({ tipoComprobante: T.NOTA_CREDITO }),
      mensaje: MSG_NC,
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
    },
    {
      nombre: "receptor de Factura A sin CUIT",
      preparar: () =>
        vi.mocked(prisma.persona.findFirst).mockResolvedValue({ ...receptorConCuit, Dni: "" } as never),
      datos: () => datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }),
      mensaje: MSG_SIN_CUIT,
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
    },
    {
      nombre: "artículo inexistente",
      preparar: () => {
        articulosEnBase = [];
      },
      datos: () => datosOk(),
      mensaje: "Uno o más productos no fueron encontrados",
      status: 404,
      code: ErrorCode.NOT_FOUND,
    },
    {
      nombre: "formas de pago que no suman el total",
      datos: () => datosOk({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 150 }] }),
      mensaje: "El total de formas de pago (150) no coincide con el total de la venta (200)",
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
    },
  ];

  it.each(casos)(
    "$nombre: rechaza con el mensaje exacto, no corre alConfirmar y no abre la transacción",
    async ({ preparar, datos, mensaje, status, code }) => {
      preparar?.();
      const alConfirmar = vi.fn(async () => {});
      const e = await rechazo(parametros({ datos: datos(), alConfirmar }));
      expectErrorDeNegocio(e, mensaje, status, code);
      expectSinEfectos(alConfirmar);
    },
  );

  it("las validaciones no escriben nada: ningún creador ni numeración se ejecuta", async () => {
    stock.set(CENTRO, 0);
    await rechazo(parametros());
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(ensureConsumerFinal).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  it("la Nota de Crédito se rechaza antes de consultar nada en la base", async () => {
    await rechazo(parametros({ datos: datosOk({ tipoComprobante: T.NOTA_CREDITO }) }));
    expect(prisma.articulo.findMany).not.toHaveBeenCalled();
    expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("resuelve la caja con el usuario que vende, la sucursal de la venta y el permiso ventas:set, dentro del tx", async () => {
    await crearVenta(parametros());
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: TENANT_ID, usuarioId: USUARIO_ID, sucursalId: CENTRO },
      { permisoDominio: "ventas:set" },
    );
    expect(args(createFacturaB)[11]).toBe(CAJA_ID);
  });
});

// ---------------------------------------------------------------------------
// Las reglas del POS valen para cualquier flujo (R6)
// ---------------------------------------------------------------------------

describe("crearVenta — las reglas del POS valen para cualquier flujo (R6)", () => {
  it("Factura A a un cliente sin CUIT: AppErrorClass 400 con el mismo mensaje que el POS", async () => {
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({ ...receptorConCuit, Dni: "" } as never);
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }) }),
    );
    expectErrorDeNegocio(e, MSG_SIN_CUIT, 400, ErrorCode.VALIDATION_ERROR);
    expect(createFacturaA).not.toHaveBeenCalled();
  });

  it("Factura A a un cliente con CUIT inválido se rechaza igual", async () => {
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({
      ...receptorConCuit,
      Dni: "20123456780",
    } as never);
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }) }),
    );
    expectErrorDeNegocio(e, MSG_SIN_CUIT, 400, ErrorCode.VALIDATION_ERROR);
  });

  it("Factura A a un consumidor final se rechaza por la condición de IVA", async () => {
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({
      Dni: "20123456786",
      Persona_Cliente: { CondicionIva: { Descripcion: "Consumidor Final" } },
    } as never);
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }) }),
    );
    expectErrorDeNegocio(e, MSG_LETRA_A, 400, ErrorCode.VALIDATION_ERROR);
  });

  it("Factura A sin cliente (consumidor final, clienteId null) se rechaza y no busca persona", async () => {
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: null }) }),
    );
    expectErrorDeNegocio(e, MSG_LETRA_A, 400, ErrorCode.VALIDATION_ERROR);
    expect(prisma.persona.findFirst).not.toHaveBeenCalled();
  });

  it("Factura A a un cliente de otro comercio (no se encuentra con el tenant) se rechaza", async () => {
    vi.mocked(prisma.persona.findFirst).mockResolvedValue(null);
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }) }),
    );
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).statusCode).toBe(400);
    expectSinEfectos();
  });

  it("Factura A a un monotributista con CUIT válido se registra", async () => {
    await crearVenta(
      parametros({ datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }) }),
    );
    expect(createFacturaA).toHaveBeenCalledTimes(1);
  });

  it("la Nota de Crédito no se puede emitir por esta vía: AppErrorClass 400", async () => {
    const e = await rechazo(parametros({ datos: datosOk({ tipoComprobante: T.NOTA_CREDITO }) }));
    expectErrorDeNegocio(e, MSG_NC, 400, ErrorCode.VALIDATION_ERROR);
  });
});

// ---------------------------------------------------------------------------
// opciones.descuentaStock (D3)
// ---------------------------------------------------------------------------

describe("crearVenta — opciones.descuentaStock", () => {
  const configApagada = () =>
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ FacturaDescuentaStock: false }) as never,
    );
  const configPrendida = () =>
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ FacturaDescuentaStock: true }) as never,
    );

  it("true con la configuración apagada: valida el stock y rechaza si no alcanza", async () => {
    configApagada();
    stock.set(CENTRO, 1);
    const e = await rechazo(parametros({ opciones: { descuentaStock: true } }));
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 1",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expectSinEfectos();
  });

  it("true con la configuración apagada: pasa descuentaStock=true al creador", async () => {
    configApagada();
    await crearVenta(parametros({ opciones: { descuentaStock: true } }));
    expect(args(createFacturaB)[9]).toBe(true);
  });

  it("true con la configuración apagada: dispara el aviso de stock bajo", async () => {
    configApagada();
    await crearVenta(parametros({ opciones: { descuentaStock: true } }));
    expect(triggerStockBajoNotifications).toHaveBeenCalledWith(TENANT_ID, CENTRO, [ARTICULO_ID]);
  });

  it("true vale para cualquier tipo de comprobante, aunque su configuración esté apagada", async () => {
    // PresupuestoDescuentaStock: false en la configuración
    await crearVenta(
      parametros({
        datos: datosOk({ tipoComprobante: T.PRESUPUESTO }),
        opciones: { descuentaStock: true },
      }),
    );
    expect(args(createPresupuesto)[7]).toBe(true);
    expect(triggerStockBajoNotifications).toHaveBeenCalledTimes(1);
  });

  it("false con la configuración prendida: no controla el stock aunque no alcance", async () => {
    configPrendida();
    stock.set(CENTRO, 0);
    await expect(
      crearVenta(parametros({ opciones: { descuentaStock: false } })),
    ).resolves.toMatchObject({ comprobante: comprobanteDevuelto });
  });

  it("false con la configuración prendida: pasa descuentaStock=false al creador", async () => {
    configPrendida();
    await crearVenta(parametros({ opciones: { descuentaStock: false } }));
    expect(args(createFacturaB)[9]).toBe(false);
  });

  it("false con la configuración prendida: no dispara el aviso de stock bajo", async () => {
    configPrendida();
    await crearVenta(parametros({ opciones: { descuentaStock: false } }));
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("sin la opción y con la configuración prendida: controla stock, descuenta y avisa", async () => {
    configPrendida();
    await crearVenta(parametros());
    expect(args(createFacturaB)[9]).toBe(true);
    expect(triggerStockBajoNotifications).toHaveBeenCalledTimes(1);

    stock.set(CENTRO, 1);
    const e = await rechazo(parametros());
    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as Error).message).toMatch(/^Stock insuficiente/);
  });

  it("sin la opción y con la configuración apagada: no controla stock, no descuenta y no avisa", async () => {
    configApagada();
    stock.set(CENTRO, 0);
    await crearVenta(parametros());
    expect(args(createFacturaB)[9]).toBe(false);
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("con un objeto opciones vacío manda la configuración", async () => {
    configApagada();
    await crearVenta(parametros({ opciones: {} }));
    expect(args(createFacturaB)[9]).toBe(false);
  });

  it("sin la opción y sin configuración del comercio: no descuenta stock", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    await crearVenta(parametros());
    expect(args(createFacturaB)[9]).toBe(false);
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("la opción no viene del body: un descuentaStock dentro de datos no se toma en cuenta", async () => {
    configApagada();
    const datos = { ...datosOk(), descuentaStock: true } as ReturnType<typeof datosOk>;
    await crearVenta(parametros({ datos }));
    expect(args(createFacturaB)[9]).toBe(false);
  });

  it("con la preferencia NotificacionesStockBajo apagada no avisa, aunque descuente", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ NotificacionesStockBajo: false }) as never,
    );
    await crearVenta(parametros());
    expect(args(createFacturaB)[9]).toBe(true);
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("el aviso de stock bajo es fire-and-forget: si falla, la venta no rechaza", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(triggerStockBajoNotifications).mockRejectedValue(new Error("notif"));
    await expect(crearVenta(parametros())).resolves.toMatchObject({ comprobante: comprobanteDevuelto });
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith(
      "[stockBajo] Error al verificar notificaciones:",
      expect.any(Error),
    );
    spy.mockRestore();
  });

  it("el aviso de stock bajo solo incluye los artículos que descuentan stock", async () => {
    articulosEnBase = [
      articuloBase(),
      articuloBase({ Id: 51n, Descripcion: "Servicio de envío", DescuentaStock: false }),
    ];
    const datos = datosOk({
      detalles: [
        { articuloId: 50, codigo: "A", descripcion: "Yerba", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
        { articuloId: 51, codigo: "B", descripcion: "Envío", cantidad: 1, precio: 50, iva: 21, subtotal: 50 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 250 }],
    });
    await crearVenta(parametros({ datos }));
    expect(triggerStockBajoNotifications).toHaveBeenCalledWith(TENANT_ID, CENTRO, [ARTICULO_ID]);
  });
});

// ---------------------------------------------------------------------------
// Errores (D5, E9)
// ---------------------------------------------------------------------------

describe("crearVenta — errores", () => {
  it("los errores de negocio son AppErrorClass con su statusCode y código", async () => {
    const e1 = await rechazo(parametros({ datos: datosOk({ tipoComprobante: T.NOTA_CREDITO }) }));
    expectErrorDeNegocio(e1, MSG_NC, 400, ErrorCode.VALIDATION_ERROR);

    articulosEnBase = [];
    const e2 = await rechazo(parametros());
    expectErrorDeNegocio(e2, "Uno o más productos no fueron encontrados", 404, ErrorCode.NOT_FOUND);
  });

  it('"Cliente no encontrado" sigue siendo un Error común y no se confirma nada (E9)', async () => {
    tx.persona.findFirst.mockResolvedValue(null as never);
    const e = await rechazo(parametros({ datos: datosOk({ clienteId: CLIENTE_ID }) }));
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(AppErrorClass);
    expect((e as Error).message).toBe("Cliente no encontrado");
    expect(confirmado).toEqual([]);
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("el cliente de otro comercio no se encuentra: se busca con el TenantId de la sesión (E9)", async () => {
    tx.persona.findFirst.mockResolvedValue(null as never);
    await rechazo(parametros({ datos: datosOk({ clienteId: CLIENTE_ID }) }));
    expect(tx.persona.findFirst).toHaveBeenCalledWith({
      where: { Id: CLIENTE_ID, TenantId: TENANT_ID },
    });
  });

  it('cuenta corriente a consumidor final (sin cliente) lanza "Cliente no encontrado" como Error común', async () => {
    const e = await rechazo(
      parametros({ datos: datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: null }) }),
    );
    expect(e).not.toBeInstanceOf(AppErrorClass);
    expect((e as Error).message).toBe("Cliente no encontrado");
    expect(createCuentaCorrienteCliente).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
  });

  it("un cliente inexistente no corre el gancho", async () => {
    tx.persona.findFirst.mockResolvedValue(null as never);
    const alConfirmar = vi.fn(async () => {});
    await rechazo(parametros({ datos: datosOk({ clienteId: CLIENTE_ID }), alConfirmar }));
    expect(alConfirmar).not.toHaveBeenCalled();
  });

  it("un tipo de comprobante que no es de venta lanza 'Tipo de comprobante no soportado'", async () => {
    // el schema acepta 1..7: el 6 se rechaza antes; se fuerza un tipo fuera del switch
    const datos = { ...datosOk(), tipoComprobante: 99 } as ReturnType<typeof datosOk>;
    const e = await rechazo(parametros({ datos }));
    expect((e as Error).message).toBe("Tipo de comprobante no soportado");
    expect(confirmado).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Cuenta corriente de cliente: orden de caja y sucursal (E12)
// ---------------------------------------------------------------------------

describe("crearVenta — cuenta corriente de cliente (E12)", () => {
  it("llama a createCuentaCorrienteCliente con la caja y después la sucursal, en el orden de su firma", async () => {
    await crearVenta(
      parametros({
        datos: datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: CLIENTE_ID }),
      }),
    );
    // (tx, data, tenantId, usuarioId, empleadoId, numero, clienteId, cajaId, sucursalId)
    expect(createCuentaCorrienteCliente).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE }),
      TENANT_ID,
      USUARIO_ID,
      EMPLEADO_ID,
      NUMERO,
      CLIENTE_ID,
      CAJA_ID,
      CENTRO,
    );
  });

  it("con otra sucursal y otra caja no se invierten los ids", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 777n } } as never);
    await crearVenta(
      parametros({
        sucursalId: 888n,
        datos: datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: CLIENTE_ID }),
      }),
    );
    const a = args(createCuentaCorrienteCliente);
    expect(a[7]).toBe(777n);
    expect(a[8]).toBe(888n);
  });
});

// ---------------------------------------------------------------------------
// Qué devuelve (ARCA, diferido)
// ---------------------------------------------------------------------------

describe("crearVenta — resultado", () => {
  it("con ARCA autorizado devuelve el comprobante, el resultado de ARCA y el bloque fiscal `Sí`", async () => {
    const arca = {
      success: true,
      cae: "70123456789012",
      caeFchVto: "2026-12-21T00:00:00.000Z",
      cbteNumero: 15,
      estadoVisible: "Sí",
      intentoId: 9n,
    };
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue(arca as never);

    const r = await crearVenta(parametros());

    expect(r.comprobante).toEqual(comprobanteDevuelto);
    expect(r.esDiferido).toBe(false);
    expect(r.arcaResult).toEqual(arca);
    expect(r.fiscal).toEqual({
      estadoVisible: "Sí",
      mensaje: "La venta quedó registrada y la factura fue autorizada por ARCA.",
      cae: "70123456789012",
      cbteNumero: 15,
      intentoId: 9,
    });
    expect(r.arcaCompat).toMatchObject({ arcaStatus: "AUTORIZADO", cae: "70123456789012" });
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(TENANT_ID);
    expect(autorizarComprobante).toHaveBeenCalledWith(COMPROBANTE_ID, TENANT_ID, CENTRO, {
      procesoOrigen: "VENTA",
      usuarioId: USUARIO_ID,
    });
  });

  it("autoriza en ARCA después de confirmar la transacción", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockImplementation(async () => {
      expect(confirmado).toContain("createFacturaB");
      return { success: true, estadoVisible: "Sí" } as never;
    });
    await crearVenta(parametros());
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
  });

  it("con ARCA que rechaza (confirmado) devuelve igual la venta y el estado `Rechazada`", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const arca = {
      success: false,
      errores: "CUIT inválido",
      observaciones: "",
      resultado: "R",
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
    };
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue(arca as never);

    const r = await crearVenta(parametros());

    expect(r.comprobante).toEqual(comprobanteDevuelto);
    expect(r.arcaResult).toEqual(arca);
    expect(r.fiscal.estadoVisible).toBe("Rechazada");
    expect(r.fiscal.motivo).toBe("RECHAZO_ARCA");
    expect(r.fiscal.mensaje).toContain("ARCA rechazó la factura: CUIT inválido");
    expect(r.arcaCompat).toMatchObject({ arcaStatus: "RECHAZADO", arcaErrores: "CUIT inválido" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("con un corte de red (resultado incierto) NO informa un rechazo: `Por verificar`", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "timeout",
      estadoVisible: "Por verificar",
      motivo: "RESULTADO_INCIERTO",
      intentoId: 4n,
    } as never);

    const r = await crearVenta(parametros());

    expect(r.fiscal).toEqual({
      estadoVisible: "Por verificar",
      mensaje: expect.stringContaining("La venta quedó registrada; la factura quedó por verificar en ARCA"),
      intentoId: 4,
      motivo: "RESULTADO_INCIERTO",
    });
    expect(r.arcaCompat.arcaStatus).toBe("PENDIENTE");
    warn.mockRestore();
  });

  it("con la facturación electrónica deshabilitada devuelve arcaResult null, `No aplica` y no autoriza", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    const r = await crearVenta(parametros());
    expect(r.comprobante).toEqual(comprobanteDevuelto);
    expect(r.esDiferido).toBe(false);
    expect(r.arcaResult).toBeNull();
    expect(r.fiscal.estadoVisible).toBe("No aplica");
    expect(r.arcaCompat.arcaStatus).toBeNull();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  describe("si ARCA lanza un error inesperado la venta ya confirmada no rechaza", () => {
    let spyError: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      spyError = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockRejectedValue(new Error("timeout ARCA"));
    });
    afterEach(() => spyError.mockRestore());

    it("con la factura electrónica reservada o enviada: `Por verificar`", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
        Estado: "PENDIENTE",
        EstadoTecnico: "RESULTADO_INCIERTO",
        CAE: null,
        CAEFchVto: null,
        CbteNumero: 31,
        IntentoVigenteId: 8n,
      } as never);

      const r = await crearVenta(parametros());

      expect(r.arcaResult).toBeNull();
      expect(r.fiscal.estadoVisible).toBe("Por verificar");
      expect(r.fiscal.intentoId).toBe(8);
      expect(r.fiscal.cbteNumero).toBeUndefined();
      expect(r.arcaCompat.arcaStatus).toBe("PENDIENTE");
      expect(prisma.facturaElectronica.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { ComprobanteId: COMPROBANTE_ID, TenantId: TENANT_ID } }),
      );
    });

    it("sin factura electrónica (nada reservado ni enviado): `No` con detalle", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);

      const r = await crearVenta(parametros());

      expect(r.fiscal.estadoVisible).toBe("No");
      expect(r.fiscal.mensaje).toContain("antes de enviarla a ARCA");
      expect(r.arcaCompat.arcaStatus).toBe("PENDIENTE");
    });

    it("si ni siquiera se puede leer la factura electrónica: `Por verificar`, nunca `Rechazada`", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockRejectedValue(new Error("base caída"));

      const r = await crearVenta(parametros());

      expect(r.comprobante).toEqual(comprobanteDevuelto);
      expect(r.fiscal.estadoVisible).toBe("Por verificar");
    });
  });

  it("si no se puede leer la configuración fiscal, la venta queda registrada y el estado es `No`", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(isFacturacionElectronicaHabilitada).mockRejectedValue(new Error("base caída"));

    const r = await crearVenta(parametros());

    expect(r.comprobante).toEqual(comprobanteDevuelto);
    expect(r.fiscal.estadoVisible).toBe("No");
    expect(autorizarComprobante).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it.each([
    ["Presupuesto", T.PRESUPUESTO],
    ["Remito", T.REMITO],
    ["Cuenta corriente de cliente", T.CUENTA_CORRIENTE_CLIENTE],
  ])("%s no requiere ARCA: no consulta si está habilitada, arcaResult es null y es `No aplica`", async (_n, tipo) => {
    const r = await crearVenta(
      parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }),
    );
    expect(r.arcaResult).toBeNull();
    expect(r.fiscal.estadoVisible).toBe("No aplica");
    expect(r.arcaCompat.arcaStatus).toBeNull();
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("en modo diferido (PuestoCajaSeparado) devuelve esDiferido=true, sin caja, sin formas de pago y sin llamar a ARCA (`No`: se autoriza al cobrar)", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const r = await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(r.comprobante).toEqual(comprobanteDevuelto);
    expect(r.esDiferido).toBe(true);
    expect(r.arcaResult).toBeNull();
    expect(r.fiscal.estadoVisible).toBe("No");
    expect(r.fiscal.mensaje).toBe(
      "La venta quedó registrada; la factura se autorizará en ARCA cuando se cobre.",
    );
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    const a = args(createFacturaB);
    expect(a[11]).toBeUndefined(); // cajaId
    expect(a[12]).toBe(true); // esDiferido
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("el modo diferido solo aplica a las facturas: un presupuesto sigue exigiendo caja", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const e = await rechazo(parametros({ datos: datosOk({ tipoComprobante: T.PRESUPUESTO }) }));
    expectErrorDeNegocio(e, "No hay una caja abierta en esta sucursal", 409, ErrorCode.CONFLICT);
    expect(resolverSesionCaja).not.toHaveBeenCalled();
  });

  it("en modo diferido el gancho también corre dentro de la transacción", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    const alConfirmar = vi.fn(async () => {});
    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }), alConfirmar }));
    expect(alConfirmar).toHaveBeenCalledTimes(1);
    expect(alConfirmar.mock.calls[0]).toEqual([tx, comprobanteDevuelto]);
  });

  it("abre una sola transacción por venta", async () => {
    await crearVenta(parametros());
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 30000 });
  });

  it("sin cliente resuelve el consumidor final dentro de la transacción y se lo pasa al creador", async () => {
    await crearVenta(parametros({ datos: datosOk({ clienteId: null }) }));
    expect(ensureConsumerFinal).toHaveBeenCalledWith(tx, TENANT_ID);
    expect(args(createFacturaB)[6]).toBe(CLIENTE_FINAL_ID);
    expect(tx.persona.findFirst).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Multi-tenant (R4)
// ---------------------------------------------------------------------------

describe("crearVenta — multi-tenant (R4)", () => {
  it.each([
    ["number", 1],
    ["bigint", 1n],
  ])("acepta el tenantId como %s y filtra con el mismo TenantId", async (_tipo, tenantId) => {
    await crearVenta(
      parametros({
        tenantId,
        datos: datosOk({ clienteId: CLIENTE_ID }),
      }),
    );

    // cliente
    expect(tx.persona.findFirst).toHaveBeenCalledWith({
      where: { Id: CLIENTE_ID, TenantId: 1n },
    });
    // artículos
    const art = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as {
      where: { TenantId: bigint; EstaEliminado: boolean };
    };
    expect(art.where).toMatchObject({ TenantId: 1n, EstaEliminado: false });
    // configuración
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 1n, EstaEliminado: false },
    });
    // numeración, creador y aviso de stock bajo reciben un bigint
    expect(vi.mocked(getNextNumeroComprobante).mock.calls[0][0]).toBe(1n);
    expect(args(createFacturaB)[2]).toBe(1n);
    expect(vi.mocked(triggerStockBajoNotifications).mock.calls[0][0]).toBe(1n);
  });

  it.each([
    ["number", 1],
    ["bigint", 1n],
  ])("Factura A con tenantId %s: el receptor se busca con ese TenantId", async (_tipo, tenantId) => {
    await crearVenta(
      parametros({
        tenantId,
        datos: datosOk({ tipoComprobante: T.FACTURA_A, clienteId: CLIENTE_ID }),
      }),
    );
    expect(prisma.persona.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: BigInt(CLIENTE_ID), TenantId: 1n } }),
    );
  });

  it("el consumidor final y ARCA también usan el tenantId recibido", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true } as never);
    await crearVenta(parametros({ tenantId: 5, datos: datosOk({ clienteId: null }) }));
    expect(ensureConsumerFinal).toHaveBeenCalledWith(tx, 5n);
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(5n);
    expect(autorizarComprobante).toHaveBeenCalledWith(COMPROBANTE_ID, 5n, CENTRO, expect.any(Object));
  });

  it("el tenantId no se toma de datos: un tenantId dentro del body se ignora", async () => {
    const datos = { ...datosOk({ clienteId: CLIENTE_ID }), tenantId: 999 } as ReturnType<typeof datosOk>;
    await crearVenta(parametros({ tenantId: 1, datos }));
    expect(tx.persona.findFirst).toHaveBeenCalledWith({
      where: { Id: CLIENTE_ID, TenantId: 1n },
    });
    expect(args(createFacturaB)[2]).toBe(1n);
  });
});

// ---------------------------------------------------------------------------
// Caja de la sucursal de la venta (D8, R10, CAJA-3), resuelta en la tx (CAJA-001 T07)
// ---------------------------------------------------------------------------

describe("crearVenta — la caja es la de la sucursal de la venta (CAJA-3)", () => {
  it("sin caja abierta en la sucursal: 409 del resolver, sin gancho, sin número ni comprobante", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const alConfirmar = vi.fn(async () => {});

    const e = await rechazo(parametros({ alConfirmar }));

    expectErrorDeNegocio(e, "No hay una caja abierta en esta sucursal", 409, ErrorCode.CONFLICT);
    expect(alConfirmar).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("una cuenta corriente de cliente sin caja también da 409 y no numera", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const e = await rechazo(
      parametros({
        datos: datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: CLIENTE_ID }),
      }),
    );
    expect((e as AppErrorClass).statusCode).toBe(409);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createCuentaCorrienteCliente).not.toHaveBeenCalled();
  });

  it("el resolver recibe la sucursal de la venta y los creadores la caja que devuelve", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 888n } } as never);

    await crearVenta(parametros({ sucursalId: NORTE }));

    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: NORTE,
    });
    expect(args(createFacturaB)[10]).toBe(NORTE);
    expect(args(createFacturaB)[11]).toBe(888n);
  });
});
// ---------------------------------------------------------------------------
// CAJA-001 T01: caracterización del flujo financiero actual de la venta.
// Los tests con "Caracterización CAJA-001 T01: comportamiento actual" fijan algo
// que SPEC-CAJA-001 va a cambiar. Los creadores de comprobante (que escriben
// Movimiento, FormaPago, Caja y DetalleCaja) están mockeados: acá se fija lo
// que crearVenta les entrega, en qué transacción y en qué orden.
// ---------------------------------------------------------------------------

describe("crearVenta — transacción identificable (CAJA-001 T01)", () => {
  it("todo lo que escribe la venta (número, cliente, creador y gancho) usa el mismo tx de una única $transaction", async () => {
    const alConfirmar = vi.fn(async () => {});

    await crearVenta(parametros({ datos: datosOk({ clienteId: null }), alConfirmar }));

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getNextNumeroComprobante).mock.calls[0][3]).toBe(tx);
    expect(vi.mocked(ensureConsumerFinal).mock.calls[0][0]).toBe(tx);
    expect(args(createFacturaB)[0]).toBe(tx);
    expect(alConfirmar.mock.calls[0][0]).toBe(tx);
  });

  it("la numeración se pide con el tx, sin sucursal y con el tipo del comprobante", async () => {
    await crearVenta(parametros());

    expect(getNextNumeroComprobante).toHaveBeenCalledWith(TENANT_ID, T.FACTURA_B, null, tx);
  });

  it("el número se pide dentro de la transacción y antes de crear el comprobante", async () => {
    await crearVenta(parametros());

    expect(log.indexOf("numero")).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("numero")).toBeLessThan(log.indexOf("createFacturaB"));
    expect(confirmado).toContain("numero");
  });

  it("la $transaction lleva timeout de 30 s, como la compra (el lock de caja espera hasta 5 s)", async () => {
    await crearVenta(parametros());

    expect(vi.mocked(prisma.$transaction).mock.calls[0]).toHaveLength(2);
    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });
});

describe("crearVenta — sesión de caja dentro de la transacción (CAJA-001 T07)", () => {
  it("el orden dentro del tx es: timeout de locks, autorización + caja, cliente, contador, comprobante", async () => {
    await crearVenta(parametros());

    expect(log).toEqual(["timeout", "auth+caja", "ensureConsumerFinal", "numero", "createFacturaB"]);
  });

  it("el timeout y la caja se piden con el mismo tx que el contador y los creadores, y no antes de abrir la transacción", async () => {
    await crearVenta(parametros());

    expect(vi.mocked(configurarTimeoutLocks).mock.calls[0][0]).toBe(tx);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
    expect(vi.mocked(configurarTimeoutLocks).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(prisma.$transaction).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(exigirCajaParaEscritura).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(prisma.$transaction).mock.invocationCallOrder[0],
    );
  });

  it("el resolver vive dentro de la tx: sin tx no se llama (las validaciones previas rechazan antes)", async () => {
    stock.set(CENTRO, 0);
    await rechazo(parametros());

    expect(configurarTimeoutLocks).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("pide caja:set y ventas:set vía el resolver (permisoDominio ventas:set) con el actor autenticado", async () => {
    await crearVenta(parametros());

    expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: CENTRO,
    });
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][2]).toEqual({
      permisoDominio: "ventas:set",
    });
  });

  it("no toma locks por su cuenta: de caja se ocupa el resolver y del contador getNextNumeroComprobante", async () => {
    await crearVenta(parametros());

    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it.each([
    ["sin caja:set o sin ventas:set", 403, "No tenés permiso para realizar esta operación"],
    ["no es el responsable en TURNO_UNICO", 403, "La caja está a cargo de Laura: solo el responsable puede operarla"],
  ])("403 del resolver (%s): no numera, no crea nada y no llama a ARCA", async (_n, status, mensaje) => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(createError.forbidden(mensaje));
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const e = await rechazo(parametros());

    expectErrorDeNegocio(e, mensaje, status, ErrorCode.FORBIDDEN);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
  });

  it("COMPARTIDA: cualquier operador habilitado vende en la caja del responsable (el comprobante es del actor)", async () => {
    // El resolver devuelve la caja abierta por otro (responsable 99); el actor es USUARIO_ID.
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: CAJA_ID, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as never);

    await crearVenta(parametros());

    const a = args(createFacturaB);
    expect(a[3]).toBe(USUARIO_ID);
    expect(a[11]).toBe(CAJA_ID);
  });

  it("caja cerrada entre medio: el creador falla con 409 y no se confirma nada ni se llama a ARCA ni al aviso de stock", async () => {
    vi.mocked(createFacturaB).mockRejectedValue(
      createError.conflict("La caja se cerró mientras se registraba la operación"),
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const e = await rechazo(parametros());

    expect((e as AppErrorClass).statusCode).toBe(409);
    expect(confirmado).toEqual([]);
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("la tx tiene timeout de 30 s (el lock de caja puede esperar hasta 5 s)", async () => {
    await crearVenta(parametros());

    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });

  it("un presupuesto o un remito también exigen la caja, dentro de la tx", async () => {
    await crearVenta(parametros({ datos: datosOk({ tipoComprobante: T.PRESUPUESTO }) }));

    expect(log.indexOf("auth+caja")).toBeLessThan(log.indexOf("numero"));
    expect(args(createPresupuesto)[9]).toBe(CAJA_ID);
  });
});

describe("crearVenta — TipoPago solo 1..5 (CAJA-001 T07)", () => {
  // Se arma el payload sin pasar por el schema, como lo haría un llamador directo.
  const conTipoPago = (tipoPago: number) =>
    ({
      ...datosOk(),
      formasPago: [{ tipoPago, monto: 200 }],
    }) as ReturnType<typeof datosOk>;

  it.each([0, 6, 99, -1, 1.5, Number.NaN])(
    "tipoPago %s: 400 antes de leer o escribir nada, sin coerción",
    async (tipoPago) => {
      const e = await rechazo(parametros({ datos: conTipoPago(tipoPago) }));

      expect(e).toBeInstanceOf(AppErrorClass);
      expect((e as AppErrorClass).statusCode).toBe(400);
      expect(e).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
      expectSinEfectos();
      expect(prisma.articulo.findMany).not.toHaveBeenCalled();
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    },
  );

  it.each([1, 2, 3, 4, 5])("tipoPago %s es válido", async (tipoPago) => {
    // El medio 4 (cuenta corriente) exige un cliente identificado con la cuenta activa (PQ2)
    await crearVenta(
      parametros({ datos: { ...conTipoPago(tipoPago), clienteId: CLIENTE_ID } }),
    );
    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("una línea inválida entre líneas válidas rechaza la venta entera", async () => {
    const datos = {
      ...datosOk(),
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
        { tipoPago: 99, monto: 100 },
      ],
    } as ReturnType<typeof datosOk>;
    const e = await rechazo(parametros({ datos }));
    expect((e as AppErrorClass).statusCode).toBe(400);
    expect(createFacturaB).not.toHaveBeenCalled();
  });
});

describe("crearVenta — venta diferida con lock de sucursal (CAJA-001 T07)", () => {
  beforeEach(() => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
  });

  it("no exige caja pero toma la autorización y el lock de la sucursal, antes del contador y del comprobante", async () => {
    const r = await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(r.esDiferido).toBe(true);
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(resolverSesionCaja).toHaveBeenCalledTimes(1);
    // D1 (CAJA-002): la pendiente toma `caja:` COMPARTIDO (modo "escritura")
    expect(vi.mocked(resolverSesionCaja).mock.calls[0]).toEqual([
      tx,
      { tenantId: TENANT_ID, usuarioId: USUARIO_ID, sucursalId: CENTRO },
      "escritura",
    ]);
    expect(log).toEqual([
      "timeout",
      "auth+sucursal",
      "ensureConsumerFinal",
      "numero",
      "createFacturaB",
    ]);
  });

  it("crea la pendiente con tenant y sucursal, sin caja y marcada diferida", async () => {
    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    const a = args(createFacturaB);
    expect(a[2]).toBe(TENANT_ID);
    expect(a[10]).toBe(CENTRO);
    expect(a[11]).toBeUndefined();
    expect(a[12]).toBe(true);
  });

  it.each([
    ["Factura A", T.FACTURA_A, createFacturaA],
    ["Factura B", T.FACTURA_B, createFacturaB],
    ["Factura C", T.FACTURA_C, createFacturaC],
  ])(
    "%s diferida con formas de pago en el payload: 400 y no escribe nada (ni tx, ni lock, ni número)",
    async (_n, tipo, creador) => {
      const alConfirmar = vi.fn(async () => {});
      const e = await rechazo(
        parametros({
          alConfirmar,
          datos: datosOk({
            tipoComprobante: tipo,
            clienteId: CLIENTE_ID,
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }],
          }),
        }),
      );

      expect(e).toBeInstanceOf(AppErrorClass);
      expect((e as AppErrorClass).statusCode).toBe(400);
      expectSinEfectos(alConfirmar);
      expect(resolverSesionCaja).not.toHaveBeenCalled();
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(creador).not.toHaveBeenCalled();
      expect(log).toEqual([]);
    },
  );

  it("diferida con una forma de cuenta corriente también se rechaza (no lleva formas)", async () => {
    const e = await rechazo(
      parametros({
        datos: datosOk({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200 }] }),
      }),
    );
    expect((e as AppErrorClass).statusCode).toBe(400);
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("sin acceso a la sucursal: 403 y no crea la pendiente", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue({
      caja: null,
      autorizacion: autorizacionVentas({ accesoSucursal: false }),
    } as never);

    const e = await rechazo(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(e).toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("sin ventas:set (releído de la base): 403, aunque tenga caja:set", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue({
      caja: null,
      autorizacion: autorizacionVentas({ permisos: ["caja:set"], operarCaja: true }),
    } as never);

    const e = await rechazo(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect((e as AppErrorClass).statusCode).toBe(403);
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it.each([
    ["administrador", { esAdministrador: true, permisos: [] }],
    ["superadmin", { esSuperAdmin: true, permisos: [] }],
  ])("%s crea la pendiente sin necesitar la clave suelta ventas:set", async (_n, auth) => {
    vi.mocked(resolverSesionCaja).mockResolvedValue({
      caja: null,
      autorizacion: autorizacionVentas(auth),
    } as never);

    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("sucursal inactiva o usuario inactivo: 403", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue({
      caja: null,
      autorizacion: autorizacionVentas({ sucursalActiva: false }),
    } as never);
    const e = await rechazo(parametros({ datos: datosOk({ formasPago: [] }) }));
    expect((e as AppErrorClass).statusCode).toBe(403);
  });

  it("si el lock de la sucursal vence (409), no queda pendiente creada", async () => {
    vi.mocked(resolverSesionCaja).mockRejectedValue(createError.conflict("lock"));
    const e = await rechazo(parametros({ datos: datosOk({ formasPago: [] }) }));
    expect((e as AppErrorClass).statusCode).toBe(409);
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
  });

  it("la diferida no llama a ARCA y el gancho corre en la misma tx", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    const alConfirmar = vi.fn(async () => {});

    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }), alConfirmar }));

    expect(alConfirmar.mock.calls[0][0]).toBe(tx);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });
});
describe("crearVenta — pago mixto (CAJA-001 T01)", () => {
  const mixto = [
    { tipoPago: TIPO_PAGO.EFECTIVO, monto: 120 },
    { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" },
    { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 30 },
  ];

  it("entrega todas las formas de pago, en su orden, al creador del comprobante", async () => {
    await crearVenta(parametros({ datos: datosOk({ formasPago: mixto }) }));

    const data = args(createFacturaB)[1] as { formasPago: unknown[] };
    expect(data.formasPago).toEqual(mixto);
  });

  it("valida que la suma de las líneas sea el total de la venta", async () => {
    await crearVenta(parametros({ datos: datosOk({ formasPago: mixto }) }));
    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("una suma distinta del total se rechaza con el mensaje de hoy y sin escribir nada", async () => {
    const e = await rechazo(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 50, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    expectErrorDeNegocio(
      e,
      "El total de formas de pago (150) no coincide con el total de la venta (200)",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expectSinEfectos();
  });

  it("tolera medio centavo de diferencia entre la suma de las líneas y el total", async () => {
    await crearVenta(
      parametros({
        datos: datosOk({
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 99.995, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("el total que se compara es subtotal menos descuento (el descuento no se resta dos veces)", async () => {
    await crearVenta(
      parametros({
        datos: datosOk({
          descuento: 20,
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
            { tipoPago: TIPO_PAGO.TARJETA, monto: 80, tipoTarjeta: "CREDITO" },
          ],
        }),
      }),
    );

    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("con descuento, las líneas que suman el subtotal sin descontar se rechazan", async () => {
    const e = await rechazo(parametros({ datos: datosOk({ descuento: 20 }) }));

    expectErrorDeNegocio(
      e,
      "El total de formas de pago (200) no coincide con el total de la venta (180)",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
  });

  it("el mismo medio puede repetirse en varias líneas: crearVenta no las junta ni las deduplica", async () => {
    const repetidas = [
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
    ];

    await crearVenta(parametros({ datos: datosOk({ formasPago: repetidas }) }));

    expect((args(createFacturaB)[1] as { formasPago: unknown[] }).formasPago).toEqual(repetidas);
  });

  // Caracterización CAJA-001 T01, ajustada por SPEC-CTA-001 PQ2: el cliente tiene que tener la cuenta corriente activa
  it("una línea de cuenta corriente dentro de un pago mixto de una factura pasa igual: crearVenta no la distingue del dinero", async () => {
    const conCtaCte = [
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 },
    ];

    await crearVenta(
      parametros({ datos: datosOk({ clienteId: CLIENTE_ID, formasPago: conCtaCte }) }),
    );

    expect((args(createFacturaB)[1] as { formasPago: unknown[] }).formasPago).toEqual(conCtaCte);
  });

  it("el esquema del body solo admite medios del 1 al 5", () => {
    expect(
      createComprobanteBaseSchema.safeParse({
        tipoComprobante: T.FACTURA_B,
        detalles: [
          {
            articuloId: 50,
            codigo: "A",
            descripcion: "x",
            cantidad: 1,
            precio: 1,
            iva: 21,
            subtotal: 1,
          },
        ],
        formasPago: [{ tipoPago: 6, monto: 1 }],
      }).success,
    ).toBe(false);
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("el total sale de los subtotales que manda el cliente: un renglón con subtotal distinto de cantidad por precio se acepta", async () => {
    const datos = datosOk({
      detalles: [
        {
          articuloId: 50,
          codigo: "A-001",
          descripcion: "Yerba 1kg",
          cantidad: 2,
          precio: 100,
          iva: 21,
          subtotal: 150,
        },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 150 }],
    });

    await crearVenta(parametros({ datos }));

    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("en modo diferido las formas de pago del body se rechazan con 400 antes de escribir (CAJA-001 T07)", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    const parcial = [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }];

    const e = await rechazo(parametros({ datos: datosOk({ formasPago: parcial }) }));

    expect((e as AppErrorClass).statusCode).toBe(400);
    expectSinEfectos();
    expect(createFacturaB).not.toHaveBeenCalled();
  });
});

describe("crearVenta — ARCA fuera de la transacción (CAJA-001 T01)", () => {
  /** $transaction que marca cuándo está "adentro" y cuándo ya confirmó. */
  function transaccionConMarca() {
    const estado = { dentro: false };
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) => {
      estado.dentro = true;
      try {
        const resultado = await cb(tx);
        confirmado.push(...log);
        return resultado;
      } finally {
        estado.dentro = false;
      }
    }) as never);
    return estado;
  }

  it("consulta si ARCA está habilitada y autoriza SOLO cuando la transacción ya terminó", async () => {
    const estado = transaccionConMarca();
    const adentro: boolean[] = [];
    vi.mocked(isFacturacionElectronicaHabilitada).mockImplementation(async () => {
      adentro.push(estado.dentro);
      return true;
    });
    vi.mocked(autorizarComprobante).mockImplementation(async () => {
      adentro.push(estado.dentro);
      expect(confirmado).toContain("createFacturaB");
      return { success: true } as never;
    });

    await crearVenta(parametros());

    expect(adentro).toEqual([false, false]);
  });

  it("el orden es: transacción, después la consulta de habilitación, después la autorización", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true } as never);

    await crearVenta(parametros());

    const orden = (m: unknown) =>
      (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    expect(orden(prisma.$transaction)).toBeLessThan(orden(isFacturacionElectronicaHabilitada));
    expect(orden(isFacturacionElectronicaHabilitada)).toBeLessThan(orden(autorizarComprobante));
  });

  it("la base se confirma antes de ARCA: si ARCA rechaza, la venta (comprobante y caja) queda confirmada y no se revierte", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: ["CUIT inválido"],
      observaciones: [],
      resultado: "R",
    } as never);

    const r = await crearVenta(parametros());

    expect(confirmado).toContain("createFacturaB");
    expect(r.comprobante).toBe(comprobanteDevuelto);
    // no hay una segunda transacción de compensación ni anulación
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("autoriza con el id del comprobante recién creado, el comercio y la sucursal de la venta", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true } as never);

    await crearVenta(parametros({ sucursalId: CENTRO }));

    expect(autorizarComprobante).toHaveBeenCalledWith(COMPROBANTE_ID, TENANT_ID, CENTRO, {
      procesoOrigen: "VENTA",
      usuarioId: USUARIO_ID,
    });
  });

  it("ARCA con timeout o resultado incierto: la venta y su cobro quedan, se llama una sola vez y no hay otra transacción (CAJA-001 T07)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("timeout ARCA"));

    const r = await crearVenta(parametros());

    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(r.arcaResult).toBeNull();
    expect(confirmado).toContain("createFacturaB");
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("si la transacción falla, ARCA ni se consulta (no se autoriza una venta que no se guardó)", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(createFacturaB).mockRejectedValue(new Error("falla de base"));

    await expect(crearVenta(parametros())).rejects.toThrow("falla de base");

    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
  });

  it.each([
    ["Factura A", T.FACTURA_A],
    ["Factura B", T.FACTURA_B],
    ["Factura C", T.FACTURA_C],
  ])("%s: autoriza en ARCA después del commit", async (_n, tipo) => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockImplementation(async () => {
      expect(confirmado.length).toBeGreaterThan(0);
      return { success: true } as never;
    });

    await crearVenta(
      parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }),
    );

    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("el cobro y la autorización fiscal van juntos: sin ARCA habilitada la venta igual se cobra y devuelve arcaResult null", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const r = await crearVenta(parametros());

    expect(confirmado).toContain("createFacturaB");
    expect(r.arcaResult).toBeNull();
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("en modo diferido no se autoriza en el alta: la autorización queda para el cobro posterior", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    // FISC-003 T11: se consulta si ARCA está habilitada sólo para informar el estado
    // (`No`: se autoriza al cobrar); nunca se pide el CAE en el alta
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (SPEC-CAJA-001 T07): huecos de aceptación que valen
// para TODOS los tipos de comprobante que escribe crearVenta, no solo la Factura B.
// ---------------------------------------------------------------------------

describe("crearVenta — matriz transversal de caja por tipo de comprobante (CAJA-001 T07)", () => {
  // [nombre, tipo, creador, índice de la caja, índice de la sucursal] en la firma de cada creador
  const TIPOS = [
    ["Factura A", T.FACTURA_A, createFacturaA, 11, 10, "createFacturaA"],
    ["Factura B", T.FACTURA_B, createFacturaB, 11, 10, "createFacturaB"],
    ["Factura C", T.FACTURA_C, createFacturaC, 9, 8, "createFacturaC"],
    ["Presupuesto", T.PRESUPUESTO, createPresupuesto, 9, 8, "createPresupuesto"],
    ["Remito", T.REMITO, createRemito, 9, 8, "createRemito"],
    ["Cobro de cuenta corriente (tipo 7)", T.CUENTA_CORRIENTE_CLIENTE, createCuentaCorrienteCliente, 7, 8, "createCuentaCorrienteCliente"],
  ] as const;

  it.each(TIPOS)(
    "%s: el orden es timeout de locks → autorización + caja → contador → creador, todo en el mismo tx",
    async (_nombre, tipo, _creador, _idxCaja, _idxSucursal, nombreEnLog) => {
      await crearVenta(parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }));

      expect(log).toEqual(["timeout", "auth+caja", "numero", nombreEnLog]);
    },
  );

  it.each(TIPOS)(
    "%s: el creador recibe el actor autenticado, el tenant de la sesión y la caja y sucursal resueltas en la tx",
    async (_nombre, tipo, creador, idxCaja, idxSucursal) => {
      vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
        caja: { Id: 777n, UsuarioAperturaId: 99n },
        modalidad: "COMPARTIDA",
      } as never);

      await crearVenta(parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }));

      const a = args(creador);
      expect(a[0]).toBe(tx);
      expect(a[2]).toBe(TENANT_ID);
      expect(a[3]).toBe(USUARIO_ID); // el actor, no el responsable (99)
      expect(a[4]).toBe(EMPLEADO_ID);
      expect(a[idxCaja]).toBe(777n);
      expect(a[idxSucursal]).toBe(CENTRO);
    },
  );

  it.each(TIPOS)(
    "%s: el tenant, el actor, la sucursal y la caja nunca salen del body (datos con ids ajenos se ignoran)",
    async (_nombre, tipo, creador, idxCaja, idxSucursal) => {
      const datos = {
        ...datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }),
        tenantId: 999,
        usuarioId: 999,
        empleadoId: 999,
        sucursalId: 999,
        cajaId: 999,
        responsableId: 999,
      } as ReturnType<typeof datosOk>;

      await crearVenta(parametros({ datos }));

      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
        tenantId: TENANT_ID,
        usuarioId: USUARIO_ID,
        sucursalId: CENTRO,
      });
      const a = args(creador);
      expect(a[2]).toBe(TENANT_ID);
      expect(a[3]).toBe(USUARIO_ID);
      expect(a[4]).toBe(EMPLEADO_ID);
      expect(a[idxCaja]).toBe(CAJA_ID);
      expect(a[idxSucursal]).toBe(CENTRO);
    },
  );

  it.each(
    TIPOS.flatMap(([nombre, tipo, creador]) => [
      [nombre, tipo, creador, 403, createError.forbidden("No tenés permiso para operar la caja de esta sucursal")],
      [nombre, tipo, creador, 409, createError.conflict("No hay una caja abierta en esta sucursal")],
    ] as const),
  )(
    "%s con %i del resolver: no numera, no crea nada, no corre el gancho ni llama a ARCA ni al aviso de stock",
    async (_nombre, tipo, creador, status, error) => {
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(error);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      const alConfirmar = vi.fn(async () => {});

      const e = await rechazo(
        parametros({ alConfirmar, datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }),
      );

      expect((e as AppErrorClass).statusCode).toBe(status);
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(creador).not.toHaveBeenCalled();
      expect(alConfirmar).not.toHaveBeenCalled();
      expect(log).toEqual(["timeout"]);
      expect(confirmado).toEqual([]);
      expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    },
  );

  it.each(
    TIPOS.map(([nombre, tipo, creador]) => [nombre, tipo, creador] as const),
  )(
    "%s con TipoPago fuera de 1..5: 400 antes de abrir la transacción (ni lock, ni contador, ni creador)",
    async (_nombre, tipo, creador) => {
      const datos = {
        ...datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }),
        formasPago: [{ tipoPago: 0, monto: 200 }],
      } as ReturnType<typeof datosOk>;

      const e = await rechazo(parametros({ datos }));

      expect((e as AppErrorClass).statusCode).toBe(400);
      expectSinEfectos();
      expect(configurarTimeoutLocks).not.toHaveBeenCalled();
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(creador).not.toHaveBeenCalled();
    },
  );
});

describe("crearVenta — venta diferida: transacción y actor (CAJA-001 T07)", () => {
  beforeEach(() => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
  });

  it("la transacción de la pendiente también lleva timeout de 30 s y el timeout de locks va antes que la autorización", async () => {
    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    expect(vi.mocked(configurarTimeoutLocks).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(resolverSesionCaja).mock.invocationCallOrder[0],
    );
  });

  it.each([
    ["Factura A", T.FACTURA_A, createFacturaA],
    ["Factura B", T.FACTURA_B, createFacturaB],
    ["Factura C", T.FACTURA_C, createFacturaC],
  ])("%s diferida: tenant, actor y sucursal salen de los parámetros, no del body, y no hay caja", async (_n, tipo, creador) => {
    const datos = {
      ...datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID, formasPago: [] }),
      tenantId: 999,
      usuarioId: 999,
      sucursalId: 999,
      cajaId: 999,
    } as ReturnType<typeof datosOk>;

    await crearVenta(parametros({ datos }));

    const a = args(creador);
    expect(a[2]).toBe(TENANT_ID);
    expect(a[3]).toBe(USUARIO_ID);
    expect(vi.mocked(resolverSesionCaja).mock.calls[0][1]).toEqual({
      tenantId: TENANT_ID,
      usuarioId: USUARIO_ID,
      sucursalId: CENTRO,
    });
    // Factura A/B: sucursal en 10 y caja en 11; Factura C: sucursal en 8 y caja en 9
    const [idxSucursal, idxCaja] = tipo === T.FACTURA_C ? [8, 9] : [10, 11];
    expect(a[idxSucursal]).toBe(CENTRO);
    expect(a[idxCaja]).toBeUndefined();
  });

  it("si el creador falla después del lock de la sucursal no queda pendiente confirmada ni se llama a ARCA", async () => {
    vi.mocked(createFacturaB).mockRejectedValue(new Error("falla al crear la pendiente"));
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    await rechazo(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(confirmado).toEqual([]);
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });
});

describe("crearVenta — cuenta corriente no es dinero (CAJA-001 T07, CTA-PAY-02)", () => {
  // Pendiente documentado en la nota de T09: `POST /api/comprobantes` tipo 7 todavía acepta el
  // medio 4 vía createBaseComprobante. Un cobro de deuda con deuda no debería llegar a la caja.
  it("un cobro de cuenta corriente (tipo 7) con una forma de pago CUENTA_CORRIENTE se rechaza con 400 antes de escribir", async () => {
    const datos = datosOk({
      tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
      clienteId: CLIENTE_ID,
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200 }],
    });

    const e = await rechazo(parametros({ datos }));

    expect((e as AppErrorClass).statusCode).toBe(400);
    expect(createCuentaCorrienteCliente).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CTA-001 T04: vencimiento de pago (D2, D9, R5, R8) y control de la cuenta
// corriente activa (PQ2)
// ---------------------------------------------------------------------------

describe("crearVenta — vencimiento de pago y cuenta corriente activa (SPEC-CTA-001)", () => {
  const MSG_SIN_CTA_CTE = "El cliente no tiene habilitada la cuenta corriente";
  /** Factura B posición del vencimiento: (tx, data, tenant, usuario, empleado, numero, cliente, iva21, iva105, stock, sucursal, caja, esDiferido, vencimiento) */
  const IDX_VENC_FACTURA = 13;
  /** Presupuesto: (tx, data, tenant, usuario, empleado, numero, cliente, stock, sucursal, caja, vencimiento) */
  const IDX_VENC_PRESUPUESTO = 10;
  /** Venta del 10/12/2026 a las 12:00 en Argentina. */
  const FECHA_VENTA = "2026-12-10T15:00:00.000Z";

  const diaDb = (aaaammdd: string) => new Date(`${aaaammdd}T00:00:00.000Z`);

  /** Venta total a cuenta corriente del cliente 5. */
  function ventaCtaCte(overrides: Record<string, unknown> = {}) {
    return datosOk({
      clienteId: CLIENTE_ID,
      fecha: FECHA_VENTA,
      formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200 }],
      ...overrides,
    });
  }

  function clienteConPlazo(dias: number | null, activarCtaCte = true) {
    tx.persona_Cliente.findFirst.mockResolvedValue({
      ActivarCtaCte: activarCtaCte,
      DiasPlazoPago: dias,
    });
  }

  const vencimientoGuardado = () => args(createFacturaB)[IDX_VENC_FACTURA];

  describe("D2: plazo del cliente", () => {
    it("guarda el día de la venta + el plazo del cliente, como fecha sin hora", async () => {
      clienteConPlazo(30);
      await crearVenta(parametros({ datos: ventaCtaCte() }));
      expect(vencimientoGuardado()).toEqual(diaDb("2027-01-09"));
    });

    it("lee el plazo del cliente del comercio de la sesión", async () => {
      clienteConPlazo(30);
      await crearVenta(parametros({ datos: ventaCtaCte() }));
      expect(tx.persona_Cliente.findFirst).toHaveBeenCalledWith({
        where: { Id: BigInt(CLIENTE_ID), Persona: { TenantId: TENANT_ID } },
        select: { ActivarCtaCte: true, DiasPlazoPago: true },
      });
    });

    it("plazo 0: vence el mismo día de la venta", async () => {
      clienteConPlazo(0);
      await crearVenta(parametros({ datos: ventaCtaCte() }));
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-10"));
    });

    it("cliente sin plazo: sin vencimiento", async () => {
      clienteConPlazo(null);
      await crearVenta(parametros({ datos: ventaCtaCte() }));
      expect(vencimientoGuardado()).toBeNull();
    });

    it("pago mixto (efectivo + cuenta corriente): lleva vencimiento", async () => {
      clienteConPlazo(15);
      const datos = ventaCtaCte({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 },
        ],
      });
      await crearVenta(parametros({ datos }));
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-25"));
    });

    it("R5: toda de contado no guarda vencimiento aunque el cliente tenga plazo, ni lee el cliente", async () => {
      clienteConPlazo(15);
      const datos = datosOk({ clienteId: CLIENTE_ID, fecha: FECHA_VENTA });
      await crearVenta(parametros({ datos }));
      expect(vencimientoGuardado()).toBeNull();
      expect(tx.persona_Cliente.findFirst).not.toHaveBeenCalled();
    });

    it("R5: el Consumidor Final de contado sigue vendiendo sin vencimiento", async () => {
      await crearVenta(parametros({ datos: datosOk({ clienteId: null }) }));
      expect(vencimientoGuardado()).toBeNull();
      expect(tx.persona_Cliente.findFirst).not.toHaveBeenCalled();
    });

    it("también lo pasa el presupuesto a cuenta corriente", async () => {
      clienteConPlazo(7);
      await crearVenta(
        parametros({
          datos: ventaCtaCte({ tipoComprobante: T.PRESUPUESTO }),
        }),
      );
      expect(args(createPresupuesto)[IDX_VENC_PRESUPUESTO]).toEqual(diaDb("2026-12-17"));
    });
  });

  describe("R8: el día de la venta es el de Argentina", () => {
    it("venta a las 22:30 de Argentina (01:30 UTC del día siguiente) con plazo 15: vence el día argentino + 15", async () => {
      clienteConPlazo(15);
      // 14/12 22:30 en Argentina = 15/12 01:30 UTC
      await crearVenta(parametros({ datos: ventaCtaCte({ fecha: "2026-12-15T01:30:00.000Z" }) }));
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-29"));
    });

    it("sin fecha en el body usa el momento actual en hora Argentina", async () => {
      clienteConPlazo(15);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-12-15T01:30:00.000Z"));
        const datos = ventaCtaCte();
        delete (datos as { fecha?: string }).fecha;
        await crearVenta(parametros({ datos }));
      } finally {
        vi.useRealTimers();
      }
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-29"));
    });

    it("cruza el fin de año", async () => {
      clienteConPlazo(10);
      await crearVenta(parametros({ datos: ventaCtaCte({ fecha: "2026-12-28T15:00:00.000Z" }) }));
      expect(vencimientoGuardado()).toEqual(diaDb("2027-01-07"));
    });
  });

  describe("D9: opciones.vencimientoPago", () => {
    it("PLAZO_CLIENTE explícito: igual que sin la opción", async () => {
      clienteConPlazo(30);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { vencimientoPago: { tipo: "PLAZO_CLIENTE" } },
        }),
      );
      expect(vencimientoGuardado()).toEqual(diaDb("2027-01-09"));
    });

    it("SIN_VENCIMIENTO: la parte en cuenta corriente no vence, aunque el cliente tenga plazo", async () => {
      clienteConPlazo(30);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { vencimientoPago: { tipo: "SIN_VENCIMIENTO" } },
        }),
      );
      expect(vencimientoGuardado()).toBeNull();
    });

    it("FECHA: ese día, sin mirar el plazo del cliente", async () => {
      clienteConPlazo(30);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { vencimientoPago: { tipo: "FECHA", fecha: "2026-12-20" } },
        }),
      );
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-20"));
    });

    it("FECHA con el cliente sin plazo: también se guarda", async () => {
      clienteConPlazo(null);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { vencimientoPago: { tipo: "FECHA", fecha: "2026-12-20" } },
        }),
      );
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-20"));
    });

    it("FECHA anterior a la venta: se guarda tal cual (pedido entregado antes de facturarse)", async () => {
      clienteConPlazo(30);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { vencimientoPago: { tipo: "FECHA", fecha: "2026-11-30" } },
        }),
      );
      expect(vencimientoGuardado()).toEqual(diaDb("2026-11-30"));
    });

    it("R5: con una FECHA pero toda de contado, no guarda nada", async () => {
      await crearVenta(
        parametros({
          datos: datosOk({ clienteId: CLIENTE_ID, fecha: FECHA_VENTA }),
          opciones: { vencimientoPago: { tipo: "FECHA", fecha: "2026-12-20" } },
        }),
      );
      expect(vencimientoGuardado()).toBeNull();
    });

    it.each(["20/12/2026", "2026-02-30", "2026-13-01", "", "2026-12-20T10:00:00Z"])(
      "FECHA inválida %j: 400 antes de leer o escribir nada",
      async (fecha) => {
        const alConfirmar = vi.fn(async () => {});
        const e = await rechazo(
          parametros({
            datos: ventaCtaCte(),
            opciones: { vencimientoPago: { tipo: "FECHA", fecha } },
            alConfirmar,
          }),
        );
        expect(e).toBeInstanceOf(AppErrorClass);
        expect(e).toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
        expectSinEfectos(alConfirmar);
        expect(createFacturaB).not.toHaveBeenCalled();
      },
    );

    it("el formato de la FECHA se valida aunque la venta sea de contado", async () => {
      const e = await rechazo(
        parametros({
          datos: datosOk({ clienteId: CLIENTE_ID }),
          opciones: { vencimientoPago: { tipo: "FECHA", fecha: "mañana" } },
        }),
      );
      expect(e).toMatchObject({ statusCode: 400 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("convive con la opción descuentaStock", async () => {
      clienteConPlazo(30);
      await crearVenta(
        parametros({
          datos: ventaCtaCte(),
          opciones: { descuentaStock: false, vencimientoPago: { tipo: "FECHA", fecha: "2026-12-20" } },
        }),
      );
      expect(vencimientoGuardado()).toEqual(diaDb("2026-12-20"));
    });
  });

  describe("PQ2: cuenta corriente activa", () => {
    it("cliente sin la marca de cuenta corriente: 400 y no se escribe nada", async () => {
      clienteConPlazo(30, false);
      const alConfirmar = vi.fn(async () => {});
      const e = await rechazo(parametros({ datos: ventaCtaCte(), alConfirmar }));
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
      expect(createFacturaB).not.toHaveBeenCalled();
      expect(alConfirmar).not.toHaveBeenCalled();
      expect(confirmado).toEqual([]);
      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });

    it("cliente sin ficha de cliente: 400", async () => {
      tx.persona_Cliente.findFirst.mockResolvedValue(null);
      const e = await rechazo(parametros({ datos: ventaCtaCte() }));
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
      expect(createFacturaB).not.toHaveBeenCalled();
    });

    it("Consumidor Final sin cliente (null): 400 antes de abrir la transacción ni crearlo", async () => {
      const e = await rechazo(parametros({ datos: ventaCtaCte({ clienteId: null }) }));
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(ensureConsumerFinal).not.toHaveBeenCalled();
      expect(createFacturaB).not.toHaveBeenCalled();
    });

    it("clienteId 0: también es el Consumidor Final", async () => {
      const e = await rechazo(parametros({ datos: ventaCtaCte({ clienteId: 0 }) }));
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("Consumidor Final elegido por su id: 400 aunque tuviera la marca", async () => {
      tx.persona.findFirst.mockResolvedValue({
        Id: BigInt(CLIENTE_FINAL_ID),
        TenantId: TENANT_ID,
        Nombre: "Consumidor",
        Apellido: "Final",
      } as never);
      clienteConPlazo(30, true);
      const e = await rechazo(
        parametros({ datos: ventaCtaCte({ clienteId: CLIENTE_FINAL_ID }) }),
      );
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
      expect(createFacturaB).not.toHaveBeenCalled();
      expect(confirmado).toEqual([]);
    });

    it("pago mixto a un cliente sin la marca: 400", async () => {
      clienteConPlazo(null, false);
      const datos = ventaCtaCte({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 },
        ],
      });
      const e = await rechazo(parametros({ datos }));
      expectErrorDeNegocio(e, MSG_SIN_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
    });

    it("cliente con la marca: vende", async () => {
      clienteConPlazo(null, true);
      const r = await crearVenta(parametros({ datos: ventaCtaCte() }));
      expect(r.comprobante).toBe(comprobanteDevuelto);
      expect(createFacturaB).toHaveBeenCalledTimes(1);
    });

    it("una venta sin cuenta corriente no mira la marca: el cliente sin cuenta corriente compra de contado", async () => {
      clienteConPlazo(null, false);
      await crearVenta(parametros({ datos: datosOk({ clienteId: CLIENTE_ID }) }));
      expect(createFacturaB).toHaveBeenCalledTimes(1);
      expect(tx.persona_Cliente.findFirst).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// Caracterización del control de stock sin reservas (SPEC-PROV-005, R9 / PD2).
// Se escribieron contra el código anterior al disponible y tienen que seguir
// en verde: sin pedidos, el POS se comporta igual que antes.
// ---------------------------------------------------------------------------

describe("crearVenta — control de stock sin reservas (R9, caracterización)", () => {
  const comboDe = (
    componente: Record<string, unknown>,
    cantidadRequerida = "2",
    extra: Record<string, unknown> = {},
  ) =>
    articuloBase({
      Descripcion: "Combo Kiosco",
      EsCombo: true,
      ArticulosCombo: [{ CantidadRequerida: cantidadRequerida, Componente: componente }],
      ...extra,
    });

  it("el stock justo alcanza: vende", async () => {
    stock.set(CENTRO, 2);
    await expect(crearVenta(parametros())).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("una unidad menos que lo pedido rechaza con Requerido y Disponible", async () => {
    stock.set(CENTRO, 1);
    const e = await rechazo(parametros());
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 1",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expectSinEfectos();
  });

  it("el mismo artículo en dos renglones se acumula", async () => {
    stock.set(CENTRO, 3);
    const datos = createComprobanteBaseSchema.parse({
      tipoComprobante: T.FACTURA_B,
      clienteId: null,
      detalles: [
        { articuloId: 50, codigo: "A", descripcion: "Yerba 1kg", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
        { articuloId: 50, codigo: "A", descripcion: "Yerba 1kg", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 }],
    });
    const e = await rechazo(parametros({ datos }));
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 4, Disponible: 3",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
  });

  it("la cantidad decimal (peso) se controla exacta", async () => {
    stock.set(CENTRO, 0.5);
    const datos = createComprobanteBaseSchema.parse({
      tipoComprobante: T.FACTURA_B,
      clienteId: null,
      detalles: [
        { articuloId: 50, codigo: "A", descripcion: "Yerba 1kg", cantidad: 0.75, precio: 100, iva: 21, subtotal: 75 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 75 }],
    });
    const e = await rechazo(parametros({ datos }));
    expect((e as Error).message).toBe(
      "Stock insuficiente para Yerba 1kg. Requerido: 0.75, Disponible: 0.5",
    );
  });

  it("un artículo que no descuenta stock no se controla", async () => {
    articulosEnBase = [articuloBase({ DescuentaStock: false })];
    stock.set(CENTRO, 0);
    await expect(crearVenta(parametros())).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("un combo alcanza con el stock justo de su componente", async () => {
    articulosEnBase = [
      comboDe({
        Id: 60n,
        Descripcion: "Gaseosa",
        PermiteStockNegativo: false,
        ArticuloStock: [{ SucursalId: CENTRO, Stock: 4 }],
      }),
    ];
    await expect(crearVenta(parametros())).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("un combo y un renglón suelto del mismo componente se acumulan", async () => {
    articulosEnBase = [
      comboDe({
        Id: 60n,
        Descripcion: "Gaseosa",
        PermiteStockNegativo: false,
        ArticuloStock: [{ SucursalId: CENTRO, Stock: 5 }],
      }),
      articuloBase({
        Id: 60n,
        Descripcion: "Gaseosa",
        ArticuloStock: undefined,
      }),
    ];
    // el artículo suelto 60 trae su propia fila de stock: la arma el mock por sucursal
    const datos = createComprobanteBaseSchema.parse({
      tipoComprobante: T.FACTURA_B,
      clienteId: null,
      detalles: [
        { articuloId: 50, codigo: "C", descripcion: "Combo Kiosco", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
        { articuloId: 60, codigo: "G", descripcion: "Gaseosa", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 }],
    });
    stock.set(CENTRO, 5); // el mock le da Stock 5 al artículo suelto
    const e = await rechazo(parametros({ datos }));
    expect((e as Error).message).toBe(
      "Stock insuficiente para Gaseosa (requerido por: Combo Kiosco). Requerido: 6, Disponible: 5",
    );
  });

  it("un artículo con stock negativo permitido se vende sin avisos si no hay reservas", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    stock.set(CENTRO, 0);
    const r = await crearVenta(parametros());
    expect(r.comprobante).toBe(comprobanteDevuelto);
  });
});

// ---------------------------------------------------------------------------
// Control contra el disponible: Stock - CantidadReservada (SPEC-PROV-005, PD2)
// ---------------------------------------------------------------------------

describe("crearVenta — control contra el disponible (PROV-005 PD2, R7)", () => {
  it("no vende lo reservado: con 10 de stock y 9 reservadas, 2 unidades rechazan con el disponible", async () => {
    stock.set(CENTRO, 10);
    reservado.set(CENTRO, 9);
    const e = await rechazo(parametros());
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 1",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expectSinEfectos();
  });

  it("vende justo lo que queda libre", async () => {
    stock.set(CENTRO, 10);
    reservado.set(CENTRO, 8);
    await expect(crearVenta(parametros())).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
      avisosStock: [],
    });
  });

  it("stock todo reservado: el disponible es 0", async () => {
    stock.set(CENTRO, 5);
    reservado.set(CENTRO, 5);
    const e = await rechazo(parametros());
    expect((e as Error).message).toBe(MSG_STOCK);
  });

  it("una reserva de otra sucursal no cuenta", async () => {
    stock.set(CENTRO, 10);
    reservado.set(NORTE, 10);
    await expect(crearVenta(parametros({ sucursalId: CENTRO }))).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("un combo controla el disponible de sus componentes", async () => {
    articulosEnBase = [
      articuloBase({
        Descripcion: "Combo Kiosco",
        EsCombo: true,
        ArticulosCombo: [
          {
            CantidadRequerida: "2",
            Componente: {
              Id: 60n,
              Descripcion: "Gaseosa",
              PermiteStockNegativo: false,
              ArticuloStock: [{ SucursalId: CENTRO, Stock: 10, CantidadReservada: 7 }],
            },
          },
        ],
      }),
    ];
    const e = await rechazo(parametros());
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Gaseosa (requerido por: Combo Kiosco). Requerido: 4, Disponible: 3",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
  });

  it("stock negativo permitido con reservas: vende y devuelve el aviso (D25)", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    stock.set(CENTRO, 10);
    reservado.set(CENTRO, 9);
    const r = await crearVenta(parametros());
    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(r.avisosStock).toEqual(["Hay 9 reservadas para pedidos de Yerba 1kg"]);
  });

  it("stock negativo permitido con reservas pero sin comerse lo reservado: sin aviso", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    stock.set(CENTRO, 10);
    reservado.set(CENTRO, 8);
    const datos = createComprobanteBaseSchema.parse({
      tipoComprobante: T.FACTURA_B,
      clienteId: null,
      detalles: [
        { articuloId: 50, codigo: "A", descripcion: "Yerba 1kg", cantidad: 2, precio: 100, iva: 21, subtotal: 200 },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }],
    });
    const r = await crearVenta(parametros({ datos }));
    expect(r.avisosStock).toEqual([]);
  });

  it("stock negativo permitido sin reservas: nunca avisa", async () => {
    articulosEnBase = [articuloBase({ PermiteStockNegativo: true })];
    stock.set(CENTRO, 0);
    const r = await crearVenta(parametros());
    expect(r.avisosStock).toEqual([]);
  });

  it("un artículo que no descuenta stock no avisa ni se controla aunque haya reservas", async () => {
    articulosEnBase = [articuloBase({ DescuentaStock: false, PermiteStockNegativo: true })];
    stock.set(CENTRO, 0);
    reservado.set(CENTRO, 5);
    const r = await crearVenta(parametros());
    expect(r.avisosStock).toEqual([]);
  });

  it("combo con componente de stock negativo permitido y reservas: aviso con el componente", async () => {
    articulosEnBase = [
      articuloBase({
        Descripcion: "Combo Kiosco",
        EsCombo: true,
        ArticulosCombo: [
          {
            CantidadRequerida: "2",
            Componente: {
              Id: 60n,
              Descripcion: "Gaseosa",
              PermiteStockNegativo: true,
              ArticuloStock: [{ SucursalId: CENTRO, Stock: 5, CantidadReservada: 4 }],
            },
          },
        ],
      }),
    ];
    const r = await crearVenta(parametros());
    expect(r.avisosStock).toEqual(["Hay 4 reservadas para pedidos de Gaseosa"]);
  });
});

// ---------------------------------------------------------------------------
// Cantidades a 3 decimales (SPEC-STOCK-002, R3, D4 y PD3)
// ---------------------------------------------------------------------------

describe("crearVenta — control de stock a 3 decimales (SPEC-STOCK-002)", () => {
  const renglon = (cantidad: number) => ({
    articuloId: 50, codigo: "A", descripcion: "Yerba 1kg", cantidad, precio: 100, iva: 21, subtotal: 100,
  });
  const venta = (...cantidades: number[]) =>
    createComprobanteBaseSchema.parse({
      tipoComprobante: T.FACTURA_B,
      clienteId: null,
      detalles: cantidades.map(renglon),
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 * cantidades.length }],
    });
  const combo = (porCombo: string, stockComponente: number) =>
    articuloBase({
      Descripcion: "Combo Kiosco",
      EsCombo: true,
      ArticulosCombo: [
        {
          CantidadRequerida: porCombo,
          Componente: {
            Id: 60n,
            Descripcion: "Queso",
            PermiteStockNegativo: false,
            ArticuloStock: [{ SucursalId: CENTRO, Stock: stockComponente }],
          },
        },
      ],
    });

  it("A3: con 0,355 disponibles vende 0,355", async () => {
    stock.set(CENTRO, 0.355);
    await expect(crearVenta(parametros({ datos: venta(0.355) }))).resolves.toMatchObject({
      comprobante: comprobanteDevuelto,
    });
  });

  it("A3: con 0,354 rechaza 0,355 y el aviso muestra los dos números", async () => {
    stock.set(CENTRO, 0.354);
    const e = await rechazo(parametros({ datos: venta(0.355) }));
    expect((e as Error).message).toBe(
      "Stock insuficiente para Yerba 1kg. Requerido: 0.355, Disponible: 0.354",
    );
  });

  it("dos renglones de 0,1 y 0,2 entran justos en 0,3", async () => {
    stock.set(CENTRO, 0.3);
    await expect(crearVenta(parametros({ datos: venta(0.1, 0.2) }))).resolves.toBeDefined();
  });

  it("A5: tres combos de 0,1 entran justos en 0,3", async () => {
    articulosEnBase = [combo("0.100", 0.3)];
    await expect(crearVenta(parametros({ datos: venta(3) }))).resolves.toBeDefined();
  });

  it("el aviso de un combo no muestra el error de coma flotante", async () => {
    articulosEnBase = [combo("0.100", 0.299)];
    const e = await rechazo(parametros({ datos: venta(3) }));
    expect((e as Error).message).toBe(
      "Stock insuficiente para Queso (requerido por: Combo Kiosco). Requerido: 0.3, Disponible: 0.299",
    );
  });

  it("la reserva propia se suma al disponible a 3 decimales", async () => {
    stock.set(CENTRO, 0.355);
    reservado.set(CENTRO, 0.355);
    await expect(
      crearVenta(
        parametros({ datos: venta(0.355), opciones: { reservaPropia: new Map([[50, 0.355]]) } }),
      ),
    ).resolves.toBeDefined();
  });
});
