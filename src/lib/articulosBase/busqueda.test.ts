import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { buscarPorCodigo, buscarPorTexto, condicionTexto } from "./busqueda";

vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: { findMany: vi.fn() },
    articuloBase: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

const CODIGO = "4006381333931";
const UPC = "036000291452";
const fila = (extra: object = {}) => ({
  Id: 1n,
  CodigoBarra: CODIGO,
  Descripcion: "Galletitas Oreo",
  Marca: "Oreo",
  Contenido: "118 g",
  IvaPorcentaje: "21",
  TipoVenta: "UNIDAD",
  UnidadMedida: "Un",
  ImageUrl: "https://x/a.webp",
  Estado: "SIN_REVISAR",
  Categoria: { Id: 3n, Nombre: "Golosinas y kiosco", EstaEliminado: false },
  // Aunque la base los devolviera, no pueden salir
  CreadoPorTenantId: 9n,
  CreadoPorUserId: 8n,
  Fuente: "USUARIO",
  ...extra,
});
const conFilas = (...f: object[]) => {
  vi.mocked(prisma.articuloBase.findMany).mockResolvedValue(f as never);
  vi.mocked(prisma.$queryRaw).mockResolvedValue(f.map((x) => ({ Id: (x as { Id: bigint }).Id })));
};
const conPropios = (...a: object[]) => vi.mocked(prisma.articulo.findMany).mockResolvedValue(a as never);

beforeEach(() => {
  vi.resetAllMocks();
  conPropios();
  conFilas(fila());
});

describe("lista cerrada de campos (R1, R2)", () => {
  const CLAVES = [
    "ArticuloPropio", "Categoria", "CodigoBarra", "Contenido", "Descripcion", "ImageUrl",
    "IvaPorcentaje", "Marca", "Revisado", "TipoVenta", "UnidadMedida",
  ];

  it("por código y por texto devuelven exactamente esos campos", async () => {
    const porCodigo = (await buscarPorCodigo(1, CODIGO)).data[0];
    const porTexto = (await buscarPorTexto(1, "oreo"))[0];
    expect(Object.keys(porCodigo).sort()).toEqual(CLAVES);
    expect(porTexto).toEqual(porCodigo);
    expect(porCodigo).toMatchObject({ Categoria: { Id: 3, Nombre: "Golosinas y kiosco" }, IvaPorcentaje: 21, Revisado: false });
    expect(Object.keys(porCodigo.Categoria!)).toEqual(["Id", "Nombre"]);
  });

  it("tampoco le pide a la base quién la cargó", async () => {
    await buscarPorCodigo(1, CODIGO);
    const { select } = vi.mocked(prisma.articuloBase.findMany).mock.calls[0][0]!;
    expect(Object.keys(select!).filter((k) => /Creado|Revisado|Fuente/.test(k))).toEqual([]);
  });
});

describe("buscarPorCodigo", () => {
  it("encuentra una entrada vieja de 12 dígitos al escanear la de 13", async () => {
    conFilas(fila({ CodigoBarra: UPC, Estado: "REVISADO" }));
    const { data } = await buscarPorCodigo(1, `0${UPC}`);
    expect(data[0]).toMatchObject({ CodigoBarra: `0${UPC}`, Revisado: true });
  });

  it("si cualquiera de sus formas está oculta, no se ofrece", async () => {
    conFilas(fila({ CodigoBarra: `0${UPC}` }), fila({ Id: 2n, CodigoBarra: UPC, Estado: "OCULTO" }));
    expect((await buscarPorCodigo(1, UPC)).data).toEqual([]);
  });

  it("un código que no entra a la base no la consulta, pero avisa si el comercio ya lo tiene", async () => {
    conPropios({ Id: 5n, CodigoBarra: "2000001005004", Descripcion: "Queso", EsCombo: false });
    expect(await buscarPorCodigo(1, "2000001005004")).toEqual({
      data: [],
      articuloPropio: { Id: 5, Descripcion: "Queso", EsCombo: false },
    });
    expect(prisma.articuloBase.findMany).not.toHaveBeenCalled();
  });

  it("«ya lo tenés» mira los activos del comercio de la sesión, en todas las formas", async () => {
    conFilas(fila({ CodigoBarra: `0${UPC}` }));
    conPropios({ Id: 5n, CodigoBarra: UPC, Descripcion: "Mío", EsCombo: false });
    const r = await buscarPorCodigo(7, `0${UPC}`);
    expect(r.data[0].ArticuloPropio).toEqual({ Id: 5, Descripcion: "Mío", EsCombo: false });
    expect(vi.mocked(prisma.articulo.findMany).mock.calls[0][0]!.where).toEqual({
      TenantId: 7n,
      EstaEliminado: false,
      CodigoBarra: { in: [`0${UPC}`, UPC, `00${UPC}`] },
    });
  });

  it("una categoría deshabilitada no se propone", async () => {
    conFilas(fila({ Categoria: { Id: 3n, Nombre: "Vieja", EstaEliminado: true } }));
    expect((await buscarPorCodigo(1, CODIGO)).data[0].Categoria).toBeNull();
  });
});

describe("buscarPorTexto", () => {
  it("respeta el orden de la base, descarta códigos inválidos y une las dos formas de uno", async () => {
    const filas = [
      fila({ Id: 1n, CodigoBarra: "4006381333932" }),
      fila({ Id: 2n, CodigoBarra: UPC, Descripcion: "primera" }),
      fila({ Id: 3n, CodigoBarra: `0${UPC}`, Descripcion: "repetida" }),
      fila({ Id: 4n }),
    ];
    conFilas(...filas);
    vi.mocked(prisma.articuloBase.findMany).mockResolvedValue([...filas].reverse() as never);
    const r = await buscarPorTexto(1, "oreo");
    expect(r.map((x) => [x.CodigoBarra, x.Descripcion])).toEqual([
      [`0${UPC}`, "primera"],
      [CODIGO, "Galletitas Oreo"],
    ]);
  });

  it("cada palabra se busca por separado, normalizada y como parámetro", () => {
    const { sql, values } = condicionTexto(["cafe", "100%_'"]);
    expect(sql.match(/strpos/g)).toHaveLength(2);
    expect(sql).toContain(" AND ");
    expect(values).toEqual(expect.arrayContaining(["cafe", "100%_'"]));
  });

  it("la consulta va entera en un solo Prisma.sql, sin fragmentos sueltos como datos", async () => {
    await buscarPorTexto(1, "oreo");
    const [consulta] = vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown as [{ sql: string; values: unknown[] }];
    expect(consulta.sql).toContain("strpos");
    expect(consulta.values.every((v) => ["string", "number"].includes(typeof v))).toBe(true);
  });

  it("sin coincidencias no hace más consultas", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
    expect(await buscarPorTexto(1, "nada")).toEqual([]);
    expect(prisma.articuloBase.findMany).not.toHaveBeenCalled();
    expect(prisma.articulo.findMany).not.toHaveBeenCalled();
  });
});
