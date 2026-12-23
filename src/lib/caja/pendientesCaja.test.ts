import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  consultarPendientesCaja,
  contarOtrasCajasOperativas,
  contarPendientesNoAsignados,
  contarPendientesSucursal,
  exigirSinPendientes,
  mensajePendientes,
  mensajeUltimaCajaConPendientes,
  resolverPendientesCierre,
} from "./pendientesCaja";
import { resolverAutorizacionCaja } from "./autorizacionCaja";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";

vi.mock("./autorizacionCaja", () => ({ resolverAutorizacionCaja: vi.fn() }));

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

// ---------------------------------------------------------------------------
// SPEC-CAJA-002 T07: última caja operativa
// ---------------------------------------------------------------------------

/**
 * `tx` con pendientes de la sucursal 5, las otras cajas abiertas (titulares) y un
 * `$executeRaw` espía: sirve para comprobar que los locks de los titulares no se toman.
 */
function txCajas(opts: { pendientes?: number; otras?: bigint[] }) {
  const executeRaw = vi.fn(async () => 1);
  const findMany = vi.fn(async () =>
    (opts.otras ?? []).map((u) => ({ UsuarioAperturaId: u })),
  );
  const count = vi.fn(async ({ where }: any) =>
    where.SucursalId === null ? 0 : (opts.pendientes ?? 0),
  );
  const tx = {
    $executeRaw: executeRaw,
    caja: { findMany },
    comprobante: { count },
  } as any;
  return { tx, executeRaw, findMany, count };
}

/** Titulares con `operarCaja` vigente; el resto está suspendido. */
function habilitar(...ids: bigint[]) {
  vi.mocked(resolverAutorizacionCaja).mockImplementation((async (_tx: any, p: any) => ({
    operarCaja: ids.includes(p.usuarioId),
  })) as never);
}

describe("contarOtrasCajasOperativas (CAJA-002 T07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolverAutorizacionCaja).mockReset();
  });

  it("busca las cajas abiertas de la sucursal y el comercio, sin la que se cierra", async () => {
    const { tx, findMany } = txCajas({ otras: [] });

    expect(await contarOtrasCajasOperativas(tx, { tenantId: 1, sucursalId: 5, cajaId: 7 })).toBe(0);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        TenantId: 1n,
        SucursalId: 5n,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
        Id: { not: 7n },
      },
      select: { UsuarioAperturaId: true },
    });
    expect(resolverAutorizacionCaja).not.toHaveBeenCalled();
  });

  it("cuenta solo las de titulares con operarCaja vigente; las suspendidas no cuentan", async () => {
    const { tx } = txCajas({ otras: [4n, 6n, 9n] });
    habilitar(4n, 9n);

    expect(await contarOtrasCajasOperativas(tx, { tenantId: 1n, sucursalId: 5n, cajaId: 7n })).toBe(2);
  });

  it("si todos los titulares están suspendidos, no queda ninguna operativa", async () => {
    const { tx } = txCajas({ otras: [4n] });
    habilitar();

    expect(await contarOtrasCajasOperativas(tx, { tenantId: 1, sucursalId: 5, cajaId: 7 })).toBe(0);
  });

  it("lee la autorización de cada titular una sola vez, con su usuario y la sucursal", async () => {
    const { tx } = txCajas({ otras: [4n, 4n] });
    habilitar(4n);

    expect(await contarOtrasCajasOperativas(tx, { tenantId: 1, sucursalId: 5, cajaId: 7 })).toBe(2);

    expect(resolverAutorizacionCaja).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resolverAutorizacionCaja).mock.calls[0][1]).toEqual({
      tenantId: 1n,
      usuarioId: 4n,
      sucursalId: 5n,
    });
  });

  it("lee a los titulares SIN sus locks: el cliente que recibe la autorización no ejecuta el lock advisory", async () => {
    const { tx, executeRaw } = txCajas({ otras: [4n] });
    vi.mocked(resolverAutorizacionCaja).mockImplementation((async (cliente: any) => {
      await cliente.$executeRaw`SELECT pg_advisory_xact_lock_shared(1)`;
      return { operarCaja: true };
    }) as never);

    await contarOtrasCajasOperativas(tx, { tenantId: 1, sucursalId: 5, cajaId: 7 });

    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe("resolverPendientesCierre (CAJA-002 T07, escenarios 30 y 31)", () => {
  const base = { tenantId: 1, sucursalId: 5n, cajaId: 7n };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolverAutorizacionCaja).mockReset();
    habilitar(4n);
  });

  it("POR_USUARIO sin pendientes: cierra y no mira las otras cajas", async () => {
    const { tx, findMany } = txCajas({ pendientes: 0, otras: [] });

    const r = await resolverPendientesCierre(tx, {
      ...base,
      modalidad: "POR_USUARIO",
      excepcional: false,
    });

    expect(r).toEqual({ pendientes: 0, noAsignados: 0, pendientesInformados: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("escenario 30: POR_USUARIO con pendientes y otra caja operativa: permite e informa los pendientes", async () => {
    const { tx } = txCajas({ pendientes: 2, otras: [4n] });

    const r = await resolverPendientesCierre(tx, {
      ...base,
      modalidad: "POR_USUARIO",
      excepcional: false,
    });

    expect(r).toEqual({ pendientes: 2, noAsignados: 0, pendientesInformados: 2 });
  });

  it("escenario 31: POR_USUARIO con pendientes siendo la última (sin otras o con las otras suspendidas): 409 COBROS_PENDIENTES", async () => {
    for (const otras of [[], [9n]]) {
      const { tx } = txCajas({ pendientes: 3, otras });

      await expect(
        resolverPendientesCierre(tx, { ...base, modalidad: "POR_USUARIO", excepcional: false }),
      ).rejects.toMatchObject({
        statusCode: 409,
        message: mensajeUltimaCajaConPendientes(3),
        details: { codigo: "COBROS_PENDIENTES", pendientesCount: 3, ultimaCajaOperativa: true },
      });
    }
  });

  it("el excepcional exceptúa los pendientes aunque sea la última, y no cuenta otras cajas", async () => {
    const { tx, findMany } = txCajas({ pendientes: 4, otras: [] });

    const r = await resolverPendientesCierre(tx, {
      ...base,
      modalidad: "POR_USUARIO",
      excepcional: true,
    });

    expect(r).toEqual({ pendientes: 4, noAsignados: 0, pendientesInformados: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it.each(["TURNO_UNICO", "COMPARTIDA"] as const)(
    "%s: cualquier pendiente de la sucursal bloquea el ordinario (como CAJA-001) y no cuenta otras cajas",
    async (modalidad) => {
      const { tx, findMany } = txCajas({ pendientes: 1, otras: [4n] });

      await expect(
        resolverPendientesCierre(tx, { ...base, modalidad, excepcional: false }),
      ).rejects.toMatchObject({
        statusCode: 409,
        message: mensajePendientes(1),
        details: { codigo: "COBROS_PENDIENTES", pendientesCount: 1 },
      });
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it("mensaje de última caja en singular y plural", () => {
    expect(mensajeUltimaCajaConPendientes(1)).toContain("hay 1 comprobante pendiente de cobro");
    expect(mensajeUltimaCajaConPendientes(2)).toContain("hay 2 comprobantes pendientes de cobro");
  });
});
