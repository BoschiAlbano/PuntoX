import { beforeEach, describe, expect, it, vi } from "vitest";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { resolverAudiencia } from "./audiencia";
import { enviarProductosNuevos, enviarReposiciones, recortarTexto } from "./automaticos";
import { notificarPendientes } from "./envio";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Base falsa en memoria: las transacciones que fallan vuelven atrás. */
const base = vi.hoisted(() => ({
  proveedores: [] as any[],
  publicaciones: [] as any[],
  stocks: [] as any[],
  avisos: [] as any[],
  comunicados: [] as any[],
  destinatarios: [] as any[],
  bloqueados: [] as bigint[],
}));

vi.mock("./audiencia", () => ({ resolverAudiencia: vi.fn() }));
vi.mock("@/lib/marketplace/catalogo", () => ({ armarCatalogoGeneral: vi.fn() }));
vi.mock("./envio", () => ({
  bloquearComunicados: vi.fn(async (_tx: any, id: bigint) => void base.bloqueados.push(id)),
  guardarDestinatarios: vi.fn(async (_tx: any, comunicado: bigint, tiendas: bigint[]) => {
    for (const tienda of tiendas) base.destinatarios.push({ comunicado, tienda });
  }),
  notificarPendientes: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const activa = (p: any) =>
    !p.EstaEliminado && p.Visibilidad !== "PAUSADA" && !p.Articulo.EstaEliminado;
  const cumple = (p: any, w: any) =>
    activa(p) &&
    (w.TenantId === undefined || p.TenantId === w.TenantId) &&
    (w.AvisarNuevoPendiente === undefined || p.AvisarNuevoPendiente === w.AvisarNuevoPendiente) &&
    (w.AvisosReposicion === undefined || base.avisos.some((a) => a.PublicacionId === p.Id));
  const db: any = {
    tenant: {
      findMany: vi.fn(async ({ where }: any) =>
        base.proveedores.filter((t) =>
          base.publicaciones.some((p) => p.TenantId === t.Id && cumple(p, where.Publicaciones.some))
        )
      ),
    },
    publicacionArticulo: {
      findMany: vi.fn(async ({ where }: any) => base.publicaciones.filter((p) => cumple(p, where))),
      updateMany: vi.fn(async ({ where, data }: any) => {
        for (const p of base.publicaciones) if (where.Id.in.includes(p.Id)) Object.assign(p, data);
      }),
    },
    articuloStock: { findMany: vi.fn(async () => base.stocks) },
    avisoReposicion: {
      findMany: vi.fn(async ({ where }: any) =>
        base.avisos.filter((a) =>
          where.TiendaTenantId
            ? a.PublicacionId === where.PublicacionId && where.TiendaTenantId.in.includes(a.TiendaTenantId)
            : where.PublicacionId.in.includes(a.PublicacionId)
        )
      ),
      deleteMany: vi.fn(async ({ where }: any) => {
        base.avisos = base.avisos.filter((a) => !where.Id.in.includes(a.Id));
      }),
    },
    comunicadoProveedor: {
      create: vi.fn(async ({ data }: any) => {
        const fila = { Id: BigInt(base.comunicados.length + 1), ...data };
        base.comunicados.push(fila);
        return fila;
      }),
    },
  };
  db.$transaction = async (fn: any) => {
    const copia = structuredClone(base);
    try {
      return await fn(db);
    } catch (error) {
      Object.assign(base, copia);
      throw error;
    }
  };
  return { default: db };
});

const AHORA = new Date("2026-12-26T11:00:00Z");
const correr = (fn: typeof enviarProductosNuevos, ms = 60_000) =>
  fn({ ahora: AHORA, hasta: new Date(Date.now() + ms) });

const proveedor = (Id: bigint, extra: any = {}) => ({
  Id,
  EstaActivo: true,
  FechaVencimiento: null,
  PerfilProveedor: { DepositoPedidosId: 3n },
  ...extra,
});
const publicacion = (n: number, extra: any = {}) => ({
  Id: BigInt(n),
  TenantId: 5n,
  ArticuloId: BigInt(1000 + n),
  Visibilidad: "SOLO_CLIENTES",
  EstaEliminado: false,
  AvisarNuevoPendiente: true,
  Articulo: { Descripcion: `Producto ${n}`, EstaEliminado: false, DescuentaStock: true },
  ...extra,
});
const varias = (cantidad: number, extra: any = {}) =>
  Array.from({ length: cantidad }, (_, i) => publicacion(i + 1, extra));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(base, {
    proveedores: [proveedor(5n)],
    publicaciones: [],
    stocks: [],
    avisos: [],
    comunicados: [],
    destinatarios: [],
    bloqueados: [],
  });
  vi.mocked(notificarPendientes).mockResolvedValue({ notificados: 0, pendientes: 0 });
  vi.mocked(resolverAudiencia).mockResolvedValue([
    { tiendaTenantId: 7n, esCliente: true },
    { tiendaTenantId: 8n, esCliente: false },
  ]);
});

describe("enviarProductosNuevos (D9, PQ5)", () => {
  it("15 publicaciones dan un solo comunicado, y la segunda corrida no repite", async () => {
    base.publicaciones = varias(15, { Visibilidad: "PUBLICA" });
    expect(await correr(enviarProductosNuevos)).toEqual({ comunicados: 1, tiendas: 2, errores: 0 });
    expect(await correr(enviarProductosNuevos)).toEqual({ comunicados: 0, tiendas: 0, errores: 0 });

    expect(base.comunicados).toHaveLength(1);
    expect(base.comunicados[0]).toMatchObject({
      TenantId: 5n,
      Tipo: "NUEVO_PRODUCTO",
      Titulo: "Sumamos 15 productos",
      Audiencia: "SEGUIDORES",
      Estado: "ENVIADO",
      FechaEnvio: AHORA,
      Automatico: true,
    });
    expect(base.comunicados[0].ArticuloIds).toHaveLength(15);
    expect(base.comunicados[0].Mensaje).toContain("Producto 5 y 10 más");
    expect(base.bloqueados).toEqual([5n]);
    expect(notificarPendientes).toHaveBeenCalledTimes(1);
  });

  it("45 dan uno solo con 20 artículos, primero los públicos", async () => {
    base.publicaciones = varias(45);
    base.publicaciones[43].Visibilidad = "PUBLICA";
    await correr(enviarProductosNuevos);
    expect(base.comunicados).toHaveLength(1);
    expect(base.comunicados[0].Titulo).toBe("Sumamos 45 productos");
    expect(base.comunicados[0].ArticuloIds).toHaveLength(20);
    expect(base.comunicados[0].ArticuloIds[0]).toBe(1044n);
    // Llega a un no cliente: no nombra lo que es solo para clientes
    expect(base.comunicados[0].Mensaje).toBe("Ya podés ver Producto 44 y 44 más.");
  });

  it("sin ninguno público, solo a los clientes; en singular", async () => {
    base.publicaciones = varias(1);
    await correr(enviarProductosNuevos);
    expect(base.destinatarios.map((d) => d.tienda)).toEqual([7n]);
    expect(base.comunicados[0]).toMatchObject({
      Titulo: "Sumamos 1 producto",
      Mensaje: "Ya podés ver Producto 1.",
    });
  });

  it("las pausadas conservan la marca y no se cuentan", async () => {
    base.publicaciones = [...varias(2), publicacion(3, { Visibilidad: "PAUSADA" })];
    await correr(enviarProductosNuevos);
    expect(base.comunicados[0].Titulo).toBe("Sumamos 2 productos");
    expect(base.publicaciones.map((p) => p.AvisarNuevoPendiente)).toEqual([false, false, true]);
  });

  it("sin destinatarios limpia las marcas y no crea nada", async () => {
    vi.mocked(resolverAudiencia).mockResolvedValue([{ tiendaTenantId: 8n, esCliente: false }]);
    base.publicaciones = varias(2);
    await correr(enviarProductosNuevos);
    expect(base.comunicados).toEqual([]);
    expect(base.publicaciones.every((p) => !p.AvisarNuevoPendiente)).toBe(true);
  });

  it("con la suscripción bloqueada no sale y conserva las marcas", async () => {
    base.proveedores = [proveedor(5n, { FechaVencimiento: new Date("2026-11-01T12:00:00Z") })];
    base.publicaciones = varias(2);
    await correr(enviarProductosNuevos);
    expect(base.comunicados).toEqual([]);
    expect(base.publicaciones.every((p) => p.AvisarNuevoPendiente)).toBe(true);
  });

  it("un proveedor que falla no frena al otro y conserva sus marcas", async () => {
    base.proveedores = [proveedor(5n), proveedor(6n)];
    base.publicaciones = [publicacion(1), publicacion(2, { TenantId: 6n })];
    vi.mocked(resolverAudiencia).mockRejectedValueOnce(new Error("caída"));
    expect(await correr(enviarProductosNuevos)).toEqual({ comunicados: 1, tiendas: 1, errores: 1 });
    expect(base.comunicados[0].TenantId).toBe(6n);
    expect(base.publicaciones[0].AvisarNuevoPendiente).toBe(true);
  });

  it("si falla la campanita el comunicado igual queda, y sin tiempo no empieza", async () => {
    base.publicaciones = varias(1);
    expect((await correr(enviarProductosNuevos, -1)).comunicados).toBe(0);
    vi.mocked(notificarPendientes).mockRejectedValue(new Error("caída"));
    expect(await correr(enviarProductosNuevos)).toMatchObject({ comunicados: 1, errores: 0 });
  });
});

describe("enviarReposiciones (D10, PQ1)", () => {
  const aviso = (Id: bigint, TiendaTenantId: bigint, PublicacionId = 1n) => ({ Id, TiendaTenantId, PublicacionId });
  /** Lo que dice el catálogo de cada tienda. */
  const catalogo = (porTienda: Record<string, Record<number, string>>) =>
    vi.mocked(armarCatalogoGeneral).mockImplementation((async (_db: any, p: any) => ({
      data: Object.entries(porTienda[String(p.tiendaTenantId)] ?? {}).map(([id, tipo]) => ({
        publicacionId: Number(id),
        stock: { tipo },
      })),
    })) as never);

  beforeEach(() => {
    base.publicaciones = [
      publicacion(1, { Articulo: { Descripcion: "Yerba 1 kg", EstaEliminado: false, DescuentaStock: true } }),
    ];
    base.stocks = [{ ArticuloId: 1001n, Stock: 10, CantidadReservada: 0 }];
  });

  it("avisa solo a quien lo pidió y lo ve con stock, borra ese aviso y no repite", async () => {
    base.avisos = [aviso(1n, 7n), aviso(2n, 8n), aviso(3n, 9n)];
    catalogo({ 7: { 1: "DISPONIBLE" }, 8: {}, 9: { 1: "SIN_STOCK" } });

    expect(await correr(enviarReposiciones)).toEqual({ comunicados: 1, tiendas: 1, errores: 0 });
    expect(await correr(enviarReposiciones)).toEqual({ comunicados: 0, tiendas: 0, errores: 0 });

    expect(base.comunicados).toHaveLength(1);
    expect(base.comunicados[0]).toMatchObject({
      Tipo: "REPOSICION",
      Audiencia: "PIDIERON_AVISO",
      Titulo: "Volvió a haber Yerba 1 kg",
      ArticuloIds: [1001n],
      Automatico: true,
      Estado: "ENVIADO",
    });
    expect(base.destinatarios).toEqual([{ comunicado: 1n, tienda: 7n }]);
    expect(base.avisos.map((a) => a.Id)).toEqual([2n, 3n]);
    // Los silencios no se miran: no pasa por la audiencia de seguidores
    expect(resolverAudiencia).not.toHaveBeenCalled();
  });

  it("sin disponible en el depósito no consulta ningún catálogo", async () => {
    base.avisos = [aviso(1n, 7n)];
    base.stocks = [{ ArticuloId: 1001n, Stock: 10, CantidadReservada: 10 }];
    await correr(enviarReposiciones);
    base.stocks = [];
    await correr(enviarReposiciones);
    expect(armarCatalogoGeneral).not.toHaveBeenCalled();
    expect(base.avisos).toHaveLength(1);
  });

  it("una consulta por tienda con todos sus artículos", async () => {
    base.publicaciones.push(publicacion(2));
    base.stocks.push({ ArticuloId: 1002n, Stock: 5, CantidadReservada: 0 });
    base.avisos = [aviso(1n, 7n, 1n), aviso(2n, 7n, 2n)];
    catalogo({ 7: { 1: "POCAS", 2: "DISPONIBLE" } });
    expect((await correr(enviarReposiciones)).comunicados).toBe(2);
    expect(armarCatalogoGeneral).toHaveBeenCalledTimes(1);
    expect(vi.mocked(armarCatalogoGeneral).mock.calls[0][1]).toMatchObject({
      filtros: { proveedorId: 5, articuloIds: [1001n, 1002n] },
      limit: 2,
    });
  });

  it("el catálogo de una tienda que falla no frena a las otras", async () => {
    base.avisos = [aviso(1n, 7n), aviso(2n, 8n)];
    catalogo({ 8: { 1: "DISPONIBLE" } });
    vi.mocked(armarCatalogoGeneral).mockRejectedValueOnce(new Error("caída"));
    expect(await correr(enviarReposiciones)).toEqual({ comunicados: 1, tiendas: 1, errores: 1 });
    expect(base.avisos.map((a) => a.TiendaTenantId)).toEqual([7n]);
  });

  it("un nombre largo entra en 80 caracteres", async () => {
    base.publicaciones[0].Articulo.Descripcion = "Y".repeat(200);
    base.avisos = [aviso(1n, 7n)];
    catalogo({ 7: { 1: "DISPONIBLE" } });
    await correr(enviarReposiciones);
    expect(base.comunicados[0].Titulo).toHaveLength(80);
    expect(base.comunicados[0].Titulo.endsWith("…")).toBe(true);
  });
});

it("recortarTexto no deja un emoji partido ni un espacio suelto", () => {
  expect(recortarTexto("abc😀def", 5)).toBe("abc…");
  expect(recortarTexto("abc def", 5)).toBe("abc…");
  expect(recortarTexto(" abc ", 5)).toBe("abc");
});
