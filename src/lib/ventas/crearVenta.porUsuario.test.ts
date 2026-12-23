/**
 * crearVenta() en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 7, 9, 10 y 11).
 *
 * A diferencia de `crearVenta.test.ts`, acá NO se mockea `sesionCaja` ni los locks:
 * `exigirCajaParaEscritura` / `resolverSesionCaja` corren de verdad sobre una
 * transacción simulada (`src/test/cajaPorUsuario.ts`) con las cajas abiertas de
 * varios cajeros. Los creadores de comprobantes también son los reales, así que se
 * mira lo que llega a `Caja`, `Movimiento`, `FormaPago` y `DetalleCaja`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearVenta } from "./crearVenta";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { createComprobanteBaseSchema } from "@/lib/services/comprobantes";
import { AppErrorClass } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  CAJA_LAURA,
  CAJA_SOFIA,
  LAURA,
  MENSAJE_SIN_CAJA_PROPIA,
  PEDRO,
  SOFIA,
  SUCURSAL_ID,
  TENANT_ID,
  cajaAbiertaPorUsuario,
  cajasDeDetalles,
  cajasDeMovimientos,
  cajasReclamadas,
  cajero,
  crearTxCajasPorUsuario,
  incrementosDeCaja,
  lockSucursalCompartido,
  type EscenarioCajas,
} from "@/test/cajaPorUsuario";

vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({
  triggerStockBajoNotifications: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));

const EMPLEADO_ID = 3n;
const CLIENTE_ID = 5;

const usuarios = [
  cajero(LAURA, "ventas:set"),
  cajero(SOFIA, "ventas:set"),
  cajero(PEDRO, "ventas:set"),
];

/** Laura y Sofía con su caja propia; Pedro no abrió la suya. */
const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios,
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

/** Body ya validado: 2 unidades de $100 = $200, en efectivo. */
function datosOk(overrides: Record<string, unknown> = {}) {
  return createComprobanteBaseSchema.parse({
    tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    clienteId: CLIENTE_ID,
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

/** Una venta en su propia transacción simulada sobre el escenario. */
async function vender(usuarioId: bigint, esc: EscenarioCajas, datos = datosOk()) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const resultado = await crearVenta({
    tenantId: TENANT_ID,
    usuarioId,
    empleadoId: EMPLEADO_ID,
    sucursalId: SUCURSAL_ID,
    datos,
  });
  return { ...t, resultado };
}

async function rechazo(p: Promise<unknown>): Promise<AppErrorClass> {
  try {
    await p;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("debía rechazar y resolvió");
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.persona.findFirst).mockResolvedValue({} as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
    FacturaDescuentaStock: false,
    PuestoCajaSeparado: false,
  } as never);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([
    {
      Id: 50n,
      Descripcion: "Yerba 1kg",
      DescuentaStock: false,
      PermiteStockNegativo: false,
      EsCombo: false,
      ArticulosCombo: [],
      ArticuloStock: [],
      Iva: { Porcentaje: "21" },
      PrecioCosto: "60",
    },
  ] as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(15);
});

describe("crearVenta POR_USUARIO — venta en caja propia (escenarios 7 y 10)", () => {
  it("la venta de Laura impacta solo en la caja de Laura: acumulador, Movimiento y DetalleCaja", async () => {
    const { tx } = await vender(LAURA, escenario());

    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalEntradaEfectivo: { increment: 200 } }]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeDetalles(tx)).toEqual([CAJA_LAURA]);
    // la autoría del movimiento es la de quien opera
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      UsuarioId: LAURA,
      Monto: 200,
      TipoMovimiento: 1,
    });
    // las líneas FormaPago son las del cobro
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 200,
    });
  });

  it("el reclamo condicional apunta a la caja propia, de la sucursal y todavía abierta", async () => {
    const { tx } = await vender(SOFIA, escenario());

    expect(tx.caja.updateMany.mock.calls[0][0].where).toEqual({
      Id: CAJA_SOFIA,
      TenantId: TENANT_ID,
      SucursalId: SUCURSAL_ID,
      FechaCierre: null,
    });
  });

  it("dos cajeros de la misma sucursal imputan a cajas distintas, sin cruzarse", async () => {
    const delaLaura = await vender(LAURA, escenario());
    const deSofia = await vender(SOFIA, escenario());

    expect(cajasDeMovimientos(delaLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    // ninguna de las dos tocó la caja de la otra
    expect(cajasReclamadas(delaLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
    expect(cajasDeDetalles(delaLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasDeDetalles(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("resuelve la caja con el lock de la sucursal COMPARTIDO (las ventas de dos cajeros no se esperan)", async () => {
    const { locks } = await vender(LAURA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
    // y solo toma locks de autorización compartidos además del de la sucursal
    expect(locks.every((l) => l.modo === "compartido")).toBe(true);
  });

  it("una venta con varios medios suma cada acumulador en la caja propia", async () => {
    const datos = datosOk({
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 150 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 50 },
      ],
    });
    const { tx } = await vender(LAURA, escenario(), datos);

    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([
      { TotalEntradaEfectivo: { increment: 150 }, TotalEntradaTransf: { increment: 50 } },
    ]);
    expect(new Set(cajasDeDetalles(tx))).toEqual(new Set([CAJA_LAURA]));
  });
});

describe("crearVenta POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro, con caja:set pero sin caja propia, recibe 409 y no se imputa nada a la de Laura ni a la de Sofía", async () => {
    const t = crearTxCajasPorUsuario(escenario());
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: PEDRO,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(409);
    expect(e.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    // nada se escribió: ni contador, ni comprobante, ni caja, ni movimiento
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(t.tx.comprobante.create).not.toHaveBeenCalled();
    expect(t.tx.movimiento.create).not.toHaveBeenCalled();
    expect(t.tx.caja.updateMany).not.toHaveBeenCalled();
    expect(t.tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("sin ninguna caja abierta y la sucursal en POR_USUARIO, el mensaje también es 'Abrí tu caja'", async () => {
    const esc = escenario({ cajas: [], modalidadSucursal: "POR_USUARIO" });
    const t = crearTxCajasPorUsuario(esc);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: PEDRO,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(409);
    expect(e.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
  });

  it("sin caja:set no es un 409 de caja sino un 403 de permiso (aunque tenga caja propia)", async () => {
    const esc = escenario({
      usuarios: [{ id: LAURA, permisos: ["caja:get", "ventas:set"] }],
    });
    const t = crearTxCajasPorUsuario(esc);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: LAURA,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(403);
    expect(t.tx.movimiento.create).not.toHaveBeenCalled();
  });

  it("sin ventas:set (permiso de dominio) tampoco vende en su caja propia: 403", async () => {
    const esc = escenario({ usuarios: [cajero(LAURA)] });
    const t = crearTxCajasPorUsuario(esc);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: LAURA,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(403);
    expect(t.tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("la caja cerrada de otro día no cuenta: con la caja propia cerrada hay que abrir otra", async () => {
    // El resolver sólo lee cajas abiertas; una cerrada no se devuelve ni se reutiliza.
    const esc = escenario({
      cajas: [
        cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
        cajaAbiertaPorUsuario(999n, PEDRO, { FechaCierre: new Date("2026-12-01T12:00:00Z") }),
      ],
    });
    const t = crearTxCajasPorUsuario(esc);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: PEDRO,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(409);
    expect(e.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(t.tx.caja.updateMany).not.toHaveBeenCalled();
  });
});

describe("crearVenta POR_USUARIO — venta diferida (escenario 11, parte del alta)", () => {
  beforeEach(() => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: false,
      PuestoCajaSeparado: true,
    } as never);
  });

  it("Pedro crea la factura pendiente sin tener caja propia y no se imputa a ninguna caja", async () => {
    const { tx, resultado } = await vender(PEDRO, escenario(), datosOk({ formasPago: [] }));

    expect(resultado.esDiferido).toBe(true);
    // la pendiente no mueve plata: ni acumuladores, ni Movimiento, ni DetalleCaja
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    // la factura queda a nombre de Pedro, como pendiente
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      UsuarioId: PEDRO,
      SucursalId: SUCURSAL_ID,
    });
    expect(tx.comprobante_Factura.create.mock.calls[0][0].data.Estado).toBe(1); // PENDIENTE
  });

  it("toma el lock de la sucursal COMPARTIDO (serializa contra el cierre sin frenar a otros cajeros)", async () => {
    const { locks } = await vender(PEDRO, escenario(), datosOk({ formasPago: [] }));

    expect(lockSucursalCompartido(locks)).toBe(true);
  });

  it("un usuario sin acceso a la sucursal no puede crear la pendiente: 403", async () => {
    const esc = escenario({
      usuarios: [{ ...cajero(PEDRO, "ventas:set"), sinAcceso: true }],
    });
    const t = crearTxCajasPorUsuario(esc);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearVenta({
        tenantId: TENANT_ID,
        usuarioId: PEDRO,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk({ formasPago: [] }),
      }),
    );

    expect(e.statusCode).toBe(403);
    expect(t.tx.comprobante.create).not.toHaveBeenCalled();
  });
});
