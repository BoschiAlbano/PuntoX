/**
 * POST /api/proveedores/cta-cte en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 9 y 14).
 *
 * Pago a un proveedor desde la cuenta corriente: la salida de dinero se imputa a la
 * caja propia de quien paga. La sesión de caja corre de verdad (sin mockear
 * `sesionCaja` ni los locks); solo Prisma es simulado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import {
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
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
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    proveedor: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const EMPLEADO_ID = 9n;

const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [
    cajero(LAURA, "proveedores:set"),
    cajero(SOFIA, "proveedores:set"),
    cajero(PEDRO, "proveedores:set"),
  ],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

/** Pago de $5.000 al proveedor: efectivo. */
const pagoEfectivo = {
  proveedorId: 9,
  monto: 5000,
  formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 5000 }],
};

async function pagarProveedor(
  usuarioId: bigint,
  esc: EscenarioCajas,
  body: unknown = pagoEfectivo,
) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: Number(usuarioId),
    sucursalId: Number(SUCURSAL_ID),
  } as never);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: usuarioId,
    EmpleadoId: EMPLEADO_ID,
    Sucursales: [{ SucursalId: SUCURSAL_ID }],
  } as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const res = await POST(
    new NextRequest("http://localhost:3000/api/proveedores/cta-cte", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
  return { ...t, res };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 9n } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(33);
});

describe("POST /api/proveedores/cta-cte POR_USUARIO — pago a proveedor (escenario 14)", () => {
  it("Laura paga en efectivo: la salida se imputa exclusivamente a la caja propia de Laura", async () => {
    const { tx, res } = await pagarProveedor(LAURA, escenario());

    expect(res.status).toBe(201);
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalSalidaEfectivo: { increment: 5000 } }]);
    expect(cajasDeDetalles(tx)).toEqual([CAJA_LAURA]);
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: -5000,
    });
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      UsuarioId: LAURA,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      Monto: 5000,
    });
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
      UsuarioId: LAURA,
    });
  });

  it("un pago mixto (efectivo y transferencia) suma cada salida en la caja propia", async () => {
    const { tx, res } = await pagarProveedor(SOFIA, escenario(), {
      proveedorId: 9,
      monto: 5000,
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 3000 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 2000 },
      ],
    });

    expect(res.status).toBe(201);
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    expect(incrementosDeCaja(tx)).toEqual([
      { TotalSalidaEfectivo: { increment: 3000 } },
      { TotalSalidaTransf: { increment: 2000 } },
    ]);
    expect(new Set(cajasDeDetalles(tx))).toEqual(new Set([CAJA_SOFIA]));
  });

  it("dos cajeros que pagan a proveedores en la misma sucursal imputan a cajas distintas", async () => {
    const deLaura = await pagarProveedor(LAURA, escenario());
    const deSofia = await pagarProveedor(SOFIA, escenario());

    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await pagarProveedor(LAURA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
  });
});

describe("POST /api/proveedores/cta-cte POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro no abrió su caja: 409 'Abrí tu caja', sin recibo ni escrituras en las cajas de otros", async () => {
    const { tx, res } = await pagarProveedor(PEDRO, escenario());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("sin proveedores:set (permiso de dominio) no paga ni con caja propia: 403", async () => {
    const { tx, res } = await pagarProveedor(LAURA, escenario({ usuarios: [cajero(LAURA)] }));

    expect(res.status).toBe(403);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
