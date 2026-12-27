import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { disponibleParaVenta, reservar, reservarHasta, liberar, bloquearArticulosParaReserva } = vi.hoisted(() => ({
  disponibleParaVenta: vi.fn(),
  reservar: vi.fn(),
  reservarHasta: vi.fn(),
  liberar: vi.fn(),
  bloquearArticulosParaReserva: vi.fn(),
}));
const { estadoDeClientes, perfilPublicoProveedor, notificarAdministradores } = vi.hoisted(() => ({
  estadoDeClientes: vi.fn(),
  perfilPublicoProveedor: vi.fn(),
  notificarAdministradores: vi.fn(),
}));
vi.mock("@/lib/stock/disponible", () => ({
  disponibleParaVenta,
  reservar,
  reservarHasta,
  liberar,
  bloquearArticulosParaReserva,
}));
vi.mock("@/lib/cuentaCorriente/movimientos", () => ({
  estadoDeClientes,
  hoyArgentina: () => "2026-12-16",
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ perfilPublicoProveedor }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));

import { createError } from "@/lib/errors/types";
import { articulo, CLIENTE_BASE, crearDbFalsa, PERFIL_BASE, VINCULO_APROBADO } from "@/test/pedidosDb";
import {
  aceptarPedido,
  cambiarFormaEntrega,
  cancelarPedido,
  crearPedidoInterno,
  enviarPedido,
  rechazarPedido,
} from "./crearPedido";

/** Disponible por artículo para el control previo; `null` = no descuenta stock. */
function stock(disponibles: Record<number, number | null>) {
  disponibleParaVenta.mockImplementation(async () => {
    const mapa = new Map();
    for (const [id, disponible] of Object.entries(disponibles)) {
      mapa.set(Number(id), {
        articuloId: Number(id),
        stock: disponible ?? 0,
        reservado: 0,
        disponible,
        controlaStock: disponible !== null,
        permiteStockNegativo: false,
      });
    }
    return mapa;
  });
}

const fila = (disponible: number) =>
  new Map([
    [
      10,
      {
        articuloId: 10,
        stock: 5,
        reservado: 5 - disponible,
        disponible,
        controlaStock: true,
        permiteStockNegativo: false,
      },
    ],
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  stock({ 10: 20 });
  reservar.mockImplementation(async (_tx, p: { cantidad: number }) => ({
    alcanzo: true,
    reservado: p.cantidad,
  }));
  reservarHasta.mockImplementation(async (_tx, p: { cantidad: number }) => p.cantidad);
  liberar.mockResolvedValue(undefined);
  estadoDeClientes.mockResolvedValue(new Map());
  perfilPublicoProveedor.mockResolvedValue({ nombreFantasia: "Distribuidora Norte", razonSocial: "DN SA" });
  notificarAdministradores.mockResolvedValue(undefined);
});

/** Arma la base y deja que `pedidoB2B.create` devuelva el pedido nuevo. */
function dbConPedido(escenario: Parameters<typeof crearDbFalsa>[0] = {}) {
  const db = crearDbFalsa(escenario);
  db.pedidoB2B.create.mockResolvedValue({ Id: 55n, ProveedorTenantId: 7n });
  return db;
}

const ENVIO = {
  tiendaTenantId: 3,
  usuarioId: 20,
  proveedorId: 7,
  renglones: [{ articuloId: 10, cantidad: 5 }],
  condicionPago: "CTA_CTE" as const,
  sucursalEntregaId: 4,
};

describe("enviarPedido", () => {
  it("guarda la foto de si el código de barras es autogenerado (SPEC-PROV-009, PQ3)", async () => {
    const db = dbConPedido({
      articulos: [articulo(10, { CodigoBarraGenerado: true }), articulo(11)],
      precios: { 10: 10_500, 11: 8_000 },
    });
    stock({ 10: 20, 11: 20 });

    await enviarPedido(db, { ...ENVIO, renglones: [{ articuloId: 10, cantidad: 1 }, { articuloId: 11, cantidad: 1 }] });

    const detalles = db.pedidoB2B.create.mock.calls[0][0].data.Detalles.create;
    expect(detalles.map((d: { ArticuloId: bigint; CodigoBarraGeneradoSnapshot: boolean }) => [d.ArticuloId, d.CodigoBarraGeneradoSnapshot])).toEqual([
      [10n, true],
      [11n, false],
    ]);
  });

  it("cliente aprobado: queda PENDIENTE con número PED-000123, reserva y avisa al proveedor", async () => {
    const db = dbConPedido({ precios: { 10: 10_500 } });

    const r = await enviarPedido(db, ENVIO);

    expect(r).toMatchObject({
      id: 55,
      numero: 123,
      numeroTexto: "PED-000123",
      estado: "PENDIENTE",
      enRevision: false,
      motivoRevision: null,
      total: 52_500,
      hayAReponer: false,
    });
    expect(r.renglones).toEqual([
      {
        articuloId: 10,
        descripcion: "Coca-Cola",
        cantidad: 5,
        reservada: 5,
        aReponer: 0,
        precioUnitario: 10_500,
        subtotal: 52_500,
      },
    ]);
    expect(reservar).toHaveBeenCalledTimes(1);
    expect(reservar.mock.calls[0][1]).toEqual({ tenantId: 7, articuloId: 10, sucursalId: 2, cantidad: 5 });

    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data).toMatchObject({
      ProveedorTenantId: 7n,
      PersonaClienteId: 9n,
      TiendaTenantId: 3n,
      SucursalEntregaId: 4n,
      NumeroPedido: 123,
      Origen: "MARKETPLACE",
      Estado: "PENDIENTE",
      DepositoId: 2n,
      CondicionPago: "CTA_CTE",
      FormaEntrega: "REPARTO",
      Total: 52_500,
      MontoMinimoAplicado: 0,
      MotivoRevision: null,
      UsuarioCreadorId: 20n,
    });
    expect(data.FechaReserva).toBeInstanceOf(Date);
    // D11: foto del artículo y precio del momento
    expect(data.Detalles.create).toEqual([
      {
        ArticuloId: 10n,
        CodigoSnapshot: 1000,
        DescripcionSnapshot: "Coca-Cola",
        CodigoBarraSnapshot: "77910",
        CodigoBarraGeneradoSnapshot: false,
        NombreUnidadVentaSnapshot: "Caja",
        UnidadesPorBultoSnapshot: 6,
        CantidadPedida: 5,
        CantidadReservada: 5,
        PrecioListaSnapshot: 10_500,
        PrecioUnitario: 10_500,
        Subtotal: 52_500,
        PromocionId: null,
        PromocionCantidadId: null,
        PorcentajeDescuento: null,
      },
    ]);

    // evento en la misma transacción
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7n,
      PedidoId: 55n,
      Accion: "ENVIAR",
      EstadoAnterior: null,
      EstadoNuevo: "PENDIENTE",
      UsuarioId: 20,
      VisibleTienda: true,
    });
    // aviso al proveedor, después de la transacción
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores.mock.calls[0][0]).toBe(7n);
    expect(notificarAdministradores.mock.calls[0][1]).toMatchObject({
      titulo: "Pedido nuevo PED-000123",
      entidadTipo: "PEDIDO_B2B",
    });
  });

  it("el número se toma antes de leer la cuenta del cliente (R5)", async () => {
    const db = dbConPedido();
    await enviarPedido(db, ENVIO);
    const numero = db.$queryRaw.mock.invocationCallOrder[0];
    const cuenta = estadoDeClientes.mock.invocationCallOrder[0];
    expect(numero).toBeLessThan(cuenta);
  });

  it("monto mínimo: 400 MONTO_MINIMO_NO_ALCANZADO con el mínimo y lo que falta, sin crear nada", async () => {
    const db = dbConPedido({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" },
      precios: { 10: 8_760 },
    });
    await expect(
      enviarPedido(db, { ...ENVIO, renglones: [{ articuloId: 10, cantidad: 10 }] }),
    ).rejects.toMatchObject({
      code: "MONTO_MINIMO_NO_ALCANZADO",
      statusCode: 400,
      details: { minimo: 100_000, faltante: 12_400, total: 87_600 },
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(reservar).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("precios del momento: guarda el precio vigente y controla el mínimo con él", async () => {
    const db = dbConPedido({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "50000" },
      precios: { 10: 10_500 },
    });
    const r = await enviarPedido(db, ENVIO);
    expect(r.total).toBe(52_500);
    expect(db.pedidoB2B.create.mock.calls[0][0].data.MontoMinimoAplicado).toBe(50_000);

    const caro = dbConPedido({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "60000" },
      precios: { 10: 10_500 },
    });
    await expect(enviarPedido(caro, ENVIO)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("deuda vencida: queda EN_REVISION con el motivo y el detalle, y no reserva", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]),
    );
    const db = dbConPedido();

    const r = await enviarPedido(db, ENVIO);

    expect(r).toMatchObject({
      estado: "EN_REVISION",
      enRevision: true,
      motivoRevision: "DEUDA_VENCIDA",
      detalleRevision: "Debe $85.000 vencidos hace 12 días",
    });
    expect(r.renglones[0].reservada).toBe(0);
    expect(reservar).not.toHaveBeenCalled();
    expect(reservarHasta).not.toHaveBeenCalled();
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data).toMatchObject({
      Estado: "EN_REVISION",
      MotivoRevision: "DEUDA_VENCIDA",
      DetalleRevision: "Debe $85.000 vencidos hace 12 días",
      FechaReserva: null,
    });
    expect(data.Detalles.create[0].CantidadReservada).toBe(0);
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      EstadoNuevo: "EN_REVISION",
      Detalle: "Debe $85.000 vencidos hace 12 días",
    });
    expect(notificarAdministradores.mock.calls[0][1]).toMatchObject({
      tipo: "WARNING",
      titulo: "Pedido PED-000123 en revisión",
    });
  });

  it("supera el crédito a cuenta corriente: revisión; contra entrega queda PENDIENTE", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 420_000, vencido: 0, diasAtraso: 0, enEspera: 0 }]]),
    );
    const escenario = {
      cliente: { ...CLIENTE_BASE, TieneLimiteCompra: true, MontoMaximoCtaCte: "500000" },
      enCurso: 50_000,
      precios: { 10: 12_000 },
    };
    const aCuenta = await enviarPedido(dbConPedido(escenario), ENVIO);
    expect(aCuenta).toMatchObject({ estado: "EN_REVISION", motivoRevision: "SUPERA_CREDITO" });

    const contraEntrega = await enviarPedido(dbConPedido(escenario), {
      ...ENVIO,
      condicionPago: "CONTRA_ENTREGA",
    });
    expect(contraEntrega.estado).toBe("PENDIENTE");
  });

  it("el vínculo suspendido lo manda a revisión; bloqueado no deja ni tomar el número", async () => {
    const suspendido = await enviarPedido(
      dbConPedido({ vinculo: { ...VINCULO_APROBADO, Estado: "SUSPENDIDO" } }),
      ENVIO,
    );
    expect(suspendido).toMatchObject({ estado: "EN_REVISION", motivoRevision: "VINCULO_SUSPENDIDO" });

    const db = dbConPedido({ vinculo: { ...VINCULO_APROBADO, Estado: "BLOQUEADO" } });
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("'Revisar todos los pedidos' lo manda a revisión", async () => {
    const r = await enviarPedido(
      dbConPedido({ perfil: { ...PERFIL_BASE, RevisarTodosLosPedidos: true } }),
      ENVIO,
    );
    expect(r).toMatchObject({ estado: "EN_REVISION", motivoRevision: "REVISION_MANUAL" });
  });

  it("pedir sin stock: reserva lo que hay y el resto queda a reponer", async () => {
    stock({ 10: 3 });
    reservarHasta.mockResolvedValue(3);
    const db = dbConPedido({ articulos: [articulo(10, { Publicacion: { PermitePedirSinStock: true } })] });

    const r = await enviarPedido(db, ENVIO);

    expect(r.estado).toBe("PENDIENTE");
    expect(r.renglones[0]).toMatchObject({ reservada: 3, aReponer: 2 });
    expect(r.hayAReponer).toBe(true);
    expect(reservar).not.toHaveBeenCalled();
    expect(db.pedidoB2B.create.mock.calls[0][0].data.Detalles.create[0].CantidadReservada).toBe(3);
  });

  it("STOCK-11: un artículo que no descuenta stock se pide sin reserva y sin a reponer", async () => {
    stock({ 10: null });
    const db = dbConPedido({ articulos: [articulo(10, { DescuentaStock: false })] });

    const r = await enviarPedido(db, { ...ENVIO, renglones: [{ articuloId: 10, cantidad: 50 }] });

    expect(r.estado).toBe("PENDIENTE");
    expect(r.renglones[0]).toMatchObject({ reservada: 0, aReponer: 0 });
    expect(reservar).not.toHaveBeenCalled();
    expect(reservarHasta).not.toHaveBeenCalled();
  });

  it("sin stock en el control: 400 con el texto de D23 y el pedido no se crea", async () => {
    stock({ 10: 0 });
    const db = dbConPedido();
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({
      statusCode: 400,
      message: "Quedan 0 cajas de Coca-Cola",
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("el último stock: si otro pedido se lo llevó entre el control y la reserva, 400 y no se crea", async () => {
    reservar.mockResolvedValue({ alcanzo: false, reservado: 0 });
    // el control previo veía 5; al fallar la reserva se vuelve a mirar y ya no queda nada
    disponibleParaVenta.mockImplementationOnce(async () => fila(5)).mockImplementationOnce(async () => fila(0));
    const db = dbConPedido();
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({
      statusCode: 400,
      message: "Quedan 0 cajas de Coca-Cola",
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("reserva en orden de artículo, para que dos pedidos no se bloqueen entre sí", async () => {
    stock({ 10: 20, 11: 20 });
    const db = dbConPedido({ articulos: [articulo(11), articulo(10)] });
    await enviarPedido(db, {
      ...ENVIO,
      renglones: [
        { articuloId: 11, cantidad: 1 },
        { articuloId: 10, cantidad: 1 },
      ],
    });
    expect(reservar.mock.calls.map((c) => c[1].articuloId)).toEqual([10, 11]);
  });

  it("SPEC-PROV-011: toma el lock de todos los artículos (ascendente) antes de reservar", async () => {
    stock({ 10: 20, 11: 20 });
    const db = dbConPedido({ articulos: [articulo(11), articulo(10)] });
    await enviarPedido(db, {
      ...ENVIO,
      renglones: [
        { articuloId: 11, cantidad: 1 },
        { articuloId: 10, cantidad: 1 },
      ],
    });
    expect(bloquearArticulosParaReserva).toHaveBeenCalledTimes(1);
    expect(bloquearArticulosParaReserva.mock.calls[0][1]).toBe(7);
    expect(bloquearArticulosParaReserva.mock.calls[0][2]).toEqual([10, 11]);
    expect(bloquearArticulosParaReserva.mock.invocationCallOrder[0]).toBeLessThan(
      reservar.mock.invocationCallOrder[0],
    );
  });

  it("SPEC-PROV-011: un producto dado de baja frena el envío (409) y no se crea el pedido", async () => {
    stock({ 10: 20 });
    bloquearArticulosParaReserva.mockRejectedValueOnce(
      createError.conflict("El producto «Coca-Cola» fue dado de baja y no se puede reservar"),
    );
    const db = dbConPedido();
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({ statusCode: 409 });
    expect(reservar).not.toHaveBeenCalled();
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("SPEC-PROV-011: en revisión (sin reserva) también toma el lock de los artículos", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]),
    );
    const db = dbConPedido();
    const r = await enviarPedido(db, ENVIO);
    expect(r.estado).toBe("EN_REVISION");
    expect(reservar).not.toHaveBeenCalled();
    expect(bloquearArticulosParaReserva).toHaveBeenCalledTimes(1);
    expect(bloquearArticulosParaReserva.mock.calls[0][2]).toEqual([10]);
    expect(bloquearArticulosParaReserva.mock.invocationCallOrder[0]).toBeLessThan(
      db.pedidoB2B.create.mock.invocationCallOrder[0],
    );
  });

  it("R11: retiro con el proveedor que no lo ofrece es 400 y no crea nada", async () => {
    const db = dbConPedido();
    await expect(enviarPedido(db, { ...ENVIO, formaEntrega: "RETIRO" })).rejects.toMatchObject({
      statusCode: 400,
      message: "Este proveedor no ofrece retiro en el local",
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(reservar).not.toHaveBeenCalled();
  });

  it("retiro con PermiteRetiro reserva igual que un reparto", async () => {
    const db = dbConPedido({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } });
    const r = await enviarPedido(db, { ...ENVIO, formaEntrega: "RETIRO" });
    expect(r.estado).toBe("PENDIENTE");
    expect(reservar).toHaveBeenCalledTimes(1);
    expect(db.pedidoB2B.create.mock.calls[0][0].data.FormaEntrega).toBe("RETIRO");
  });

  it("condición de pago no permitida: 400; contra entrega no exige la cuenta corriente activa", async () => {
    const db = dbConPedido();
    await expect(enviarPedido(db, { ...ENVIO, condicionPago: "ANTICIPADO" })).rejects.toMatchObject({
      statusCode: 400,
      message: "Este proveedor no acepta pago anticipado",
    });
    const sinCta = dbConPedido({ cliente: { ...CLIENTE_BASE, ActivarCtaCte: false } });
    await expect(enviarPedido(sinCta, ENVIO)).rejects.toMatchObject({ statusCode: 400 });
    const r = await enviarPedido(dbConPedido({ cliente: { ...CLIENTE_BASE, ActivarCtaCte: false } }), {
      ...ENVIO,
      condicionPago: "CONTRA_ENTREGA",
    });
    expect(r.estado).toBe("PENDIENTE");
  });

  it("la sucursal de entrega tiene que ser de la tienda de la sesión", async () => {
    const db = dbConPedido({ sucursal: null });
    await expect(enviarPedido(db, { ...ENVIO, sucursalEntregaId: 999 })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(db.sucursal.findFirst.mock.calls[0][0].where).toMatchObject({ Id: 999n, TenantId: 3n });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("R4: el vínculo se busca con la tienda de la sesión y sin vínculo es 404", async () => {
    const db = dbConPedido({ vinculo: null });
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      TiendaTenantId: 3n,
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("artículo que ya no está publicado: 400 'ya no está disponible'", async () => {
    const db = dbConPedido({ articulos: [articulo(10, { Publicacion: null })] });
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({
      statusCode: 400,
      message: "Coca-Cola ya no está disponible",
    });
  });

  it("múltiplo: 400 'Se vende de a 2 cajas'", async () => {
    const db = dbConPedido({
      articulos: [articulo(10, { Publicacion: { CantidadMinima: 2, MultiploVenta: 2 } })],
    });
    await expect(
      enviarPedido(db, { ...ENVIO, renglones: [{ articuloId: 10, cantidad: 3 }] }),
    ).rejects.toMatchObject({ message: "Se vende de a 2 cajas" });
  });

  it("recorta las notas y las descarta si están vacías", async () => {
    const db = dbConPedido();
    await enviarPedido(db, { ...ENVIO, notas: "  Tocar timbre  " });
    expect(db.pedidoB2B.create.mock.calls[0][0].data.NotasTienda).toBe("Tocar timbre");
    const vacio = dbConPedido();
    await enviarPedido(vacio, { ...ENVIO, notas: "   " });
    expect(vacio.pedidoB2B.create.mock.calls[0][0].data.NotasTienda).toBeNull();
  });
});

describe("crearPedidoInterno", () => {
  const INTERNO = {
    proveedorTenantId: 7,
    usuarioId: 30,
    clienteId: 9,
    renglones: [{ articuloId: 10, cantidad: 5 }],
    condicionPago: "CTA_CTE" as const,
  };
  const DEUDA = new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]);

  it("validar avisa de la deuda antes de guardar y no guarda nada", async () => {
    estadoDeClientes.mockResolvedValue(DEUDA);
    const db = dbConPedido({ vinculo: null });

    const r = await crearPedidoInterno(db, { ...INTERNO, validar: true });

    expect(r.guardado).toBe(false);
    if (r.guardado) return;
    expect(r.validacion.puedeGuardar).toBe(true);
    expect(r.validacion.avisos).toEqual([
      { codigo: "DEUDA_VENCIDA", texto: "Debe $85.000 vencidos hace 12 días" },
    ]);
    expect(r.validacion.tiendaVinculada).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(reservar).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("validar devuelve los errores y lo que quedaría a reponer sin lanzar", async () => {
    stock({ 10: 3 });
    const db = dbConPedido({
      vinculo: null,
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" },
      articulos: [articulo(10, { Publicacion: { PermitePedirSinStock: true } })],
    });
    const r = await crearPedidoInterno(db, { ...INTERNO, validar: true });
    if (r.guardado) throw new Error("no debía guardar");
    expect(r.validacion.puedeGuardar).toBe(false);
    expect(r.validacion.errores[0].codigo).toBe("MONTO_MINIMO_NO_ALCANZADO");
    expect(r.validacion.faltante).toBe(50_000);
    expect(r.validacion.avisos).toEqual([
      {
        codigo: "A_REPONER",
        texto: "2 de Coca-Cola van a quedar sin reserva (a reponer)",
        articuloId: 10,
      },
    ]);
  });

  it("al confirmar queda PENDIENTE y reserva, aunque haya deuda (Q3: nunca va a revisión)", async () => {
    estadoDeClientes.mockResolvedValue(DEUDA);
    const db = dbConPedido({ vinculo: null });

    const r = await crearPedidoInterno(db, INTERNO);

    expect(r.guardado).toBe(true);
    if (!r.guardado) return;
    expect(r.pedido).toMatchObject({ estado: "PENDIENTE", enRevision: false, numeroTexto: "PED-000123" });
    expect(r.avisos.map((a) => a.codigo)).toEqual(["DEUDA_VENCIDA"]);
    expect(reservar).toHaveBeenCalledTimes(1);
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data).toMatchObject({
      Origen: "INTERNO",
      Estado: "PENDIENTE",
      TiendaTenantId: null,
      SucursalEntregaId: null,
      UsuarioCreadorId: 30n,
      PersonaClienteId: 9n,
    });
    expect(data.MotivoRevision).toBeUndefined();
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({ Accion: "CREAR_INTERNO" });
    // sin tienda no hay a quién avisar
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("si el cliente está vinculado, el pedido queda a nombre de la tienda y ella recibe el aviso", async () => {
    const db = dbConPedido();
    const r = await crearPedidoInterno(db, INTERNO);
    expect(r.guardado).toBe(true);
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data).toMatchObject({ TiendaTenantId: 3n, SucursalEntregaId: 4n });
    expect(notificarAdministradores.mock.calls[0][0]).toBe(3n);
    expect(notificarAdministradores.mock.calls[0][1]).toMatchObject({
      titulo: "Pedido PED-000123 cargado a tu nombre",
    });
  });

  it("respeta el monto mínimo (D5, PROV-D10)", async () => {
    const db = dbConPedido({
      vinculo: null,
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" },
    });
    await expect(crearPedidoInterno(db, INTERNO)).rejects.toMatchObject({
      code: "MONTO_MINIMO_NO_ALCANZADO",
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("usa artículos no publicados y respeta el mínimo de los publicados", async () => {
    stock({ 12: 10, 10: 10 });
    const db = dbConPedido({
      vinculo: null,
      articulos: [
        articulo(12, { Publicacion: null }),
        articulo(10, { Publicacion: { CantidadMinima: 2, MultiploVenta: 2 } }),
      ],
      precios: { 12: 500, 10: 1000 },
    });
    const ok = await crearPedidoInterno(db, { ...INTERNO, renglones: [{ articuloId: 12, cantidad: 3 }] });
    expect(ok.guardado).toBe(true);
    await expect(
      crearPedidoInterno(db, { ...INTERNO, renglones: [{ articuloId: 10, cantidad: 3 }] }),
    ).rejects.toMatchObject({ message: "Se vende de a 2 cajas" });
  });

  it("R11: el interno con retiro también exige PermiteRetiro", async () => {
    const db = dbConPedido({ vinculo: null });
    await expect(crearPedidoInterno(db, { ...INTERNO, formaEntrega: "RETIRO" })).rejects.toMatchObject({
      message: "Este proveedor no ofrece retiro en el local",
    });
  });

  it("el cliente tiene que ser del proveedor de la sesión", async () => {
    const db = dbConPedido({ vinculo: null, cliente: null });
    await expect(crearPedidoInterno(db, INTERNO)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.persona_Cliente.findFirst.mock.calls[0][0].where).toEqual({
      Id: 9n,
      Persona: { TenantId: 7n, EstaEliminado: false },
    });
  });
});

/** Un pedido del proveedor 7 para la tienda 3, con un renglón de 10 cajas sin reservar. */
function pedidoExistente(db: ReturnType<typeof crearDbFalsa>, cambios: Record<string, unknown> = {}) {
  db.pedidoB2B.findFirst.mockResolvedValue({
    Id: 55n,
    Estado: "EN_REVISION",
    NumeroPedido: 123,
    ProveedorTenantId: 7n,
    TiendaTenantId: 3n,
    DepositoId: 2n,
    FormaEntrega: "REPARTO",
    Detalles: [
      {
        Id: 900n,
        ArticuloId: 10n,
        DescripcionSnapshot: "Coca-Cola",
        CantidadPedida: "10.00",
        CantidadReservada: "0.00",
        Articulo: { DescuentaStock: true },
      },
    ],
    ...cambios,
  });
}

describe("aceptarPedido", () => {
  const ACEPTAR = { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40 };

  it("EN_REVISION de 10 cajas con 6 disponibles: pasa a PENDIENTE con 6 reservadas y 4 a reponer", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    reservarHasta.mockResolvedValue(6);

    const r = await aceptarPedido(db, ACEPTAR);

    expect(r).toMatchObject({ id: 55, numeroTexto: "PED-000123", estado: "PENDIENTE", hayAReponer: true });
    expect(r.renglones[0]).toMatchObject({ cantidad: 10, reservada: 6, aReponer: 4 });
    expect(reservarHasta.mock.calls[0][1]).toEqual({
      tenantId: 7n,
      articuloId: 10n,
      sucursalId: 2n,
      cantidad: 10,
    });
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 900n },
      data: { CantidadReservada: 6 },
    });
    // la transición y sus datos
    const upd = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.where).toMatchObject({ Id: 55n, ProveedorTenantId: 7n, Estado: "EN_REVISION" });
    expect(upd.data).toMatchObject({ Estado: "PENDIENTE", UsuarioAceptacionId: 40n });
    expect(upd.data.FechaReserva).toBeInstanceOf(Date);
    expect(upd.data.FechaAceptacion).toBeInstanceOf(Date);
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "ACEPTAR",
      EstadoAnterior: "EN_REVISION",
      EstadoNuevo: "PENDIENTE",
      Detalle: "Sin reserva (a reponer): 4 de Coca-Cola",
    });
    // la tienda recibe el aviso con lo que quedó sin reserva
    expect(notificarAdministradores.mock.calls[0][0]).toBe(3n);
    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain("4 de Coca-Cola");
  });

  it("SPEC-PROV-011: bloquea los artículos antes de reservar; si uno está dado de baja, 409 y no cambia el pedido", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    await aceptarPedido(db, ACEPTAR);
    expect(bloquearArticulosParaReserva.mock.calls[0][1]).toBe(7n);
    expect(bloquearArticulosParaReserva.mock.calls[0][2]).toEqual([10n]);
    expect(bloquearArticulosParaReserva.mock.invocationCallOrder[0]).toBeLessThan(
      reservarHasta.mock.invocationCallOrder[0],
    );

    vi.clearAllMocks();
    bloquearArticulosParaReserva.mockRejectedValueOnce(createError.conflict("dado de baja"));
    const db2 = dbConPedido();
    pedidoExistente(db2);
    await expect(aceptarPedido(db2, ACEPTAR)).rejects.toMatchObject({ statusCode: 409 });
    expect(reservarHasta).not.toHaveBeenCalled();
  });

  it("con stock de sobra reserva todo y no hay a reponer", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    const r = await aceptarPedido(db, ACEPTAR);
    expect(r.renglones[0]).toMatchObject({ reservada: 10, aReponer: 0 });
    expect(r.hayAReponer).toBe(false);
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data.Detalle).toBeNull();
    expect(notificarAdministradores.mock.calls[0][1].tipo).toBe("SUCCESS");
  });

  it("STOCK-11: el artículo que no descuenta stock no reserva ni queda a reponer", async () => {
    const db = dbConPedido();
    pedidoExistente(db, {
      Detalles: [
        {
          Id: 900n,
          ArticuloId: 10n,
          DescripcionSnapshot: "Servicio",
          CantidadPedida: "10.00",
          CantidadReservada: "0.00",
          Articulo: { DescuentaStock: false },
        },
      ],
    });
    const r = await aceptarPedido(db, ACEPTAR);
    expect(reservarHasta).not.toHaveBeenCalled();
    expect(r.renglones[0]).toMatchObject({ reservada: 0, aReponer: 0 });
  });

  it("un pedido que no está EN_REVISION responde 409 sin reservar nada", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { Estado: "PENDIENTE" });
    await expect(aceptarPedido(db, ACEPTAR)).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está pendiente: no se puede aceptar",
    });
    expect(reservarHasta).not.toHaveBeenCalled();
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("si la tienda lo canceló al mismo tiempo, el segundo recibe 409 con el estado nuevo", async () => {
    const db = dbConPedido();
    const base = {
      Id: 55n,
      Estado: "EN_REVISION",
      NumeroPedido: 123,
      ProveedorTenantId: 7n,
      TiendaTenantId: 3n,
      DepositoId: 2n,
      Detalles: [],
    };
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    db.pedidoB2B.findFirst
      .mockResolvedValueOnce(base) // lectura del pedido
      .mockResolvedValueOnce(base) // lectura de la transición
      .mockResolvedValueOnce({ Estado: "CANCELADO" }); // al volver a mirar
    await expect(aceptarPedido(db, ACEPTAR)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("cancelado"),
    });
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("R4: solo pedidos del proveedor de la sesión (404 si es de otro)", async () => {
    const db = dbConPedido();
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(aceptarPedido(db, ACEPTAR)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
  });

  it("un pedido interno sin tienda no avisa a nadie", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { TiendaTenantId: null });
    await aceptarPedido(db, ACEPTAR);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });
});

describe("rechazarPedido", () => {
  const RECHAZAR = { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40, motivo: "Sin reparto esa semana" };
  const conReserva = {
    Estado: "PENDIENTE",
    Detalles: [
      {
        Id: 900n,
        ArticuloId: 10n,
        DescripcionSnapshot: "Coca-Cola",
        CantidadPedida: "10",
        CantidadReservada: "6.00",
        Articulo: { DescuentaStock: true },
      },
      {
        Id: 901n,
        ArticuloId: 11n,
        DescripcionSnapshot: "Sprite",
        CantidadPedida: "2",
        CantidadReservada: "0.00",
        Articulo: { DescuentaStock: true },
      },
    ],
  };

  it("un PENDIENTE: pasa a RECHAZADO con el motivo, libera lo reservado y la tienda lo ve", async () => {
    const db = dbConPedido();
    pedidoExistente(db, conReserva);

    const r = await rechazarPedido(db, RECHAZAR);

    expect(r).toEqual({ id: 55, numeroTexto: "PED-000123", estado: "RECHAZADO" });
    const upd = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.where).toMatchObject({ Id: 55n, ProveedorTenantId: 7n, Estado: "PENDIENTE" });
    expect(upd.data).toMatchObject({ Estado: "RECHAZADO", MotivoRechazo: "Sin reparto esa semana" });
    expect(liberar).toHaveBeenCalledTimes(1);
    expect(liberar.mock.calls[0][1]).toEqual({ tenantId: 7n, articuloId: 10n, sucursalId: 2n, cantidad: 6 });
    expect(db.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { PedidoId: 55n },
      data: { CantidadReservada: 0 },
    });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "RECHAZAR",
      EstadoNuevo: "RECHAZADO",
      Detalle: "Sin reparto esa semana",
      VisibleTienda: true,
    });
    expect(notificarAdministradores.mock.calls[0][0]).toBe(3n);
    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain("Sin reparto esa semana");
  });

  it("un EN_REVISION no tiene nada reservado: no libera", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    await rechazarPedido(db, RECHAZAR);
    expect(liberar).not.toHaveBeenCalled();
    expect(db.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("exige el motivo", async () => {
    const db = dbConPedido();
    await expect(rechazarPedido(db, { ...RECHAZAR, motivo: "   " })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("un pedido ya cancelado responde 409 y no libera", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { Estado: "CANCELADO" });
    await expect(rechazarPedido(db, RECHAZAR)).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está cancelado: no se puede rechazar",
    });
    expect(liberar).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

describe("cancelarPedido", () => {
  const CANCELAR = { pedidoId: 55, tiendaTenantId: 3, usuarioId: 20 };

  it("la tienda cancela un PENDIENTE: se libera lo reservado y el proveedor recibe el aviso", async () => {
    const db = dbConPedido();
    pedidoExistente(db, {
      Estado: "PENDIENTE",
      Detalles: [
        {
          Id: 900n,
          ArticuloId: 10n,
          DescripcionSnapshot: "Coca-Cola",
          CantidadPedida: "5",
          CantidadReservada: "5.00",
          Articulo: { DescuentaStock: true },
        },
      ],
    });

    const r = await cancelarPedido(db, CANCELAR);

    expect(r).toEqual({ id: 55, numeroTexto: "PED-000123", estado: "CANCELADO" });
    // R4: se filtra por la tienda de la sesión
    expect(db.pedidoB2B.updateMany.mock.calls[0][0].where).toMatchObject({
      Id: 55n,
      TiendaTenantId: 3n,
      Estado: "PENDIENTE",
    });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, TiendaTenantId: 3n });
    expect(liberar.mock.calls[0][1]).toEqual({ tenantId: 7n, articuloId: 10n, sucursalId: 2n, cantidad: 5 });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "CANCELAR",
      EstadoNuevo: "CANCELADO",
      UsuarioId: 20,
    });
    expect(notificarAdministradores.mock.calls[0][0]).toBe(7n);
    expect(notificarAdministradores.mock.calls[0][1].titulo).toBe("Pedido PED-000123 cancelado");
  });

  it("un EN_REVISION se cancela sin liberar nada", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    await cancelarPedido(db, CANCELAR);
    expect(liberar).not.toHaveBeenCalled();
  });

  it("un pedido rechazado no se puede cancelar (409)", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { Estado: "RECHAZADO" });
    await expect(cancelarPedido(db, CANCELAR)).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está rechazado: no se puede cancelar",
    });
    expect(liberar).not.toHaveBeenCalled();
  });

  it("un pedido de otra tienda es 404", async () => {
    const db = dbConPedido();
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(cancelarPedido(db, CANCELAR)).rejects.toMatchObject({ statusCode: 404 });
    expect(liberar).not.toHaveBeenCalled();
  });

  it("si lo aceptaron al mismo tiempo, gana el primero: 409 y no libera", async () => {
    const db = dbConPedido();
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    db.pedidoB2B.findFirst
      .mockResolvedValueOnce({ Estado: "EN_REVISION", ProveedorTenantId: 7n })
      .mockResolvedValueOnce({ Estado: "PENDIENTE" });
    await expect(cancelarPedido(db, CANCELAR)).rejects.toMatchObject({ statusCode: 409 });
    expect(liberar).not.toHaveBeenCalled();
  });
});

describe("cambiarFormaEntrega", () => {
  const CAMBIO = { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40, formaEntrega: "RETIRO" as const };

  it("PENDIENTE de reparto a retiro: cambia, deja el evento y avisa a la tienda", async () => {
    const db = dbConPedido({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } });
    pedidoExistente(db, { Estado: "PENDIENTE" });

    const r = await cambiarFormaEntrega(db, CAMBIO);

    expect(r).toMatchObject({ id: 55, formaEntrega: "RETIRO", estado: "PENDIENTE" });
    expect(db.pedidoB2B.updateMany.mock.calls[0][0]).toMatchObject({
      where: { Id: 55n, ProveedorTenantId: 7n, Estado: { in: ["EN_REVISION", "PENDIENTE"] } },
      data: { FormaEntrega: "RETIRO" },
    });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "CAMBIAR_FORMA_ENTREGA",
      EstadoAnterior: null,
      EstadoNuevo: null,
      UsuarioId: 40,
      VisibleTienda: false,
    });
    expect(notificarAdministradores.mock.calls[0][0]).toBe(3n);
  });

  it("R11: cambiar a retiro con PermiteRetiro apagado es 400", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { Estado: "PENDIENTE" });
    await expect(cambiarFormaEntrega(db, CAMBIO)).rejects.toMatchObject({
      statusCode: 400,
      message: "Este proveedor no ofrece retiro en el local",
    });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("de retiro a reparto no pide permiso", async () => {
    const db = dbConPedido();
    pedidoExistente(db, { Estado: "PENDIENTE", FormaEntrega: "RETIRO" });
    const r = await cambiarFormaEntrega(db, { ...CAMBIO, formaEntrega: "REPARTO" });
    expect(r.formaEntrega).toBe("REPARTO");
  });

  it("en un estado que ya no admite el cambio, 409", async () => {
    const db = dbConPedido({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } });
    pedidoExistente(db, { Estado: "CANCELADO" });
    await expect(cambiarFormaEntrega(db, CAMBIO)).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está cancelado: no se puede cambiar la forma de entrega",
    });
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("si ya tiene esa forma de entrega, 400", async () => {
    const db = dbConPedido({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } });
    pedidoExistente(db, { Estado: "PENDIENTE", FormaEntrega: "RETIRO" });
    await expect(cambiarFormaEntrega(db, CAMBIO)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un pedido de otro proveedor es 404", async () => {
    const db = dbConPedido();
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(cambiarFormaEntrega(db, CAMBIO)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
  });
});

describe("ReservaVenceEn (SPEC-PROV-006, D11)", () => {
  /** 16/12/2026 23:30 hora Argentina = 17/12 02:30 UTC. */
  const A_LAS_2330_AR = new Date("2026-12-17T02:30:00.000Z");
  /** 23:59:59.999 AR del 19/12 (el día AR de la reserva más 3). */
  const VENCE_EL_19 = new Date("2026-12-20T02:59:59.999Z");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(A_LAS_2330_AR);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("enviar: sin revisión guarda FechaReserva y ReservaVenceEn con los días del perfil, contados en hora Argentina", async () => {
    const db = dbConPedido();
    await enviarPedido(db, ENVIO);
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data.FechaReserva).toEqual(A_LAS_2330_AR);
    expect(data.ReservaVenceEn).toEqual(VENCE_EL_19);
    expect(db.perfilProveedor.findFirst.mock.calls.some((c) => c[0].select?.DiasVigenciaReserva)).toBe(true);
  });

  it("enviar: con DiasVigenciaReserva en 0 la reserva no vence (null)", async () => {
    const db = dbConPedido({ perfil: { ...PERFIL_BASE, DiasVigenciaReserva: 0 } });
    await enviarPedido(db, ENVIO);
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data.FechaReserva).toEqual(A_LAS_2330_AR);
    expect(data.ReservaVenceEn).toBeNull();
  });

  it("enviar: en revisión no reserva, así que no hay vencimiento", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]),
    );
    const db = dbConPedido();
    await enviarPedido(db, ENVIO);
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data.FechaReserva).toBeNull();
    expect(data.ReservaVenceEn).toBeNull();
  });

  it("pedido interno: guarda ReservaVenceEn junto con FechaReserva", async () => {
    const db = dbConPedido();
    await crearPedidoInterno(db, {
      proveedorTenantId: 7,
      usuarioId: 30,
      clienteId: 9,
      renglones: [{ articuloId: 10, cantidad: 5 }],
      condicionPago: "CTA_CTE",
    });
    const { data } = db.pedidoB2B.create.mock.calls[0][0];
    expect(data.FechaReserva).toEqual(A_LAS_2330_AR);
    expect(data.ReservaVenceEn).toEqual(VENCE_EL_19);
  });

  it("aceptar: la reserva nueva arranca ahora y vence según el perfil", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    await aceptarPedido(db, { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40 });
    const upd = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.data.FechaReserva).toEqual(A_LAS_2330_AR);
    expect(upd.data.ReservaVenceEn).toEqual(VENCE_EL_19);
  });
});

// ---------------------------------------------------------------------------
// Fecha de entrega (SPEC-PROV-007)
// ---------------------------------------------------------------------------

describe("fecha de entrega y zona (SPEC-PROV-007)", () => {
  /** jueves 10/12/2026 a las 11 h en Argentina (14 h UTC), antes del corte de las 18 h. */
  const JUEVES_11H = new Date("2026-12-10T14:00:00.000Z");
  /** lunes 14/12/2026 a las 10 h en Argentina. */
  const LUNES_10H = new Date("2026-12-14T13:00:00.000Z");
  const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
  const CENTRO = { Id: 7n, Nombre: "Centro", DiasReparto: [2, 5], LocalidadIds: [100n] };
  const corte18 = { HorarioCorte: "18:00", DiasPreparacion: 1 };
  const DEUDA = new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUEVES_11H);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("enviarPedido (D8, R3)", () => {
    it("guarda la fecha y la zona calculadas en el servidor, dentro de la misma transacción", async () => {
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });

      await enviarPedido(db, ENVIO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-11"));
      expect(data.ZonaRepartoId).toBe(7n);
      expect(db.$transaction).toHaveBeenCalledTimes(1);
      expect(db.zonaReparto.findMany.mock.calls[0][0].where).toEqual({ TenantId: 7n, EstaEliminado: false });
    });

    it("también si el pedido va a revisión", async () => {
      estadoDeClientes.mockResolvedValue(DEUDA);
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });

      const r = await enviarPedido(db, ENVIO);

      expect(r.enRevision).toBe(true);
      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-11"));
      expect(data.ZonaRepartoId).toBe(7n);
    });

    it("la localidad sale de la sucursal de entrega si la tiene; si no, del cliente (D3)", async () => {
      const conLocalidad = dbConPedido({
        zonas: [CENTRO, { Id: 8n, Nombre: "Sur", DiasReparto: [1], LocalidadIds: [200n] }],
        reparto: corte18,
        sucursal: { Id: 4n, Nombre: "Depósito", Direccion: null, LocalidadId: 200n },
      });
      await enviarPedido(conLocalidad, ENVIO);
      expect(conLocalidad.pedidoB2B.create.mock.calls[0][0].data.ZonaRepartoId).toBe(8n);

      const sinLocalidad = dbConPedido({
        zonas: [CENTRO, { Id: 8n, Nombre: "Sur", DiasReparto: [1], LocalidadIds: [200n] }],
        reparto: corte18,
        sucursal: { Id: 4n, Nombre: "Depósito", Direccion: null, LocalidadId: null },
      });
      await enviarPedido(sinLocalidad, ENVIO);
      expect(sinLocalidad.pedidoB2B.create.mock.calls[0][0].data.ZonaRepartoId).toBe(7n);
    });

    it("un pedido para retirar guarda la fecha de retiro y ninguna zona (D11)", async () => {
      const db = dbConPedido({
        perfil: { ...PERFIL_BASE, PermiteRetiro: true },
        zonas: [CENTRO],
        reparto: corte18,
      });

      await enviarPedido(db, { ...ENVIO, formaEntrega: "RETIRO" });

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      // jueves 11 h: base jueves + 1 día de preparación
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-11"));
      expect(data.ZonaRepartoId).toBeNull();
    });

    it("fuera de zona con días estimados: guarda la fecha aproximada sin zona", async () => {
      const db = dbConPedido({
        zonas: [CENTRO],
        reparto: { ...corte18, DiasEntregaFueraZona: 5 },
        localidadCliente: 300n,
      });

      await enviarPedido(db, ENVIO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-15"));
      expect(data.ZonaRepartoId).toBeNull();
    });

    it("R6: un proveedor sin zonas guarda el pedido sin fecha ni zona", async () => {
      const db = dbConPedido();

      await enviarPedido(db, ENVIO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toBeNull();
      expect(data.ZonaRepartoId).toBeNull();
    });

    it("R3: una fecha o zona que llegue en los parámetros se ignora", async () => {
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });

      await enviarPedido(db, {
        ...ENVIO,
        FechaEntregaEstimada: dia("2030-01-01"),
        fechaEntrega: "2030-01-01",
        ZonaRepartoId: 99n,
      } as never);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-11"));
      expect(data.ZonaRepartoId).toBe(7n);
    });
  });

  describe("crearPedidoInterno (D3, D8)", () => {
    const INTERNO = {
      proveedorTenantId: 7,
      usuarioId: 30,
      clienteId: 9,
      renglones: [{ articuloId: 10, cantidad: 5 }],
      condicionPago: "CTA_CTE" as const,
    };

    it("guarda la fecha y la zona con la sucursal del vínculo", async () => {
      const db = dbConPedido({
        zonas: [CENTRO, { Id: 8n, Nombre: "Sur", DiasReparto: [1], LocalidadIds: [200n] }],
        reparto: corte18,
        sucursal: { Id: 4n, Nombre: "Depósito", Direccion: null, LocalidadId: 200n },
      });

      await crearPedidoInterno(db, INTERNO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.ZonaRepartoId).toBe(8n);
      // jueves 11 h + 1 día de preparación → el primer lunes
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-14"));
    });

    it("un cliente sin PuntoX (sin vínculo) usa la localidad del cliente", async () => {
      const db = dbConPedido({ vinculo: null, zonas: [CENTRO], reparto: corte18 });

      await crearPedidoInterno(db, INTERNO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.SucursalEntregaId).toBeNull();
      expect(data.ZonaRepartoId).toBe(7n);
      expect(data.FechaEntregaEstimada).toEqual(dia("2026-12-11"));
      // sin sucursal de entrega no se lee ninguna sucursal para la localidad
      expect(db.sucursal.findFirst).not.toHaveBeenCalled();
    });

    it("validar no calcula ni guarda nada", async () => {
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });

      await crearPedidoInterno(db, { ...INTERNO, validar: true });

      expect(db.pedidoB2B.create).not.toHaveBeenCalled();
      expect(db.zonaReparto.findMany).not.toHaveBeenCalled();
    });

    it("R6: sin zonas, sin fecha", async () => {
      const db = dbConPedido();

      await crearPedidoInterno(db, INTERNO);

      const { data } = db.pedidoB2B.create.mock.calls[0][0];
      expect(data.FechaEntregaEstimada).toBeNull();
      expect(data.ZonaRepartoId).toBeNull();
    });
  });

  describe("aceptarPedido (D12, R5)", () => {
    const ACEPTAR = { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40 };
    const conFecha = (fecha: string) => ({
      SucursalEntregaId: 4n,
      PersonaClienteId: 9n,
      FechaEntregaEstimada: dia(fecha),
      ZonaRepartoId: 7n,
    });

    it("el pedido estuvo en revisión: la fecha guardada quedó atrás y se corre, con el hecho FECHA_ENTREGA", async () => {
      vi.setSystemTime(LUNES_10H);
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });
      pedidoExistente(db, conFecha("2026-12-11"));

      await aceptarPedido(db, ACEPTAR);

      // 1.ª actualización: la aceptación; 2.ª: la fecha
      expect(db.pedidoB2B.updateMany.mock.calls[0][0].data).toMatchObject({ Estado: "PENDIENTE" });
      expect(db.pedidoB2B.updateMany.mock.calls[1][0].data).toEqual({
        FechaEntregaEstimada: dia("2026-12-15"),
        ZonaRepartoId: 7n,
      });
      const eventos = db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
      expect(eventos.map((e) => e.Accion)).toEqual(["ACEPTAR", "FECHA_ENTREGA"]);
      expect(eventos[1]).toMatchObject({ UsuarioId: 40, Detalle: "Del viernes 11/12 al martes 15/12" });
      // sin notificación aparte: solo el "aceptado"
      expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    });

    it("R5: si la fecha nueva sería anterior, queda la guardada", async () => {
      vi.setSystemTime(LUNES_10H);
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });
      pedidoExistente(db, conFecha("2026-12-18"));

      await aceptarPedido(db, ACEPTAR);

      expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
      expect(db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).toEqual(["ACEPTAR"]);
    });

    it("R6: sin zonas no cambia nada", async () => {
      const db = dbConPedido();
      pedidoExistente(db);

      await aceptarPedido(db, ACEPTAR);

      expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
      expect(db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).toEqual(["ACEPTAR"]);
    });
  });

  describe("cambiarFormaEntrega (D11)", () => {
    const CAMBIO = { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40, formaEntrega: "RETIRO" as const };

    /** Primero el pedido como lo lee el cambio; después, como queda ya con la forma nueva. */
    function pedidoAntesYDespues(
      db: ReturnType<typeof crearDbFalsa>,
      despues: Record<string, unknown>,
      formaAntes: "REPARTO" | "RETIRO" = "REPARTO",
    ) {
      const base = {
        Id: 55n,
        Estado: "PENDIENTE",
        NumeroPedido: 123,
        TiendaTenantId: 3n,
        FormaEntrega: formaAntes,
      };
      db.pedidoB2B.findFirst.mockResolvedValueOnce(base).mockResolvedValue({
        SucursalEntregaId: 4n,
        PersonaClienteId: 9n,
        ...despues,
      });
    }

    it("de reparto a retiro: recalcula la fecha, saca la zona y deja el hecho FECHA_ENTREGA", async () => {
      const db = dbConPedido({
        perfil: { ...PERFIL_BASE, PermiteRetiro: true },
        zonas: [CENTRO],
        reparto: { HorarioCorte: "18:00", DiasPreparacion: 3 },
      });
      pedidoAntesYDespues(db, {
        FormaEntrega: "RETIRO",
        FechaEntregaEstimada: dia("2026-12-15"),
        ZonaRepartoId: 7n,
      });

      await cambiarFormaEntrega(db, CAMBIO);

      // jueves 11 h + 3 días de preparación = domingo 13 (el retiro no mira los días de reparto)
      expect(db.pedidoB2B.updateMany.mock.calls[1][0].data).toEqual({
        FechaEntregaEstimada: dia("2026-12-13"),
        ZonaRepartoId: null,
      });
      const eventos = db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
      expect(eventos.map((e) => e.Accion)).toEqual(["CAMBIAR_FORMA_ENTREGA", "FECHA_ENTREGA"]);
      expect(eventos[1]).toMatchObject({ UsuarioId: 40, Detalle: "Del martes 15/12 al domingo 13/12" });
    });

    it("de retiro a reparto: recalcula con la zona del cliente, también hacia atrás", async () => {
      const db = dbConPedido({ zonas: [CENTRO], reparto: corte18 });
      pedidoAntesYDespues(
        db,
        { FormaEntrega: "REPARTO", FechaEntregaEstimada: dia("2026-12-13"), ZonaRepartoId: null },
        "RETIRO",
      );

      await cambiarFormaEntrega(db, { ...CAMBIO, formaEntrega: "REPARTO" });

      expect(db.pedidoB2B.updateMany.mock.calls[1][0].data).toEqual({
        FechaEntregaEstimada: dia("2026-12-11"),
        ZonaRepartoId: 7n,
      });
    });

    it("R6: sin zonas, el cambio a reparto no deja fecha", async () => {
      const db = dbConPedido();
      pedidoAntesYDespues(
        db,
        { FormaEntrega: "REPARTO", FechaEntregaEstimada: null, ZonaRepartoId: null },
        "RETIRO",
      );

      await cambiarFormaEntrega(db, { ...CAMBIO, formaEntrega: "REPARTO" });

      expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
      expect(db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).toEqual(["CAMBIAR_FORMA_ENTREGA"]);
    });
  });
});

describe("aceptarPedido con stock a 3 decimales (SPEC-STOCK-002)", () => {
  it("lo que no alcanza queda a reponer con sus 3 decimales", async () => {
    const db = dbConPedido();
    pedidoExistente(db);
    reservarHasta.mockResolvedValue(9.645);

    const r = await aceptarPedido(db, { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40 });

    expect(r.renglones[0]).toMatchObject({ cantidad: 10, reservada: 9.645, aReponer: 0.355 });
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 900n },
      data: { CantidadReservada: 9.645 },
    });
  });
});
