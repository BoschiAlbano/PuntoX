import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { createError } from "@/lib/errors/types";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    sucursal: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    zonaRepartoLocalidad: { findMany: vi.fn() },
    tenant: { findMany: vi.fn() },
    zonaReparto: { findMany: vi.fn() },
    vinculoComercial: { findMany: vi.fn() },
    seguimientoProveedor: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));

const req = (query = "") => new NextRequest(`http://localhost/api/marketplace/proveedores${query}`);

/** Candidato del primer `findMany` (id, nombre y configuración). */
const candidato = (id: number, fantasia: string | null, razon = `Razón ${id}`) => ({
  Id: BigInt(id),
  Nombre: `Tenant ${id}`,
  Configuraciones: [{ RazonSocial: razon, NombreFantasia: fantasia }],
});

/** Detalle del segundo `findMany` (perfil, logo y localidad). */
const detalle = (id: number) => ({
  Id: BigInt(id),
  Configuraciones: [{ Foto: `https://img/${id}.png`, Localidad: { Descripcion: "Rosario" } }],
  PerfilProveedor: {
    Descripcion: `Desc ${id}`,
    MontoMinimoPedido: "10000.00",
    AceptaContraEntrega: true,
    AceptaAnticipado: false,
    DiasEntregaFueraZona: null,
    PreciosPublicos: "OCULTOS",
    EstadoVerificacion: id === 5 ? "VERIFICADO" : "PENDIENTE",
    DepositoPedidosId: 99n,
  },
});

const zona = (tenant: number, localidades: number[], dias = [2, 5]) => ({
  TenantId: BigInt(tenant),
  Id: BigInt(tenant * 10),
  Nombre: "Centro",
  DiasReparto: dias,
  Localidades: localidades.map((l) => ({ LocalidadId: BigInt(l) })),
});

function configurar(candidatos: ReturnType<typeof candidato>[]) {
  vi.mocked(prisma.tenant.findMany).mockImplementation((async (args: { select: Record<string, unknown> }) =>
    "Nombre" in args.select
      ? candidatos
      : candidatos.map((c) => detalle(Number(c.Id)))) as never);
}

describe("GET /api/marketplace/proveedores (directorio, SPEC-PROV-011)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 70, sucursalId: 0 } as never);
    vi.mocked(assertDentroDelLimite).mockResolvedValue(undefined);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ LocalidadId: 100n } as never);
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([] as never);
    configurar([candidato(5, "Sur"), candidato(6, null, "Beta SRL")]);
  });

  it("pide marketplace:get y tipo TIENDA", async () => {
    await GET(req());

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
  });

  it("un proveedor recibe 403 y no consulta nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para tiendas"));

    const res = await GET(req());

    expect(res.status).toBe(403);
    expect(prisma.tenant.findMany).not.toHaveBeenCalled();
    expect(assertDentroDelLimite).not.toHaveBeenCalled();
  });

  it("R1: el where es el del directorio con la tienda de la sesión, aplicado antes de paginar", async () => {
    await GET(req("?page=2&limit=1"));

    const where = vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where as { AND: unknown[] };
    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]).not.toHaveProperty("take");
    expect(where.AND[0]).toMatchObject({
      Id: { not: 7n },
      Tipo: "PROVEEDOR",
      EstaActivo: true,
      EstaEliminado: false,
      PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
      VinculosComoProveedor: { none: { TiendaTenantId: 7n, Estado: "BLOQUEADO" } },
    });
  });

  it("el comercio sale de la sesión, no de la consulta", async () => {
    await GET(req("?tenantId=999&TiendaTenantId=999"));

    const where = vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where as { AND: [{ Id: { not: bigint } }] };
    expect(where.AND[0].Id).toEqual({ not: 7n });
  });

  it("devuelve el DTO cerrado, con paginación, zona disponible y sin aviso", async () => {
    const res = await GET(req());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.pagination).toEqual({ total: 2, page: 1, limit: 24, totalPages: 1 });
    expect(body.zonaDisponible).toBe(true);
    expect(body.aviso).toBeNull();
    expect(Object.keys(body.data[0]).sort()).toEqual([
      "descripcion",
      "diasEntregaFueraZona",
      "diasReparto",
      "estadoVinculo",
      "id",
      "localidad",
      "logo",
      "montoMinimo",
      "nombre",
      "repartoEnTuZona",
      "seguimiento",
      "verificado",
    ]);
    expect(body.data[0]).toMatchObject({
      id: 6,
      nombre: "Beta SRL",
      logo: "https://img/6.png",
      localidad: "Rosario",
      montoMinimo: 10000,
      estadoVinculo: null,
      verificado: false,
    });
    expect(JSON.stringify(body)).not.toContain("DepositoPedidosId");
  });

  it("PROV-012: dice si la tienda sigue a cada uno, con una sola consulta por página", async () => {
    vi.mocked(prisma.seguimientoProveedor.findMany).mockResolvedValueOnce([
      { ProveedorTenantId: 5n, Silenciado: true, TiposSilenciados: ["AVISO"] },
    ] as never);

    const { data } = await (await GET(req())).json();

    const de = (id: number) => data.find((d: { id: number }) => d.id === id).seguimiento;
    expect(de(5)).toEqual({ silenciado: true, tiposSilenciados: ["AVISO"] });
    expect(de(6)).toBeNull();
    expect(prisma.seguimientoProveedor.findMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.seguimientoProveedor.findMany).mock.calls[0][0]?.where).toMatchObject({
      TiendaTenantId: 7n,
    });
  });

  it("D9: primero los que reparten en la zona de la tienda y después por nombre", async () => {
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([{ TenantId: 5n }] as never);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([zona(5, [100])] as never);

    const body = await (await GET(req())).json();

    expect(body.data.map((d: { id: number }) => d.id)).toEqual([5, 6]);
    expect(body.data[0]).toMatchObject({ repartoEnTuZona: true, diasReparto: "martes y viernes" });
    expect(body.data[1]).toMatchObject({ repartoEnTuZona: false, diasReparto: null });
    expect(JSON.stringify(body)).not.toContain("Centro");
  });

  it("pagina después de ordenar y trae el detalle solo de la página", async () => {
    const body = await (await GET(req("?page=2&limit=1"))).json();

    expect(body.pagination).toEqual({ total: 2, page: 2, limit: 1, totalPages: 2 });
    expect(body.data.map((d: { id: number }) => d.id)).toEqual([5]);
    const dondeDetalle = vi.mocked(prisma.tenant.findMany).mock.calls[1][0]?.where as { AND: [unknown, { Id: { in: bigint[] } }] };
    expect(dondeDetalle.AND[1]).toEqual({ Id: { in: [5n] } });
  });

  it("orden estable: pide los candidatos por Id y los empates de nombre salen siempre igual, sin repetir ni omitir al paginar", async () => {
    configurar([candidato(5, "Mismo"), candidato(6, "Mismo"), candidato(7, "Mismo"), candidato(8, "Mismo"), candidato(9, "Zeta")]);

    const ids = async (query: string) =>
      ((await (await GET(req(query))).json()).data as { id: number }[]).map((d) => d.id);
    const todo = await ids("?limit=100");
    const pagina1 = await ids("?page=1&limit=2");
    const pagina2 = await ids("?page=2&limit=2");
    const pagina3 = await ids("?page=3&limit=2");

    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]).toMatchObject({ orderBy: { Id: "asc" } });
    expect(todo).toEqual([5, 6, 7, 8, 9]);
    expect(await ids("?limit=100")).toEqual(todo);
    expect([...pagina1, ...pagina2, ...pagina3]).toEqual(todo);
  });

  it("soloMiZona filtra en SQL por los proveedores que cubren la localidad", async () => {
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([{ TenantId: 5n }] as never);

    await GET(req("?soloMiZona=true"));

    const where = vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where as { AND: unknown[] };
    expect(where.AND).toContainEqual({ Id: { in: [5n] } });
    expect(prisma.zonaRepartoLocalidad.findMany).toHaveBeenCalledWith({
      where: { LocalidadId: 100n, Zona: { is: { EstaEliminado: false } } },
      select: { TenantId: true },
    });
  });

  it("F4: sin localidad, soloMiZona no filtra y avisa cómo cargarla", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ LocalidadId: null } as never);

    const body = await (await GET(req("?soloMiZona=true"))).json();

    expect(body.zonaDisponible).toBe(false);
    expect(body.aviso).toMatch(/localidad/i);
    expect(body.pagination.total).toBe(2);
    expect(prisma.zonaRepartoLocalidad.findMany).not.toHaveBeenCalled();
    const where = vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where as { AND: unknown[] };
    expect(where.AND).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ repartoEnTuZona: null });
  });

  it("F4: sin localidad y sin pedir zona, no hay aviso pero tampoco zona", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);

    const body = await (await GET(req())).json();

    expect(body.zonaDisponible).toBe(false);
    expect(body.aviso).toBeNull();
  });

  it("sucursalId 0 usa la localidad del comercio y no consulta la sucursal", async () => {
    await GET(req());

    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
    expect(prisma.zonaRepartoLocalidad.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ LocalidadId: 100n }) }),
    );
  });

  it("con sucursal activa usa su localidad (de la tienda de la sesión)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 70, sucursalId: 3 } as never);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ LocalidadId: 555n } as never);

    await GET(req());

    expect(prisma.sucursal.findFirst).toHaveBeenCalledWith({
      where: { Id: 3n, TenantId: 7n, EstaEliminado: false },
      select: { LocalidadId: true },
    });
    expect(prisma.zonaRepartoLocalidad.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ LocalidadId: 555n }) }),
    );
  });

  it("filtra por texto y por categoría en SQL", async () => {
    await GET(req("?q=sur&categoriaId=4"));

    const where = vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where as { AND: unknown[] };
    expect(where.AND).toHaveLength(3);
    expect(JSON.stringify(where.AND[1], (_k, v) => (typeof v === "bigint" ? Number(v) : v))).toContain('"contains":"sur"');
    expect(where.AND[2]).toEqual({
      Publicaciones: {
        some: {
          EstaEliminado: false,
          Visibilidad: "PUBLICA",
          Articulo: {
            is: {
              EstaEliminado: false,
              Rubro: {
                is: {
                  EstaEliminado: false,
                  CategoriaMarketplace: {
                    some: { CategoriaMarketplaceId: 4n, Categoria: { is: { EstaEliminado: false } } },
                  },
                },
              },
            },
          },
        },
      },
    });
  });

  it.each(["?q=a", "?limit=101", "?limit=0", "?page=0", "?categoriaId=abc", "?soloMiZona=si"])(
    "la consulta %s es inválida (400) y no lee nada",
    async (query) => {
      const res = await GET(req(query));

      expect(res.status).toBe(400);
      expect(prisma.tenant.findMany).not.toHaveBeenCalled();
    },
  );

  it("acepta limit 100 y marca el estado del vínculo con la tienda", async () => {
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([
      { ProveedorTenantId: 5n, Estado: "PENDIENTE" },
    ] as never);

    const res = await GET(req("?limit=100"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.pagination.limit).toBe(100);
    expect(body.data.find((d: { id: number }) => d.id === 5).estadoVinculo).toBe("PENDIENTE");
    expect(prisma.vinculoComercial.findMany).toHaveBeenCalledWith({
      where: { TiendaTenantId: 7n, ProveedorTenantId: { in: expect.any(Array) } },
      select: { ProveedorTenantId: true, Estado: true },
    });
  });

  it("sin resultados devuelve la lista vacía sin consultar el detalle", async () => {
    configurar([]);

    const body = await (await GET(req())).json();

    expect(body.data).toEqual([]);
    expect(body.pagination.total).toBe(0);
    expect(prisma.tenant.findMany).toHaveBeenCalledTimes(1);
  });

  it("A4: aplica la clave compartida de exploración por usuario", async () => {
    await GET(req());

    expect(assertDentroDelLimite).toHaveBeenCalledWith(
      LIMITES_API.exploracionMarketplace,
      "70",
      expect.any(String),
    );
    expect(LIMITES_API.exploracionMarketplace).toMatchObject({ limite: 120, ventanaSeg: 60 });
  });

  it("A4: pasado el límite responde 429 con Retry-After y no lee el directorio", async () => {
    vi.mocked(assertDentroDelLimite).mockRejectedValue(
      createError.tooManyRequests("Demasiadas consultas al Marketplace. Probá de nuevo en 30 segundos.", 30),
    );

    const res = await GET(req());

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(prisma.tenant.findMany).not.toHaveBeenCalled();
  });
});
