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
import { describe, it, expect, vi, beforeEach } from "vitest";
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
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import { AppErrorClass, ErrorCode } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    usuarioSucursal: { findFirst: vi.fn(), findMany: vi.fn() },
    persona: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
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
let articulosEnBase: ArticuloBase[];
let comprobanteDevuelto: Record<string, unknown>;

function crearTx() {
  return {
    persona: {
      findFirst: vi.fn(async () => ({ Id: BigInt(CLIENTE_ID), TenantId: TENANT_ID })),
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
  articulosEnBase = [articuloBase()];

  vi.mocked(prisma.persona.findFirst).mockResolvedValue(receptorConCuit as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(configuracion() as never);
  vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: CAJA_ID } as never);
  vi.mocked(prisma.articulo.findMany).mockImplementation((async (arg: {
    include: { ArticuloStock: { where: { SucursalId: bigint } } };
  }) => {
    const sucursal = arg.include.ArticuloStock.where.SucursalId;
    return articulosEnBase.map((a) => ({
      ...a,
      ArticuloStock: stock.has(sucursal)
        ? [{ ArticuloId: a.Id, SucursalId: sucursal, Stock: stock.get(sucursal) }]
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
    {
      nombre: "sin caja abierta",
      preparar: () => vi.mocked(prisma.caja.findFirst).mockResolvedValue(null),
      datos: () => datosOk(),
      mensaje: "No tienes una caja abierta",
      status: 400,
      code: ErrorCode.VALIDATION_ERROR,
    },
    {
      nombre: "cuenta corriente sin caja abierta",
      preparar: () => vi.mocked(prisma.caja.findFirst).mockResolvedValue(null),
      datos: () => datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: CLIENTE_ID }),
      mensaje: "No tienes una caja abierta",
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
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("busca la caja abierta del usuario que vende", async () => {
    await crearVenta(parametros());
    expect(prisma.caja.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        UsuarioAperturaId: USUARIO_ID,
        UsuarioCierreId: null,
        EstaEliminado: false,
      }),
    });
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
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 777n } as never);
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
  it("con ARCA autorizado devuelve el comprobante, esDiferido=false y el resultado de ARCA", async () => {
    const arca = { success: true, cae: "70123456789012", errores: [], observaciones: [] };
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue(arca as never);

    const r = await crearVenta(parametros());

    expect(r).toEqual({ comprobante: comprobanteDevuelto, esDiferido: false, arcaResult: arca });
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(TENANT_ID);
    expect(autorizarComprobante).toHaveBeenCalledWith(COMPROBANTE_ID, TENANT_ID, CENTRO);
  });

  it("autoriza en ARCA después de confirmar la transacción", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockImplementation(async () => {
      expect(confirmado).toContain("createFacturaB");
      return { success: true } as never;
    });
    await crearVenta(parametros());
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
  });

  it("con ARCA que rechaza devuelve igual la venta, con el resultado del rechazo", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const arca = { success: false, errores: ["CUIT inválido"], observaciones: [], resultado: "R" };
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue(arca as never);

    const r = await crearVenta(parametros());

    expect(r).toEqual({ comprobante: comprobanteDevuelto, esDiferido: false, arcaResult: arca });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("con la facturación electrónica deshabilitada devuelve arcaResult null y no autoriza", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    const r = await crearVenta(parametros());
    expect(r).toEqual({ comprobante: comprobanteDevuelto, esDiferido: false, arcaResult: null });
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("si ARCA lanza un error inesperado, la venta ya confirmada no rechaza (arcaResult null)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("timeout ARCA"));

    const r = await crearVenta(parametros());

    expect(r).toEqual({ comprobante: comprobanteDevuelto, esDiferido: false, arcaResult: null });
    expect(spy).toHaveBeenCalledWith(
      "[ARCA] Error no manejado al autorizar comprobante:",
      expect.any(Error),
    );
    spy.mockRestore();
  });

  it.each([
    ["Presupuesto", T.PRESUPUESTO],
    ["Remito", T.REMITO],
    ["Cuenta corriente de cliente", T.CUENTA_CORRIENTE_CLIENTE],
  ])("%s no requiere ARCA: no consulta si está habilitada y arcaResult es null", async (_n, tipo) => {
    const r = await crearVenta(
      parametros({ datos: datosOk({ tipoComprobante: tipo, clienteId: CLIENTE_ID }) }),
    );
    expect(r.arcaResult).toBeNull();
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("en modo diferido (PuestoCajaSeparado) devuelve esDiferido=true, sin caja, sin formas de pago y sin ARCA", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const r = await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(r).toEqual({ comprobante: comprobanteDevuelto, esDiferido: true, arcaResult: null });
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    const a = args(createFacturaB);
    expect(a[11]).toBeUndefined(); // cajaId
    expect(a[12]).toBe(true); // esDiferido
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("el modo diferido solo aplica a las facturas: un presupuesto sigue exigiendo caja", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const e = await rechazo(parametros({ datos: datosOk({ tipoComprobante: T.PRESUPUESTO }) }));
    expectErrorDeNegocio(e, "No tienes una caja abierta", 400, ErrorCode.VALIDATION_ERROR);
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
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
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
    expect(autorizarComprobante).toHaveBeenCalledWith(COMPROBANTE_ID, 5n, CENTRO);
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
// Caja de la sucursal de la venta (D8, R10, CAJA-3)
// ---------------------------------------------------------------------------

describe("crearVenta — caja abierta en otra sucursal (D8)", () => {
  const MSG_NORTE = "Tu caja está abierta en Norte: cambiá a esa sucursal";

  function cajaEnNorte() {
    vi.mocked(prisma.caja.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, Sucursal: { Nombre: "Norte" } } as never);
  }

  it("sin caja en la sucursal pero con una abierta en otra: AppErrorClass 400 con el nombre de esa sucursal", async () => {
    cajaEnNorte();
    const alConfirmar = vi.fn(async () => {});

    const e = await rechazo(parametros({ alConfirmar }));

    expectErrorDeNegocio(e, MSG_NORTE, 400, ErrorCode.VALIDATION_ERROR);
    expectSinEfectos(alConfirmar);
    expect(log).toEqual([]);
  });

  it("la caja se busca en la sucursal recibida y después en las demás", async () => {
    stock.set(NORTE, 10); // por defecto Norte no tiene stock y la venta se rechazaría antes
    cajaEnNorte();

    await rechazo(parametros({ sucursalId: NORTE }));

    const llamadas = vi.mocked(prisma.caja.findFirst).mock.calls;
    expect(llamadas).toHaveLength(2);
    expect(llamadas[0][0]!.where).toMatchObject({ SucursalId: NORTE });
    expect(llamadas[1][0]!.where).toMatchObject({ SucursalId: { not: NORTE } });
  });

  it("una cuenta corriente de cliente con la caja en otra sucursal también se rechaza con ese mensaje", async () => {
    cajaEnNorte();

    const e = await rechazo(
      parametros({
        datos: datosOk({ tipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, clienteId: CLIENTE_ID }),
      }),
    );

    expectErrorDeNegocio(e, MSG_NORTE, 400, ErrorCode.VALIDATION_ERROR);
    expectSinEfectos();
  });

  it("la venta usa la caja de la sucursal y no hace la segunda búsqueda", async () => {
    await crearVenta(parametros());

    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    expect(args(createFacturaB)[11]).toBe(CAJA_ID);
  });

  it("en modo diferido no busca la caja, ni la de la sucursal ni la de otra", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    cajaEnNorte();

    await crearVenta(parametros({ datos: datosOk({ formasPago: [] }) }));

    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });
});
