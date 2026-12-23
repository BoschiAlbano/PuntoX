/**
 * POST /api/comprobantes/nota-debito en modalidad POR_USUARIO (SPEC-CAJA-002 T06,
 * escenarios 9 y 17).
 *
 * - ND cobrada en el momento: ingresa flujo monetario a la caja propia de quien la emite.
 * - ND cargada a cuenta corriente: es deuda, no suma dinero físico recibido.
 *
 * La sesión de caja y el creador de la nota corren de verdad (sin mockear `sesionCaja`
 * ni los locks); solo Prisma es simulado.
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
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const EMPLEADO_ID = 3n;
const CLIENTE_ID = 55n;

const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [
    cajero(LAURA, "ventas:set"),
    cajero(SOFIA, "ventas:set"),
    cajero(PEDRO, "ventas:set"),
  ],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

const facturaB = {
  Id: 3n,
  TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
  Comprobante_Factura: {
    ClienteId: CLIENTE_ID,
    Estado: 2, // CONFIRMADO
    Persona_Cliente: { ActivarCtaCte: true },
  },
  FacturaElectronica: null,
};

/** ND de $1.210 (IVA 21% incluido). */
async function emitirNd(usuarioId: bigint, esc: EscenarioCajas, tipoPago: number) {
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
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const res = await POST(
    new NextRequest("http://localhost:3000/api/comprobantes/nota-debito", {
      method: "POST",
      body: JSON.stringify({
        facturaId: 3,
        concepto: "Intereses por mora",
        importe: 1210,
        alicuotaIva: 21,
        tipoPago,
      }),
    }),
  );
  return { ...t, res };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(7);
});

describe("POST /api/comprobantes/nota-debito POR_USUARIO — cobrada en el momento (escenario 17)", () => {
  it("Laura cobra la ND en efectivo: ingresa flujo monetario a la caja propia de Laura, con su autoría", async () => {
    const { tx, res } = await emitirNd(LAURA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(res.status).toBe(201);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
      UsuarioId: LAURA,
      SucursalId: SUCURSAL_ID,
    });
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalEntradaEfectivo: { increment: 1210 } }]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      UsuarioId: LAURA,
      TipoMovimiento: 1, // ENTRADA
      Monto: 1210,
    });
    expect(cajasDeDetalles(tx)).toEqual([CAJA_LAURA]);
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 1210,
    });
    expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 1210,
    });
  });

  it("cobrada por transferencia también entra a la caja propia (acumulador de transferencias)", async () => {
    const { tx } = await emitirNd(SOFIA, escenario(), TIPO_PAGO.TRANSFERENCIA);

    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalEntradaTransf: { increment: 1210 } }]);
  });

  it("dos cajeros que emiten notas de débito en la misma sucursal imputan a cajas distintas", async () => {
    const deLaura = await emitirNd(LAURA, escenario(), TIPO_PAGO.EFECTIVO);
    const deSofia = await emitirNd(SOFIA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await emitirNd(LAURA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(lockSucursalCompartido(locks)).toBe(true);
  });
});

describe("POST /api/comprobantes/nota-debito POR_USUARIO — cargada a cuenta corriente (escenario 17)", () => {
  it("la ND a cuenta corriente es deuda del cliente: no suma efectivo ni DetalleCaja de efectivo", async () => {
    const { tx, res } = await emitirNd(LAURA, escenario(), TIPO_PAGO.CUENTA_CORRIENTE);

    expect(res.status).toBe(201);
    expect(tx.formaPago.create.mock.calls.map((c: any[]) => c[0].data.TipoPago)).toEqual([
      TIPO_PAGO.CUENTA_CORRIENTE,
    ]);
    expect(tx.formaPago_CtaCte.create.mock.calls[0][0].data.ClienteId).toBe(CLIENTE_ID);
    // ninguna entrada de dinero físico
    for (const incremento of incrementosDeCaja(tx)) {
      const campos = Object.keys(incremento);
      expect(campos).not.toContain("TotalEntradaEfectivo");
      expect(campos).not.toContain("TotalEntradaTransf");
    }
    const detalles = tx.detalleCaja.create.mock.calls.map((c: any[]) => c[0].data);
    expect(detalles.some((d: any) => d.TipoPago === TIPO_PAGO.EFECTIVO)).toBe(false);
    // lo que se asienta queda en la caja propia de Laura
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
  });
});

describe("POST /api/comprobantes/nota-debito POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro no abrió su caja: 409 'Abrí tu caja', sin número de nota ni escrituras", async () => {
    const { tx, res } = await emitirNd(PEDRO, escenario(), TIPO_PAGO.EFECTIVO);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("sin ventas:set (permiso de dominio) no emite la nota ni con caja propia: 403", async () => {
    const { tx, res } = await emitirNd(
      LAURA,
      escenario({ usuarios: [cajero(LAURA)] }),
      TIPO_PAGO.EFECTIVO,
    );

    expect(res.status).toBe(403);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
