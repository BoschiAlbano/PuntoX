/**
 * PATCH /api/portal-proveedor/pedidos con `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA`
 * (SPEC-PROV-009, D11, PD10). Se mockean `getAuthContext`, Prisma, `aceptarDiferencia()`,
 * `rechazarDiferencia()` y `autorizarPostCommit`; `handleError` y Zod son los reales. La lógica de la
 * NC, la baja y el pendiente se prueba en `src/lib/pedidos/diferencias.test.ts`: acá van los
 * permisos, la validación, el comercio de la sesión, ARCA y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import {
  aceptarDiferencia,
  rechazarDiferencia,
  type ResultadoAceptarDiferencia,
} from "@/lib/pedidos/diferencias";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { pedidoB2B: { findFirst: vi.fn() } } }));
vi.mock("@/lib/pedidos/diferencias", () => ({ aceptarDiferencia: vi.fn(), rechazarDiferencia: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));
// El aviso a la tienda (T10) se prueba en `route.avisos.test.ts`
vi.mock("@/lib/marketplace/recepcion/avisos", () => ({ avisarDiferenciaResuelta: vi.fn() }));

const TENANT = 7;
const USUARIO = 11;
const SUCURSAL_ACTIVA = 3;
const DEPOSITO = 2;

function req(body?: unknown) {
  return new NextRequest("http://localhost:3000/api/portal-proveedor/pedidos", {
    method: "PATCH",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const NC = { id: 900, numero: 15, total: 12000, esDevolucion: false, enviarAArca: true };

function resultado(extra: Partial<ResultadoAceptarDiferencia> = {}): ResultadoAceptarDiferencia {
  return { pedidoId: 101, estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: null, bajas: 0, ...extra };
}

/** Sesión con los permisos que se le pasen: la ruta los pide con `getAuthContext`. */
function sesionCon(permisos: string[]) {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { permission?: string }) => {
    if (opciones?.permission && !permisos.includes(opciones.permission)) {
      throw new PermisoError(`Permiso denegado: ${opciones.permission}`, 403);
    }
    return { tenantId: TENANT, usuarioId: USUARIO, sucursalId: SUCURSAL_ACTIVA, tipoComercio: "PROVEEDOR" };
  }) as never);
}

const ACEPTAR = { id: 101, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: false } as const;
const RECHAZAR = { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: "La caja salió sana" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  sesionCon([SET_PERMISSIONS.PEDIDOS_B2B, SET_PERMISSIONS.VENTAS]);
  vi.mocked(aceptarDiferencia).mockResolvedValue(resultado());
  vi.mocked(rechazarDiferencia).mockResolvedValue({ pedidoId: 101, estadoDiferencia: "RECHAZADA" });
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ DepositoId: BigInt(DEPOSITO) } as never);
  vi.mocked(autorizarPostCommit).mockResolvedValue({
    resultado: null,
    fiscal: { estadoVisible: "Sí", mensaje: "La nota de crédito quedó registrada y autorizada", cae: "7412" },
    compat: { arcaStatus: "AUTORIZADO", cae: "7412" },
  } as never);
});

describe("PATCH ACEPTAR_DIFERENCIA: permisos", () => {
  it("pide pedidos_b2b:set y ventas:set, los dos, en un comercio proveedor", async () => {
    await PATCH(req(ACEPTAR));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("403 sin ventas:set aunque tenga pedidos_b2b:set, y no acepta", async () => {
    sesionCon([SET_PERMISSIONS.PEDIDOS_B2B]);
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(403);
    expect(aceptarDiferencia).not.toHaveBeenCalled();
  });

  it("403 sin pedidos_b2b:set aunque tenga ventas:set, y no acepta", async () => {
    sesionCon([SET_PERMISSIONS.VENTAS]);
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(403);
    expect(aceptarDiferencia).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(403);
    expect(aceptarDiferencia).not.toHaveBeenCalled();
  });
});

describe("PATCH RECHAZAR_DIFERENCIA: permisos", () => {
  it("pide solo pedidos_b2b:set, en un comercio proveedor (no emite NC: sin ventas:set)", async () => {
    sesionCon([SET_PERMISSIONS.PEDIDOS_B2B]);
    const res = await PATCH(req(RECHAZAR));

    expect(res.status).toBe(200);
    expect(getAuthContext).toHaveBeenCalledTimes(1);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PEDIDOS_B2B, tipoComercio: "PROVEEDOR" }),
    );
    expect(getAuthContext).not.toHaveBeenCalledWith(expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS }));
  });

  it("403 sin pedidos_b2b:set aunque tenga ventas:set, y no rechaza", async () => {
    sesionCon([SET_PERMISSIONS.VENTAS]);
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(403);
    expect(rechazarDiferencia).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(403);
    expect(rechazarDiferencia).not.toHaveBeenCalled();
  });
});

describe("PATCH ACEPTAR_DIFERENCIA y RECHAZAR_DIFERENCIA: validación (Zod)", () => {
  it("400 con un cuerpo inválido al aceptar, y no acepta", async () => {
    const invalidos: unknown[] = [
      { id: 101, accion: "ACEPTAR_DIFERENCIA" }, // falta volvioAlDeposito
      { id: 101, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: "true" },
      { id: 101, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: 1 },
      { id: 101, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: null },
      { accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: true },
      { id: "abc", accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: true },
      { id: 0, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: true },
      { ...ACEPTAR, tenantId: 99 },
      { ...ACEPTAR, usuarioId: 99 },
      { ...ACEPTAR, total: 0 },
      { ...ACEPTAR, comentario: "no va" },
    ];
    for (const body of invalidos) {
      const res = await PATCH(req(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(aceptarDiferencia).not.toHaveBeenCalled();
  });

  it("400 con un cuerpo inválido al rechazar, y no rechaza", async () => {
    const invalidos: unknown[] = [
      { id: 101, accion: "RECHAZAR_DIFERENCIA" }, // falta el comentario
      { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: "" },
      { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: "    " },
      { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: 5 },
      { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: null },
      { id: 101, accion: "RECHAZAR_DIFERENCIA", comentario: "x".repeat(501) },
      { accion: "RECHAZAR_DIFERENCIA", comentario: "No corresponde" },
      { id: -3, accion: "RECHAZAR_DIFERENCIA", comentario: "No corresponde" },
      { ...RECHAZAR, tenantId: 99 },
      { ...RECHAZAR, volvioAlDeposito: true },
    ];
    for (const body of invalidos) {
      const res = await PATCH(req(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(rechazarDiferencia).not.toHaveBeenCalled();
  });

  it("un comentario de exactamente 500 caracteres pasa", async () => {
    const res = await PATCH(req({ ...RECHAZAR, comentario: "x".repeat(500) }));
    expect(res.status).toBe(200);
    expect(rechazarDiferencia).toHaveBeenCalledTimes(1);
  });

  it("sin cuerpo o con un cuerpo que no es JSON es 400", async () => {
    expect((await PATCH(req())).status).toBe(400);
  });
});

describe("PATCH ACEPTAR_DIFERENCIA: aceptar", () => {
  it("acepta con el comercio y el usuario de la sesión, nunca del body", async () => {
    const res = await PATCH(req({ ...ACEPTAR, volvioAlDeposito: true, id: "101" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ pedidoId: 101, estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: null, bajas: 0 });
    expect(aceptarDiferencia).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      sucursalId: SUCURSAL_ACTIVA,
      pedidoId: 101n,
      volvioAlDeposito: true,
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("pasa volvioAlDeposito: false cuando la mercadería no volvió", async () => {
    await PATCH(req(ACEPTAR));
    expect(aceptarDiferencia).toHaveBeenCalledWith(expect.objectContaining({ volvioAlDeposito: false }));
  });

  it("con la caja del depósito: la NC sale a ARCA con el depósito del pedido y la respuesta trae `fiscal`", async () => {
    vi.mocked(aceptarDiferencia).mockResolvedValue(resultado({ notaCredito: NC }));

    const res = await PATCH(req(ACEPTAR));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.pedidoB2B.findFirst).toHaveBeenCalledWith({
      where: { Id: 101n, ProveedorTenantId: BigInt(TENANT) },
      select: { DepositoId: true },
    });
    // La sucursal de ARCA es el depósito del pedido, no la sucursal activa de la sesión (CAJA-3)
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
    vi.mocked(aceptarDiferencia).mockResolvedValue(
      resultado({ notaCredito: { ...NC, esDevolucion: true, enviarAArca: false } }),
    );

    const json = await (await PATCH(req(ACEPTAR))).json();

    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
    expect(json.notaCredito.esDevolucion).toBe(true);
  });

  it("si ARCA falla, la aceptación sigue en 200 y `fiscal` dice que falta enviar la NC", async () => {
    vi.mocked(aceptarDiferencia).mockResolvedValue(resultado({ notaCredito: NC }));
    vi.mocked(autorizarPostCommit).mockRejectedValue(new Error("ARCA caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await PATCH(req(ACEPTAR));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.estadoDiferencia).toBe("ACEPTADA");
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No");
    error.mockRestore();
  });

  it("sin caja o sin CAE: la diferencia se acepta con un pendiente y sin ARCA", async () => {
    vi.mocked(aceptarDiferencia).mockResolvedValue(resultado({ pendiente: { id: 55, esperaArca: true } }));

    const json = await (await PATCH(req(ACEPTAR))).json();

    expect(json).toMatchObject({ estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: { id: 55, esperaArca: true } });
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("devuelve las bajas registradas", async () => {
    vi.mocked(aceptarDiferencia).mockResolvedValue(resultado({ bajas: 2 }));
    expect((await (await PATCH(req(ACEPTAR))).json()).bajas).toBe(2);
  });

  it("404 si el pedido no es del comercio", async () => {
    vi.mocked(aceptarDiferencia).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    expect((await PATCH(req({ ...ACEPTAR, id: 999 }))).status).toBe(404);
  });

  it("409 si la diferencia ya fue resuelta (aceptar dos veces)", async () => {
    vi.mocked(aceptarDiferencia).mockRejectedValue(createError.conflict("La diferencia ya fue aceptada"));
    const res = await PATCH(req(ACEPTAR));
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toMatch(/ya fue aceptada/);
  });
});

describe("PATCH RECHAZAR_DIFERENCIA: rechazar", () => {
  it("rechaza con el comercio y el usuario de la sesión y el comentario recortado", async () => {
    const res = await PATCH(req({ id: "101", accion: "RECHAZAR_DIFERENCIA", comentario: "  La caja salió sana  " }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ pedidoId: 101, estadoDiferencia: "RECHAZADA" });
    expect(rechazarDiferencia).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      pedidoId: 101n,
      comentario: "La caja salió sana",
    });
    // No emite nada: ni ARCA ni lectura del depósito
    expect(aceptarDiferencia).not.toHaveBeenCalled();
    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });

  it("404 si el pedido no es del comercio", async () => {
    vi.mocked(rechazarDiferencia).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    expect((await PATCH(req({ ...RECHAZAR, id: 999 }))).status).toBe(404);
  });

  it("409 si la diferencia ya fue resuelta (rechazar dos veces)", async () => {
    vi.mocked(rechazarDiferencia).mockRejectedValue(createError.conflict("La diferencia ya fue rechazada"));
    const res = await PATCH(req(RECHAZAR));
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toMatch(/ya fue rechazada/);
  });
});
