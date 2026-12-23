/**
 * Pendientes para la caja de las entregas (SPEC-PROV-008, D15, CAJA-3, PD9).
 * Se mockean `getAuthContext`, `listarPendientes()`, `resolverPendiente()` y
 * `autorizarPostCommit`; `handleError` y Zod son los reales. La lógica de resolver (NC, cobro,
 * baja, R9) se prueba en `pendientes.test.ts`: acá van los permisos, la validación, la sucursal y
 * el comercio de la sesión, ARCA y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  listarPendientes,
  resolverPendiente,
  type ResultadoResolver,
} from "@/lib/entregas/pendientes";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/entregas/pendientes", () => ({ listarPendientes: vi.fn(), resolverPendiente: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));

const URL_BASE = "http://localhost:3000/api/caja/pendientes-entregas";
const TENANT = 7;
const USUARIO = 11;
const SUCURSAL = 2;

const get = (qs = "") => new NextRequest(`${URL_BASE}${qs}`);
const patch = (body?: unknown) =>
  new NextRequest(URL_BASE, {
    method: "PATCH",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

function sesion(sucursalId = SUCURSAL) {
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: USUARIO,
    sucursalId,
    tipoComercio: "PROVEEDOR",
  } as never);
}

const NC = { id: 900, numero: 15, total: 1500, esDevolucion: false, enviarAArca: true };

function resuelto(extra: Partial<ResultadoResolver> = {}): ResultadoResolver {
  return {
    pendienteId: 5,
    tipo: "NC_POR_EMITIR",
    pedidoId: 101,
    notaCredito: null,
    cobro: null,
    bajas: 0,
    ...extra,
  };
}

const PAGINACION = { total: 0, page: 1, limit: 20, totalPages: 1 };
const COBRO = { monto: 5000, formasPago: [{ tipoPago: 1, monto: 5000 }] };

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
  vi.mocked(listarPendientes).mockResolvedValue({ data: [], pagination: PAGINACION });
  vi.mocked(resolverPendiente).mockResolvedValue(resuelto());
  vi.mocked(autorizarPostCommit).mockResolvedValue({
    resultado: null,
    fiscal: { estadoVisible: "Sí", mensaje: "La nota de crédito quedó registrada y autorizada", cae: "7412" },
    compat: { arcaStatus: "AUTORIZADO", cae: "7412" },
  } as never);
});

describe("GET /api/caja/pendientes-entregas", () => {
  it("pide caja:get y tipo de comercio PROVEEDOR", async () => {
    await GET(get());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.CAJA, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("403 sin permiso o si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValueOnce(new PermisoError("Permiso denegado", 403));
    expect((await GET(get())).status).toBe(403);
    vi.mocked(getAuthContext).mockRejectedValueOnce(createError.forbidden("Esta función es solo para proveedores"));
    expect((await GET(get())).status).toBe(403);
    expect(listarPendientes).not.toHaveBeenCalled();
  });

  it("400 sin sucursal activa", async () => {
    sesion(0);
    const res = await GET(get());
    expect(res.status).toBe(400);
    expect(listarPendientes).not.toHaveBeenCalled();
  });

  it("lista los de la sucursal activa y el comercio de la sesión, con paginación", async () => {
    vi.mocked(listarPendientes).mockResolvedValue({
      data: [{ id: 5, tipo: "NC_POR_EMITIR", estado: "PENDIENTE", pedidoId: 101 } as never],
      pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });

    const res = await GET(get());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.pagination.total).toBe(1);
    expect(listarPendientes).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      sucursalId: BigInt(SUCURSAL),
      estado: undefined,
      page: 1,
      limit: 20,
    });
  });

  it("filtra por estado y pagina", async () => {
    await GET(get("?estado=RESUELTO&page=2&limit=5"));
    expect(listarPendientes).toHaveBeenCalledWith(
      expect.objectContaining({ estado: "RESUELTO", page: 2, limit: 5 }),
    );
  });

  it("ignora un filtro vacío", async () => {
    expect((await GET(get("?estado="))).status).toBe(200);
    expect(listarPendientes).toHaveBeenCalledWith(expect.objectContaining({ estado: undefined }));
  });

  it("el comercio y la sucursal salen de la sesión, no de la query", async () => {
    await GET(get("?tenantId=99&sucursalId=88"));
    expect(listarPendientes).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: BigInt(TENANT), sucursalId: BigInt(SUCURSAL) }),
    );
  });

  it("400 con un estado o una página inválidos", async () => {
    for (const qs of ["?estado=OTRO", "?page=0", "?page=abc", "?limit=0", "?limit=1000"]) {
      expect((await GET(get(qs))).status, qs).toBe(400);
    }
    expect(listarPendientes).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/caja/pendientes-entregas: permisos y validación", () => {
  it("pide ventas:set y tipo de comercio PROVEEDOR", async () => {
    await PATCH(patch({ id: 5, accion: "RESOLVER" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("403 sin permiso o si el comercio no es proveedor, y no resuelve", async () => {
    vi.mocked(getAuthContext).mockRejectedValueOnce(new PermisoError("Permiso denegado", 403));
    expect((await PATCH(patch({ id: 5, accion: "RESOLVER" }))).status).toBe(403);
    vi.mocked(getAuthContext).mockRejectedValueOnce(createError.forbidden("Esta función es solo para proveedores"));
    expect((await PATCH(patch({ id: 5, accion: "RESOLVER" }))).status).toBe(403);
    expect(resolverPendiente).not.toHaveBeenCalled();
  });

  it("400 sin sucursal activa: la caja es la de la sucursal activa", async () => {
    sesion(0);
    const res = await PATCH(patch({ id: 5, accion: "RESOLVER" }));
    expect(res.status).toBe(400);
    expect(resolverPendiente).not.toHaveBeenCalled();
  });

  it("400 con un cuerpo inválido y no resuelve nada", async () => {
    const invalidos: unknown[] = [
      {},
      { id: 5 },
      { accion: "RESOLVER" },
      { id: "abc", accion: "RESOLVER" },
      { id: 0, accion: "RESOLVER" },
      { id: 5, accion: "DESCARTAR" },
      { id: 5, accion: "RESOLVER", tenantId: 99 },
      { id: 5, accion: "RESOLVER", sucursalId: 3 },
      { id: 5, accion: "RESOLVER", usuarioId: 3 },
      { id: 5, accion: "RESOLVER", datos: { monto: 0, formasPago: [{ tipoPago: 1, monto: 0 }] } },
      { id: 5, accion: "RESOLVER", datos: { monto: 100, formasPago: [] } },
      { id: 5, accion: "RESOLVER", datos: { monto: 100 } },
      { id: 5, accion: "RESOLVER", datos: { ...COBRO, comprobanteId: 3 } },
    ];
    for (const body of invalidos) {
      expect((await PATCH(patch(body))).status, JSON.stringify(body)).toBe(400);
    }
    expect((await PATCH(patch())).status).toBe(400);
    expect(resolverPendiente).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/caja/pendientes-entregas: resolver", () => {
  it("resuelve con el comercio, el usuario y la sucursal activa de la sesión", async () => {
    const res = await PATCH(patch({ id: "5", accion: "RESOLVER" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ pendienteId: 5, tipo: "NC_POR_EMITIR", pedidoId: 101, notaCredito: null });
    expect(resolverPendiente).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      sucursalId: BigInt(SUCURSAL),
      pendienteId: 5,
      datos: undefined,
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("un cobro: pasa los datos corregidos de monto y medios", async () => {
    vi.mocked(resolverPendiente).mockResolvedValue(
      resuelto({
        tipo: "COBRO_POR_REGISTRAR",
        cobro: { aplicadoId: 70, aplicado: 5000, excedenteId: null, excedente: 0 },
      }),
    );

    const res = await PATCH(patch({ id: 6, accion: "RESOLVER", datos: COBRO }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.cobro).toMatchObject({ aplicadoId: 70, aplicado: 5000 });
    expect(resolverPendiente).toHaveBeenCalledWith(expect.objectContaining({ pendienteId: 6, datos: COBRO }));
  });

  it("una NC con ARCA: se envía después del commit con la sucursal activa y la respuesta trae `fiscal`", async () => {
    vi.mocked(resolverPendiente).mockResolvedValue(resuelto({ notaCredito: NC, bajas: 1 }));

    const res = await PATCH(patch({ id: 5, accion: "RESOLVER" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarPostCommit).toHaveBeenCalledWith({
      comprobanteId: 900n,
      tenantId: BigInt(TENANT),
      sucursalId: BigInt(SUCURSAL),
      operacion: "nota-credito",
      usuarioId: BigInt(USUARIO),
    });
    expect(json.bajas).toBe(1);
    expect(json.notaCredito).toMatchObject({ id: 900, arcaStatus: "AUTORIZADO", cae: "7412" });
    expect(json.notaCredito.fiscal.estadoVisible).toBe("Sí");
  });

  it("una devolución no va a ARCA: fiscal 'No aplica'", async () => {
    vi.mocked(resolverPendiente).mockResolvedValue(
      resuelto({ notaCredito: { ...NC, esDevolucion: true, enviarAArca: false } }),
    );

    const json = await (await PATCH(patch({ id: 5, accion: "RESOLVER" }))).json();

    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
  });

  it("si ARCA falla, el pendiente queda resuelto (200) y `fiscal` dice que falta enviar la NC", async () => {
    vi.mocked(resolverPendiente).mockResolvedValue(resuelto({ notaCredito: NC }));
    vi.mocked(autorizarPostCommit).mockRejectedValue(new Error("ARCA caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await PATCH(patch({ id: 5, accion: "RESOLVER" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No");
    error.mockRestore();
  });

  it("404 si el pendiente no es del comercio", async () => {
    vi.mocked(resolverPendiente).mockRejectedValue(createError.notFound("Pendiente no encontrado"));
    expect((await PATCH(patch({ id: 999, accion: "RESOLVER" }))).status).toBe(404);
  });

  it("400 sin la caja abierta del depósito o si el pendiente es de otra sucursal", async () => {
    vi.mocked(resolverPendiente).mockRejectedValue(
      createError.validation("Para resolverlo necesitás tener abierta la caja de este depósito"),
    );
    expect((await PATCH(patch({ id: 5, accion: "RESOLVER" }))).status).toBe(400);
  });

  it("409 si ya estaba resuelto (R9) o si la NC espera a ARCA", async () => {
    vi.mocked(resolverPendiente).mockRejectedValueOnce(createError.conflict("Este pendiente ya está resuelto"));
    expect((await PATCH(patch({ id: 5, accion: "RESOLVER" }))).status).toBe(409);
    vi.mocked(resolverPendiente).mockRejectedValueOnce(
      createError.conflict("La factura todavía no está autorizada por ARCA", { esperaArca: true }),
    );
    expect((await PATCH(patch({ id: 5, accion: "RESOLVER" }))).status).toBe(409);
  });
});
