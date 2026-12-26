/** Panel del superadmin sobre la base común (SPEC-ART-001 T7). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { DELETE, GET, PATCH, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/utils/imageOptimizer", () => ({ optimizeImageToWebp: vi.fn(async (b: Buffer) => ({ buffer: b })) }));
// Solo estos modelos: si el panel tocara `articulo`, el test fallaría
vi.mock("@/DB/prisma", () => ({
  default: {
    articuloBase: {
      findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn(),
      create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(),
    },
    categoriaMarketplace: { findFirst: vi.fn() },
    iva: { findFirst: vi.fn() },
    tenant: { findMany: vi.fn() },
    usuario: { findMany: vi.fn() },
  },
}));
const bucket = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), getPublicUrl: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: () => bucket } }),
}));

const CODIGO = "4006381333931";
const UPC = "012345678905";
const VIEJA = "https://x/storage/articulos-cache/vieja.webp";
const base = vi.mocked(prisma.articuloBase);
const fila = (extra: object = {}) => ({
  Id: 1n, CodigoBarra: CODIGO, Descripcion: "Oreo", Marca: "Oreo", Contenido: null, CategoriaId: 3n,
  IvaPorcentaje: "21", TipoVenta: "UNIDAD", UnidadMedida: "Un", ImageUrl: VIEJA, Estado: "SIN_REVISAR",
  Fuente: "USUARIO", CreadoPorTenantId: 9n, CreadoPorUserId: 8n, FechaCreacion: new Date(0),
  RevisadoEn: null, RevisadoPorUserId: null, Categoria: { Id: 3n, Nombre: "Golosinas", EstaEliminado: false },
  ...extra,
});
const URL_API = "http://x/api/admin/articulos-base";
const pedir = (metodo: string, body?: unknown, query = "") =>
  new NextRequest(URL_API + query, { method: metodo, ...(body ? { body: JSON.stringify(body) } : {}) });
const patch = (body: unknown) => PATCH(pedir("PATCH", body));
const mensaje = async (res: Response) => JSON.stringify(await res.json());

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true, usuarioId: 77, tenantId: 1 } as never);
  base.findUnique.mockResolvedValue(fila() as never);
  base.findFirst.mockResolvedValue(null);
  base.findMany.mockResolvedValue([]);
  base.count.mockResolvedValue(0);
  base.create.mockImplementation((({ data }: any) => Promise.resolve(fila(data))) as never);
  base.update.mockImplementation((({ data }: any) => Promise.resolve(fila(data))) as never);
  base.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(prisma.categoriaMarketplace.findFirst).mockResolvedValue({ Id: 3n } as never);
  vi.mocked(prisma.iva.findFirst).mockResolvedValue({ Id: 2n } as never);
  vi.mocked(prisma.tenant.findMany).mockResolvedValue([{ Id: 9n, Nombre: "Kiosco Sol" }] as never);
  vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 8n, Nombre: "caro" }] as never);
  bucket.upload.mockResolvedValue({ error: null });
  bucket.remove.mockResolvedValue({ error: null });
  bucket.getPublicUrl.mockImplementation((a: string) => ({ data: { publicUrl: `https://x/storage/articulos-cache/${a}` } }));
});

it("sin ser superadmin, los cuatro métodos dan 403 y no tocan la base", async () => {
  vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: false, usuarioId: 7 } as never);
  const respuestas = [
    await GET(pedir("GET")), await POST(pedir("POST", { CodigoBarra: CODIGO })),
    await patch({ Id: 1, Marca: "x" }), await DELETE(pedir("DELETE", undefined, "?Id=1")),
  ];
  expect(respuestas.map((r) => r.status)).toEqual([403, 403, 403, 403]);
  for (const metodo of Object.values(base)) expect(metodo).not.toHaveBeenCalled();
});

describe("GET", () => {
  it("cada contador cuenta con la misma condición que usa su filtro", async () => {
    // 1 y 3 no cumplen D7: verificador incorrecto y código de balanza
    base.findMany.mockResolvedValueOnce([
      { Id: 1n, CodigoBarra: "4006381333930" }, { Id: 2n, CodigoBarra: CODIGO }, { Id: 3n, CodigoBarra: "2000001005004" },
    ] as never);
    const { contadores } = await (await GET(pedir("GET"))).json();
    expect(contadores.CODIGO_INVALIDO).toBe(2);
    const contados = base.count.mock.calls.map(([a]) => JSON.stringify(a!.where, (_, v) => (typeof v === "bigint" ? `${v}` : v)));

    for (const filtro of ["SIN_REVISAR", "REVISADO", "OCULTO", "DATOS_FALTANTES", "CODIGO_INVALIDO"]) {
      base.count.mockClear();
      base.findMany.mockResolvedValueOnce([{ Id: 1n, CodigoBarra: "4006381333930" }, { Id: 3n, CodigoBarra: "2000001005004" }] as never);
      await GET(pedir("GET", undefined, `?filtro=${filtro}`));
      const usado = (base.count.mock.calls[0][0]!.where as any).AND[0];
      if (filtro === "CODIGO_INVALIDO") expect(usado).toEqual({ Id: { in: [1n, 3n] } });
      else expect(contados).toContain(JSON.stringify(usado));
    }
  });

  it("primero las que tienen datos faltantes, también al cruzar de página", async () => {
    base.count.mockResolvedValueOnce(5).mockResolvedValueOnce(10);
    const res = await GET(pedir("GET", undefined, "?page=2&limit=4"));
    const [incompletas, completas] = base.findMany.mock.calls.slice(1).map(([a]) => [a!.skip, a!.take]);
    expect(incompletas).toEqual([4, 1]);
    expect(completas).toEqual([0, 3]);
    expect((await res.json()).pagination).toMatchObject({ total: 15, page: 2, totalPages: 4 });
  });

  it("muestra el origen y si el código es válido", async () => {
    base.count.mockResolvedValueOnce(1);
    base.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([fila()] as never);
    const { data } = await (await GET(pedir("GET"))).json();
    expect(data[0]).toMatchObject({ Id: 1, CodigoValido: true, IvaPorcentaje: 21, Origen: { Comercio: "Kiosco Sol", Usuario: "caro" } });
  });

  it("un filtro desconocido da 400", async () => {
    expect((await GET(pedir("GET", undefined, "?filtro=CUALQUIERA"))).status).toBe(400);
  });
});

describe("POST", () => {
  it("guarda el código en su forma única", async () => {
    const res = await POST(pedir("POST", { CodigoBarra: UPC, Descripcion: " Soda " }));
    expect(res.status).toBe(201);
    expect(base.create.mock.calls[0][0].data).toMatchObject({ CodigoBarra: `0${UPC}`, Descripcion: "Soda", CreadoPorUserId: 77n });
    expect(base.create.mock.calls[0][0].data).not.toHaveProperty("Estado");
  });

  it("repetido en cualquiera de sus formas da 409", async () => {
    base.findFirst.mockResolvedValue({ Id: 5n } as never);
    expect((await POST(pedir("POST", { CodigoBarra: `0${UPC}` }))).status).toBe(409);
    expect((base.findFirst.mock.calls[0][0]!.where as any).CodigoBarra.in).toEqual([`0${UPC}`, UPC, `00${UPC}`]);
    expect(base.create).not.toHaveBeenCalled();
  });

  it.each(["4006381333930", "2000001005004", "ABC"])("inválido (%s) da 400", async (CodigoBarra) => {
    expect((await POST(pedir("POST", { CodigoBarra }))).status).toBe(400);
    expect(base.create).not.toHaveBeenCalled();
  });

  it("si no se pudo crear, no queda la foto suelta", async () => {
    base.create.mockRejectedValue(new Error("x"));
    expect((await POST(pedir("POST", { CodigoBarra: CODIGO, Foto: "Rk9UTw==" }))).status).toBe(500);
    expect(bucket.remove).toHaveBeenCalledWith([bucket.upload.mock.calls[0][0]]);
  });
});

describe("PATCH de una", () => {
  it("aprobar guarda quién y cuándo", async () => {
    expect((await patch({ Id: 1, Aprobar: true })).status).toBe(200);
    expect(base.update.mock.calls[0][0].data).toMatchObject({ Estado: "REVISADO", RevisadoPorUserId: 77n, RevisadoEn: expect.any(Date) });
  });

  it.each([
    ["descripción", { Descripcion: "" }], ["IVA", { IvaPorcentaje: null }], ["tipo de venta", { TipoVenta: null }],
  ])("sin %s no se aprueba, ni queda aprobada una que ya lo estaba", async (falta, cambio) => {
    const res = await patch({ Id: 1, Aprobar: true, ...cambio });
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain(falta);
    base.findUnique.mockResolvedValue(fila({ Estado: "REVISADO" }) as never);
    expect((await patch({ Id: 1, ...cambio })).status).toBe(400);
    expect(base.update).not.toHaveBeenCalled();
  });

  it("solo cambia lo que viene", async () => {
    await patch({ Id: 1, Marca: "Terrabusi" });
    expect(base.update.mock.calls[0][0].data).toEqual({ Marca: "Terrabusi", CodigoBarra: CODIGO });
  });

  it("una categoría deshabilitada no se puede asignar, ni un IVA que no existe", async () => {
    vi.mocked(prisma.categoriaMarketplace.findFirst).mockResolvedValue(null);
    expect((await patch({ Id: 1, CategoriaId: 4 })).status).toBe(400);
    expect(vi.mocked(prisma.categoriaMarketplace.findFirst).mock.calls[0][0]!.where).toEqual({ Id: 4n, EstaEliminado: false });
    vi.mocked(prisma.iva.findFirst).mockResolvedValue(null);
    expect((await patch({ Id: 1, IvaPorcentaje: 13 })).status).toBe(400);
    expect(base.update).not.toHaveBeenCalled();
  });

  it("una vieja con código inválido se edita sin cambiarlo", async () => {
    base.findUnique.mockResolvedValue(fila({ CodigoBarra: "123" }) as never);
    expect((await patch({ Id: 1, Marca: "x" })).status).toBe(200);
    expect((await patch({ Id: 1, CodigoBarra: "124" })).status).toBe(400);
  });

  it("reemplazar o quitar la foto borra el archivo anterior; sin tocarla, no", async () => {
    await patch({ Id: 1, Foto: "Rk9UTw==" });
    expect(bucket.remove).toHaveBeenCalledWith(["vieja.webp"]);
    expect((base.update.mock.calls[0][0].data as any).ImageUrl).toContain(bucket.upload.mock.calls[0][0]);
    bucket.remove.mockClear();
    await patch({ Id: 1, Foto: null });
    expect((base.update.mock.calls[1][0].data as any).ImageUrl).toBeNull();
    expect(bucket.remove).toHaveBeenCalledWith(["vieja.webp"]);
    bucket.remove.mockClear();
    await patch({ Id: 1, Marca: "x" });
    expect(bucket.remove).not.toHaveBeenCalled();
  });
});

describe("PATCH en grupo", () => {
  it("aprueba las completas e informa el resto", async () => {
    base.findMany.mockResolvedValue([fila(), fila({ Id: 2n, IvaPorcentaje: null, TipoVenta: null })] as never);
    const res = await (await patch({ Ids: [1, 2], accion: "APROBAR" })).json();
    expect(base.updateMany.mock.calls[0][0]!.where).toMatchObject({ Id: { in: [1n] } });
    expect(base.updateMany.mock.calls[0][0]!.data).toMatchObject({ Estado: "REVISADO", RevisadoPorUserId: 77n });
    expect(res).toMatchObject({ actualizadas: 1, pendientes: [{ Id: 2, motivos: ["falta el IVA", "falta el tipo de venta"] }] });
  });

  it("volver a «Sin revisar» limpia quién y cuándo", async () => {
    await patch({ Ids: [1], accion: "SIN_REVISAR" });
    expect(base.updateMany.mock.calls[0][0]!.data).toEqual({ Estado: "SIN_REVISAR", RevisadoEn: null, RevisadoPorUserId: null });
  });

  it("asignar una categoría deshabilitada, más de 100 o ninguna: 400", async () => {
    vi.mocked(prisma.categoriaMarketplace.findFirst).mockResolvedValue(null);
    const cuerpos = [
      { Ids: [1], accion: "CATEGORIA", CategoriaId: 4 }, { Ids: [1], accion: "CATEGORIA" },
      { Ids: Array.from({ length: 101 }, (_, i) => i + 1), accion: "OCULTAR" }, { Ids: [], accion: "OCULTAR" },
    ];
    for (const c of cuerpos) expect((await patch(c)).status).toBe(400);
    expect(base.updateMany).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("borra la entrada y su foto", async () => {
    expect((await DELETE(pedir("DELETE", undefined, "?Id=1"))).status).toBe(200);
    expect(base.delete).toHaveBeenCalledWith({ where: { Id: 1n } });
    expect(bucket.remove).toHaveBeenCalledWith(["vieja.webp"]);
  });
  it("si ya no existe da 404", async () => {
    base.findUnique.mockResolvedValue(null);
    expect((await DELETE(pedir("DELETE", undefined, "?Id=1"))).status).toBe(404);
  });
});
