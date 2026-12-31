/** Panel de preventa (SPEC-CALLE-001 D11, R7, C4, C8). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { ventasPorCliente } from "@/lib/analiticas/ventas";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { estadoDeClientes } from "@/lib/cuentaCorriente";
import { plataEnLaCalle } from "@/lib/calle/resumen";
import { cargasDelPanel } from "@/lib/preventa/cargasPanel";
import { rangoDelPeriodo } from "@/lib/preventa/panel";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/calle/resumen", () => ({ plataEnLaCalle: vi.fn() }));
vi.mock("@/lib/preventa/cargasPanel", () => ({ cargasDelPanel: vi.fn() }));
vi.mock("@/lib/analiticas/ventas", () => ({ ventasPorCliente: vi.fn() }));
vi.mock("@/lib/cuentaCorriente", async (original) => ({
  ...(await original<object>()),
  estadoDeClientes: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    perfilProveedor: { findUnique: vi.fn() },
    usuario: { findMany: vi.fn() },
    carteraCliente: { findMany: vi.fn(), count: vi.fn() },
    persona: { count: vi.fn() },
    pedidoB2B: { groupBy: vi.fn() },
    visita: { groupBy: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn(),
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
  vi.mocked(prisma.carteraCliente.count).mockResolvedValue(1);
  vi.mocked(prisma.pedidoB2B.groupBy).mockImplementation((async ({ by }: { by: string[] }) =>
    by[0] === "PersonaClienteId" ? [{ PersonaClienteId: 10n, _count: { _all: 2 } }] : []) as never);
  vi.mocked(prisma.visita.groupBy).mockResolvedValue([] as never);
  vi.mocked(prisma.visita.findMany).mockResolvedValue([]);
  vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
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
  it("trae lo de las cargas del período (SPEC-CALLE-002 D16)", async () => {
    vi.mocked(cargasDelPanel).mockResolvedValue({ abiertas: [] } as never);
    expect((await ver()).cargas).toEqual({ abiertas: [] });
    expect(vi.mocked(cargasDelPanel).mock.calls[0][0]).toMatchObject({ tenantId: 7n, rango: { desde: expect.any(Date) } });
  });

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
      altasNuevas: 1, sinCartera: 3, sinPreventista: 1, yaNoSonPreventistas: [{ id: 9, nombre: "Beto", clientes: 1 }],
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

  it("trae la plata de la calle del período, con las diferencias del mes (SPEC-CALLE-003 D13)", async () => {
    vi.mocked(plataEnLaCalle).mockResolvedValue([{ id: 40, nombre: "Pedro", sinRendir: 200000 }] as never);
    expect((await ver("periodo=hoy")).calle).toEqual([{ id: 40, nombre: "Pedro", sinRendir: 200000 }]);
    const { rango, mes } = vi.mocked(plataEnLaCalle).mock.calls[0][0];
    expect(rango.desde.toISOString()).toBe("2026-12-28T03:00:00.000Z");
    expect(mes.desde.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("400 con un período desconocido y 403 con el módulo apagado", async () => {
    expect((await GET(new NextRequest(`${URL_}?periodo=siglo`))).status).toBe(400);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    expect((await GET(new NextRequest(URL_))).status).toBe(403);
  });
});

describe("actividad en la calle (SPEC-CALLE-002 D13, PQ5)", () => {
  type Args = { by: string[]; where: Record<string, unknown> };
  beforeEach(() => {
    const g = (id: bigint, Resultado: string, MotivoSinPedido: string | null, n: number) => ({
      PreventistaUsuarioId: id, Resultado, MotivoSinPedido, _count: { _all: n },
    });
    vi.mocked(prisma.visita.groupBy).mockImplementation((async ({ by }: Args) =>
      by.length === 1
        ? [{ PreventistaUsuarioId: 2n, _count: { _all: 1 } }]
        : [g(2n, "CON_PEDIDO", null, 2), g(2n, "SIN_PEDIDO", "PRECIO", 1), g(9n, "CERRADO", null, 1)]) as never);
    vi.mocked(prisma.pedidoB2B.groupBy).mockImplementation((async ({ by }: Args) =>
      by[0] === "PreventistaUsuarioId"
        ? [
            { PreventistaUsuarioId: 2n, Origen: "PREVENTISTA", CondicionPago: "CTA_CTE", _count: { _all: 2 }, _sum: { Total: "1500.50" } },
            { PreventistaUsuarioId: 2n, Origen: "AUTOVENTA", CondicionPago: "CONTRA_ENTREGA", _count: { _all: 1 }, _sum: { Total: "36000" } },
            { PreventistaUsuarioId: 2n, Origen: "AUTOVENTA", CondicionPago: "CTA_CTE", _count: { _all: 3 }, _sum: { Total: "60000" } },
          ]
        : []) as never);
    vi.mocked(prisma.visita.findMany).mockResolvedValue([{ PersonaClienteId: 10n }] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { PersonaClienteId: 11n, Ultima: new Date("2026-12-22T00:00:00Z") },
      { PersonaClienteId: 99n, Ultima: new Date("2026-12-22T00:00:00Z") },
    ]);
    vi.mocked(prisma.usuario.findMany).mockImplementation((async ({ where }: { where: { Id?: object } }) =>
      where.Id ? [usuario(9, "Beto")] : [juan, usuario(3, "Ana")]) as never);
  });
  const deJuan = (a: { preventistas: { id: number }[] }) => a.preventistas.find((p) => p.id === 2);

  it("hoy: visitados sobre previstos, resultados, motivos, pedidos y visitas lejos", async () => {
    const { actividad } = await ver("periodo=hoy");
    expect(actividad.dia).toBe("2026-12-28");
    expect(deJuan(actividad)).toEqual({
      id: 2, nombre: "Juan", visitas: 3, resultados: { CON_PEDIDO: 2, SIN_PEDIDO: 1, CERRADO: 0, NO_ATENDIO: 0 },
      motivos: { PRECIO: 1 }, lejos: 1, pedidosTomados: 2, montoTomado: 1500.5,
      autoventas: { contado: { cantidad: 1, monto: 36000 }, ctaCte: { cantidad: 3, monto: 60000 } }, previstos: 2, visitados: 1,
    });
    // 12 tocaba y no se visitó; 14 es de Beto, que ya no es preventista
    expect(actividad.noVisitados.data.map((c: { id: number }) => c.id)).toEqual([12, 14]);
  });

  it("muestra a quien trabajó aunque ya no sea preventista", async () => {
    expect((await ver("periodo=hoy")).actividad.preventistas.at(-1)).toMatchObject({ id: 9, nombre: "Beto", visitas: 1 });
  });

  it("los pedidos cancelados, rechazados y anulados no suman", async () => {
    await ver("periodo=hoy");
    const tomados = vi.mocked(prisma.pedidoB2B.groupBy).mock.calls.map((c) => c[0] as unknown as Args)
      .find((a) => a.by[0] === "PreventistaUsuarioId")!;
    expect(tomados.where).toMatchObject({ ProveedorTenantId: 7n, Estado: { notIn: ["CANCELADO", "RECHAZADO", "ANULADO"] } });
  });

  it("clientes sin pedido en 3 visitas: solo los de la cartera, y filtra por preventista", async () => {
    const { actividad } = await ver("preventistaId=2");
    expect(actividad.sinPedido).toEqual({ total: 1, data: [{ id: 11, nombre: "Cliente 11", preventista: "Juan", ultimaVisita: "2026-12-22" }] });
    expect((await ver("preventistaId=3")).actividad.sinPedido.total).toBe(0);
  });

  it("en la semana no hay previstos ni no visitados", async () => {
    const { actividad } = await ver("periodo=semana");
    expect(actividad).toMatchObject({ dia: null, noVisitados: null });
    expect(deJuan(actividad)).toMatchObject({ visitas: 3, previstos: null, visitados: null });
  });

  it("un día pasado usa sus fechas y los previstos de ese día", async () => {
    const { actividad } = await ver("fecha=2026-12-22"); // martes
    expect(deJuan(actividad)).toMatchObject({ previstos: 1, visitados: 0 });
    const { where } = vi.mocked(prisma.visita.groupBy).mock.calls[0][0] as unknown as Args;
    expect(where.Fecha).toEqual({ gte: new Date("2026-12-22T00:00:00Z"), lte: new Date("2026-12-22T00:00:00Z") });
  });

  it.each(["2026-12-29", "2026-11-27"])("400 con %s: futuro o más de 30 días atrás", async (fecha) => {
    expect((await GET(new NextRequest(`${URL_}?fecha=${fecha}`))).status).toBe(400);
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
