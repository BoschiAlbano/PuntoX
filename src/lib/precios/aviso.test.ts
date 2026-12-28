/** Aviso a los clientes de un cambio programado, por las rutas (SPEC-PREC-001: PD9, D10, C2 a C6). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { PATCH } from "@/app/api/precios/actualizar-masivo/route";
import { POST } from "@/app/api/precios/actualizar-masivo/vista-previa/route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resolverAudiencia } from "@/lib/comunicados/audiencia";
import { enviarComunicado } from "@/lib/comunicados/envio";
import { createError } from "@/lib/errors/types";
import { contenidoAviso } from "./aviso";

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comunicados/audiencia", () => ({ resolverAudiencia: vi.fn() }));
vi.mock("@/lib/comunicados/envio", async (original) => ({
  ...(await original<typeof import("@/lib/comunicados/envio")>()),
  enviarComunicado: vi.fn(),
}));

/** Base falsa en memoria: si la transacción falla, vuelve atrás. */
const base = vi.hoisted(() => ({
  comunicado: null as any,
  cambio: null as any,
  usados: 0,
  /** `null`: todos publicados. */
  publicados: null as bigint[] | null,
  pasos: [] as string[],
}));

vi.mock("@/DB/prisma", () => {
  const db: any = {
    articulo: { findMany: vi.fn() },
    listaPrecio: { count: vi.fn(async ({ where }: any) => where.Id.in.length) },
    publicacionArticulo: {
      findMany: vi.fn(async ({ where }: any) =>
        where.ArticuloId.in
          .filter((id: bigint) => base.publicados?.includes(id) ?? true)
          .map((ArticuloId: bigint) => ({ ArticuloId }))),
    },
    comunicadoProveedor: {
      create: vi.fn(async ({ data }: any) => {
        base.comunicado = { Estado: "BORRADOR", FechaProgramada: null, FechaEnvio: null, ...data, Id: 77n };
        return { Id: 77n };
      }),
      count: vi.fn(async () => base.usados),
      findFirst: vi.fn(async () => base.comunicado),
      updateMany: vi.fn(async ({ data }: any) => {
        Object.assign(base.comunicado, data);
        return { count: 1 };
      }),
    },
    tenant: { findUnique: vi.fn(async () => ({ Plan: { LimiteComunicadosDiarios: 3 } })) },
    cambioPrecio: {
      create: vi.fn(async ({ data }: any) => {
        base.cambio = data;
        return { Id: 9n };
      }),
    },
    cambioPrecioDetalle: { createMany: vi.fn() },
    $queryRaw: vi.fn(async (sql: TemplateStringsArray) => {
      if (!sql.join("").includes('UPDATE "Tenant"')) return [];
      base.pasos.push("comercio");
      return [{ UltimoNumeroCambioPrecio: 5 }];
    }),
    $executeRaw: vi.fn(async (_t: any, clave?: string) => void (clave && base.pasos.push(clave))),
  };
  db.$transaction = vi.fn(async (fn: any) => {
    try {
      const r = await fn(db);
      base.pasos.push("confirmada");
      return r;
    } catch (error) {
      base.comunicado = base.cambio = null;
      throw error;
    }
  });
  return { default: db };
});

const db = prisma as any;
const HOY = "2026-12-02";
const CLIENTES = { audiencia: "CLIENTES", audienciaRefIds: [] };
const BODY = {
  articuloIds: [1, 2], objetivo: "costo", tipo: "incremento_porcentaje", valor: 8,
  vigenteDesde: "2026-12-07", descripcion: "Aumento interno", aviso: CLIENTES,
};
const pedir = (method: string, body: object) =>
  new NextRequest("http://localhost/api/precios/actualizar-masivo", { method, body: JSON.stringify(body) });
const leer = async (r: Response) => ({ status: r.status, body: await r.json() });
const programar = async (o: object = {}) => leer(await PATCH(pedir("PATCH", { ...BODY, ...o })));
const previa = async (o: object = {}) => leer(await POST(pedir("POST", { ...BODY, ...o })));

const sesion = (o: object = {}) =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 7, usuarioId: 3, tipoComercio: "PROVEEDOR", isAdministrador: false, isSuperAdmin: false,
    permissions: ["productos:get", "productos:set", "comunicados:set"], ...o,
  } as any);
const articulos = (n: number, precio = 1300) =>
  db.articulo.findMany.mockResolvedValue(
    Array.from({ length: n }, (_, i) => ({
      Id: BigInt(i + 1), PrecioCosto: 1000, EstaEliminado: false,
      Precios: [{ ListaPrecioId: 5n, PorcentajeGanancia: 30, PrecioFinal: precio }],
    })),
  );
const nadaGuardado = () => {
  expect(base.comunicado).toBeNull();
  expect(base.cambio).toBeNull();
  expect(enviarComunicado).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date(`${HOY}T15:00:00Z`), toFake: ["Date"] });
  Object.assign(base, { comunicado: null, cambio: null, usados: 0, publicados: null, pasos: [] });
  sesion();
  articulos(2);
  vi.mocked(resolverAudiencia).mockResolvedValue(
    [1n, 2n, 3n].map((tiendaTenantId) => ({ tiendaTenantId, esCliente: true })),
  );
  vi.mocked(enviarComunicado).mockImplementation(async () => {
    base.pasos.push("envio");
    return { alcanzados: 34, pendientes: 0 };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("programar con aviso", () => {
  it("guarda el cambio con su comunicado y lo manda después de confirmar", async () => {
    const { status, body } = await programar();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      cambioId: 9,
      aviso: {
        comunicadoId: 77, estado: "ENVIADO", fecha: HOY, alcanzados: 34, pendientes: 0, problema: null,
      },
    });
    expect(base.comunicado).toMatchObject({
      TenantId: 7n, UsuarioCreadorId: 3n, Tipo: "CAMBIO_PRECIO",
      Titulo: "Cambio de precios desde el lunes 07/12",
      Mensaje: "Actualizamos los precios de 2 artículos.",
      ArticuloIds: [1n, 2n], Audiencia: "CLIENTES", AudienciaRefIds: [],
      Estado: "PROGRAMADO", FechaProgramada: new Date(`${HOY}T00:00:00Z`),
    });
    expect(base.cambio.ComunicadoId).toBe(77n);
    expect(enviarComunicado).toHaveBeenCalledExactlyOnceWith({
      proveedorTenantId: 7n, comunicadoId: 77n, soloProgramado: true,
    });
    expect(base.pasos).toEqual(["comunicados:7", "comercio", "confirmada", "envio"]);
  });

  it("sin aviso no crea comunicado ni toma su lock", async () => {
    expect((await programar({ aviso: undefined })).body.aviso).toBeNull();
    expect(base.comunicado).toBeNull();
    expect(base.cambio).not.toHaveProperty("ComunicadoId");
    expect(base.pasos).toEqual(["comercio", "confirmada"]);
  });

  it.each([
    [3, "Ya enviaste 3 comunicados hoy. Guardá el cambio sin avisar y mandá el comunicado otro día"],
    [1, "Ya enviaste 1 comunicado hoy. Guardá el cambio sin avisar y mandá el comunicado otro día"],
    [0, "Tu plan no incluye comunicados. Podés guardar el cambio sin avisar"],
  ])("sin cupo (límite %d): 429 y no se guarda nada", async (LimiteComunicadosDiarios, mensaje) => {
    base.usados = LimiteComunicadosDiarios;
    db.tenant.findUnique.mockResolvedValueOnce({ Plan: { LimiteComunicadosDiarios } });
    const { status, body } = await programar();
    expect(status).toBe(429);
    expect(body.error.message).toBe(mensaje);
    nadaGuardado();
  });

  it("con 45 publicados enlaza 20 y dice el total", async () => {
    articulos(45);
    await programar();
    expect(base.comunicado.ArticuloIds).toEqual(Array.from({ length: 20 }, (_, i) => BigInt(i + 1)));
    expect(base.comunicado.Mensaje).toBe("Actualizamos los precios de 45 artículos.");
  });

  it("cuenta solo los publicados y no pausados del proveedor", async () => {
    base.publicados = [2n];
    await programar();
    expect(base.comunicado).toMatchObject({
      ArticuloIds: [2n], Mensaje: "Actualizamos el precio de 1 artículo.",
    });
    expect(db.publicacionArticulo.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n, ArticuloId: { in: [1n, 2n] }, EstaEliminado: false,
      Visibilidad: { not: "PAUSADA" }, Articulo: { EstaEliminado: false },
    });
  });

  it("sin publicados: 400 y no se guarda nada", async () => {
    base.publicados = [];
    const { status, body } = await programar();
    expect(status).toBe(400);
    expect(body.error.message).toMatch(/está publicado/);
    nadaGuardado();
  });

  it("si solo cambia el costo o el margen, no hay nada para avisar: 400", async () => {
    articulos(2, 1404); // con el costo nuevo, la lista queda igual
    expect((await programar()).status).toBe(400);
    // El margen pasa de 30 % a 32,4 %, pero el redondeo deja el mismo precio
    articulos(2, 1399);
    const margen = { objetivo: "todas_las_listas", redondear: true, redondeoTipo: "ceil_99" };
    expect((await programar(margen)).status).toBe(400);
    nadaGuardado();
    expect((await programar({ ...margen, aviso: undefined })).status).toBe(200);
  });

  it("nunca nombra el costo, la regla ni la descripción interna", async () => {
    await programar();
    const { Titulo, Mensaje } = base.comunicado;
    expect(`${Titulo} ${Mensaje}`).not.toMatch(/costo|margen|ganancia|%|interno/i);
  });

  it("si el envío falla, el cambio queda y la respuesta lo cuenta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(enviarComunicado).mockRejectedValue(new Error("se cortó"));
    const { status, body } = await programar();
    expect(status).toBe(200);
    expect(body.aviso).toMatchObject({ estado: "PROGRAMADO", fecha: HOY });
    expect(body.aviso.problema).toMatch(/todavía no salió/);
    expect(base.cambio).not.toBeNull();
  });

  it("si no le llega a nadie, el cambio queda y el aviso pasa a borrador", async () => {
    vi.mocked(enviarComunicado).mockRejectedValue(createError.validation("A nadie"));
    const { status, body } = await programar();
    expect(status).toBe(200);
    expect(body.aviso).toMatchObject({ estado: "BORRADOR", fecha: null });
    expect(base.cambio).not.toBeNull();
  });
});

describe("quién puede avisar y a quién", () => {
  it("una tienda: 400, aunque sea administrador", async () => {
    sesion({ tipoComercio: "TIENDA", isAdministrador: true });
    expect((await programar()).status).toBe(400);
    nadaGuardado();
    expect((await programar({ aviso: undefined })).status).toBe(200);
  });

  it("sin comunicados:set: 403; el administrador puede", async () => {
    sesion({ permissions: ["productos:set"] });
    expect((await programar()).status).toBe(403);
    nadaGuardado();
    sesion({ permissions: [], isAdministrador: true });
    expect((await programar()).status).toBe(200);
  });

  it.each([
    ["sin fecha", { vigenteDesde: undefined }],
    ["audiencia automática", { aviso: { audiencia: "PIDIERON_AVISO" } }],
    ["lista sin elegir", { aviso: { audiencia: "LISTA_PRECIO", audienciaRefIds: [] } }],
    ["clientes con refs", { aviso: { audiencia: "CLIENTES", audienciaRefIds: [5] } }],
    ["refs repetidas", { aviso: { audiencia: "LISTA_PRECIO", audienciaRefIds: [5, "5"] } }],
  ])("%s: 400", async (_n, cambio) => {
    expect((await programar(cambio)).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("una lista ajena: 400 y no se guarda nada", async () => {
    const aviso = { audiencia: "LISTA_PRECIO", audienciaRefIds: [5] };
    db.listaPrecio.count.mockResolvedValueOnce(0);
    expect((await programar({ aviso })).status).toBe(400);
    expect(db.listaPrecio.count.mock.calls[0][0].where).toMatchObject({ TenantId: 7n });
    nadaGuardado();
    expect((await programar({ aviso })).status).toBe(200);
    expect(base.comunicado.AudienciaRefIds).toEqual([5n]);
  });
});

describe("vista previa", () => {
  it("propone los clientes y dice a cuántas tiendas les llega", async () => {
    base.publicados = [2n];
    expect((await previa({ aviso: undefined })).body.aviso).toEqual({
      tiendas: 3, articulosPublicados: 1, audienciaSugerida: CLIENTES,
    });
    expect(resolverAudiencia).toHaveBeenCalledWith(prisma, {
      proveedorTenantId: 7n, tipo: "CAMBIO_PRECIO", audiencia: "CLIENTES", refIds: [],
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("de una sola lista propone los de esa lista; si viene otra audiencia, cuenta esa", async () => {
    const lista = { objetivo: "lista_especifica", listaPrecioId: 5 };
    const sugerida = { audiencia: "LISTA_PRECIO", audienciaRefIds: [5] };
    expect((await previa({ ...lista, aviso: undefined })).body.aviso.audienciaSugerida).toEqual(sugerida);
    expect(vi.mocked(resolverAudiencia).mock.lastCall![1]).toMatchObject({
      audiencia: "LISTA_PRECIO", refIds: [5n],
    });
    expect((await previa(lista)).body.aviso.audienciaSugerida).toEqual(sugerida);
    expect(vi.mocked(resolverAudiencia).mock.lastCall![1]).toMatchObject({ audiencia: "CLIENTES" });
  });

  it("null, sin error, para una tienda o sin comunicados:set", async () => {
    for (const s of [{ tipoComercio: "TIENDA", isAdministrador: true }, { permissions: ["productos:get"] }]) {
      sesion(s);
      expect(await previa()).toMatchObject({ status: 200, body: { articulos: 2, aviso: null } });
    }
    expect(resolverAudiencia).not.toHaveBeenCalled();
  });
});

it.each([
  ["2026-12-09", "miércoles 09/12"],
  ["2027-01-02", "sábado 02/01"],
])("el título del %s dice %s", (fecha, texto) => {
  expect(contenidoAviso(fecha, [1n]).Titulo).toBe(`Cambio de precios desde el ${texto}`);
});
