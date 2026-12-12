/**
 * POST /api/comprobantes/nota-credito en modalidad POR_USUARIO (SPEC-CAJA-002 T06,
 * escenarios 9, 15 y 16).
 *
 * - Devolución en efectivo: salida por las líneas FormaPago en la caja propia de quien
 *   emite la nota.
 * - Devolución a cuenta corriente: baja la deuda del cliente, sin egreso de efectivo.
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
    configuracion: { findFirst: vi.fn() },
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

/** Factura B cobrada: 2 unidades de $2.000 = $4.000, sin descuento. */
function factura(activarCtaCte = false) {
  return {
    Id: 3n,
    SubTotal: 4000,
    Descuento: 0,
    Comprobante_Factura: {
      ClienteId: CLIENTE_ID,
      Estado: 2, // CONFIRMADO
      Persona_Cliente: { ActivarCtaCte: activarCtaCte },
    },
    FacturaElectronica: null,
    DetalleComprobante: [
      {
        Id: 1n,
        ArticuloId: 10n,
        Codigo: "1",
        Descripcion: "Yerba",
        Cantidad: 2,
        Precio: 2000,
        SubTotal: 4000,
        Iva: 21,
        Costo: 1000,
      },
    ],
  };
}

/** Devuelve las dos unidades de la factura (NC por $4.000). */
const cuerpoNc = (tipoPago: number) => ({
  facturaId: 3,
  items: [{ detalleId: 1, cantidad: 2 }],
  tipoPago,
});

async function emitirNc(
  usuarioId: bigint,
  esc: EscenarioCajas,
  tipoPago: number,
  activarCtaCte = false,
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
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(activarCtaCte) as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const res = await POST(
    new NextRequest("http://localhost:3000/api/comprobantes/nota-credito", {
      method: "POST",
      body: JSON.stringify(cuerpoNc(tipoPago)),
    }),
  );
  return { ...t, res };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
    FacturaDescuentaStock: false,
  } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(4);
});

describe("POST /api/comprobantes/nota-credito POR_USUARIO — devolución en efectivo (escenario 15)", () => {
  it("Laura devuelve $4.000 en efectivo: salida por las líneas FormaPago en la caja propia de Laura", async () => {
    const { tx, res } = await emitirNc(LAURA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(res.status).toBe(201);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
      UsuarioId: LAURA,
      SucursalId: SUCURSAL_ID,
      Total: 4000,
    });
    // la línea FormaPago es el egreso real
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 4000,
    });
    // la salida de efectivo impacta SOLO en la caja de Laura
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalSalidaEfectivo: { increment: 4000 } }]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_LAURA]);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      UsuarioId: LAURA,
      TipoMovimiento: 2, // SALIDA
      Monto: 4000,
    });
    expect(cajasDeDetalles(tx)).toEqual([CAJA_LAURA]);
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: -4000,
    });
  });

  it("dos cajeros que emiten notas de crédito en la misma sucursal imputan a cajas distintas", async () => {
    const deLaura = await emitirNc(LAURA, escenario(), TIPO_PAGO.EFECTIVO);
    const deSofia = await emitirNc(SOFIA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await emitirNc(LAURA, escenario(), TIPO_PAGO.EFECTIVO);

    expect(lockSucursalCompartido(locks)).toBe(true);
  });
});

describe("POST /api/comprobantes/nota-credito POR_USUARIO — acreditada a cuenta corriente (escenario 16)", () => {
  it("Sofía acredita $4.000 a cuenta corriente: baja la deuda del cliente y no suma egreso de efectivo", async () => {
    const { tx, res } = await emitirNc(SOFIA, escenario(), TIPO_PAGO.CUENTA_CORRIENTE, true);

    expect(res.status).toBe(201);
    // la deuda del cliente baja: línea FormaPago de cuenta corriente a nombre del cliente de la factura
    expect(tx.formaPago.create.mock.calls.map((c: any[]) => c[0].data.TipoPago)).toEqual([
      TIPO_PAGO.CUENTA_CORRIENTE,
    ]);
    expect(tx.formaPago_CtaCte.create).toHaveBeenCalledTimes(1);
    expect(tx.formaPago_CtaCte.create.mock.calls[0][0].data.ClienteId).toBe(CLIENTE_ID);
    // nada de efectivo en la caja: ni acumulador de salida ni DetalleCaja de efectivo
    for (const incremento of incrementosDeCaja(tx)) {
      expect(Object.keys(incremento)).not.toContain("TotalSalidaEfectivo");
    }
    const detallesCreados = tx.detalleCaja.create.mock.calls.map((c: any[]) => c[0].data);
    expect(detallesCreados.some((d: any) => d.TipoPago === TIPO_PAGO.EFECTIVO)).toBe(false);
    // lo poco que se asienta, queda en la caja propia de Sofía
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_SOFIA]);
  });
});

describe("POST /api/comprobantes/nota-credito POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Pedro no abrió su caja: 409 'Abrí tu caja', sin número de nota ni escrituras", async () => {
    const { tx, res } = await emitirNc(PEDRO, escenario(), TIPO_PAGO.EFECTIVO);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });

  it("sin ventas:set (permiso de dominio) no emite la nota ni con caja propia: 403", async () => {
    const { tx, res } = await emitirNc(
      LAURA,
      escenario({ usuarios: [cajero(LAURA)] }),
      TIPO_PAGO.EFECTIVO,
    );

    expect(res.status).toBe(403);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
