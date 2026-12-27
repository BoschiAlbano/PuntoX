import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { resolverAudiencia } from "./audiencia";
import { cupoDelDia } from "./limite";
import {
  ENTIDAD_COMUNICADO,
  LOTE_ENVIO,
  enviarComunicado,
  guardarDestinatarios,
  notificarPendientes,
  retirarComunicado,
} from "./envio";

vi.mock("./audiencia", () => ({ resolverAudiencia: vi.fn() }));
vi.mock("./limite", async (original) => ({
  ...(await original<typeof import("./limite")>()),
  cupoDelDia: vi.fn(),
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ nombrePublicoProveedor: vi.fn() }));

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Base falsa en memoria: las transacciones que fallan vuelven atrás. */
const base = vi.hoisted(() => ({
  comunicado: {} as any,
  destinatarios: [] as any[],
  avisos: [] as any[],
  sql: [] as string[],
  /** Se llama antes de cada createMany de avisos. */
  alAvisar: null as null | (() => void),
}));

vi.mock("@/DB/prisma", () => {
  const coincide = (w: any) =>
    w.Id === base.comunicado.Id &&
    (w.TenantId === undefined || w.TenantId === base.comunicado.TenantId) &&
    (w.Estado === undefined || w.Estado === base.comunicado.Estado);
  const buscar = async ({ where }: any) => (coincide(where) ? { ...base.comunicado } : null);
  const db: any = {
    comunicadoProveedor: {
      findFirst: vi.fn(buscar),
      findUnique: vi.fn(buscar),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!coincide(where)) return { count: 0 };
        Object.assign(base.comunicado, data);
        return { count: 1 };
      }),
    },
    comunicadoDestinatario: {
      createMany: vi.fn(async ({ data }: any) => {
        for (const d of data) {
          if (base.destinatarios.some((x) => x.TiendaTenantId === d.TiendaTenantId)) continue;
          base.destinatarios.push({ Id: BigInt(base.destinatarios.length + 1), Notificado: false, ...d });
        }
      }),
      updateMany: vi.fn(async ({ where }: any) => {
        const ids = new Set(where.Id.in);
        for (const d of base.destinatarios) if (ids.has(d.Id)) d.Notificado = true;
      }),
      count: vi.fn(async () =>
        base.comunicado.Estado === "ENVIADO" ? base.destinatarios.filter((d) => !d.Notificado).length : 0
      ),
    },
    notificacion: {
      createMany: vi.fn(async ({ data }: any) => {
        base.alAvisar?.();
        base.avisos.push(...data);
        return { count: data.length };
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        base.avisos = base.avisos.filter(
          (a) => a.EntidadTipo !== where.EntidadTipo || a.EntidadId !== where.EntidadId
        );
      }),
    },
    $executeRaw: vi.fn(async (t: TemplateStringsArray, ...v: unknown[]) => {
      base.sql.push(t.join("?") + v.join());
    }),
    $queryRaw: vi.fn(async (t: TemplateStringsArray, ...v: any[]) => {
      const sql = t.join("?");
      base.sql.push(sql);
      if (sql.includes('"ComunicadoProveedor"')) {
        return base.comunicado.Estado === "ENVIADO" ? [{ Id: base.comunicado.Id }] : [];
      }
      return base.destinatarios.filter((d) => !d.Notificado).slice(0, v[1]);
    }),
  };
  db.$transaction = vi.fn(async (fn: any) => {
    const antes = structuredClone([base.comunicado, base.destinatarios, base.avisos]);
    try {
      return await fn(db);
    } catch (e) {
      [base.comunicado, base.destinatarios, base.avisos] = antes as any;
      throw e;
    }
  });
  return { default: db };
});

const PROV = 1n;
const ID = 50n;
const AHORA = new Date("2026-12-26T15:00:00Z"); // 12:00 en Argentina
const ids = { proveedorTenantId: PROV, comunicadoId: ID };

const audiencia = (n: number) =>
  vi.mocked(resolverAudiencia).mockResolvedValue(
    Array.from({ length: n }, (_, i) => ({ tiendaTenantId: BigInt(100 + i), esCliente: true }))
  );
const enviar = (o: Partial<Parameters<typeof enviarComunicado>[0]> = {}) =>
  enviarComunicado({ ...ids, ahora: AHORA, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  base.comunicado = {
    Id: ID, TenantId: PROV, Tipo: "NOVEDAD", Titulo: "Llegó mercadería", Mensaje: "Pasá a ver",
    Audiencia: "SEGUIDORES", AudienciaRefIds: [], Estado: "BORRADOR", FechaProgramada: null, FechaEnvio: null,
    Promocion: null,
  };
  base.destinatarios = [];
  base.avisos = [];
  base.sql = [];
  base.alAvisar = null;
  audiencia(2);
  vi.mocked(cupoDelDia).mockResolvedValue({ limite: 3, usados: 0, quedan: 3 });
  vi.mocked(nombrePublicoProveedor).mockResolvedValue({ nombre: "Distribuidora Sur", logo: null });
});

describe("enviarComunicado manual", () => {
  it("fija la lista, pasa a ENVIADO y avisa una vez por tienda", async () => {
    expect(await enviar()).toEqual({ alcanzados: 2, pendientes: 0 });
    expect(base.comunicado).toMatchObject({ Estado: "ENVIADO", FechaEnvio: AHORA });
    expect(base.sql.some((s) => s.includes("pg_advisory_xact_lock") && s.includes("comunicados:1"))).toBe(true);
    expect(base.avisos.map((a) => a.TenantId)).toEqual([100n, 101n]);
    expect(base.avisos[0]).toEqual({
      TenantId: 100n,
      UsuarioId: null,
      Tipo: "INFO",
      Titulo: "Distribuidora Sur: Llegó mercadería",
      Mensaje: "Pasá a ver",
      AccionUrl: "/compras/marketplace/novedades?id=50",
      EntidadTipo: "COMUNICADO_PROVEEDOR",
      EntidadId: "50",
    });
  });

  it("controla el cupo de hoy sin contarse a sí mismo, también uno programado", async () => {
    base.comunicado.Estado = "PROGRAMADO";
    base.comunicado.FechaProgramada = new Date("2026-12-30T00:00:00Z");
    await enviar();
    expect(cupoDelDia).toHaveBeenCalledWith(expect.anything(), {
      proveedorTenantId: PROV, dia: "2026-12-26", excluirId: ID,
    });
    expect(base.comunicado.Estado).toBe("ENVIADO");
  });

  it("sobre el límite: 429 con el texto de la spec y no envía", async () => {
    vi.mocked(cupoDelDia).mockResolvedValue({ limite: 3, usados: 3, quedan: 0 });
    await expect(enviar()).rejects.toMatchObject({
      statusCode: 429,
      message: "Ya enviaste 3 comunicados hoy. Podés programarlo para mañana",
      details: { reintentarEnSeg: 12 * 3600 },
    });
    expect(base.comunicado.Estado).toBe("BORRADOR");
    expect(base.avisos).toEqual([]);
  });

  it("audiencia vacía: 400 y no gasta cupo", async () => {
    audiencia(0);
    await expect(enviar()).rejects.toMatchObject({ statusCode: 400 });
    expect(base.comunicado).toMatchObject({ Estado: "BORRADOR", FechaEnvio: null });
  });

  it.each(["ENVIADO", "RETIRADO"])("409 si ya está %s", async (estado) => {
    base.comunicado.Estado = estado;
    await expect(enviar()).rejects.toMatchObject({ statusCode: 409 });
  });

  it("`soloProgramado`: 409 si volvió a borrador; programado, respeta el cupo de hoy", async () => {
    await expect(enviar({ soloProgramado: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(base.comunicado.Estado).toBe("BORRADOR");
    base.comunicado.Estado = "PROGRAMADO";
    vi.mocked(cupoDelDia).mockResolvedValueOnce({ limite: 3, usados: 3, quedan: 0 });
    await expect(enviar({ soloProgramado: true })).rejects.toMatchObject({ statusCode: 429 });
    expect(await enviar({ soloProgramado: true })).toMatchObject({ alcanzados: 2 });
  });

  it("409 si el estado cambió entre la lectura y la actualización", async () => {
    vi.mocked(prisma.comunicadoProveedor.updateMany).mockResolvedValueOnce({ count: 0 });
    await expect(enviar()).rejects.toMatchObject({ statusCode: 409 });
    expect(base.destinatarios).toEqual([]);
  });

  it("404 si es de otro comercio", async () => {
    await expect(enviar({ proveedorTenantId: 2n })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("si fallan los avisos no lanza: quedan pendientes y se completan sin repetir", async () => {
    audiencia(LOTE_ENVIO + 5);
    let lote = 0;
    base.alAvisar = () => {
      if (++lote === 2) throw new Error("se cortó");
    };
    expect(await enviar()).toEqual({ alcanzados: LOTE_ENVIO + 5, pendientes: 5 });
    expect(base.comunicado.Estado).toBe("ENVIADO");
    expect(base.avisos).toHaveLength(LOTE_ENVIO);

    expect(await notificarPendientes({ comunicadoId: ID })).toEqual({ notificados: 5, pendientes: 0 });
    expect(await notificarPendientes({ comunicadoId: ID })).toEqual({ notificados: 0, pendientes: 0 });
    expect(new Set(base.avisos.map((a) => a.TenantId)).size).toBe(LOTE_ENVIO + 5);
    expect(base.avisos).toHaveLength(LOTE_ENVIO + 5);
  });
});

describe("enviarComunicado desde la tarea", () => {
  const programar = (dia: string) =>
    Object.assign(base.comunicado, { Estado: "PROGRAMADO", FechaProgramada: new Date(`${dia}T00:00:00Z`) });

  it("sale sin controlar el cupo y con 0 tiendas queda enviado", async () => {
    programar("2026-12-26");
    audiencia(0);
    expect(await enviar({ desdeTarea: true })).toEqual({ alcanzados: 0, pendientes: 0 });
    expect(cupoDelDia).not.toHaveBeenCalled();
    expect(base.comunicado.Estado).toBe("ENVIADO");
  });

  it("409 si es un borrador o si lo pasaron a otro día", async () => {
    await expect(enviar({ desdeTarea: true })).rejects.toMatchObject({ statusCode: 409 });
    programar("2026-12-27");
    await expect(enviar({ desdeTarea: true })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("aviso de una promoción: solo clientes (SPEC-PROV-013 D11)", () => {
  const dia = new Date("2026-12-26T00:00:00Z");
  const programado = { Estado: "PROGRAMADO", FechaProgramada: dia };
  const alcanzadas = () => base.destinatarios.map((d) => d.TiendaTenantId);
  beforeEach(() => {
    Object.assign(base.comunicado, { Tipo: "PROMOCION", Audiencia: "LOCALIDADES", AudienciaRefIds: [3n], Promocion: { Id: 9n } });
    vi.mocked(resolverAudiencia).mockResolvedValue([
      { tiendaTenantId: 100n, esCliente: true },
      { tiendaTenantId: 101n, esCliente: false },
    ]);
  });

  it.each([
    ["al guardar la promoción", programado, { soloProgramado: true }],
    ["en la tarea diaria", programado, { desdeTarea: true }],
    ["a mano desde Comunicados", {}, {}],
    ["a mano y con la audiencia y el tipo cambiados", { Tipo: "AVISO", Audiencia: "SEGUIDORES", AudienciaRefIds: [] }, {}],
  ])("%s", async (_n, comunicado, opciones) => {
    Object.assign(base.comunicado, comunicado);
    expect(await enviar(opciones)).toEqual({ alcanzados: 1, pendientes: 0 });
    expect(alcanzadas()).toEqual([100n]);
    expect(base.avisos.map((a) => a.TenantId)).toEqual([100n]);
  });

  it("sin clientes, 400 y no sale aunque haya otros seguidores", async () => {
    vi.mocked(resolverAudiencia).mockResolvedValue([{ tiendaTenantId: 101n, esCliente: false }]);
    await expect(enviar()).rejects.toMatchObject({ statusCode: 400 });
    expect(base.comunicado.Estado).toBe("BORRADOR");
  });

  it("un comunicado PROMOCION sin promoción les llega a todos, como siempre", async () => {
    base.comunicado.Promocion = null;
    expect(await enviar()).toEqual({ alcanzados: 2, pendientes: 0 });
    expect(alcanzadas()).toEqual([100n, 101n]);
  });

  it("lee la relación de la base", async () => {
    await enviar();
    expect(vi.mocked(prisma.comunicadoProveedor.findFirst).mock.calls[0][0]?.select).toMatchObject({
      Promocion: { select: { Id: true } },
    });
  });
});

describe("notificarPendientes", () => {
  const enviado = async (n: number) => {
    base.comunicado.Estado = "ENVIADO";
    await guardarDestinatarios(prisma as any, ID, Array.from({ length: n }, (_, i) => BigInt(100 + i)));
  };

  it("toma los lotes con los locks que evitan repetir y cruzarse con un retiro", async () => {
    await enviado(1);
    await notificarPendientes({ comunicadoId: ID });
    expect(base.sql.some((s) => s.includes("FOR SHARE"))).toBe(true);
    expect(base.sql.some((s) => s.includes("FOR UPDATE SKIP LOCKED"))).toBe(true);
  });

  it("uno retirado a mitad del envío no sigue avisando", async () => {
    await enviado(LOTE_ENVIO * 2);
    const actualizar = vi.mocked(prisma.comunicadoDestinatario.updateMany);
    const original = actualizar.getMockImplementation()!;
    actualizar.mockImplementationOnce(((args: any) => {
      const r = original(args);
      base.comunicado.Estado = "RETIRADO";
      return r;
    }) as any);
    expect(await notificarPendientes({ comunicadoId: ID })).toEqual({ notificados: LOTE_ENVIO, pendientes: 0 });
    expect(base.avisos).toHaveLength(LOTE_ENVIO);
  });

  it("corta pasada la hora límite y deja el resto pendiente", async () => {
    await enviado(3);
    expect(await notificarPendientes({ comunicadoId: ID, hasta: new Date(Date.now() - 1) })).toEqual({
      notificados: 0, pendientes: 3,
    });
  });

  it("recorta título y mensaje sin partir un emoji", async () => {
    await enviado(1);
    vi.mocked(nombrePublicoProveedor).mockResolvedValue({ nombre: "N".repeat(250), logo: null });
    base.comunicado.Mensaje = `${"m".repeat(499)}😀 y más`;
    await notificarPendientes({ comunicadoId: ID });
    expect(base.avisos[0].Titulo).toBe("N".repeat(200));
    expect(base.avisos[0].Mensaje).toBe("m".repeat(499));
  });
});

describe("retirarComunicado", () => {
  it("pasa a RETIRADO y borra solo los avisos de ese comunicado", async () => {
    await enviar();
    const ajeno = { EntidadTipo: ENTIDAD_COMUNICADO, EntidadId: "51" };
    const pedido = { EntidadTipo: "PEDIDO", EntidadId: "50" };
    base.avisos.push(ajeno, pedido);
    await retirarComunicado(ids);
    expect(base.comunicado).toMatchObject({ Estado: "RETIRADO", FechaEnvio: AHORA });
    expect(base.avisos).toEqual([ajeno, pedido]);
  });

  it("409 si no está enviado y 404 si es de otro comercio", async () => {
    await expect(retirarComunicado(ids)).rejects.toMatchObject({ statusCode: 409 });
    await expect(retirarComunicado({ ...ids, proveedorTenantId: 2n })).rejects.toMatchObject({ statusCode: 404 });
  });
});
