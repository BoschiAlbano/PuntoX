import { beforeEach, describe, expect, it, vi } from "vitest";
import { metricasDeComunicados, type DbMetricas } from "./metricas";

const groupBy = vi.fn();
const queryRaw = vi.fn();
const db = { comunicadoDestinatario: { groupBy }, $queryRaw: queryRaw } as unknown as DbMetricas;

beforeEach(() => {
  vi.clearAllMocks();
  groupBy.mockResolvedValue([
    { ComunicadoId: 5n, _count: { _all: 210, FechaLectura: 96 }, _sum: { Clics: 41 } },
  ]);
  queryRaw.mockResolvedValue([{ ComunicadoId: 5n, Pedidos: 7 }]);
});

describe("metricasDeComunicados (D13)", () => {
  it("junta destinatarios y pedidos; en cero lo que no tiene filas", async () => {
    const m = await metricasDeComunicados(db, { proveedorTenantId: 1n, ids: [5n, 6n] });
    expect(m.get("5")).toEqual({ alcanzados: 210, leidos: 96, clics: 41, pedidos: 7 });
    expect(m.get("6")).toEqual({ alcanzados: 0, leidos: 0, clics: 0, pedidos: 0 });
    expect(groupBy).toHaveBeenCalledTimes(1);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("la consulta de pedidos respeta proveedor, 7 días, estados, alcanzadas y artículos", async () => {
    await metricasDeComunicados(db, { proveedorTenantId: 1n, ids: [5n] });
    const [partes, ...valores] = queryRaw.mock.calls[0];
    const sql = partes.join("?").replace(/\s+/g, " ");
    expect(valores).toEqual([1n, [5n]]);
    for (const parte of [
      `p."ProveedorTenantId" = c."TenantId"`,
      `p."FechaCreacion" >= c."FechaEnvio"`,
      `p."FechaCreacion" <= c."FechaEnvio" + INTERVAL '7 days'`,
      `p."Estado" NOT IN ('CANCELADO', 'RECHAZADO')`,
      `d."ComunicadoId" = c."Id" AND d."TiendaTenantId" = p."TiendaTenantId"`,
      `r."PedidoId" = p."Id" AND r."ArticuloId" = ANY(c."ArticuloIds")`,
    ]) {
      expect(sql).toContain(parte);
    }
  });

  it("sin comunicados no consulta", async () => {
    expect((await metricasDeComunicados(db, { proveedorTenantId: 1n, ids: [] })).size).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
