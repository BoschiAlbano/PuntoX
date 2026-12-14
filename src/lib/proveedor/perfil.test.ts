import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { leerPerfilProveedor, guardarPerfilProveedor } from "./perfil";
import { AppErrorClass } from "@/lib/errors/types";

vi.mock("@/DB/prisma", () => {
  const db = {
    perfilProveedor: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    sucursal: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    $transaction: vi.fn(),
  };
  // La transacción de prueba usa el mismo objeto
  db.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(db));
  return { default: db };
});

const filaPerfil = {
  Descripcion: "Distribuidora mayorista",
  DepositoPedidosId: 5n,
  FechaActualizacion: new Date("2026-12-14T12:00:00.000Z"),
  DepositoPedidos: { Nombre: "Casa Central" },
};

describe("leerPerfilProveedor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("trae perfil, datos de Configuracion y sucursales activas, todo del tenant pedido", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      RazonSocial: "Distribuidora SA",
      NombreFantasia: "Distri",
      Cuit: "30-12345678-9",
      Foto: "logo.png",
      Direccion: "Calle 1",
      Telefono: "123",
      Celular: null,
      Email: "a@b.com",
    } as never);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      { Id: 5n, Nombre: "Casa Central" },
      { Id: 6n, Nombre: "Norte" },
    ] as never);

    const res = await leerPerfilProveedor(3);

    expect(res).toEqual({
      perfil: {
        descripcion: "Distribuidora mayorista",
        depositoPedidosId: 5,
        depositoPedidosNombre: "Casa Central",
        fechaActualizacion: "2026-12-14T12:00:00.000Z",
      },
      comercio: {
        razonSocial: "Distribuidora SA",
        nombreFantasia: "Distri",
        cuit: "30-12345678-9",
        logo: "logo.png",
        direccion: "Calle 1",
        telefono: "123",
        celular: null,
        email: "a@b.com",
      },
      sucursales: [
        { id: 5, nombre: "Casa Central" },
        { id: 6, nombre: "Norte" },
      ],
    });
    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n } }),
    );
    expect(prisma.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n, EstaEliminado: false } }),
    );
    expect(prisma.sucursal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n, EstaEliminado: false, EstaActiva: true } }),
    );
  });

  it("sin perfil ni configuración devuelve valores vacíos (no falla)", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);

    expect(await leerPerfilProveedor(3)).toEqual({
      perfil: {
        descripcion: null,
        depositoPedidosId: null,
        depositoPedidosNombre: null,
        fechaActualizacion: null,
      },
      comercio: null,
      sucursales: [],
    });
  });
});

describe("guardarPerfilProveedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ TenantId: 3n } as never);
    vi.mocked(prisma.perfilProveedor.update).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.perfilProveedor.create).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
  });

  it("PATCH parcial: solo la descripción, sin validar ni tocar el depósito", async () => {
    const res = await guardarPerfilProveedor(3, { descripcion: "Nueva" });

    expect(prisma.sucursal.count).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith({
      where: { TenantId: 3n },
      data: { Descripcion: "Nueva" },
      select: expect.any(Object),
    });
    expect(res.depositoPedidosId).toBe(5);
  });

  it("PATCH parcial: solo el depósito (valida R6 y no toca la descripción)", async () => {
    await guardarPerfilProveedor(3, { depositoPedidosId: 7 });

    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 7n, TenantId: 3n, EstaEliminado: false, EstaActiva: true },
    });
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith({
      where: { TenantId: 3n },
      data: { DepositoPedidosId: 7n },
      select: expect.any(Object),
    });
  });

  it("una descripción null borra la descripción", async () => {
    await guardarPerfilProveedor(3, { descripcion: null });
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { Descripcion: null } }),
    );
  });

  it("R6: un depósito que no es una sucursal activa del comercio da 400 y no escribe", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(0);

    const error = await guardarPerfilProveedor(3, { descripcion: "x", depositoPedidosId: 99 }).catch(
      (e) => e,
    );

    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.create).not.toHaveBeenCalled();
  });

  it("proveedor sin perfil: lo crea con el depósito pedido", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);

    await guardarPerfilProveedor(3, { descripcion: "Hola", depositoPedidosId: 8 });

    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.create).toHaveBeenCalledWith({
      data: { TenantId: 3n, Descripcion: "Hola", DepositoPedidosId: 8n },
      select: expect.any(Object),
    });
  });

  it("proveedor sin perfil y sin depósito pedido: usa Casa Central / la sucursal principal activa", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 4n } as never);

    await guardarPerfilProveedor(3, { descripcion: "Hola" });

    expect(prisma.sucursal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n, EstaEliminado: false, EstaActiva: true } }),
    );
    expect(prisma.perfilProveedor.create).toHaveBeenCalledWith({
      data: { TenantId: 3n, Descripcion: "Hola", DepositoPedidosId: 4n },
      select: expect.any(Object),
    });
  });

  it("proveedor sin perfil y sin ninguna sucursal activa: 400 y no escribe", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);

    const error = await guardarPerfilProveedor(3, { descripcion: "Hola" }).catch((e) => e);

    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(prisma.perfilProveedor.create).not.toHaveBeenCalled();
  });
});
