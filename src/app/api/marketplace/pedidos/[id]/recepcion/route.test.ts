/**
 * Tests de GET/POST /api/marketplace/pedidos/[id]/recepcion (SPEC-PROV-009, §5.2, D14, D15, D19,
 * R1, R3, R4, R7, R10).
 * getAuthContext, Prisma y el dominio de la recepción se mockean; Zod, la sesión y handleError
 * son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { armarPantallaRecepcion } from "@/lib/marketplace/recepcion/pantalla";
import { guardarConteo } from "@/lib/marketplace/recepcion/contar";
import { confirmarRecepcion } from "@/lib/marketplace/recepcion/confirmar";
import { calcularPendientes } from "@/lib/marketplace/recepcion/pendientes";
import { avisarRecepcionConfirmada } from "@/lib/marketplace/recepcion/avisos";
import { GET, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { usuario: { findFirst: vi.fn() }, $transaction: vi.fn() },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/pantalla", () => ({ armarPantallaRecepcion: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/contar", () => ({ guardarConteo: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/confirmar", () => ({ confirmarRecepcion: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/pendientes", () => ({ calcularPendientes: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/avisos", () => ({ avisarRecepcionConfirmada: vi.fn() }));

const URL = "http://localhost/api/marketplace/pedidos/100/recepcion";
const TIENDA = 7;
const USUARIO = 3;
const SUCURSAL = 5;
const CTX = { tenantId: TIENDA, usuarioId: USUARIO, sucursalId: SUCURSAL, tipoComercio: "TIENDA" };
const params = (id = "100") => ({ params: Promise.resolve({ id }) });

const getReq = () => new NextRequest(URL);
const postReq = (body: unknown) =>
  new NextRequest(URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const renglon = {
  detalleId: 1,
  articuloId: 50,
  factor: 12,
  cantidadRecibida: 3,
  motivo: "ROTURA",
  comentario: "Una caja vino rota",
};
const efectivo = [{ tipoPago: 1, monto: 36000 }];

const resultadoConfirmacion = {
  pedidoId: 100,
  proveedorTenantId: 9,
  compraId: 500,
  notasCreditoIds: [],
  diferenciaInformada: true,
  diferencias: [],
  soloMarcarRecibido: false,
};

/** Quién puede qué: `faltan` son los permisos que la sesión no tiene. */
function conPermisosFaltantes(...faltan: string[]) {
  vi.mocked(getAuthContext).mockImplementation((async (opciones: { permission?: string }) => {
    if (opciones.permission && faltan.includes(opciones.permission)) {
      throw new PermisoError(`Permiso denegado: ${opciones.permission}`, 403);
    }
    return CTX;
  }) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  conPermisosFaltantes();
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    EmpleadoId: 11n,
    Sucursales: [{ SucursalId: 5n }],
  } as never);
  // La transacción corre su callback con un `tx` de mentira
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn({})) as never);
});

describe("GET /api/marketplace/pedidos/[id]/recepcion", () => {
  it("403 sin marketplace:get (y exige solo tiendas)", async () => {
    conPermisosFaltantes(GET_PERMISSIONS.MARKETPLACE);
    const res = await GET(getReq(), params());
    expect(res.status).toBe(403);
    expect(armarPantallaRecepcion).not.toHaveBeenCalled();
  });

  it("pide marketplace:get con tipoComercio TIENDA", async () => {
    vi.mocked(armarPantallaRecepcion).mockResolvedValue({ pedido: { recepcionConfirmada: false } } as never);
    await GET(getReq(), params());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("400 con un id inválido", async () => {
    const res = await GET(getReq(), params("abc"));
    expect(res.status).toBe(400);
    expect(armarPantallaRecepcion).not.toHaveBeenCalled();
  });

  it("arma la pantalla con la tienda y la sucursal de la sesión; sin confirmar no hay pendientes", async () => {
    const pantalla = { pedido: { recepcionConfirmada: false }, renglones: [] };
    vi.mocked(armarPantallaRecepcion).mockResolvedValue(pantalla as never);

    const res = await GET(getReq(), params());

    expect(res.status).toBe(200);
    expect(armarPantallaRecepcion).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        tiendaTenantId: TIENDA,
        usuarioId: USUARIO,
        sucursalId: BigInt(SUCURSAL),
        pedidoId: 100,
      }),
    );
    expect(calcularPendientes).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ pantalla, pendientes: null });
  });

  it("con la recepción confirmada suma los pendientes (pago, NC y saldo)", async () => {
    const pendientes = { recepcionConfirmada: true, pago: { monto: 100000 }, notasCredito: [] };
    vi.mocked(armarPantallaRecepcion).mockResolvedValue({ pedido: { recepcionConfirmada: true } } as never);
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes as never);

    const res = await GET(getReq(), params());

    expect(calcularPendientes).toHaveBeenCalledWith(prisma, { tiendaTenantId: TIENDA, pedidoId: 100 });
    expect((await res.json()).pendientes).toEqual(pendientes);
  });

  it("404 de un pedido de otra tienda o inexistente (R4)", async () => {
    vi.mocked(armarPantallaRecepcion).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    const res = await GET(getReq(), params("999"));
    expect(res.status).toBe(404);
  });
});

describe("POST /api/marketplace/pedidos/[id]/recepcion — permisos y validación", () => {
  it("403 sin marketplace:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.MARKETPLACE);
    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params());
    expect(res.status).toBe(403);
    expect(guardarConteo).not.toHaveBeenCalled();
  });

  it("403 sin compras:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.COMPRAS);
    const res = await POST(postReq({ accion: "CONFIRMAR", renglones: [renglon], formasPago: efectivo }), params());
    expect(res.status).toBe(403);
    expect(confirmarRecepcion).not.toHaveBeenCalled();
  });

  it("exige los dos permisos y tipoComercio TIENDA", async () => {
    vi.mocked(guardarConteo).mockResolvedValue({} as never);
    await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params());
    const pedidos = vi.mocked(getAuthContext).mock.calls.map(([o]) => o);
    expect(pedidos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
        expect.objectContaining({ permission: SET_PERMISSIONS.COMPRAS, tipoComercio: "TIENDA" }),
      ]),
    );
  });

  it.each([
    ["cuerpo que no es JSON", "esto no es json"],
    ["sin acción", { renglones: [renglon] }],
    ["acción inválida", { accion: "BORRAR", renglones: [renglon] }],
    ["CONTAR sin renglones", { accion: "CONTAR" }],
    ["CONFIRMAR sin formas de pago", { accion: "CONFIRMAR", renglones: [renglon] }],
    ["motivo inválido", { accion: "CONTAR", renglones: [{ ...renglon, motivo: "ROBO" }] }],
    ["lo recibido negativo", { accion: "CONTAR", renglones: [{ ...renglon, cantidadRecibida: -1 }] }],
    ["id de renglón inválido", { accion: "CONTAR", renglones: [{ ...renglon, detalleId: 0 }] }],
    ["medio de pago inválido", { accion: "CONFIRMAR", renglones: [renglon], formasPago: [{ tipoPago: 9, monto: 5 }] }],
    ["tenantId en el body", { accion: "CONTAR", renglones: [renglon], tenantId: 99 }],
  ])("400 con %s", async (_nombre, body) => {
    const res = await POST(postReq(body), params());
    expect(res.status).toBe(400);
    expect(guardarConteo).not.toHaveBeenCalled();
    expect(confirmarRecepcion).not.toHaveBeenCalled();
  });

  it("400 con un id de pedido inválido", async () => {
    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params("-3"));
    expect(res.status).toBe(400);
  });

  it("400 si el usuario no tiene empleado al confirmar", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ EmpleadoId: null, Sucursales: [] } as never);
    const res = await POST(postReq({ accion: "CONFIRMAR", renglones: [renglon], formasPago: efectivo }), params());
    expect(res.status).toBe(400);
    expect(confirmarRecepcion).not.toHaveBeenCalled();
  });
});

describe("POST /api/marketplace/pedidos/[id]/recepcion — CONTAR (D15, R10)", () => {
  it("guarda el conteo con la tienda de la sesión, sin caja ni confirmar ni avisar", async () => {
    vi.mocked(guardarConteo).mockResolvedValue({ pedidoId: 100, renglones: 1, sinAsociar: 0, asociaciones: 1 } as never);

    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params());

    expect(res.status).toBe(200);
    expect(guardarConteo).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tiendaTenantId: TIENDA,
        usuarioId: USUARIO,
        pedidoId: 100,
        renglones: [expect.objectContaining({ detalleId: 1, articuloId: 50, factor: 12, cantidadRecibida: 3, motivo: "ROTURA" })],
      }),
    );
    expect(confirmarRecepcion).not.toHaveBeenCalled();
    expect(avisarRecepcionConfirmada).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ accion: "CONTAR", pedidoId: 100, asociaciones: 1 });
  });

  it("un repositor sin empleado puede contar (no crea comprobantes)", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ EmpleadoId: null, Sucursales: [] } as never);
    vi.mocked(guardarConteo).mockResolvedValue({ pedidoId: 100 } as never);
    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params());
    expect(res.status).toBe(200);
  });

  it("un renglón sin artículo se puede guardar (queda sin asociar)", async () => {
    vi.mocked(guardarConteo).mockResolvedValue({ pedidoId: 100 } as never);
    const res = await POST(
      postReq({ accion: "CONTAR", renglones: [{ detalleId: 1, articuloId: null, cantidadRecibida: 3 }] }),
      params(),
    );
    expect(res.status).toBe(200);
  });

  it("propaga el 409 de un pedido ya confirmado (R3)", async () => {
    vi.mocked(guardarConteo).mockRejectedValue(createError.conflict("Este pedido ya se recibió"));
    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params());
    expect(res.status).toBe(409);
  });

  it("404 de un pedido de otra tienda", async () => {
    vi.mocked(guardarConteo).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    const res = await POST(postReq({ accion: "CONTAR", renglones: [renglon] }), params("999"));
    expect(res.status).toBe(404);
  });
});

describe("POST /api/marketplace/pedidos/[id]/recepcion — CONFIRMAR (D7 a D10, R3, R7)", () => {
  const confirmar = (extra: Record<string, unknown> = {}) =>
    postReq({ accion: "CONFIRMAR", renglones: [renglon], formasPago: efectivo, ...extra });

  it("confirma con la tienda, el usuario, el empleado y la sucursal activa de la sesión", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);

    const res = await POST(confirmar(), params());

    expect(res.status).toBe(200);
    expect(confirmarRecepcion).toHaveBeenCalledWith({
      tiendaTenantId: TIENDA,
      usuarioId: USUARIO,
      empleadoId: 11n,
      sucursalId: BigInt(SUCURSAL),
      pedidoId: 100,
      renglones: [expect.objectContaining({ detalleId: 1, articuloId: 50, factor: 12 })],
      formasPago: efectivo,
      soloMarcarRecibido: false,
    });
    expect(guardarConteo).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ accion: "CONFIRMAR", compraId: 500, diferenciaInformada: true });
  });

  it("sin header de sucursal usa la sucursal por defecto del usuario", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...CTX, sucursalId: 0 } as never);
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);
    await POST(confirmar(), params());
    expect(confirmarRecepcion).toHaveBeenCalledWith(expect.objectContaining({ sucursalId: 5n }));
  });

  it("el tenant del body nunca se usa (se rechaza)", async () => {
    const res = await POST(confirmar({ tenantId: 99, tiendaTenantId: 99 }), params());
    expect(res.status).toBe(400);
    expect(confirmarRecepcion).not.toHaveBeenCalled();
  });

  it("avisa al proveedor una sola vez, con el resultado, después de confirmar", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);
    await POST(confirmar(), params());
    expect(avisarRecepcionConfirmada).toHaveBeenCalledTimes(1);
    expect(avisarRecepcionConfirmada).toHaveBeenCalledWith(resultadoConfirmacion);
  });

  it("si el aviso lanza, la respuesta sigue siendo un éxito", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);
    vi.mocked(avisarRecepcionConfirmada).mockRejectedValue(new Error("falló la campanita"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await POST(confirmar(), params());

    expect(res.status).toBe(200);
    expect((await res.json()).compraId).toBe(500);
    spy.mockRestore();
  });

  it("propaga el 409 de la segunda confirmación (R3) y no avisa", async () => {
    vi.mocked(confirmarRecepcion).mockRejectedValue(createError.conflict("Este pedido ya se recibió"));
    const res = await POST(confirmar(), params());
    expect(res.status).toBe(409);
    expect(avisarRecepcionConfirmada).not.toHaveBeenCalled();
  });

  it("propaga el 400 de la sucursal equivocada (R7)", async () => {
    vi.mocked(confirmarRecepcion).mockRejectedValue(
      createError.validation("Cambiá a la sucursal Casa Central para recibir este pedido"),
    );
    const res = await POST(confirmar(), params());
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("Casa Central");
    expect(avisarRecepcionConfirmada).not.toHaveBeenCalled();
  });

  it("propaga el error de la caja cerrada (R10): sin caja no se confirma", async () => {
    vi.mocked(confirmarRecepcion).mockRejectedValue(createError.conflict("Abrí la caja para continuar"));
    const res = await POST(confirmar(), params());
    expect(res.status).toBe(409);
  });

  it("404 de un pedido de otra tienda (R4)", async () => {
    vi.mocked(confirmarRecepcion).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    const res = await POST(confirmar(), params("999"));
    expect(res.status).toBe(404);
  });
});

describe("POST /api/marketplace/pedidos/[id]/recepcion — MARCAR_RECIBIDO (D19)", () => {
  it("llama a confirmarRecepcion con soloMarcarRecibido, sin renglones ni formas de pago obligatorios", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue({
      ...resultadoConfirmacion,
      compraId: null,
      diferenciaInformada: false,
      soloMarcarRecibido: true,
    } as never);

    const res = await POST(postReq({ accion: "MARCAR_RECIBIDO" }), params());

    expect(res.status).toBe(200);
    expect(confirmarRecepcion).toHaveBeenCalledWith(
      expect.objectContaining({
        tiendaTenantId: TIENDA,
        sucursalId: BigInt(SUCURSAL),
        pedidoId: 100,
        renglones: [],
        formasPago: [],
        soloMarcarRecibido: true,
      }),
    );
    expect(guardarConteo).not.toHaveBeenCalled();
    expect(avisarRecepcionConfirmada).toHaveBeenCalledTimes(1);
  });

  it("acepta el conteo si viene", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);
    await POST(postReq({ accion: "MARCAR_RECIBIDO", renglones: [renglon] }), params());
    expect(confirmarRecepcion).toHaveBeenCalledWith(
      expect.objectContaining({ renglones: [expect.objectContaining({ detalleId: 1 })], soloMarcarRecibido: true }),
    );
  });

  it("si el aviso falla, la respuesta sigue siendo un éxito", async () => {
    vi.mocked(confirmarRecepcion).mockResolvedValue(resultadoConfirmacion as never);
    vi.mocked(avisarRecepcionConfirmada).mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await POST(postReq({ accion: "MARCAR_RECIBIDO" }), params());
    expect(res.status).toBe(200);
    spy.mockRestore();
  });

  it("propaga el 409 si ya estaba recibido (R3)", async () => {
    vi.mocked(confirmarRecepcion).mockRejectedValue(createError.conflict("Este pedido ya se recibió"));
    const res = await POST(postReq({ accion: "MARCAR_RECIBIDO" }), params());
    expect(res.status).toBe(409);
  });
});
