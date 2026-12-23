/**
 * POST /api/cobros/[id] en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 9 y 11).
 *
 * El cobro de una factura diferida va a la caja de QUIEN COBRA, no a la de quien creó
 * la venta. La sesión de caja corre de verdad (sin mockear `sesionCaja` ni los locks)
 * sobre una transacción simulada con las cajas abiertas de varios cajeros.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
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
vi.mock("@/lib/services/facturacion.service", () => ({
  autorizarComprobante: vi.fn(),
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
}));
vi.mock("@/lib/comprobantes/datosImpresion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comprobantes/datosImpresion")>()),
  datosImpresionDeComprobanteONulo: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    persona_Cliente: { findFirst: vi.fn() },
    facturaElectronica: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const CAJA_PEDRO = 401n;

/** Pedro, Laura y Sofía con su caja propia abierta en la misma sucursal. */
const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [cajero(LAURA), cajero(SOFIA), cajero(PEDRO)],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
    cajaAbiertaPorUsuario(CAJA_PEDRO, PEDRO),
  ],
  ...over,
});

/** Factura diferida creada por Pedro, pendiente de cobro, de $1000. */
function facturaDiferidaDePedro() {
  return {
    Id: 55n,
    Numero: 12n,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Total: 1000,
    SubTotal: 1000,
    Descuento: 0,
    Fecha: new Date("2026-12-11T12:00:00Z"),
    SucursalId: SUCURSAL_ID,
    UsuarioId: PEDRO, // quien creó la venta (no es quien cobra)
    Comprobante_Factura: {
      Id: 55n,
      ClienteId: 1n,
      Estado: ESTADO_FACTURA.PENDIENTE,
      Persona_Cliente: {
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        Persona: { Id: 1n, Nombre: "Consumidor", Apellido: "Final", Dni: null },
      },
    },
    DetalleComprobante: [],
  };
}

/** Cobra la factura 55 como `usuarioId`, en su propia transacción simulada. */
async function cobrar(
  usuarioId: bigint,
  esc: EscenarioCajas,
  body: unknown = { formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }] },
) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: Number(usuarioId),
    user: { id: `auth-${usuarioId}` },
    sucursalId: Number(SUCURSAL_ID),
    isSuperAdmin: false,
  } as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  const res = await POST(
    new NextRequest("http://localhost:3000/api/cobros/55", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "55" }) },
  );
  return { ...t, res };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaDiferidaDePedro() as never);
  vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null as never);
});

describe("POST /api/cobros/[id] POR_USUARIO — cobro de una diferida creada por otro (escenario 11)", () => {
  it("Sofía cobra la diferida de Pedro: el cobro entra a la caja de Sofía, no a la de Pedro", async () => {
    const { tx, res } = await cobrar(SOFIA, escenario());

    expect(res.status).toBe(200);
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalEntradaEfectivo: { increment: 1000 } }]);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_SOFIA]);
    expect(cajasDeDetalles(tx)).toEqual([CAJA_SOFIA]);
    // nunca la caja de quien creó la factura ni la de un tercero
    for (const ajena of [CAJA_PEDRO, CAJA_LAURA]) {
      expect(cajasReclamadas(tx)).not.toContain(ajena);
      expect(cajasDeMovimientos(tx)).not.toContain(ajena);
      expect(cajasDeDetalles(tx)).not.toContain(ajena);
    }
  });

  it("Movimiento.UsuarioId es Sofía (quien cobra), no Pedro (quien creó la factura)", async () => {
    const { tx } = await cobrar(SOFIA, escenario());

    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_SOFIA,
      UsuarioId: SOFIA,
      ComprobanteId: 55n,
      Monto: 1000,
      SucursalId: SUCURSAL_ID,
    });
    expect(tx.movimiento.create.mock.calls[0][0].data.UsuarioId).not.toBe(PEDRO);
  });

  it("la factura pasa de PENDIENTE a CONFIRMADO con el reclamo condicional, y las líneas FormaPago son las del cobro", async () => {
    const { tx } = await cobrar(SOFIA, escenario());

    expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_Factura.updateMany.mock.calls[0][0]).toMatchObject({
      where: { Id: 55n, Estado: ESTADO_FACTURA.PENDIENTE },
      data: { Estado: ESTADO_FACTURA.CONFIRMADO },
    });
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({
      ComprobanteId: 55n,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 1000,
    });
  });

  it("quien creó la diferida (Pedro) también la cobra en SU caja, no en la de otro", async () => {
    const { tx, res } = await cobrar(PEDRO, escenario());

    expect(res.status).toBe(200);
    expect(cajasDeMovimientos(tx)).toEqual([CAJA_PEDRO]);
    expect(tx.movimiento.create.mock.calls[0][0].data.UsuarioId).toBe(PEDRO);
  });

  it("dos cajeros que cobran dos diferidas distintas imputan cada una a su propia caja", async () => {
    const deSofia = await cobrar(SOFIA, escenario());
    const deLaura = await cobrar(LAURA, escenario());

    expect(cajasDeMovimientos(deSofia.tx)).toEqual([CAJA_SOFIA]);
    expect(cajasDeMovimientos(deLaura.tx)).toEqual([CAJA_LAURA]);
  });

  it("un cobro mixto con cuenta corriente suma a la caja propia solo el dinero recibido", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...facturaDiferidaDePedro(),
      Comprobante_Factura: {
        ...facturaDiferidaDePedro().Comprobante_Factura,
        Persona_Cliente: {
          ...facturaDiferidaDePedro().Comprobante_Factura.Persona_Cliente,
          ActivarCtaCte: true,
        },
      },
    } as never);

    const { tx, res } = await cobrar(SOFIA, escenario(), {
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 400 },
      ],
    });

    expect(res.status).toBe(200);
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    // el crédito (medio 4) no es plata recibida: sólo el efectivo suma
    expect(incrementosDeCaja(tx)).toEqual([{ TotalEntradaEfectivo: { increment: 600 } }]);
    expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_SOFIA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: 600,
    });
  });

  it("toma el lock de la sucursal COMPARTIDO (varios cajeros cobran a la vez sin esperarse)", async () => {
    const { locks } = await cobrar(SOFIA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
  });
});

describe("POST /api/cobros/[id] POR_USUARIO — sin caja propia (escenario 9)", () => {
  it("Sofía sin caja propia: 409 'Abrí tu caja' y no se cobra nada, aunque Pedro y Laura tengan la suya", async () => {
    const esc = escenario({
      cajas: [
        cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
        cajaAbiertaPorUsuario(CAJA_PEDRO, PEDRO),
      ],
    });
    const { tx, res } = await cobrar(SOFIA, esc);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    // ni se reclamó la factura, ni se tocó ninguna caja, ni se escribió un movimiento
    expect(tx.comprobante_Factura.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });

  it("sin caja:set: 403 aunque tenga caja propia abierta", async () => {
    const esc = escenario({
      usuarios: [{ id: SOFIA, permisos: ["caja:get"] }],
    });
    const { tx, res } = await cobrar(SOFIA, esc);

    expect(res.status).toBe(403);
    expect(tx.movimiento.create).not.toHaveBeenCalled();
  });
});
