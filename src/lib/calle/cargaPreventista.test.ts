import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const fn = vi.fn;
  const tx = {
    $queryRaw: fn(), $executeRaw: fn(),
    perfilProveedor: { findUnique: fn(), findUniqueOrThrow: fn(), update: fn() },
    usuario: { count: fn() },
    articulo: { findMany: fn() },
    cargaPreventista: { create: fn(), findFirst: fn(), findMany: fn(), update: fn(), count: fn() },
    cargaPreventistaRenglon: { upsert: fn(), update: fn(), findMany: fn() },
  };
  return { tx, sacar: fn(), liberar: fn(), baja: fn(), unaSolaVez: fn() };
});
vi.mock("@/DB/prisma", () => ({ default: { ...m.tx, $transaction: (f: (tx: unknown) => unknown) => f(m.tx) } }));
vi.mock("@/lib/stock/enCalle", () => ({ sacarALaCalle: m.sacar, liberarDeLaCalle: m.liberar }));
vi.mock("@/lib/stock/bajas", () => ({ registrarBaja: m.baja }));
vi.mock("./operacion", () => ({ unaSolaVez: m.unaSolaVez }));

import { salidaCargaSchema, vueltaCargaSchema } from "@/lib/validations/preventa.schema";
import { exigirSinCargasAbiertas, miCarga, registrarSalida, registrarVuelta } from "./cargaPreventista";
import { loQueLleva } from "./loQueLleva";

const { tx } = m;
const OFICINA = { tenantId: 7n, usuarioId: 90n, sucursalId: 2n };
const JUAN = { Id: 40n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } } };
const articulo = (Id: number, Descripcion: string, extra: object = {}) => ({
  Id: BigInt(Id), Descripcion, TipoVenta: "UNIDAD", DescuentaStock: true, EsCombo: false, ...extra,
});
const salida = (cantidad = 20) =>
  salidaCargaSchema.parse({ clave: "clave-1234", preventistaUsuarioId: 40, renglones: [{ articuloId: 1, cantidad }] });
const vuelta = (cantidadVuelta: number, extra: object = {}) =>
  vueltaCargaSchema.parse({ id: 3, accion: "VUELTA", renglones: [{ articuloId: 1, cantidadVuelta }], ...extra });
const renglon = (salio: number, entregada: number, extra: object = {}) => ({
  Id: 30n, ArticuloId: 1n, CantidadSalida: String(salio), CantidadEntregada: String(entregada),
  Articulo: { Descripcion: "Gaseosa", PrecioCosto: "1200.50" }, ...extra,
});
const carga = (extra: object = {}) =>
  tx.cargaPreventista.findFirst.mockResolvedValue({
    Numero: 5, Estado: "ABIERTA", SucursalId: 2n, PreventistaUsuarioId: 40n, Sucursal: { Nombre: "Central" },
    Renglones: [renglon(20, 2)], ...extra,
  });

beforeEach(() => {
  vi.resetAllMocks();
  m.unaSolaVez.mockImplementation(async (_t, _c, _e, hacer: () => unknown) => ({ respuesta: await hacer(), repetida: false }));
  tx.$queryRaw.mockResolvedValue([]);
  tx.perfilProveedor.findUniqueOrThrow.mockResolvedValue({
    EntregaEnCalle: true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" },
  });
  tx.perfilProveedor.update.mockResolvedValue({ UltimoNumeroCargaPreventista: 5 });
  tx.usuario.count.mockResolvedValue(1);
  tx.articulo.findMany.mockResolvedValue([articulo(1, "Gaseosa")]);
  tx.cargaPreventista.create.mockResolvedValue({ Id: 3n });
  m.sacar.mockResolvedValue([]);
  m.baja.mockResolvedValue({ Id: 77n });
});

describe("registrarSalida (D16)", () => {
  it("abre la carga con su número y saca la mercadería del disponible del depósito", async () => {
    expect(await registrarSalida(OFICINA, salida())).toEqual({ id: 3, numero: 5, sumada: false, repetida: false });
    expect(m.sacar.mock.calls[0][1]).toEqual({ tenantId: 7n, sucursalId: 2n, renglones: [{ articuloId: 1, cantidad: 20 }] });
    expect(tx.cargaPreventista.create.mock.calls[0][0].data).toEqual({
      TenantId: 7n, Numero: 5, PreventistaUsuarioId: 40n, SucursalId: 2n, UsuarioSalidaId: 90n,
    });
  });

  it("con una carga abierta, suma a la misma", async () => {
    tx.$queryRaw.mockImplementation(async (s: unknown) =>
      String((s as string[]).join?.("")).includes('"CargaPreventista"') ? [{ Id: 9n, Numero: 4, SucursalId: 2n }] : [],
    );
    expect(await registrarSalida(OFICINA, salida())).toMatchObject({ id: 9, numero: 4, sumada: true });
    expect(tx.cargaPreventista.create).not.toHaveBeenCalled();
    expect(tx.cargaPreventistaRenglon.upsert.mock.calls[0][0].update).toEqual({ CantidadSalida: { increment: 20 } });
  });

  it("si no alcanza lo disponible: 400 con lo que hay y no guarda nada", async () => {
    m.sacar.mockResolvedValue([{ articuloId: 1, pedido: 25, disponible: 20 }]);
    await expect(registrarSalida(OFICINA, salida(25))).rejects.toMatchObject({
      statusCode: 400, message: "Hay 20 disponibles de Gaseosa",
    });
    expect(tx.cargaPreventista.create).not.toHaveBeenCalled();
    expect(tx.cargaPreventistaRenglon.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ["un combo", { EsCombo: true }, "solo artículos por unidad"],
    ["algo que se pesa", { TipoVenta: "PESO" }, "solo artículos por unidad"],
    ["algo sin control de stock", { DescuentaStock: false }, "no controla stock"],
  ])("rechaza %s", async (_n, extra, texto) => {
    tx.articulo.findMany.mockResolvedValue([articulo(1, "Gaseosa", extra)]);
    await expect(registrarSalida(OFICINA, salida())).rejects.toMatchObject({ message: expect.stringContaining(texto) });
    expect(m.sacar).not.toHaveBeenCalled();
  });

  it("rechaza con la entrega apagada, desde otra sucursal o a quien no es preventista", async () => {
    await expect(registrarSalida({ ...OFICINA, sucursalId: 8n }, salida())).rejects.toMatchObject({
      message: "Las cargas se registran desde Central. Cambiá de sucursal",
    });
    tx.usuario.count.mockResolvedValue(0);
    await expect(registrarSalida(OFICINA, salida())).rejects.toMatchObject({ statusCode: 400 });
    tx.perfilProveedor.findUniqueOrThrow.mockResolvedValue({ EntregaEnCalle: false });
    await expect(registrarSalida(OFICINA, salida())).rejects.toMatchObject({ statusCode: 400 });
    expect(m.sacar).not.toHaveBeenCalled();
  });
});

describe("salida de un vendedor con autoventa (SPEC-CALLE-004 D3)", () => {
  const permisosPedidos = () => JSON.stringify(tx.usuario.count.mock.calls[0][0].where, (_k, v) => (typeof v === "bigint" ? Number(v) : v));
  const conPerfil = (EntregaEnCalle: boolean, Autoventa: boolean) =>
    tx.perfilProveedor.findUniqueOrThrow.mockResolvedValue({
      EntregaEnCalle, Autoventa, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" },
    });

  it("solo autoventa: le sale al vendedor, no a un preventista sin ese permiso", async () => {
    conPerfil(false, true);
    expect(await registrarSalida(OFICINA, salida())).toMatchObject({ id: 3 });
    expect(permisosPedidos()).toContain("calle_autoventa:set");
    expect(permisosPedidos()).not.toContain("calle_preventa");
    tx.usuario.count.mockResolvedValue(0);
    await expect(registrarSalida(OFICINA, salida())).rejects.toMatchObject({ statusCode: 400 });
  });

  it("con las dos, a cualquiera; sin autoventa, solo al preventista", async () => {
    conPerfil(true, true);
    await registrarSalida(OFICINA, salida());
    expect(permisosPedidos()).toMatch(/calle_autoventa:set.*calle_preventa:get/);
    tx.usuario.count.mockClear();
    conPerfil(true, false);
    await registrarSalida(OFICINA, salida());
    expect(permisosPedidos()).not.toContain("calle_autoventa");
  });
});

describe("registrarVuelta (D17)", () => {
  it("17 de 18 esperadas: libera todo, da de baja 1 a nombre del preventista con su costo y cierra", async () => {
    carga();
    expect(await registrarVuelta(OFICINA, vuelta(17))).toEqual({
      id: 3, numero: 5, faltantes: [{ descripcion: "Gaseosa", cantidad: 1 }], costoFaltantes: 1200.5,
    });
    expect(m.liberar.mock.calls[0][1].renglones).toEqual([{ articuloId: 1n, cantidad: 18 }]);
    expect(m.baja).toHaveBeenCalledTimes(1);
    expect(m.baja.mock.calls[0][1]).toMatchObject({
      cantidad: 1, motivo: "Faltante en calle", usuarioId: 90n, responsableUsuarioId: 40n, sucursalId: 2n,
    });
    expect(tx.cargaPreventistaRenglon.update.mock.calls[0][0].data).toEqual({
      CantidadVuelta: 17, CantidadFaltante: 1, CostoUnitario: 1200.5, BajaArticuloId: 77n,
    });
    expect(tx.cargaPreventista.update.mock.calls[0][0].data).toMatchObject({ Estado: "CERRADA", UsuarioVueltaId: 90n });
  });

  it("si vuelve de más pide confirmarlo; confirmado, no mueve stock por lo de más y queda anotado", async () => {
    carga();
    await expect(registrarVuelta(OFICINA, vuelta(20))).rejects.toMatchObject({
      statusCode: 409, details: { motivo: "VUELVE_DE_MAS" },
    });
    expect(m.liberar).not.toHaveBeenCalled();

    await registrarVuelta(OFICINA, vuelta(20, { confirmarDeMas: true, observacion: "Revisado" }));
    expect(m.liberar.mock.calls[0][1].renglones).toEqual([{ articuloId: 1n, cantidad: 18 }]);
    expect(m.baja).not.toHaveBeenCalled();
    expect(tx.cargaPreventista.update.mock.calls[0][0].data.Observacion).toBe("Revisado. Volvió de más: 2 de Gaseosa");
  });

  it("hay que contar todo lo que tenía pendiente, y nada que no haya salido", async () => {
    carga({ Renglones: [renglon(20, 2), renglon(5, 0, { ArticuloId: 2n, Articulo: { Descripcion: "Yerba", PrecioCosto: null } })] });
    await expect(registrarVuelta(OFICINA, vuelta(18))).rejects.toMatchObject({ message: "Falta contar Yerba" });
    carga({ Renglones: [renglon(5, 0, { ArticuloId: 2n })] });
    await expect(registrarVuelta(OFICINA, vuelta(18))).rejects.toMatchObject({ statusCode: 400 });
    // Lo que entregó entero no hace falta contarlo
    carga({ Renglones: [renglon(20, 2), renglon(5, 5, { ArticuloId: 2n })] });
    await expect(registrarVuelta(OFICINA, vuelta(18))).resolves.toMatchObject({ faltantes: [] });
  });

  it("una carga cerrada, 409; de otro comercio, 404", async () => {
    carga({ Estado: "CERRADA" });
    await expect(registrarVuelta(OFICINA, vuelta(18))).rejects.toMatchObject({ statusCode: 409 });
    tx.cargaPreventista.findFirst.mockResolvedValue(null);
    await expect(registrarVuelta(OFICINA, vuelta(18))).rejects.toMatchObject({ statusCode: 404 });
    expect(m.liberar).not.toHaveBeenCalled();
  });
});

describe("consultas", () => {
  it("mi carga dice lo que queda y no trae costos", async () => {
    tx.perfilProveedor.findUnique.mockResolvedValue({ EntregaEnCalle: true, Autoventa: true });
    tx.cargaPreventista.findFirst.mockResolvedValue({
      Id: 3n, Numero: 5, FechaSalida: new Date(0),
      Renglones: [{ ...renglon(20, 12), CostoUnitario: "9", Articulo: { Codigo: 1, Descripcion: "Gaseosa", Foto: null } }],
    });
    const r = await miCarga({ tenantId: 7n, usuarioId: 40n });
    expect(r).toMatchObject({ entregaEnCalle: true, autoventa: true });
    expect(r.carga?.renglones[0]).toEqual({
      articuloId: 1, codigo: 1, descripcion: "Gaseosa", foto: null, salio: 20, entregado: 12, queda: 8,
    });
  });

  it("lo que lleva: solo su carga abierta", async () => {
    tx.cargaPreventistaRenglon.findMany.mockResolvedValue([renglon(20, 12)]);
    expect(await loQueLleva(tx as never, { tenantId: 7, usuarioId: 40, articuloIds: [1] })).toEqual(new Map([[1, 8]]));
    expect(tx.cargaPreventistaRenglon.findMany.mock.calls[0][0].where.Carga).toEqual({
      TenantId: 7n, PreventistaUsuarioId: 40n, Estado: "ABIERTA",
    });
  });

  it("con cargas abiertas dice de quién son", async () => {
    tx.cargaPreventista.findMany.mockResolvedValue([{ Preventista: JUAN }]);
    await expect(exigirSinCargasAbiertas(tx as never, 7n)).rejects.toMatchObject({
      statusCode: 400, message: "Juan Pérez tiene una carga abierta: registrá la vuelta",
    });
    tx.cargaPreventista.findMany.mockResolvedValue([]);
    await expect(exigirSinCargasAbiertas(tx as never, 7n)).resolves.toBeUndefined();
  });
});
