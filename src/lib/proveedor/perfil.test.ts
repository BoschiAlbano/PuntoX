import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { leerPerfilProveedor, guardarPerfilProveedor } from "./perfil";
import { AppErrorClass } from "@/lib/errors/types";

vi.mock("@/DB/prisma", () => {
  const db = {
    perfilProveedor: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    cargaPreventista: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    zonaReparto: { count: vi.fn() },
    publicacionArticulo: { findFirst: vi.fn() },
    sucursal: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    pedidoB2B: { count: vi.fn() },
    $queryRaw: vi.fn(),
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
  MontoMinimoPedido: "25000.50",
  AceptaContraEntrega: true,
  AceptaAnticipado: true,
  DiasToleranciaDeudaVencida: 2,
  RevisarTodosLosPedidos: true,
  PermiteRetiro: false,
  DiasVigenciaReserva: 5,
  DepositoPedidos: { Nombre: "Casa Central" },
  EstadoVerificacion: "PENDIENTE",
  ObservacionVerificacion: null,
  MostrarEnDirectorio: true,
  PreciosPublicos: "LISTA_POR_DEFECTO",
};

describe("leerPerfilProveedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue(null);
  });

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
        montoMinimoPedido: 25000.5,
        aceptaContraEntrega: true,
        aceptaAnticipado: true,
        diasToleranciaDeudaVencida: 2,
        revisarTodosLosPedidos: true,
        permiteRetiro: false,
        diasVigenciaReserva: 5,
        estadoVerificacion: "PENDIENTE",
        observacionVerificacion: null,
        mostrarEnDirectorio: true,
        preciosPublicos: "LISTA_POR_DEFECTO",
        moduloPreventaActivo: false,
        avisarVisita: false,
        pedirComprobanteEntrega: false,
        preventistaCobra: true,
        entregaEnCalle: false,
        autoventa: false,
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
      faltaParaVerificar: expect.any(Array),
    });
    // Sin zonas ni publicaciones, D2 lo marca
    expect(res.faltaParaVerificar.map((f) => f.codigo)).toEqual(
      expect.arrayContaining(["ZONA_O_FUERA_DE_ZONA", "PUBLICACION"]),
    );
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
        // Sin perfil: los valores por defecto del esquema
        montoMinimoPedido: 0,
        aceptaContraEntrega: true,
        aceptaAnticipado: false,
        diasToleranciaDeudaVencida: 0,
        revisarTodosLosPedidos: false,
        permiteRetiro: false,
        // Sin perfil: la vigencia por defecto del esquema (SPEC-PROV-006 D11)
        diasVigenciaReserva: 3,
        estadoVerificacion: "SIN_SOLICITAR",
        observacionVerificacion: null,
        mostrarEnDirectorio: false,
        preciosPublicos: "OCULTOS",
        moduloPreventaActivo: false,
        avisarVisita: false,
        pedirComprobanteEntrega: false,
        preventistaCobra: true,
        entregaEnCalle: false,
        autoventa: false,
      },
      comercio: null,
      sucursales: [],
      faltaParaVerificar: [{ codigo: "PERFIL", texto: "Falta: guardar el perfil" }],
    });
  });
});

describe("guardarPerfilProveedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      TenantId: 3n,
      DepositoPedidosId: 5n,
    } as never);
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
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

describe("guardarPerfilProveedor: depósito en uso (D16) y campos de pedidos (PROV-005)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      TenantId: 3n,
      DepositoPedidosId: 5n,
    } as never);
    vi.mocked(prisma.perfilProveedor.update).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.perfilProveedor.create).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
  });

  it("D16: con pedidos abiertos en el depósito actual no lo cambia (400 con el texto)", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(1);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Nombre: "Casa Central" } as never);

    const error = await guardarPerfilProveedor(3, { depositoPedidosId: 7 }).catch((e) => e);

    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe(
      "Hay 1 pedido sin entregar en Casa Central: terminalos antes de cambiar el depósito",
    );
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it.each([
    ["apagar la entrega en el momento", { entregaEnCalle: false }],
    ["apagar la autoventa", { autoventa: false }],
    ["apagar la preventa", { moduloPreventaActivo: false }],
    ["cambiar el depósito", { depositoPedidosId: 7 }],
  ])("con una carga abierta no deja %s (SPEC-CALLE-002)", async (_n, datos) => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      TenantId: 3n, DepositoPedidosId: 5n, EntregaEnCalle: true, Autoventa: true,
    } as never);
    vi.mocked(prisma.cargaPreventista.findMany).mockResolvedValue([
      { Preventista: { Id: 1n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "" } } } },
    ] as never);
    const error = await guardarPerfilProveedor(3, datos).catch((e) => e);
    expect(error.message).toBe("Juan tiene una carga abierta: registrá la vuelta");
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();

    vi.mocked(prisma.cargaPreventista.findMany).mockResolvedValue([]);
    await guardarPerfilProveedor(3, datos);
    expect(prisma.perfilProveedor.update).toHaveBeenCalled();
  });

  it("D16: toma la fila del perfil (FOR UPDATE) antes de contar los pedidos", async () => {
    await guardarPerfilProveedor(3, { depositoPedidosId: 7 });
    const sql = (vi.mocked(prisma.$queryRaw).mock.calls[0][0] as unknown as string[]).join("?");
    expect(sql).toContain("FOR UPDATE");
    expect(vi.mocked(prisma.$queryRaw).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(prisma.pedidoB2B.count).mock.invocationCallOrder[0],
    );
  });

  it("D16: cuenta los pedidos del depósito ACTUAL y del tenant de la sesión", async () => {
    await guardarPerfilProveedor(3, { depositoPedidosId: 7 });
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ ProveedorTenantId: 3n, DepositoId: 5n }),
    });
  });

  it("D16: el mismo depósito no consulta pedidos ni toma el lock", async () => {
    await guardarPerfilProveedor(3, { depositoPedidosId: 5 });
    expect(prisma.pedidoB2B.count).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("sin cambio de depósito no consulta pedidos", async () => {
    await guardarPerfilProveedor(3, { descripcion: "x", permiteRetiro: true });
    expect(prisma.pedidoB2B.count).not.toHaveBeenCalled();
  });

  it("escribe solo los campos de pedidos que llegan, sin tocar UltimoNumeroPedido", async () => {
    await guardarPerfilProveedor(3, {
      montoMinimoPedido: 80000,
      aceptaAnticipado: true,
      revisarTodosLosPedidos: true,
    });
    const arg = vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0];
    expect(arg.data).toEqual({
      MontoMinimoPedido: 80000,
      AceptaAnticipado: true,
      RevisarTodosLosPedidos: true,
    });
    expect(arg.data).not.toHaveProperty("UltimoNumeroPedido");
  });

  it("un false y un 0 se guardan (no se confunden con 'no vino')", async () => {
    await guardarPerfilProveedor(3, {
      aceptaContraEntrega: false,
      permiteRetiro: false,
      montoMinimoPedido: 0,
      diasToleranciaDeudaVencida: 0,
    });
    expect(vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0].data).toEqual({
      AceptaContraEntrega: false,
      PermiteRetiro: false,
      MontoMinimoPedido: 0,
      DiasToleranciaDeudaVencida: 0,
    });
  });

  it("SPEC-PROV-006 D11: guarda los días de vigencia de la reserva, también el 0 (no vence)", async () => {
    await guardarPerfilProveedor(3, { diasVigenciaReserva: 7 });
    expect(vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0].data).toEqual({ DiasVigenciaReserva: 7 });

    vi.mocked(prisma.perfilProveedor.update).mockClear();
    await guardarPerfilProveedor(3, { diasVigenciaReserva: 0 });
    expect(vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0].data).toEqual({ DiasVigenciaReserva: 0 });
  });

  it("sin diasVigenciaReserva en el body no se toca la vigencia de la reserva", async () => {
    await guardarPerfilProveedor(3, { montoMinimoPedido: 1000 });
    expect(vi.mocked(prisma.perfilProveedor.update).mock.calls[0][0].data).not.toHaveProperty("DiasVigenciaReserva");
  });

  it("proveedor sin perfil: los campos de pedidos van en el create", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 4n } as never);

    await guardarPerfilProveedor(3, { montoMinimoPedido: 1000, permiteRetiro: true });

    expect(prisma.perfilProveedor.create).toHaveBeenCalledWith({
      data: {
        TenantId: 3n,
        Descripcion: null,
        DepositoPedidosId: 4n,
        MontoMinimoPedido: 1000,
        PermiteRetiro: true,
      },
      select: expect.any(Object),
    });
    expect(prisma.pedidoB2B.count).not.toHaveBeenCalled();
  });
});

// Regla de la Configuración vigente: la más reciente (Id desc) de las no eliminadas, igual que la
// pantalla de Configuración. Estos tests simulan varias filas, así detectan un orden equivocado.
describe("Configuración vigente con más de una fila", () => {
  type Fila = { Id: bigint; EstaEliminado: boolean; RazonSocial: string; Cuit: string; Foto: string | null };
  const filas: Fila[] = [
    { Id: 1n, EstaEliminado: false, RazonSocial: "Vieja SA", Cuit: "20-11111111-2", Foto: null },
    { Id: 2n, EstaEliminado: false, RazonSocial: "Vigente SA", Cuit: "30-22222222-3", Foto: "logo.png" },
    { Id: 3n, EstaEliminado: true, RazonSocial: "Eliminada SA", Cuit: "30-33333333-4", Foto: null },
  ];

  function simularFindFirst() {
    vi.mocked(prisma.configuracion.findFirst).mockImplementation((async (args: {
      where: { EstaEliminado?: boolean };
      orderBy?: { Id: "asc" | "desc" };
    }) => {
      let r = filas.filter((f) => args.where.EstaEliminado === undefined || f.EstaEliminado === args.where.EstaEliminado);
      r = [...r].sort((a, b) => (a.Id < b.Id ? -1 : 1) * (args.orderBy?.Id === "desc" ? -1 : 1));
      return r[0] ?? null;
    }) as never);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    simularFindFirst();
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.publicacionArticulo.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(filaPerfil as never);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([]);
  });

  it("leerPerfilProveedor muestra la vigente (la más reciente no eliminada), no la primera", async () => {
    const res = await leerPerfilProveedor(3);
    expect(res.comercio?.razonSocial).toBe("Vigente SA");
    expect(res.comercio?.logo).toBe("logo.png");
  });

  it("calcularFaltantesVerificacion evalúa la misma Configuración vigente (el logo de la primera no cuenta)", async () => {
    const { calcularFaltantesVerificacion } = await import("./perfil");
    const faltan = await calcularFaltantesVerificacion(prisma as never, 3n);
    // La vigente tiene logo; la primera (Id asc) no lo tenía: si se leyera mal, aparecería LOGO
    expect(faltan.map((f) => f.codigo)).not.toContain("LOGO");
  });
});
