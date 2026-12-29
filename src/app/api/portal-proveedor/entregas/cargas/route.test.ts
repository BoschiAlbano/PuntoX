/**
 * Tests de las cargas del proveedor (SPEC-PROV-008, D2 a D4, R7, R8, R13, §5.2).
 * Se mockean `getAuthContext`, Prisma y las operaciones de `carga.ts` y `hoja.ts`; `handleError`
 * es el real. Las reglas de la carga se prueban en `src/lib/entregas/carga.test.ts`: acá van los
 * permisos, la validación, el comercio de la sesión, la transacción y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import {
  agregarACarga,
  armarCarga,
  cambiarChofer,
  ordenarParadas,
  quitarDeCarga,
  salioCarga,
} from "@/lib/entregas/carga";
import { datosHojaDeCarga } from "@/lib/entregas/hoja";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    reparto: { findMany: vi.fn(), count: vi.fn() },
    persona: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/entregas/carga", () => ({
  agregarACarga: vi.fn(),
  armarCarga: vi.fn(),
  cambiarChofer: vi.fn(),
  ordenarParadas: vi.fn(),
  quitarDeCarga: vi.fn(),
  salioCarga: vi.fn(),
}));
vi.mock("@/lib/entregas/hoja", () => ({ datosHojaDeCarga: vi.fn() }));

const BASE = "http://localhost:3000/api/portal-proveedor/entregas/cargas";
const TENANT = 7;
const USUARIO = 11;

function req(method: string, query = "", body?: unknown) {
  return new NextRequest(`${BASE}${query}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** Una carga tal como la devuelve el `select` del listado. */
function cargaDb(extra: Record<string, unknown> = {}) {
  return {
    Id: BigInt(5),
    Numero: 12,
    Fecha: new Date("2026-12-16T00:00:00.000Z"),
    Estado: "ARMADO",
    DepositoId: BigInt(2),
    Deposito: { Nombre: "Casa Central" },
    ZonaRepartoId: BigInt(3),
    ZonaReparto: { Nombre: "Centro" },
    Vehiculo: "Kangoo",
    ChoferEmpleadoId: null,
    ChoferNombre: "Juan",
    FechaSalida: null,
    FechaCierre: null,
    Paradas: [{ Resultado: "PENDIENTE" }, { Resultado: "ENTREGADO" }],
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: USUARIO,
    user: {} as never,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["entregas:get", "entregas:set"],
  } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb({ tx: true })) as never);
  vi.mocked(prisma.reparto.findMany).mockResolvedValue([]);
  vi.mocked(prisma.reparto.count).mockResolvedValue(0);
  vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
});

/* ------------------------------ GET ------------------------------ */

describe("GET /api/portal-proveedor/entregas/cargas", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(req("GET"));
    expect(res.status).toBe(403);
    expect(prisma.reparto.findMany).not.toHaveBeenCalled();
  });

  it("pide entregas:get y tipo de comercio PROVEEDOR", async () => {
    await GET(req("GET"));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("lista las cargas del comercio con sus conteos", async () => {
    vi.mocked(prisma.reparto.findMany).mockResolvedValue([cargaDb()] as never);
    vi.mocked(prisma.reparto.count).mockResolvedValue(1);

    const res = await GET(req("GET"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.pagination).toMatchObject({ total: 1, page: 1, limit: 20, totalPages: 1 });
    expect(json.data[0]).toEqual({
      id: 5,
      numero: 12,
      fecha: "2026-12-16",
      estado: "ARMADO",
      deposito: { id: 2, nombre: "Casa Central" },
      zona: { id: 3, nombre: "Centro" },
      vehiculo: "Kangoo",
      chofer: "Juan",
      paradas: 2,
      pendientes: 1,
      fechaSalida: null,
      fechaCierre: null,
    });
    const donde = vi.mocked(prisma.reparto.findMany).mock.calls[0][0] as { where: Record<string, unknown> };
    expect(donde.where).toMatchObject({ TenantId: BigInt(TENANT) });
  });

  it("filtra por estado, fecha y zona sin salirse del comercio", async () => {
    await GET(req("GET", "?estado=ARMADO,EN_CURSO&fecha=2026-12-16&zonaId=3&tenantId=99"));
    const donde = vi.mocked(prisma.reparto.findMany).mock.calls[0][0] as { where: Record<string, unknown> };
    expect(donde.where).toMatchObject({
      TenantId: BigInt(TENANT),
      Estado: { in: ["ARMADO", "EN_CURSO"] },
      ZonaRepartoId: BigInt(3),
    });
    expect(donde.where.Fecha).toBeInstanceOf(Date);
  });

  it("el chofer que es empleado sale con su nombre, de una sola lectura de personas", async () => {
    vi.mocked(prisma.reparto.findMany).mockResolvedValue([
      cargaDb({ ChoferNombre: null, ChoferEmpleadoId: BigInt(40) }),
      cargaDb({ Id: BigInt(6), ChoferNombre: null, ChoferEmpleadoId: BigInt(40) }),
    ] as never);
    vi.mocked(prisma.reparto.count).mockResolvedValue(2);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      { Id: BigInt(40), Nombre: "Ana", Apellido: "Pérez" },
    ] as never);

    const json = await (await GET(req("GET"))).json();

    expect(json.data.map((c: { chofer: string }) => c.chofer)).toEqual(["Ana Pérez", "Ana Pérez"]);
    expect(prisma.persona.findMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.persona.findMany).mock.calls[0][0]).toMatchObject({
      where: { Id: { in: [BigInt(40)] }, TenantId: BigInt(TENANT) },
    });
  });

  it("con ?Id= devuelve la hoja de esa carga, del comercio de la sesión", async () => {
    vi.mocked(datosHojaDeCarga).mockResolvedValue({ carga: { id: 5 }, totalPorArticulo: [], paradas: [] } as never);

    const res = await GET(req("GET", "?Id=5&orden=ubicacion"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ carga: { id: 5 }, totalPorArticulo: [], paradas: [] });
    expect(datosHojaDeCarga).toHaveBeenCalledWith(prisma, {
      tenantId: BigInt(TENANT),
      repartoId: 5,
      orden: "ubicacion",
    });
    expect(prisma.reparto.findMany).not.toHaveBeenCalled();
  });

  it("404 con la carga de otro comercio", async () => {
    vi.mocked(datosHojaDeCarga).mockRejectedValue(createError.notFound("Carga no encontrada"));
    const res = await GET(req("GET", "?Id=5"));
    expect(res.status).toBe(404);
  });

  it("400 con un estado, un orden o un id inválido", async () => {
    for (const query of ["?estado=LISTA", "?orden=color", "?Id=abc", "?fecha=2026-13-01"]) {
      const res = await GET(req("GET", query));
      expect(res.status, query).toBe(400);
    }
  });
});

/* ------------------------------ POST ------------------------------ */

describe("POST /api/portal-proveedor/entregas/cargas", () => {
  const cuerpo = { pedidoIds: [101, 102], fecha: "2026-12-16" };

  function armadoOk() {
    vi.mocked(armarCarga).mockResolvedValue({
      reparto: { Id: BigInt(5), Numero: 12, Estado: "ARMADO" },
      paradas: [
        { pedidoId: BigInt(102), orden: 1 },
        { pedidoId: BigInt(101), orden: 2 },
      ],
      pedidosConFechaNueva: [BigInt(101)],
    } as never);
  }

  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(req("POST", "", cuerpo));
    expect(res.status).toBe(403);
    expect(armarCarga).not.toHaveBeenCalled();
  });

  it("pide entregas:set y tipo de comercio PROVEEDOR", async () => {
    armadoOk();
    await POST(req("POST", "", cuerpo));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
    expect(SET_PERMISSIONS.ENTREGAS).toBe("entregas:set");
  });

  it("arma la carga en una transacción con el comercio y el usuario de la sesión (201)", async () => {
    armadoOk();

    const res = await POST(
      req("POST", "", {
        ...cuerpo,
        zonaRepartoId: 3,
        vehiculo: "  Kangoo ",
        chofer: "Juan",
        observaciones: "Salir temprano",
      }),
    );
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toEqual({
      id: 5,
      numero: 12,
      fecha: "2026-12-16",
      estado: "ARMADO",
      paradas: [
        { pedidoId: 102, orden: 1 },
        { pedidoId: 101, orden: 2 },
      ],
      pedidosConFechaNueva: [101],
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(armarCarga).toHaveBeenCalledWith(
      { tx: true },
      {
        tenantId: BigInt(TENANT),
        usuarioId: BigInt(USUARIO),
        pedidoIds: [101, 102],
        fecha: "2026-12-16",
        zonaRepartoId: 3,
        vehiculo: "Kangoo",
        choferEmpleadoId: undefined,
        choferNombre: "Juan",
        observaciones: "Salir temprano",
      },
    );
  });

  it("acepta un empleado como chofer", async () => {
    armadoOk();
    await POST(req("POST", "", { ...cuerpo, choferEmpleadoId: "40" }));
    expect(vi.mocked(armarCarga).mock.calls[0][1]).toMatchObject({ choferEmpleadoId: 40 });
  });

  it("400 con un cuerpo inválido y no arma nada", async () => {
    const invalidos: unknown[] = [
      {},
      { fecha: "2026-12-16" },
      { pedidoIds: [], fecha: "2026-12-16" },
      { pedidoIds: [101, 101], fecha: "2026-12-16" },
      { pedidoIds: [0], fecha: "2026-12-16" },
      { pedidoIds: [101], fecha: "16/12/2026" },
      { pedidoIds: [101] },
      { ...cuerpo, tenantId: 99 },
      { ...cuerpo, usuarioId: 99 },
      { ...cuerpo, estado: "EN_CURSO" },
    ];
    for (const body of invalidos) {
      const res = await POST(req("POST", "", body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(armarCarga).not.toHaveBeenCalled();
  });

  it.each([
    ["R7: un pedido ya está en otra carga abierta", createError.conflict("El pedido PED-000101 ya está en la carga N.º 4"), 409],
    ["R13: un pedido es para retirar", createError.conflict("Este pedido es para retirar en el local"), 409],
    ["depósitos distintos", createError.validation("Los pedidos de una carga tienen que ser del mismo depósito"), 400],
    ["un pedido de otro comercio", createError.notFound("Pedido no encontrado"), 404],
    ["una zona que no es del comercio", createError.validation("La zona de reparto no existe en este comercio"), 400],
  ])("%s: responde %i del dominio", async (_nombre, error, status) => {
    vi.mocked(armarCarga).mockRejectedValue(error);
    const res = await POST(req("POST", "", cuerpo));
    expect(res.status).toBe(status);
    expect((await res.json()).error.message).toBe(error.message);
  });
});

/* ------------------------------ PATCH ------------------------------ */

describe("PATCH /api/portal-proveedor/entregas/cargas", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await PATCH(req("PATCH", "", { id: 5, accion: "SALIR" }));
    expect(res.status).toBe(403);
    expect(salioCarga).not.toHaveBeenCalled();
  });

  it("pide entregas:set y tipo de comercio PROVEEDOR", async () => {
    vi.mocked(salioCarga).mockResolvedValue({ repartoId: BigInt(5), numero: 12, fechaSalida: new Date() });
    await PATCH(req("PATCH", "", { id: 5, accion: "SALIR" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("AGREGAR suma pedidos a la carga", async () => {
    vi.mocked(agregarACarga).mockResolvedValue({
      paradas: [{ pedidoId: BigInt(103), orden: 3 }],
      pedidosConFechaNueva: [],
    });

    const res = await PATCH(req("PATCH", "", { id: 5, accion: "AGREGAR", pedidoIds: [103] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      paradas: [{ pedidoId: 103, orden: 3 }],
      pedidosConFechaNueva: [],
    });
    expect(agregarACarga).toHaveBeenCalledWith(
      { tx: true },
      { tenantId: BigInt(TENANT), usuarioId: BigInt(USUARIO), repartoId: 5, pedidoIds: [103] },
    );
  });

  it("QUITAR devuelve el pedido al estado que tenía", async () => {
    vi.mocked(quitarDeCarga).mockResolvedValue({ estadoDevuelto: "NO_ENTREGADO" });

    const res = await PATCH(req("PATCH", "", { id: 5, accion: "QUITAR", pedidoId: 101 }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 5, pedidoId: 101, estadoDevuelto: "NO_ENTREGADO" });
    expect(quitarDeCarga).toHaveBeenCalledWith(
      { tx: true },
      { tenantId: BigInt(TENANT), usuarioId: BigInt(USUARIO), repartoId: 5, pedidoId: 101 },
    );
  });

  it("ORDENAR manda los ids de los pedidos en el orden nuevo", async () => {
    vi.mocked(ordenarParadas).mockResolvedValue({
      paradas: [
        { pedidoId: BigInt(102), orden: 1 },
        { pedidoId: BigInt(101), orden: 2 },
      ],
    });

    const res = await PATCH(req("PATCH", "", { id: 5, accion: "ORDENAR", ordenIds: [102, 101] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      paradas: [
        { pedidoId: 102, orden: 1 },
        { pedidoId: 101, orden: 2 },
      ],
    });
    expect(ordenarParadas).toHaveBeenCalledWith(
      { tx: true },
      { tenantId: BigInt(TENANT), repartoId: 5, ordenIds: [102, 101] },
    );
  });

  it("SALIR pasa la carga a EN_CURSO", async () => {
    const salida = new Date("2026-12-16T11:00:00.000Z");
    vi.mocked(salioCarga).mockResolvedValue({ repartoId: BigInt(5), numero: 12, fechaSalida: salida });

    const res = await PATCH(req("PATCH", "", { id: 5, accion: "SALIR" }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 5,
      numero: 12,
      estado: "EN_CURSO",
      fechaSalida: salida.toISOString(),
    });
    expect(salioCarga).toHaveBeenCalledWith({ tx: true }, { tenantId: BigInt(TENANT), repartoId: 5 });
  });

  it("CHOFER cambia quién lleva la carga (SPEC-CALLE-003 PQ6)", async () => {
    const res = await PATCH(req("PATCH", "", { id: 5, accion: "CHOFER", choferEmpleadoId: 44 }));
    expect(res.status).toBe(200);
    expect(vi.mocked(cambiarChofer).mock.calls[0]).toEqual([
      { tx: true },
      expect.objectContaining({ tenantId: BigInt(TENANT), repartoId: 5, choferEmpleadoId: 44 }),
    ]);
  });

  it("400 con una acción o un cuerpo inválido", async () => {
    const invalidos: unknown[] = [
      {},
      { id: 5 },
      { id: 5, accion: "CERRAR" },
      { accion: "SALIR" },
      { id: 5, accion: "AGREGAR" },
      { id: 5, accion: "AGREGAR", pedidoIds: [] },
      { id: 5, accion: "QUITAR" },
      { id: 5, accion: "ORDENAR", ordenIds: [1, 1] },
      { id: 5, accion: "SALIR", tenantId: 99 },
      { id: 5, accion: "SALIR", pedidoId: 1 },
    ];
    for (const body of invalidos) {
      const res = await PATCH(req("PATCH", "", body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["AGREGAR", { id: 5, accion: "AGREGAR", pedidoIds: [103] }, agregarACarga],
    ["QUITAR", { id: 5, accion: "QUITAR", pedidoId: 101 }, quitarDeCarga],
    ["ORDENAR", { id: 5, accion: "ORDENAR", ordenIds: [101] }, ordenarParadas],
    ["SALIR", { id: 5, accion: "SALIR" }, salioCarga],
  ] as const)("%s en una carga que ya salió o cerró responde 409", async (_accion, body, operacion) => {
    vi.mocked(operacion as typeof salioCarga).mockRejectedValue(
      createError.conflict("La carga N.º 12 ya salió: no se puede cambiar"),
    );
    const res = await PATCH(req("PATCH", "", body));
    expect(res.status).toBe(409);
  });

  it("404 con una carga de otro comercio", async () => {
    vi.mocked(salioCarga).mockRejectedValue(createError.notFound("Carga no encontrada"));
    const res = await PATCH(req("PATCH", "", { id: 5, accion: "SALIR" }));
    expect(res.status).toBe(404);
  });

  it("SALIR sin paradas responde 400", async () => {
    vi.mocked(salioCarga).mockRejectedValue(
      createError.validation("La carga no tiene paradas: sumá pedidos antes de que salga"),
    );
    const res = await PATCH(req("PATCH", "", { id: 5, accion: "SALIR" }));
    expect(res.status).toBe(400);
  });
});
