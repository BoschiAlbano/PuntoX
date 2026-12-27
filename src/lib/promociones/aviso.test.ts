import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { enviarComunicado } from "@/lib/comunicados/envio";
import { createError } from "@/lib/errors/types";
import { DELETE, PATCH, POST } from "@/app/api/portal-proveedor/promociones/route";

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comunicados/envio", async (original) => ({
  ...(await original<typeof import("@/lib/comunicados/envio")>()),
  enviarComunicado: vi.fn(),
}));

/** Base falsa en memoria: si la transacción falla, vuelve atrás. */
const base = vi.hoisted(() => ({
  promo: null as any,
  articulos: [] as any[],
  comunicado: null as any,
  /** Usados por día, sin contar el comunicado propio. */
  usados: {} as Record<string, number>,
  /** Orden en que se toman los locks y se confirma. */
  pasos: [] as string[],
}));

vi.mock("@/DB/prisma", () => {
  const esEl = (w: any) =>
    base.comunicado?.Id === w.Id &&
    base.comunicado.TenantId === w.TenantId &&
    (w.Estado === undefined || w.Estado === base.comunicado.Estado);
  const db: any = {
    promocionProveedor: {
      create: vi.fn(async ({ data }: any) => {
        base.promo = { EstaActiva: true, UnidadesUsadas: 0, ComunicadoId: null, ...data, Id: 9n };
        return { ...base.promo };
      }),
      update: vi.fn(async ({ data }: any) => ({ ...Object.assign(base.promo, data) })),
      findUniqueOrThrow: vi.fn(async () => ({ ...base.promo, Articulos: base.articulos })),
    },
    promocionProveedorArticulo: {
      createMany: vi.fn(async ({ data }: any) => void (base.articulos = data)),
      deleteMany: vi.fn(),
    },
    comunicadoProveedor: {
      create: vi.fn(async ({ data }: any) => {
        base.comunicado = { Estado: "BORRADOR", FechaProgramada: null, FechaEnvio: null, ...data, Id: 77n };
        return { Id: 77n };
      }),
      findFirst: vi.fn(async ({ where }: any) => (esEl(where) ? { ...base.comunicado } : null)),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!esEl(where)) return { count: 0 };
        Object.assign(base.comunicado, data);
        return { count: 1 };
      }),
      count: vi.fn(async ({ where }: any) =>
        base.usados[where.OR[1].FechaProgramada.toISOString().slice(0, 10)] ?? 0),
    },
    tenant: { findUnique: vi.fn(async () => ({ Plan: { LimiteComunicadosDiarios: 3 } })) },
    detallePedidoB2B: { count: vi.fn(async () => 0) },
    publicacionArticulo: { count: vi.fn(async ({ where }: any) => where.ArticuloId.in.length) },
    zonaReparto: { count: vi.fn(async ({ where }: any) => where.Id.in.length) },
    $queryRaw: vi.fn(async () => {
      base.pasos.push("promocion");
      return [{ Id: 9n }];
    }),
    $executeRaw: vi.fn(async (_t: any, clave?: string) => void (clave && base.pasos.push(clave))),
  };
  db.$transaction = vi.fn(async (fn: any) => {
    const antes = structuredClone([base.promo, base.articulos, base.comunicado]);
    try {
      const r = await fn(db);
      base.pasos.push("confirmada");
      return r;
    } catch (error) {
      [base.promo, base.articulos, base.comunicado] = antes as any;
      throw error;
    }
  });
  return { default: db };
});

const db = prisma as any;
const HOY = "2026-12-26";
const PROMO = {
  nombre: "Semana de la galletita", tipo: "PORCENTAJE", porcentaje: 20,
  articulos: [{ articuloId: 1 }, { articuloId: 2 }],
  fechaDesde: "2026-12-28", fechaHasta: "2027-01-03",
  audiencia: "ZONAS", audienciaRefIds: [30, 31],
};
const pedir = (method: string, body?: object, query = "") =>
  new NextRequest(`http://localhost/api/portal-proveedor/promociones${query}`, {
    method, ...(body && { body: JSON.stringify(body) }),
  });
const leer = async (r: Response) => ({ status: r.status, body: await r.json() });
const crear = async (o: object = {}) =>
  leer(await POST(pedir("POST", { ...PROMO, avisarEl: PROMO.fechaDesde, ...o })));
const editar = async (o: object = {}) =>
  leer(await PATCH(pedir("PATCH", { ...PROMO, Id: 9, accion: "EDITAR", ...o })));
const accion = async (a: string) => leer(await PATCH(pedir("PATCH", { Id: 9, accion: a })));
const borrar = async () => leer(await DELETE(pedir("DELETE", undefined, "?Id=9")));
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const irA = (d: string) => vi.setSystemTime(new Date(`${d}T15:00:00Z`));

const programadoPara = (fecha: string) =>
  expect(base.comunicado).toMatchObject({ Estado: "PROGRAMADO", FechaProgramada: dia(fecha) });
const enBorrador = () =>
  expect(base.comunicado).toMatchObject({ Estado: "BORRADOR", FechaProgramada: null });
const enviado = (o: object = {}) => {
  Object.assign(base.comunicado, {
    Estado: "ENVIADO", FechaProgramada: null, FechaEnvio: new Date(`${HOY}T12:00:00Z`), ...o,
  });
  return structuredClone(base.comunicado);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  irA(HOY);
  Object.assign(base, { promo: null, articulos: [], comunicado: null, usados: {}, pasos: [] });
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 3 } as any);
  vi.mocked(enviarComunicado).mockImplementation(async () => {
    base.pasos.push("envio");
    enviado();
    return { alcanzados: 34, pendientes: 0 };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("al crear", () => {
  it("otro día: queda programado con el contenido y la audiencia de la promoción", async () => {
    const { status, body } = await crear();
    expect(status).toBe(201);
    expect(body).toEqual({
      Id: 9, estado: "PROGRAMADA",
      aviso: { comunicadoId: 77, estado: "PROGRAMADO", fecha: "2026-12-28", problema: null },
    });
    expect(base.comunicado).toMatchObject({
      TenantId: 7n, UsuarioCreadorId: 3n, Tipo: "PROMOCION", Titulo: PROMO.nombre,
      Mensaje: "20 % en 2 artículos, del 28/12 al 03/01.",
      ArticuloIds: [1n, 2n], Audiencia: "ZONAS", AudienciaRefIds: [30n, 31n],
    });
    programadoPara("2026-12-28");
    expect(base.promo.ComunicadoId).toBe(77n);
    expect(enviarComunicado).not.toHaveBeenCalled();
  });

  it("hoy: sale después de confirmar", async () => {
    const { body } = await crear({ fechaDesde: HOY, avisarEl: HOY });
    expect(body.aviso).toEqual({
      comunicadoId: 77, estado: "ENVIADO", fecha: HOY, alcanzados: 34, pendientes: 0, problema: null,
    });
    expect(enviarComunicado).toHaveBeenCalledExactlyOnceWith({
      proveedorTenantId: 7n, comunicadoId: 77n, soloProgramado: true,
    });
    expect(base.pasos).toEqual(["comunicados:7", "confirmada", "envio"]);
  });

  it.each([["sin el campo", undefined], ["con null", null]])("%s no crea aviso", async (_n, avisarEl) => {
    expect((await crear({ avisarEl })).body.aviso).toBeNull();
    expect(base.comunicado).toBeNull();
  });

  it.each([["2026-12-28", "Elegí otro"], [HOY, "hoy"]])(
    "sin cupo el %s: 429 y no se guarda nada", async (avisarEl, texto) => {
      base.usados[avisarEl] = 3;
      const { status, body } = await crear({ avisarEl });
      expect(status).toBe(429);
      expect(body.error.message).toContain(texto);
      expect(base.promo).toBeNull();
      expect(base.comunicado).toBeNull();
      expect(enviarComunicado).not.toHaveBeenCalled();
    });

  it.each([
    ["ayer", "2026-12-25"],
    ["después del último día", "2027-01-04"],
    ["algo que no es un día", "mañana"],
  ])("400 si el aviso es para %s", async (_n, avisarEl) => {
    expect((await crear({ avisarEl })).status).toBe(400);
    expect(base.promo).toBeNull();
  });

  it("400 a más de 90 días", async () => {
    expect((await crear({ fechaHasta: "2027-06-01", avisarEl: "2027-03-26" })).status).toBe(201);
    expect((await crear({ fechaHasta: "2027-06-01", avisarEl: "2027-03-27" })).status).toBe(400);
  });

  it("con 45 artículos enlaza 20 y dice el total", async () => {
    await crear({ articulos: Array.from({ length: 45 }, (_, i) => ({ articuloId: i + 1 })) });
    expect(base.comunicado.ArticuloIds).toEqual(Array.from({ length: 20 }, (_, i) => BigInt(i + 1)));
    expect(base.comunicado.Mensaje).toContain("45 artículos");
  });

  it.each([
    [{ porcentaje: 12.35 }, "12,35 % en 2 artículos, del 28/12 al 03/01."],
    [{ fechaHasta: "2026-12-28" }, "20 % en 2 artículos, solo el 28/12."],
    [{ tipo: "PRECIO_ESPECIAL", porcentaje: null, articulos: [{ articuloId: 1, precioEspecial: 5 }] },
      "Precio especial en 1 artículo, del 28/12 al 03/01."],
  ])("texto %#", async (cambio, mensaje) => {
    await crear(cambio);
    expect(base.comunicado.Mensaje).toBe(mensaje);
  });
});

describe("si el envío de hoy falla, la promoción queda y la respuesta dice la verdad", () => {
  const crearHoy = () => crear({ fechaDesde: HOY, avisarEl: HOY });
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it("sigue programado: lo manda la tarea diaria", async () => {
    vi.mocked(enviarComunicado).mockRejectedValue(new Error("se cortó"));
    const { status, body } = await crearHoy();
    expect(status).toBe(201);
    expect(body.aviso).toMatchObject({ estado: "PROGRAMADO", fecha: HOY });
    expect(body.aviso.problema).toMatch(/todavía no salió/);
    expect(base.promo).not.toBeNull();
    programadoPara(HOY);
  });

  it("si no le llega a nadie queda en borrador, sin gastar cupo", async () => {
    vi.mocked(enviarComunicado).mockRejectedValue(createError.validation("A nadie"));
    const { status, body } = await crearHoy();
    expect(status).toBe(201);
    expect(body.aviso).toMatchObject({ estado: "BORRADOR", fecha: null });
    expect(body.aviso.problema).toMatch(/ningún cliente que te siga/);
    enBorrador();
  });

  it("si en realidad salió, lo dice", async () => {
    vi.mocked(enviarComunicado).mockImplementation(async () => {
      enviado();
      throw new Error("se cortó la respuesta");
    });
    expect((await crearHoy()).body.aviso).toMatchObject({ estado: "ENVIADO", problema: null });
  });

  it("si no se puede saber, no lo da por enviado", async () => {
    vi.mocked(enviarComunicado).mockRejectedValue(new Error("sin base"));
    db.comunicadoProveedor.findFirst.mockRejectedValueOnce(new Error("sin base"));
    const { status, body } = await crearHoy();
    expect(status).toBe(201);
    expect(body.aviso.estado).toBeNull();
    expect(body.aviso.problema).toMatch(/No pudimos confirmar/);
  });
});

describe("al editar", () => {
  beforeEach(async () => {
    await crear();
    base.pasos = [];
  });

  it("cambiar el inicio mueve el aviso y controla el cupo del día nuevo", async () => {
    const { body } = await editar({ fechaDesde: "2026-12-30" });
    expect(body.aviso).toMatchObject({ estado: "PROGRAMADO", fecha: "2026-12-30" });
    programadoPara("2026-12-30");
    expect(base.comunicado.Mensaje).toBe("20 % en 2 artículos, del 30/12 al 03/01.");
    expect(db.comunicadoProveedor.count.mock.lastCall[0].where).toMatchObject({
      TenantId: 7n, Id: { not: 77n },
    });
  });

  it("sin cupo el día nuevo: 429, nada cambia, y se puede elegir otro", async () => {
    base.usados["2026-12-30"] = 3;
    expect((await editar({ fechaDesde: "2026-12-30" })).status).toBe(429);
    expect(base.promo.FechaDesde).toEqual(dia("2026-12-28"));
    programadoPara("2026-12-28");
    expect((await editar({ fechaDesde: "2026-12-30", avisarEl: "2026-12-31" })).status).toBe(200);
    programadoPara("2026-12-31");
  });

  it("si pasa a empezar hoy, sale", async () => {
    expect((await editar({ fechaDesde: HOY })).body.aviso.estado).toBe("ENVIADO");
    expect(base.pasos).toEqual(["comunicados:7", "promocion", "confirmada", "envio"]);
  });

  it("sin cambiar el día no vuelve a pedir cupo ni lo envía, aunque sea para hoy", async () => {
    irA("2026-12-28");
    base.usados["2026-12-28"] = 3;
    for (const avisarEl of [undefined, "2026-12-28"]) {
      const { status, body } = await editar({ topeTotal: 50, avisarEl });
      expect(status).toBe(200);
      expect(body.aviso).toMatchObject({ estado: "PROGRAMADO", fecha: "2026-12-28" });
    }
    expect(enviarComunicado).not.toHaveBeenCalled();
  });

  it("actualiza el contenido con la promoción", async () => {
    await editar({
      nombre: "Otro", porcentaje: 30, articulos: [{ articuloId: 3 }], audiencia: "CLIENTES", audienciaRefIds: [],
    });
    expect(base.comunicado).toMatchObject({
      Titulo: "Otro", Mensaje: "30 % en 1 artículo, del 28/12 al 03/01.",
      ArticuloIds: [3n], Audiencia: "CLIENTES", AudienciaRefIds: [],
    });
  });

  it("no pisa lo que el proveedor editó a mano", async () => {
    Object.assign(base.comunicado, { Mensaje: "¡Vení!", AudienciaRefIds: [30n] });
    await editar({ nombre: "Otro", porcentaje: 30, audiencia: "CLIENTES", audienciaRefIds: [] });
    expect(base.comunicado).toMatchObject({
      Titulo: "Otro", Mensaje: "¡Vení!", Audiencia: "ZONAS", AudienciaRefIds: [30n],
    });
  });

  it("si termina antes del aviso, vuelve a borrador; elegir un día posterior es 400", async () => {
    await editar({ avisarEl: "2027-01-02" });
    programadoPara("2027-01-02");
    expect((await editar({ fechaHasta: "2026-12-30", avisarEl: "2026-12-31" })).status).toBe(400);
    expect((await editar({ fechaHasta: "2026-12-30" })).body.aviso.estado).toBe("BORRADOR");
    enBorrador();
  });

  it("con null deja de avisar, y con un día se vuelve a programar el mismo", async () => {
    expect((await editar({ avisarEl: null })).body.aviso).toMatchObject({ estado: "BORRADOR", fecha: null });
    enBorrador();
    await editar({ avisarEl: "2026-12-29" });
    programadoPara("2026-12-29");
    expect(db.comunicadoProveedor.create).toHaveBeenCalledTimes(1);
  });

  it("uno cancelado a mano no se reprograma al cambiar el inicio", async () => {
    Object.assign(base.comunicado, { Estado: "BORRADOR", FechaProgramada: null });
    expect((await editar({ fechaDesde: "2026-12-30" })).status).toBe(200);
    enBorrador();
  });

  it("uno borrado a mano no rompe nada, y se puede crear otro", async () => {
    base.comunicado = null;
    base.promo.ComunicadoId = null; // SetNull
    expect(await editar({ fechaDesde: "2026-12-30" })).toMatchObject({ status: 200, body: { aviso: null } });
    expect((await editar({ avisarEl: "2026-12-29" })).status).toBe(200);
    programadoPara("2026-12-29");
    expect(base.comunicado.UsuarioCreadorId).toBe(3n);
  });

  it("409 al avisar de una pausada", async () => {
    await accion("PAUSAR");
    expect((await editar({ avisarEl: "2026-12-29" })).status).toBe(409);
    enBorrador();
  });
});

describe("pausar, terminar y borrar", () => {
  it("pausar antes de que salga lo pasa a borrador, y reanudar no lo reprograma", async () => {
    await crear();
    base.pasos = [];
    expect((await accion("PAUSAR")).body.aviso).toMatchObject({ estado: "BORRADOR", problema: null });
    expect(base.pasos).toEqual(["comunicados:7", "promocion", "confirmada"]);
    expect((await accion("REANUDAR")).body.aviso.estado).toBe("BORRADOR");
    enBorrador();
  });

  it("terminar lo pasa a borrador, con la vigencia nueva", async () => {
    await crear({ avisarEl: "2026-12-31" });
    irA("2026-12-29");
    expect((await accion("TERMINAR")).status).toBe(200);
    enBorrador();
    expect(base.comunicado.Mensaje).toBe("20 % en 2 artículos, del 28/12 al 29/12.");
  });

  it("borrar lo pasa a borrador, con los locks en el mismo orden", async () => {
    await crear();
    base.pasos = [];
    expect((await borrar()).status).toBe(200);
    expect(base.pasos).toEqual(["comunicados:7", "promocion", "confirmada"]);
    enBorrador();
  });

  it.each(["ENVIADO", "RETIRADO"])("uno %s no se toca", async (Estado) => {
    await crear();
    const antes = enviado({ Estado });
    expect((await editar({ nombre: "Otro", fechaDesde: "2026-12-30", avisarEl: "2026-12-30" })).body.aviso)
      .toMatchObject({ estado: Estado, fecha: HOY });
    await accion("PAUSAR");
    await borrar();
    expect(base.comunicado).toEqual(antes);
    expect(enviarComunicado).not.toHaveBeenCalled();
  });
});
