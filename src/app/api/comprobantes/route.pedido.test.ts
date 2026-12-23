/**
 * Tests de POST /api/comprobantes con `pedidoB2BId` (SPEC-PROV-006, D4, D14, D19, PD5).
 *
 * Se mockean `crearVenta` y `facturarPedido` (tienen sus propios tests): acá se prueba lo que
 * hace la ruta: leer el campo, el permiso (con `pedidos_b2b:set` o con caja abierta), el orden
 * de las llamadas y la respuesta. Sin `pedidoB2BId` la ruta no cambia (ver route.test.ts).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { consultarSesionCaja } from "@/lib/caja/sesionCaja";
import { calcularPermisosUsuario } from "@/lib/auth/updateUserPermissions";
import { crearVenta } from "@/lib/ventas/crearVenta";
import { avisarFactura, prepararVentaPedido } from "@/lib/pedidos/facturarPedido";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ consultarSesionCaja: vi.fn() }));
vi.mock("@/lib/auth/updateUserPermissions", () => ({ calcularPermisosUsuario: vi.fn() }));
vi.mock("@/lib/ventas/crearVenta", () => ({ crearVenta: vi.fn() }));
vi.mock("@/lib/pedidos/facturarPedido", async (importOriginal) => ({
  // facturaLista es pura: se usa la real
  ...(await importOriginal<typeof import("@/lib/pedidos/facturarPedido")>()),
  prepararVentaPedido: vi.fn(),
  avisarFactura: vi.fn(),
}));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  datosImpresionDeComprobanteONulo: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));

const TENANT = 7;
const USUARIO_ID = 3n;
const DEPOSITO = 2;

const auth = (cambios: Record<string, unknown> = {}) => ({
  user: { id: "auth-1" },
  tenantId: TENANT,
  usuarioId: Number(USUARIO_ID),
  sucursalId: DEPOSITO,
  isAdministrador: false,
  isSuperAdmin: false,
  permissions: ["ventas:set"],
  ...cambios,
});

const opciones = { descuentaStock: true, permitirDiferido: false };
const alConfirmar = vi.fn();
const preparada = {
  opciones,
  alConfirmar,
  pedido: {
    id: 55,
    numeroTexto: "PED-000123",
    estado: "PENDIENTE",
    condicionPago: "CTA_CTE",
    formaEntrega: "REPARTO",
    tiendaTenantId: 3,
  },
};

const ventaHecha = (estadoVisible: string) => ({
  comprobante: {
    Id: 900n,
    Numero: 12,
    TipoComprobante: 2,
    Total: "500.00",
    Fecha: new Date("2026-12-16T12:00:00Z"),
  },
  esDiferido: false,
  fiscal: { estadoVisible, mensaje: "ok" },
  arcaCompat: { arcaStatus: null },
  avisosStock: [],
});

const venta = (extra: Record<string, unknown> = {}) =>
  new NextRequest("http://localhost:3000/api/comprobantes", {
    method: "POST",
    body: JSON.stringify({
      tipoComprobante: 2,
      clienteId: 9,
      detalles: [
        { articuloId: 1, codigo: "001", descripcion: "P", cantidad: 5, precio: 100, iva: 21, subtotal: 500 },
      ],
      formasPago: [{ tipoPago: 4, monto: 500 }],
      ...extra,
    }),
  });

/** Sesión de caja con la caja abierta y operable (o no). */
const conCaja = (operable: boolean) =>
  vi.mocked(consultarSesionCaja).mockResolvedValue({
    caja: operable ? { Id: 10n } : null,
    capacidades: { operar: operable },
  } as any);

beforeEach(() => {
  vi.resetAllMocks();
  alConfirmar.mockReset();
  vi.mocked(getAuthContext).mockResolvedValue(auth({ permissions: ["ventas:set", "pedidos_b2b:set"] }) as any);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: USUARIO_ID,
    EmpleadoId: 4n,
    Sucursales: [{ EsDefault: true, SucursalId: 1n }],
  } as any);
  vi.mocked(prepararVentaPedido).mockResolvedValue(preparada as any);
  vi.mocked(crearVenta).mockResolvedValue(ventaHecha("Sí") as any);
  vi.mocked(avisarFactura).mockResolvedValue({ avisado: true, token: "t", tiendaNotificada: true });
  vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null);
  vi.mocked(calcularPermisosUsuario).mockResolvedValue({
    permisos: [],
    isSuperAdmin: false,
    isAdministrador: false,
    roles: [],
  });
});

describe("POST /api/comprobantes con pedidoB2BId — con pedidos_b2b:set", () => {
  it("prepara la venta del pedido, la crea con sus opciones y su alConfirmar, y avisa después", async () => {
    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(201);
    expect(prepararVentaPedido).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prepararVentaPedido).mock.calls[0][0]).toBe(prisma);
    expect(vi.mocked(prepararVentaPedido).mock.calls[0][1]).toMatchObject({
      tenantId: TENANT,
      usuarioId: USUARIO_ID,
      sucursalId: BigInt(DEPOSITO),
      pedidoId: 55,
      datosVenta: expect.objectContaining({ tipoComprobante: 2, clienteId: 9 }),
    });

    const paramsVenta = vi.mocked(crearVenta).mock.calls[0][0];
    expect(paramsVenta.opciones).toBe(opciones);
    expect(paramsVenta.alConfirmar).toBe(alConfirmar);
    expect(paramsVenta.sucursalId).toBe(BigInt(DEPOSITO));
    expect(paramsVenta.tenantId).toBe(TENANT);

    const orden = (m: unknown) =>
      (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    expect(orden(prepararVentaPedido)).toBeLessThan(orden(crearVenta));
    expect(orden(crearVenta)).toBeLessThan(orden(avisarFactura));
  });

  it("la respuesta suma pedidoB2B { id, numeroTexto } al comprobante", async () => {
    const cuerpo = await (await POST(venta({ pedidoB2BId: 55 }))).json();

    expect(cuerpo.pedidoB2B).toEqual({ id: 55, numeroTexto: "PED-000123" });
    expect(cuerpo.comprobante.id).toBe(900);
    expect(cuerpo.comprobante.total).toBe(500);
  });

  it("el administrador pasa sin pedidos_b2b:set y sin consultar la caja", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth({ isAdministrador: true }) as any);

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(201);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("el superadmin pasa sin pedidos_b2b:set", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth({ isSuperAdmin: true }) as any);

    expect((await POST(venta({ pedidoB2BId: 55 }))).status).toBe(201);
  });

  it("sigue pidiendo el permiso de ventas de siempre (getAuthContext con ventas:set)", async () => {
    await POST(venta({ pedidoB2BId: 55 }));

    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "ventas:set" }),
    );
  });

  it("avisarFactura recibe el pedido, el comercio, el usuario y el origen del sitio", async () => {
    await POST(venta({ pedidoB2BId: 55 }));

    expect(avisarFactura).toHaveBeenCalledWith(prisma, {
      pedidoId: 55,
      tenantId: TENANT,
      usuarioId: USUARIO_ID,
      autorizado: true,
      origen: "http://localhost:3000",
    });
  });

  it.each([
    ["Sí", true],
    ["No aplica", true],
    ["No", false],
    ["Pendiente", false],
    ["Rechazada", false],
    ["Por verificar", false],
  ])("estado fiscal %s: autorizado = %s", async (estadoVisible, autorizado) => {
    vi.mocked(crearVenta).mockResolvedValue(ventaHecha(estadoVisible) as any);

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(201);
    expect(vi.mocked(avisarFactura).mock.calls[0][1]).toMatchObject({ autorizado });
  });
});

describe("POST /api/comprobantes con pedidoB2BId — sin pedidos_b2b:set", () => {
  beforeEach(() => {
    vi.mocked(getAuthContext).mockResolvedValue(auth() as any);
  });

  it("con la caja abierta en la sucursal activa: factura (D14)", async () => {
    conCaja(true);

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(201);
    expect(vi.mocked(consultarSesionCaja).mock.calls[0][1]).toEqual({
      tenantId: TENANT,
      usuarioId: USUARIO_ID,
      sucursalId: BigInt(DEPOSITO),
    });
    expect(crearVenta).toHaveBeenCalledTimes(1);
    expect(avisarFactura).toHaveBeenCalledTimes(1);
  });

  it("si el JWT estaba viejo y el permiso ya está en la base: factura sin pedir caja", async () => {
    vi.mocked(calcularPermisosUsuario).mockResolvedValue({
      permisos: ["pedidos_b2b:set"],
      isSuperAdmin: false,
      isAdministrador: false,
      roles: [],
    });

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(201);
    expect(calcularPermisosUsuario).toHaveBeenCalledWith("auth-1");
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("si no se puede releer el permiso, sigue por la caja", async () => {
    vi.mocked(calcularPermisosUsuario).mockRejectedValue(new Error("sin conexión"));
    conCaja(true);

    expect((await POST(venta({ pedidoB2BId: 55 }))).status).toBe(201);
  });

  it("caja abierta en OTRA sucursal: 409 con el nombre y no prepara ni crea nada", async () => {
    conCaja(false);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Sucursal: { Nombre: "Local Centro" } } as any);

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      "Tu caja está abierta en Local Centro: cambiá a esa sucursal",
    );
    expect(prepararVentaPedido).not.toHaveBeenCalled();
    expect(crearVenta).not.toHaveBeenCalled();
    expect(avisarFactura).not.toHaveBeenCalled();
  });

  it("la caja de otra sucursal se busca por comercio, por el usuario y abierta", async () => {
    conCaja(false);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Sucursal: { Nombre: "Local Centro" } } as any);

    await POST(venta({ pedidoB2BId: 55 }));

    expect(vi.mocked(prisma.caja.findFirst).mock.calls[0][0]!.where).toEqual({
      TenantId: BigInt(TENANT),
      UsuarioAperturaId: USUARIO_ID,
      SucursalId: { not: BigInt(DEPOSITO) },
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    });
  });

  it("sin permiso y sin ninguna caja: 403 con un texto claro", async () => {
    conCaja(false);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(
      "Para facturar un pedido necesitás el permiso de pedidos o tener una caja abierta en esta sucursal",
    );
    expect(prepararVentaPedido).not.toHaveBeenCalled();
    expect(crearVenta).not.toHaveBeenCalled();
  });

  it("con una caja en la sucursal que no puede operar (de otro responsable): no alcanza, 403", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue({
      caja: { Id: 10n },
      capacidades: { operar: false },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    expect((await POST(venta({ pedidoB2BId: 55 }))).status).toBe(403);
    expect(crearVenta).not.toHaveBeenCalled();
  });
});

describe("POST /api/comprobantes con pedidoB2BId — errores", () => {
  it("si prepararVentaPedido lanza: no se crea la venta ni se avisa, y sale su error", async () => {
    vi.mocked(prepararVentaPedido).mockRejectedValue(
      createError.validation("Este pedido se factura desde Depósito Central. Cambiá de sucursal"),
    );

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "Este pedido se factura desde Depósito Central. Cambiá de sucursal",
    );
    expect(crearVenta).not.toHaveBeenCalled();
    expect(avisarFactura).not.toHaveBeenCalled();
  });

  it("pedido inexistente o de otro comercio: 404 y no se crea la venta", async () => {
    vi.mocked(prepararVentaPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(404);
    expect(crearVenta).not.toHaveBeenCalled();
  });

  it("si crearVenta falla (el pedido ya estaba facturado): no avisa y sale el 409", async () => {
    vi.mocked(crearVenta).mockRejectedValue(createError.conflict("Este pedido ya fue facturado"));

    const res = await POST(venta({ pedidoB2BId: 55 }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Este pedido ya fue facturado");
    expect(avisarFactura).not.toHaveBeenCalled();
  });

  it.each([
    ["una cadena", "55"],
    ["cero", 0],
    ["negativo", -1],
    ["decimal", 1.5],
    ["un objeto", { id: 55 }],
  ])("pedidoB2BId inválido (%s): 400 'Datos inválidos' y no se hace nada", async (_nombre, valor) => {
    const res = await POST(venta({ pedidoB2BId: valor }));
    const cuerpo = await res.json();

    expect(res.status).toBe(400);
    expect(cuerpo.error).toBe("Datos inválidos");
    expect(Array.isArray(cuerpo.details)).toBe(true);
    expect(prepararVentaPedido).not.toHaveBeenCalled();
    expect(crearVenta).not.toHaveBeenCalled();
  });

  it("un body inválido sigue dando 400 antes de mirar el pedido", async () => {
    const res = await POST(venta({ pedidoB2BId: 55, detalles: [] }));

    expect(res.status).toBe(400);
    expect(prepararVentaPedido).not.toHaveBeenCalled();
  });
});

describe("POST /api/comprobantes sin pedidoB2BId — igual que hoy", () => {
  it("no controla permisos de pedidos, no prepara ni avisa, y crearVenta no recibe opciones", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth() as any);

    const res = await POST(venta());
    const cuerpo = await res.json();

    expect(res.status).toBe(201);
    expect(prepararVentaPedido).not.toHaveBeenCalled();
    expect(avisarFactura).not.toHaveBeenCalled();
    expect(consultarSesionCaja).not.toHaveBeenCalled();
    const params = vi.mocked(crearVenta).mock.calls[0][0];
    expect(params).not.toHaveProperty("opciones");
    expect(params).not.toHaveProperty("alConfirmar");
    expect(cuerpo).not.toHaveProperty("pedidoB2B");
  });

  it("pedidoB2BId null o ausente se trata como una venta común", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth() as any);

    const res = await POST(venta({ pedidoB2BId: null }));

    expect(res.status).toBe(201);
    expect(prepararVentaPedido).not.toHaveBeenCalled();
    expect(await res.json()).not.toHaveProperty("pedidoB2B");
  });
});
