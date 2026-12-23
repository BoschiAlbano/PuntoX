/**
 * POST /api/CtaCteCliente en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 9 y 12).
 *
 * Cobro de deuda de un cliente: emite el Recibo (tipo 7) y el ingreso va a la caja
 * propia de quien cobra, con su autoría. La sesión de caja y el servicio de cobro
 * corren de verdad (sin mockear `sesionCaja` ni los locks); solo Prisma es simulado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  CAJA_LAURA,
  CAJA_SOFIA,
  LAURA,
  MENSAJE_SIN_CAJA_PROPIA,
  PEDRO,
  SOFIA,
  SUCURSAL_ID,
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

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    persona_Cliente: { findFirst: vi.fn() },
    comprobante: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const EMPLEADO_ID = 9n;

const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [
    cajero(LAURA, "clientes:set"),
    cajero(SOFIA, "clientes:set"),
    cajero(PEDRO, "clientes:set"),
  ],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

/** Laura cobra $30.000 de deuda: $20.000 en efectivo y $10.000 por transferencia. */
const cobroMixto = {
  clienteId: 21,
  monto: 30000,
  formasPago: [
    { tipoPago: TIPO_PAGO.EFECTIVO, monto: 20000 },
    { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10000 },
  ],
};

async function cobrarDeuda(usuarioId: bigint, esc: EscenarioCajas, body: unknown = cobroMixto) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: Number(usuarioId),
    sucursalId: Number(SUCURSAL_ID),
  } as never);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: usuarioId,
    EmpleadoId: EMPLEADO_ID,
    Sucursales: [{ EsDefault: true, SucursalId: SUCURSAL_ID }],
  } as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const res = await POST(
    new NextRequest("http://localhost:3000/api/CtaCteCliente", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
  return { ...t, res };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(77);
});

describe("POST /api/CtaCteCliente POR_USUARIO — cobro de cuenta corriente (escenario 12)", () => {
  it("Laura cobra deuda: emite el Recibo tipo 7 y el ingreso va a la caja propia de Laura, con su autoría", async () => {
    const { tx, res } = await cobrarDeuda(LAURA, escenario());

    expect(res.status).toBe(201);
    // Recibo de cuenta corriente (tipo 7), a nombre de Laura
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      UsuarioId: LAURA,
      SucursalId: SUCURSAL_ID,
      Total: 30000,
    });
    // el flujo ingresa SOLO en la caja de Laura
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([
      {
        TotalEntradaEfectivo: { increment: 20000 },
        TotalEntradaTransf: { increment: 10000 },
      },
    ]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(new Set(cajasDeDetalles(tx))).toEqual(new Set([CAJA_LAURA]));
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      UsuarioId: LAURA,
      Monto: 30000,
      TipoMovimiento: 1,
    });
    // una línea FormaPago por medio
    expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
  });

  it("dos cajeros que cobran deuda en la misma sucursal imputan a cajas distintas", async () => {
    const deLaura = await cobrarDeuda(LAURA, escenario());
    const deSofia = await cobrarDeuda(SOFIA, escenario());

    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
    expect(deSofia.tx.movimiento.create.mock.calls[0][0].data.UsuarioId).toBe(SOFIA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await cobrarDeuda(LAURA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
  });
});

describe("POST /api/CtaCteCliente POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro no abrió su caja: 409 'Abrí tu caja', sin número de recibo ni escrituras", async () => {
    const { tx, res } = await cobrarDeuda(PEDRO, escenario());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("sin clientes:set (permiso de dominio) tampoco cobra en su caja propia: 403", async () => {
    const { tx, res } = await cobrarDeuda(LAURA, escenario({ usuarios: [cajero(LAURA)] }));

    expect(res.status).toBe(403);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
