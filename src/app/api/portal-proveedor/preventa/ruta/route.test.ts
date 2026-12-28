/** Ruta del día (SPEC-CALLE-001 D8, C2, PD8, R1). La regla se prueba en `ruta.test.ts`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    perfilProveedor: { findUnique: vi.fn() },
    usuario: { findFirst: vi.fn() },
    carteraCliente: { findMany: vi.fn() },
  },
}));

const URL_ = "http://localhost:3000/api/portal-proveedor/preventa/ruta";
const fila = (id: number, OrdenRuta: number | null, DiasVisita = [1], Latitud: string | null = null) => ({
  DiasVisita, FrecuenciaSemanas: 1, FechaReferencia: new Date("2026-12-07T00:00:00Z"), OrdenRuta,
  Latitud, Longitud: Latitud, HorarioAtencion: null, Observaciones: null, Preventista: null,
  ZonaVenta: { Id: 3n, Nombre: "Centro" },
  PersonaCliente: {
    Persona: {
      Id: BigInt(id), Nombre: `Cliente ${id}`, Apellido: "-", Dni: null, Direccion: `Calle ${id}`,
      Telefono: null, Localidad: { Id: 4n, Descripcion: "Bahía Blanca" },
    },
  },
});
const ver = (query: string) => GET(new NextRequest(`${URL_}?${query}`));
const ordenar = (ids: number[]) =>
  PATCH(new NextRequest(URL_, {
    method: "PATCH", body: JSON.stringify({ preventistaId: 2, fecha: "2026-12-28", ids }),
  }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-29T01:00:00Z"), toFake: ["Date"] }); // lunes 22 h en Argentina
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 1 } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb(prisma)) as never);
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo: true } as never);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: 2n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } },
  } as never);
  // Orden 1 al 3; el 12 es solo de los jueves
  vi.mocked(prisma.carteraCliente.findMany).mockResolvedValue([
    fila(13, 3), fila(12, 2, [4]), fila(11, 1, [1, 4], "-38.7"),
  ] as never);
});
afterEach(() => vi.useRealTimers());

describe("GET ruta", () => {
  it("sin fecha es hoy en Argentina: los del día, en orden y con sus otros días", async () => {
    const json = await (await ver("preventistaId=2")).json();
    expect(json).toMatchObject({
      fecha: "2026-12-28", dia: 1, clientesEnCartera: 3, sinUbicacion: 1,
      preventista: { id: 2, nombre: "Juan Pérez" },
    });
    expect(json.clientes.map((c: { id: number }) => c.id)).toEqual([11, 13]);
    expect(json.clientes[0].otrosDias).toEqual([4]);
    expect(vi.mocked(prisma.carteraCliente.findMany).mock.calls[0][0]?.where).toMatchObject({
      TenantId: 7n, PreventistaUsuarioId: 2n,
    });
  });

  it("404 con un usuario de otro comercio; 400 sin preventista o con una fecha inválida", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
    expect((await ver("preventistaId=99")).status).toBe(404);
    expect((await ver("")).status).toBe(400);
    expect((await ver("preventistaId=2&fecha=2026-13-01")).status).toBe(400);
  });
});

describe("PATCH ruta", () => {
  it("intercambia lugares solo entre los de esa ruta", async () => {
    expect((await ordenar([13, 11])).status).toBe(200);
    const [, ids, ordenes, tenant] = vi.mocked(prisma.$executeRaw).mock.calls.at(-1)!;
    const nuevos = (ids as bigint[]).map((id, i) => [Number(id), (ordenes as number[])[i]]);
    expect(nuevos.sort()).toEqual([[11, 3], [13, 1]]);
    expect(tenant).toBe(7n);
  });

  it("409 si la ruta cambió: falta uno, sobra uno o hay otro", async () => {
    for (const ids of [[11], [11, 12, 13], [11, 12]]) {
      expect((await ordenar(ids)).status).toBe(409);
    }
    // Solo el bloqueo de cada intento; ninguna escritura
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(3);
  });
});

it("403 con el módulo apagado (R1)", async () => {
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
  expect((await ver("preventistaId=2")).status).toBe(403);
  expect((await ordenar([11, 13])).status).toBe(403);
});
