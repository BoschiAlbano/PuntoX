/**
 * Pedidos B2B del proveedor (SPEC-PROV-005, T08; SPEC-PROV-006, T05): GET, POST y PATCH.
 * Mocks: getAuthContext (respeta `tipoComercio`), prisma, `@/lib/pedidos/crearPedido`,
 * `vencimiento`, `datosParaVenta`, el nombre del proveedor y los links de comprobantes;
 * handleError, Zod, estados y textos reales.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
import { datosParaVenta } from "@/lib/pedidos/facturarPedido";
import { volverAReservar } from "@/lib/pedidos/vencimiento";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import { obtenerEnlaceVigente } from "@/lib/comprobantes/enlaces";
import { leerMovimientosCtaCte, type MovimientoCtaCte } from "@/lib/cuentaCorriente";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    pedidoB2B: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    usuario: { findMany: vi.fn() },
    comprobante_CuentaCorriente: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/pedidos/crearPedido", () => ({
  aceptarPedido: vi.fn(),
  rechazarPedido: vi.fn(),
  cambiarFormaEntrega: vi.fn(),
  crearPedidoInterno: vi.fn(),
}));
vi.mock("@/lib/pedidos/vencimiento", () => ({ volverAReservar: vi.fn() }));
vi.mock("@/lib/pedidos/carrito", () => ({ nombreDelProveedor: vi.fn() }));
vi.mock("@/lib/comprobantes/enlaces", () => ({ obtenerEnlaceVigente: vi.fn() }));
vi.mock("@/lib/calle/foto", () => ({
  linksDeFotos: vi.fn(async (_t: bigint, paths: string[]) => new Map(paths.map((p) => [p, `https://fotos.example/${p}`]))),
}));
// El estado de pago es real: solo se mockea la lectura de los movimientos de cuenta corriente
vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));
// Los textos y la URL son reales; solo se mockea lo que lee la base
vi.mock("@/lib/pedidos/facturarPedido", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pedidos/facturarPedido")>()),
  datosParaVenta: vi.fn(),
}));

type Mocks<K extends string> = Record<K, ReturnType<typeof vi.fn>>;
const db = prisma as unknown as {
  pedidoB2B: Mocks<"count" | "findMany" | "findFirst">;
  usuario: Mocks<"findMany">;
  comprobante_CuentaCorriente: Mocks<"findMany">;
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
    ReservaVenceEn: null,
    ReservaVencida: false,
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
    ComprobanteVentaId: null,
    ComprobanteVenta: null,
    FechaFacturacion: null,
    UsuarioFacturacionId: null,
    AvisoFacturaPendiente: false,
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
        CantidadFacturada: "0",
        AgregadoAlFacturar: false,
        PrecioListaSnapshot: null,
        PorcentajeDescuento: null,
        Promocion: null,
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
        CantidadFacturada: "0",
        AgregadoAlFacturar: false,
        PrecioListaSnapshot: null,
        PorcentajeDescuento: null,
        Promocion: null,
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
  vi.mocked(nombreDelProveedor).mockResolvedValue("Distribuidora Norte");
  vi.mocked(obtenerEnlaceVigente).mockResolvedValue(null);
  vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map());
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
        // En revisión no hay reserva (D11)
        reservaVenceEn: null,
        reservaVencida: false,
        // R6: sin zonas no hay fecha de entrega
        entrega: { fecha: null, zonaId: null, zonaNombre: null, texto: null },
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
    ["estado inválido", "?estado=INVENTADO"],
    ["porVencerHoy inválido", "?porVencerHoy=quizas"],
    ["paraVenta inválido", "?Id=11&paraVenta=1"],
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


describe("GET /api/portal-proveedor/pedidos: facturados y reserva (SPEC-PROV-006)", () => {
  it("el estado FACTURADO es un filtro válido", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);
    const res = await GET(get("?estado=facturado"));
    expect(res.status).toBe(200);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: T,
      Estado: { in: ["FACTURADO"] },
    });
  });

  it("cada fila trae cuándo vence la reserva y si ya venció (solo un pendiente)", async () => {
    const vence = new Date("2026-12-19T02:59:59.999Z");
    db.pedidoB2B.count.mockResolvedValue(3);
    db.pedidoB2B.findMany.mockResolvedValue([
      fila({ Id: 1n, Estado: "PENDIENTE", ReservaVenceEn: vence, ReservaVencida: false }),
      fila({ Id: 2n, Estado: "PENDIENTE", ReservaVenceEn: vence, ReservaVencida: true }),
      // Facturado: aunque conserve la fecha o la marca, ya no hay reserva
      fila({ Id: 3n, Estado: "FACTURADO", ReservaVenceEn: vence, ReservaVencida: true }),
    ]);
    const { data } = await (await GET(get())).json();
    expect(data[0]).toMatchObject({ reservaVenceEn: vence.toISOString(), reservaVencida: false });
    expect(data[1]).toMatchObject({ reservaVenceEn: vence.toISOString(), reservaVencida: true });
    expect(data[2]).toMatchObject({ estado: "FACTURADO", estadoTexto: "Facturado", reservaVenceEn: null, reservaVencida: false });
  });

  it("SPEC-CALLE-002: filtra por preventista y dice quién lo tomó", async () => {
    db.pedidoB2B.count.mockResolvedValue(2);
    db.pedidoB2B.findMany.mockResolvedValue([fila({ Origen: "PREVENTISTA", PreventistaUsuarioId: 40n }), fila()]);
    db.usuario.findMany.mockResolvedValue([
      { Id: 40n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Díaz" } } },
    ]);
    const { data } = await (await GET(get("?preventistaId=40"))).json();
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toMatchObject({ ProveedorTenantId: T, PreventistaUsuarioId: 40n });
    expect(db.usuario.findMany.mock.calls[0][0].where).toEqual({ TenantId: T, Id: { in: [40n] } });
    expect(data[0].preventista).toBe("Juan Díaz");
    expect(data[1]).not.toHaveProperty("preventista");
  });

  describe("?porVencerHoy=true", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      // 16/12 a las 00:30 en Argentina (03:30 UTC): el día argentino es el 16, no el 15
      vi.setSystemTime(new Date("2026-12-16T03:30:00Z"));
    });
    afterEach(() => vi.useRealTimers());

    it("deja los pendientes con la reserva vigente que vence dentro del día argentino de hoy", async () => {
      db.pedidoB2B.count.mockResolvedValue(0);
      db.pedidoB2B.findMany.mockResolvedValue([]);
      await GET(get("?porVencerHoy=true"));
      expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({
        ProveedorTenantId: T,
        AND: [
          {
            Estado: "PENDIENTE",
            ReservaVencida: false,
            ReservaVenceEn: {
              gte: new Date("2026-12-16T03:00:00.000Z"),
              lt: new Date("2026-12-17T03:00:00.000Z"),
            },
          },
        ],
      });
      expect(db.pedidoB2B.count).toHaveBeenCalledWith({ where: db.pedidoB2B.findMany.mock.calls[0][0].where });
    });

    it("se combina con la búsqueda y con el estado sin perder el comercio", async () => {
      db.pedidoB2B.count.mockResolvedValue(0);
      db.pedidoB2B.findMany.mockResolvedValue([]);
      await GET(get("?porVencerHoy=true&estado=PENDIENTE&q=ana"));
      const where = db.pedidoB2B.findMany.mock.calls[0][0].where;
      expect(where.ProveedorTenantId).toBe(T);
      expect(where.Estado).toEqual({ in: ["PENDIENTE"] });
      expect(where.AND).toHaveLength(2);
    });

    it("porVencerHoy=false no filtra", async () => {
      db.pedidoB2B.count.mockResolvedValue(0);
      db.pedidoB2B.findMany.mockResolvedValue([]);
      await GET(get("?porVencerHoy=false"));
      expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({ ProveedorTenantId: T });
    });
  });
});

describe("GET /api/portal-proveedor/pedidos?Id=", () => {
  it("lo que queda a reponer conserva los 3 decimales (SPEC-STOCK-002)", async () => {
    const base = detalle();
    db.pedidoB2B.findFirst.mockResolvedValue(
      detalle({ Detalles: [{ ...base.Detalles[0], CantidadPedida: "1.000", CantidadReservada: "0.645" }] }),
    );
    db.usuario.findMany.mockResolvedValue([]);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.renglones[0]).toMatchObject({ cantidad: 1, reservada: 0.645, aReponer: 0.355 });
  });

  it("dice quién marcó la entrega desde la calle, con el link de la foto (SPEC-CALLE-003 D6)", async () => {
    db.usuario.findMany.mockResolvedValue([{ Id: 40n, Nombre: "Pedro", Persona_Empleado: null }]);
    const parada = { UsuarioResultadoId: 40n, FechaResultado: new Date("2026-12-29T12:00:00Z"), ComprobanteEntregaPath: "7/f.webp" };
    db.pedidoB2B.findFirst.mockResolvedValue(detalle({ Paradas: [parada] }));
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.entregaEnLaCalle).toEqual({ por: "Pedro", fecha: "2026-12-29T12:00:00.000Z", foto: "https://fotos.example/7/f.webp" });

    db.pedidoB2B.findFirst.mockResolvedValue(detalle({ Paradas: [] }));
    expect(await (await GET(get("?Id=11"))).json()).not.toHaveProperty("entregaEnLaCalle");
  });

  it("lo entregado en el momento: quién, el remito y los recibos (SPEC-CALLE-002 D9)", async () => {
    db.usuario.findMany.mockResolvedValue([{ Id: 40n, Nombre: "Pedro", Persona_Empleado: null }]);
    db.comprobante_CuentaCorriente.findMany.mockResolvedValue([
      { Id: 9n, Comprobante: { Numero: 4, Total: "24000" }, RendicionCalle: { Estado: "ABIERTA" } },
    ]);
    db.pedidoB2B.findFirst.mockResolvedValue(
      detalle({
        EntregadoEnCalle: true,
        FechaEntregaCalle: new Date("2026-12-28T15:00:00Z"),
        EntregadoPorUsuarioId: 40n,
        PapelesPendientes: true,
        RemitoEntrega: { Id: 77n, Numero: 3, Total: "24000" },
      }),
    );
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.entregadoEnElMomento).toEqual({
      por: "Pedro",
      fecha: "2026-12-28T15:00:00.000Z",
      papelesPendientes: true,
      remito: { id: 77, numero: 3, total: 24000 },
      cobros: [{ id: 9, numero: 4, total: 24000, rendido: false }],
    });
    // Todavía sin factura no hay aviso para compartir
    expect(b.textoAviso).toBeNull();

    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    expect(await (await GET(get("?Id=11"))).json()).not.toHaveProperty("entregadoEnElMomento");
  });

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

describe("GET /api/portal-proveedor/pedidos: diferencias de la recepción (SPEC-PROV-009 D10, D11)", () => {
  const FECHA_RECEPCION = new Date("2026-12-20T15:00:00Z");

  /** Los renglones de `detalle()` con lo que entregó el proveedor y lo que contó la tienda. */
  function conRecepcion(extra: Record<string, unknown> = {}) {
    const base = detalle({ Estado: "ENTREGADO" });
    return detalle({
      Estado: "ENTREGADO",
      RecepcionConfirmada: true,
      FechaRecepcion: FECHA_RECEPCION,
      EstadoDiferencia: "INFORMADA",
      ComentarioRechazo: null,
      NotaCreditoDiferenciaId: null,
      Detalles: [
        {
          ...base.Detalles[0],
          CantidadEntregada: "10",
          CantidadRecibida: "8",
          MotivoDiferenciaRecepcion: "ROTURA",
          ComentarioRecepcion: "Dos cajas llegaron rotas",
        },
        {
          ...base.Detalles[1],
          CantidadEntregada: "2",
          CantidadRecibida: null,
          MotivoDiferenciaRecepcion: null,
          ComentarioRecepcion: null,
        },
      ],
      ...extra,
    });
  }

  it("el detalle trae `recepcion` con lo que informó la tienda", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(conRecepcion());
    db.usuario.findMany.mockResolvedValue([]);

    const res = await GET(get("?Id=11"));
    const b = await res.json();

    expect(res.status).toBe(200);
    expect(b.recepcion).toEqual({
      confirmada: true,
      fecha: FECHA_RECEPCION.toISOString(),
      estadoDiferencia: "INFORMADA",
      comentarioRechazo: null,
      notaCreditoDiferenciaId: null,
      notaCreditoDiferenciaNumero: null,
    });
  });

  it("cada renglón trae lo entregado y lo que contó la tienda (null si no contó)", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(conRecepcion());
    db.usuario.findMany.mockResolvedValue([]);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.renglones[0]).toMatchObject({
      cantidadEntregada: 10,
      cantidadRecibida: 8,
      motivoRecepcion: "ROTURA",
      comentarioRecepcion: "Dos cajas llegaron rotas",
    });
    expect(b.renglones[1]).toMatchObject({
      cantidadEntregada: 2,
      cantidadRecibida: null,
      motivoRecepcion: null,
      comentarioRecepcion: null,
    });
  });

  it("una diferencia rechazada muestra el comentario del proveedor; una aceptada, la NC", async () => {
    db.usuario.findMany.mockResolvedValue([]);

    db.pedidoB2B.findFirst.mockResolvedValueOnce(
      conRecepcion({ EstadoDiferencia: "RECHAZADA", ComentarioRechazo: "La caja salió sana" }),
    );
    const rechazada = await (await GET(get("?Id=11"))).json();
    expect(rechazada.recepcion).toMatchObject({
      estadoDiferencia: "RECHAZADA",
      comentarioRechazo: "La caja salió sana",
      notaCreditoDiferenciaId: null,
    });

    db.pedidoB2B.findFirst.mockResolvedValueOnce(
      conRecepcion({ EstadoDiferencia: "ACEPTADA", NotaCreditoDiferenciaId: 600n }),
    );
    const aceptada = await (await GET(get("?Id=11"))).json();
    expect(aceptada.recepcion).toMatchObject({ estadoDiferencia: "ACEPTADA", notaCreditoDiferenciaId: 600 });
  });

  describe("número de la NC de la diferencia", () => {
    const aceptadaCon = (nc: Record<string, unknown> | null) =>
      conRecepcion({ EstadoDiferencia: "ACEPTADA", NotaCreditoDiferenciaId: 600n, NotaCreditoDiferencia: nc });

    it("con CAE es el número de ARCA: 0003-00000890", async () => {
      db.usuario.findMany.mockResolvedValue([]);
      db.pedidoB2B.findFirst.mockResolvedValue(
        aceptadaCon({
          TenantId: T,
          Numero: 41,
          FacturaElectronica: { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 3, CbteNumero: 890 },
        }),
      );

      const b = await (await GET(get("?Id=11"))).json();

      expect(b.recepcion.notaCreditoDiferenciaNumero).toBe("0003-00000890");
    });

    it("sin CAE es el número interno", async () => {
      db.usuario.findMany.mockResolvedValue([]);
      db.pedidoB2B.findFirst.mockResolvedValue(
        aceptadaCon({ TenantId: T, Numero: 41, FacturaElectronica: null }),
      );

      const b = await (await GET(get("?Id=11"))).json();

      expect(b.recepcion.notaCreditoDiferenciaNumero).toBe("00000041");
    });

    it("si todavía no hay NC (por emitir) viene null", async () => {
      db.usuario.findMany.mockResolvedValue([]);
      db.pedidoB2B.findFirst.mockResolvedValue(aceptadaCon(null));

      const b = await (await GET(get("?Id=11"))).json();

      expect(b.recepcion.notaCreditoDiferenciaNumero).toBeNull();
    });

    it("una NC de otro comercio nunca se muestra", async () => {
      db.usuario.findMany.mockResolvedValue([]);
      db.pedidoB2B.findFirst.mockResolvedValue(
        aceptadaCon({ TenantId: T + 1n, Numero: 41, FacturaElectronica: null }),
      );

      const b = await (await GET(get("?Id=11"))).json();

      expect(b.recepcion.notaCreditoDiferenciaNumero).toBeNull();
    });

    it("lee solo lo mínimo de la NC", async () => {
      db.usuario.findMany.mockResolvedValue([]);
      db.pedidoB2B.findFirst.mockResolvedValue(aceptadaCon(null));

      await GET(get("?Id=11"));

      const select = db.pedidoB2B.findFirst.mock.calls[0][0].select;
      expect(Object.keys(select.NotaCreditoDiferencia.select).sort()).toEqual(["FacturaElectronica", "Numero", "TenantId"]);
    });
  });

  it("sin recepción de la tienda: confirmada false y sin diferencia", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      conRecepcion({
        RecepcionConfirmada: false,
        FechaRecepcion: null,
        EstadoDiferencia: null,
        Detalles: detalle().Detalles.map((d) => ({
          ...d,
          CantidadEntregada: null,
          CantidadRecibida: null,
          MotivoDiferenciaRecepcion: null,
          ComentarioRecepcion: null,
        })),
      }),
    );
    db.usuario.findMany.mockResolvedValue([]);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.recepcion).toEqual({
      confirmada: false,
      fecha: null,
      estadoDiferencia: null,
      comentarioRechazo: null,
      notaCreditoDiferenciaId: null,
      notaCreditoDiferenciaNumero: null,
    });
    expect(b.renglones.every((r: { cantidadRecibida: number | null }) => r.cantidadRecibida === null)).toBe(true);
  });

  it("el detalle lee los campos de recepción y sigue filtrando por el proveedor de la sesión", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(conRecepcion());
    db.usuario.findMany.mockResolvedValue([]);

    await GET(get("?Id=11"));

    const args = db.pedidoB2B.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({ Id: 11n, ProveedorTenantId: T });
    expect(args.select).toMatchObject({
      RecepcionConfirmada: true,
      FechaRecepcion: true,
      EstadoDiferencia: true,
      ComentarioRechazo: true,
      NotaCreditoDiferenciaId: true,
    });
    expect(args.select.Detalles.select).toMatchObject({
      CantidadEntregada: true,
      CantidadRecibida: true,
      MotivoDiferenciaRecepcion: true,
      ComentarioRecepcion: true,
    });
  });

  it("la bandeja con ?conDiferencias=true deja solo las INFORMADA, sin perder el comercio de la sesión", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    const res = await GET(get("?conDiferencias=true"));

    expect(res.status).toBe(200);
    const where = { ProveedorTenantId: T, EstadoDiferencia: "INFORMADA" };
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual(where);
    expect(db.pedidoB2B.count).toHaveBeenCalledWith({ where });
  });

  it("?conDiferencias=true se combina con los demás filtros", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    await GET(get("?conDiferencias=true&estado=ENTREGADO&clienteId=40"));

    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: T,
      Estado: { in: ["ENTREGADO"] },
      PersonaClienteId: 40n,
      EstadoDiferencia: "INFORMADA",
    });
  });

  it("sin ?conDiferencias, o con false, no filtra por diferencia", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    await GET(get());
    await GET(get("?conDiferencias=false"));

    for (const [args] of db.pedidoB2B.findMany.mock.calls) {
      expect(args.where).toEqual({ ProveedorTenantId: T });
    }
  });

  it("?conDiferencias=quizas es 400 y no consulta", async () => {
    const res = await GET(get("?conDiferencias=quizas"));
    expect(res.status).toBe(400);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("cada fila de la bandeja trae su estadoDiferencia", async () => {
    db.pedidoB2B.count.mockResolvedValue(2);
    db.pedidoB2B.findMany.mockResolvedValue([
      fila({ Id: 1n, Estado: "ENTREGADO", EstadoDiferencia: "INFORMADA" }),
      fila({ Id: 2n, Estado: "ENTREGADO", EstadoDiferencia: null }),
    ]);

    const body = await (await GET(get("?conDiferencias=true"))).json();

    expect(body.data.map((f: { estadoDiferencia: string | null }) => f.estadoDiferencia)).toEqual(["INFORMADA", null]);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].select.EstadoDiferencia).toBe(true);
  });
});

/** Comprobante de la venta del pedido, tal como lo devuelve el `select`. */
function comprobante(extra: Record<string, unknown> = {}) {
  return {
    Id: 8n,
    Numero: 25,
    TipoComprobante: 1,
    Total: "11800.00",
    Fecha: new Date("2026-12-16T15:00:00Z"),
    EstaEliminado: false,
    FacturaElectronica: { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 1, CbteNumero: 123 },
    ...extra,
  };
}

/** Pedido facturado: renglón reducido y uno agregado al facturar. */
function facturado(extra: Record<string, unknown> = {}) {
  const base = detalle({ Estado: "FACTURADO", FormaEntrega: "REPARTO" });
  return detalle({
    Estado: "FACTURADO",
    FechaFacturacion: new Date("2026-12-16T15:00:00Z"),
    ComprobanteVentaId: 8n,
    ComprobanteVenta: comprobante(),
    UsuarioFacturacionId: 3n,
    Detalles: [
      { ...base.Detalles[0], CantidadReservada: "0", CantidadFacturada: "6" },
      {
        ...base.Detalles[1],
        Id: 3n,
        ArticuloId: 72n,
        DescripcionSnapshot: "Fanta 2,25 L",
        CantidadPedida: "0",
        CantidadReservada: "0",
        CantidadFacturada: "2",
        AgregadoAlFacturar: true,
        Subtotal: "400",
      },
    ],
    ...extra,
  });
}

describe("GET /api/portal-proveedor/pedidos?Id=: venta y reserva (SPEC-PROV-006)", () => {
  const usuarios = [
    { Id: 3n, Nombre: "lucia", Persona_Empleado: { Persona: { Nombre: "Lucía", Apellido: "Gómez" } } },
  ];
  const ENLACE = { Id: 1n, Token: "abcdefghijklmnopqrstuv", FechaCreacion: new Date(), Accesos: 0, UltimoAcceso: null };

  it("un pedido sin facturar no tiene venta ni texto de aviso", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue(usuarios);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.venta).toBeNull();
    expect(b.textoAviso).toBeNull();
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
    expect(b.renglones[0]).toMatchObject({ cantidadFacturada: 0, agregadoAlFacturar: false });
  });

  it("facturado: la factura con su número de ARCA, quién facturó y el link vigente", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(facturado());
    db.usuario.findMany.mockResolvedValue(usuarios);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.estado).toBe("FACTURADO");
    expect(b.venta).toEqual({
      comprobanteId: 8,
      numero: "0001-00000123",
      tipo: "Factura A",
      total: 11800,
      fecha: "2026-12-16T15:00:00.000Z",
      facturadoPor: "Lucía Gómez",
      link: "http://localhost/c/abcdefghijklmnopqrstuv",
      facturaPendiente: false,
      pago: { estado: "PAGADA", pendiente: 0 },
    });
    // Solo lee el link del comprobante de este proveedor: nunca crea uno
    expect(obtenerEnlaceVigente).toHaveBeenCalledWith(8n, T);
  });

  describe("estado de pago de la factura (SPEC-PROV-008, D10)", () => {
    const FACTURA = 8;
    const debe = (monto: number): MovimientoCtaCte => ({
      comprobanteId: FACTURA,
      fecha: new Date("2026-12-16T15:00:00Z"),
      tipo: "DEBE",
      monto,
      vencimiento: null,
    });
    const cobro = (monto: number): MovimientoCtaCte => ({
      comprobanteId: 900,
      fecha: new Date("2026-12-17T15:00:00Z"),
      tipo: "HABER",
      monto,
      vencimiento: null,
      facturaImputadaId: FACTURA,
    });
    // El cliente del pedido es la persona 40 (`fila`)
    const conMovimientos = (movimientos: MovimientoCtaCte[]) =>
      vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map([["40", movimientos]]));

    beforeEach(() => {
      db.pedidoB2B.findFirst.mockResolvedValue(facturado());
      db.usuario.findMany.mockResolvedValue(usuarios);
    });

    it("pagada: el cobro cubre la factura", async () => {
      conMovimientos([debe(11800), cobro(11800)]);
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta.pago).toEqual({ estado: "PAGADA", pendiente: 0 });
    });

    it("parcial: dice cuánto falta", async () => {
      conMovimientos([debe(11800), cobro(5000)]);
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta.pago).toEqual({ estado: "PARCIAL", pendiente: 6800 });
    });

    it("pendiente: nada cobrado", async () => {
      conMovimientos([debe(11800)]);
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta.pago).toEqual({ estado: "PENDIENTE", pendiente: 11800 });
    });

    it("pago anticipado o cobrado al facturar (sin parte en cuenta corriente): Pagada", async () => {
      db.pedidoB2B.findFirst.mockResolvedValue(facturado({ CondicionPago: "ANTICIPADO" }));
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta.pago).toEqual({ estado: "PAGADA", pendiente: 0 });
    });

    it("lee solo la cuenta corriente del proveedor de la sesión y del cliente del pedido", async () => {
      conMovimientos([debe(11800)]);
      await GET(get("?Id=11&tenantId=1&clienteId=99"));
      expect(leerMovimientosCtaCte).toHaveBeenCalledTimes(1);
      expect(vi.mocked(leerMovimientosCtaCte).mock.calls[0].slice(1)).toEqual([T, [40n]]);
    });

    it("sin factura no hay estado de pago y no se lee la cuenta corriente", async () => {
      db.pedidoB2B.findFirst.mockResolvedValue(detalle());
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta).toBeNull();
      expect(leerMovimientosCtaCte).not.toHaveBeenCalled();
    });

    it("una factura dada de baja no informa estado de pago", async () => {
      db.pedidoB2B.findFirst.mockResolvedValue(
        facturado({ ComprobanteVenta: comprobante({ EstaEliminado: true }) }),
      );
      const b = await (await GET(get("?Id=11"))).json();
      expect(b.venta.pago).toBeNull();
      expect(leerMovimientosCtaCte).not.toHaveBeenCalled();
    });
  });

  it("lo facturado frente a lo pedido, con el renglón agregado marcado", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(facturado());
    db.usuario.findMany.mockResolvedValue(usuarios);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.renglones[0]).toMatchObject({ cantidad: 10, reservada: 0, aReponer: 0, cantidadFacturada: 6, agregadoAlFacturar: false });
    expect(b.renglones[1]).toMatchObject({
      descripcion: "Fanta 2,25 L",
      cantidad: 0,
      cantidadFacturada: 2,
      agregadoAlFacturar: true,
    });
  });

  it("sin CAE usa el número interno y no inventa un link", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({
        AvisoFacturaPendiente: true,
        ComprobanteVenta: comprobante({
          FacturaElectronica: { Estado: "RECHAZADO", CAE: null, PuntoVenta: 1, CbteNumero: null },
        }),
      }),
    );
    db.usuario.findMany.mockResolvedValue(usuarios);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.venta).toMatchObject({ numero: "00000025", link: null, facturaPendiente: true });
    // Con la factura todavía sin autorizar no hay aviso para compartir
    expect(b.textoAviso).toBeNull();
  });

  it("un presupuesto (sin ARCA) muestra su número interno", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({ ComprobanteVenta: comprobante({ TipoComprobante: 4, FacturaElectronica: null }) }),
    );
    db.usuario.findMany.mockResolvedValue(usuarios);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.venta).toMatchObject({ tipo: "Presupuesto", numero: "00000025" });
  });

  it("un comprobante dado de baja no muestra link aunque haya uno", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({ ComprobanteVenta: comprobante({ EstaEliminado: true }) }),
    );
    db.usuario.findMany.mockResolvedValue(usuarios);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.venta.link).toBeNull();
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
  });

  it("textoAviso: el aviso con el nombre del proveedor y el link, para compartir por WhatsApp", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(facturado());
    db.usuario.findMany.mockResolvedValue(usuarios);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.textoAviso).toBe(
      "Distribuidora Norte: tu pedido PED-000123 fue facturado. Te avisamos el día de entrega. Factura: http://localhost/c/abcdefghijklmnopqrstuv",
    );
  });

  it("textoAviso de un pedido para retirar dice dónde", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(facturado({ FormaEntrega: "RETIRO" }));
    db.usuario.findMany.mockResolvedValue(usuarios);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.textoAviso).toContain("Listo para retirar en Casa Central");
  });

  it("textoAviso sin link (no se pudo crear) igual sale, sin la parte de la factura", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(facturado());
    db.usuario.findMany.mockResolvedValue(usuarios);
    const b = await (await GET(get("?Id=11"))).json();
    expect(b.textoAviso).toBe("Distribuidora Norte: tu pedido PED-000123 fue facturado. Te avisamos el día de entrega.");
  });

  it("reserva: cuándo vence en un pendiente, y vencida cuando la tarea la liberó", async () => {
    const vence = new Date("2026-12-19T02:59:59.999Z");
    db.usuario.findMany.mockResolvedValue(usuarios);

    db.pedidoB2B.findFirst.mockResolvedValue(detalle({ ReservaVenceEn: vence, ReservaVencida: false }));
    expect((await (await GET(get("?Id=11"))).json()).reserva).toEqual({ venceEn: vence.toISOString(), vencida: false });

    db.pedidoB2B.findFirst.mockResolvedValue(detalle({ ReservaVenceEn: vence, ReservaVencida: true }));
    expect((await (await GET(get("?Id=11"))).json()).reserva).toEqual({ venceEn: vence.toISOString(), vencida: true });

    // Sin vencimiento (vigencia 0) o ya facturado: nada que mostrar
    db.pedidoB2B.findFirst.mockResolvedValue(detalle({ ReservaVenceEn: null }));
    expect((await (await GET(get("?Id=11"))).json()).reserva).toEqual({ venceEn: null, vencida: false });
    db.pedidoB2B.findFirst.mockResolvedValue(facturado({ ReservaVenceEn: vence, ReservaVencida: true }));
    expect((await (await GET(get("?Id=11"))).json()).reserva).toEqual({ venceEn: null, vencida: false });
  });

  it("el select pide la factura, el facturador y las cantidades facturadas", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue([]);
    await GET(get("?Id=11"));
    const select = db.pedidoB2B.findFirst.mock.calls[0][0].select;
    expect(select).toMatchObject({
      ReservaVenceEn: true,
      ReservaVencida: true,
      UsuarioFacturacionId: true,
      AvisoFacturaPendiente: true,
      ComprobanteVenta: { select: expect.objectContaining({ Numero: true, FacturaElectronica: expect.anything() }) },
    });
    expect(select.Detalles.select).toMatchObject({ CantidadFacturada: true, AgregadoAlFacturar: true });
  });
});

describe("GET /api/portal-proveedor/pedidos: fecha de entrega (SPEC-PROV-007)", () => {
  const conFecha = (extra: Record<string, unknown> = {}) => ({
    FechaEntregaEstimada: new Date("2026-12-11T00:00:00.000Z"),
    ZonaRepartoId: 7n,
    ZonaReparto: { Nombre: "Centro" },
    ...extra,
  });

  it("cada fila de la bandeja trae la fecha, la zona y el texto", async () => {
    db.pedidoB2B.count.mockResolvedValue(2);
    db.pedidoB2B.findMany.mockResolvedValue([
      fila(conFecha()),
      fila({ Id: 12n, FormaEntrega: "RETIRO", ...conFecha({ ZonaRepartoId: null, ZonaReparto: null }) }),
    ]);

    const body = await (await GET(get())).json();

    expect(body.data[0].entrega).toEqual({
      fecha: "2026-12-11",
      zonaId: 7,
      zonaNombre: "Centro",
      texto: "Entrega estimada: viernes 11/12",
    });
    expect(body.data[1].entrega).toEqual({
      fecha: "2026-12-11",
      zonaId: null,
      zonaNombre: null,
      texto: "Para retirar desde el viernes 11/12",
    });
  });

  it("un reparto con fecha pero sin zona (fuera de zona) se marca aproximada", async () => {
    db.pedidoB2B.count.mockResolvedValue(1);
    db.pedidoB2B.findMany.mockResolvedValue([fila(conFecha({ ZonaRepartoId: null, ZonaReparto: null }))]);

    const body = await (await GET(get())).json();

    expect(body.data[0].entrega.texto).toBe("Entrega estimada: viernes 11/12 (aproximada)");
  });

  it("el select pide la fecha y el nombre de la zona", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    await GET(get());

    const select = db.pedidoB2B.findMany.mock.calls[0][0].select;
    expect(select).toMatchObject({
      FechaEntregaEstimada: true,
      ZonaRepartoId: true,
      ZonaReparto: { select: { Nombre: true } },
    });
  });

  it("?zonaId= filtra por zona sin perder el comercio de la sesión", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    const res = await GET(get("?zonaId=7&estado=PENDIENTE"));

    expect(res.status).toBe(200);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: T,
      Estado: { in: ["PENDIENTE"] },
      ZonaRepartoId: 7n,
    });
  });

  it.each(["abc", "0", "-1", "1.5"])("?zonaId=%s no es un entero positivo: 400", async (zona) => {
    const res = await GET(get(`?zonaId=${zona}`));

    expect(res.status).toBe(400);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("?sortBy=fechaEntrega ordena por la fecha de entrega, los que no tienen al final", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    await GET(get("?sortBy=fechaEntrega"));
    await GET(get("?sortBy=fechaEntrega&sortOrder=desc"));

    expect(db.pedidoB2B.findMany.mock.calls[0][0].orderBy).toEqual([
      { FechaEntregaEstimada: { sort: "asc", nulls: "last" } },
      { FechaCreacion: "desc" },
      { Id: "desc" },
    ]);
    expect(db.pedidoB2B.findMany.mock.calls[1][0].orderBy[0]).toEqual({
      FechaEntregaEstimada: { sort: "desc", nulls: "last" },
    });
  });

  it("sin sortBy el orden de siempre: el más nuevo primero", async () => {
    db.pedidoB2B.count.mockResolvedValue(0);
    db.pedidoB2B.findMany.mockResolvedValue([]);

    await GET(get());

    expect(db.pedidoB2B.findMany.mock.calls[0][0].orderBy).toEqual([{ FechaCreacion: "desc" }, { Id: "desc" }]);
  });

  it("un orden inválido es 400", async () => {
    expect((await GET(get("?sortBy=total"))).status).toBe(400);
    expect((await GET(get("?sortBy=fechaEntrega&sortOrder=arriba"))).status).toBe(400);
    expect(db.pedidoB2B.findMany).not.toHaveBeenCalled();
  });

  it("el detalle trae la entrega y la pide en el select", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle(conFecha()));
    db.usuario.findMany.mockResolvedValue([]);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.entrega).toEqual({
      fecha: "2026-12-11",
      zonaId: 7,
      zonaNombre: "Centro",
      texto: "Entrega estimada: viernes 11/12",
    });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].select).toMatchObject({
      FechaEntregaEstimada: true,
      ZonaReparto: { select: { Nombre: true } },
    });
  });

  it("R6: el detalle sin zonas no tiene fecha", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue([]);

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.entrega).toEqual({ fecha: null, zonaId: null, zonaNombre: null, texto: null });
  });
});

describe("GET /api/portal-proveedor/pedidos?Id=: textoAviso con la fecha (SPEC-PROV-007 D8)", () => {
  const ENLACE = { Id: 1n, Token: "abcdefghijklmnopqrstuv", FechaCreacion: new Date(), Accesos: 0, UltimoAcceso: null };
  const eventosFacturado = (extra: Array<{ Id: bigint; Accion: string }> = []) =>
    [
      { Id: 1n, Accion: "ENVIAR" },
      { Id: 10n, Accion: "FACTURAR" },
      ...extra,
    ].map((e) => ({
      ...e,
      Fecha: new Date("2026-12-16T12:00:00Z"),
      EstadoAnterior: null,
      EstadoNuevo: null,
      UsuarioId: null,
      ComprobanteId: null,
      RepartoId: null,
      Detalle: null,
      VisibleTienda: true,
    }));

  beforeEach(() => {
    db.usuario.findMany.mockResolvedValue([]);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);
  });

  it("dice el día de entrega", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({
        FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"),
        Eventos: eventosFacturado(),
      }),
    );

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.textoAviso).toBe(
      "Distribuidora Norte: tu pedido PED-000123 fue facturado. Llega el martes 15/12. Factura: http://localhost/c/abcdefghijklmnopqrstuv",
    );
  });

  it("si la fecha se corrió al facturar, lo cuenta", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({
        FechaEntregaEstimada: new Date("2026-12-17T00:00:00.000Z"),
        Eventos: eventosFacturado([{ Id: 11n, Accion: "FECHA_ENTREGA" }]),
      }),
    );

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.textoAviso).toContain("Cambió la fecha de entrega: ahora llega el jueves 17/12.");
  });

  it("para retirar, desde el día en el depósito", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(
      facturado({
        FormaEntrega: "RETIRO",
        FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"),
        Eventos: eventosFacturado(),
      }),
    );

    const b = await (await GET(get("?Id=11"))).json();

    expect(b.textoAviso).toContain("Listo para retirar en Casa Central desde el martes 15/12.");
  });
});

describe("GET /api/portal-proveedor/pedidos?Id=&paraVenta=true (SPEC-PROV-006 D1)", () => {
  const DATOS = { pedido: { id: 11, facturable: true }, renglones: [] };

  it("devuelve lo que precarga el POS, del comercio de la sesión", async () => {
    vi.mocked(datosParaVenta).mockResolvedValue(DATOS as never);
    const res = await GET(get("?Id=11&paraVenta=true"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DATOS);
    expect(datosParaVenta).toHaveBeenCalledWith(prisma, { tenantId: T, pedidoId: 11 });
    // No arma el detalle completo
    expect(db.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });

  it("pide pedidos_b2b:get y tipo PROVEEDOR; una tienda recibe 403", async () => {
    vi.mocked(datosParaVenta).mockResolvedValue(DATOS as never);
    await GET(get("?Id=11&paraVenta=true"));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );

    sesion("TIENDA");
    vi.mocked(datosParaVenta).mockClear();
    expect((await GET(get("?Id=11&paraVenta=true"))).status).toBe(403);
    expect(datosParaVenta).not.toHaveBeenCalled();
  });

  it("un pedido de otro comercio es 404 (lo resuelve datosParaVenta con el tenant)", async () => {
    vi.mocked(datosParaVenta).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    expect((await GET(get("?Id=99&paraVenta=true"))).status).toBe(404);
  });

  it("sin Id es 400", async () => {
    const res = await GET(get("?paraVenta=true"));
    expect(res.status).toBe(400);
    expect(datosParaVenta).not.toHaveBeenCalled();
  });

  it("paraVenta=false devuelve el detalle de siempre", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(detalle());
    db.usuario.findMany.mockResolvedValue([]);
    const res = await GET(get("?Id=11&paraVenta=false"));
    expect(res.status).toBe(200);
    expect(datosParaVenta).not.toHaveBeenCalled();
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

  it("VOLVER_A_RESERVAR (D13) reserva de nuevo y responde lo reservado frente a lo pedido", async () => {
    const resultado = {
      id: 11,
      numeroTexto: "PED-000123",
      reservaVenceEn: "2026-12-19T02:59:59.999Z",
      renglones: [{ articuloId: 70, descripcion: "Coca-Cola", cantidad: 5, reservada: 3, aReponer: 2 }],
      hayAReponer: true,
    };
    vi.mocked(volverAReservar).mockResolvedValue(resultado as never);

    const res = await PATCH(enviar("PATCH", { id: "11", accion: "VOLVER_A_RESERVAR" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ estado: "PENDIENTE", ...resultado });
    expect(volverAReservar).toHaveBeenCalledWith(prisma, {
      pedidoId: 11n,
      tenantId: T,
      usuarioId: BigInt(USUARIO),
    });
    expect(aceptarPedido).not.toHaveBeenCalled();
  });

  it("VOLVER_A_RESERVAR pide pedidos_b2b:set; una tienda recibe 403", async () => {
    vi.mocked(volverAReservar).mockResolvedValue({ id: 11 } as never);
    await PATCH(enviar("PATCH", { id: 11, accion: "VOLVER_A_RESERVAR" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
    sesion("TIENDA");
    vi.mocked(volverAReservar).mockClear();
    expect((await PATCH(enviar("PATCH", { id: 11, accion: "VOLVER_A_RESERVAR" }))).status).toBe(403);
    expect(volverAReservar).not.toHaveBeenCalled();
  });

  it("VOLVER_A_RESERVAR: 404 si no es del proveedor y 409 si la reserva no venció o no está pendiente", async () => {
    vi.mocked(volverAReservar).mockRejectedValueOnce(createError.notFound("Pedido no encontrado"));
    expect((await PATCH(enviar("PATCH", { id: 99, accion: "VOLVER_A_RESERVAR" }))).status).toBe(404);

    vi.mocked(volverAReservar).mockRejectedValueOnce(
      createError.conflict("La reserva de este pedido no está vencida: no hace falta volver a reservar"),
    );
    expect((await PATCH(enviar("PATCH", { id: 11, accion: "VOLVER_A_RESERVAR" }))).status).toBe(409);
  });

  it("VOLVER_A_RESERVAR no acepta datos de más: 400", async () => {
    for (const extra of [{ tenantId: 99 }, { motivo: "x" }, { estado: "PENDIENTE" }]) {
      expect((await PATCH(enviar("PATCH", { id: 11, accion: "VOLVER_A_RESERVAR", ...extra }))).status).toBe(400);
    }
    expect(volverAReservar).not.toHaveBeenCalled();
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

describe("promociones en el detalle (SPEC-PROV-013)", () => {
  it("cada renglón trae precio de lista, promoción y porcentaje; null en los pedidos viejos", async () => {
    const [base, viejo] = detalle().Detalles;
    db.pedidoB2B.findFirst.mockResolvedValue(
      detalle({
        Detalles: [
          { ...base, PrecioListaSnapshot: "1250", PorcentajeDescuento: "20", Promocion: { Nombre: "Promo gaseosas" } },
          viejo,
        ],
      }),
    );
    db.usuario.findMany.mockResolvedValue([]);

    const { renglones } = await (await GET(get("?Id=11"))).json();

    expect(renglones[0]).toMatchObject({
      precioLista: 1250,
      promocion: { nombre: "Promo gaseosas" },
      porcentaje: 20,
    });
    expect(renglones[1]).toMatchObject({ precioLista: null, promocion: null, porcentaje: null });
  });
});
