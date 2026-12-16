/**
 * Tests de las opciones de crearVenta() para facturar un pedido B2B
 * (SPEC-PROV-006 T02, PD2): `reservaPropia`, `antesDeComprobante`,
 * `permitirDiferido` y `permitirCtaCteSinActivar`, más la caracterización de R7
 * (sin opciones, la venta sale igual que siempre).
 *
 * Mismo esquema de mocks que `crearVenta.test.ts`: se mockean los creadores de
 * comprobante, la caja y los locks; la transacción simulada solo "confirma" si
 * el callback no rechaza.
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
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { exigirCajaParaEscritura, resolverSesionCaja } from "@/lib/caja/sesionCaja";
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { AppErrorClass, ErrorCode, createError } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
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
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({ triggerStockBajoNotifications: vi.fn() }));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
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
const CENTRO = 42n;
const CAJA_ID = 20n;
const CLIENTE_ID = 5;
const ARTICULO_ID = 50n;
const COMPONENTE_ID = 60n;
const COMPROBANTE_ID = 100n;
const NUMERO = 15;
const T = TIPO_COMPROBANTE_VENTA;

/** Índices de argumentos de `createFacturaB`. */
const IDX_CAJA = 11;
const IDX_DIFERIDO = 12;
const IDX_VENCIMIENTO = 13;

const MSG_CTA_CTE = "El cliente no tiene habilitada la cuenta corriente";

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

/** Venta total a cuenta corriente del cliente 5, con fecha fija. */
function ventaCtaCte() {
  return datosOk({
    clienteId: CLIENTE_ID,
    fecha: "2026-12-10T15:00:00.000Z",
    formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200 }],
  });
}

// ---------------------------------------------------------------------------
// tx simulado
// ---------------------------------------------------------------------------

type Tx = ReturnType<typeof crearTx>;

let log: string[];
let confirmado: string[];
let tx: Tx;
let stock: number;
let reservado: number;
let articulosEnBase: ArticuloBase[];
let comprobanteDevuelto: Record<string, unknown>;

function crearTx() {
  return {
    persona: {
      findFirst: vi.fn(async (): Promise<unknown> => ({
        Id: BigInt(CLIENTE_ID),
        TenantId: TENANT_ID,
      })),
    },
    persona_Cliente: {
      findFirst: vi.fn(async (): Promise<unknown> => ({
        ActivarCtaCte: true,
        DiasPlazoPago: null,
      })),
    },
  };
}

function creador(nombre: string) {
  return async () => {
    log.push(nombre);
    return comprobanteDevuelto as never;
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  log = [];
  confirmado = [];
  tx = crearTx();
  comprobanteDevuelto = { Id: COMPROBANTE_ID, Numero: NUMERO, Total: "200" };
  stock = 10;
  reservado = 0;
  articulosEnBase = [articuloBase()];

  vi.mocked(prisma.persona.findFirst).mockResolvedValue({
    Dni: "20123456786",
    Persona_Cliente: { CondicionIva: { Descripcion: "Monotributista" } },
  } as never);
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
    return {
      caja: null,
      autorizacion: {
        usuarioActivo: true,
        accesoSucursal: true,
        sucursalActiva: true,
        esSuperAdmin: false,
        esAdministrador: false,
        permisos: ["ventas:set"],
        operarCaja: false,
      },
    };
  }) as never);
  vi.mocked(prisma.articulo.findMany).mockImplementation((async () =>
    articulosEnBase.map((a) => ({
      ...a,
      ArticuloStock: [
        { ArticuloId: a.Id, SucursalId: CENTRO, Stock: stock, CantidadReservada: reservado },
      ],
    }))) as never);

  vi.mocked(getNextNumeroComprobante).mockImplementation(async () => {
    log.push("numero");
    return NUMERO;
  });
  vi.mocked(ensureConsumerFinal).mockResolvedValue(99);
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
});

type Opciones = NonNullable<Parameters<typeof crearVenta>[0]["opciones"]>;

function parametros(opciones?: Opciones, overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: USUARIO_ID,
    empleadoId: EMPLEADO_ID,
    sucursalId: CENTRO,
    datos: datosOk(),
    opciones,
    ...overrides,
  } as Parameters<typeof crearVenta>[0];
}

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

function args(fn: unknown): unknown[] {
  return vi.mocked(fn as (...a: unknown[]) => unknown).mock.calls[0] as unknown[];
}

// ---------------------------------------------------------------------------
// reservaPropia (D6)
// ---------------------------------------------------------------------------

describe("crearVenta — opción reservaPropia", () => {
  it("sin la opción, una reserva que se come el stock frena la venta (como hoy)", async () => {
    reservado = 10; // todo el stock está reservado: disponible 0
    const e = await rechazo(parametros());
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 0",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("suma la reserva propia al disponible y la venta pasa", async () => {
    reservado = 10;
    const r = await crearVenta(parametros({ reservaPropia: new Map([[Number(ARTICULO_ID), 2]]) }));
    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("la reserva propia no alcanza si lo pedido es más: informa el disponible con la reserva sumada", async () => {
    reservado = 10;
    const e = await rechazo(
      parametros({ reservaPropia: new Map([[Number(ARTICULO_ID), 1]]) }),
    );
    expectErrorDeNegocio(
      e,
      "Stock insuficiente para Yerba 1kg. Requerido: 2, Disponible: 1",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
  });

  it("la reserva de otro artículo no suma al disponible de este", async () => {
    reservado = 10;
    const e = await rechazo(parametros({ reservaPropia: new Map([[999, 50]]) }));
    expect(e).toBeInstanceOf(AppErrorClass);
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("con combos se aplica a los componentes (el llamador pasa sus ids)", async () => {
    articulosEnBase = [
      articuloBase({
        Descripcion: "Combo Kiosco",
        EsCombo: true,
        ArticulosCombo: [
          {
            CantidadRequerida: "2",
            Componente: {
              Id: COMPONENTE_ID,
              Descripcion: "Gaseosa",
              PermiteStockNegativo: false,
              ArticuloStock: [{ SucursalId: CENTRO, Stock: 4, CantidadReservada: 4 }],
            },
          },
        ],
      }),
    ];
    // 2 combos x 2 gaseosas = 4, todo reservado: sin la opción no alcanza
    expect(await rechazo(parametros())).toBeInstanceOf(AppErrorClass);

    // pasar el id del combo no ayuda: el control es por componente
    expect(
      await rechazo(parametros({ reservaPropia: new Map([[Number(ARTICULO_ID), 4]]) })),
    ).toBeInstanceOf(AppErrorClass);

    // con el id del componente, la venta pasa
    const r = await crearVenta(
      parametros({ reservaPropia: new Map([[Number(COMPONENTE_ID), 4]]) }),
    );
    expect(r.comprobante).toBe(comprobanteDevuelto);
  });

  it("no afecta a un artículo que no descuenta stock ni al control cuando el comprobante no descuenta", async () => {
    reservado = 10;
    const r = await crearVenta(
      parametros({ descuentaStock: false, reservaPropia: new Map([[Number(ARTICULO_ID), 2]]) }),
    );
    expect(r.comprobante).toBe(comprobanteDevuelto);
  });
});

// ---------------------------------------------------------------------------
// antesDeComprobante (PD2)
// ---------------------------------------------------------------------------

describe("crearVenta — opción antesDeComprobante", () => {
  it("corre dentro de la transacción, con la tx, antes de numerar y de crear el comprobante", async () => {
    const antes = vi.fn(async (t: unknown) => {
      expect(t).toBe(tx);
      log.push("antes");
    });
    await crearVenta(parametros({ antesDeComprobante: antes }));
    expect(antes).toHaveBeenCalledTimes(1);
    expect(log).toEqual(["timeout", "auth+caja", "antes", "numero", "createFacturaB"]);
  });

  it("corre antes del alConfirmar", async () => {
    const alConfirmar = vi.fn(async () => {
      log.push("alConfirmar");
    });
    await crearVenta(
      parametros(
        {
          antesDeComprobante: async () => {
            log.push("antes");
          },
        },
        { alConfirmar },
      ),
    );
    expect(log.indexOf("antes")).toBeLessThan(log.indexOf("createFacturaB"));
    expect(log.indexOf("createFacturaB")).toBeLessThan(log.indexOf("alConfirmar"));
  });

  it("si lanza, no se crea el comprobante ni se numera, y no queda nada confirmado", async () => {
    const e = await rechazo(
      parametros({
        antesDeComprobante: async () => {
          log.push("antes");
          throw createError.conflict("Este pedido ya fue facturado");
        },
      }),
    );
    expectErrorDeNegocio(e, "Este pedido ya fue facturado", 409, ErrorCode.CONFLICT);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createFacturaB).not.toHaveBeenCalled();
    expect(confirmado).toEqual([]);
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
  });

  it("no corre si el control previo de stock rechaza la venta", async () => {
    stock = 0;
    const antes = vi.fn(async () => {});
    await rechazo(parametros({ antesDeComprobante: antes }));
    expect(antes).not.toHaveBeenCalled();
  });

  it("corre después de la autorización: si la caja no autoriza, no corre", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const antes = vi.fn(async () => {});
    await rechazo(parametros({ antesDeComprobante: antes }));
    expect(antes).not.toHaveBeenCalled();
  });

  it("también corre en la venta diferida", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
    const antes = vi.fn(async () => {});
    await crearVenta(
      parametros({ antesDeComprobante: antes }, { datos: datosOk({ formasPago: [] }) }),
    );
    expect(antes).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// permitirDiferido (D8)
// ---------------------------------------------------------------------------

describe("crearVenta — opción permitirDiferido", () => {
  beforeEach(() => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracion({ PuestoCajaSeparado: true }) as never,
    );
  });

  it("por defecto, con puesto de caja separado, la factura queda diferida (como hoy)", async () => {
    const r = await crearVenta(parametros(undefined, { datos: datosOk({ formasPago: [] }) }));
    expect(r.esDiferido).toBe(true);
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(args(createFacturaB)[IDX_DIFERIDO]).toBe(true);
    expect(args(createFacturaB)[IDX_CAJA]).toBeUndefined();
  });

  it("permitirDiferido: true se comporta igual que sin la opción", async () => {
    const r = await crearVenta(
      parametros({ permitirDiferido: true }, { datos: datosOk({ formasPago: [] }) }),
    );
    expect(r.esDiferido).toBe(true);
  });

  it("con false, la factura se emite normal: caja abierta, formas de pago y sin diferir", async () => {
    const r = await crearVenta(parametros({ permitirDiferido: false }));
    expect(r.esDiferido).toBe(false);
    expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
    expect(resolverSesionCaja).not.toHaveBeenCalled();
    expect(args(createFacturaB)[IDX_DIFERIDO]).toBe(false);
    expect(args(createFacturaB)[IDX_CAJA]).toBe(CAJA_ID);
  });

  it("con false y sin formas de pago, rechaza como una venta normal (el total tiene que coincidir)", async () => {
    const e = await rechazo(
      parametros({ permitirDiferido: false }, { datos: datosOk({ formasPago: [] }) }),
    );
    expectErrorDeNegocio(
      e,
      "El total de formas de pago (0) no coincide con el total de la venta (200)",
      400,
      ErrorCode.VALIDATION_ERROR,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("con false y sin caja abierta, falla con el error de caja de siempre (no se difiere)", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const e = await rechazo(parametros({ permitirDiferido: false }));
    expectErrorDeNegocio(e, "No hay una caja abierta en esta sucursal", 409, ErrorCode.CONFLICT);
    expect(createFacturaB).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// permitirCtaCteSinActivar (D3)
// ---------------------------------------------------------------------------

describe("crearVenta — opción permitirCtaCteSinActivar", () => {
  it("sin la opción, un cliente sin cuenta corriente activa se rechaza (como hoy)", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: false, DiasPlazoPago: 10 });
    const e = await rechazo(parametros(undefined, { datos: ventaCtaCte() }));
    expectErrorDeNegocio(e, MSG_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("con la opción, vende a cuenta corriente aunque el cliente no la tenga activa", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: false, DiasPlazoPago: null });
    const r = await crearVenta(
      parametros({ permitirCtaCteSinActivar: true }, { datos: ventaCtaCte() }),
    );
    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(createFacturaB).toHaveBeenCalledTimes(1);
  });

  it("con la opción, el vencimiento sigue saliendo del plazo del cliente", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: false, DiasPlazoPago: 30 });
    await crearVenta(parametros({ permitirCtaCteSinActivar: true }, { datos: ventaCtaCte() }));
    expect(args(createFacturaB)[IDX_VENCIMIENTO]).toEqual(new Date("2027-01-09T00:00:00.000Z"));
  });

  it("con la opción y un cliente sin ficha de cliente, vende sin vencimiento", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue(null);
    await crearVenta(parametros({ permitirCtaCteSinActivar: true }, { datos: ventaCtaCte() }));
    expect(args(createFacturaB)[IDX_VENCIMIENTO]).toBeNull();
  });

  it("con la opción, el vencimiento pedido (D9) sigue mandando sobre el plazo", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: false, DiasPlazoPago: 30 });
    await crearVenta(
      parametros(
        { permitirCtaCteSinActivar: true, vencimientoPago: { tipo: "SIN_VENCIMIENTO" } },
        { datos: ventaCtaCte() },
      ),
    );
    expect(args(createFacturaB)[IDX_VENCIMIENTO]).toBeNull();
  });

  it("con la opción, el Consumidor Final sigue sin cuenta corriente (antes de la transacción)", async () => {
    const e = await rechazo(
      parametros(
        { permitirCtaCteSinActivar: true },
        { datos: datosOk({ ...ventaCtaCte(), clienteId: null }) },
      ),
    );
    expectErrorDeNegocio(e, MSG_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("con la opción, un cliente que es el Consumidor Final del comercio sigue rechazado", async () => {
    tx.persona.findFirst.mockResolvedValue({
      Id: BigInt(CLIENTE_ID),
      TenantId: TENANT_ID,
      Nombre: "Consumidor",
      Apellido: "Final",
    });
    const e = await rechazo(
      parametros({ permitirCtaCteSinActivar: true }, { datos: ventaCtaCte() }),
    );
    expectErrorDeNegocio(e, MSG_CTA_CTE, 400, ErrorCode.VALIDATION_ERROR);
    expect(createFacturaB).not.toHaveBeenCalled();
  });

  it("con la opción, la venta de contado no consulta la cuenta corriente", async () => {
    await crearVenta(
      parametros({ permitirCtaCteSinActivar: true }, { datos: datosOk({ clienteId: CLIENTE_ID }) }),
    );
    expect(tx.persona_Cliente.findFirst).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Caracterización (R7): sin opciones, todo igual que hoy
// ---------------------------------------------------------------------------

describe("crearVenta — caracterización (R7)", () => {
  async function ejecutar(opciones?: Opciones) {
    log = [];
    vi.mocked(createFacturaB).mockClear();
    const r = await crearVenta(parametros(opciones));
    return { r, log: [...log], argsCreador: args(createFacturaB) };
  }

  it("opciones apagadas (todas con su valor por defecto) dan el mismo resultado que sin opciones", async () => {
    const base = await ejecutar(undefined);
    const vacias = await ejecutar({});
    const explicitas = await ejecutar({
      reservaPropia: new Map(),
      permitirDiferido: true,
      permitirCtaCteSinActivar: false,
    });

    expect(base.log).toEqual(["timeout", "auth+caja", "numero", "createFacturaB"]);
    expect(vacias.log).toEqual(base.log);
    expect(explicitas.log).toEqual(base.log);
    expect(vacias.r).toEqual(base.r);
    expect(explicitas.r).toEqual(base.r);
    expect(vacias.argsCreador.slice(1)).toEqual(base.argsCreador.slice(1));
    expect(explicitas.argsCreador.slice(1)).toEqual(base.argsCreador.slice(1));
  });

  it("el resultado conserva su forma de siempre", async () => {
    const { r } = await ejecutar(undefined);
    expect(r.comprobante).toBe(comprobanteDevuelto);
    expect(r.esDiferido).toBe(false);
    expect(r.arcaResult).toBeNull();
    expect(r.avisosStock).toEqual([]);
    expect(Object.keys(r).sort()).toEqual(
      ["arcaCompat", "arcaResult", "avisosStock", "comprobante", "esDiferido", "fiscal"].sort(),
    );
  });

  it("una reservaPropia vacía no cambia el control de stock con reservas", async () => {
    reservado = 10;
    const e = await rechazo(parametros({ reservaPropia: new Map() }));
    expect(e).toBeInstanceOf(AppErrorClass);
  });

  it("las opciones de siempre (descuentaStock y vencimientoPago) siguen funcionando junto a las nuevas", async () => {
    tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: true, DiasPlazoPago: 30 });
    await crearVenta(
      parametros(
        { descuentaStock: true, vencimientoPago: { tipo: "FECHA", fecha: "2026-12-31" } },
        { datos: ventaCtaCte() },
      ),
    );
    expect(args(createFacturaB)[IDX_VENCIMIENTO]).toEqual(new Date("2026-12-31T00:00:00.000Z"));
  });
});
