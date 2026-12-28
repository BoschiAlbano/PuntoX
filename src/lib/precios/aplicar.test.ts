import { beforeEach, describe, expect, it, vi } from "vitest";

const { transaction, queryRaw } = vi.hoisted(() => ({
  transaction: vi.fn(),
  queryRaw: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: { $transaction: transaction, $queryRaw: queryRaw },
}));

import { aplicarCambio, escribirRenglones, RENGLONES_POR_LOTE } from "./aplicar";

/** Base en memoria: interpreta las consultas de `aplicar.ts` y deshace si la transacción falla. */
interface Detalle {
  Id: bigint;
  TenantId: bigint;
  CambioId: bigint;
  ArticuloId: bigint;
  ListaPrecioId: bigint | null;
  PrecioAnterior: number;
  PrecioNuevo: number;
  PorcentajeNuevo: number | null;
  AplicadoEn: Date | null;
  Resultado: string | null;
}
interface Base {
  cambio: Record<string, unknown> & { Id: bigint; TenantId: bigint; Estado: string };
  articulos: { Id: bigint; TenantId: bigint; PrecioCosto: number; EstaEliminado: boolean }[];
  listas: { Id: bigint; TenantId: bigint; Activa: boolean; EstaEliminado: boolean }[];
  precios: {
    ArticuloId: bigint;
    ListaPrecioId: bigint;
    TenantId: bigint;
    PrecioFinal: number;
    PorcentajeGanancia: number;
  }[];
  detalles: Detalle[];
}

const T = BigInt(1);
const C = BigInt(10);
let db: Base;
let sqls: string[];
/** Errores que tira, en orden, el bloqueo de artículos. */
let fallas: unknown[];

const compacto = (s: TemplateStringsArray) => s.join("?").replace(/\s+/g, " ").trim();

async function consultar(strings: TemplateStringsArray, ...v: unknown[]) {
  const sql = compacto(strings);
  sqls.push(sql);
  if (sql.includes('FROM "CambioPrecio" ')) {
    return db.cambio.Id === v[0] && db.cambio.TenantId === v[1] ? [{ ...db.cambio }] : [];
  }
  if (sql.includes("COUNT(")) {
    const filas = db.detalles.filter((d) => d.CambioId === v[0] && d.TenantId === v[1]);
    // Los tres totales cuentan artículos distintos, no renglones
    expect(sql.match(/COUNT\(DISTINCT "ArticuloId"\)/g)).toHaveLength(3);
    const con = (...r: string[]) =>
      new Set(filas.filter((d) => r.includes(d.Resultado ?? "")).map((d) => d.ArticuloId)).size;
    return [
      {
        articulosActualizados: con("APLICADO", "HABIA_CAMBIADO"),
        habiaCambiado: con("HABIA_CAMBIADO"),
        omitidos: con("OMITIDO"),
      },
    ];
  }
  if (sql.includes('FROM "CambioPrecioDetalle"')) {
    const pendientes = db.detalles
      .filter((d) => d.CambioId === v[0] && d.TenantId === v[1] && !d.AplicadoEn)
      .sort((a, b) => Number(a.ArticuloId - b.ArticuloId) || Number(a.Id - b.Id));
    const tope = pendientes.slice(0, v[4] as number).at(-1)?.ArticuloId;
    return tope === undefined ? [] : pendientes.filter((d) => d.ArticuloId <= tope);
  }
  if (sql.includes('FROM "Articulo"')) {
    if (fallas.length > 0) throw fallas.shift();
    return db.articulos.filter((a) => (v[0] as bigint[]).includes(a.Id) && a.TenantId === v[1]);
  }
  if (sql.includes('FROM "PrecioLista"')) {
    return db.precios.filter(
      (p) =>
        (v[0] as bigint[]).includes(p.ArticuloId) &&
        p.TenantId === v[1] &&
        db.listas.some(
          (l) =>
            l.Id === p.ListaPrecioId && l.TenantId === v[2] && l.Activa && !l.EstaEliminado,
        ),
    );
  }
  throw new Error(`Consulta no prevista: ${sql}`);
}

async function ejecutar(strings: TemplateStringsArray, ...v: unknown[]) {
  const sql = compacto(strings);
  sqls.push(sql);
  if (sql.startsWith("SET LOCAL lock_timeout")) return 0;
  const ids = v[0] as bigint[];
  if (sql.startsWith('UPDATE "Articulo"')) {
    ids.forEach((id, i) => {
      const a = db.articulos.find((x) => x.Id === id && x.TenantId === v[2]);
      if (a) a.PrecioCosto = Number((v[1] as string[])[i]);
    });
    return ids.length;
  }
  if (sql.startsWith('UPDATE "PrecioLista"')) {
    ids.forEach((id, i) => {
      const p = db.precios.find(
        (x) =>
          x.ArticuloId === id && x.ListaPrecioId === (v[1] as bigint[])[i] && x.TenantId === v[4],
      );
      if (!p) return;
      p.PrecioFinal = Number((v[2] as string[])[i]);
      const porcentaje = (v[3] as string[])[i];
      if (porcentaje !== "") p.PorcentajeGanancia = Number(porcentaje);
    });
    return ids.length;
  }
  throw new Error(`Sentencia no prevista: ${sql}`);
}

const tx = {
  $queryRaw: consultar,
  $executeRaw: ejecutar,
  cambioPrecio: {
    updateMany: async ({ data }: { data: object }) => Object.assign(db.cambio, data),
  },
  cambioPrecioDetalle: {
    updateMany: async ({
      where,
      data,
    }: {
      where: { Id: { in: bigint[] }; CambioId: bigint; TenantId: bigint };
      data: Partial<Detalle>;
    }) => {
      const ids = new Set(where.Id.in);
      db.detalles
        .filter(
          (d) => ids.has(d.Id) && d.CambioId === where.CambioId && d.TenantId === where.TenantId,
        )
        .forEach((d) => Object.assign(d, data));
    },
  },
};

const articulo = (id: number, costo: number, extra = {}) => ({
  Id: BigInt(id),
  TenantId: T,
  PrecioCosto: costo,
  EstaEliminado: false,
  ...extra,
});
const lista = (id: number, extra = {}) => ({
  Id: BigInt(id),
  TenantId: T,
  Activa: true,
  EstaEliminado: false,
  ...extra,
});
const precio = (art: number, lis: number, final: number, extra = {}) => ({
  ArticuloId: BigInt(art),
  ListaPrecioId: BigInt(lis),
  TenantId: T,
  PrecioFinal: final,
  PorcentajeGanancia: 30,
  ...extra,
});
let proximoId = 1;
const detalle = (
  art: number,
  lis: number | null,
  anterior: number,
  nuevo: number,
  porcentaje: number | null = lis === null ? null : 40,
): Detalle => ({
  Id: BigInt(proximoId++),
  TenantId: T,
  CambioId: C,
  ArticuloId: BigInt(art),
  ListaPrecioId: lis === null ? null : BigInt(lis),
  PrecioAnterior: anterior,
  PrecioNuevo: nuevo,
  PorcentajeNuevo: porcentaje,
  AplicadoEn: null,
  Resultado: null,
});

const aplicar = (hasta?: Date) => aplicarCambio({ tenantId: 1, cambioId: 10, hasta });
const YA_PASO = new Date(0);

/** Cada artículo con costo + 2 listas: 3 renglones, que no dividen justo a 500. */
function cargarGrande(cantidad: number) {
  db.listas = [lista(1), lista(2)];
  for (let i = 1; i <= cantidad; i++) {
    db.articulos.push(articulo(i, 100));
    db.precios.push(precio(i, 1, 130), precio(i, 2, 150));
    db.detalles.push(detalle(i, null, 100, 110), detalle(i, 1, 130, 143), detalle(i, 2, 150, 165));
  }
}

beforeEach(() => {
  proximoId = 1;
  sqls = [];
  fallas = [];
  db = {
    cambio: { Id: C, TenantId: T, Estado: "PROGRAMADO", FechaInicioAplicacion: null },
    articulos: [],
    listas: [],
    precios: [],
    detalles: [],
  };
  queryRaw.mockReset().mockImplementation(consultar);
  transaction.mockReset().mockImplementation(async (fn: (t: typeof tx) => unknown) => {
    const copia = structuredClone(db);
    try {
      return await fn(tx);
    } catch (e) {
      db = copia;
      throw e;
    }
  });
});

describe("aplicarCambio", () => {
  it("escribe el costo en el artículo y el precio con su porcentaje en la lista", async () => {
    db.articulos = [articulo(1, 900)];
    db.listas = [lista(5)];
    db.precios = [precio(1, 5, 1170)];
    db.detalles = [detalle(1, null, 900, 970), detalle(1, 5, 1170, 1358, 40)];

    expect(await aplicar()).toEqual({
      estado: "APLICADO",
      terminadoAhora: true,
      articulosActualizados: 1,
      habiaCambiado: 0,
      omitidos: 0,
    });
    expect(db.articulos[0].PrecioCosto).toBe(970);
    expect(db.precios[0]).toMatchObject({ PrecioFinal: 1358, PorcentajeGanancia: 40 });
    expect(db.detalles.every((d) => d.AplicadoEn && d.Resultado === "APLICADO")).toBe(true);
    expect(db.cambio).toMatchObject({
      Estado: "APLICADO",
      FechaInicioAplicacion: expect.any(Date),
      FechaAplicacion: expect.any(Date),
    });
  });

  it("si el precio cambió mientras tanto, aplica igual y lo marca", async () => {
    db.articulos = [articulo(1, 950)];
    db.detalles = [detalle(1, null, 900, 970)];

    expect(await aplicar()).toMatchObject({ articulosActualizados: 1, habiaCambiado: 1 });
    expect(db.articulos[0].PrecioCosto).toBe(970);
    expect(db.detalles[0].Resultado).toBe("HABIA_CAMBIADO");
    expect(db.cambio.HabiaCambiado).toBe(1);
  });

  it("omite y cuenta baja, lista inactiva, lista borrada y artículo sin precio en la lista", async () => {
    db.articulos = [articulo(1, 100, { EstaEliminado: true }), articulo(2, 100)];
    db.listas = [
      lista(1),
      lista(2, { Activa: false }),
      lista(3, { EstaEliminado: true }),
      lista(4),
    ];
    db.precios = [precio(1, 1, 130), precio(2, 1, 130), precio(2, 2, 130), precio(2, 3, 130)];
    db.detalles = [
      detalle(1, null, 100, 110),
      detalle(1, 1, 130, 143),
      detalle(2, 1, 130, 143),
      detalle(2, 2, 130, 143),
      detalle(2, 3, 130, 143),
      detalle(2, 4, 130, 143),
    ];

    expect(await aplicar()).toMatchObject({ articulosActualizados: 1, omitidos: 2 });
    expect(db.cambio.Omitidos).toBe(2);
    expect(db.articulos[0].PrecioCosto).toBe(100);
    expect(db.precios.map((p) => p.PrecioFinal)).toEqual([130, 143, 130, 130]);
    expect(db.detalles.map((d) => d.Resultado)).toEqual([
      "OMITIDO",
      "OMITIDO",
      "APLICADO",
      "OMITIDO",
      "OMITIDO",
      "OMITIDO",
    ]);
  });

  it("ubica el precio por artículo y lista, aunque la ficha haya recreado la fila", async () => {
    db.articulos = [articulo(1, 100)];
    db.listas = [lista(1)];
    db.precios = [precio(1, 1, 130)];
    db.detalles = [detalle(1, 1, 130, 143)];
    // Editar la ficha borra y vuelve a crear los precios.
    db.precios = [precio(1, 1, 130)];

    expect(await aplicar()).toMatchObject({ omitidos: 0, articulosActualizados: 1 });
    expect(db.precios[0].PrecioFinal).toBe(143);
    expect(sqls.some((s) => /p\."Id"/.test(s))).toBe(false);
  });

  it("corta entre lotes sin partir un artículo y después sigue con lo que falta", async () => {
    cargarGrande(200);

    expect(await aplicar(YA_PASO)).toEqual({
      estado: "INCOMPLETO",
      terminadoAhora: false,
      articulosActualizados: 167,
      habiaCambiado: 0,
      omitidos: 0,
    });
    // 500 cae en medio del artículo 167: entra completo.
    expect(db.detalles.filter((d) => d.AplicadoEn)).toHaveLength(501);
    expect(db.cambio.Estado).toBe("PROGRAMADO");
    const inicio = db.cambio.FechaInicioAplicacion;
    expect(inicio).toBeInstanceOf(Date);
    // Lo ya aplicado no se vuelve a escribir.
    db.articulos[0].PrecioCosto = 777;

    expect(await aplicar(YA_PASO)).toMatchObject({
      estado: "APLICADO",
      terminadoAhora: true,
      articulosActualizados: 200,
    });
    expect(db.articulos[0].PrecioCosto).toBe(777);
    expect(db.articulos[199].PrecioCosto).toBe(110);
    expect(db.cambio.FechaInicioAplicacion).toBe(inicio);
  });

  it("sin límite de tiempo aplica todos los lotes", async () => {
    cargarGrande(400);
    expect(await aplicar()).toMatchObject({ estado: "APLICADO", articulosActualizados: 400 });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("si lo pendiente entra justo en un lote, igual termina", async () => {
    for (let i = 1; i <= RENGLONES_POR_LOTE; i++) {
      db.articulos.push(articulo(i, 100));
      db.detalles.push(detalle(i, null, 100, 110));
    }
    expect(await aplicar()).toMatchObject({ estado: "APLICADO", terminadoAhora: true });
  });

  it("repetida, no cambia nada y no vuelve a avisar", async () => {
    db.articulos = [articulo(1, 900)];
    db.detalles = [detalle(1, null, 900, 970)];
    await aplicar();
    db.articulos[0].PrecioCosto = 1000;

    expect(await aplicar()).toEqual({
      estado: "APLICADO",
      terminadoAhora: false,
      articulosActualizados: 1,
      habiaCambiado: 0,
      omitidos: 0,
    });
    expect(db.articulos[0].PrecioCosto).toBe(1000);
  });

  it("404 si no existe o es de otro comercio; 409 si está cancelado", async () => {
    await expect(aplicarCambio({ tenantId: 1, cambioId: 99 })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(aplicarCambio({ tenantId: 2, cambioId: 10 })).rejects.toMatchObject({
      statusCode: 404,
    });
    db.cambio.Estado = "CANCELADO";
    await expect(aplicar()).rejects.toMatchObject({ statusCode: 409 });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("nunca escribe en otro comercio", async () => {
    const otro = { TenantId: BigInt(2) };
    db.articulos = [articulo(1, 100, otro)];
    db.listas = [lista(1, otro)];
    db.precios = [precio(1, 1, 130, otro)];
    db.detalles = [detalle(1, null, 100, 110), detalle(1, 1, 130, 143)];

    expect(await aplicar()).toMatchObject({ articulosActualizados: 0, omitidos: 1 });
    expect(db.articulos[0].PrecioCosto).toBe(100);
    expect(db.precios[0].PrecioFinal).toBe(130);
  });

  it("limita la espera, bloquea el cambio y después los artículos como las compras", async () => {
    db.articulos = [articulo(1, 100)];
    db.detalles = [detalle(1, null, 100, 110)];
    await aplicar();

    expect(sqls[0]).toContain("lock_timeout");
    expect(sqls[1]).toMatch(/FROM "CambioPrecio" .*FOR UPDATE$/);
    const bloqueo = sqls.findIndex((s) =>
      /FROM "Articulo" .*ORDER BY "Id" FOR NO KEY UPDATE$/.test(s),
    );
    expect(bloqueo).toBeGreaterThan(1);
    expect(sqls.findIndex((s) => s.startsWith("UPDATE"))).toBeGreaterThan(bloqueo);
  });

  it("usa pocas consultas aunque el lote sea grande", async () => {
    cargarGrande(150);
    await aplicar();
    expect(sqls.length).toBeLessThanOrEqual(8);
  });

  it.each(["40P01", "55P03", "40001"])("reintenta el lote ante %s", async (code) => {
    db.articulos = [articulo(1, 100)];
    db.detalles = [detalle(1, null, 100, 110)];
    fallas = [{ code: "P2010", meta: { code } }];

    expect(await aplicar()).toMatchObject({ estado: "APLICADO" });
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("deja de reintentar al tercer choque y no reintenta otros errores", async () => {
    db.articulos = [articulo(1, 100)];
    db.detalles = [detalle(1, null, 100, 110)];
    const choque = { code: "40P01" };
    fallas = [choque, choque, choque];
    await expect(aplicar()).rejects.toBe(choque);
    expect(transaction).toHaveBeenCalledTimes(3);
    expect(db.detalles[0].AplicadoEn).toBeNull();

    transaction.mockClear();
    fallas = [new Error("otro")];
    await expect(aplicar()).rejects.toThrow("otro");
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

describe("escribirRenglones", () => {
  const cliente = tx as unknown as Parameters<typeof escribirRenglones>[0];

  it("sin renglones no consulta", async () => {
    await escribirRenglones(cliente, T, []);
    expect(sqls).toEqual([]);
  });

  it("sin porcentaje conserva el de la lista y filtra por comercio", async () => {
    db.precios = [precio(1, 1, 130), precio(2, 1, 130, { TenantId: BigInt(2) })];
    await escribirRenglones(
      cliente,
      T,
      [1, 2].map((id) => ({
        articuloId: BigInt(id),
        listaPrecioId: BigInt(1),
        precioNuevo: 143,
        porcentajeNuevo: null,
      })),
    );
    expect(db.precios[0]).toMatchObject({ PrecioFinal: 143, PorcentajeGanancia: 30 });
    expect(db.precios[1].PrecioFinal).toBe(130);
    expect(sqls).toHaveLength(1);
  });
});
