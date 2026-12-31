/** Las cargas en el panel de preventa (SPEC-CALLE-002 D13, D15 a D17). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    cargaPreventista: { findMany: vi.fn() },
    cargaPreventistaRenglon: { findMany: vi.fn() },
    pedidoB2B: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    usuario: { findMany: vi.fn() },
  },
}));
vi.mock("@/DB/prisma", () => ({ default: db }));

import { cargasDelPanel } from "./cargasPanel";

const juan = { Id: 9n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } } };
const rango = { desde: new Date("2026-12-28T03:00:00Z"), hasta: new Date("2026-12-29T03:00:00Z") };
const entregado = {
  Id: 55n, NumeroPedido: 123, FechaEntregaCalle: rango.desde, EntregadoPorUsuarioId: 9n,
  PersonaCliente: { Persona: { Nombre: "Don Pepe", Apellido: "-" } }, RemitoEntrega: { Total: "24000" },
};

beforeEach(() => {
  vi.resetAllMocks();
  db.cargaPreventista.findMany.mockResolvedValue([]);
  db.cargaPreventistaRenglon.findMany.mockResolvedValue([]);
  db.pedidoB2B.findMany.mockResolvedValue([]);
  db.pedidoB2B.count.mockResolvedValue(0);
  db.pedidoB2B.groupBy.mockResolvedValue([{ CargaPreventistaId: 1n, _sum: { Total: "36000" } }]);
});

describe("cargasDelPanel", () => {
  it("cargas abiertas con lo que salió, lo entregado y lo que queda", async () => {
    db.cargaPreventista.findMany.mockResolvedValue([{
      Id: 1n, Numero: 4, FechaSalida: rango.desde, Preventista: juan,
      Renglones: [{ CantidadSalida: "20", CantidadEntregada: "12" }, { CantidadSalida: "0.3", CantidadEntregada: "0.1" }],
    }]);
    const { abiertas } = await cargasDelPanel({ tenantId: 7n, rango });
    expect(abiertas).toEqual([
      { id: 1, numero: 4, preventista: "Juan Pérez", fechaSalida: rango.desde, salio: 20.3, entregado: 12.1, queda: 8.2, vendido: 36000 },
    ]);
  });

  it("faltantes de las vueltas del período, con su costo", async () => {
    const faltante = (cantidad: string, costo: string | null) => ({
      CantidadFaltante: cantidad, CostoUnitario: costo, Articulo: { Descripcion: "Yerba" },
      Carga: { Id: 1n, Numero: 4, Preventista: juan },
    });
    db.cargaPreventistaRenglon.findMany.mockResolvedValue([faltante("2", "1500.5"), faltante("1", null)]);
    const { faltantes } = await cargasDelPanel({ tenantId: 7n, rango });
    expect(faltantes).toMatchObject({ total: 2, costo: 3001, data: [{ cantidad: 2, costo: 3001 }, { cantidad: 1, costo: 0 }] });
    expect(db.cargaPreventistaRenglon.findMany.mock.calls[0][0].where.Carga).toEqual({
      TenantId: 7n, FechaVuelta: { gte: rango.desde, lt: rango.hasta },
    });
  });

  it("entregado sin facturar y papeles pendientes, siempre del comercio", async () => {
    db.pedidoB2B.findMany.mockResolvedValue([entregado]);
    db.pedidoB2B.count.mockResolvedValueOnce(60).mockResolvedValueOnce(1);
    db.usuario.findMany.mockResolvedValue([juan]);
    const { sinFacturar, papeles } = await cargasDelPanel({ tenantId: 7n, rango });
    expect(sinFacturar).toEqual({
      total: 60,
      data: [{ id: 55, numeroTexto: "PED-000123", cliente: "Don Pepe", preventista: "Juan Pérez", fecha: rango.desde, total: 24000 }],
    });
    expect(papeles.total).toBe(1);
    const [a, b] = db.pedidoB2B.findMany.mock.calls.map(([q]) => q.where);
    expect(a).toEqual({ ProveedorTenantId: 7n, EntregadoEnCalle: true, Estado: "PENDIENTE" });
    expect(b).toEqual({ ProveedorTenantId: 7n, EntregadoEnCalle: true, PapelesPendientes: true });
  });
});
