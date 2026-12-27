/**
 * Planes SaaS: los límites llegan como campos validados (Limites) y se
 * guardan como JSON. Antes eran texto libre y un error de tipeo dejaba el
 * plan sin ningún límite.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { parsePlanFeatures } from "@/lib/planes/features";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    planSaaS: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tenant: { count: vi.fn() },
  },
}));

const LIMITES_BASICO = { maxSucursales: 1, maxUsuarios: 3, maxArticulos: 1000, incluyeAFIP: true };

const pedido = (method: string, body: unknown) =>
  new NextRequest("http://localhost/api/admin/planes", { method, body: JSON.stringify(body) });

const filaPlan = (caracteristicas: string | null) => ({
  Id: 2n,
  Nombre: "Plan Básico",
  Descripcion: null,
  CostoMensual: 25000,
  Caracteristicas: caracteristicas,
  LimiteComunicadosDiarios: 7,
  _count: { Tenants: 1 },
});

describe("/api/admin/planes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true } as any);
  });

  it("GET devuelve los límites ya parseados", async () => {
    vi.mocked(prisma.planSaaS.findMany).mockResolvedValue([
      filaPlan(JSON.stringify(LIMITES_BASICO)),
    ] as any);
    vi.mocked(prisma.planSaaS.count).mockResolvedValue(1);
    const data = await (await GET(new NextRequest("http://localhost/api/admin/planes"))).json();
    expect(data.data[0].Limites).toEqual(LIMITES_BASICO);
    expect(data.data[0]).not.toHaveProperty("Caracteristicas");
  });

  it("POST guarda los límites como JSON que parsePlanFeatures entiende", async () => {
    vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.planSaaS.create).mockImplementation(
      (async ({ data }: any) => ({ Id: 5n, ...data })) as any,
    );
    const limitesPro = { maxSucursales: null, maxUsuarios: null, maxArticulos: null, incluyeAFIP: true };
    const res = await POST(
      pedido("POST", { Nombre: "Plan Pro", CostoMensual: 60000, Limites: limitesPro }),
    );
    expect(res.status).toBe(200);
    const guardado = vi.mocked(prisma.planSaaS.create).mock.calls[0][0].data.Caracteristicas;
    expect(parsePlanFeatures(guardado as string)).toEqual(limitesPro);
    expect((await res.json()).Limites).toEqual(limitesPro);
  });

  it.each([
    ["límite en 0", { ...LIMITES_BASICO, maxUsuarios: 0 }],
    ["límite decimal", { ...LIMITES_BASICO, maxArticulos: 10.5 }],
    ["límite como texto", { ...LIMITES_BASICO, maxSucursales: "3" }],
    ["sin incluyeAFIP", { maxSucursales: 1, maxUsuarios: 3, maxArticulos: 100 }],
  ])("POST rechaza %s sin guardar nada", async (_caso, limites) => {
    const res = await POST(pedido("POST", { Nombre: "X", CostoMensual: 1, Limites: limites }));
    expect(res.status).toBe(400);
    expect(prisma.planSaaS.create).not.toHaveBeenCalled();
  });

  it("POST rechaza un plan sin límites (antes quedaba ilimitado)", async () => {
    const res = await POST(pedido("POST", { Nombre: "X", CostoMensual: 1 }));
    expect(res.status).toBe(400);
  });

  it("PATCH actualiza solo los límites si es lo único que llega", async () => {
    vi.mocked(prisma.planSaaS.update).mockResolvedValue(
      filaPlan(JSON.stringify({ ...LIMITES_BASICO, maxUsuarios: 5 })) as any,
    );
    const res = await PATCH(pedido("PATCH", { Id: 2, Limites: { ...LIMITES_BASICO, maxUsuarios: 5 } }));
    expect(res.status).toBe(200);
    const data = vi.mocked(prisma.planSaaS.update).mock.calls[0][0].data;
    expect(Object.keys(data)).toEqual(["Caracteristicas"]);
    expect(parsePlanFeatures(data.Caracteristicas as string).maxUsuarios).toBe(5);
  });

  it("solo el superadmin puede crear planes", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await POST(pedido("POST", { Nombre: "X", CostoMensual: 1, Limites: LIMITES_BASICO }));
    expect(res.status).toBe(403);
  });

  describe("comunicados por día", () => {
    const crear = (extra: object) =>
      POST(pedido("POST", { Nombre: "X", CostoMensual: 1, Limites: LIMITES_BASICO, ...extra }));

    beforeEach(() => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.planSaaS.create).mockImplementation(
        (async ({ data }: any) => ({ Id: 5n, ...data })) as any,
      );
      vi.mocked(prisma.planSaaS.update).mockResolvedValue(
        filaPlan(JSON.stringify(LIMITES_BASICO)) as any,
      );
    });

    it("GET lo pide a la base y lo devuelve fuera de Limites", async () => {
      vi.mocked(prisma.planSaaS.findMany).mockResolvedValue([
        filaPlan(JSON.stringify(LIMITES_BASICO)),
      ] as any);
      vi.mocked(prisma.planSaaS.count).mockResolvedValue(1);
      const data = await (await GET(new NextRequest("http://localhost/api/admin/planes"))).json();
      expect(data.data[0].LimiteComunicadosDiarios).toBe(7);
      expect(data.data[0].Limites).toEqual(LIMITES_BASICO);
      expect(vi.mocked(prisma.planSaaS.findMany).mock.calls[0][0]?.select).toHaveProperty(
        "LimiteComunicadosDiarios",
        true,
      );
    });

    it.each([
      ["3 si no viene", {}, 3],
      ["0", { LimiteComunicadosDiarios: 0 }, 0],
      ["50", { LimiteComunicadosDiarios: 50 }, 50],
    ])("POST guarda %s", async (_caso, extra, esperado) => {
      const res = await crear(extra);
      expect(res.status).toBe(200);
      expect((await res.json()).LimiteComunicadosDiarios).toBe(esperado);
      const { data } = vi.mocked(prisma.planSaaS.create).mock.calls[0][0];
      expect(data.LimiteComunicadosDiarios).toBe(esperado);
      expect(data.Caracteristicas).not.toContain("omunicados");
    });

    it.each([-1, 51, 2.5, "3", null])("POST y PATCH rechazan %s", async (valor) => {
      expect((await crear({ LimiteComunicadosDiarios: valor })).status).toBe(400);
      const res = await PATCH(pedido("PATCH", { Id: 2, LimiteComunicadosDiarios: valor }));
      expect(res.status).toBe(400);
      expect(prisma.planSaaS.create).not.toHaveBeenCalled();
      expect(prisma.planSaaS.update).not.toHaveBeenCalled();
    });

    it("PATCH lo cambia si viene (también a 0) y no lo toca si no viene", async () => {
      await PATCH(pedido("PATCH", { Id: 2, LimiteComunicadosDiarios: 0 }));
      expect(vi.mocked(prisma.planSaaS.update).mock.calls[0][0].data).toEqual({
        LimiteComunicadosDiarios: 0,
      });
      await PATCH(pedido("PATCH", { Id: 2, CostoMensual: 5 }));
      expect(vi.mocked(prisma.planSaaS.update).mock.calls[1][0].data).toEqual({ CostoMensual: 5 });
    });
  });

  describe("tipo de comercio del plan", () => {
    it("GET devuelve TipoComercio (null = para los dos)", async () => {
      vi.mocked(prisma.planSaaS.findMany).mockResolvedValue([
        { ...filaPlan(JSON.stringify(LIMITES_BASICO)), TipoComercio: "PROVEEDOR" },
        { ...filaPlan(JSON.stringify(LIMITES_BASICO)), Id: 3n, TipoComercio: null },
      ] as any);
      vi.mocked(prisma.planSaaS.count).mockResolvedValue(2);
      const data = await (await GET(new NextRequest("http://localhost/api/admin/planes"))).json();
      expect(data.data.map((p: any) => p.TipoComercio)).toEqual(["PROVEEDOR", null]);
    });

    it("GET ?tipo= devuelve los del tipo o sin tipo, en el where del listado y del total", async () => {
      vi.mocked(prisma.planSaaS.findMany).mockResolvedValue([] as any);
      vi.mocked(prisma.planSaaS.count).mockResolvedValue(0);
      const res = await GET(new NextRequest("http://localhost/api/admin/planes?tipo=TIENDA"));
      expect(res.status).toBe(200);
      const where = {
        AND: [{ OR: [{ TipoComercio: "TIENDA" }, { TipoComercio: null }] }],
      };
      expect(vi.mocked(prisma.planSaaS.findMany).mock.calls[0][0]?.where).toEqual(where);
      expect(vi.mocked(prisma.planSaaS.count).mock.calls[0][0]).toEqual({ where });
    });

    it("GET ?tipo= inválido responde 400", async () => {
      const res = await GET(new NextRequest("http://localhost/api/admin/planes?tipo=OTRO"));
      expect(res.status).toBe(400);
      expect(prisma.planSaaS.findMany).not.toHaveBeenCalled();
    });

    it("POST guarda el tipo; sin tipo queda en null (para los dos)", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.planSaaS.create).mockImplementation(
        (async ({ data }: any) => ({ Id: 5n, ...data })) as any,
      );
      const res = await POST(
        pedido("POST", { Nombre: "Plan Proveedor", CostoMensual: 1, Limites: LIMITES_BASICO, TipoComercio: "PROVEEDOR" }),
      );
      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.planSaaS.create).mock.calls[0][0].data.TipoComercio).toBe("PROVEEDOR");
      expect((await res.json()).TipoComercio).toBe("PROVEEDOR");

      await POST(pedido("POST", { Nombre: "Otro", CostoMensual: 1, Limites: LIMITES_BASICO }));
      expect(vi.mocked(prisma.planSaaS.create).mock.calls[1][0].data.TipoComercio).toBeNull();
    });

    it("POST rechaza un tipo desconocido", async () => {
      const res = await POST(
        pedido("POST", { Nombre: "X", CostoMensual: 1, Limites: LIMITES_BASICO, TipoComercio: "OTRO" }),
      );
      expect(res.status).toBe(400);
      expect(prisma.planSaaS.create).not.toHaveBeenCalled();
    });

    it("PATCH cambia el tipo (null lo deja para los dos) y sin el campo no lo toca", async () => {
      vi.mocked(prisma.tenant.count).mockResolvedValue(0);
      vi.mocked(prisma.planSaaS.update).mockResolvedValue(filaPlan(JSON.stringify(LIMITES_BASICO)) as any);
      await PATCH(pedido("PATCH", { Id: 2, TipoComercio: "PROVEEDOR" }));
      expect(vi.mocked(prisma.planSaaS.update).mock.calls[0][0].data).toEqual({ TipoComercio: "PROVEEDOR" });
      await PATCH(pedido("PATCH", { Id: 2, TipoComercio: null }));
      expect(vi.mocked(prisma.planSaaS.update).mock.calls[1][0].data).toEqual({ TipoComercio: null });
      await PATCH(pedido("PATCH", { Id: 2, CostoMensual: 5 }));
      expect(vi.mocked(prisma.planSaaS.update).mock.calls[2][0].data).not.toHaveProperty("TipoComercio");
    });
    it("PATCH responde 409 si el plan lo usan comercios del otro tipo y no lo cambia", async () => {
      vi.mocked(prisma.tenant.count).mockResolvedValue(3);
      const res = await PATCH(pedido("PATCH", { Id: 2, TipoComercio: "PROVEEDOR" }));
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toBe(
        "Este plan lo usan tiendas: no se puede marcar solo para proveedores",
      );
      expect(vi.mocked(prisma.tenant.count).mock.calls[0][0]).toEqual({
        where: { PlanId: 2n, Tipo: "TIENDA" },
      });
      expect(prisma.planSaaS.update).not.toHaveBeenCalled();

      const res2 = await PATCH(pedido("PATCH", { Id: 2, TipoComercio: "TIENDA" }));
      expect(res2.status).toBe(409);
      expect((await res2.json()).error.message).toBe(
        "Este plan lo usan proveedores: no se puede marcar solo para tiendas",
      );
      expect(vi.mocked(prisma.tenant.count).mock.calls[1][0]).toEqual({
        where: { PlanId: 2n, Tipo: "PROVEEDOR" },
      });
    });

    it("PATCH a 'para los dos' no consulta los comercios", async () => {
      vi.mocked(prisma.planSaaS.update).mockResolvedValue(filaPlan(JSON.stringify(LIMITES_BASICO)) as any);
      const res = await PATCH(pedido("PATCH", { Id: 2, TipoComercio: null }));
      expect(res.status).toBe(200);
      expect(prisma.tenant.count).not.toHaveBeenCalled();
    });
  });
});
