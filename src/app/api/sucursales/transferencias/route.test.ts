/** Rutas de transferencias (SPEC-STOCK-001, §5.2): sesión, validación y a qué función llaman. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import * as nucleo from "@/lib/stock/transferencias";
import * as consultas from "@/lib/stock/transferenciasConsultas";
import { avisarTransferencia } from "@/lib/stock/transferenciasAvisos";
import { GET, POST } from "./route";
import { PATCH } from "./[id]/route";
import { GET as GET_DESTINOS } from "./destinos/route";
import { GET as GET_ARTICULOS } from "./articulos/route";
import { GET as GET_SUGERENCIA } from "./sugerencia/route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/stock/transferencias", () => ({
  MENSAJE_NO_ENCONTRADA: "Transferencia no encontrada",
  crearTransferencia: vi.fn(),
  editarTransferencia: vi.fn(),
  enviarTransferencia: vi.fn(),
  recibirTransferencia: vi.fn(),
  anularTransferencia: vi.fn(),
}));
vi.mock("@/lib/stock/transferenciasConsultas", () => ({
  listarTransferencias: vi.fn(),
  detalleTransferencia: vi.fn(),
  destinosPosibles: vi.fn(),
  buscarArticulos: vi.fn(),
  sugerirTransferencia: vi.fn(),
}));
vi.mock("@/lib/stock/transferenciasAvisos", () => ({ avisarTransferencia: vi.fn() }));

const URL_BASE = "http://localhost/api/sucursales/transferencias";
const sesion = (extra = {}) =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 7, usuarioId: 9, sucursalId: 1, isAdministrador: false, isSuperAdmin: false, ...extra,
  } as never);
const get = (ruta = "") => new NextRequest(`${URL_BASE}${ruta}`);
const conBody = (method: string, body: unknown) => new NextRequest(URL_BASE, { method, body: JSON.stringify(body) });
const patch = (body: unknown, id = "50") => PATCH(conBody("PATCH", body), { params: Promise.resolve({ id }) });
const ctx = { tenantId: 7, usuarioId: 9, sucursalId: 1 };
const hecha = { id: 50, numero: 12, estado: "ENVIADA" } as never;
const renglones = [{ articuloId: 11, cantidad: 12 }];

beforeEach(() => {
  vi.clearAllMocks();
  sesion();
});

it("sin permiso responde 403, no 500, en todas", async () => {
  vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
  const respuestas = await Promise.all([
    GET(get()), POST(conBody("POST", {})), patch({}), GET_DESTINOS(get()), GET_ARTICULOS(get()), GET_SUGERENCIA(get()),
  ]);
  expect(respuestas.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
});

it("sin sucursal activa responde 400 en todas", async () => {
  sesion({ sucursalId: 0 });
  const respuestas = await Promise.all([
    GET(get()), POST(conBody("POST", {})), patch({ accion: "ENVIAR" }), GET_DESTINOS(get()), GET_ARTICULOS(get()), GET_SUGERENCIA(get()),
  ]);
  expect(respuestas.map((r) => r.status)).toEqual([400, 400, 400, 400, 400, 400]);
});

describe("GET", () => {
  it("lista con los filtros de la sucursal activa", async () => {
    vi.mocked(consultas.listarTransferencias).mockResolvedValue({ data: [] } as never);
    const res = await GET(get("?q=12&estado=ENVIADA,RECIBIDA&direccion=ENVIADAS&conDiferencias=true&page=2&limit=5"));
    expect(res.status).toBe(200);
    expect(consultas.listarTransferencias).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 7, sucursalId: 1, todas: false, q: "12", estados: ["ENVIADA", "RECIBIDA"],
      direccion: "ENVIADAS", conDiferencias: true, page: 2, limit: 5,
    });
  });

  it("un estado inválido es 400", async () => {
    expect((await GET(get("?estado=PERDIDA"))).status).toBe(400);
  });

  it("'todas' es solo del administrador", async () => {
    expect((await GET(get("?todas=true"))).status).toBe(403);
    sesion({ isAdministrador: true, sucursalId: 0 });
    vi.mocked(consultas.listarTransferencias).mockResolvedValue({ data: [] } as never);
    expect((await GET(get("?todas=true"))).status).toBe(200);
  });

  it("?Id= devuelve una, con el alcance de la sucursal activa", async () => {
    vi.mocked(consultas.detalleTransferencia).mockResolvedValue({ id: 50 } as never);
    expect((await GET(get("?Id=50"))).status).toBe(200);
    expect(consultas.detalleTransferencia).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 7, id: 50n, alcance: { sucursalIds: [1] },
    });
    expect((await GET(get("?Id=abc"))).status).toBe(404);
  });
});

describe("POST", () => {
  it("crea el borrador con el origen de la sesión, aunque el body mande otro", async () => {
    vi.mocked(nucleo.crearTransferencia).mockResolvedValue(hecha);
    const res = await POST(conBody("POST", { sucursalDestinoId: 2, renglones, tenantId: 99, sucursalOrigenId: 3 }));
    expect(res.status).toBe(201);
    expect(nucleo.crearTransferencia).toHaveBeenCalledWith(ctx, { sucursalDestinoId: 2, observacion: null, renglones });
    expect(avisarTransferencia).not.toHaveBeenCalled();
  });

  it("sin renglones es 400", async () => {
    expect((await POST(conBody("POST", { sucursalDestinoId: 2, renglones: [] }))).status).toBe(400);
  });
});

describe("PATCH", () => {
  it.each([
    ["ENVIAR", {}, "enviarTransferencia"],
    ["ANULAR", {}, "anularTransferencia"],
    ["RECIBIR", { renglones: [{ articuloId: 11, cantidadRecibida: 11 }] }, "recibirTransferencia"],
  ] as const)("%s llama al núcleo y avisa", async (accion, extra, funcion) => {
    vi.mocked(nucleo[funcion]).mockResolvedValue(hecha);
    expect((await patch({ accion, ...extra })).status).toBe(200);
    expect(vi.mocked(nucleo[funcion]).mock.calls[0].slice(0, 2)).toEqual([ctx, 50n]);
    expect(avisarTransferencia).toHaveBeenCalledWith({ tenantId: 7, usuarioId: 9 }, accion, hecha);
  });

  it("EDITAR no avisa", async () => {
    vi.mocked(nucleo.editarTransferencia).mockResolvedValue(hecha);
    expect((await patch({ accion: "EDITAR", sucursalDestinoId: 2, renglones })).status).toBe(200);
    expect(avisarTransferencia).not.toHaveBeenCalled();
  });

  it("si el núcleo rechaza, pasa el estado y el detalle, y no avisa", async () => {
    vi.mocked(nucleo.enviarTransferencia).mockRejectedValue(
      createError.validation("Yerba: hay 5 disponibles", { faltantes: [{ articuloId: 11, disponible: 5 }] }),
    );
    const res = await patch({ accion: "ENVIAR" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatchObject({
      message: "Yerba: hay 5 disponibles",
      details: { faltantes: [{ articuloId: 11, disponible: 5 }] },
    });
    expect(avisarTransferencia).not.toHaveBeenCalled();
  });

  it("acción desconocida 400; id inválido 404", async () => {
    expect((await patch({ accion: "BORRAR" })).status).toBe(400);
    expect((await patch({ accion: "ENVIAR" }, "abc")).status).toBe(404);
  });
});

it("el buscador y la sugerencia piden el destino", async () => {
  expect((await GET_ARTICULOS(get("/articulos?q=yer"))).status).toBe(400);
  vi.mocked(consultas.buscarArticulos).mockResolvedValue([]);
  vi.mocked(consultas.sugerirTransferencia).mockResolvedValue({ articulos: [], sinStock: [] });
  expect((await GET_ARTICULOS(get("/articulos?q=yer&sucursalDestinoId=2"))).status).toBe(200);
  expect(consultas.buscarArticulos).toHaveBeenCalledWith(expect.anything(), {
    tenantId: 7, sucursalId: 1, sucursalDestinoId: 2n, q: "yer",
  });
  expect((await GET_SUGERENCIA(get("/sugerencia?sucursalDestinoId=2"))).status).toBe(200);
});
