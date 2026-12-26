import { beforeEach, describe, expect, it, vi } from "vitest";
import { after } from "next/server";
import prisma from "@/DB/prisma";
import { aportar, edicionAporta, programarAporte } from "./aporte";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: { findFirst: vi.fn() },
    articuloBase: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() },
    categoriaMarketplace: { findMany: vi.fn() },
    $executeRaw: vi.fn(),
  },
}));
const bucket = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), getPublicUrl: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: bucket.from } }),
}));

const CODIGO = "4006381333931";
const FOTO = Buffer.from("webp");
const articulo = {
  CodigoBarra: CODIGO,
  CodigoBarraGenerado: false,
  Descripcion: " Galletitas Oreo ",
  TipoVenta: "UNIDAD",
  Marca: { Descripcion: "Oreo" },
  UnidadMedida: { Descripcion: "Un" },
  Iva: { Porcentaje: "21" },
  Rubro: { Descripcion: "Dulces", CategoriaMarketplace: [{ Categoria: { Id: 3n, EstaEliminado: false } }] },
};
const entrada = (extra: object = {}) => ({
  Id: 50n,
  CodigoBarra: CODIGO,
  Estado: "SIN_REVISAR",
  ImageUrl: null,
  ...extra,
});
const conArticulo = (extra: object = {}) =>
  vi.mocked(prisma.articulo.findFirst).mockResolvedValue({ ...articulo, ...extra } as never);
/** Lo que devuelve cada búsqueda de la entrada, en orden. */
const conEntradas = (...respuestas: object[][]) =>
  respuestas.forEach((r) => vi.mocked(prisma.articuloBase.findMany).mockResolvedValueOnce(r as never));
const creado = () => (vi.mocked(prisma.articuloBase.createMany).mock.calls[0]?.[0]?.data as object[])[0];
const correr = (foto?: Buffer) => aportar({ tenantId: 1, usuarioId: 7, articuloId: 10n, foto });

beforeEach(() => {
  vi.resetAllMocks();
  conArticulo();
  vi.mocked(prisma.articuloBase.createMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.articuloBase.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.categoriaMarketplace.findMany).mockResolvedValue([
    { Id: 8n, Nombre: "Lácteos y frescos" },
  ] as never);
  bucket.from.mockReturnValue(bucket);
  bucket.upload.mockResolvedValue({ error: null });
  bucket.remove.mockResolvedValue({ error: null });
  bucket.getPublicUrl.mockImplementation((n: string) => ({ data: { publicUrl: `https://x/articulos-cache/${n}` } }));
});

describe("aportar", () => {
  it("crea la entrada con la lista cerrada de datos, sin nada comercial", async () => {
    conEntradas([], [entrada()]);
    await correr();
    expect(creado()).toEqual({
      CodigoBarra: CODIGO,
      Descripcion: "Galletitas Oreo",
      Marca: "Oreo",
      CategoriaId: 3n,
      IvaPorcentaje: "21",
      TipoVenta: "UNIDAD",
      UnidadMedida: "Un",
      Fuente: "USUARIO",
      CreadoPorTenantId: 1n,
      CreadoPorUserId: 7n,
    });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  it("no lee de la base ningún dato privado del artículo", async () => {
    conEntradas([], [entrada()]);
    await correr();
    const { select, where } = vi.mocked(prisma.articulo.findFirst).mock.calls[0][0]!;
    expect(Object.keys(select!).sort()).toEqual([
      "CodigoBarra", "CodigoBarraGenerado", "Descripcion", "Iva", "Marca", "Rubro", "TipoVenta", "UnidadMedida",
    ]);
    // Solo artículos activos, no combos, del comercio de la sesión
    expect(where).toEqual({ Id: 10n, TenantId: 1n, EstaEliminado: false, EsCombo: false });
  });

  it("un código de 12 dígitos se guarda con el 0 y encuentra las formas viejas", async () => {
    conArticulo({ CodigoBarra: "036000291452" });
    conEntradas([], [entrada({ CodigoBarra: "0036000291452" })]);
    await correr();
    expect(creado()).toMatchObject({ CodigoBarra: "0036000291452" });
    expect(vi.mocked(prisma.articuloBase.findMany).mock.calls[0][0]!.where).toEqual({
      CodigoBarra: { in: ["0036000291452", "036000291452", "00036000291452"] },
    });
  });

  it("si existe, completa lo vacío y no crea otra", async () => {
    conEntradas([entrada()]);
    await correr();
    expect(prisma.articuloBase.createMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("si otro comercio la creó en el medio, completa la suya", async () => {
    vi.mocked(prisma.articuloBase.createMany).mockResolvedValue({ count: 0 });
    conEntradas([], [entrada()]);
    await correr();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it.each(["REVISADO", "OCULTO"])("una entrada %s no cambia, ni con foto nueva", async (Estado) => {
    conEntradas([entrada({ Estado })]);
    await correr(FOTO);
    expect(prisma.articuloBase.createMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  it.each([
    ["generado por PuntoX", { CodigoBarraGenerado: true }],
    ["de balanza", { CodigoBarra: "2000001005004" }],
    ["con el verificador mal", { CodigoBarra: "4006381333932" }],
  ])("un código %s no entra", async (_, extra) => {
    conArticulo(extra);
    await correr(FOTO);
    expect(prisma.articuloBase.findMany).not.toHaveBeenCalled();
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  it("un combo, un artículo dado de baja o de otro comercio no aporta", async () => {
    vi.mocked(prisma.articulo.findFirst).mockResolvedValue(null);
    await correr(FOTO);
    expect(prisma.articuloBase.findMany).not.toHaveBeenCalled();
  });

  describe("categoría (D11)", () => {
    const conRubro = (Descripcion: string, Categoria?: object) =>
      conArticulo({ Rubro: { Descripcion, CategoriaMarketplace: Categoria ? [{ Categoria }] : [] } });

    it.each([
      ["sin relación, la de igual nombre", "LACTEOS y  frescos", undefined, 8n],
      ["relacionada pero deshabilitada, no se usa", "Dulces", { Id: 3n, EstaEliminado: true }, null],
      ["sin relación ni nombre igual, queda vacía", "Varios", undefined, null],
    ])("%s", async (_, rubro, categoria, esperada) => {
      conRubro(rubro, categoria);
      conEntradas([], [entrada()]);
      await correr();
      expect(creado()).toMatchObject({ CategoriaId: esperada });
      expect(vi.mocked(prisma.categoriaMarketplace.findMany).mock.calls[0][0]!.where).toEqual({
        EstaEliminado: false,
      });
    });
  });

  describe("foto", () => {
    it("se suma solo si sigue vacía y sin revisar, con un nombre que no delata al comercio", async () => {
      conEntradas([entrada()]);
      await correr(FOTO);
      const [archivo] = bucket.upload.mock.calls[0];
      expect(archivo).toMatch(/^4006381333931-\d+-[0-9a-f]{8}\.webp$/);
      expect(prisma.articuloBase.updateMany).toHaveBeenCalledWith({
        where: { Id: 50n, Estado: "SIN_REVISAR", ImageUrl: null },
        data: { ImageUrl: `https://x/articulos-cache/${archivo}` },
      });
      expect(bucket.remove).not.toHaveBeenCalled();
    });

    it("si ya tiene, no sube nada", async () => {
      conEntradas([entrada({ ImageUrl: "https://x/otra.webp" })]);
      await correr(FOTO);
      expect(bucket.upload).not.toHaveBeenCalled();
    });

    it("si otro comercio llegó antes, o falla la base, borra el archivo recién subido", async () => {
      conEntradas([entrada()], [entrada()]);
      vi.mocked(prisma.articuloBase.updateMany).mockResolvedValueOnce({ count: 0 });
      await correr(FOTO);
      expect(bucket.remove).toHaveBeenCalledWith([bucket.upload.mock.calls[0][0]]);

      vi.mocked(prisma.articuloBase.updateMany).mockRejectedValueOnce(new Error("sin base"));
      await expect(correr(FOTO)).rejects.toThrow("sin base");
      expect(bucket.remove).toHaveBeenLastCalledWith([bucket.upload.mock.calls[1][0]]);
    });
  });
});

describe("edicionAporta", () => {
  it.each([
    ["trae la descripción", { Descripcion: "Oreo" }, false, false, true],
    ["trae la marca", { MarcaId: 1 }, false, false, true],
    ["solo una foto nueva", {}, false, true, true],
    ["solo precio y stock", { PrecioCosto: 1, Stock: 2 }, false, false, false],
    ["desactiva", { EstaEliminado: true, Descripcion: "Oreo" }, false, false, false],
    ["reactiva", { EstaEliminado: false, Descripcion: "Oreo" }, true, false, false],
    ["edita uno desactivado", { Descripcion: "Oreo" }, true, true, false],
  ])("%s: %#", (_, cambios, estaba, foto, esperado) => {
    expect(edicionAporta(cambios, estaba, foto)).toBe(esperado);
  });
});

describe("programarAporte: nunca hace fallar el guardado (R4)", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  const aporte = { tenantId: 1, usuarioId: 7, articuloId: 10n };

  it("corre después de responder y un error queda registrado", async () => {
    vi.mocked(prisma.articulo.findFirst).mockRejectedValue(new Error("sin base"));
    programarAporte(aporte);
    expect(prisma.articulo.findFirst).not.toHaveBeenCalled();
    const tarea = vi.mocked(after).mock.calls[0][0] as () => Promise<void>;
    await expect(tarea()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("si no se puede agendar, tampoco lanza", () => {
    vi.mocked(after).mockImplementation(() => {
      throw new Error("fuera de un pedido");
    });
    expect(() => programarAporte(aporte)).not.toThrow();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
