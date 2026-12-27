/** Promociones en el carrito y en el pedido, con el tope total (SPEC-PROV-013, T04). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  disponibleParaVenta: vi.fn(),
  reservar: vi.fn(),
  reservarHasta: vi.fn(),
  liberar: vi.fn(),
  bloquearArticulosParaReserva: vi.fn(),
  estadoDeClientes: vi.fn(),
  notificarAdministradores: vi.fn(),
}));
vi.mock("@/lib/stock/disponible", () => ({
  disponibleParaVenta: m.disponibleParaVenta,
  reservar: m.reservar,
  reservarHasta: m.reservarHasta,
  liberar: m.liberar,
  bloquearArticulosParaReserva: m.bloquearArticulosParaReserva,
}));
vi.mock("@/lib/cuentaCorriente/movimientos", () => ({
  estadoDeClientes: m.estadoDeClientes,
  hoyArgentina: () => "2026-12-16",
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  perfilPublicoProveedor: vi.fn().mockResolvedValue({ nombreFantasia: "Norte", razonSocial: "N SA" }),
}));
vi.mock("@/lib/notificaciones/notificar", () => ({
  notificarAdministradores: m.notificarAdministradores,
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));

import { articulo, crearDbFalsa, PERFIL_BASE, type Escenario } from "@/test/pedidosDb";
import { validarCarrito } from "./carrito";
import { cancelarPedido, crearPedidoInterno, enviarPedido, rechazarPedido } from "./crearPedido";
import { descontarTope, devolverTope } from "./topePromocion";

let stock = 100;

beforeEach(() => {
  vi.clearAllMocks();
  stock = 100;
  m.disponibleParaVenta.mockImplementation(async (_db, p: { articuloIds: Array<bigint | number> }) =>
    new Map(p.articuloIds.map((id) => [Number(id), { articuloId: Number(id), disponible: stock }])),
  );
  m.reservar.mockImplementation(async (_tx, p: { cantidad: number }) => ({
    alcanzo: true,
    reservado: p.cantidad,
  }));
  m.estadoDeClientes.mockResolvedValue(new Map());
});

function base(escenario: Escenario = {}) {
  const db = crearDbFalsa(escenario);
  db.pedidoB2B.create.mockResolvedValue({ Id: 55n, ProveedorTenantId: 7n });
  return db;
}

const CARRITO = { tiendaTenantId: 3, proveedorId: 7 };
const ENVIO = {
  ...CARRITO,
  usuarioId: 20,
  renglones: [{ articuloId: 10, cantidad: 12 }],
  condicionPago: "CTA_CTE" as const,
  sucursalEntregaId: 4,
};
const TOPE_10 = { Id: 5, TopeUnidadesPorPedido: "10" };
const LLEVANDO_6 = { Id: 8, ArticuloId: 10, Cantidad: "6", DescuentoPorcentaje: "10" };

const guardados = (db: ReturnType<typeof base>) =>
  db.pedidoB2B.create.mock.calls[0][0].data.Detalles.create as Array<Record<string, unknown>>;
const sql = (llamada: unknown[]) => (llamada[0] as string[]).join("?").replace(/\s+/g, " ");

describe("validarCarrito con promociones", () => {
  const renglones = [{ articuloId: 10, cantidad: 12 }];

  it("tope de 10 y pedido de 12: dos tramos, con el ahorro, la fecha y el tope por pedido", async () => {
    const r = await validarCarrito(base({ promociones: [TOPE_10] }), { ...CARRITO, renglones });

    expect(r.renglones).toHaveLength(1);
    expect(r.renglones[0]).toMatchObject({
      cantidad: 12,
      precioLista: 10_000,
      precioUnitario: 8_000,
      subtotal: 100_000,
      ahorro: 20_000,
      promocion: { nombre: "Semana de la galletita", hasta: "2099-12-31", topePorPedido: 10 },
      tramos: [
        { cantidad: 10, precioUnitario: 8_000, subtotal: 80_000, promocion: "Semana de la galletita", porcentaje: 20 },
        { cantidad: 2, precioUnitario: 10_000, subtotal: 20_000, promocion: null, porcentaje: null },
      ],
    });
    expect(r).toMatchObject({ total: 100_000, ahorroTotal: 20_000 });
  });

  it("PQ5: lo que pasa el tope lleva la promoción por cantidad del total pedido", async () => {
    const r = await validarCarrito(base({ promociones: [TOPE_10], promosCantidad: [LLEVANDO_6] }), {
      ...CARRITO,
      renglones,
    });
    expect(r.renglones[0].tramos.map((t) => [t.cantidad, t.precioUnitario])).toEqual([
      [10, 8_000],
      [2, 9_000],
    ]);
  });

  it("sin promociones: un tramo a precio de lista y sin ahorro", async () => {
    const r = await validarCarrito(base(), { ...CARRITO, renglones });
    expect(r.renglones[0]).toMatchObject({
      precioLista: 10_000,
      precioUnitario: 10_000,
      subtotal: 120_000,
      promocion: null,
      ahorro: 0,
      tramos: [{ cantidad: 12, precioUnitario: 10_000, subtotal: 120_000, promocion: null, porcentaje: null }],
    });
    expect(r.ahorroTotal).toBe(0);
  });

  it.each([NaN, 0, -3, 1.5])("cantidad %s: su error de siempre y subtotal 0", async (cantidad) => {
    const r = await validarCarrito(base({ promociones: [TOPE_10] }), {
      ...CARRITO,
      renglones: [{ articuloId: 10, cantidad }],
    });
    expect(r.renglones[0]).toMatchObject({ subtotal: 0, ahorro: 0, tramos: [], precioUnitario: 10_000 });
    expect(r.renglones[0].error?.codigo).toBe("CANTIDAD_INVALIDA");
    expect(r.total).toBe(0);
  });

  it("el monto mínimo se compara con el total con descuento", async () => {
    const r = await validarCarrito(
      base({ promociones: [{ Id: 5 }], perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" } }),
      { ...CARRITO, renglones },
    );
    expect(r).toMatchObject({ total: 96_000, faltante: 4_000, puedeEnviar: false });
  });

  it("mínimo y múltiplo se controlan sobre el total, no por tramo", async () => {
    const r = await validarCarrito(
      base({
        promociones: [TOPE_10],
        articulos: [articulo(10, { Publicacion: { CantidadMinima: 12, MultiploVenta: 12 } })],
      }),
      { ...CARRITO, renglones },
    );
    expect(r.renglones[0].error).toBeNull();
  });

  const compartida: Escenario = {
    articulos: [articulo(10), articulo(11)],
    promociones: [{ Id: 5, TopeUnidadesTotal: "100", UnidadesUsadas: "92", articulos: [10, 11] }],
  };
  const dos = [
    { articuloId: 11, cantidad: 5 },
    { articuloId: 10, cantidad: 5 },
  ];

  it("el tope total se consume entre renglones en su orden, y el envío da lo mismo", async () => {
    const carrito = await validarCarrito(base(compartida), { ...CARRITO, renglones: dos });
    expect(carrito.renglones.map((r) => r.tramos.map((t) => [t.cantidad, t.precioUnitario]))).toEqual([
      [[5, 8_000]],
      [[3, 8_000], [2, 10_000]],
    ]);

    const db = base(compartida);
    const pedido = await enviarPedido(db, { ...ENVIO, renglones: dos, totalVisto: carrito.total });
    expect(pedido.total).toBe(carrito.total);
    // Un solo UPDATE por promoción, con lo de los dos artículos
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.$executeRaw.mock.calls[0].slice(1)).toEqual([8, 5n, 7n, 8]);
  });

  it("un renglón con error no le saca unidades a los demás", async () => {
    const r = await validarCarrito(
      base({
        ...compartida,
        articulos: [articulo(10), articulo(11, { Publicacion: { MultiploVenta: 2 } })],
      }),
      { ...CARRITO, renglones: dos },
    );
    expect(r.renglones[0].error?.codigo).toBe("MULTIPLO");
    expect(r.renglones[1].tramos).toHaveLength(1);
  });

  it("la tienda no recibe el tope total, lo que queda ni la audiencia", async () => {
    const r = await validarCarrito(
      base({ promociones: [{ Id: 5, TopeUnidadesTotal: "777", UnidadesUsadas: "111" }] }),
      { ...CARRITO, renglones },
    );
    expect(Object.keys(r.renglones[0].promocion ?? {}).sort()).toEqual(["hasta", "nombre", "topePorPedido"]);
    expect(Object.keys(r.renglones[0].tramos[0]).sort()).toEqual([
      "cantidad", "porcentaje", "precioUnitario", "promocion", "subtotal",
    ]);
    expect(JSON.stringify(r)).not.toMatch(/777|666|111|audiencia|restantes|usadas/i);
  });

  it("D2: la zona sale de la sucursal del vínculo, no de la elegida", async () => {
    const db = base({ promociones: [{ Id: 5, Audiencia: "LOCALIDADES", AudienciaRefIds: [100n] }] });
    db.sucursal.findMany.mockResolvedValue([{ Id: 4n, LocalidadId: 100n }]);
    db.sucursal.findFirst.mockResolvedValue({ Id: 99n, Nombre: "Otra", Direccion: null });

    const r = await validarCarrito(db, { ...CARRITO, renglones, sucursalEntregaId: 99 });

    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({ Id: { in: [4n] } });
    expect(r.renglones[0].precioUnitario).toBe(8_000);
  });
});

describe("enviarPedido con promociones", () => {
  it("guarda dos renglones con sus precios y reserva una vez por el total", async () => {
    const db = base({ promociones: [TOPE_10], promosCantidad: [LLEVANDO_6] });
    const r = await enviarPedido(db, ENVIO);

    expect(guardados(db)).toEqual([
      expect.objectContaining({
        ArticuloId: 10n, CantidadPedida: 10, CantidadReservada: 10, PrecioListaSnapshot: 10_000,
        PrecioUnitario: 8_000, Subtotal: 80_000, PromocionId: 5n, PromocionCantidadId: null, PorcentajeDescuento: 20,
      }),
      expect.objectContaining({
        ArticuloId: 10n, CantidadPedida: 2, CantidadReservada: 2, PrecioListaSnapshot: 10_000,
        PrecioUnitario: 9_000, Subtotal: 18_000, PromocionId: null, PromocionCantidadId: 8n, PorcentajeDescuento: 10,
      }),
    ]);
    expect(m.reservar).toHaveBeenCalledTimes(1);
    expect(m.reservar.mock.calls[0][1]).toMatchObject({ cantidad: 12 });
    expect(r.total).toBe(98_000);
    expect(r.renglones).toHaveLength(1);
  });

  it("con reserva parcial, lo reservado va primero al tramo de promoción", async () => {
    stock = 11;
    m.reservarHasta.mockResolvedValue(11);
    const db = base({
      promociones: [TOPE_10],
      articulos: [articulo(10, { Publicacion: { PermitePedirSinStock: true } })],
    });
    await enviarPedido(db, ENVIO);
    expect(guardados(db).map((d) => d.CantidadReservada)).toEqual([10, 1]);
  });

  it("sin tope total también suma las unidades usadas, después de crear el pedido", async () => {
    const db = base({ promociones: [TOPE_10] });
    await enviarPedido(db, ENVIO);
    expect(db.$executeRaw.mock.calls[0].slice(1)).toEqual([10, 5n, 7n, 10]);
    expect(db.$executeRaw.mock.invocationCallOrder[0]).toBeGreaterThan(
      db.pedidoB2B.create.mock.invocationCallOrder[0],
    );
  });

  it("sin promociones no toca ningún tope", async () => {
    const db = base({ promosCantidad: [LLEVANDO_6] });
    await enviarPedido(db, ENVIO);
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });

  it("pausada, borrada o agotada en el medio: 409, la transacción falla y no avisa", async () => {
    const db = base({ promociones: [TOPE_10] });
    db.$executeRaw.mockResolvedValue(0);
    await expect(enviarPedido(db, ENVIO)).rejects.toMatchObject({
      statusCode: 409,
      code: "PRECIOS_CAMBIARON",
      message: expect.stringContaining("Se agotó la promoción «Semana de la galletita»"),
    });
    expect(m.notificarAdministradores).not.toHaveBeenCalled();
  });

  it("PQ1: si el total subió, 409 sin crear, reservar ni descontar", async () => {
    const db = base();
    await expect(enviarPedido(db, { ...ENVIO, totalVisto: 96_000 })).rejects.toMatchObject({
      statusCode: 409,
      code: "PRECIOS_CAMBIARON",
      details: { totalVisto: 96_000, total: 120_000 },
    });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(m.reservar).not.toHaveBeenCalled();
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });

  it("si subió un centavo no se envía; si es igual, bajó o no llega, sí", async () => {
    await expect(enviarPedido(base(), { ...ENVIO, totalVisto: 119_999.99 })).rejects.toMatchObject({
      code: "PRECIOS_CAMBIARON",
    });
    for (const totalVisto of [120_000, 150_000, undefined]) {
      expect((await enviarPedido(base(), { ...ENVIO, totalVisto })).total).toBe(120_000);
    }
  });

  it("el cambio de precio va antes del monto mínimo, y los errores de renglón antes que todo", async () => {
    const perfil = { ...PERFIL_BASE, MontoMinimoPedido: "500000" };
    await expect(enviarPedido(base({ perfil }), { ...ENVIO, totalVisto: 1 })).rejects.toMatchObject({
      code: "PRECIOS_CAMBIARON",
    });
    await expect(enviarPedido(base({ perfil }), { ...ENVIO, totalVisto: 120_000 })).rejects.toMatchObject({
      code: "MONTO_MINIMO_NO_ALCANZADO",
    });
    stock = 0;
    await expect(enviarPedido(base(), { ...ENVIO, totalVisto: 0 })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("en revisión también toma sus unidades", async () => {
    const db = base({ promociones: [TOPE_10], perfil: { ...PERFIL_BASE, RevisarTodosLosPedidos: true } });
    expect((await enviarPedido(db, ENVIO)).estado).toBe("EN_REVISION");
    expect(guardados(db).map((d) => d.CantidadReservada)).toEqual([0, 0]);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

describe("pedido interno (PQ2)", () => {
  const INTERNO = {
    proveedorTenantId: 7,
    usuarioId: 30,
    clienteId: 9,
    renglones: [{ articuloId: 10, cantidad: 12 }],
    condicionPago: "CTA_CTE" as const,
  };

  it("lleva las mismas promociones y descuenta el tope, también sin PuntoX", async () => {
    const db = base({ promociones: [TOPE_10], vinculo: null });
    await crearPedidoInterno(db, INTERNO);
    expect(guardados(db).map((d) => [d.CantidadPedida, d.PrecioUnitario])).toEqual([[10, 8_000], [2, 10_000]]);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("validar devuelve los tramos sin descontar nada", async () => {
    const db = base({ promociones: [TOPE_10] });
    const r = await crearPedidoInterno(db, { ...INTERNO, validar: true });
    if (r.guardado) throw new Error("no debía guardar");
    expect(r.validacion.renglones[0]).toMatchObject({ precioLista: 10_000, ahorro: 20_000, subtotal: 100_000 });
    expect(r.validacion.renglones[0].tramos).toHaveLength(2);
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("devolver el tope (PQ4)", () => {
  function conPedido(Estado: string) {
    const db = base();
    db.pedidoB2B.findFirst.mockResolvedValue({
      Id: 55n, Estado, NumeroPedido: 123, ProveedorTenantId: 7n, TiendaTenantId: 3n, DepositoId: 2n, Detalles: [],
    });
    db.detallePedidoB2B.findMany.mockResolvedValue([{ PromocionId: 5n, CantidadPedida: "10.000" }]);
    return db;
  }
  const cancelar = (db: ReturnType<typeof base>) =>
    cancelarPedido(db, { pedidoId: 55, tiendaTenantId: 3, usuarioId: 20 });

  it("cancelar y rechazar devuelven lo pedido", async () => {
    const cancelado = conPedido("PENDIENTE");
    await cancelar(cancelado);
    const rechazado = conPedido("EN_REVISION");
    await rechazarPedido(rechazado, { pedidoId: 55, proveedorTenantId: 7, usuarioId: 40, motivo: "x" });
    for (const db of [cancelado, rechazado]) {
      expect(db.$executeRaw).toHaveBeenCalledTimes(1);
      expect(db.$executeRaw.mock.calls[0].slice(1)).toEqual([10, 5n, 7n]);
    }
  });

  it("un pedido ya cancelado no devuelve de nuevo", async () => {
    const db = conPedido("CANCELADO");
    await expect(cancelar(db)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("topePromocion", () => {
  it("descuenta agrupado por promoción, en orden de Id y con todas las condiciones", async () => {
    const tx = { $executeRaw: vi.fn().mockResolvedValue(1) };
    await descontarTope(tx, {
      proveedorTenantId: 7,
      usos: [
        { promocionId: 9, cantidad: 2 },
        { promocionId: 5, cantidad: 3 },
        { promocionId: 9, cantidad: 4 },
      ],
    });
    expect(tx.$executeRaw.mock.calls.map((c) => c.slice(1))).toEqual([
      [3, 5n, 7n, 3],
      [6, 9n, 7n, 6],
    ]);
    const texto = sql(tx.$executeRaw.mock.calls[0]);
    expect(texto).toContain('"TenantId" = ?');
    expect(texto).toContain('"EstaActiva" = true');
    expect(texto).toContain('"EstaEliminado" = false');
    expect(texto).toContain('"TopeUnidadesTotal" IS NULL OR "UnidadesUsadas" + ?::numeric <= "TopeUnidadesTotal"');
  });

  it("devuelve sin bajar de 0 y sin exigir que siga activa", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      detallePedidoB2B: { findMany: vi.fn().mockResolvedValue([{ PromocionId: 5n, CantidadPedida: "2" }]) },
    };
    await devolverTope(tx as never, { proveedorTenantId: 7, pedidoId: 55 });
    const texto = sql(tx.$executeRaw.mock.calls[0]);
    expect(texto).toContain('GREATEST("UnidadesUsadas" - ?::numeric, 0)');
    expect(texto).not.toMatch(/EstaActiva|EstaEliminado/);
  });
});
