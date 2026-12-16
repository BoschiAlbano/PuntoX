/**
 * Pedidos B2B del proveedor (SPEC-PROV-005, T08): GET, POST y PATCH.
 * Mocks: getAuthContext (respeta `tipoComercio`), prisma y `@/lib/pedidos/crearPedido`;
 * handleError real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import {
  aceptarPedido,
  cambiarFormaEntrega,
  crearPedidoInterno,
  rechazarPedido,
} from "@/lib/pedidos/crearPedido";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    pedidoB2B: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    usuario: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/pedidos/crearPedido", () => ({
  aceptarPedido: vi.fn(),
  rechazarPedido: vi.fn(),
  cambiarFormaEntrega: vi.fn(),
  crearPedidoInterno: vi.fn(),
}));

type Mocks<K extends string> = Record<K, ReturnType<typeof vi.fn>>;
const db = prisma as unknown as {
  pedidoB2B: Mocks<"count" | "findMany" | "findFirst">;
  usuario: Mocks<"findMany">;
};

const TENANT = 7;
const USUARIO = 3;
const T = 7n;

/** Sesión del mock: devuelve el contexto y respeta el tipo de comercio pedido. */
function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const URL_BASE = "http://localhost/api/portal-proveedor/pedidos";
const get = (qs = "") => new NextRequest(`${URL_BASE}${qs}`);
const enviar = (method: "POST" | "PATCH", body: unknown, qs = "") =>
  new NextRequest(`${URL_BASE}${qs}`, { method, body: JSON.stringify(body) });

/** Fila de la bandeja tal como la devuelve el `select`. */
function fila(extra: Record<string, unknown> = {}) {
  return {
    Id: 11n,
    NumeroPedido: 123,
    Origen: "MARKETPLACE",
    Estado: "EN_REVISION",
    Total: "12400.50",
    FormaEntrega: "REPARTO",
    MotivoRevision: "DEUDA_VENCIDA",
    FechaCreacion: new Date("2026-12-16T12:00:00Z"),
    PersonaClienteId: 40n,
    PersonaCliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
    Tienda: { Id: 90n, Nombre: "Kiosco Ana" },
    ...extra,
  };
}

/** Pedido tal como lo devuelve el `select` del detalle. */
function detalle(extra: Record<string, unknown> = {}) {
  return {
    ...fila({ Estado: "PENDIENTE", MotivoRevision: null }),
    CondicionPago: "CTA_CTE",
    MontoMinimoAplicado: "5000",
    NotasTienda: "Antes de las 10",
    NotasProveedor: null,
    DetalleRevision: null,
    MotivoRechazo: null,
    FechaReserva: new Date("2026-12-16T12:05:00Z"),
    FechaAceptacion: new Date("2026-12-16T12:05:00Z"),
    UsuarioAceptacionId: USUARIO_ID,
    UsuarioCreadorId: 500n,
    PersonaCliente: {
      Persona: { Nombre: "Ana", Apellido: "Pérez", Direccion: "Calle 1", Telefono: "11", Mail: "a@a.com" },
    },
    SucursalEntrega: { Id: 5n, Nombre: "Local Centro", Direccion: "Av. 2" },
    Deposito: { Id: 2n, Nombre: "Casa Central" },
    Detalles: [
      {
        Id: 1n,
        ArticuloId: 70n,
        CodigoSnapshot: 1001,
        DescripcionSnapshot: "Coca-Cola 2,25 L",
        CodigoBarraSnapshot: "779",
        NombreUnidadVentaSnapshot: "Caja",
        UnidadesPorBultoSnapshot: 6,
        CantidadPedida: "10",
        CantidadReservada: "4",
        PrecioUnitario: "1000",
        Subtotal: "10000",
        Articulo: { DescuentaStock: true },
      },
      {
        Id: 2n,
        ArticuloId: 71n,
        CodigoSnapshot: 1002,
        DescripcionSnapshot: "Servicio de flete",
        CodigoBarraSnapshot: "",
        NombreUnidadVentaSnapshot: "Unidad",
        UnidadesPorBultoSnapshot: 1,
        CantidadPedida: "2",
        CantidadReservada: "0",
        PrecioUnitario: "200",
        Subtotal: "400",
        Articulo: { DescuentaStock: false },
      },
    ],
    Eventos: [
      {
        Id: 1n,
        Fecha: new Date("2026-12-16T12:00:00Z"),
        Accion: "ENVIAR",
        EstadoAnterior: null,
        EstadoNuevo: "EN_REVISION",
        UsuarioId: 500n,
        ComprobanteId: null,
        RepartoId: null,
        Detalle: null,
        VisibleTienda: true,
      },
      {
        Id: 2n,
        Fecha: new Date("2026-12-16T12:05:00Z"),
        Accion: "ACEPTAR",
        EstadoAnterior: "EN_REVISION",
        EstadoNuevo: "PENDIENTE",
        UsuarioId: USUARIO_ID,
        ComprobanteId: null,
        RepartoId: null,
        Detalle: "Aceptado",
        VisibleTienda: true,
      },
      {
        Id: 3n,
        Fecha: new Date("2026-12-16T12:06:00Z"),
        Accion: "RESERVA_VENCIDA",
        EstadoAnterior: null,
        EstadoNuevo: null,
        UsuarioId: null,
        ComprobanteId: 8n,
        RepartoId: null,
        Detalle: null,
        VisibleTienda: false,
      },
    ],
    ...extra,
  };
}
const USUARIO_ID = 3n;

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
});

describe("GET /api/portal-proveedor/pedidos: sesión y permisos", () => {
  it("pide pedidos_b2b:get y tipo PROVEEDOR", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    await GET(get());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("una tienda recibe 403 y no consulta nada", async () => {
    sesion("TIENDA");
    const res = await GET(get());
    expect(res.status).toBe(403);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(get());
    expect(res.status).toBe(403);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/portal-proveedor/pedidos: bandeja", () => {
  it("lista paginada, siempre filtrada por el proveedor de la sesión", async () => {
    db.pedidoB2B.count.mockResolvedValue(25);
    db.pedidoB2B.findMany.mockResolvedValue([fila()]);

    const res = await GET(get("?page=2&limit=10"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.pagination).toMatchObject({ page: 2, limit: 10, total: 25, totalPages: 3 });
    expect(body.data).toEqual([
      {
        id: 11,
        numero: 123,
        numeroTexto: "PED-000123",
        cliente: { id: 40, nombre: "Ana Pérez" },
        tienda: { id: 90, nombre: "Kiosco Ana" },
        origen: "MARKETPLACE",
        estado: "EN_REVISION",
        estadoTexto: "En revisión del proveedor",
        total: 12400.5,
        formaEntrega: "REPARTO",
        motivoRevision: "DEUDA_VENCIDA",
        fecha: "2026-12-16T12:00:00.000Z",
      },
    ]);

    const args = db.pedidoB2B.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ ProveedorTenantId: T });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(db.pedidoB2B.count).toHaveBeenCalledWith({ where: { ProveedorTenantId: T } });
  });

  it("cliente sin PuntoX: tienda null", async () => {
    db.pedidoB2B.count.mockResolvedValue(1);
    db.pedidoB2B.findMany.mockResolvedValue([fila({ Tienda: null, Origen: "INTERNO" })]);
    const body = await (await GET(get())).json();
    expect(body.data[0].tienda).toBeNull();
    expect(body.data[0].origen).toBe("INTERNO");
  });

  it("aplica estado (varios), origen y cliente sin perder el tenant", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    await GET(get("?estado=EN_REVISION,pendiente&origen=INTERNO&clienteId=40"));
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: T,
      Estado: { in: ["EN_REVISION", "PENDIENTE"] },
      Origen: "INTERNO",
      PersonaClienteId: 40n,
    });
  });

  it("ignora los filtros vacíos", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    const res = await GET(get("?estado=&origen=&q=&clienteId="));
    expect(res.status).toBe(200);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({ ProveedorTenantId: T });
  });

  it("?q= con número PED- busca por número o por nombre del cliente", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    await GET(get("?q=PED-000123"));
    const where = db.pedidoB2B.findMany.mock.calls[0][0].where;
    expect(where.ProveedorTenantId).toBe(T);
    expect(where.AND[0].OR[0]).toEqual({ NumeroPedido: 123 });
    expect(where.AND[0].OR[1].PersonaCliente.Persona.AND).toHaveLength(1);
  });

  it("?q= con un nombre busca solo por cliente, palabra por palabra", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    await GET(get("?q=ana%20perez"));
    const where = db.pedidoB2B.findMany.mock.calls[0][0].where;
    expect(where.AND[0].OR).toBeUndefined();
    expect(where.AND[0].PersonaCliente.Persona.AND).toHaveLength(2);
    expect(where.AND[0].PersonaCliente.Persona.AND[0].OR).toEqual([
      { Nombre: { contains: "ana", mode: "insensitive" } },
      { Apellido: { contains: "ana", mode: "insensitive" } },
    ]);
  });

  it.each([
    ["estado inválido", "?estado=FACTURADO"],
    ["origen inválido", "?origen=OTRO"],
    ["clienteId inválido", "?clienteId=abc"],
    ["page inválida", "?page=0"],
    ["limit mayor al máximo", "?limit=500"],
    ["Id inválido", "?Id=abc"],
  ])("400 con %s", async (_, qs) => {
    const res = await GET(get(qs));
    expect(res.status).toBe(400);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
    expect(db.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });
});

describe("GET /api/portal-proveedor/pedidos?Id=", () => {
  it("devuelve el detalle completo con renglones, reservas y línea de tiempo", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue([
      { Id: 3n, Nombre: "lucia", Persona_Empleado: { Persona: { Nombre: "Lucía", Apellido: "Gómez" } } },
    ]);

    const res = await GET(get("?Id=11"));
    expect(res.status).toBe(200);
    const b = await res.json();

    expect(b).toMatchObject({
      id: 11,
      numeroTexto: "PED-000123",
      estado: "PENDIENTE",
      estadoTexto: "Pendiente",
      resumen: { texto: "Pendiente · Sin factura" },
      cliente: { id: 40, nombre: "Ana Pérez", direccion: "Calle 1", telefono: "11", mail: "a@a.com" },
      tienda: { id: 90, nombre: "Kiosco Ana" },
      sucursalEntrega: { id: 5, nombre: "Local Centro", direccion: "Av. 2" },
      deposito: { id: 2, nombre: "Casa Central" },
      condicionPago: "CTA_CTE",
      total: 12400.5,
      montoMinimoAplicado: 5000,
      notasTienda: "Antes de las 10",
      motivoRevision: null,
      motivoRechazo: null,
      aceptadoPor: { lado: "PROVEEDOR", usuario: "Lucía Gómez" },
      creadoPor: { lado: "TIENDA", usuario: "Kiosco Ana" },
    });

    // Reservado 4 de 10 → 6 a reponer; el artículo que no descuenta stock nunca repone
    expect(b.renglones).toHaveLength(2);
    expect(b.renglones[0]).toMatchObject({
      articuloId: 70,
      codigo: 1001,
      descripcion: "Coca-Cola 2,25 L",
      unidad: "Caja",
      unidadesPorBulto: 6,
      cantidad: 10,
      reservada: 4,
      aReponer: 6,
      precioUnitario: 1000,
      subtotal: 10000,
    });
    expect(b.renglones[1]).toMatchObject({ cantidad: 2, reservada: 0, aReponer: 0 });

    // Línea de tiempo completa, con nombre del usuario del proveedor
    expect(b.lineaDeTiempo.map((e: { accion: string }) => e.accion)).toEqual([
      "ENVIAR",
      "ACEPTAR",
      "RESERVA_VENCIDA",
    ]);
    expect(b.lineaDeTiempo[0]).toMatchObject({ lado: "TIENDA", usuario: "Kiosco Ana", visibleTienda: true });
    expect(b.lineaDeTiempo[1]).toMatchObject({
      lado: "PROVEEDOR",
      usuario: "Lucía Gómez",
      estadoAnterior: "EN_REVISION",
      estadoNuevo: "PENDIENTE",
      detalle: "Aceptado",
    });
    expect(b.lineaDeTiempo[2]).toMatchObject({
      lado: "SISTEMA",
      usuario: null,
      visibleTienda: false,
      comprobanteId: 8,
    });
  });

  it("filtra por el proveedor de la sesión, también el historial y los usuarios", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue([]);

    await GET(get("?Id=11"));

    const args = db.pedidoB2B.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({ Id: 11n, ProveedorTenantId: T });
    expect(args.select.Eventos.where).toEqual({ TenantId: T });
    expect(db.usuario.findMany.mock.calls[0][0].where.TenantId).toBe(T);
  });

  it("sin nombre de usuario ni empleado usa el nombre de usuario; sin tienda, null", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      detalle({ Tienda: null, UsuarioCreadorId: 3n, UsuarioAceptacionId: null, Estado: "EN_REVISION" }),
    );
    db.usuario.findMany.mockResolvedValue([{ Id: 3n, Nombre: "lucia", Persona_Empleado: null }]);

    const b = await (await GET(get("?Id=11"))).json();
    expect(b.tienda).toBeNull();
    expect(b.creadoPor).toEqual({ lado: "PROVEEDOR", usuario: "lucia" });
    expect(b.aceptadoPor).toBeNull();
    // En revisión no hay reserva: nada "a reponer"
    expect(b.renglones[0].aReponer).toBe(0);
  });

  it("404 si el pedido no es del proveedor (o no existe)", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    const res = await GET(get("?Id=99"));
    expect(res.status).toBe(404);
    expect(db.usuario.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/portal-proveedor/pedidos", () => {
  const BODY = {
    clienteId: 40,
    renglones: [{ articuloId: 70, cantidad: 6 }],
    condicionPago: "CTA_CTE",
    formaEntrega: "RETIRO",
    notas: "Pasa a las 10",
  };
  const PEDIDO = { id: 11, numero: 123, numeroTexto: "PED-000123", estado: "PENDIENTE" };

  it("pide pedidos_b2b:set y tipo PROVEEDOR; una tienda recibe 403", async () => {
    vi.mocked(crearPedidoInterno).mockResolvedValue({ guardado: true, pedido: PEDIDO, avisos: [] } as never);
    await POST(enviar("POST", BODY));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );

    sesion("TIENDA");
    vi.mocked(crearPedidoInterno).mockClear();
    const res = await POST(enviar("POST", BODY));
    expect(res.status).toBe(403);
    expect(crearPedidoInterno).not.toHaveBeenCalled();
  });

  it("guarda → 201, con el comercio y el usuario de la sesión", async () => {
    const avisos = [{ codigo: "DEUDA_VENCIDA", texto: "Debe $85.000" }];
    vi.mocked(crearPedidoInterno).mockResolvedValue({ guardado: true, pedido: PEDIDO, avisos } as never);

    const res = await POST(enviar("POST", BODY));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ guardado: true, pedido: PEDIDO, avisos });
    expect(crearPedidoInterno).toHaveBeenCalledWith(prisma, {
      proveedorTenantId: T,
      usuarioId: BigInt(USUARIO),
      clienteId: 40,
      renglones: [{ articuloId: 70, cantidad: 6 }],
      condicionPago: "CTA_CTE",
      formaEntrega: "RETIRO",
      notas: "Pasa a las 10",
      validar: false,
    });
  });

  it("?validar=true devuelve la validación con 200 y pasa validar", async () => {
    const validacion = { puedeGuardar: true, errores: [], avisos: [], renglones: [] };
    vi.mocked(crearPedidoInterno).mockResolvedValue({ guardado: false, validacion } as never);

    const res = await POST(enviar("POST", BODY, "?validar=true"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ guardado: false, validacion });
    expect(vi.mocked(crearPedidoInterno).mock.calls[0][1]).toMatchObject({ validar: true });
  });

  it("la forma de entrega por defecto es REPARTO", async () => {
    vi.mocked(crearPedidoInterno).mockResolvedValue({ guardado: true, pedido: PEDIDO, avisos: [] } as never);
    const { formaEntrega: _omitida, ...sinForma } = BODY;
    void _omitida;
    await POST(enviar("POST", sinForma));
    expect(vi.mocked(crearPedidoInterno).mock.calls[0][1]).toMatchObject({ formaEntrega: "REPARTO" });
  });

  it("el tenant y los precios no se aceptan del body: 400 y no crea nada", async () => {
    for (const extra of [{ tenantId: 99 }, { total: 1 }, { proveedorTenantId: 99 }]) {
      const res = await POST(enviar("POST", { ...BODY, ...extra }));
      expect(res.status).toBe(400);
    }
    const conPrecio = {
      ...BODY,
      renglones: [{ articuloId: 70, cantidad: 6, precioUnitario: 1 }],
    };
    expect((await POST(enviar("POST", conPrecio))).status).toBe(400);
    expect(crearPedidoInterno).not.toHaveBeenCalled();
  });

  it.each([
    ["sin renglones", { ...BODY, renglones: [] }],
    ["artículos repetidos", { ...BODY, renglones: [{ articuloId: 1, cantidad: 1 }, { articuloId: 1, cantidad: 2 }] }],
    ["cantidad decimal", { ...BODY, renglones: [{ articuloId: 1, cantidad: 1.5 }] }],
    ["sin cliente", { ...BODY, clienteId: undefined }],
    ["condición de pago inválida", { ...BODY, condicionPago: "FIADO" }],
    ["forma de entrega inválida", { ...BODY, formaEntrega: "DRON" }],
    ["body vacío", null],
  ])("400 con %s", async (_, body) => {
    const res = await POST(enviar("POST", body));
    expect(res.status).toBe(400);
    expect(crearPedidoInterno).not.toHaveBeenCalled();
  });

  it("400 con ?validar inválido", async () => {
    const res = await POST(enviar("POST", BODY, "?validar=quizas"));
    expect(res.status).toBe(400);
    expect(crearPedidoInterno).not.toHaveBeenCalled();
  });

  it("404 si el cliente no es del proveedor (lo valida el núcleo)", async () => {
    vi.mocked(crearPedidoInterno).mockRejectedValue(createError.notFound("Cliente no encontrado"));
    const res = await POST(enviar("POST", BODY));
    expect(res.status).toBe(404);
  });

  it("409 si el núcleo lo rechaza (por ejemplo, proveedor sin depósito)", async () => {
    vi.mocked(crearPedidoInterno).mockRejectedValue(
      createError.conflict("Este proveedor todavía no está listo para recibir pedidos"),
    );
    const res = await POST(enviar("POST", BODY));
    expect(res.status).toBe(409);
  });
});

describe("PATCH /api/portal-proveedor/pedidos", () => {
  it("pide pedidos_b2b:set y tipo PROVEEDOR; una tienda recibe 403", async () => {
    vi.mocked(aceptarPedido).mockResolvedValue({ id: 11 } as never);
    await PATCH(enviar("PATCH", { id: 11, accion: "ACEPTAR" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );

    sesion("TIENDA");
    vi.mocked(aceptarPedido).mockClear();
    const res = await PATCH(enviar("PATCH", { id: 11, accion: "ACEPTAR" }));
    expect(res.status).toBe(403);
    expect(aceptarPedido).not.toHaveBeenCalled();
  });

  it("ACEPTAR llama a aceptarPedido con el comercio y el usuario de la sesión", async () => {
    const resultado = { id: 11, numeroTexto: "PED-000123", estado: "PENDIENTE", renglones: [], hayAReponer: false };
    vi.mocked(aceptarPedido).mockResolvedValue(resultado as never);

    const res = await PATCH(enviar("PATCH", { id: "11", accion: "ACEPTAR" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(resultado);
    expect(aceptarPedido).toHaveBeenCalledWith(prisma, {
      pedidoId: 11n,
      proveedorTenantId: T,
      usuarioId: BigInt(USUARIO),
    });
    expect(rechazarPedido).not.toHaveBeenCalled();
  });

  it("RECHAZAR pasa el motivo recortado", async () => {
    const resultado = { id: 11, numeroTexto: "PED-000123", estado: "RECHAZADO" };
    vi.mocked(rechazarPedido).mockResolvedValue(resultado as never);

    const res = await PATCH(enviar("PATCH", { id: 11, accion: "RECHAZAR", motivo: "  Sin stock  " }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(resultado);
    expect(rechazarPedido).toHaveBeenCalledWith(prisma, {
      pedidoId: 11n,
      proveedorTenantId: T,
      usuarioId: BigInt(USUARIO),
      motivo: "Sin stock",
    });
  });

  it("CAMBIAR_FORMA_ENTREGA pasa la forma de entrega", async () => {
    const resultado = { id: 11, numeroTexto: "PED-000123", estado: "PENDIENTE", formaEntrega: "RETIRO" };
    vi.mocked(cambiarFormaEntrega).mockResolvedValue(resultado as never);

    const res = await PATCH(enviar("PATCH", { id: 11, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: "RETIRO" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(resultado);
    expect(cambiarFormaEntrega).toHaveBeenCalledWith(prisma, {
      pedidoId: 11n,
      proveedorTenantId: T,
      usuarioId: BigInt(USUARIO),
      formaEntrega: "RETIRO",
    });
  });

  it.each([
    ["RECHAZAR sin motivo", { id: 11, accion: "RECHAZAR" }],
    ["RECHAZAR con motivo en blanco", { id: 11, accion: "RECHAZAR", motivo: "   " }],
    ["CAMBIAR_FORMA_ENTREGA sin forma", { id: 11, accion: "CAMBIAR_FORMA_ENTREGA" }],
    ["forma inválida", { id: 11, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: "DRON" }],
    ["CANCELAR (es de la tienda)", { id: 11, accion: "CANCELAR" }],
    ["acción desconocida", { id: 11, accion: "FACTURAR" }],
    ["sin id", { accion: "ACEPTAR" }],
    ["id inválido", { id: "abc", accion: "ACEPTAR" }],
    ["campo extra", { id: 11, accion: "ACEPTAR", tenantId: 99 }],
    ["body vacío", null],
  ])("400 con %s", async (_, body) => {
    const res = await PATCH(enviar("PATCH", body));
    expect(res.status).toBe(400);
    expect(aceptarPedido).not.toHaveBeenCalled();
    expect(rechazarPedido).not.toHaveBeenCalled();
    expect(cambiarFormaEntrega).not.toHaveBeenCalled();
  });

  it("404 si el pedido no es del proveedor", async () => {
    vi.mocked(aceptarPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    const res = await PATCH(enviar("PATCH", { id: 11, accion: "ACEPTAR" }));
    expect(res.status).toBe(404);
  });

  it("409 si el estado no permite la acción", async () => {
    vi.mocked(rechazarPedido).mockRejectedValue(
      createError.conflict("El pedido está cancelado: no se puede rechazar", { estado: "CANCELADO" }),
    );
    const res = await PATCH(enviar("PATCH", { id: 11, accion: "RECHAZAR", motivo: "x" }));
    expect(res.status).toBe(409);
  });

  it("409 si cambió mientras tanto (aceptar y forma de entrega)", async () => {
    vi.mocked(aceptarPedido).mockRejectedValue(createError.conflict("El pedido cambió"));
    vi.mocked(cambiarFormaEntrega).mockRejectedValue(createError.conflict("El pedido cambió"));
    expect((await PATCH(enviar("PATCH", { id: 11, accion: "ACEPTAR" }))).status).toBe(409);
    expect(
      (await PATCH(enviar("PATCH", { id: 11, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: "REPARTO" }))).status,
    ).toBe(409);
  });
});
