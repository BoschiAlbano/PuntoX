/**
 * Baja de rubro con productos activos (SPEC-PROV-011 T07B).
 * Mocks: prisma (la transacción usa el mismo objeto) y los helpers de lock; `categoriasLocks`,
 * `categorias` y los errores son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass } from "@/lib/errors/types";
import { bajaRubroSchema, calcularHuella, darDeBajaRubro, leerImpactoRubro, resumenActivosDelRubro } from "./bajaRubro";

vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const db = {
    rubro: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    articulo: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    articuloComboItem: { findMany: vi.fn() },
    articuloStock: { updateMany: vi.fn(), findMany: vi.fn() },
    detallePedidoB2B: { findMany: vi.fn() },
    detalleTransferenciaStock: { findMany: vi.fn() },
    publicacionArticulo: { updateMany: vi.fn() },
    rubroCategoriaMarketplace: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  return { default: db };
});

type M = ReturnType<typeof vi.fn>;
const db = prisma as unknown as Record<string, Record<string, M>> & { $queryRaw: M; $transaction: M };

const TENANT = 7;
const ORIGEN = 10;

/** Activos del rubro 10: 1 PUBLICA, 2 SOLO_CLIENTES, 3 sin publicación. */
const ACTIVOS = [
  { Id: 1n, Codigo: 1, Descripcion: "Alfajor", Publicacion: { Visibilidad: "PUBLICA", EstaEliminado: false }, ArticuloStock: [{ Stock: "5", CantidadReservada: "0" }, { Stock: "2", CantidadReservada: "0" }] },
  { Id: 2n, Codigo: 2, Descripcion: "Galleta", Publicacion: { Visibilidad: "SOLO_CLIENTES", EstaEliminado: false }, ArticuloStock: [] },
  { Id: 3n, Codigo: 3, Descripcion: "Caramelo", Publicacion: null, ArticuloStock: [{ Stock: "1", CantidadReservada: "0" }] },
];

function esperarError(p: Promise<unknown>, status: number, parte?: Record<string, unknown>) {
  return p.then(
    () => {
      throw new Error("tenía que fallar");
    },
    (e: AppErrorClass) => {
      expect(e.statusCode).toBe(status);
      if (parte) expect(e.details).toMatchObject(parte);
    },
  );
}

/** Nombres de las escrituras hechas (cualquier updateMany). */
const escrituras = () =>
  (["articulo", "articuloStock", "publicacionArticulo", "rubro"] as const).flatMap((m) =>
    db[m].updateMany.mock.calls.map((c) => ({ m, args: c[0] })),
  );

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.rubro.findFirst.mockResolvedValue({ Id: BigInt(ORIGEN), Descripcion: "Golosinas", EstaEliminado: false });
  db.articulo.findMany.mockResolvedValue(ACTIVOS);
  db.articuloComboItem.findMany.mockResolvedValue([{ ComponenteId: 3n }]);
  // Destinos 20 (con categoría) y 30 (sin categoría); 99 no existe
  db.rubro.findMany.mockImplementation(async ({ where }: { where: { Id: { in: bigint[] } } }) =>
    [
      { Id: 20n, Descripcion: "Kiosco" },
      { Id: 30n, Descripcion: "Varios" },
    ].filter((r) => where.Id.in.includes(r.Id)),
  );
  db.rubroCategoriaMarketplace.findMany.mockImplementation(async ({ where }: { where: { RubroId: { in: bigint[] } } }) =>
    [{ RubroId: 20n, Categoria: { EstaEliminado: false }, Rubro: { EstaEliminado: false } }].filter((r) =>
      where.RubroId.in.includes(r.RubroId),
    ),
  );
  // Lock FOR NO KEY UPDATE de Articulo (helper de baja) y lecturas de reservas / pedidos abiertos
  db.$queryRaw.mockResolvedValue([
    { Id: 1n, Descripcion: "Alfajor" },
    { Id: 2n, Descripcion: "Galleta" },
    { Id: 3n, Descripcion: "Caramelo" },
  ]);
  db.articuloStock.findMany.mockResolvedValue([]);
  db.detallePedidoB2B.findMany.mockResolvedValue([]);
  db.detalleTransferenciaStock.findMany.mockResolvedValue([]);
  db.articulo.updateMany.mockImplementation(async ({ where }: { where: { Id: { in: bigint[] } } }) => ({
    count: where.Id.in.length,
  }));
  db.publicacionArticulo.updateMany.mockResolvedValue({ count: 1 });
  db.rubro.updateMany.mockResolvedValue({ count: 1 });
});

describe("leerImpactoRubro", () => {
  it("devuelve los activos con visibilidad, stock, reservas, combo y huella", async () => {
    const r = await leerImpactoRubro(db as never, TENANT, ORIGEN);
    expect(db.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 7n, RubroId: 10n, EstaEliminado: false } }),
    );
    expect(r.articulos.map((a) => [a.id, a.visibilidad, a.stock, a.integraCombo])).toEqual([
      [1, "PUBLICA", 7, false],
      [2, "SOLO_CLIENTES", 0, false],
      [3, null, 1, true],
    ]);
    expect(r.huella).toBe(calcularHuella([3, 1, 2]));
    expect(r.huella).toBe("3:1,2,3");
  });

  it("una publicación quitada cuenta como sin publicación", async () => {
    db.articulo.findMany.mockResolvedValue([
      { ...ACTIVOS[0], Publicacion: { Visibilidad: "PUBLICA", EstaEliminado: true } },
    ]);
    const r = await leerImpactoRubro(db as never, TENANT, ORIGEN);
    expect(r.articulos[0].visibilidad).toBeNull();
  });

  it("404 si el rubro no es del comercio", async () => {
    db.rubro.findFirst.mockResolvedValue(null);
    await esperarError(leerImpactoRubro(db as never, TENANT, 55), 404);
  });
});

describe("resumenActivosDelRubro", () => {
  it("null sin activos, y no pide ejemplos", async () => {
    db.articulo.count.mockResolvedValue(0);
    expect(await resumenActivosDelRubro(db as never, TENANT, ORIGEN)).toBeNull();
    expect(db.articulo.findMany).not.toHaveBeenCalled();
  });
});

describe("bajaRubroSchema", () => {
  it("rechaza grupos vacíos y acciones desconocidas", () => {
    const base = { rubroId: 1, idsConfirmados: [] };
    expect(bajaRubroSchema.safeParse({ ...base, grupos: [{ accion: "MOVER", rubroDestinoId: 2, articuloIds: [] }] }).success).toBe(false);
    expect(bajaRubroSchema.safeParse({ ...base, grupos: [{ accion: "BORRAR", articuloIds: [1] }] }).success).toBe(false);
    expect(bajaRubroSchema.safeParse({ ...base, grupos: [{ accion: "MOVER", rubroDestinoId: 2, articuloIds: [1], visibilidad: "PAUSADA" }] }).success).toBe(false);
  });
});

describe("darDeBajaRubro", () => {
  const confirmados = [1, 2, 3];

  it("mover todos: un updateMany de RubroId, baja del rubro y locks G compartido + T exclusivo", async () => {
    const r = await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] }],
      idsConfirmados: confirmados,
    });
    expect(r).toEqual({
      rubroId: ORIGEN,
      movidos: [{ rubroDestinoId: 20, cantidad: 3, pasaronASoloClientes: 0 }],
      dadosDeBaja: 0,
      rubroDadoDeBaja: true,
      rubroYaDadoDeBaja: false,
    });
    expect(configurarTimeoutLocks).toHaveBeenCalled();
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(db, "catmkt:categorias");
    expect(bloquearClave).toHaveBeenCalledWith(db, "catmkt:tenant:7");
    expect(db.articulo.updateMany).toHaveBeenCalledTimes(1);
    expect(db.articulo.updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 2n, 3n] }, TenantId: 7n, RubroId: 10n, EstaEliminado: false },
      data: { RubroId: 20n },
    });
    expect(db.rubro.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 7n, EstaEliminado: false },
      data: { EstaEliminado: true },
    });
    expect(db.$queryRaw).not.toHaveBeenCalled(); // sin bajas no se toma el stock
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled(); // la visibilidad se conserva
  });

  it("mover algunos y dar de baja el resto: toma el stock de los dados de baja y escribe cada grupo", async () => {
    const r = await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [
        { accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2] },
        { accion: "DAR_DE_BAJA", articuloIds: [3] },
      ],
      idsConfirmados: confirmados,
    });
    expect(r.dadosDeBaja).toBe(1);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = String((db.$queryRaw.mock.calls[0][0] as { sql: string }).sql);
    expect(sql).toContain('FROM "Articulo"');
    expect(sql).not.toContain('"ArticuloStock"');
    expect(sql).toContain("ORDER BY");
    expect(sql).toContain("FOR NO KEY UPDATE");
    // el lock de Articulo va antes que las lecturas y que la escritura de la baja
    const lock = db.$queryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(db.articuloStock.findMany.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(db.detallePedidoB2B.findMany.mock.invocationCallOrder[0]);
    const escrituraBaja = db.articulo.updateMany.mock.calls.findIndex(
      (c) => (c[0] as { data: { EstaEliminado?: boolean } }).data.EstaEliminado === true,
    );
    expect(lock).toBeLessThan(db.articulo.updateMany.mock.invocationCallOrder[escrituraBaja]);
    expect(db.articulo.updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [3n] }, TenantId: 7n, RubroId: 10n, EstaEliminado: false },
      data: { EstaEliminado: true },
    });
    expect(db.articulo.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { RubroId: 20n } }),
    );
  });

  it("dar de baja todos: baja lógica de todos y del rubro, sin destinos", async () => {
    const r = await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1, 2, 3] }],
      idsConfirmados: confirmados,
    });
    expect(r).toEqual({ rubroId: ORIGEN, movidos: [], dadosDeBaja: 3, rubroDadoDeBaja: true, rubroYaDadoDeBaja: false });
    expect(db.rubro.findMany).not.toHaveBeenCalled();
    expect(db.rubro.updateMany).toHaveBeenCalledTimes(1);
  });

  it("nunca escribe en stock, reservas ni borra: solo Articulo, publicaciones (si se pide) y Rubro", async () => {
    await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [
        { accion: "MOVER", rubroDestinoId: 30, articuloIds: [1], visibilidad: "SOLO_CLIENTES" },
        { accion: "MOVER", rubroDestinoId: 20, articuloIds: [2] },
        { accion: "DAR_DE_BAJA", articuloIds: [3] },
      ],
      idsConfirmados: confirmados,
    });
    expect(db.articuloStock.updateMany).not.toHaveBeenCalled();
    for (const { m, args } of escrituras()) {
      const data = args.data as Record<string, unknown>;
      expect(["articulo", "publicacionArticulo", "rubro"]).toContain(m);
      expect(Object.keys(data)).toHaveLength(1);
    }
    const tocados = Object.keys(db).filter((k) => !k.startsWith("$"));
    for (const k of tocados) {
      expect(db[k].delete).toBeUndefined();
      expect(db[k].deleteMany).toBeUndefined();
    }
  });

  it("SOLO_CLIENTES cambia solo las PUBLICA del grupo y permite un destino sin categoría", async () => {
    const r = await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [
        { accion: "MOVER", rubroDestinoId: 30, articuloIds: [1, 2], visibilidad: "SOLO_CLIENTES" },
        { accion: "DAR_DE_BAJA", articuloIds: [3] },
      ],
      idsConfirmados: confirmados,
    });
    expect(db.publicacionArticulo.updateMany).toHaveBeenCalledWith({
      where: { TenantId: 7n, ArticuloId: { in: [1n, 2n] }, Visibilidad: "PUBLICA", EstaEliminado: false },
      data: { Visibilidad: "SOLO_CLIENTES" },
    });
    expect(r.movidos[0].pasaronASoloClientes).toBe(1);
    expect(db.rubroCategoriaMarketplace.findMany).not.toHaveBeenCalled();
  });

  it("400 si los grupos no cubren todos los activos", async () => {
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2] }],
        idsConfirmados: confirmados,
      }),
      400,
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("400 si un producto está en dos grupos, y si trae uno ajeno al rubro", async () => {
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [
          { accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] },
          { accion: "DAR_DE_BAJA", articuloIds: [3] },
        ],
        idsConfirmados: confirmados,
      }),
      400,
    );
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3, 77] }],
        idsConfirmados: confirmados,
      }),
      400,
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("400 con destino inexistente, de otro comercio o igual al origen", async () => {
    for (const destino of [99, ORIGEN]) {
      await esperarError(
        darDeBajaRubro(TENANT, {
          rubroId: ORIGEN,
          grupos: [{ accion: "MOVER", rubroDestinoId: destino, articuloIds: [1, 2, 3] }],
          idsConfirmados: confirmados,
        }),
        400,
      );
    }
    expect(escrituras()).toHaveLength(0);
  });

  it("el destino se busca en el comercio de la sesión y activo", async () => {
    await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] }],
      idsConfirmados: confirmados,
    });
    expect(db.rubro.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: { in: [20n] }, TenantId: 7n, EstaEliminado: false } }),
    );
  });

  it("400 si un PUBLICA va a un rubro sin categoría válida, con la ruta para resolverlo", async () => {
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 30, articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      }),
      400,
      { ruta: "/portal-proveedor/categorias" },
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("un destino sin categoría sirve si el grupo no tiene ningún PUBLICA", async () => {
    await darDeBajaRubro(TENANT, {
      rubroId: ORIGEN,
      grupos: [
        { accion: "MOVER", rubroDestinoId: 30, articuloIds: [2, 3] },
        { accion: "MOVER", rubroDestinoId: 20, articuloIds: [1] },
      ],
      idsConfirmados: confirmados,
    });
    expect(db.rubro.updateMany).toHaveBeenCalled();
  });

  it("409 PRODUCTOS_CON_RESERVAS con los productos y sin escribir", async () => {
    db.articuloStock.findMany.mockResolvedValue([{ ArticuloId: 3n, CantidadReservada: "4" }]);
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      }),
      409,
      { codigo: "PRODUCTOS_CON_RESERVAS", productos: [{ id: 3, descripcion: "Caramelo", reservado: 4 }] },
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("409 PRODUCTOS_CON_RESERVAS también con un pedido abierto sin reserva (EN_REVISION) y sin escribir", async () => {
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { ArticuloId: 2n, PedidoId: 50n },
      { ArticuloId: 2n, PedidoId: 51n },
    ]);
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      }),
      409,
      {
        codigo: "PRODUCTOS_CON_RESERVAS",
        productos: [{ id: 2, descripcion: "Galleta", reservado: 0 }],
        pedidos: [{ id: 2, cantidad: 2 }],
      },
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("409 CAMBIO_EL_RUBRO con el impacto nuevo si el conjunto cambió, sin escribir", async () => {
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2] }],
        idsConfirmados: [1, 2], // el 3 apareció después
      }),
      409,
      { codigo: "CAMBIO_EL_RUBRO", impacto: { huella: "3:1,2,3" } },
    );
    expect(escrituras()).toHaveLength(0);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("409 si el rubro ya estaba dado de baja (releído) y si otro lo da de baja justo antes del update", async () => {
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    db.articulo.findMany.mockResolvedValue([]);
    await esperarError(
      darDeBajaRubro(TENANT, { rubroId: ORIGEN, grupos: [], idsConfirmados: [] }),
      409,
    );
    db.articulo.findMany.mockResolvedValue(ACTIVOS);
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: false });
    db.rubro.updateMany.mockResolvedValue({ count: 0 });
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      }),
      409,
    );
  });

  it("409 si un updateMany afecta menos productos de los esperados (cambió bajo el lock)", async () => {
    db.articulo.updateMany.mockResolvedValue({ count: 2 });
    await esperarError(
      darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      }),
      409,
      { codigo: "CAMBIO_EL_RUBRO" },
    );
  });

  it("caso (a) rubro SIN productos activos y NO dado de baja: grupos e idsConfirmados vacíos lo dan de baja sin error", async () => {
    db.articulo.findMany.mockResolvedValue([]);
    const r = await darDeBajaRubro(TENANT, { rubroId: ORIGEN, grupos: [], idsConfirmados: [] });
    expect(r).toEqual({
      rubroId: ORIGEN,
      movidos: [],
      dadosDeBaja: 0,
      rubroDadoDeBaja: true,
      rubroYaDadoDeBaja: false,
    });
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.rubro.updateMany).toHaveBeenCalledTimes(1);
    expect(db.rubro.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 7n, EstaEliminado: false },
      data: { EstaEliminado: true },
    });
  });

  describe("caso (b) rubro YA dado de baja: sin activos 409 YA_DADO_DE_BAJA; con activos heredados se resuelven", () => {
    beforeEach(() => {
      db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    });

    it("sin productos activos: grupos vacíos tampoco lo vuelven a dar de baja", async () => {
      db.articulo.findMany.mockResolvedValue([]);
      await esperarError(
        darDeBajaRubro(TENANT, { rubroId: ORIGEN, grupos: [], idsConfirmados: [] }),
        409,
        { motivo: "YA_DADO_DE_BAJA" },
      );
      expect(escrituras()).toHaveLength(0);
    });

    it("con activos heredados: los resuelve (mover) con locks y SIN volver a dar de baja el rubro", async () => {
      const r = await darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "MOVER", rubroDestinoId: 20, articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      });
      expect(r).toMatchObject({ rubroDadoDeBaja: false, rubroYaDadoDeBaja: true, dadosDeBaja: 0 });
      expect(r.movidos).toEqual([{ rubroDestinoId: 20, cantidad: 3, pasaronASoloClientes: 0 }]);
      expect(db.articulo.updateMany).toHaveBeenCalledTimes(1);
      expect(db.rubro.updateMany).not.toHaveBeenCalled();
    });

    it("con activos heredados: dar de baja pasa por las validaciones de reservas y no toca el rubro", async () => {
      const r = await darDeBajaRubro(TENANT, {
        rubroId: ORIGEN,
        grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1, 2, 3] }],
        idsConfirmados: confirmados,
      });
      expect(r).toMatchObject({ rubroDadoDeBaja: false, rubroYaDadoDeBaja: true, dadosDeBaja: 3 });
      expect(db.$queryRaw).toHaveBeenCalled();
      expect(db.rubro.updateMany).not.toHaveBeenCalled();
    });

    it("con activos heredados: sigue el chequeo de conjunto (CAMBIO_EL_RUBRO) y no escribe", async () => {
      await esperarError(
        darDeBajaRubro(TENANT, {
          rubroId: ORIGEN,
          grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1, 2] }],
          idsConfirmados: [1, 2],
        }),
        409,
        { codigo: "CAMBIO_EL_RUBRO" },
      );
      expect(escrituras()).toHaveLength(0);
    });

    it("el GET de impacto no falla: devuelve estaEliminado=true con los activos legados y su huella", async () => {
      const r = await leerImpactoRubro(db as never, TENANT, ORIGEN);
      expect(r.rubro.estaEliminado).toBe(true);
      expect(r.articulos.map((a) => a.id)).toEqual([1, 2, 3]);
      expect(r.huella).toBe("3:1,2,3");
    });
  });
});
