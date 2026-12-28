/** Panel de preventa (SPEC-CALLE-001 D11, R7, C4, C8). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { ventasPorCliente } from "@/lib/analiticas/ventas";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { estadoDeClientes } from "@/lib/cuentaCorriente";
import { rangoDelPeriodo } from "@/lib/preventa/panel";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/analiticas/ventas", () => ({ ventasPorCliente: vi.fn() }));
vi.mock("@/lib/cuentaCorriente", async (original) => ({
  ...(await original<object>()),
  estadoDeClientes: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    perfilProveedor: { findUnique: vi.fn() },
    usuario: { findMany: vi.fn() },
    carteraCliente: { findMany: vi.fn() },
    persona: { count: vi.fn() },
    pedidoB2B: { groupBy: vi.fn() },
  },
}));

const URL_ = "http://localhost:3000/api/portal-proveedor/preventa/panel";
const usuario = (id: number, Nombre: string) => ({
  Id: BigInt(id), Nombre, Persona_Empleado: { Persona: { Nombre, Apellido: "" } },
});
const juan = usuario(2, "Juan");
const cliente = (id: number, Preventista: object | null, DiasVisita = [1]) => ({
  PersonaClienteId: BigInt(id), DiasVisita, FrecuenciaSemanas: 1,
  FechaReferencia: new Date("2026-12-07T00:00:00Z"), Preventista,
  PersonaCliente: { Persona: { Nombre: `Cliente ${id}`, Apellido: "-" } },
});
const venta = (clienteId: number, vendido: number, ultima: string | null) => ({
  clienteId, vendido, ventas: 1, ultimaVenta: ultima ? new Date(ultima) : null,
});
const ver = async (query = "") => (await GET(new NextRequest(`${URL_}?${query}`))).json();

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-28T13:00:00Z"), toFake: ["Date"] }); // lunes
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 1 } as never);
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo: true } as never);
  vi.mocked(prisma.usuario.findMany).mockResolvedValue([juan, usuario(3, "Ana")] as never);
  vi.mocked(prisma.carteraCliente.findMany).mockResolvedValue([
    cliente(10, juan), cliente(11, juan, [2]), cliente(12, juan), cliente(13, null), cliente(14, usuario(9, "Beto")),
  ] as never);
  vi.mocked(prisma.persona.count).mockResolvedValue(8);
  vi.mocked(prisma.pedidoB2B.groupBy).mockResolvedValue([{ PersonaClienteId: 10n, _count: { _all: 2 } }] as never);
  vi.mocked(ventasPorCliente).mockImplementation(async ({ desde }) =>
    desde
      ? [venta(10, 1000.1, "2026-12-28T12:00:00Z"), venta(11, 200.2, "2026-12-28T12:00:00Z"), venta(99, 5000, null)]
      : // El 28/11 entra en los 30 días; el 27/11, no
        [venta(10, 1, "2026-12-28T12:00:00Z"), venta(11, 1, "2026-11-28T12:00:00Z"), venta(12, 1, "2026-11-27T12:00:00Z")],
  );
  vi.mocked(estadoDeClientes).mockResolvedValue(
    new Map([["10", { vencido: 300, diasAtraso: 5 }], ["12", { vencido: 700.5, diasAtraso: 12 }], ["13", { vencido: 50, diasAtraso: 1 }]]) as never,
  );
});
afterEach(() => vi.useRealTimers());

describe("GET panel", () => {
  it("resume la cartera de cada preventista", async () => {
    const { preventistas } = await ver();
    expect(preventistas).toEqual([
      { id: 3, nombre: "Ana", clientes: 0, visitasHoy: 0, pedidos: 0, vendido: 0, conDeudaVencida: 0, deudaVencida: 0, sinCompras: 0 },
      {
        id: 2, nombre: "Juan", clientes: 3, visitasHoy: 2, pedidos: 2, vendido: 1200.3,
        conDeudaVencida: 2, deudaVencida: 1000.5, sinCompras: 1,
      },
    ]);
  });

  it("avisa los clientes sin cartera, sin preventista y con uno que ya no lo es", async () => {
    expect((await ver()).avisos).toEqual({
      sinCartera: 3, sinPreventista: 1, yaNoSonPreventistas: [{ id: 9, nombre: "Beto", clientes: 1 }],
    });
  });

  it("ordena la deuda por monto y pone primero a quien nunca compró", async () => {
    const json = await ver();
    expect(json.deudaVencida.data.map((c: { id: number }) => c.id)).toEqual([12, 10, 13]);
    expect(json.sinCompras.data.map((c: { id: number }) => c.id)).toEqual([13, 14, 12]);
    expect(json.sinCompras.data[2].ultimaCompra).toBe("2026-11-27");
  });

  it("filtra las tablas por preventista sin cambiar las tarjetas", async () => {
    const json = await ver("preventistaId=2");
    expect(json.deudaVencida.total).toBe(2);
    expect(json.sinCompras.total).toBe(1);
    expect(json.preventistas).toHaveLength(2);
  });

  it("no cuenta los pedidos cancelados, rechazados ni anulados", async () => {
    await ver();
    expect(vi.mocked(prisma.pedidoB2B.groupBy).mock.calls[0][0].where).toMatchObject({
      ProveedorTenantId: 7n, Estado: { notIn: ["CANCELADO", "RECHAZADO", "ANULADO"] },
    });
  });

  it("400 con un período desconocido y 403 con el módulo apagado", async () => {
    expect((await GET(new NextRequest(`${URL_}?periodo=siglo`))).status).toBe(400);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    expect((await GET(new NextRequest(URL_))).status).toBe(403);
  });
});

describe("rangoDelPeriodo, en hora Argentina", () => {
  const rango = (p: "hoy" | "semana" | "mes", ahora: string) => {
    const r = rangoDelPeriodo(p, new Date(ahora));
    return [r.desde.toISOString(), r.hasta.toISOString()];
  };
  it("el domingo a la noche todavía es la semana del lunes anterior", () => {
    expect(rango("semana", "2026-12-28T02:00:00Z")).toEqual(["2026-12-21T03:00:00.000Z", "2026-12-28T03:00:00.000Z"]);
  });
  it("hoy y el mes en curso", () => {
    expect(rango("hoy", "2027-01-01T01:00:00Z")).toEqual(["2026-12-31T03:00:00.000Z", "2027-01-01T03:00:00.000Z"]);
    expect(rango("mes", "2027-01-01T01:00:00Z")).toEqual(["2026-12-01T03:00:00.000Z", "2027-01-01T03:00:00.000Z"]);
  });
});
