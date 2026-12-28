/**
 * Tests de GET/PATCH /api/portal-proveedor/perfil (SPEC-PROV-002 T05).
 * getAuthContext y Prisma se mockean; el servicio y handleError son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const db = {
    perfilProveedor: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    zonaReparto: { count: vi.fn() },
    publicacionArticulo: { findFirst: vi.fn() },
    sucursal: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    pedidoB2B: { count: vi.fn() },
    perfiles: { findMany: vi.fn(), create: vi.fn() },
    permiso: { createMany: vi.fn(), findMany: vi.fn() },
    perfilPermiso: { createMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(db));
  return { default: db };
});

const URL = "http://localhost:3000/api/portal-proveedor/perfil";
const getReq = () => new NextRequest(URL);
const patchReq = (body: unknown) =>
  new NextRequest(URL, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const ctx = (extra: Record<string, unknown> = {}) =>
  ({
    tenantId: 3,
    usuarioId: 8,
    sucursalId: 0,
    user: {},
    permissions: [],
    isSuperAdmin: false,
    isAdministrador: true,
    tipoComercio: "PROVEEDOR",
    ...extra,
  }) as never;

const filaPerfil = {
  Descripcion: "Mayorista",
  DepositoPedidosId: 5n,
  FechaActualizacion: new Date("2026-12-14T12:00:00.000Z"),
  MontoMinimoPedido: "50000.00",
  AceptaContraEntrega: true,
  AceptaAnticipado: false,
  DiasToleranciaDeudaVencida: 3,
  RevisarTodosLosPedidos: false,
  PermiteRetiro: true,
  DiasVigenciaReserva: 3,
  DepositoPedidos: { Nombre: "Casa Central" },
  EstadoVerificacion: "SIN_SOLICITAR",
  ObservacionVerificacion: null,
  MostrarEnDirectorio: false,
  PreciosPublicos: "OCULTOS",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(ctx());
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
    TenantId: 3n,
    DepositoPedidosId: 5n,
  } as never);
  vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
  vi.mocked(prisma.perfilProveedor.update).mockResolvedValue(filaPerfil as never);
  vi.mocked(prisma.perfilProveedor.create).mockResolvedValue(filaPerfil as never);
  vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
  vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue(null);
});

describe("acceso", () => {
  it.each([
    ["GET", () => GET(getReq())],
    ["PATCH", () => PATCH(patchReq({ descripcion: "x" }))],
  ])("%s pide el tipo PROVEEDOR a getAuthContext", async (_m, llamar) => {
    await llamar();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ tipoComercio: "PROVEEDOR" }),
    );
  });

  it.each([
    ["GET", () => GET(getReq())],
    ["PATCH", () => PATCH(patchReq({ descripcion: "x" }))],
  ])("%s: un empleado (ni administrador ni superadmin) recibe 403 y no se toca la base", async (_m, llamar) => {
    vi.mocked(getAuthContext).mockResolvedValue(ctx({ isAdministrador: false }));
    const res = await llamar();
    expect(res.status).toBe(403);
    expect(prisma.perfilProveedor.findUnique).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", () => GET(getReq())],
    ["PATCH", () => PATCH(patchReq({ descripcion: "x" }))],
  ])("%s: una tienda recibe 403 con el mensaje de proveedores", async (_m, llamar) => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para proveedores"),
    );
    const res = await llamar();
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error.message).toBe("Esta función es solo para proveedores");
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("el superadmin del comercio también puede", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(ctx({ isAdministrador: false, isSuperAdmin: true }));
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);
    expect((await GET(getReq())).status).toBe(200);
    expect((await PATCH(patchReq({ descripcion: "x" }))).status).toBe(200);
  });

  it("sin sesión responde 401", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.unauthorized("No autenticado"));
    expect((await GET(getReq())).status).toBe(401);
  });
});

describe("GET /api/portal-proveedor/perfil", () => {
  it("devuelve perfil, datos de Configuracion y sucursales activas, con ids como número", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      RazonSocial: "Distribuidora SA",
      NombreFantasia: "Distri",
      Cuit: "30-12345678-9",
      Foto: "logo.png",
      Direccion: "Calle 1",
      Telefono: "123",
      Celular: "456",
      Email: "a@b.com",
    } as never);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([{ Id: 5n, Nombre: "Casa Central" }] as never);

    const res = await GET(getReq());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.perfil).toMatchObject({ descripcion: "Mayorista", depositoPedidosId: 5 });
    expect(data.comercio).toMatchObject({
      razonSocial: "Distribuidora SA",
      nombreFantasia: "Distri",
      cuit: "30-12345678-9",
      logo: "logo.png",
      direccion: "Calle 1",
      telefono: "123",
      celular: "456",
      email: "a@b.com",
    });
    expect(data.sucursales).toEqual([{ id: 5, nombre: "Casa Central" }]);
  });

  it("lee con el tenantId de la sesión", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);

    await GET(new NextRequest(`${URL}?tenantId=99`));

    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n } }),
    );
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n, EstaEliminado: false } }),
    );
  });
});

describe("PATCH /api/portal-proveedor/perfil", () => {
  it("actualiza solo la descripción (parcial) con el tenantId de la sesión", async () => {
    const res = await PATCH(patchReq({ descripcion: "  Nueva  " }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.perfil).toMatchObject({ descripcion: "Mayorista", depositoPedidosId: 5 });
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n }, data: { Descripcion: "Nueva" } }),
    );
    expect(prisma.sucursal.count).not.toHaveBeenCalled();
  });

  it("actualiza solo el depósito validando que sea una sucursal activa del comercio", async () => {
    const res = await PATCH(patchReq({ depositoPedidosId: 7 }));

    expect(res.status).toBe(200);
    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 7n, TenantId: 3n, EstaEliminado: false, EstaActiva: true },
    });
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { DepositoPedidosId: 7n } }),
    );
  });

  it("descripción vacía: se guarda null", async () => {
    await PATCH(patchReq({ descripcion: "" }));
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { Descripcion: null } }),
    );
  });

  // R6: sucursal desactivada, eliminada, de otro comercio o inexistente: el where no encuentra ninguna
  it.each([
    "desactivada",
    "eliminada",
    "de otro comercio",
    "inexistente",
  ])("R6: un depósito %s da 400 y el perfil no cambia", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(0);

    const res = await PATCH(patchReq({ descripcion: "x", depositoPedidosId: 99 }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toMatch(/sucursal/i);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.create).not.toHaveBeenCalled();
  });

  it("R7: un tenantId en el body se rechaza (strict) y no se escribe", async () => {
    const res = await PATCH(patchReq({ descripcion: "x", tenantId: 99 }));

    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.create).not.toHaveBeenCalled();
  });

  it("body inválido: vacío, sin JSON, descripción larga o depósito no positivo dan 400", async () => {
    for (const body of [{}, "no es json", { descripcion: "a".repeat(1001) }, { depositoPedidosId: 0 }]) {
      const res = await PATCH(patchReq(body));
      expect(res.status).toBe(400);
    }
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("un proveedor viejo sin perfil lo recibe al guardar (con Casa Central si no pide depósito)", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 4n } as never);

    const res = await PATCH(patchReq({ descripcion: "Hola" }));

    expect(res.status).toBe(200);
    expect(prisma.perfilProveedor.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { TenantId: 3n, Descripcion: "Hola", DepositoPedidosId: 4n },
      }),
    );
  });
});

describe("PATCH /api/portal-proveedor/perfil: pedidos (SPEC-PROV-005)", () => {
  it("guarda los campos de pedidos y los devuelve en el perfil", async () => {
    const res = await PATCH(
      patchReq({
        montoMinimoPedido: 50000,
        aceptaContraEntrega: true,
        aceptaAnticipado: false,
        diasToleranciaDeudaVencida: 3,
        revisarTodosLosPedidos: false,
        permiteRetiro: true,
      }),
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: 3n },
        data: {
          MontoMinimoPedido: 50000,
          AceptaContraEntrega: true,
          AceptaAnticipado: false,
          DiasToleranciaDeudaVencida: 3,
          RevisarTodosLosPedidos: false,
          PermiteRetiro: true,
        },
      }),
    );
    expect(data.perfil).toMatchObject({
      montoMinimoPedido: 50000,
      aceptaContraEntrega: true,
      aceptaAnticipado: false,
      diasToleranciaDeudaVencida: 3,
      revisarTodosLosPedidos: false,
      permiteRetiro: true,
    });
    expect(data.perfil).not.toHaveProperty("ultimoNumeroPedido");
  });

  it("SPEC-PROV-006 D11: guarda los días de vigencia de la reserva y los devuelve", async () => {
    vi.mocked(prisma.perfilProveedor.update).mockResolvedValue({ ...filaPerfil, DiasVigenciaReserva: 7 } as never);
    const res = await PATCH(patchReq({ diasVigenciaReserva: 7 }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n }, data: { DiasVigenciaReserva: 7 } }),
    );
    expect(data.perfil.diasVigenciaReserva).toBe(7);
  });

  it("0 días (las reservas no vencen) es un valor válido", async () => {
    vi.mocked(prisma.perfilProveedor.update).mockResolvedValue({ ...filaPerfil, DiasVigenciaReserva: 0 } as never);
    const res = await PATCH(patchReq({ diasVigenciaReserva: 0 }));
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0].data).toEqual({ DiasVigenciaReserva: 0 });
  });

  it.each([-1, 31, 1.5, "3"])("días de vigencia inválidos (%s): 400 y no escribe", async (valor) => {
    const res = await PATCH(patchReq({ diasVigenciaReserva: valor }));
    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("el último número de pedido no se puede editar: 400 y no escribe", async () => {
    const res = await PATCH(patchReq({ ultimoNumeroPedido: 0 }));
    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("D16: cambiar el depósito con pedidos abiertos da 400 con el texto de la spec y no escribe", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(3);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Nombre: "Casa Central" } as never);

    const res = await PATCH(patchReq({ depositoPedidosId: 7 }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(
      "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito",
    );
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ ProveedorTenantId: 3n, DepositoId: 5n }),
    });
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("D16: con pedidos solo cerrados el depósito se cambia", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
    const res = await PATCH(patchReq({ depositoPedidosId: 7 }));
    expect(res.status).toBe(200);
    expect(prisma.perfilProveedor.update).toHaveBeenCalled();
  });

  it("D16: guardar el mismo depósito no cuenta como cambio aunque haya pedidos abiertos", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(3);
    const res = await PATCH(patchReq({ depositoPedidosId: 5, permiteRetiro: true }));
    expect(res.status).toBe(200);
    expect(prisma.pedidoB2B.count).not.toHaveBeenCalled();
  });

  it("D16: cambiar solo otros campos con pedidos abiertos no consulta el depósito", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(3);
    const res = await PATCH(patchReq({ montoMinimoPedido: 10000 }));
    expect(res.status).toBe(200);
    expect(prisma.pedidoB2B.count).not.toHaveBeenCalled();
  });
});

describe("perfil: directorio y verificación (SPEC-PROV-011)", () => {
  it("GET devuelve el estado, la observación, el directorio, los precios y lo que falta", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      ...filaPerfil,
      EstadoVerificacion: "RECHAZADO",
      ObservacionVerificacion: "CUIT ilegible",
      MostrarEnDirectorio: true,
      PreciosPublicos: "LISTA_POR_DEFECTO",
    } as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);

    const data = await (await GET(getReq())).json();

    expect(data.perfil).toMatchObject({
      estadoVerificacion: "RECHAZADO",
      observacionVerificacion: "CUIT ilegible",
      mostrarEnDirectorio: true,
      preciosPublicos: "LISTA_POR_DEFECTO",
    });
    expect(Array.isArray(data.faltaParaVerificar)).toBe(true);
    expect(data.faltaParaVerificar.map((f: { codigo: string }) => f.codigo)).toEqual(
      expect.arrayContaining(["RAZON_SOCIAL", "PUBLICACION", "ZONA_O_FUERA_DE_ZONA"]),
    );
  });

  it("GET sin fila de perfil: defaults del directorio y 'Falta: guardar el perfil'", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);

    const data = await (await GET(getReq())).json();

    expect(data.perfil).toMatchObject({
      estadoVerificacion: "SIN_SOLICITAR",
      mostrarEnDirectorio: false,
      preciosPublicos: "OCULTOS",
    });
    expect(data.faltaParaVerificar).toEqual([{ codigo: "PERFIL", texto: "Falta: guardar el perfil" }]);
  });

  it("PATCH acepta mostrarEnDirectorio y preciosPublicos", async () => {
    const res = await PATCH(patchReq({ mostrarEnDirectorio: true, preciosPublicos: "LISTA_POR_DEFECTO" }));
    expect(res.status).toBe(200);
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: 3n },
        data: { MostrarEnDirectorio: true, PreciosPublicos: "LISTA_POR_DEFECTO" },
      }),
    );
  });

  it.each([{ preciosPublicos: "TODOS" }, { mostrarEnDirectorio: "si" }])(
    "PATCH rechaza %o con 400",
    async (body) => {
      expect((await PATCH(patchReq(body))).status).toBe(400);
      expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    },
  );

  it("PATCH no acepta cambiar el estado de verificación", async () => {
    const res = await PATCH(patchReq({ estadoVerificacion: "VERIFICADO" }));
    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });
});

describe("PATCH moduloPreventaActivo (SPEC-CALLE-001 D1, D3)", () => {
  const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

  beforeEach(() => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      TenantId: 3n,
      DepositoPedidosId: 5n,
    } as never);
    vi.mocked(prisma.perfilProveedor.update).mockResolvedValue({
      ...filaPerfil,
      ModuloPreventaActivo: true,
    } as never);
    db.perfiles.findMany.mockResolvedValue([]);
    db.perfiles.create.mockResolvedValue({ Id: 50n, Descripcion: "x" });
    db.permiso.findMany.mockResolvedValue([{ Id: 1n }]);
  });

  it("al prenderlo guarda y crea los dos perfiles del comercio de la sesión", async () => {
    const res = await PATCH(patchReq({ moduloPreventaActivo: true }));
    expect(res.status).toBe(200);
    expect((await res.json()).perfil.moduloPreventaActivo).toBe(true);
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n }, data: { ModuloPreventaActivo: true } }),
    );
    expect(db.perfiles.create.mock.calls.map(([a]) => [a.data.TenantId, a.data.Clave])).toEqual([
      [3n, "PREVENTISTA"],
      [3n, "REPARTIDOR"],
    ]);
  });

  it("al apagarlo no toca los perfiles", async () => {
    expect((await PATCH(patchReq({ moduloPreventaActivo: false }))).status).toBe(200);
    expect(db.perfiles.create).not.toHaveBeenCalled();
  });

  it("guardar otro dato no crea perfiles", async () => {
    expect((await PATCH(patchReq({ descripcion: "Hola" }))).status).toBe(200);
    expect(db.perfiles.findMany).not.toHaveBeenCalled();
  });

  it("si falla la creación de un perfil, falla todo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.perfiles.create.mockRejectedValue(new Error("base caída"));
    expect((await PATCH(patchReq({ moduloPreventaActivo: true }))).status).toBe(500);
  });

  it("solo el administrador", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(ctx({ isAdministrador: false }));
    expect((await PATCH(patchReq({ moduloPreventaActivo: true }))).status).toBe(403);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });
});
