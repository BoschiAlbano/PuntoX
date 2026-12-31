/**
 * Tests de GET/POST/PATCH /api/marketplace/pedidos (SPEC-PROV-005, §5.2, D9, D19, R2, R4;
 * SPEC-PROV-006, D10, D11: la factura del pedido).
 * getAuthContext, Prisma, `enviarPedido`/`cancelarPedido`, el nombre del proveedor y los links
 * de comprobantes se mockean; el estado, el número, Zod y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import { cancelarPedido, enviarPedido } from "@/lib/pedidos/crearPedido";
import { obtenerEnlaceVigente } from "@/lib/comprobantes/enlaces";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { leerMovimientosCtaCte, type MovimientoCtaCte } from "@/lib/cuentaCorriente";
import prisma from "@/DB/prisma";
import { GET, PATCH, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { pedidoB2B: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() } },
}));
vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));
vi.mock("@/lib/pedidos/carrito", () => ({ nombreDelProveedor: vi.fn() }));
vi.mock("@/lib/comprobantes/enlaces", () => ({ obtenerEnlaceVigente: vi.fn() }));
vi.mock("@/lib/pedidos/crearPedido", () => ({
  enviarPedido: vi.fn(),
  cancelarPedido: vi.fn(),
}));

const URL = "http://localhost/api/marketplace/pedidos";
const TIENDA = 7;
const USUARIO = 3;

const getReq = (qs = "") => new NextRequest(`${URL}${qs}`);
const enviar = (metodo: "POST" | "PATCH", body: unknown) =>
  new NextRequest(URL, {
    method: metodo,
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const FECHA = new Date("2026-12-16T12:00:00Z");

/** Fila de la lista, con un renglón que descuenta stock (pedido 10, reservado 6). */
const fila = (extra: Record<string, unknown> = {}) => ({
  Id: 100n,
  NumeroPedido: 12,
  ProveedorTenantId: 9n,
  Origen: "MARKETPLACE",
  Estado: "PENDIENTE",
  CondicionPago: "CONTRA_ENTREGA",
  FormaEntrega: "REPARTO",
  Total: "24000.50",
  MotivoRechazo: null,
  FechaCreacion: FECHA,
  ReservaVencida: false,
  Detalles: [
    { ArticuloId: 20n, CantidadPedida: "10", CantidadReservada: "6", Articulo: { DescuentaStock: true } },
    { ArticuloId: 21n, CantidadPedida: "4", CantidadReservada: "0", Articulo: { DescuentaStock: false } },
  ],
  ...extra,
});

const detalleGuardado = (extra: Record<string, unknown> = {}) => ({
  Id: 100n,
  NumeroPedido: 12,
  ProveedorTenantId: 9n,
  PersonaClienteId: 11n,
  Origen: "MARKETPLACE",
  Estado: "PENDIENTE",
  CondicionPago: "CONTRA_ENTREGA",
  FormaEntrega: "REPARTO",
  Total: "24000.50",
  MontoMinimoAplicado: "10000",
  NotasTienda: "Tocar timbre",
  MotivoRechazo: null,
  FechaCreacion: FECHA,
  FechaAceptacion: null,
  ReservaVencida: false,
  AvisoFacturaPendiente: false,
  ComprobanteVenta: null,
  SucursalEntrega: { Id: 5n, Nombre: "Casa Central", Direccion: "Calle 1" },
  Deposito: { Id: 40n, Nombre: "Depósito Norte", Direccion: "Ruta 9" },
  Detalles: [
    {
      Id: 1n,
      ArticuloId: 20n,
      CodigoSnapshot: 77,
      DescripcionSnapshot: "Yerba 1kg",
      NombreUnidadVentaSnapshot: "Caja",
      UnidadesPorBultoSnapshot: 12,
      CantidadPedida: "10",
      CantidadReservada: "6",
      CantidadFacturada: "0",
      AgregadoAlFacturar: false,
      PrecioListaSnapshot: null,
      PorcentajeDescuento: null,
      Promocion: null,
      PrecioUnitario: "2000",
      Subtotal: "20000",
      Articulo: { DescuentaStock: true },
    },
    {
      Id: 2n,
      ArticuloId: 21n,
      CodigoSnapshot: 78,
      DescripcionSnapshot: "Servicio",
      NombreUnidadVentaSnapshot: "Unidad",
      UnidadesPorBultoSnapshot: 1,
      CantidadPedida: "2",
      CantidadReservada: "0",
      CantidadFacturada: "0",
      AgregadoAlFacturar: false,
      PrecioListaSnapshot: null,
      PorcentajeDescuento: null,
      Promocion: null,
      PrecioUnitario: "2000",
      Subtotal: "4000.50",
      Articulo: { DescuentaStock: false },
    },
  ],
  Eventos: [
    { Id: 1n, Fecha: FECHA, Accion: "ENVIAR", EstadoNuevo: "EN_REVISION", Detalle: "Debe $5.000 vencido" },
    { Id: 2n, Fecha: FECHA, Accion: "ACEPTAR", EstadoNuevo: "PENDIENTE", Detalle: "Sin reserva (a reponer): 4 de Yerba" },
  ],
  ...extra,
});

const PEDIDO_CREADO = {
  id: 100,
  numero: 12,
  numeroTexto: "PED-000012",
  estado: "PENDIENTE",
  enRevision: false,
  motivoRevision: null,
  detalleRevision: null,
  total: 24000.5,
  montoMinimo: 10000,
  renglones: [],
  hayAReponer: false,
};

const CUERPO = {
  proveedorId: 9,
  renglones: [{ articuloId: 20, cantidad: 10 }],
  condicionPago: "CONTRA_ENTREGA",
  sucursalEntregaId: 5,
  notas: "Tocar timbre",
  formaEntrega: "RETIRO",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: TIENDA, usuarioId: USUARIO } as never);
  vi.mocked(nombreDelProveedor).mockResolvedValue("Distribuidora Norte");
  vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(1);
  vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([fila()] as never);
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(detalleGuardado() as never);
  vi.mocked(obtenerEnlaceVigente).mockResolvedValue(null);
  vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map());
  vi.mocked(enviarPedido).mockResolvedValue(PEDIDO_CREADO as never);
  vi.mocked(cancelarPedido).mockResolvedValue({
    id: 100,
    numeroTexto: "PED-000012",
    estado: "CANCELADO",
  });
});

describe("permisos y tipo de comercio", () => {
  it("GET pide marketplace:get y tipo TIENDA", async () => {
    await GET(getReq());

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
  });

  it.each([
    ["POST", () => POST(enviar("POST", CUERPO))],
    ["PATCH", () => PATCH(enviar("PATCH", { id: 100, accion: "CANCELAR" }))],
  ])("%s pide marketplace:set y tipo TIENDA", async (_metodo, llamar) => {
    await llamar();

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
  });

  it("un proveedor recibe 403 en los tres métodos y no se toca nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const respuestas = await Promise.all([
      GET(getReq()),
      POST(enviar("POST", CUERPO)),
      PATCH(enviar("PATCH", { id: 100, accion: "CANCELAR" })),
    ]);

    expect(respuestas.map((r) => r.status)).toEqual([403, 403, 403]);
    expect(prisma.pedidoB2B.findMany).not.toHaveBeenCalled();
    expect(enviarPedido).not.toHaveBeenCalled();
    expect(cancelarPedido).not.toHaveBeenCalled();
  });
});

describe("GET lista", () => {
  it("filtra siempre por la tienda de la sesión y pagina con los valores por defecto", async () => {
    const res = await GET(getReq());

    expect(res.status).toBe(200);
    const esperado = { TiendaTenantId: 7n };
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({ where: esperado });
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]).toMatchObject({
      where: esperado,
      skip: 0,
      take: 10,
      orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
    });
    const json = await res.json();
    expect(json.pagination).toMatchObject({ total: 1, page: 1, limit: 10, totalPages: 1 });
  });

  it("suma `sinConfirmar` (D12) al lado de data y pagination, siempre de toda la tienda", async () => {
    // Primer count: el total de la lista (filtrada); segundo: los entregados sin confirmar
    vi.mocked(prisma.pedidoB2B.count).mockImplementation((async (args: { where: Record<string, unknown> }) =>
      "RecepcionConfirmada" in args.where ? 4 : 1) as never);
    const res = await GET(getReq("?estado=PENDIENTE&proveedorId=9"));
    const json = await res.json();

    expect(json.sinConfirmar).toBe(4);
    expect(json.pagination.total).toBe(1);
    expect(Array.isArray(json.data)).toBe(true);
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({
      where: {
        TiendaTenantId: 7n,
        Estado: { in: ["ENTREGADO", "ENTREGADO_PARCIAL"] },
        RecepcionConfirmada: false,
      },
    });
  });

  it("cada fila trae `recepcionConfirmada` y `estadoDiferencia` para la marca \"Sin confirmar\"", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila({ Id: 1n, Estado: "ENTREGADO", RecepcionConfirmada: false, EstadoDiferencia: null }),
      fila({ Id: 2n, Estado: "ENTREGADO", RecepcionConfirmada: true, EstadoDiferencia: "INFORMADA" }),
    ] as never);
    const { data } = await (await GET(getReq())).json();

    expect(data[0]).toMatchObject({ recepcionConfirmada: false, estadoDiferencia: null });
    expect(data[1]).toMatchObject({ recepcionConfirmada: true, estadoDiferencia: "INFORMADA" });
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]?.select).toMatchObject({
      RecepcionConfirmada: true,
      EstadoDiferencia: true,
    });
  });

  it("un artículo partido en dos renglones por el tope de la promoción cuenta una vez", async () => {
    const renglon = { ArticuloId: 20n, CantidadReservada: "0", Articulo: { DescuentaStock: false } };
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila({ Detalles: [{ ...renglon, CantidadPedida: "10" }, { ...renglon, CantidadPedida: "2" }] }),
    ] as never);
    const { data } = await (await GET(getReq())).json();
    expect(data[0].cantidadRenglones).toBe(1);
  });

  it("devuelve cada pedido con su número, proveedor, estado y reponer", async () => {
    const res = await GET(getReq());
    const { data } = await res.json();

    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: 100,
      numero: 12,
      numeroTexto: "PED-000012",
      proveedor: { id: 9, nombre: "Distribuidora Norte" },
      estado: "PENDIENTE",
      estadoTexto: "Pendiente",
      resumen: { texto: "Pendiente · Sin factura" },
      total: 24000.5,
      cantidadRenglones: 2,
      // 10 pedidos y 6 reservados de un artículo que descuenta stock: 4 a reponer
      hayAReponer: true,
      condicionPago: "CONTRA_ENTREGA",
      formaEntrega: "REPARTO",
    });
  });

  it("un pedido en revisión no tiene nada a reponer y uno rechazado trae el motivo", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila({ Id: 101n, Estado: "EN_REVISION" }),
      fila({ Id: 102n, Estado: "RECHAZADO", MotivoRechazo: "Sin stock de la línea" }),
      fila({ Id: 103n, Estado: "PENDIENTE", MotivoRechazo: "no se muestra" }),
    ] as never);

    const { data } = await (await GET(getReq())).json();

    expect(data[0]).toMatchObject({ estado: "EN_REVISION", hayAReponer: false, motivoRechazo: null });
    expect(data[1]).toMatchObject({
      estado: "RECHAZADO",
      estadoTexto: "Rechazado",
      hayAReponer: false,
      motivoRechazo: "Sin stock de la línea",
    });
    expect(data[2].motivoRechazo).toBeNull();
  });

  it("filtra por estado (uno o varios) y por proveedor, sin perder la tienda", async () => {
    await GET(getReq("?estado=en_revision,PENDIENTE&proveedorId=9&page=2&limit=5"));

    const where = {
      TiendaTenantId: 7n,
      Estado: { in: ["EN_REVISION", "PENDIENTE"] },
      ProveedorTenantId: 9n,
    };
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({ where });
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]).toMatchObject({
      where,
      skip: 5,
      take: 5,
    });
  });

  it("pide el nombre de cada proveedor una sola vez", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila({ Id: 101n }),
      fila({ Id: 102n }),
      fila({ Id: 103n, ProveedorTenantId: 11n }),
    ] as never);

    await GET(getReq());

    expect(nombreDelProveedor).toHaveBeenCalledTimes(2);
  });

  it("el comercio sale de la sesión: un tiendaTenantId en la query se ignora", async () => {
    await GET(getReq("?tiendaTenantId=99&tenantId=99"));

    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]).toMatchObject({
      where: { TiendaTenantId: 7n },
    });
  });

  it("sin pedidos responde una lista vacía", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(0);
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([]);

    const json = await (await GET(getReq())).json();

    expect(json.data).toEqual([]);
    expect(json.pagination.total).toBe(0);
  });

  it.each([
    ["estado inválido", "?estado=INVENTADO"],
    ["id no numérico", "?proveedorId=abc"],
    ["límite mayor al máximo", "?limit=1000"],
    ["página en cero", "?page=0"],
    ["Id inválido", "?Id=abc"],
  ])("%s responde 400 sin consultar", async (_nombre, query) => {
    const res = await GET(getReq(query));

    expect(res.status).toBe(400);
    expect(prisma.pedidoB2B.findMany).not.toHaveBeenCalled();
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });
});

describe("GET ?Id= (detalle)", () => {
  it("busca el pedido por Id y por la tienda de la sesión", async () => {
    await GET(getReq("?Id=100"));

    expect(vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]).toMatchObject({
      where: { Id: 100n, TiendaTenantId: 7n },
    });
  });

  it("un pedido de otra tienda (o inexistente) responde 404", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(null);

    const res = await GET(getReq("?Id=555"));

    expect(res.status).toBe(404);
    expect(nombreDelProveedor).not.toHaveBeenCalled();
  });

  it("devuelve el número, el proveedor por su nombre y el estado con su texto", async () => {
    const json = await (await GET(getReq("?Id=100"))).json();

    expect(json).toMatchObject({
      id: 100,
      numeroTexto: "PED-000012",
      proveedor: { id: 9, nombre: "Distribuidora Norte" },
      estado: "PENDIENTE",
      estadoTexto: "Pendiente",
      resumen: { mercaderia: { estado: "PENDIENTE", texto: "Pendiente" } },
      total: 24000.5,
      montoMinimo: 10000,
      notas: "Tocar timbre",
      sucursalEntrega: { id: 5, nombre: "Casa Central", direccion: "Calle 1" },
    });
  });

  it("lo que queda a reponer conserva los 3 decimales (SPEC-STOCK-002)", async () => {
    const base = detalleGuardado();
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({
        Detalles: [{ ...base.Detalles[0], CantidadPedida: "1.000", CantidadReservada: "0.645" }],
      }) as never,
    );

    const { renglones } = await (await GET(getReq("?Id=100"))).json();

    expect(renglones[0]).toMatchObject({ cantidad: 1, reservada: 0.645, aReponer: 0.355 });
  });

  it("muestra por renglón lo pedido, lo reservado y lo que queda a reponer", async () => {
    const { renglones, hayAReponer } = await (await GET(getReq("?Id=100"))).json();

    expect(hayAReponer).toBe(true);
    expect(renglones[0]).toMatchObject({
      articuloId: 20,
      descripcion: "Yerba 1kg",
      unidadVenta: { nombre: "Caja", unidades: 12 },
      cantidad: 10,
      reservada: 6,
      aReponer: 4,
      precioUnitario: 2000,
      subtotal: 20000,
    });
    // STOCK-11: un artículo que no descuenta stock nunca queda a reponer
    expect(renglones[1]).toMatchObject({ cantidad: 2, reservada: 0, aReponer: 0 });
  });

  it("en revisión no hay nada reservado ni a reponer", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({ Estado: "EN_REVISION" }) as never,
    );

    const json = await (await GET(getReq("?Id=100"))).json();

    expect(json.estadoTexto).toBe("En revisión del proveedor");
    expect(json.hayAReponer).toBe(false);
    expect(json.renglones[0]).toMatchObject({ reservada: 0, aReponer: 0 });
  });

  it("rechazado muestra el motivo; cancelado no reserva nada", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({ Estado: "RECHAZADO", MotivoRechazo: "Sin stock" }) as never,
    );
    const rechazado = await (await GET(getReq("?Id=100"))).json();
    expect(rechazado).toMatchObject({ estadoTexto: "Rechazado", motivoRechazo: "Sin stock" });

    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({ Estado: "CANCELADO", MotivoRechazo: "no va" }) as never,
    );
    const cancelado = await (await GET(getReq("?Id=100"))).json();
    expect(cancelado.motivoRechazo).toBeNull();
    expect(cancelado.renglones[0]).toMatchObject({ reservada: 0, aReponer: 0 });
  });

  it("la línea de tiempo trae solo eventos visibles, sin usuarios y con el nombre del proveedor", async () => {
    const json = await (await GET(getReq("?Id=100"))).json();

    // Solo se piden los eventos VisibleTienda y no se selecciona ningún usuario
    const select = vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]?.select as {
      Eventos: { where: unknown; select: Record<string, unknown> };
    };
    expect(select.Eventos.where).toEqual({ VisibleTienda: true });
    expect(Object.keys(select.Eventos.select)).not.toContain("UsuarioId");
    expect(Object.keys(select.Eventos.select)).not.toContain("ComprobanteId");

    expect(json.lineaDeTiempo.map((e: { texto: string }) => e.texto)).toEqual([
      "Enviaste el pedido",
      "Distribuidora Norte aceptó el pedido",
    ]);
    expect(JSON.stringify(json)).not.toMatch(/usuario/i);
  });

  it("muestra el motivo de la revisión en el envío (1.7.4) y el detalle de la aceptación", async () => {
    const { lineaDeTiempo } = await (await GET(getReq("?Id=100"))).json();

    expect(lineaDeTiempo[0]).toMatchObject({ accion: "ENVIAR", detalle: "Debe $5.000 vencido" });
    expect(lineaDeTiempo[1]).toMatchObject({
      accion: "ACEPTAR",
      estadoNuevoTexto: "Pendiente",
      detalle: "Sin reserva (a reponer): 4 de Yerba",
    });
  });

  it("un pedido interno se ve en la línea de tiempo como cargado por el proveedor", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({
        Origen: "INTERNO",
        Eventos: [
          { Id: 1n, Fecha: FECHA, Accion: "CREAR_INTERNO", EstadoNuevo: "PENDIENTE", Detalle: null },
          { Id: 2n, Fecha: FECHA, Accion: "CANCELAR", EstadoNuevo: "CANCELADO", Detalle: null },
        ],
      }) as never,
    );

    const { lineaDeTiempo, origen } = await (await GET(getReq("?Id=100"))).json();

    expect(origen).toBe("INTERNO");
    expect(lineaDeTiempo.map((e: { texto: string }) => e.texto)).toEqual([
      "Distribuidora Norte cargó el pedido a tu nombre",
      "Cancelaste el pedido",
    ]);
  });

  it("una autoventa se cuenta como entregada en el momento, y deshacerla no muestra el detalle interno (SPEC-CALLE-004)", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({
        Origen: "AUTOVENTA",
        Eventos: [
          { Id: 1n, Fecha: FECHA, Accion: "AUTOVENTA", EstadoNuevo: "PENDIENTE", Detalle: "Remito N.º 52" },
          { Id: 2n, Fecha: FECHA, Accion: "DESHACER_ENTREGA", EstadoNuevo: "CANCELADO", Detalle: "Vuelve a la carga 5" },
        ],
      }) as never,
    );
    const { lineaDeTiempo } = await (await GET(getReq("?Id=100"))).json();
    expect(lineaDeTiempo).toMatchObject([
      { texto: "Distribuidora Norte te vendió y entregó la mercadería en el momento" },
      { texto: "Distribuidora Norte deshizo la entrega", detalle: null },
    ]);
  });

  it("el depósito solo se muestra si el pedido es de retiro", async () => {
    const reparto = await (await GET(getReq("?Id=100"))).json();
    expect(reparto.depositoRetiro).toBeNull();

    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({ FormaEntrega: "RETIRO" }) as never,
    );
    const retiro = await (await GET(getReq("?Id=100"))).json();
    expect(retiro).toMatchObject({
      formaEntrega: "RETIRO",
      depositoRetiro: { id: 40, nombre: "Depósito Norte", direccion: "Ruta 9" },
    });
  });
});

/** Comprobante de la venta del pedido, tal como lo devuelve el `select`. */
const comprobante = (extra: Record<string, unknown> = {}) => ({
  Id: 55n,
  Numero: 25,
  TipoComprobante: 2,
  Total: "22000.00",
  Fecha: new Date("2026-12-16T15:00:00Z"),
  EstaEliminado: false,
  FacturaElectronica: { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 3, CbteNumero: 99 },
  ...extra,
});

/** Pedido facturado: Yerba pedida 10 y facturada 8, y Fideos agregado al facturar. */
const facturado = (extra: Record<string, unknown> = {}) => {
  const base = detalleGuardado();
  return detalleGuardado({
    Estado: "FACTURADO",
    ComprobanteVenta: comprobante(),
    Detalles: [
      { ...base.Detalles[0], CantidadReservada: "0", CantidadFacturada: "8" },
      {
        ...base.Detalles[1],
        Id: 3n,
        ArticuloId: 22n,
        DescripcionSnapshot: "Fideos",
        CantidadPedida: "0",
        CantidadFacturada: "3",
        AgregadoAlFacturar: true,
      },
    ],
    Eventos: [
      { Id: 1n, Fecha: FECHA, Accion: "ENVIAR", EstadoNuevo: "PENDIENTE", Detalle: null },
      { Id: 2n, Fecha: FECHA, Accion: "FACTURAR", EstadoNuevo: "FACTURADO", Detalle: "Pedido facturado (comprobante 25)" },
    ],
    ...extra,
  });
};

const ENLACE = { Id: 1n, Token: "abcdefghijklmnopqrstuv", FechaCreacion: FECHA, Accesos: 0, UltimoAcceso: null };

describe("pedidos facturados (SPEC-PROV-006)", () => {
  it("la lista acepta el estado FACTURADO y cada fila dice si la reserva venció", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila({ Id: 101n, Estado: "FACTURADO", ReservaVencida: true }),
      fila({ Id: 102n, Estado: "PENDIENTE", ReservaVencida: true }),
      fila({ Id: 103n, Estado: "PENDIENTE", ReservaVencida: false }),
    ] as never);

    const res = await GET(getReq("?estado=facturado,PENDIENTE"));
    const { data } = await res.json();

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]).toMatchObject({
      where: { TiendaTenantId: 7n, Estado: { in: ["FACTURADO", "PENDIENTE"] } },
    });
    expect(data[0]).toMatchObject({ estado: "FACTURADO", estadoTexto: "Facturado", reservaVencida: false, hayAReponer: false });
    expect(data[1]).toMatchObject({ reservaVencida: true });
    expect(data[2]).toMatchObject({ reservaVencida: false });
  });

  it("un pedido sin facturar no trae factura y no busca ningún link", async () => {
    const json = await (await GET(getReq("?Id=100"))).json();

    expect(json.factura).toBeNull();
    expect(json.reservaVencida).toBe(false);
    expect(json.renglones[0]).toMatchObject({ cantidadFacturada: 0, agregadoAlFacturar: false });
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
  });

  it("facturado: la factura con su número, total, fecha y link", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);

    const json = await (await GET(getReq("?Id=100"))).json();

    expect(json).toMatchObject({ estado: "FACTURADO", estadoTexto: "Facturado", hayAReponer: false });
    expect(json.factura).toEqual({
      numero: "0003-00000099",
      tipo: "Factura B",
      total: 22000,
      fecha: "2026-12-16T15:00:00.000Z",
      link: "http://localhost/c/abcdefghijklmnopqrstuv",
      corrigiendo: false,
      pago: { estado: "PAGADA", pendiente: 0 },
    });
    // El link es del comprobante del proveedor del pedido, no de la tienda
    expect(obtenerEnlaceVigente).toHaveBeenCalledWith(55n, 9n);
  });

  describe("estado de pago de la factura (SPEC-PROV-008, D10)", () => {
    const FACTURA = 55;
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
    const conMovimientos = (movimientos: MovimientoCtaCte[]) =>
      vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map([["11", movimientos]]));

    beforeEach(() => {
      vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);
    });

    it("pagada: el cobro cubre la factura", async () => {
      conMovimientos([debe(22000), cobro(22000)]);

      const { factura } = await (await GET(getReq("?Id=100"))).json();

      expect(factura.pago).toEqual({ estado: "PAGADA", pendiente: 0 });
    });

    it("parcial: dice cuánto falta", async () => {
      conMovimientos([debe(22000), cobro(10000)]);

      const { factura } = await (await GET(getReq("?Id=100"))).json();

      expect(factura.pago).toEqual({ estado: "PARCIAL", pendiente: 12000 });
    });

    it("pendiente: nada cobrado", async () => {
      conMovimientos([debe(22000)]);

      const { factura } = await (await GET(getReq("?Id=100"))).json();

      expect(factura.pago).toEqual({ estado: "PENDIENTE", pendiente: 22000 });
    });

    it("lee la cuenta corriente solo del proveedor y del cliente del pedido, no de la query", async () => {
      conMovimientos([debe(22000)]);

      await GET(getReq("?Id=100&tenantId=1&clienteId=99&proveedorId=5"));

      expect(leerMovimientosCtaCte).toHaveBeenCalledTimes(1);
      expect(vi.mocked(leerMovimientosCtaCte).mock.calls[0].slice(1)).toEqual([9n, [11n]]);
    });

    it("sin factura no hay estado de pago y no se lee la cuenta corriente", async () => {
      vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(detalleGuardado() as never);

      const json = await (await GET(getReq("?Id=100"))).json();

      expect(json.factura).toBeNull();
      expect(leerMovimientosCtaCte).not.toHaveBeenCalled();
    });

    it("una factura dada de baja no informa estado de pago", async () => {
      vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
        facturado({ ComprobanteVenta: comprobante({ EstaEliminado: true }) }) as never,
      );

      const { factura } = await (await GET(getReq("?Id=100"))).json();

      expect(factura.pago).toBeNull();
      expect(leerMovimientosCtaCte).not.toHaveBeenCalled();
    });
  });

  it("lo facturado frente a lo pedido, con los artículos que agregó el proveedor", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);

    const { renglones } = await (await GET(getReq("?Id=100"))).json();

    expect(renglones[0]).toMatchObject({
      descripcion: "Yerba 1kg",
      cantidad: 10,
      reservada: 0,
      aReponer: 0,
      cantidadFacturada: 8,
      agregadoAlFacturar: false,
    });
    expect(renglones[1]).toMatchObject({
      descripcion: "Fideos",
      cantidad: 0,
      cantidadFacturada: 3,
      agregadoAlFacturar: true,
    });
  });

  it("con el aviso pendiente (ARCA no autorizó): 'se está corrigiendo' y sin link", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      facturado({
        AvisoFacturaPendiente: true,
        ComprobanteVenta: comprobante({
          FacturaElectronica: { Estado: "RECHAZADO", CAE: null, PuntoVenta: 3, CbteNumero: null },
        }),
      }) as never,
    );
    // Aunque exista un link (por ejemplo, creado a mano), la tienda no lo ve hasta el aviso
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);

    const { factura } = await (await GET(getReq("?Id=100"))).json();

    expect(factura).toMatchObject({ numero: "00000025", link: null, corrigiendo: true });
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
  });

  it("un presupuesto o remito (sin ARCA) se muestra con su número interno y su link", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      facturado({ ComprobanteVenta: comprobante({ TipoComprobante: 5, FacturaElectronica: null }) }) as never,
    );
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);

    const { factura } = await (await GET(getReq("?Id=100"))).json();

    expect(factura).toMatchObject({ tipo: "Remito", numero: "00000025", corrigiendo: false });
    expect(factura.link).toBe("http://localhost/c/abcdefghijklmnopqrstuv");
  });

  it("sin link vigente (todavía no se creó) la factura sale sin link y sin 'corrigiendo'", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);

    const { factura } = await (await GET(getReq("?Id=100"))).json();

    expect(factura).toMatchObject({ link: null, corrigiendo: false });
  });

  it("reservaVencida solo cuenta en un pedido pendiente", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(detalleGuardado({ ReservaVencida: true }) as never);
    expect((await (await GET(getReq("?Id=100"))).json()).reservaVencida).toBe(true);

    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado({ ReservaVencida: true }) as never);
    expect((await (await GET(getReq("?Id=100"))).json()).reservaVencida).toBe(false);
  });

  it("la línea de tiempo dice que el proveedor facturó, sin el número interno del comprobante", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);

    const { lineaDeTiempo } = await (await GET(getReq("?Id=100"))).json();

    expect(lineaDeTiempo[1]).toMatchObject({
      accion: "FACTURAR",
      texto: "Distribuidora Norte facturó el pedido",
      estadoNuevoTexto: "Facturado",
      detalle: null,
    });
  });

  it("R6: no expone quién facturó, notas internas ni el id del comprobante interno", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(facturado() as never);
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);

    const json = await (await GET(getReq("?Id=100"))).json();
    const select = vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]?.select as Record<string, unknown>;

    for (const campo of ["UsuarioFacturacionId", "NotasProveedor", "UsuarioCreadorId", "UsuarioAceptacionId", "FechaFacturacion"]) {
      expect(Object.keys(select)).not.toContain(campo);
    }
    expect(JSON.stringify(json)).not.toMatch(/usuario|facturadoPor|notasProveedor|comprobanteId/i);
  });

  it("el link se busca solo en un pedido de la tienda de la sesión", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(null);

    const res = await GET(getReq("?Id=100"));

    expect(res.status).toBe(404);
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
  });
});

describe("POST (enviar)", () => {
  it("envía con la tienda y el usuario de la sesión y responde 201", async () => {
    const res = await POST(enviar("POST", CUERPO));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ pedido: PEDIDO_CREADO });
    expect(enviarPedido).toHaveBeenCalledWith(prisma, {
      tiendaTenantId: 7,
      usuarioId: 3,
      proveedorId: 9,
      renglones: [{ articuloId: 20, cantidad: 10 }],
      condicionPago: "CONTRA_ENTREGA",
      sucursalEntregaId: 5,
      notas: "Tocar timbre",
      formaEntrega: "RETIRO",
    });
  });

  it("la forma de entrega por defecto es REPARTO y las notas son opcionales", async () => {
    await POST(
      enviar("POST", {
        proveedorId: "9",
        renglones: [{ articuloId: "20", cantidad: 1 }],
        condicionPago: "CTA_CTE",
        sucursalEntregaId: "5",
      }),
    );

    expect(enviarPedido).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        proveedorId: 9,
        sucursalEntregaId: 5,
        notas: undefined,
        formaEntrega: "REPARTO",
        renglones: [{ articuloId: 20, cantidad: 1 }],
      }),
    );
  });

  it("R2: precios, totales, disponible o tenantId en el body se rechazan y no se envía", async () => {
    const extras = [
      { total: 1 },
      { precioUnitario: 1 },
      { disponible: 999 },
      { tiendaTenantId: 99 },
      { tenantId: 99 },
      { estado: "PENDIENTE" },
    ];
    for (const extra of extras) {
      const res = await POST(enviar("POST", { ...CUERPO, ...extra }));
      expect(res.status).toBe(400);
    }
    const conPrecioEnRenglon = await POST(
      enviar("POST", {
        ...CUERPO,
        renglones: [{ articuloId: 20, cantidad: 1, precioUnitario: 1 }],
      }),
    );
    expect(conPrecioEnRenglon.status).toBe(400);
    expect(enviarPedido).not.toHaveBeenCalled();
  });

  it.each([
    ["sin renglones", { renglones: [] }],
    ["sin condición de pago", { condicionPago: undefined }],
    ["condición inválida", { condicionPago: "FIADO" }],
    ["sin sucursal de entrega", { sucursalEntregaId: undefined }],
    ["forma de entrega inválida", { formaEntrega: "DRON" }],
    ["notas demasiado largas", { notas: "x".repeat(501) }],
    ["cantidad en cero", { renglones: [{ articuloId: 20, cantidad: 0 }] }],
  ])("%s responde 400 y no envía", async (_nombre, extra) => {
    const res = await POST(enviar("POST", { ...CUERPO, ...extra }));

    expect(res.status).toBe(400);
    expect(enviarPedido).not.toHaveBeenCalled();
  });

  it("un body que no es JSON responde 400", async () => {
    const res = await POST(enviar("POST", "no es json"));

    expect(res.status).toBe(400);
    expect(enviarPedido).not.toHaveBeenCalled();
  });

  it("el error de enviarPedido sube con su código: monto mínimo o stock, 400", async () => {
    vi.mocked(enviarPedido).mockRejectedValue(
      createError.validation("Te faltan $12.400 para el mínimo de $100.000"),
    );

    const res = await POST(enviar("POST", CUERPO));

    expect(res.status).toBe(400);
  });

  it("un vínculo que no deja pedir responde 409", async () => {
    vi.mocked(enviarPedido).mockRejectedValue(createError.conflict("El vínculo está suspendido"));

    const res = await POST(enviar("POST", CUERPO));

    expect(res.status).toBe(409);
  });

  it("un proveedor sin vínculo responde 404", async () => {
    vi.mocked(enviarPedido).mockRejectedValue(createError.notFound("Proveedor no encontrado"));

    const res = await POST(enviar("POST", CUERPO));

    expect(res.status).toBe(404);
  });
});

describe("PATCH (cancelar)", () => {
  it("cancela con la tienda y el usuario de la sesión", async () => {
    const res = await PATCH(enviar("PATCH", { id: 100, accion: "CANCELAR" }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      pedido: { id: 100, numeroTexto: "PED-000012", estado: "CANCELADO" },
    });
    expect(cancelarPedido).toHaveBeenCalledWith(prisma, {
      pedidoId: 100,
      tiendaTenantId: 7,
      usuarioId: 3,
    });
  });

  it("acepta el id como texto", async () => {
    await PATCH(enviar("PATCH", { id: "100", accion: "CANCELAR" }));

    expect(vi.mocked(cancelarPedido).mock.calls[0][1].pedidoId).toBe(100);
  });

  it("un pedido de otra tienda responde 404", async () => {
    vi.mocked(cancelarPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));

    const res = await PATCH(enviar("PATCH", { id: 555, accion: "CANCELAR" }));

    expect(res.status).toBe(404);
  });

  it("un pedido que ya no se puede cancelar responde 409", async () => {
    vi.mocked(cancelarPedido).mockRejectedValue(
      createError.conflict("El pedido está rechazado: no se puede cancelar"),
    );

    const res = await PATCH(enviar("PATCH", { id: 100, accion: "CANCELAR" }));

    expect(res.status).toBe(409);
    expect((await res.json()).error?.message ?? "").toContain("no se puede cancelar");
  });

  it.each([
    ["una acción de la otra parte", { id: 100, accion: "ACEPTAR" }],
    ["rechazar con motivo", { id: 100, accion: "RECHAZAR", motivo: "no" }],
    ["sin acción", { id: 100 }],
    ["sin id", { accion: "CANCELAR" }],
    ["id inválido", { id: "abc", accion: "CANCELAR" }],
    ["un campo de más", { id: 100, accion: "CANCELAR", tenantId: 99 }],
  ])("%s responde 400 y no cancela", async (_nombre, body) => {
    const res = await PATCH(enviar("PATCH", body));

    expect(res.status).toBe(400);
    expect(cancelarPedido).not.toHaveBeenCalled();
  });

  it("un body que no es JSON responde 400", async () => {
    const res = await PATCH(enviar("PATCH", "no es json"));

    expect(res.status).toBe(400);
    expect(cancelarPedido).not.toHaveBeenCalled();
  });
});

describe("fecha de entrega en Mis pedidos (SPEC-PROV-007)", () => {
  const conFecha = (extra: Record<string, unknown> = {}) => ({
    FechaEntregaEstimada: new Date("2026-12-11T00:00:00.000Z"),
    ZonaRepartoId: 7n,
    ZonaReparto: { Nombre: "Centro" },
    ...extra,
  });

  it("la lista trae la fecha, la zona y el texto, y los pide en el select", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([fila(conFecha())] as never);

    const { data } = await (await GET(getReq())).json();

    expect(data[0].entrega).toEqual({
      fecha: "2026-12-11",
      zonaId: 7,
      zonaNombre: "Centro",
      texto: "Entrega estimada: viernes 11/12",
    });
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0]?.select).toMatchObject({
      FechaEntregaEstimada: true,
      ZonaRepartoId: true,
      ZonaReparto: { select: { Nombre: true } },
    });
  });

  it("un pedido para retirar dice 'Para retirar desde …'", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      fila(conFecha({ FormaEntrega: "RETIRO", ZonaRepartoId: null, ZonaReparto: null })),
    ] as never);

    const { data } = await (await GET(getReq())).json();

    expect(data[0].entrega).toMatchObject({ texto: "Para retirar desde el viernes 11/12", zonaId: null });
  });

  it("R6: sin zonas no hay fecha ni texto", async () => {
    const { data } = await (await GET(getReq())).json();

    expect(data[0].entrega).toEqual({ fecha: null, zonaId: null, zonaNombre: null, texto: null });
  });

  it("el detalle trae la entrega", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(detalleGuardado(conFecha()) as never);

    const json = await (await GET(getReq("?Id=100"))).json();

    expect(json.entrega).toEqual({
      fecha: "2026-12-11",
      zonaId: 7,
      zonaNombre: "Centro",
      texto: "Entrega estimada: viernes 11/12",
    });
    expect(vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]?.select).toMatchObject({
      FechaEntregaEstimada: true,
      ZonaReparto: { select: { Nombre: true } },
    });
  });

  it("el cambio de fecha se ve en la línea de tiempo con su detalle", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({
        Eventos: [
          { Id: 1n, Fecha: FECHA, Accion: "ENVIAR", EstadoNuevo: "PENDIENTE", Detalle: null },
          {
            Id: 2n,
            Fecha: FECHA,
            Accion: "FECHA_ENTREGA",
            EstadoNuevo: null,
            Detalle: "Del viernes 11/12 al martes 15/12",
          },
        ],
      }) as never,
    );

    const { lineaDeTiempo } = await (await GET(getReq("?Id=100"))).json();

    expect(lineaDeTiempo[1]).toMatchObject({
      accion: "FECHA_ENTREGA",
      texto: "Distribuidora Norte cambió la fecha de entrega",
      detalle: "Del viernes 11/12 al martes 15/12",
    });
  });

  it("R3: una fecha o una zona en el body se rechaza (400) y no se envía nada", async () => {
    for (const extra of [
      { fechaEntrega: "2026-12-11" },
      { FechaEntregaEstimada: "2026-12-11" },
      { zonaRepartoId: 7 },
    ]) {
      const res = await POST(enviar("POST", { ...CUERPO, ...extra }));
      expect(res.status).toBe(400);
    }
    expect(enviarPedido).not.toHaveBeenCalled();
  });
});

describe("promociones (SPEC-PROV-013)", () => {
  it("el detalle dice la promoción de cada renglón; los pedidos viejos quedan en null", async () => {
    const [base, viejo] = detalleGuardado().Detalles;
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(
      detalleGuardado({
        Detalles: [
          {
            ...base,
            PrecioListaSnapshot: "2500",
            PorcentajeDescuento: "20",
            Promocion: { Nombre: "Semana de la yerba" },
          },
          viejo,
        ],
      }) as never,
    );

    const { renglones } = await (await GET(getReq("?Id=100"))).json();

    expect(renglones[0]).toMatchObject({
      precioUnitario: 2000,
      precioLista: 2500,
      promocion: { nombre: "Semana de la yerba" },
      porcentaje: 20,
    });
    expect(renglones[1]).toMatchObject({ precioLista: null, promocion: null, porcentaje: null });
  });

  it("pasa el total que mostraba el carrito y rechaza uno inválido", async () => {
    await POST(enviar("POST", { ...CUERPO, totalVisto: 80000.5 }));
    expect(vi.mocked(enviarPedido).mock.calls[0][1]).toMatchObject({ totalVisto: 80000.5 });

    vi.mocked(enviarPedido).mockClear();
    for (const totalVisto of [-1, "80000", null]) {
      expect((await POST(enviar("POST", { ...CUERPO, totalVisto }))).status).toBe(400);
    }
    expect(enviarPedido).not.toHaveBeenCalled();
  });
});
