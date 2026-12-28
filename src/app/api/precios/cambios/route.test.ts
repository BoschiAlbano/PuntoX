/** Tests de /api/precios/cambios (SPEC-PREC-001 D4, D9, C7). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { aplicarCambio } from "@/lib/precios/aplicar";
import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/precios/aplicar", () => ({
  aplicarCambio: vi.fn(),
  bloquearArticulos: vi.fn(),
  escribirRenglones: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    cambioPrecio: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    cambioPrecioDetalle: { count: vi.fn(), findMany: vi.fn() },
    comunicadoProveedor: { updateMany: vi.fn() },
    listaPrecio: { findMany: vi.fn() },
    usuario: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

type Mock = ReturnType<typeof vi.fn>;
const cambio = prisma.cambioPrecio as unknown as Record<string, Mock>;
const detalle = prisma.cambioPrecioDetalle as unknown as Record<string, Mock>;
const comunicado = prisma.comunicadoProveedor as unknown as Record<string, Mock>;
const queryRaw = prisma.$queryRaw as unknown as Mock;
const executeRaw = prisma.$executeRaw as unknown as Mock;

const T = BigInt(1);
const creado = new Date("2026-12-02T15:00:00Z");
const fila = {
  Id: BigInt(7),
  Numero: 3,
  VigenteDesde: new Date("2026-12-07T00:00:00Z"),
  Descripcion: "Lácteos",
  Regla: {
    objetivo: "lista_especifica",
    listaPrecioId: 5,
    tipo: "incremento_porcentaje",
    valor: 8,
    redondear: true,
    redondeoTipo: "ceil_99",
  },
  Estado: "PROGRAMADO",
  CantidadArticulos: 40,
  Omitidos: 0,
  HabiaCambiado: 0,
  FechaInicioAplicacion: null,
  FechaAplicacion: null,
  FechaCancelacion: null,
  FechaCreacion: creado,
  ComunicadoId: BigInt(2),
  Comunicado: { Estado: "ENVIADO" },
  UsuarioId: BigInt(4),
};
const esperado = {
  Id: 7,
  numero: 3,
  fecha: "2026-12-07",
  descripcion: "Lácteos",
  regla: { ...fila.Regla, listaNombre: "Mayorista" },
  estado: "PROGRAMADO",
  enCurso: false,
  articulos: 40,
  omitidos: 0,
  habiaCambiado: 0,
  usuario: "Ana Paz",
  avisado: true,
  fechaCreacion: creado.toISOString(),
  fechaAplicacion: null,
  fechaCancelacion: null,
};

const URL_BASE = "http://localhost/api/precios/cambios";
const get = (query = "") => GET(new NextRequest(`${URL_BASE}${query}`));
const patch = (body: unknown) =>
  PATCH(new NextRequest(URL_BASE, { method: "PATCH", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 4 } as never);
  cambio.count.mockResolvedValue(1);
  cambio.findMany.mockResolvedValue([fila]);
  cambio.findFirst.mockResolvedValue(fila);
  (prisma.listaPrecio.findMany as unknown as Mock).mockResolvedValue([
    { Id: BigInt(5), Nombre: "Mayorista" },
  ]);
  (prisma.usuario.findMany as unknown as Mock).mockResolvedValue([
    { Id: BigInt(4), Nombre: "ana", Persona_Empleado: { Persona: { Nombre: "Ana", Apellido: "Paz" } } },
  ]);
  (prisma.$transaction as unknown as Mock).mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
});

describe("GET listado", () => {
  it("formato estándar, del más nuevo al más viejo y solo del comercio", async () => {
    const res = await get();
    expect(await res.json()).toMatchObject({
      data: [esperado],
      pagination: { total: 1, page: 1, totalPages: 1 },
    });
    expect(cambio.findMany.mock.calls[0][0]).toMatchObject({
      where: { TenantId: T },
      orderBy: [{ Numero: "desc" }, { Id: "desc" }],
    });
  });

  it("filtra por texto o número y por estado, ordena y pagina", async () => {
    await get("?q=12&estado=APLICADO&sortBy=fecha&sortOrder=asc&page=3&limit=10");
    expect(cambio.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        TenantId: T,
        Estado: "APLICADO",
        OR: [{ Descripcion: { contains: "12", mode: "insensitive" } }, { Numero: 12 }],
      },
      orderBy: [{ VigenteDesde: "asc" }, { Id: "desc" }],
      skip: 20,
      take: 10,
    });
  });

  it.each([[{ Estado: "BORRADOR" }], [{ Estado: "PROGRAMADO" }], [{ Estado: "RETIRADO" }], [null]])(
    "con el comunicado %j no figura como avisado",
    async (Comunicado) => {
      cambio.findMany.mockResolvedValue([{ ...fila, Comunicado }]);
      expect((await (await get()).json()).data[0].avisado).toBe(false);
    },
  );

  it("estado u orden inválido: 400", async () => {
    expect((await get("?estado=OTRO")).status).toBe(400);
    expect((await get("?sortBy=TenantId")).status).toBe(400);
  });
});

describe("GET ?Id=", () => {
  it("devuelve el cambio y su detalle paginado, con filtro por resultado", async () => {
    detalle.count.mockResolvedValue(2);
    const renglon = {
      Id: BigInt(1),
      ArticuloId: BigInt(100),
      ListaPrecioId: null,
      PrecioAnterior: "900.00",
      PrecioNuevo: "970.00",
      PorcentajeNuevo: null,
      Resultado: "HABIA_CAMBIADO",
      Articulo: { Codigo: 15, Descripcion: "Leche 1 l" },
      ListaPrecio: null,
    };
    detalle.findMany.mockResolvedValue([
      renglon,
      {
        ...renglon,
        Id: BigInt(2),
        ListaPrecioId: BigInt(5),
        PorcentajeNuevo: "30.00",
        ListaPrecio: { Nombre: "Mayorista" },
      },
    ]);
    const res = await get("?Id=7&resultado=HABIA_CAMBIADO&limit=50");
    const base = {
      articuloId: 100,
      codigo: 15,
      descripcion: "Leche 1 l",
      precioAnterior: 900,
      precioNuevo: 970,
      resultado: "HABIA_CAMBIADO",
    };
    expect(await res.json()).toMatchObject({
      cambio: esperado,
      data: [
        { ...base, Id: 1, listaPrecioId: null, lista: "Costo", porcentajeNuevo: null },
        { ...base, Id: 2, listaPrecioId: 5, lista: "Mayorista", porcentajeNuevo: 30 },
      ],
      pagination: { total: 2, limit: 50 },
    });
    expect(detalle.findMany.mock.calls[0][0].where).toEqual({
      CambioId: BigInt(7),
      TenantId: T,
      Resultado: "HABIA_CAMBIADO",
    });
  });

  it("de otro comercio: 404; Id inválido: 400", async () => {
    cambio.findFirst.mockResolvedValue(null);
    expect((await get("?Id=99")).status).toBe(404);
    expect(cambio.findFirst.mock.calls[0][0].where).toEqual({ Id: BigInt(99), TenantId: T });
    expect((await get("?Id=abc")).status).toBe(400);
    expect(detalle.findMany).not.toHaveBeenCalled();
  });
});

describe("PATCH", () => {
  const enBase = (Estado: string, FechaInicioAplicacion: Date | null = null) =>
    queryRaw.mockResolvedValue([{ Estado, FechaInicioAplicacion }]);
  afterEach(() => vi.useRealTimers());

  it("cancela uno programado, con la fila bloqueada", async () => {
    enBase("PROGRAMADO");
    const res = await patch({ id: 7, accion: "CANCELAR" });
    expect(await res.json()).toEqual({ success: true, id: 7, estado: "CANCELADO" });
    const [sql, ...valores] = queryRaw.mock.calls[0];
    expect(String(sql)).toContain("FOR UPDATE");
    expect(valores).toEqual([BigInt(7), T]);
    expect(cambio.updateMany).toHaveBeenCalledWith({
      where: { Id: BigInt(7), TenantId: T },
      data: { Estado: "CANCELADO", FechaCancelacion: expect.any(Date) },
    });
  });

  const aplicado = {
    estado: "APLICADO", terminadoAhora: true, articulosActualizados: 1, habiaCambiado: 0, omitidos: 0,
  } as const;
  const acciones = ["CANCELAR", "APLICAR_AHORA"];

  it.each(acciones)("%s: el aviso que no salió vuelve a borrador, con el lock antes", async (accion) => {
    enBase("PROGRAMADO");
    vi.mocked(aplicarCambio).mockResolvedValue(aplicado);
    expect((await patch({ id: 7, accion })).status).toBe(200);
    // Solo un PROGRAMADO: el enviado no se toca
    expect(comunicado.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { Id: BigInt(2), TenantId: T, Estado: "PROGRAMADO" },
      data: { Estado: "BORRADOR", FechaProgramada: null },
    });
    const lock = executeRaw.mock.calls.findIndex(([, clave]) => clave === "comunicados:1");
    expect(executeRaw.mock.invocationCallOrder[lock]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0],
    );
  });

  it.each(acciones)("%s sin aviso no toca comunicados", async (accion) => {
    enBase("PROGRAMADO");
    vi.mocked(aplicarCambio).mockResolvedValue(aplicado);
    cambio.findFirst.mockResolvedValue({ ...fila, ComunicadoId: null });
    expect((await patch({ id: 7, accion })).status).toBe(200);
    expect(comunicado.updateMany).not.toHaveBeenCalled();
    expect(executeRaw.mock.calls.some(([, clave]) => clave === "comunicados:1")).toBe(false);
  });

  it.each([
    ["CANCELAR", "PROGRAMADO", new Date()],
    ["CANCELAR", "APLICADO", null],
    ["CANCELAR", "CANCELADO", null],
    ["APLICAR_AHORA", "APLICADO", null],
    ["APLICAR_AHORA", "CANCELADO", null],
  ])("%s con estado %s (inicio %s): 409 sin cambios", async (accion, estado, inicio) => {
    enBase(estado, inicio);
    expect((await patch({ id: 7, accion })).status).toBe(409);
    expect(cambio.updateMany).not.toHaveBeenCalled();
    expect(aplicarCambio).not.toHaveBeenCalled();
  });

  it.each(["CANCELAR", "APLICAR_AHORA"])("%s uno de otro comercio: 404", async (accion) => {
    queryRaw.mockResolvedValue([]);
    expect((await patch({ id: 99, accion })).status).toBe(404);
    expect(cambio.updateMany).not.toHaveBeenCalled();
  });

  it.each(["APLICADO", "INCOMPLETO"] as const)(
    "aplicar ahora le pone la fecha de hoy en Argentina e informa si quedó %s",
    async (estado) => {
      vi.useFakeTimers({ now: new Date("2026-12-04T01:00:00Z"), toFake: ["Date"] });
      // Uno a medio aplicar se puede terminar
      enBase("PROGRAMADO", new Date());
      const totales = { articulosActualizados: 38, habiaCambiado: 3, omitidos: 2 };
      vi.mocked(aplicarCambio).mockResolvedValue({ estado, terminadoAhora: true, ...totales });
      const res = await patch({ id: "7", accion: "APLICAR_AHORA" });
      expect(await res.json()).toEqual({ success: true, id: 7, estado, ...totales });
      expect(cambio.updateMany.mock.calls[0][0].data).toEqual({
        VigenteDesde: new Date("2026-12-03T00:00:00Z"),
      });
      expect(aplicarCambio).toHaveBeenCalledWith({
        tenantId: T,
        cambioId: BigInt(7),
        hasta: new Date("2026-12-04T01:00:45Z"),
      });
    },
  );

  it("acción o id inválido: 400", async () => {
    expect((await patch({ id: 7, accion: "BORRAR" })).status).toBe(400);
    expect((await patch({ accion: "CANCELAR" })).status).toBe(400);
  });
});
