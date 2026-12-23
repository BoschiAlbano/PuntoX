/**
 * GET /api/clientes suma `VinculoPuntoX` solo para proveedores (SPEC-PROV-003, T07).
 * Una consulta por lote, sin N+1, y la respuesta de las tiendas no cambia.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    vinculoComercial: { findMany: vi.fn() },
    // El saldo sale de src/lib/cuentaCorriente (lee solo comprobantes)
    comprobante: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const sesion = (tipoComercio: "PROVEEDOR" | "TIENDA") =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 5,
    usuarioId: 1,
    user: {} as never,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["clientes"],
    tipoComercio,
  } as never);

const personas = [
  { Id: 7n, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1n },
  { Id: 8n, Nombre: "Beto", Apellido: "Ruiz", LocalidadId: 1n },
  { Id: 9n, Nombre: "Cora", Apellido: "Sosa", LocalidadId: 1n },
];

describe("GET /api/clientes: VinculoPuntoX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
    vi.mocked(prisma.persona.count).mockResolvedValue(3);
    vi.mocked(prisma.persona.findMany).mockResolvedValue(personas as never);
  });

  const listar = (url = "http://localhost:3000/api/clientes") =>
    GET(new NextRequest(url));

  it("un proveedor recibe { id, estado } por cliente, o null si no tiene vínculo", async () => {
    sesion("PROVEEDOR");
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([
      { Id: 11n, Estado: "APROBADO", PersonaClienteId: 7n },
      { Id: 12n, Estado: "SUSPENDIDO", PersonaClienteId: 8n },
    ] as never);

    const res = await listar();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data[0].VinculoPuntoX).toEqual({ id: 11, estado: "APROBADO" });
    expect(body.data[1].VinculoPuntoX).toEqual({ id: 12, estado: "SUSPENDIDO" });
    expect(body.data[2].VinculoPuntoX).toBeNull();
  });

  it("lee los vínculos en una sola consulta, filtrada por el comercio de la sesión", async () => {
    sesion("PROVEEDOR");
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([]);

    await listar();

    expect(prisma.vinculoComercial.findMany).toHaveBeenCalledTimes(1);
    const { where } = vi.mocked(prisma.vinculoComercial.findMany).mock.calls[0][0] as {
      where: { ProveedorTenantId: bigint; PersonaClienteId: { in: bigint[] } };
    };
    expect(where.ProveedorTenantId).toBe(5n);
    expect(where.PersonaClienteId.in).toEqual([7n, 8n, 9n]);
  });

  it("también va en la ficha (?Id=)", async () => {
    sesion("PROVEEDOR");
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([personas[0]] as never);
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([
      { Id: 11n, Estado: "BLOQUEADO", PersonaClienteId: 7n },
    ] as never);

    const body = await (await listar("http://localhost:3000/api/clientes?Id=7")).json();

    expect(body.data[0].VinculoPuntoX).toEqual({ id: 11, estado: "BLOQUEADO" });
  });

  it("sin clientes en la página no consulta los vínculos", async () => {
    sesion("PROVEEDOR");
    vi.mocked(prisma.persona.count).mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);

    await listar();

    expect(prisma.vinculoComercial.findMany).not.toHaveBeenCalled();
  });

  it("una tienda no recibe el campo ni se consultan vínculos", async () => {
    sesion("TIENDA");

    const body = await (await listar()).json();

    expect(prisma.vinculoComercial.findMany).not.toHaveBeenCalled();
    for (const fila of body.data) {
      expect(fila).not.toHaveProperty("VinculoPuntoX");
    }
  });
});
