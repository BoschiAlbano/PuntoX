/** Entregar en el momento, papeles y deshacer (SPEC-CALLE-002 D9, D14, D15, D18, D19, R9, R10). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const f = () => vi.fn();
  const tx = {
    $queryRaw: f(), $executeRaw: f(),
    perfilProveedor: { findUnique: f(), findFirst: f() },
    pedidoB2B: { findFirst: f(), updateMany: f(), count: f() },
    pedidoB2BEvento: { create: f() },
    detallePedidoB2B: { update: f(), updateMany: f(), findMany: f() },
    comprobante_CuentaCorriente: { findMany: f(), updateMany: f() },
    cargaPreventista: { findFirstOrThrow: f(), count: f() },
    cargaPreventistaRenglon: { findMany: f(), updateMany: f() },
    comprobante: { aggregate: f(), findMany: f() },
    usuario: { findUnique: f() },
    carteraCliente: { findFirst: f(), count: f() },
  };
  return {
    tx, unaSolaVez: f(), aLaReserva: f(), aLaCalle: f(), reservarHasta: f(), remito: f(), anular: f(),
    cobrar: f(), carga: f(), admins: f(), usuarios: f(), enlace: f(),
  };
});
vi.mock("@/DB/prisma", () => ({ default: { ...m.tx, $transaction: (fn: (tx: unknown) => unknown) => fn(m.tx) } }));
vi.mock("./operacion", () => ({ unaSolaVez: m.unaSolaVez }));
vi.mock("./cobro", () => ({ registrarCobroARendir: m.cobrar }));
vi.mock("./cargas", () => ({ empleadoDe: vi.fn(async () => 44n) }));
vi.mock("./cargaPreventista", async (original) => ({ ...(await original<object>()), bloquearCargaAbierta: m.carga }));
vi.mock("@/lib/stock/enCalle", () => ({ pasarALaReserva: m.aLaReserva, volverALaCalle: m.aLaCalle }));
vi.mock("@/lib/stock/disponible", async (original) => ({
  ...(await original<object>()), bloquearArticulosParaReserva: vi.fn(), reservarHasta: m.reservarHasta,
}));
vi.mock("@/lib/comprobantes/remitoEntrega", () => ({ crearRemitoEntrega: m.remito, anularRemitoEntrega: m.anular }));
vi.mock("@/lib/comprobantes/enlaces", () => ({ crearOReutilizarEnlace: m.enlace }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: m.admins, notificarUsuarios: m.usuarios }));

import { cambiarPedidoCalleSchema, type EntregarPedidoInput } from "@/lib/validations/calle.schema";
import type { ContextoCalle } from "./contexto";
import { deshacerEntrega, enlaceDeEntrega, entregarPedido, marcarPapelesEntregados } from "./entrega";

const { tx } = m;
const JUAN: ContextoCalle = {
  tenantId: 7n, usuarioId: 40n, deposito: { id: 2n, nombre: "Central" }, isAdministrador: false, permissions: [],
};
const EFECTIVO = 1;
const cobro = (monto: number) => ({ monto, formasPago: [{ tipoPago: EFECTIVO, monto }] });
const entregar = (cantidades: Record<number, number> = { 1: 12 }, extra: object = {}) =>
  cambiarPedidoCalleSchema.parse({
    accion: "ENTREGAR", clave: "clave-1234",
    renglones: Object.entries(cantidades).map(([id, cantidad]) => ({ detalleId: Number(id), cantidad })),
    ...extra,
  }) as EntregarPedidoInput;
const detalle = (Id: bigint, extra: object = {}) => ({
  Id, ArticuloId: 10n, DescripcionSnapshot: "Gaseosa", CantidadPedida: "12", CantidadReservada: "2",
  CantidadEntregada: null, PrecioUnitario: "2000", Articulo: { DescuentaStock: true }, ...extra,
});
const conPedido = (extra: object = {}) =>
  tx.pedidoB2B.findFirst.mockResolvedValue({
    Id: 55n, NumeroPedido: 123, Estado: "PENDIENTE", CondicionPago: "CTA_CTE", DepositoId: 2n, PersonaClienteId: 9n,
    ProveedorTenantId: 7n, ComprobanteVentaId: null, EntregadoEnCalle: false, CargaPreventistaId: null,
    RemitoComprobanteId: null, EntregadoPorUsuarioId: null,
    PersonaCliente: { Persona: { Nombre: "Kiosco", Apellido: "Central" } }, Detalles: [detalle(1n)], ...extra,
  });
const enLaCarga = (salio: number, entregada = 0) =>
  tx.cargaPreventistaRenglon.findMany.mockResolvedValue([
    { Id: 30n, ArticuloId: 10n, CantidadSalida: String(salio), CantidadEntregada: String(entregada) },
  ]);
const perfil = (extra: object = {}) =>
  tx.perfilProveedor.findUnique.mockResolvedValue({ EntregaEnCalle: true, PreventistaCobra: true, ...extra });
const nadaGuardado = () => {
  expect(m.aLaReserva).not.toHaveBeenCalled();
  expect(m.remito).not.toHaveBeenCalled();
  expect(m.cobrar).not.toHaveBeenCalled();
  expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.resetAllMocks();
  m.unaSolaVez.mockImplementation(async (_t, _c, _e, hacer: () => unknown) => ({ respuesta: await hacer(), repetida: false }));
  m.carga.mockResolvedValue({ id: 3n, numero: 5, sucursalId: 2n });
  m.remito.mockImplementation(async (_tx, p: { renglones: { cantidad: number; precioUnitario: number }[] }) => ({
    comprobanteId: 900n, numero: 45, total: p.renglones.reduce((s, r) => s + r.cantidad * r.precioUnitario, 0),
  }));
  m.cobrar.mockImplementation(async (_tx, p: { cobro: { monto: number }; esperaHasta: number }) => ({
    aplicadoId: 801, aplicado: Math.min(p.cobro.monto, p.esperaHasta), excedenteId: null,
    excedente: Math.max(p.cobro.monto - p.esperaHasta, 0),
  }));
  tx.$queryRaw.mockResolvedValue([]);
  tx.carteraCliente.findFirst.mockResolvedValue({ PersonaClienteId: 9n });
  tx.comprobante.aggregate.mockResolvedValue({ _sum: { Total: null } });
  tx.cargaPreventistaRenglon.updateMany.mockResolvedValue({ count: 1 });
  tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  tx.pedidoB2B.count.mockResolvedValue(1);
  tx.usuario.findUnique.mockResolvedValue({ Id: 40n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "" } } });
  perfil();
  conPedido();
  enLaCarga(20);
});

describe("entregarPedido (D9)", () => {
  it("el ejemplo de la spec: 12 salen de la carga, la reserva pasa de 2 a 12 y hay recibo de $24.000", async () => {
    const r = await entregarPedido(JUAN, 55, entregar({ 1: 12 }, { cobro: cobro(24_000), quierePapeles: true }));
    expect(r).toMatchObject({ pedidoId: 55, total: 24_000, remitoNumero: 45, repetida: false, cobro: { aplicado: 24_000 } });
    expect(m.aLaReserva.mock.calls[0][1]).toEqual({
      tenantId: 7n, sucursalId: 2n, renglones: [{ articuloId: 10n, entregada: 12, reservadaAntes: 2 }],
    });
    expect(tx.cargaPreventistaRenglon.updateMany.mock.calls[0][0]).toMatchObject({ data: { CantidadEntregada: { increment: 12 } } });
    expect(tx.detallePedidoB2B.update.mock.calls[0][0]).toEqual({
      where: { Id: 1n }, data: { CantidadEntregada: 12, CantidadReservada: 12 },
    });
    expect(m.cobrar.mock.calls[0][1]).toMatchObject({ pedidoId: 55n, esperaHasta: 24_000, clienteId: 9n, sucursalId: 2n });
    const { where, data } = tx.pedidoB2B.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ Estado: "PENDIENTE", EntregadoEnCalle: false });
    expect(data).toMatchObject({
      EntregadoEnCalle: true, EntregadoPorUsuarioId: 40n, CargaPreventistaId: 3n, RemitoComprobanteId: 900n,
      PapelesPendientes: true, ReservaVencida: false, ReservaVenceEn: null,
    });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({ Accion: "ENTREGADO_EN_CALLE", VisibleTienda: false });
    expect(m.admins.mock.calls[0][1].mensaje).toMatch(/^Juan se lo entregó a Kiosco Central por .*24\.000.* y cobró/);
  });

  it("baja cantidades: 0 en un renglón libera lo que tenía reservado", async () => {
    conPedido({ Detalles: [detalle(1n), detalle(2n, { ArticuloId: 11n, CantidadPedida: "4", CantidadReservada: "4" })] });
    await entregarPedido(JUAN, 55, entregar({ 1: 5, 2: 0 }));
    expect(m.aLaReserva.mock.calls[0][1].renglones).toEqual([
      { articuloId: 10n, entregada: 5, reservadaAntes: 2 },
      { articuloId: 11n, entregada: 0, reservadaAntes: 4 },
    ]);
    expect(m.remito.mock.calls[0][1].renglones[0]).toEqual({ articuloId: 10n, cantidad: 5, precioUnitario: 2000 });
  });

  it("dos renglones del mismo artículo salen juntos de la carga, cada uno a su precio", async () => {
    conPedido({ Detalles: [detalle(1n, { CantidadPedida: "6" }), detalle(2n, { CantidadPedida: "6", CantidadReservada: "0", PrecioUnitario: "1500" })] });
    enLaCarga(11);
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 6, 2: 6 }))).rejects.toMatchObject({ statusCode: 400 });
    enLaCarga(12);
    await entregarPedido(JUAN, 55, entregar({ 1: 6, 2: 6 }));
    expect(m.aLaReserva.mock.calls[0][1].renglones).toEqual([{ articuloId: 10n, entregada: 12, reservadaAntes: 2 }]);
    expect(m.remito.mock.calls[0][1].renglones.map((r: { precioUnitario: number }) => r.precioUnitario)).toEqual([2000, 1500]);
  });

  it("no alcanza la carga: 400 con lo que queda, y no se guarda nada", async () => {
    enLaCarga(20, 17);
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 5 }))).rejects.toMatchObject({
      statusCode: 400, message: "Te quedan 3 en la carga de Gaseosa",
    });
    nadaGuardado();
  });

  it("lo que no descuenta stock se entrega sin estar en la carga y no reserva", async () => {
    conPedido({ Detalles: [detalle(1n, { CantidadReservada: "0", Articulo: { DescuentaStock: false } })] });
    tx.cargaPreventistaRenglon.findMany.mockResolvedValue([]);
    await entregarPedido(JUAN, 55, entregar());
    expect(tx.cargaPreventistaRenglon.updateMany).not.toHaveBeenCalled();
    expect(tx.detallePedidoB2B.update.mock.calls[0][0].data).toEqual({ CantidadEntregada: 12, CantidadReservada: 0 });
  });

  it("más de lo pedido, nada, o renglones que no son los del pedido: se rechaza", async () => {
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 13 }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 0 }))).rejects.toMatchObject({ message: "Indicá qué entregaste" });
    await expect(entregarPedido(JUAN, 55, entregar({ 2: 1 }))).rejects.toMatchObject({ statusCode: 409 });
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 12, 2: 1 }))).rejects.toMatchObject({ statusCode: 409 });
    nadaGuardado();
  });

  it("cada control responde con su código", async () => {
    const intento = () => entregarPedido(JUAN, 55, entregar());
    perfil({ EntregaEnCalle: false });
    await expect(intento()).rejects.toMatchObject({ statusCode: 403 });
    perfil();
    m.carga.mockResolvedValue(null);
    await expect(intento()).rejects.toMatchObject({ statusCode: 400, message: "No tenés una carga abierta" });
    m.carga.mockResolvedValue({ id: 3n, numero: 5, sucursalId: 8n });
    await expect(intento()).rejects.toMatchObject({ statusCode: 400 });
    conPedido({ Estado: "EN_REVISION" });
    await expect(intento()).rejects.toMatchObject({ statusCode: 409 });
    conPedido({ EntregadoEnCalle: true });
    await expect(intento()).rejects.toMatchObject({ statusCode: 409, message: "Ya estaba entregado" });
    tx.carteraCliente.findFirst.mockResolvedValue(null);
    await expect(intento()).rejects.toMatchObject({ statusCode: 404 });
    tx.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(intento()).rejects.toMatchObject({ statusCode: 404 });
    nadaGuardado();
  });

  it("si otro envío la guardó primero, 409", async () => {
    tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await expect(entregarPedido(JUAN, 55, entregar())).rejects.toMatchObject({ statusCode: 409 });
    expect(m.admins).not.toHaveBeenCalled();
  });

  it("repetir la clave devuelve la misma entrega sin avisar otra vez", async () => {
    m.unaSolaVez.mockResolvedValue({ respuesta: { pedidoId: 55, total: 24_000 }, repetida: true });
    expect(await entregarPedido(JUAN, 55, entregar())).toMatchObject({ pedidoId: 55, repetida: true });
    expect(m.admins).not.toHaveBeenCalled();
  });
});

describe("el cobro al entregar (D18, PQ2)", () => {
  it("lo cobrado en una entrega que se deshizo se descuenta de lo que hay que cobrar", async () => {
    tx.comprobante.aggregate.mockResolvedValue({ _sum: { Total: "20000" } });
    await entregarPedido(JUAN, 55, entregar({ 1: 12 }, { cobro: cobro(4000) }));
    expect(m.cobrar.mock.calls[0][1].esperaHasta).toBe(4000);
    expect(tx.comprobante.aggregate.mock.calls[0][0].where).toEqual({
      TenantId: 7n, EstaEliminado: false, Comprobante_CuentaCorriente: { PedidoB2BId: 55n, EsperaFactura: true },
    });
  });

  it("con los cobros apagados entrega sin cobrar, y cobrar da 403", async () => {
    perfil({ PreventistaCobra: false });
    await expect(entregarPedido(JUAN, 55, entregar({ 1: 12 }, { cobro: cobro(24_000) }))).rejects.toMatchObject({ statusCode: 403 });
    await expect(entregarPedido(JUAN, 55, entregar())).resolves.toMatchObject({ cobro: null });
  });

  it("un anticipado se entrega solo cobrando todo lo que se entrega", async () => {
    conPedido({ CondicionPago: "ANTICIPADO" });
    const con = (extra: object) => entregarPedido(JUAN, 55, entregar({ 1: 12 }, extra));
    await expect(con({})).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("24.000") });
    await expect(con({ cobro: cobro(23_999.99) })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.cobrar).not.toHaveBeenCalled();
    await expect(con({ cobro: cobro(24_000) })).resolves.toMatchObject({ total: 24_000 });
    perfil({ PreventistaCobra: false });
    await expect(con({})).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("lo factura la caja") });
  });
});

describe("papeles y links (D14, D15)", () => {
  it("papeles entregados: una sola vez en el historial", async () => {
    expect(await marcarPapelesEntregados(JUAN, 55)).toEqual({ pedidoId: 55, papelesPendientes: false });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.Accion).toBe("PAPELES_ENTREGADOS");
    tx.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await marcarPapelesEntregados(JUAN, 55);
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
  });

  it("el link del remito y el de la factura cuando exista", async () => {
    m.enlace.mockResolvedValue({ token: "abc" });
    conPedido({ RemitoComprobanteId: 900n });
    expect(await enlaceDeEntrega(JUAN, 55, "REMITO")).toEqual({ ruta: "/c/abc" });
    expect(m.enlace).toHaveBeenCalledWith(900n, 7n, 40n);
    await expect(enlaceDeEntrega(JUAN, 55, "FACTURA")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("de un cliente ajeno, 404, salvo que lo haya entregado", async () => {
    tx.carteraCliente.findFirst.mockResolvedValue(null);
    await expect(marcarPapelesEntregados(JUAN, 55)).rejects.toMatchObject({ statusCode: 404 });
    conPedido({ EntregadoPorUsuarioId: 40n });
    await expect(marcarPapelesEntregados(JUAN, 55)).resolves.toBeTruthy();
  });
});

describe("deshacerEntrega (D19, T10)", () => {
  const OFICINA = { tenantId: 7n, usuarioId: 90n, sucursalId: 2n };
  const deshacer = (o = OFICINA) => deshacerEntrega(o, { id: 3, pedidoId: 55 });
  const entregado = (extra: object = {}) =>
    conPedido({
      EntregadoEnCalle: true, CargaPreventistaId: 3n, RemitoComprobanteId: 900n, EntregadoPorUsuarioId: 40n,
      Detalles: [detalle(1n, { CantidadReservada: "12", CantidadEntregada: "12" })], ...extra,
    });

  beforeEach(() => {
    entregado();
    tx.cargaPreventista.findFirstOrThrow.mockResolvedValue({ Estado: "ABIERTA", SucursalId: 2n, Sucursal: { Nombre: "Central" } });
    tx.perfilProveedor.findFirst.mockResolvedValue({ DiasVigenciaReserva: 7 });
    m.reservarHasta.mockResolvedValue(2);
  });

  it("vuelve a la carga, reserva lo que hay en el depósito, anula el remito y sigue pendiente", async () => {
    expect(await deshacer()).toMatchObject({ pedidoId: 55, sinReserva: ["10 de Gaseosa"] });
    expect(m.aLaCalle.mock.calls[0][1]).toEqual({ tenantId: 7n, sucursalId: 2n, renglones: [{ articuloId: 10n, cantidad: 12 }] });
    expect(tx.cargaPreventistaRenglon.updateMany.mock.calls[0][0]).toMatchObject({
      where: { CargaId: 3n, ArticuloId: 10n }, data: { CantidadEntregada: { decrement: 12 } },
    });
    expect(tx.detallePedidoB2B.update.mock.calls[0][0].data).toEqual({ CantidadReservada: 2, CantidadEntregada: null });
    expect(m.anular).toHaveBeenCalledWith(tx, { tenantId: 7n, comprobanteId: 900n });
    const { where, data } = tx.pedidoB2B.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ Estado: "PENDIENTE", EntregadoEnCalle: true });
    expect(data).toMatchObject({ Estado: "PENDIENTE", EntregadoEnCalle: false, CargaPreventistaId: null, RemitoComprobanteId: null });
    expect(data.ReservaVenceEn).toBeInstanceOf(Date);
    expect(m.aLaCalle.mock.invocationCallOrder[0]).toBeLessThan(m.reservarHasta.mock.invocationCallOrder[0]);
    expect(m.usuarios.mock.calls[0][1]).toEqual([40n]);
  });

  it("los cobros no se tocan: siguen esperando la factura", async () => {
    await deshacer();
    expect(m.cobrar).not.toHaveBeenCalled();
  });

  it("una autoventa se cancela: sin reserva, con el tope devuelto, el cobro libre y aviso a la tienda", async () => {
    entregado({ Origen: "AUTOVENTA", TiendaTenantId: 3n });
    tx.detallePedidoB2B.findMany.mockResolvedValue([{ PromocionId: 8n, CantidadPedida: "12" }]);
    tx.comprobante_CuentaCorriente.findMany.mockResolvedValue([{ Id: 801n }]);
    tx.comprobante.findMany.mockResolvedValue([{ Id: 801n, Comprobante_CuentaCorriente: { EsperaFactura: true, ClienteId: 9n } }]);
    tx.comprobante_CuentaCorriente.updateMany.mockResolvedValue({ count: 1 });
    expect(await deshacer()).toMatchObject({ cancelado: true, sinReserva: [] });
    expect(m.aLaCalle.mock.calls[0][1].renglones).toEqual([{ articuloId: 10n, cantidad: 12 }]);
    expect(m.reservarHasta).not.toHaveBeenCalled();
    expect(tx.detallePedidoB2B.updateMany.mock.calls[0][0]).toEqual({
      where: { PedidoId: 55n }, data: { CantidadReservada: 0, CantidadEntregada: null },
    });
    expect(tx.pedidoB2B.updateMany.mock.calls[0][0].data).toMatchObject({ Estado: "CANCELADO", ReservaVenceEn: null });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({ EstadoNuevo: "CANCELADO", VisibleTienda: true });
    expect(m.anular).toHaveBeenCalled();
    // La espera máxima de los bloqueos y el tope de la promoción
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(String(tx.$executeRaw.mock.calls[1][0])).toContain("Promocion");
    expect(tx.comprobante_CuentaCorriente.updateMany.mock.calls[0][0].data).toEqual({ EsperaFactura: false });
    expect(m.admins.mock.calls[0][0]).toBe(3n);
  });

  it("facturado, con la carga cerrada, de otra carga o desde otra sucursal, no se puede", async () => {
    entregado({ Estado: "ENTREGADO", ComprobanteVentaId: 600n });
    await expect(deshacer()).rejects.toMatchObject({ statusCode: 409 });
    entregado({ CargaPreventistaId: 4n });
    await expect(deshacer()).rejects.toMatchObject({ statusCode: 404 });
    entregado();
    await expect(deshacer({ ...OFICINA, sucursalId: 8n })).rejects.toMatchObject({ statusCode: 400 });
    tx.cargaPreventista.findFirstOrThrow.mockResolvedValue({ Estado: "CERRADA", SucursalId: 2n, Sucursal: { Nombre: "Central" } });
    await expect(deshacer()).rejects.toMatchObject({ statusCode: 409 });
    expect(m.aLaCalle).not.toHaveBeenCalled();
    expect(m.anular).not.toHaveBeenCalled();
  });
});
