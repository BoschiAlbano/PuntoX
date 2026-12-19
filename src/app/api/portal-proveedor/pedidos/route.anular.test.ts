/**
 * PATCH /api/portal-proveedor/pedidos con `ANULAR` (SPEC-PROV-008, D7, PD8).
 * Se mockean `getAuthContext`, Prisma, `anularPedido()` y `autorizarPostCommit`; `handleError` y
 * Zod son los reales. La lógica de anular (NC, pendiente, estado) se prueba en `anular.test.ts`:
 * acá van los permisos (los dos), la validación, el comercio de la sesión, ARCA y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { anularPedido, type ResultadoAnulacion } from "@/lib/entregas/anular";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { pedidoB2B: { findFirst: vi.fn() } } }));
vi.mock("@/lib/entregas/anular", () => ({ anularPedido: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));

const TENANT = 7;
const USUARIO = 11;
const DEPOSITO = 2;

function req(body?: unknown) {
  return new NextRequest("http://localhost:3000/api/portal-proveedor/pedidos", {
    method: "PATCH",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const NC = { id: 900, numero: 15, total: 12000, esDevolucion: false, enviarAArca: true };

function resultado(extra: Partial<ResultadoAnulacion> = {}): ResultadoAnulacion {
  return { pedidoId: 101, estadoPedido: "ANULADO", notaCredito: null, pendiente: null, ...extra };
}

/** Sesión con los permisos que se le pasen: la ruta los pide con `getAuthContext`. */
function sesionCon(permisos: string[]) {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { permission?: string }) => {
    if (opciones?.permission && !permisos.includes(opciones.permission)) {
      throw new PermisoError(`Permiso denegado: ${opciones.permission}`, 403);
    }
    return { tenantId: TENANT, usuarioId: USUARIO, sucursalId: 0, tipoComercio: "PROVEEDOR" };
  }) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  sesionCon([SET_PERMISSIONS.PEDIDOS_B2B, SET_PERMISSIONS.VENTAS]);
  vi.mocked(anularPedido).mockResolvedValue(resultado());
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ DepositoId: BigInt(DEPOSITO) } as never);
  vi.mocked(autorizarPostCommit).mockResolvedValue({
    resultado: null,
    fiscal: { estadoVisible: "Sí", mensaje: "La nota de crédito quedó registrada y autorizada", cae: "7412" },
    compat: { arcaStatus: "AUTORIZADO", cae: "7412" },
  } as never);
});

describe("PATCH /api/portal-proveedor/pedidos ANULAR: permisos y validación", () => {
  it("pide pedidos_b2b:set y ventas:set, los dos, en un comercio proveedor", async () => {
    await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("403 sin ventas:set aunque tenga pedidos_b2b:set, y no anula", async () => {
    sesionCon([SET_PERMISSIONS.PEDIDOS_B2B]);
    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(res.status).toBe(403);
    expect(anularPedido).not.toHaveBeenCalled();
  });

  it("403 sin pedidos_b2b:set aunque tenga ventas:set, y no anula", async () => {
    sesionCon([SET_PERMISSIONS.VENTAS]);
    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(res.status).toBe(403);
    expect(anularPedido).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(res.status).toBe(403);
    expect(anularPedido).not.toHaveBeenCalled();
  });

  it("las otras acciones no piden ventas:set", async () => {
    sesionCon([SET_PERMISSIONS.PEDIDOS_B2B]);
    const res = await PATCH(req({ id: 101, accion: "RECHAZAR" })); // sin motivo: 400, pero pasó los permisos
    expect(res.status).toBe(400);
    expect(getAuthContext).not.toHaveBeenCalledWith(expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS }));
  });

  it("400 con un cuerpo inválido y no anula", async () => {
    const invalidos: unknown[] = [
      { accion: "ANULAR" },
      { id: "abc", accion: "ANULAR" },
      { id: 0, accion: "ANULAR" },
      { id: 101, accion: "ANULAR", motivo: "x".repeat(201) },
      { id: 101, accion: "ANULAR", motivo: 5 },
      { id: 101, accion: "ANULAR", tenantId: 99 },
      { id: 101, accion: "ANULAR", usuarioId: 99 },
      { id: 101, accion: "ANULAR", total: 0 },
    ];
    for (const body of invalidos) {
      const res = await PATCH(req(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(anularPedido).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/portal-proveedor/pedidos ANULAR: anular", () => {
  it("anula con el comercio y el usuario de la sesión, nunca del body", async () => {
    const res = await PATCH(req({ id: "101", accion: "ANULAR", motivo: "  El cliente canceló " }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ pedidoId: 101, estadoPedido: "ANULADO", notaCredito: null, pendiente: null });
    expect(anularPedido).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      pedidoId: 101n,
      motivo: "El cliente canceló",
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("el motivo es opcional", async () => {
    await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(anularPedido).toHaveBeenCalledWith(expect.objectContaining({ motivo: undefined }));
  });

  it("con la caja del depósito: la NC sale a ARCA con el depósito del pedido y la respuesta trae `fiscal`", async () => {
    vi.mocked(anularPedido).mockResolvedValue(resultado({ notaCredito: NC }));

    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.pedidoB2B.findFirst).toHaveBeenCalledWith({
      where: { Id: 101n, ProveedorTenantId: BigInt(TENANT) },
      select: { DepositoId: true },
    });
    expect(autorizarPostCommit).toHaveBeenCalledWith({
      comprobanteId: 900n,
      tenantId: BigInt(TENANT),
      sucursalId: BigInt(DEPOSITO),
      operacion: "nota-credito",
      usuarioId: BigInt(USUARIO),
    });
    expect(json.notaCredito).toMatchObject({ id: 900, total: 12000, arcaStatus: "AUTORIZADO", cae: "7412" });
    expect(json.notaCredito.fiscal.estadoVisible).toBe("Sí");
  });

  it("una devolución (presupuesto o remito) no va a ARCA: fiscal 'No aplica'", async () => {
    vi.mocked(anularPedido).mockResolvedValue(
      resultado({ notaCredito: { ...NC, esDevolucion: true, enviarAArca: false } }),
    );

    const json = await (await PATCH(req({ id: 101, accion: "ANULAR" }))).json();

    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
    expect(json.notaCredito.esDevolucion).toBe(true);
  });

  it("si ARCA falla, la anulación sigue en 200 y `fiscal` dice que falta enviar la NC", async () => {
    vi.mocked(anularPedido).mockResolvedValue(resultado({ notaCredito: NC }));
    vi.mocked(autorizarPostCommit).mockRejectedValue(new Error("ARCA caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.estadoPedido).toBe("ANULADO");
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No");
    error.mockRestore();
  });

  it("sin caja: el pedido se anula y queda el pendiente, sin ARCA", async () => {
    vi.mocked(anularPedido).mockResolvedValue(resultado({ pendiente: { id: 55, esperaArca: false } }));

    const json = await (await PATCH(req({ id: 101, accion: "ANULAR" }))).json();

    expect(json).toMatchObject({ estadoPedido: "ANULADO", notaCredito: null, pendiente: { id: 55, esperaArca: false } });
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("404 si el pedido no es del comercio", async () => {
    vi.mocked(anularPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    expect((await PATCH(req({ id: 999, accion: "ANULAR" }))).status).toBe(404);
  });

  it("409 si el pedido no está facturado ni no entregado, o tiene un pendiente sin resolver", async () => {
    vi.mocked(anularPedido).mockRejectedValue(
      createError.conflict("El pedido está pendiente: no se puede anular"),
    );
    const res = await PATCH(req({ id: 101, accion: "ANULAR" }));
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toMatch(/no se puede anular/);
  });
});
