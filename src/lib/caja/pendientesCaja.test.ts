import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  consultarPendientesCaja,
  contarPendientesNoAsignados,
  contarPendientesSucursal,
  exigirSinPendientes,
  mensajePendientes,
} from "./pendientesCaja";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";

/** Cliente `tx` con `comprobante.count` configurable por filtro de sucursal. */
function txCon(porSucursal: Record<string, number>, noAsignados = 0) {
  const count = vi.fn(async ({ where }: any) =>
    where.SucursalId === null ? noAsignados : (porSucursal[String(where.SucursalId)] ?? 0),
  );
  return { tx: { comprobante: { count } } as any, count };
}

const FILTRO_BASE = {
  TenantId: 1n,
  EstaEliminado: false,
  TipoComprobante: {
    in: [
      TIPO_COMPROBANTE_VENTA.FACTURA_A,
      TIPO_COMPROBANTE_VENTA.FACTURA_B,
      TIPO_COMPROBANTE_VENTA.FACTURA_C,
    ],
  },
  Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE },
};

describe("pendientesCaja (CAJA-001 T12)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cuenta solo Facturas A/B/C no eliminadas con Comprobante_Factura PENDIENTE, del tenant y la sucursal", async () => {
    const { tx, count } = txCon({ "5": 2 });

    const n = await contarPendientesSucursal(tx, { tenantId: 1, sucursalId: 5n });

    expect(n).toBe(2);
    expect(count).toHaveBeenCalledWith({ where: { ...FILTRO_BASE, SucursalId: 5n } });
  });

  it("no usa FacturaElectronica.Estado ni la cuenta corriente en el filtro", async () => {
    const { tx, count } = txCon({ "5": 0 });

    await contarPendientesSucursal(tx, { tenantId: 1n, sucursalId: 5 });

    const where = count.mock.calls[0][0].where;
    expect(JSON.stringify(where, (_k, v) => (typeof v === "bigint" ? Number(v) : v))).not.toMatch(
      /FacturaElectronica|CtaCte|CuentaCorriente|FormaPago/,
    );
    // el estado es el de la factura comercial, no el fiscal
    expect(where.Comprobante_Factura).toEqual({ Estado: ESTADO_FACTURA.PENDIENTE });
  });

  it("los pendientes de otra sucursal no cuentan", async () => {
    const { tx } = txCon({ "6": 4 });

    expect(await contarPendientesSucursal(tx, { tenantId: 1, sucursalId: 5n })).toBe(0);
    expect(await contarPendientesSucursal(tx, { tenantId: 1, sucursalId: 6n })).toBe(4);
  });

  it("los históricos con sucursal nula se cuentan aparte, con el mismo filtro y SucursalId null", async () => {
    const { tx, count } = txCon({}, 3);

    const n = await contarPendientesNoAsignados(tx, { tenantId: 1 });

    expect(n).toBe(3);
    expect(count).toHaveBeenCalledWith({ where: { ...FILTRO_BASE, SucursalId: null } });
  });

  it("consultarPendientesCaja devuelve bloqueantes y no asignados sin mezclarlos", async () => {
    const { tx } = txCon({ "5": 1 }, 7);

    expect(await consultarPendientesCaja(tx, { tenantId: 1, sucursalId: 5n })).toEqual({
      pendientes: 1,
      noAsignados: 7,
    });
  });

  it("exigirSinPendientes: con pendientes de la sucursal es 409 con el conteo", async () => {
    const { tx } = txCon({ "5": 3 }, 1);

    await expect(
      exigirSinPendientes(tx, { tenantId: 1, sucursalId: 5n }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("hay 3 comprobantes pendientes de cobro"),
      details: { codigo: "COBROS_PENDIENTES", pendientesCount: 3 },
    });
  });

  it("exigirSinPendientes: solo históricos sin sucursal no bloquea y los informa", async () => {
    const { tx } = txCon({}, 4);

    await expect(
      exigirSinPendientes(tx, { tenantId: 1, sucursalId: 5n }),
    ).resolves.toEqual({ pendientes: 0, noAsignados: 4 });
  });

  it("mensaje en singular y plural", () => {
    expect(mensajePendientes(1)).toContain("hay 1 comprobante pendiente de cobro");
    expect(mensajePendientes(3)).toContain("hay 3 comprobantes pendientes de cobro");
  });
});
