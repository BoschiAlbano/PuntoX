/**
 * crearCompra() en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 9 y 14).
 *
 * La sesión de caja corre de verdad (sin mockear `sesionCaja` ni los locks) sobre una
 * transacción simulada con las cajas abiertas de varios cajeros: la salida de dinero
 * de la compra se imputa a la caja de quien compra.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearCompra } from "./crearCompra";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { AppErrorClass } from "@/lib/errors/types";
import { TIPO_MOVIMIENTO, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createCompraSchema, type CompraInput } from "@/lib/validations/compra.schema";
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
    proveedor: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({
  resolveStockNotifications: vi.fn(async () => undefined),
}));

const EMPLEADO_ID = 3n;
const FECHA = "2026-12-11T12:00:00.000Z";

const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [
    cajero(LAURA, "compras:set"),
    cajero(SOFIA, "compras:set"),
    cajero(PEDRO, "compras:set"),
  ],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

function datosOk(formasPago: CompraInput["formasPago"] = [
  { tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 },
]): CompraInput {
  return createCompraSchema.parse({
    proveedorId: 9,
    detalles: [
      {
        articuloId: 50,
        codigo: "A-001",
        descripcion: "Yerba 1kg",
        cantidad: 10,
        costoUnitario: 100,
        subtotal: 1000,
      },
    ],
    formasPago,
    fecha: FECHA,
  });
}

async function comprar(usuarioId: bigint, esc: EscenarioCajas, datos = datosOk()) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const comprobante = await crearCompra({
    tenantId: TENANT_ID,
    usuarioId,
    empleadoId: EMPLEADO_ID,
    sucursalId: SUCURSAL_ID,
    datos,
  });
  return { ...t, comprobante };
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
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({
    Id: 9n,
    RazonSocial: "Distribuidora Sur",
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null as never);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([
    { Id: 50n, Iva: { Porcentaje: "21" }, Precios: [], ArticuloStock: [] },
  ] as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(15);
});

describe("crearCompra POR_USUARIO — pago de la compra desde la caja propia (escenario 14)", () => {
  it("la salida en efectivo de Laura se imputa solo a la caja de Laura", async () => {
    const { tx } = await comprar(LAURA, escenario());

    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalSalidaEfectivo: { increment: 1000 } }]);
    expect(cajasDeDetalles(tx)).toEqual([CAJA_LAURA]);
    // DetalleCaja en negativo: es una salida
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: -1000,
    });
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      UsuarioId: LAURA,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      Monto: 1000,
    });
  });

  it("dos compradores de la misma sucursal imputan a cajas distintas", async () => {
    const deLaura = await comprar(LAURA, escenario());
    const deSofia = await comprar(SOFIA, escenario());

    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await comprar(LAURA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
  });

  it("una compra 100% a cuenta corriente del proveedor no suma salida de caja, pero confirma la caja propia abierta", async () => {
    const datos = datosOk([{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }]);
    const { tx } = await comprar(SOFIA, escenario(), datos);

    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    // verifica que sea SU caja la que sigue abierta
    expect(tx.caja.count.mock.calls[0][0].where).toMatchObject({ Id: CAJA_SOFIA });
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_SOFIA]);
  });
});

describe("crearCompra POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro no abrió la suya: 409 'Abrí tu caja', sin contador y sin tocar la caja de Laura ni la de Sofía", async () => {
    const t = crearTxCajasPorUsuario(escenario());
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearCompra({
        tenantId: TENANT_ID,
        usuarioId: PEDRO,
        empleadoId: EMPLEADO_ID,
        sucursalId: SUCURSAL_ID,
        datos: datosOk(),
      }),
    );

    expect(e.statusCode).toBe(409);
    expect(e.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(t.tx.comprobante.create).not.toHaveBeenCalled();
    expect(t.tx.movimiento.create).not.toHaveBeenCalled();
    expect(t.tx.caja.updateMany).not.toHaveBeenCalled();
    expect(t.tx.caja.count).not.toHaveBeenCalled();
  });

  it("sin compras:set (permiso de dominio) no compra ni con caja propia: 403", async () => {
    const t = crearTxCajasPorUsuario(escenario({ usuarios: [cajero(LAURA)] }));
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t.tx)) as never);

    const e = await rechazo(
      crearCompra({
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
});
