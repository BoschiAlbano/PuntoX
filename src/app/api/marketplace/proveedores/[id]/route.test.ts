import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { proveedoresVisibles } from "@/lib/marketplace/catalogo";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import prisma from "@/DB/prisma";
import { fechaParaPedido } from "@/lib/reparto/contexto";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    vinculoComercial: { findFirst: vi.fn() },
    tenant: { findFirst: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    perfilProveedor: { findUnique: vi.fn() },
    zonaReparto: { findMany: vi.fn() },
    seguimientoProveedor: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ perfilPublicoProveedor: vi.fn() }));
vi.mock("@/lib/marketplace/catalogo", () => ({ proveedoresVisibles: vi.fn() }));
vi.mock("@/lib/reparto/contexto", () => ({ fechaParaPedido: vi.fn() }));

const req = () => new NextRequest("http://localhost/api/marketplace/proveedores/5");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const visible = (sobre: Record<string, unknown> = {}) => ({
  proveedorTenantId: 5,
  nombre: "Distribuidora Sur",
  perfil: {
    tenantId: 5,
    razonSocial: "Sur SRL",
    nombreFantasia: "Distribuidora Sur",
    logo: "https://img/logo.png",
    localidad: "Rosario",
    descripcion: "Mayorista de almacén",
  },
  estadoVinculo: "APROBADO",
  motivoEstado: null,
  disponible: true,
  depositoId: 11,
  lista: { Id: 2, Nombre: "Mayorista" },
  ...sobre,
});

const PERFIL_DB = {
  MontoMinimoPedido: "15000.00",
  AceptaContraEntrega: true,
  AceptaAnticipado: false,
  DiasEntregaFueraZona: 3,
  PreciosPublicos: "OCULTOS",
  DepositoPedidosId: 99n,
};

/** Lo que devuelve `fechaParaPedido` para un proveedor sin zonas (R6). */
const RESULTADO_SIN_ZONAS = {
  fecha: null,
  zonaId: null,
  zonaNombre: null,
  tipo: "SIN_ZONAS",
  corte: null,
  diasReparto: null,
  antesDelCorte: false,
};

describe("GET /api/marketplace/proveedores/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, sucursalId: 0 } as never);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ LocalidadId: 100n } as never);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(PERFIL_DB as never);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    vi.mocked(perfilPublicoProveedor).mockResolvedValue(null);
    vi.mocked(proveedoresVisibles).mockResolvedValue([
      visible(),
      visible({ proveedorTenantId: 6, nombre: "Otro" }),
    ] as never);
    vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue({
      PersonaClienteId: 9n,
      SucursalEntregaId: 4n,
    } as never);
    vi.mocked(fechaParaPedido).mockResolvedValue(RESULTADO_SIN_ZONAS as never);
  });

  it("pide marketplace:get y tipo TIENDA, y busca entre los proveedores de la tienda de la sesión", async () => {
    await GET(req(), ctx("5"));

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    expect(proveedoresVisibles).toHaveBeenCalledWith(prisma, 7);
  });

  it("verificado: true solo con EstadoVerificacion VERIFICADO (PROV-011 1.4.0)", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ...PERFIL_DB, EstadoVerificacion: "VERIFICADO" } as never);
    expect((await (await GET(req(), ctx("5"))).json()).verificado).toBe(true);
  });

  it("devuelve la página del proveedor con su perfil y estado del vínculo", async () => {
    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      nombre: "Distribuidora Sur",
      perfil: {
        logo: "https://img/logo.png",
        razonSocial: "Sur SRL",
        nombreFantasia: "Distribuidora Sur",
        localidad: "Rosario",
        descripcion: "Mayorista de almacén",
      },
      estadoVinculo: "APROBADO",
      motivoEstado: null,
      disponible: true,
      repartoEnTuZona: null,
      relacion: "CLIENTE",
      verificado: false,
      seguimiento: null,
      condiciones: {
        montoMinimo: 15000,
        aceptaContraEntrega: true,
        aceptaAnticipado: false,
        diasEntregaFueraZona: 3,
        zonaDisponible: true,
        repartoEnTuZona: false,
        diasReparto: null,
        preciosPublicos: "OCULTOS",
      },
    });
  });

  it.each([
    ["cliente", true],
    ["no cliente", false],
  ])("PROV-012: %s que lo sigue ve sus preferencias", async (_n, esCliente) => {
    if (!esCliente) {
      vi.mocked(proveedoresVisibles).mockResolvedValue([]);
      vi.mocked(prisma.tenant.findFirst).mockResolvedValue({ Id: 5n } as never);
      vi.mocked(perfilPublicoProveedor).mockResolvedValue(visible().perfil as never);
    }
    vi.mocked(prisma.seguimientoProveedor.findMany).mockResolvedValueOnce([
      { ProveedorTenantId: 5n, Silenciado: false, TiposSilenciados: ["PROMOCION"] },
    ] as never);

    const body = await (await GET(req(), ctx("5"))).json();

    expect(body.relacion).toBe(esCliente ? "CLIENTE" : "NO_CLIENTE");
    expect(body.seguimiento).toEqual({ silenciado: false, tiposSilenciados: ["PROMOCION"] });
  });

  it("no filtra el depósito de pedidos ni la lista de precios", async () => {
    const res = await GET(req(), ctx("5"));
    const texto = JSON.stringify(await res.json());

    expect(texto).not.toContain("depositoId");
    expect(texto).not.toContain("lista");
    expect(texto).not.toContain("Mayorista\"");
    expect(texto).not.toContain("tenantId");
  });

  it("un proveedor suspendido o no disponible se ve, marcado como tal", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([
      visible({ estadoVinculo: "SUSPENDIDO", motivoEstado: "Deuda vencida", disponible: false }),
    ] as never);

    const res = await GET(req(), ctx("5"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      estadoVinculo: "SUSPENDIDO",
      motivoEstado: "Deuda vencida",
      disponible: false,
    });
  });

  it("sin perfil público devuelve perfil null", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([visible({ perfil: null })] as never);

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(200);
    expect((await res.json()).perfil).toBeNull();
  });

  it("sin vínculo visible con ese proveedor responde 404", async () => {
    const res = await GET(req(), ctx("99"));

    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toBe("No encontramos a este proveedor");
  });

  it("sin ningún proveedor visible responde 404", async () => {
    vi.mocked(proveedoresVisibles).mockResolvedValue([]);

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(404);
  });

  it.each(["abc", "0", "-3", "1.5", "5abc", "", "99999999999999999999"])(
    "el id %j responde 404 sin consultar los vínculos",
    async (id) => {
      const res = await GET(req(), ctx(id));

      expect(res.status).toBe(404);
      expect(proveedoresVisibles).not.toHaveBeenCalled();
    },
  );

  it("un proveedor recibe 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const res = await GET(req(), ctx("5"));

    expect(res.status).toBe(403);
    expect(proveedoresVisibles).not.toHaveBeenCalled();
  });

  describe("reparto en tu zona (SPEC-PROV-007 D14, R7)", () => {
    it("con zona, los días de reparto y el corte, con la sucursal de entrega del vínculo", async () => {
      vi.mocked(fechaParaPedido).mockResolvedValue({
        fecha: "2026-12-11",
        zonaId: 7,
        zonaNombre: "Centro",
        tipo: "ZONA",
        corte: "18:00",
        diasReparto: [2, 5],
        antesDelCorte: true,
      } as never);

      const res = await GET(req(), ctx("5"));
      const body = await res.json();

      expect(body.repartoEnTuZona).toBe("Reparte en tu zona: martes y viernes · Corte 18 h");
      expect(prisma.vinculoComercial.findFirst).toHaveBeenCalledWith({
        where: { ProveedorTenantId: 5n, TiendaTenantId: 7n },
        select: { PersonaClienteId: true, SucursalEntregaId: true, Estado: true },
      });
      expect(fechaParaPedido).toHaveBeenCalledWith(prisma, {
        proveedorTenantId: 5,
        sucursalEntregaId: 4n,
        personaClienteId: 9n,
        formaEntrega: "REPARTO",
      });
      // R7: la tienda no ve ni las zonas ni la configuración, solo el texto
      const texto = JSON.stringify(body);
      expect(texto).not.toContain("Centro");
      expect(texto).not.toContain("DepositoPedidosId");
      expect(texto).not.toContain("18:00");
    });

    it("sin corte, solo los días", async () => {
      vi.mocked(fechaParaPedido).mockResolvedValue({
        ...RESULTADO_SIN_ZONAS,
        tipo: "ZONA",
        zonaId: 7,
        diasReparto: [1, 3, 5],
      } as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBe("Reparte en tu zona: lunes, miércoles y viernes");
    });

    it("fuera de las zonas del proveedor", async () => {
      vi.mocked(fechaParaPedido).mockResolvedValue({ ...RESULTADO_SIN_ZONAS, tipo: "SIN_FECHA" } as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBe("Tu localidad está fuera de sus zonas de reparto");
    });

    it("R6: un proveedor sin zonas no dice nada", async () => {
      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBeNull();
    });

    it("una tienda sin cliente en ese proveedor (sin vínculo) no calcula nada", async () => {
      vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue(null);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBeNull();
      expect(fechaParaPedido).not.toHaveBeenCalled();
    });

    it("un vínculo todavía sin cliente tampoco", async () => {
      vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue({
        PersonaClienteId: null,
        SucursalEntregaId: 4n,
      } as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBeNull();
      expect(fechaParaPedido).not.toHaveBeenCalled();
    });
  });

  describe("quien no es cliente (SPEC-PROV-011: R1, D11, F2, F4)", () => {
    beforeEach(() => {
      vi.mocked(proveedoresVisibles).mockResolvedValue([]);
      vi.mocked(prisma.tenant.findFirst).mockResolvedValue({ Id: 5n } as never);
      vi.mocked(perfilPublicoProveedor).mockResolvedValue({
        tenantId: 5,
        razonSocial: "Sur SRL",
        nombreFantasia: "Distribuidora Sur",
        logo: "https://img/logo.png",
        localidad: "Rosario",
        descripcion: "Mayorista de almacén",
      });
      vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue(null);
    });

    it("un proveedor del directorio se ve como NO_CLIENTE con sus condiciones", async () => {
      const res = await GET(req(), ctx("5"));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        id: 5,
        nombre: "Distribuidora Sur",
        perfil: {
          logo: "https://img/logo.png",
          razonSocial: "Sur SRL",
          nombreFantasia: "Distribuidora Sur",
          localidad: "Rosario",
          descripcion: "Mayorista de almacén",
        },
        estadoVinculo: null,
        motivoEstado: null,
        disponible: false,
        repartoEnTuZona: null,
        relacion: "NO_CLIENTE",
        verificado: false,
        seguimiento: null,
        condiciones: {
          montoMinimo: 15000,
          aceptaContraEntrega: true,
          aceptaAnticipado: false,
          diasEntregaFueraZona: 3,
          zonaDisponible: true,
          repartoEnTuZona: false,
          diasReparto: null,
          preciosPublicos: "OCULTOS",
        },
      });
      expect(fechaParaPedido).not.toHaveBeenCalled();
    });

    it("R1: filtra con la regla del directorio, con la tienda de la sesión", async () => {
      await GET(req(), ctx("5"));

      const where = vi.mocked(prisma.tenant.findFirst).mock.calls[0][0]?.where as { AND: unknown[] };
      expect(where.AND[0]).toEqual({ Id: 5n });
      expect(where.AND[1]).toMatchObject({
        Id: { not: 7n },
        Tipo: "PROVEEDOR",
        PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
        VinculosComoProveedor: { none: { TiendaTenantId: 7n, Estado: "BLOQUEADO" } },
      });
    });

    it("no visible por R1 (sin verificar, sin la opción, vencido, bloqueó) responde 404 sin revelar nada", async () => {
      vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);

      const res = await GET(req(), ctx("5"));

      expect(res.status).toBe(404);
      expect((await res.json()).error.message).toBe("No encontramos a este proveedor");
      expect(perfilPublicoProveedor).not.toHaveBeenCalled();
    });

    it("dos proveedores: el visible se ve y el no visible da 404", async () => {
      vi.mocked(prisma.tenant.findFirst).mockImplementation((async (args: {
        where: { AND: [{ Id: bigint }] };
      }) => (args.where.AND[0].Id === 5n ? { Id: 5n } : null)) as never);

      expect((await GET(req(), ctx("5"))).status).toBe(200);
      expect((await GET(req(), ctx("6"))).status).toBe(404);
    });

    it("dos tiendas: la misma página es CLIENTE para una y NO_CLIENTE para la otra", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, sucursalId: 0 } as never);
      vi.mocked(proveedoresVisibles).mockImplementation((async (_db: unknown, tienda: number) =>
        tienda === 7 ? [visible()] : []) as never);

      const cliente = await (await GET(req(), ctx("5"))).json();
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 8, sucursalId: 0 } as never);
      const noCliente = await (await GET(req(), ctx("5"))).json();

      expect(cliente.relacion).toBe("CLIENTE");
      expect(noCliente.relacion).toBe("NO_CLIENTE");
    });

    it("un vínculo pendiente se informa como estado", async () => {
      vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue({
        PersonaClienteId: null,
        SucursalEntregaId: 4n,
        Estado: "PENDIENTE",
      } as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.estadoVinculo).toBe("PENDIENTE");
    });

    it("reparte en tu zona, sin pasar por fechaParaPedido", async () => {
      vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([
        { Id: 1n, Nombre: "Centro", DiasReparto: [2, 5], Localidades: [{ LocalidadId: 100n }] },
      ] as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBe("Reparte en tu zona: martes y viernes");
      expect(body.condiciones).toMatchObject({ repartoEnTuZona: true, diasReparto: "martes y viernes" });
      expect(fechaParaPedido).not.toHaveBeenCalled();
      expect(JSON.stringify(body)).not.toContain("Centro");
    });

    it("con zonas pero fuera de ellas", async () => {
      vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([
        { Id: 1n, Nombre: "Norte", DiasReparto: [2], Localidades: [{ LocalidadId: 555n }] },
      ] as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.repartoEnTuZona).toBe("Tu localidad está fuera de sus zonas de reparto");
    });

    it("F4: sin localidad la zona no está disponible", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ LocalidadId: null } as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.condiciones).toMatchObject({ zonaDisponible: false, repartoEnTuZona: null });
      expect(body.repartoEnTuZona).toBeNull();
    });

    it("usa la localidad de la sucursal activa si la tiene", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, sucursalId: 3 } as never);
      vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ LocalidadId: 555n } as never);
      vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([
        { Id: 1n, Nombre: "Norte", DiasReparto: [3], Localidades: [{ LocalidadId: 555n }] },
      ] as never);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.condiciones.repartoEnTuZona).toBe(true);
      expect(prisma.sucursal.findFirst).toHaveBeenCalledWith({
        where: { Id: 3n, TenantId: 7n, EstaEliminado: false },
        select: { LocalidadId: true },
      });
    });

    it("la respuesta no trae el depósito de pedidos ni listas ni zonas", async () => {
      const texto = JSON.stringify(await (await GET(req(), ctx("5"))).json());

      expect(texto).not.toContain("DepositoPedidosId");
      expect(texto).not.toContain("99");
      expect(Object.keys(JSON.parse(texto).condiciones).sort()).toEqual([
        "aceptaAnticipado",
        "aceptaContraEntrega",
        "diasEntregaFueraZona",
        "diasReparto",
        "montoMinimo",
        "preciosPublicos",
        "repartoEnTuZona",
        "zonaDisponible",
      ]);
    });

    it("sin la fila de perfil las condiciones son null", async () => {
      vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);

      const body = await (await GET(req(), ctx("5"))).json();

      expect(body.condiciones).toBeNull();
    });

    it("un proveedor recibe 403 y no consulta nada", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para tiendas"));

      const res = await GET(req(), ctx("5"));

      expect(res.status).toBe(403);
      expect(prisma.tenant.findFirst).not.toHaveBeenCalled();
    });
  });
});
