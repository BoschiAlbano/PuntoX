import { describe, expect, it, vi } from "vitest";
import { resultadosDePromociones } from "./resultados";

describe("resultadosDePromociones", () => {
  it("sin promociones no consulta", async () => {
    const $queryRaw = vi.fn();
    const r = await resultadosDePromociones({ $queryRaw } as never, { proveedorTenantId: 7n, ids: [] });
    expect(r.size).toBe(0);
    expect($queryRaw).not.toHaveBeenCalled();
  });

  it("una sola consulta para la página; sin ventas queda en cero", async () => {
    const $queryRaw = vi.fn().mockResolvedValue([
      { PromocionId: 5n, Unidades: "412.000", Pedidos: 38, Descontado: "280000.50" },
    ]);
    const r = await resultadosDePromociones({ $queryRaw } as never, {
      proveedorTenantId: 7n,
      ids: [5n, 6n],
    });
    expect($queryRaw).toHaveBeenCalledTimes(1);
    expect(r.get("5")).toEqual({ unidades: 412, pedidos: 38, importeDescontado: 280000.5 });
    expect(r.get("6")).toEqual({ unidades: 0, pedidos: 0, importeDescontado: 0 });
  });

  it("filtra por el proveedor y solo por estados facturados y no anulados", async () => {
    const $queryRaw = vi.fn().mockResolvedValue([]);
    await resultadosDePromociones({ $queryRaw } as never, { proveedorTenantId: 7n, ids: [5n] });
    const [partes, ...valores] = $queryRaw.mock.calls[0];
    const sql = partes.join("?");
    expect(valores).toEqual([[5n], 7n]);
    expect(sql).toMatch(/"ProveedorTenantId" = \?/);
    expect(sql).toContain("'FACTURADO', 'EN_REPARTO', 'ENTREGADO', 'ENTREGADO_PARCIAL', 'NO_ENTREGADO'");
    expect(sql).not.toMatch(/ANULADO|PENDIENTE|EN_REVISION|CANCELADO|RECHAZADO/);
    expect(sql).toContain('"CantidadFacturada"');
    expect(sql).not.toContain('"CantidadPedida"');
  });
});
