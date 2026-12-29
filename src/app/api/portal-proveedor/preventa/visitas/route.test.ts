/** "Visitas del día" (SPEC-CALLE-002 PQ4). */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, auth, firmar } = vi.hoisted(() => ({
  auth: vi.fn(),
  firmar: vi.fn(),
  db: {
    perfilProveedor: { findUnique: vi.fn() },
    visita: { count: vi.fn(), findMany: vi.fn() },
    pedidoB2B: { findMany: vi.fn() },
  },
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: auth }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: () => ({ createSignedUrls: firmar }) } }),
}));

import { GET } from "./route";

const ver = (query = "") =>
  GET(new NextRequest(`http://localhost/api/portal-proveedor/preventa/visitas?${query}`));
const visita = (Id: bigint, extra: object = {}) => ({
  Id, FechaHora: new Date("2026-12-28T13:00:00Z"), Resultado: "SIN_PEDIDO", MotivoSinPedido: "PRECIO", Notas: "Caro",
  FotoPath: null, DistanciaMetros: null, FueraDeRuta: false, PedidoId: null, PersonaClienteId: 20n,
  PersonaCliente: { Persona: { Nombre: "Kiosco Luna", Apellido: "-" } },
  Preventista: { Id: 2n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Díaz" } } },
  ...extra,
});

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ tenantId: 7, usuarioId: 1 });
  db.perfilProveedor.findUnique.mockResolvedValue({ ModuloPreventaActivo: true });
  db.visita.count.mockResolvedValue(2);
  db.pedidoB2B.findMany.mockResolvedValue([{ Id: 55n, NumeroPedido: 123 }]);
  firmar.mockImplementation(async (paths: string[]) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://firmado/${path}` })), error: null,
  }));
});

describe("GET visitas del día", () => {
  it("trae cliente, resultado, foto con link que vence, distancia y pedido", async () => {
    db.visita.findMany.mockResolvedValue([
      visita(1n, { FotoPath: "7/a.webp", DistanciaMetros: 1200 }),
      visita(2n, { Resultado: "CON_PEDIDO", MotivoSinPedido: null, PedidoId: 55n, DistanciaMetros: 20 }),
    ]);
    const { data, pagination } = await (await ver("preventistaId=2")).json();
    expect(pagination.total).toBe(2);
    expect(data[0]).toMatchObject({
      cliente: { id: 20, nombre: "Kiosco Luna" }, preventista: "Juan Díaz", motivo: "PRECIO", notas: "Caro",
      foto: "https://firmado/7/a.webp", lejos: true, pedido: null,
    });
    expect(data[1]).toMatchObject({ foto: null, lejos: false, pedido: { id: 55, numeroTexto: "PED-000123" } });
    expect(firmar.mock.calls[0][1]).toBeLessThanOrEqual(600);
    expect(db.visita.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, PreventistaUsuarioId: 2n });
  });

  it("nunca firma una foto de la carpeta de otro comercio", async () => {
    db.visita.findMany.mockResolvedValue([visita(1n, { FotoPath: "8/ajena.webp" })]);
    expect((await (await ver()).json()).data[0].foto).toBeNull();
    expect(firmar).not.toHaveBeenCalled();
  });

  it("403 con el módulo apagado y 400 con una fecha futura", async () => {
    expect((await ver("fecha=2999-01-01")).status).toBe(400);
    db.perfilProveedor.findUnique.mockResolvedValue({ ModuloPreventaActivo: false });
    expect((await ver()).status).toBe(403);
  });
});
