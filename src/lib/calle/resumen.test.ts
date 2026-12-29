/** La plata de la calle por persona en el panel (SPEC-CALLE-003 D13, R7). */
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rendicionCalle: { findMany: vi.fn(), groupBy: vi.fn() },
  formaPago: { findMany: vi.fn() },
  gastoCalle: { findMany: vi.fn() },
  paradaReparto: { groupBy: vi.fn() },
  usuario: { findMany: vi.fn() },
}));
vi.mock("@/DB/prisma", () => ({ default: m }));

import { plataEnLaCalle } from "./resumen";

const usuario = (id: number, nombre: string) => ({
  Id: BigInt(id), Nombre: nombre, Persona_Empleado: { Persona: { Nombre: nombre, Apellido: "" } },
});
const cobro = (id: number, tipoPago: number, monto: string) => ({
  Id: BigInt(id), ClienteId: 9n, FacturaImputadaId: null, EsperaFactura: false, PedidoB2BId: null, PedidoB2B: null,
  Persona_Cliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } }, FacturaImputada: null,
  Comprobante: { Numero: id, Total: monto, Fecha: new Date(), FormaPago: [{ Id: BigInt(id), TipoPago: tipoPago, Monto: monto }] },
});
const rango = { desde: new Date("2026-12-28T03:00:00Z"), hasta: new Date("2026-12-29T03:00:00Z") };
const mes = { desde: new Date("2026-12-01T03:00:00Z"), hasta: new Date("2027-01-01T03:00:00Z") };

beforeEach(() => {
  vi.resetAllMocks();
  m.rendicionCalle.findMany.mockResolvedValue([
    { UsuarioId: 40n, FechaApertura: new Date("2026-12-06T12:00:00Z"), CambioRecibido: "0", Cobros: [cobro(1, 3, "50000")], Gastos: [] },
    { UsuarioId: 40n, FechaApertura: new Date("2026-12-04T12:00:00Z"), CambioRecibido: "20000", Cobros: [cobro(2, 1, "130000.10"), cobro(3, 5, "999")], Gastos: [] },
  ]);
  m.formaPago.findMany.mockResolvedValue([
    { Id: 1n, TipoPago: 1, Monto: "100.10", Comprobante: { UsuarioId: 40n } },
    { Id: 2n, TipoPago: 5, Monto: "50", Comprobante: { UsuarioId: 2n } },
  ]);
  m.gastoCalle.findMany.mockResolvedValue([{ Monto: "8000", Rendicion: { UsuarioId: 40n } }]);
  m.rendicionCalle.groupBy.mockResolvedValue([{ UsuarioId: 2n, _sum: { Diferencia: "-630" } }]);
  m.paradaReparto.groupBy.mockResolvedValue([{ UsuarioResultadoId: 40n, _count: { _all: 6 } }]);
  m.usuario.findMany.mockResolvedValue([usuario(2, "Juan"), usuario(40, "Pedro")]);
});

it("por persona: cobrado por medio, gastos, diferencias, paradas y desde cuándo no rinde", async () => {
  const [pedro, juan] = await plataEnLaCalle({ tenantId: 7n, rango, mes });
  expect(pedro).toEqual({
    id: 40, nombre: "Pedro", cobrado: { efectivo: 100.1, cheque: 0, transferencia: 0, total: 100.1 },
    gastado: 8000, diferenciaDelMes: 0, paradas: 6,
    // Cambio + efectivo + cheque; la transferencia no la trae
    sinRendir: 200000.1, sinRendirDesde: new Date("2026-12-04T12:00:00Z"),
  });
  expect(juan).toMatchObject({ nombre: "Juan", diferenciaDelMes: -630, sinRendir: 0, sinRendirDesde: null });
  expect(juan.cobrado.transferencia).toBe(50);
});

it("todo sale del comercio de la sesión, y no cuenta los cobros anulados", async () => {
  await plataEnLaCalle({ tenantId: 7n, rango, mes });
  for (const f of [m.rendicionCalle.findMany, m.rendicionCalle.groupBy, m.formaPago.findMany, m.gastoCalle.findMany, m.paradaReparto.groupBy, m.usuario.findMany]) {
    expect(f.mock.calls[0][0].where.TenantId).toBe(7n);
  }
  expect(m.formaPago.findMany.mock.calls[0][0].where).toMatchObject({ EstaEliminado: false, Comprobante: { EstaEliminado: false } });
});

it("quien rindió justo y no hizo nada en el período no aparece", async () => {
  m.rendicionCalle.groupBy.mockResolvedValue([{ UsuarioId: 5n, _sum: { Diferencia: "0" } }]);
  await plataEnLaCalle({ tenantId: 7n, rango, mes });
  expect(m.usuario.findMany.mock.calls[0][0].where.Id.in).not.toContain(5n);
});
