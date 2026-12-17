/**
 * Tests del dashboard de medios de pago: la Devolución no fiscal resta junto
 * con las Notas de Crédito (SPEC-COMP-003, D8).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { formaPago: { groupBy: vi.fn() } },
}));

const T = TIPO_COMPROBANTE_VENTA;
const groupBy = vi.mocked(prisma.formaPago.groupBy) as unknown as ReturnType<typeof vi.fn>;

const llamar = () => GET(new NextRequest("http://localhost:3000/api/dashboard/payment-methods?date=2026-12-10"));

describe("GET /api/dashboard/payment-methods", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 3,
    } as any);
  });

  it("cobra ventas y ND por un lado, y resta NC y Devoluciones por otro", async () => {
    groupBy.mockImplementation(async (args: any) => {
      const tipos: number[] = args.where.Comprobante.TipoComprobante.in;
      return tipos.includes(T.DEVOLUCION)
        ? [{ TipoPago: TIPO_PAGO.EFECTIVO, _count: { Id: 2 }, _sum: { Monto: "300.00" } }]
        : [{ TipoPago: TIPO_PAGO.EFECTIVO, _count: { Id: 5 }, _sum: { Monto: "1000.00" } }];
    });

    const res = await llamar();
    const data = await res.json();

    expect(groupBy).toHaveBeenCalledTimes(2);
    const tiposCobros = groupBy.mock.calls[0][0].where.Comprobante.TipoComprobante.in as number[];
    const tiposCreditos = groupBy.mock.calls[1][0].where.Comprobante.TipoComprobante.in as number[];
    // Los cobros no incluyen ni NC ni Devolución; los créditos son justo esos dos
    expect(tiposCobros).not.toContain(T.NOTA_CREDITO);
    expect(tiposCobros).not.toContain(T.DEVOLUCION);
    expect(tiposCobros).toContain(T.PRESUPUESTO);
    expect([...tiposCreditos].sort()).toEqual([T.NOTA_CREDITO, T.DEVOLUCION].sort());

    const efectivo = data.paymentMethods.find((p: any) => p.name === "EFECTIVO");
    expect(efectivo.money).toBe(700);
    expect(efectivo.count).toBe(5);
  });
});
