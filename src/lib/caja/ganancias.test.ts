/**
 * Tests de la ganancia de ventas por caja: la versión agrupada (una consulta
 * para toda la página) tiene que dar lo mismo que la de una caja.
 * Prisma se reemplaza por un `comprobante.findMany` que filtra en memoria.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import {
  calcularGananciaVentasCaja,
  calcularGananciaVentasCajas,
} from "./ganancias";

vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findMany: vi.fn() } },
}));

interface ComprobanteFalso {
  Id: number;
  TipoComprobante: number;
  Total: number;
  EstaEliminado: boolean;
  /** Costos de sus renglones (Decimal serializado como texto, como Prisma). */
  costos: (string | number)[];
  /** Cajas de cada uno de sus movimientos (puede repetirse). */
  movimientos: bigint[];
}

const V = TIPO_COMPROBANTE_VENTA;

const BASE: ComprobanteFalso[] = [
  { Id: 1, TipoComprobante: V.FACTURA_B, Total: 1000, EstaEliminado: false, costos: ["300.00", "200.00"], movimientos: [1n] },
  // Dos movimientos (dos medios de pago) en la misma caja: cuenta una vez.
  { Id: 2, TipoComprobante: V.FACTURA_A, Total: 500, EstaEliminado: false, costos: ["100.00"], movimientos: [1n, 1n] },
  { Id: 3, TipoComprobante: V.NOTA_CREDITO, Total: 200, EstaEliminado: false, costos: ["50.00"], movimientos: [1n] },
  { Id: 4, TipoComprobante: V.NOTA_DEBITO, Total: 80, EstaEliminado: false, costos: [], movimientos: [2n] },
  // Un comprobante con movimientos en dos cajas suma a las dos.
  { Id: 5, TipoComprobante: V.REMITO, Total: 700, EstaEliminado: false, costos: ["400.00"], movimientos: [2n, 3n] },
  // Eliminado: no entra.
  { Id: 6, TipoComprobante: V.FACTURA_C, Total: 9999, EstaEliminado: true, costos: [], movimientos: [1n, 2n] },
  // Tipo que no entra en la ganancia (compra, por ejemplo).
  { Id: 7, TipoComprobante: 99, Total: 5000, EstaEliminado: false, costos: [], movimientos: [1n] },
  // Caja 4 sin comprobantes; caja 5 con uno solo.
  { Id: 8, TipoComprobante: V.FACTURA_B, Total: 60.5, EstaEliminado: false, costos: ["10.25"], movimientos: [5n] },
];

/** `findMany` falso: respeta el `where` que arma el código (some CajaId, tipos, eliminado). */
function instalarFalso(comprobantes: ComprobanteFalso[]) {
  vi.mocked(prisma.comprobante.findMany).mockImplementation((async (args: any) => {
    const filtroCaja = args.where.Movimiento.some.CajaId;
    const cajasPedidas: bigint[] = typeof filtroCaja === "bigint" ? [filtroCaja] : filtroCaja.in;
    const tipos: number[] = args.where.TipoComprobante.in;
    return comprobantes
      .filter(
        (c) =>
          c.EstaEliminado === args.where.EstaEliminado &&
          tipos.includes(c.TipoComprobante) &&
          c.movimientos.some((m) => cajasPedidas.includes(m)),
      )
      .map((c) => ({
        Id: BigInt(c.Id),
        TipoComprobante: c.TipoComprobante,
        Total: c.Total,
        DetalleComprobante: c.costos.map((Costo) => ({ Costo })),
        // La relación filtrada (`Movimiento.where`) sólo existe en la agrupada.
        ...(args.include.Movimiento
          ? {
              Movimiento: c.movimientos
                .filter((m) => args.include.Movimiento.where.CajaId.in.includes(m))
                .map((CajaId) => ({ CajaId })),
            }
          : {}),
      }));
  }) as any);
}

describe("ganancia con una Devolución no fiscal (SPEC-COMP-003)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("el costo de la devolución resta igual que el de la Nota de Crédito", async () => {
    instalarFalso([
      { Id: 1, TipoComprobante: V.REMITO, Total: 1000, EstaEliminado: false, costos: ["600.00"], movimientos: [1n] },
      { Id: 2, TipoComprobante: V.DEVOLUCION, Total: 300, EstaEliminado: false, costos: ["180.00"], movimientos: [1n] },
    ]);
    // (1000-600) − (300-180) = 280
    expect(await calcularGananciaVentasCaja(1n)).toBe(280);
    const agrupada = await calcularGananciaVentasCajas([1n]);
    expect(agrupada.get(1n)).toBe(280);
  });

  it("pide la devolución en la consulta (tipo 11 entre los tipos de la ganancia)", async () => {
    instalarFalso([]);
    await calcularGananciaVentasCaja(1n);
    const where = vi.mocked(prisma.comprobante.findMany).mock.calls[0][0]!.where as any;
    expect(where.TipoComprobante.in).toContain(V.DEVOLUCION);
    expect(where.TipoComprobante.in).toContain(V.NOTA_CREDITO);
  });
});

describe("ganancia de ventas por caja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    instalarFalso(BASE);
  });

  it("por caja: total − costo, restando la Nota de Crédito y sumando la Nota de Débito", async () => {
    // Caja 1: (1000-500) + (500-100) − (200-50) = 750
    expect(await calcularGananciaVentasCaja(1n)).toBe(750);
    // Caja 2: 80 + (700-400) = 380
    expect(await calcularGananciaVentasCaja(2n)).toBe(380);
  });

  it("agrupada da el mismo valor que la de cada caja, con UNA sola consulta", async () => {
    const ids = [1n, 2n, 3n, 4n, 5n];

    const porCaja = new Map<bigint, number>();
    for (const id of ids) porCaja.set(id, await calcularGananciaVentasCaja(id));

    vi.mocked(prisma.comprobante.findMany).mockClear();
    const agrupada = await calcularGananciaVentasCajas(ids);

    expect(prisma.comprobante.findMany).toHaveBeenCalledTimes(1);
    for (const id of ids) {
      expect(agrupada.get(id)).toBeCloseTo(porCaja.get(id)!, 6);
    }
    expect(agrupada.get(1n)).toBe(750);
    expect(agrupada.get(3n)).toBe(300); // el remito compartido suma a su otra caja
    expect(agrupada.get(5n)).toBe(50.25);
  });

  it("una caja sin comprobantes figura con 0", async () => {
    const agrupada = await calcularGananciaVentasCajas([4n, 1n]);
    expect(agrupada.get(4n)).toBe(0);
    expect(agrupada.get(1n)).toBe(750);
  });

  it("la consulta agrupada pide sólo las cajas indicadas, comprobantes no eliminados y los mismos tipos que la individual", async () => {
    await calcularGananciaVentasCaja(1n);
    await calcularGananciaVentasCajas([1n, 2n]);

    const [individual, agrupada] = vi
      .mocked(prisma.comprobante.findMany)
      .mock.calls.map((c) => c[0] as any);
    expect(agrupada.where.Movimiento.some.CajaId).toEqual({ in: [1n, 2n] });
    expect(agrupada.where.EstaEliminado).toBe(false);
    expect(agrupada.where.TipoComprobante).toEqual(individual.where.TipoComprobante);
    expect(agrupada.include.Movimiento.where.CajaId).toEqual({ in: [1n, 2n] });
  });

  it("sin cajas no consulta nada", async () => {
    const agrupada = await calcularGananciaVentasCajas([]);
    expect(agrupada.size).toBe(0);
    expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
  });

  it("un comprobante de una caja que no se pidió no suma a las pedidas", async () => {
    const agrupada = await calcularGananciaVentasCajas([2n]);
    expect(agrupada.has(3n)).toBe(false);
    expect(agrupada.get(2n)).toBe(380);
  });
});
