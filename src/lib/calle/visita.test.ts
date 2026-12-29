/** Visitas, foto, distancia y ubicación del cliente (SPEC-CALLE-002 D5, D6, R4, R6). */
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, bucket, auth } = vi.hoisted(() => ({
  auth: vi.fn(),
  db: {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    perfilProveedor: { findUnique: vi.fn() },
    usuarioSucursal: { findMany: vi.fn() },
    carteraCliente: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
    visita: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
  bucket: { upload: vi.fn(), remove: vi.fn(), createSignedUrls: vi.fn() },
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: auth }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: () => bucket } }),
}));

import { PUT } from "@/app/api/calle/clientes/[id]/ubicacion/route";
import { POST } from "@/app/api/calle/visitas/route";
import type { ContextoCalle } from "./contexto";
import { distanciaAlCliente, estaLejos, metrosEntre, textoDistancia } from "./distancia";
import { linksDeFotos } from "./foto";
import { marcarVisitaConPedido } from "./visita";

const URL_ = "http://localhost/api/calle/visitas";
const json = (datos: unknown) => POST(new NextRequest(URL_, { method: "POST", body: JSON.stringify(datos) }));
const conFoto = (datos: unknown, foto: Blob, nombre = "f.jpg") => {
  const form = new FormData();
  form.set("datos", JSON.stringify(datos));
  form.set("foto", foto, nombre);
  return POST(new NextRequest(URL_, { method: "POST", body: form }));
};
const ubicar = (body: unknown) =>
  PUT(new NextRequest(URL_, { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "20" }) });
/** Unos 1,2 km al norte del cliente. */
const LEJOS = { latitud: -26.8193, longitud: -65.2, precision: 20 };
const creada = () => db.visita.create.mock.calls[0][0].data;
const editada = () => db.visita.update.mock.calls[0][0].data;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-29T01:00:00Z"), toFake: ["Date"] }); // lunes 28, 22 h en Argentina
  auth.mockResolvedValue({ tenantId: 5, usuarioId: 9, isAdministrador: false, isSuperAdmin: false, permissions: [] });
  db.perfilProveedor.findUnique.mockResolvedValue({
    ModuloPreventaActivo: true, DepositoPedidosId: 3n, DepositoPedidos: { Nombre: "Casa Central" },
  });
  db.usuarioSucursal.findMany.mockResolvedValue([{ SucursalId: 3n }]);
  db.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(db));
  db.carteraCliente.findFirst.mockResolvedValue({ PersonaClienteId: 20n });
  db.carteraCliente.findUniqueOrThrow.mockResolvedValue({
    DiasVisita: [1], FrecuenciaSemanas: 1, FechaReferencia: new Date("2026-12-07T00:00:00Z"), Latitud: "-26.830000", Longitud: "-65.200000",
  });
  db.visita.findUnique.mockResolvedValue(null);
  const devolver = async ({ data }: { data: Record<string, unknown> }) => ({
    Id: 1n, Resultado: data.Resultado ?? "CON_PEDIDO", DistanciaMetros: data.DistanciaMetros ?? null,
  });
  db.visita.create.mockImplementation(devolver);
  db.visita.update.mockImplementation(devolver);
  db.carteraCliente.updateMany.mockResolvedValue({ count: 1 });
  bucket.upload.mockResolvedValue({ error: null });
  bucket.remove.mockResolvedValue({ error: null });
});
afterEach(() => vi.useRealTimers());

describe("distancia (D6)", () => {
  it("mide en metros y avisa solo a más de 300", () => {
    expect(metrosEntre({ latitud: -26.83, longitud: -65.2 }, LEJOS)).toBeGreaterThan(1150);
    expect(metrosEntre({ latitud: -26.83, longitud: -65.2 }, LEJOS)).toBeLessThan(1230);
    expect([estaLejos(300), estaLejos(301), estaLejos(null)]).toEqual([false, true, false]);
    expect([textoDistancia(450), textoDistancia(1190)]).toEqual(["450 m", "1,2 km"]);
  });

  it("sin ubicación o con un GPS impreciso, no hay distancia", () => {
    const cliente = { latitud: -26.83, longitud: -65.2 };
    expect(distanciaAlCliente(null, cliente)).toBeNull();
    expect(distanciaAlCliente(LEJOS, null)).toBeNull();
    expect(distanciaAlCliente({ ...LEJOS, precision: 301 }, cliente)).toBeNull();
  });
});

describe("POST visitas", () => {
  it("la crea con el día de Argentina, aunque en UTC ya sea mañana", async () => {
    expect((await json({ clienteId: 20, resultado: "CERRADO" })).status).toBe(200);
    expect(creada()).toMatchObject({
      TenantId: 5n, PersonaClienteId: 20n, PreventistaUsuarioId: 9n, Resultado: "CERRADO", FueraDeRuta: false,
      Fecha: new Date("2026-12-28T00:00:00.000Z"),
    });
    expect(creada()).not.toHaveProperty("Latitud");
  });

  it("registrar otra vez el mismo día la actualiza", async () => {
    db.visita.findUnique.mockResolvedValue({ Id: 1n, Resultado: "CERRADO", FotoPath: null });
    await json({ clienteId: 20, resultado: "SIN_PEDIDO", motivo: "PRECIO", notas: "  caro " });
    expect(db.visita.create).not.toHaveBeenCalled();
    expect(editada()).toEqual({ Resultado: "SIN_PEDIDO", MotivoSinPedido: "PRECIO", Notas: "caro" });
  });

  it("si hoy no le tocaba, queda fuera de ruta", async () => {
    db.carteraCliente.findUniqueOrThrow.mockResolvedValue({
      DiasVisita: [4], FrecuenciaSemanas: 1, FechaReferencia: new Date("2026-12-07T00:00:00Z"), Latitud: null, Longitud: null,
    });
    await json({ clienteId: 20, resultado: "CERRADO", ubicacion: LEJOS });
    expect(creada()).toMatchObject({ FueraDeRuta: true, Latitud: LEJOS.latitud, DistanciaMetros: null });
  });

  it("lejos del cliente se guarda igual y lo avisa; la distancia la calcula el servidor", async () => {
    const r = await (await json({ clienteId: 20, resultado: "CERRADO", ubicacion: LEJOS })).json();
    expect(r).toMatchObject({ resultado: "CERRADO", lejos: true });
    expect(creada().DistanciaMetros).toBe(r.distanciaMetros);
    expect((await json({ clienteId: 20, resultado: "CERRADO", distanciaMetros: 1 })).status).toBe(400);
  });

  it("CON_PEDIDO no se elige a mano, y otro resultado no lo pisa aunque cambien las notas", async () => {
    expect((await json({ clienteId: 20, resultado: "CON_PEDIDO" })).status).toBe(400);
    db.visita.findUnique.mockResolvedValue({ Id: 1n, Resultado: "CON_PEDIDO", FotoPath: null });
    await json({ clienteId: 20, resultado: "CERRADO", notas: "volver" });
    expect(editada()).toEqual({ Notas: "volver" });
  });

  it.each([
    ["sin pedido y sin motivo", { resultado: "SIN_PEDIDO" }],
    ["motivo en una visita cerrada", { resultado: "CERRADO", motivo: "PRECIO" }],
    ["la primera sin resultado", { notas: "hola" }],
    ["un comercio en el cuerpo", { resultado: "CERRADO", tenantId: 8 }],
  ])("400: %s", async (_, datos) => {
    expect((await json({ clienteId: 20, ...datos })).status).toBe(400);
    expect(db.visita.create).not.toHaveBeenCalled();
  });

  it("404 con un cliente de otro preventista, sin subir la foto", async () => {
    db.carteraCliente.findFirst.mockResolvedValue(null);
    expect((await conFoto({ clienteId: 20, resultado: "CERRADO" }, new Blob(["x"], { type: "image/png" }))).status).toBe(404);
    expect(bucket.upload).not.toHaveBeenCalled();
  });
});

describe("foto (D5)", () => {
  const imagen = async () =>
    new Blob([new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer())], { type: "image/png" });

  it("se guarda en la carpeta del comercio y borra la anterior", async () => {
    db.visita.findUnique.mockResolvedValue({ Id: 1n, Resultado: "CERRADO", FotoPath: "5/vieja.webp" });
    expect((await conFoto({ clienteId: 20 }, await imagen())).status).toBe(200);
    const path = bucket.upload.mock.calls[0][0];
    expect(path).toMatch(/^5\/[\w-]+\.webp$/);
    expect(editada()).toEqual({ FotoPath: path });
    expect(bucket.remove).toHaveBeenCalledWith(["5/vieja.webp"]);
  });

  it("un archivo que dice ser imagen y no lo es: 400", async () => {
    expect((await conFoto({ clienteId: 20, resultado: "CERRADO" }, new Blob(["hola"], { type: "image/png" }))).status).toBe(400);
    expect((await conFoto({ clienteId: 20, resultado: "CERRADO" }, new Blob(["hola"], { type: "text/html" }))).status).toBe(400);
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  it("si la visita no se guarda, no queda la foto suelta", async () => {
    db.visita.create.mockRejectedValue(new Error("base"));
    expect((await conFoto({ clienteId: 20, resultado: "CERRADO" }, await imagen())).status).toBe(500);
    expect(bucket.remove).toHaveBeenCalledWith([bucket.upload.mock.calls[0][0]]);
  });

  it("los links son solo de fotos del comercio, y si falla el almacenamiento no rompe", async () => {
    bucket.createSignedUrls.mockResolvedValue({ data: [{ path: "5/a.webp", signedUrl: "https://firmado" }], error: null });
    expect(await linksDeFotos(5n, ["5/a.webp", "55/b.webp", "6/c.webp"])).toEqual(new Map([["5/a.webp", "https://firmado"]]));
    expect(bucket.createSignedUrls.mock.calls[0][0]).toEqual(["5/a.webp"]);
    bucket.createSignedUrls.mockResolvedValue({ data: null, error: new Error("x") });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await linksDeFotos(5n, ["5/a.webp"])).toEqual(new Map());
  });
});

describe("marcarVisitaConPedido (D5)", () => {
  const ctx = { tenantId: 5n, usuarioId: 9n } as ContextoCalle;
  it("crea la visita, o pasa la de hoy a CON_PEDIDO sin tocar notas ni foto", async () => {
    await marcarVisitaConPedido(db as never, ctx, { clienteId: 20n, pedidoId: 70n });
    expect(creada()).toMatchObject({ Resultado: "CON_PEDIDO", PedidoId: 70n, FueraDeRuta: false });
    db.visita.findUnique.mockResolvedValue({ Id: 1n, Resultado: "SIN_PEDIDO", FotoPath: "5/a.webp" });
    await marcarVisitaConPedido(db as never, ctx, { clienteId: 20n, pedidoId: 71n });
    expect(editada()).toEqual({ Resultado: "CON_PEDIDO", MotivoSinPedido: null, PedidoId: 71n });
  });
});

describe("PUT ubicación (D4)", () => {
  const punto = { latitud: -26.83, longitud: -65.2, precision: 15 };
  it("sin una anterior la guarda; con una, 409 hasta que confirme", async () => {
    expect((await ubicar(punto)).status).toBe(200);
    expect(db.carteraCliente.updateMany.mock.calls[0][0].where).toMatchObject({ PreventistaUsuarioId: 9n, Latitud: null });
    db.carteraCliente.updateMany.mockResolvedValue({ count: 0 });
    const r = await ubicar(punto);
    expect(r.status).toBe(409);
    expect(JSON.stringify(await r.json())).toContain("YA_TIENE_UBICACION");
    db.carteraCliente.updateMany.mockResolvedValue({ count: 1 });
    expect((await ubicar({ ...punto, reemplazar: true })).status).toBe(200);
    expect(db.carteraCliente.updateMany.mock.lastCall![0].where).not.toHaveProperty("Latitud");
  });

  it("no guarda una ubicación imprecisa ni imposible, ni la de un cliente ajeno", async () => {
    expect((await ubicar({ ...punto, precision: 900 })).status).toBe(400);
    expect((await ubicar({ ...punto, latitud: 200 })).status).toBe(400);
    db.carteraCliente.findFirst.mockResolvedValue(null);
    expect((await ubicar(punto)).status).toBe(404);
    expect(db.carteraCliente.updateMany).not.toHaveBeenCalled();
  });
});
