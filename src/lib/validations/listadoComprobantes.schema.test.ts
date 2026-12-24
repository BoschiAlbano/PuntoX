import { describe, expect, it } from "vitest";
import { ESTADOS_VISIBLES_FISCALES } from "@/lib/facturacion/estadoVisible";
import { ESTADO_POR_SLUG, listadoComprobantesSchema } from "./listadoComprobantes.schema";

const ok = (f: Record<string, string>) => listadoComprobantesSchema.parse(f);
const falla = (f: Record<string, string>) => !listadoComprobantesSchema.safeParse(f).success;

describe("listadoComprobantesSchema", () => {
  it("sin filtros: primera página, los más nuevos primero", () => {
    expect(ok({})).toEqual({ page: 1, limit: 20, sortBy: "fecha", sortOrder: "desc" });
  });

  it("un filtro vacío cuenta como no enviado", () => {
    expect(ok({ q: "", estado: "", tipo: "", pago: "", sucursalId: "", fechaDesde: "", page: "" })).toEqual(ok({}));
  });

  it("cada estado visible tiene su nombre para la dirección", () => {
    expect(Object.values(ESTADO_POR_SLUG).sort()).toEqual([...ESTADOS_VISIBLES_FISCALES].sort());
  });

  it.each([
    ["estado desconocido", { estado: "aprobada" }],
    ["tipo de compra", { tipo: "8" }],
    ["NC de proveedor", { tipo: "13" }],
    ["tipo no numérico", { tipo: "x" }],
    ["pago desconocido", { pago: "cheque" }],
    ["fecha imposible", { fechaDesde: "2026-02-30" }],
    ["fecha con hora", { fechaDesde: "2026-02-10T10:00" }],
    ["rango al revés", { fechaDesde: "2026-12-10", fechaHasta: "2026-12-01" }],
    ["rango de cobro al revés", { cobroDesde: "2026-12-10", cobroHasta: "2026-12-01" }],
    ["rango fiscal al revés", { fiscalDesde: "2026-12-10", fiscalHasta: "2026-12-01" }],
    ["sucursal inválida", { sucursalId: "-1" }],
    ["página cero", { page: "0" }],
    ["demasiados por página", { limit: "9999" }],
  ])("rechaza: %s", (_n, filtros) => {
    expect(falla(filtros as unknown as Record<string, string>)).toBe(true);
  });
});
