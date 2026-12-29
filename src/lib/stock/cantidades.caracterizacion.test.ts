/**
 * Caracterización de las cantidades de stock ANTES de pasarlas a 3 decimales
 * (SPEC-STOCK-002, T01). Cuida R7: con cantidades de hasta 2 decimales, mismos
 * totales, mismos avisos y mismo stock. No se modifica en las tareas siguientes.
 *
 * Todo se ejercita con las funciones reales: solo se simulan Prisma / la
 * transacción y la infraestructura de la base (caja, locks, numeración, ARCA y
 * avisos).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    persona: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  acreditar: vi.fn(),
}));

vi.mock("@/DB/prisma", () => ({ default: h.prisma }));
vi.mock("@/lib/db/lock", () => ({ bloquearClave: vi.fn(), configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({
  exigirCajaParaEscritura: vi.fn(async () => ({ caja: { Id: 20n } })),
  resolverSesionCaja: vi.fn(),
}));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(async () => 15),
  bloquearContador: vi.fn(),
}));
vi.mock("@/lib/services/notificaciones", () => ({
  triggerStockBajoNotifications: vi.fn(async () => undefined),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn(async () => undefined),
}));
vi.mock("@/lib/comprobantes/acreditar", () => ({ acreditarComprobante: h.acreditar }));
vi.mock("@/lib/comprobantes/enlaces", () => ({ crearOReutilizarEnlace: vi.fn() }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/entregas/carga", () => ({ cerrarCargaSiCorresponde: vi.fn(async () => false) }));

import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { diferenciasDeRecepcion, itemsDeAcreditacion, marcarParada } from "@/lib/entregas/parada";
import {
  avisosDeCosto,
  cantidadCubiertaPorNc,
  cantidadDiferencia,
  costoPorUnidad,
  facturadoPorArticulo,
  factorSugerido,
  pagoSugerido,
  prorratearEnTotal,
  repartirTotal,
  unidadesQueEntran,
  validarRecibido,
} from "@/lib/marketplace/recepcion/calculos";
import { filasDeLaDiferencia, itemsDeLaDiferencia } from "@/lib/pedidos/diferencias";
import { prepararVentaPedido } from "@/lib/pedidos/facturarPedido";
import { createComprobanteBaseSchema } from "@/lib/services/comprobantes";
import { crearVenta } from "@/lib/ventas/crearVenta";
import { registrarBaja } from "./bajas";
import { disponible, disponibleParaVenta, liberar, reservar, reservarHasta } from "./disponible";

beforeEach(() => {
  vi.clearAllMocks();
});

/** Valores interpolados en un template tag de `$executeRaw` / `$queryRaw`. */
const valores = (llamada: unknown[]): unknown[] => llamada.slice(1);

// ---------------------------------------------------------------------------
// Disponible, reserva y liberación
// ---------------------------------------------------------------------------

describe("disponible y reservas con hasta 2 decimales", () => {
  it.each([
    ["10.30", "0.10", 10.2],
    ["5.35", "3.00", 2.35],
    ["1.00", "0.35", 0.65],
    ["0.30", "0.20", 0.1],
    ["2.00", "2.50", -0.5],
  ])("disponible: %s - %s = %s", (Stock, CantidadReservada, esperado) => {
    expect(disponible({ Stock, CantidadReservada })).toBe(esperado);
  });

  it("disponibleParaVenta suma la reserva propia sin arrastrar error de coma flotante", async () => {
    const db = {
      articulo: {
        findMany: vi.fn().mockResolvedValue([
          { Id: 1n, DescuentaStock: true, PermiteStockNegativo: false },
        ]),
      },
      articuloStock: {
        findMany: vi.fn().mockResolvedValue([
          { ArticuloId: 1n, Stock: "0.30", CantidadReservada: "0.20" },
        ]),
      },
    };
    const r = await disponibleParaVenta(db as never, {
      tenantId: 7,
      sucursalId: 3,
      articuloIds: [1],
      reservaPropia: new Map([[1, 0.2]]),
    });
    expect(r.get(1)).toMatchObject({ stock: 0.3, reservado: 0.2, disponible: 0.3 });
  });

  function txReserva(reservado = "0.00") {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const queryRaw = vi.fn().mockResolvedValue([{ Reservado: reservado }]);
    const tx = {
      articulo: { findFirst: vi.fn().mockResolvedValue({ DescuentaStock: true }) },
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    };
    return { tx: tx as never, executeRaw, queryRaw };
  }
  const base = { tenantId: 7, articuloId: 11, sucursalId: 3 };

  it("reservar usa la cantidad exacta en el UPDATE y en el control", async () => {
    const { tx, executeRaw } = txReserva();
    expect(await reservar(tx, { ...base, cantidad: 0.35 })).toEqual({
      alcanzo: true,
      reservado: 0.35,
    });
    expect(valores(executeRaw.mock.calls[0])).toEqual([0.35, 7n, 11n, 3n, 0.35]);
  });

  it("reservarHasta pide la cantidad exacta y devuelve lo que reservó la base", async () => {
    const { tx, queryRaw } = txReserva("1.25");
    expect(await reservarHasta(tx, { ...base, cantidad: 2.75 })).toBe(1.25);
    // La primera llamada es el lock del artículo (SPEC-PROV-011); la última, la reserva
    expect(valores(queryRaw.mock.calls.at(-1)!)).toEqual([2.75, 7n, 11n, 3n]);
  });

  it("liberar resta la cantidad exacta", async () => {
    const { tx, executeRaw } = txReserva();
    await liberar(tx, { ...base, cantidad: 0.35 });
    expect(valores(executeRaw.mock.calls[0])).toEqual([0.35, 7n, 11n, 3n]);
  });
});

// ---------------------------------------------------------------------------
// Bajas
// ---------------------------------------------------------------------------

describe("registrarBaja con hasta 2 decimales", () => {
  function txBaja(articulo: Record<string, unknown>) {
    const upsert = vi.fn().mockResolvedValue({});
    const create = vi.fn().mockImplementation(async ({ data }) => ({ Id: 1n, ...data }));
    const tx = {
      articulo: { findFirst: vi.fn().mockResolvedValue(articulo) },
      articuloStock: { upsert },
      sucursal: { count: vi.fn().mockResolvedValue(1) },
      motivoBajas: { findFirst: vi.fn().mockResolvedValue({ Id: 5n }), create: vi.fn() },
      bajaArticulo: { create },
    };
    return { tx: tx as never, upsert, create };
  }
  const base = { tenantId: 1, sucursalId: 5, articuloId: 10, motivo: "Rotura", usuarioId: 20 };

  it("un artículo simple guarda y descuenta la cantidad exacta", async () => {
    const { tx, upsert, create } = txBaja({
      Id: 10n,
      DescuentaStock: true,
      EsCombo: false,
      ArticulosCombo: [],
    });
    await registrarBaja(tx, { ...base, cantidad: 0.12 });
    expect(create.mock.calls[0][0].data.Cantidad).toBe(0.12);
    expect(upsert.mock.calls[0][0]).toMatchObject({
      update: { Stock: { decrement: 0.12 } },
      create: { Stock: -0.12 },
    });
  });

  it("un combo descuenta cantidad × requerido de cada componente", async () => {
    const { tx, upsert, create } = txBaja({
      Id: 10n,
      DescuentaStock: true,
      EsCombo: true,
      ArticulosCombo: [
        { ComponenteId: 101n, CantidadRequerida: "0.1" },
        { ComponenteId: 102n, CantidadRequerida: "1.25" },
      ],
    });
    await registrarBaja(tx, { ...base, cantidad: 3 });
    expect(create.mock.calls[0][0].data.Cantidad).toBe(3);
    expect(upsert.mock.calls.map((c) => c[0].update.Stock.decrement)).toEqual([0.3, 3.75]);
  });
});

// ---------------------------------------------------------------------------
// Venta: control previo y descuento (crearVenta + createBaseComprobante reales)
// ---------------------------------------------------------------------------

type Fila = { Stock: string; CantidadReservada: string };

const fila = (Stock: string, CantidadReservada = "0"): Fila => ({ Stock, CantidadReservada });

function armarVenta(articulo: Record<string, unknown>) {
  const tx = {
    persona: { findFirst: vi.fn().mockResolvedValue({ Id: 5n, TenantId: 1n }) },
    comprobante: {
      create: vi.fn().mockImplementation(async ({ data }) => ({ Id: 100n, ...data })),
      update: vi.fn().mockResolvedValue({}),
    },
    comprobante_Factura: { create: vi.fn().mockResolvedValue({}) },
    articulo: { findMany: vi.fn() },
    detalleComprobante: { create: vi.fn().mockResolvedValue({}) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    movimiento: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    caja: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), count: vi.fn() },
    detalleCaja: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
    articuloStock: { upsert: vi.fn().mockResolvedValue({}) },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  h.prisma.articulo.findMany.mockResolvedValue([articulo]);
  h.prisma.configuracion.findFirst.mockResolvedValue({
    FacturaDescuentaStock: true,
    PuestoCajaSeparado: false,
  });
  h.prisma.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
  // La lectura de artículos dentro de la transacción (createBaseComprobante)
  tx.articulo.findMany.mockResolvedValue([articulo]);
  return tx;
}

function articuloSimple(f: Fila, extra: Record<string, unknown> = {}) {
  return {
    Id: 50n,
    Descripcion: "Queso",
    DescuentaStock: true,
    PermiteStockNegativo: false,
    EsCombo: false,
    ArticulosCombo: [],
    ArticuloStock: [f],
    Iva: { Porcentaje: "21" },
    PrecioCosto: "60",
    ...extra,
  };
}

/** Combo de 2 A (entero) y 0,25 B por unidad. */
function articuloCombo(a: Fila, b: Fila) {
  const componente = (id: bigint, nombre: string, f: Fila, requerida: string) => ({
    ComponenteId: id,
    CantidadRequerida: requerida,
    Componente: {
      Id: id,
      Descripcion: nombre,
      PermiteStockNegativo: false,
      ArticuloStock: [f],
    },
  });
  return articuloSimple(fila("0"), {
    Descripcion: "Picada",
    EsCombo: true,
    ArticulosCombo: [componente(101n, "Salame", a, "2"), componente(102n, "Pan", b, "0.25")],
  });
}

function vender(cantidad: number, precio: number) {
  const total = cantidad * precio;
  return crearVenta({
    tenantId: 1n,
    usuarioId: 7n,
    empleadoId: 3n,
    sucursalId: 42n,
    datos: createComprobanteBaseSchema.parse({
      tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
      clienteId: 5,
      detalles: [
        {
          articuloId: 50,
          codigo: "A-001",
          descripcion: "Renglón",
          cantidad,
          precio,
          iva: 21,
          subtotal: total,
        },
      ],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }],
    }),
  });
}

describe("venta de un artículo simple", () => {
  it("con el disponible justo descuenta la cantidad exacta y guarda los importes", async () => {
    // 5,35 - 3 reservados = 2,35 disponibles
    const tx = armarVenta(articuloSimple(fila("5.35", "3")));
    await vender(2.35, 1000);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(valores(tx.$executeRaw.mock.calls[0])).toEqual([2.35, 1n, 50n, 42n, 2.35]);
    expect(tx.detalleComprobante.create.mock.calls[0][0].data).toMatchObject({
      Cantidad: 2.35,
      Precio: 1000,
      SubTotal: 2350,
      Costo: 141,
    });
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      SubTotal: 2350,
      Descuento: 0,
      Total: 2350,
    });
    const iva = tx.comprobante.update.mock.calls[0][0].data;
    expect(iva.Iva21).toBeCloseTo((2350 * 21) / 121, 8);
    expect(iva.Iva105).toBe(0);
  });

  it("sin disponible suficiente rechaza mostrando los dos números y no escribe", async () => {
    const tx = armarVenta(articuloSimple(fila("2.34")));
    await expect(vender(2.35, 1000)).rejects.toMatchObject({
      statusCode: 400,
      message: "Stock insuficiente para Queso. Requerido: 2.35, Disponible: 2.34",
    });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("con stock negativo permitido vende y descuenta por upsert", async () => {
    const tx = armarVenta(articuloSimple(fila("1.00"), { PermiteStockNegativo: true }));
    await vender(1.25, 1000);
    expect(tx.articuloStock.upsert.mock.calls[0][0]).toMatchObject({
      update: { Stock: { decrement: 1.25 } },
      create: { Stock: -1.25 },
    });
  });
});

describe("venta de un combo", () => {
  it("con los componentes justos descuenta cantidad × requerido y mantiene los importes", async () => {
    const tx = armarVenta(articuloCombo(fila("6"), fila("0.75")));
    await vender(3, 1500);

    expect(tx.$executeRaw.mock.calls.map((c) => valores(c))).toEqual([
      [6, 1n, 101n, 42n, 6],
      [0.75, 1n, 102n, 42n, 0.75],
    ]);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      SubTotal: 4500,
      Total: 4500,
    });
    expect(tx.detalleComprobante.create.mock.calls[0][0].data).toMatchObject({
      Cantidad: 3,
      SubTotal: 4500,
      Costo: 180,
    });
  });

  it("si un componente no alcanza, rechaza nombrando el componente y el combo", async () => {
    armarVenta(articuloCombo(fila("6"), fila("0.74")));
    await expect(vender(3, 1500)).rejects.toMatchObject({
      statusCode: 400,
      message:
        "Stock insuficiente para Pan (requerido por: Picada). Requerido: 0.75, Disponible: 0.74",
    });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Facturar un pedido: consolidación de renglones
// ---------------------------------------------------------------------------

describe("facturar un pedido (consolidación de renglones)", () => {
  function armarPedido() {
    const pedido = {
      Id: 55n,
      Estado: "PENDIENTE",
      NumeroPedido: 123,
      PersonaClienteId: 9n,
      TiendaTenantId: 3n,
      DepositoId: 2n,
      CondicionPago: "CTA_CTE",
      FormaEntrega: "REPARTO",
      Deposito: { Nombre: "Depósito" },
      Detalles: [
        {
          ArticuloId: 10n,
          DescripcionSnapshot: "Coca",
          CantidadReservada: "0.30",
          PrecioUnitario: "1000",
          Articulo: { EsCombo: false, ArticulosCombo: [] },
        },
        {
          ArticuloId: 12n,
          DescripcionSnapshot: "Combo",
          CantidadReservada: "3",
          PrecioUnitario: "500",
          Articulo: {
            EsCombo: true,
            ArticulosCombo: [{ ComponenteId: 10n, CantidadRequerida: "0.25" }],
          },
        },
      ],
    };
    const db = {
      pedidoB2B: {
        findFirst: vi.fn().mockResolvedValue(pedido),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(1),
      },
      pedidoB2BEvento: {
        create: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([]),
      },
      sucursal: { findFirst: vi.fn().mockResolvedValue({ LocalidadId: null }) },
      persona: { findFirst: vi.fn().mockResolvedValue({ LocalidadId: 100n }) },
      perfilProveedor: {
        findUnique: vi.fn().mockResolvedValue({
          HorarioCorte: null,
          DiasPreparacion: 1,
          DiasEntregaFueraZona: null,
        }),
      },
      zonaReparto: { findMany: vi.fn().mockResolvedValue([]) },
      fechaSinReparto: { findMany: vi.fn().mockResolvedValue([]) },
      // Sin cobros de la calle esperando la factura (SPEC-CALLE-003 D14)
      comprobante_CuentaCorriente: { findMany: vi.fn().mockResolvedValue([]) },
      detallePedidoB2B: {
        findMany: vi.fn().mockResolvedValue([
          { Id: 100n, ArticuloId: 10n, CantidadReservada: "0.30" },
        ]),
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      articulo: {
        findFirst: vi.fn().mockResolvedValue({ DescuentaStock: true }),
        findMany: vi.fn().mockResolvedValue([
          { Id: 11n, Codigo: 1100, Descripcion: "Queso", Publicacion: null },
        ]),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ Estado: "PENDIENTE" }]),
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    return db;
  }

  const renglon = (articuloId: number, cantidad: number, subtotal: number) => ({
    articuloId,
    codigo: String(articuloId),
    descripcion: `Art ${articuloId}`,
    cantidad,
    precio: 1000,
    iva: 21,
    subtotal,
    costo: 0,
  });

  it("junta las cantidades e importes repetidos y libera la reserva exacta", async () => {
    const db = armarPedido();
    const r = await prepararVentaPedido(db as never, {
      tenantId: 7,
      usuarioId: 20,
      sucursalId: 2,
      pedidoId: 55,
      datosVenta: {
        tipoComprobante: 2,
        clienteId: 9,
        descuento: 0,
        formasPago: [],
        detalles: [
          renglon(10, 0.1, 100),
          renglon(10, 0.2, 200),
          renglon(11, 1.25, 1250),
          renglon(11, 0.25, 250.5),
        ],
      },
    });

    // Reserva propia: 0,30 directos + 3 × 0,25 del combo
    expect(r.opciones.reservaPropia?.get(10)).toBe(1.05);

    await r.opciones.antesDeComprobante!(db as never);
    expect(valores(db.$executeRaw.mock.calls[0])).toEqual([0.3, 7n, 10n, 2n]);

    await r.alConfirmar(db as never, { Id: 900n, Numero: 15, TipoComprobante: 2 });

    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadFacturada: 0.3 },
    });
    expect(db.detallePedidoB2B.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        ArticuloId: 11n,
        CantidadPedida: 0,
        CantidadFacturada: 1.5,
        PrecioUnitario: 1000,
        Subtotal: 1500.5,
        AgregadoAlFacturar: true,
      }),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Diferencias informadas por la tienda
// ---------------------------------------------------------------------------

/** Factura con dos renglones del mismo artículo a distinto precio. */
const origenFactura = {
  DetalleComprobante: [
    { Id: 900n, ArticuloId: 200n, Cantidad: "1.25", Precio: "100" },
    { Id: 901n, ArticuloId: 200n, Cantidad: "2.00", Precio: "150" },
  ],
};

describe("diferencias del pedido", () => {
  const detalle = (Id: bigint, facturada: string, entregada: string | null, recibida: string | null) => ({
    Id,
    ArticuloId: 200n,
    DescripcionSnapshot: "Coca",
    NombreUnidadVentaSnapshot: "Caja",
    CantidadFacturada: facturada,
    CantidadEntregada: entregada,
    CantidadRecibida: recibida,
    MotivoDiferenciaRecepcion: null,
  });

  it("es lo entregado (o facturado) menos lo recibido, sin error de coma flotante", () => {
    const filas = filasDeLaDiferencia([
      detalle(1n, "6.00", null, "5.70"),
      detalle(2n, "6.00", "4.50", "4.20"),
      detalle(3n, "1.00", "1.00", "1.00"),
      detalle(4n, "1.00", "1.00", "1.50"),
      detalle(5n, "1.00", "1.00", null),
    ]);
    expect(filas.map((f) => [Number(f.detalleId), f.entregada, f.diferencia])).toEqual([
      [1, 6, 0.3],
      [2, 4.5, 0.3],
    ]);
  });

  it("se reparte en los renglones de la factura, primero el de mayor precio", () => {
    const filas = filasDeLaDiferencia([detalle(1n, "3.25", null, "0.75")]);
    const items = itemsDeLaDiferencia(filas, origenFactura as never, [
      { detalleId: 900, cantidad: 1.25 },
      { detalleId: 901, cantidad: 2 },
    ]);
    expect(items).toEqual([
      { detalleId: 901, cantidad: 2 },
      { detalleId: 900, cantidad: 0.5 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Parada de reparto
// ---------------------------------------------------------------------------

describe("diferencia de una parada", () => {
  const filaEntrega = (entregada: number, diferencia: number) => ({
    detalleId: 100n,
    articuloId: 200n,
    descripcion: "Coca",
    unidad: "Caja",
    facturada: 3.25,
    entregada,
    diferencia,
    motivo: null,
  });

  it("la recepción de la tienda se compara con lo entregado", () => {
    const r = diferenciasDeRecepcion([filaEntrega(3.25, 0)], {
      renglones: [{ detalleId: 100n, cantidadRecibida: 2.95 }],
    } as never);
    expect(r.map((f) => f.diferencia)).toEqual([0.3]);
  });

  it("la acreditación reparte la diferencia, primero el de mayor precio", () => {
    expect(itemsDeAcreditacion([filaEntrega(0.75, 2.5)], origenFactura as never)).toEqual([
      { detalleId: 901, cantidad: 2 },
      { detalleId: 900, cantidad: 0.5 },
    ]);
  });

  it("un entregado parcial guarda lo entregado, acredita y da de baja la diferencia exacta", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      paradaReparto: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({
          Id: 50n,
          RepartoId: 7n,
          PedidoId: 10n,
          Reparto: { Numero: 12, Estado: "EN_CURSO" },
        }),
      },
      pedidoB2B: {
        findFirst: vi.fn().mockResolvedValue({
          Id: 10n,
          NumeroPedido: 123,
          Estado: "EN_REPARTO",
          ProveedorTenantId: 1n,
          DepositoId: 5n,
          CondicionPago: "CTA_CTE",
          PersonaClienteId: 30n,
          ComprobanteVentaId: 500n,
          RepartoId: 7n,
          PersonaCliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
          Detalles: [
            {
              Id: 100n,
              ArticuloId: 200n,
              DescripcionSnapshot: "Coca",
              NombreUnidadVentaSnapshot: "Caja",
              CantidadFacturada: "6.00",
            },
          ],
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(1),
      },
      pedidoB2BEvento: { create: vi.fn().mockResolvedValue({}) },
      detallePedidoB2B: {
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      comprobante: {
        findFirst: vi.fn().mockResolvedValue({
          Id: 500n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          SubTotal: "600",
          Descuento: "0",
          DescontoStock: true,
          Comprobante_Factura: { Estado: 2 },
          FacturaElectronica: { Estado: "AUTORIZADO" },
          DetalleComprobante: [
            {
              Id: 900n,
              ArticuloId: 200n,
              Codigo: "1",
              Descripcion: "Coca",
              Cantidad: "6.00",
              Precio: "100",
              SubTotal: "600",
              Iva: "21",
              Costo: "0",
            },
          ],
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      usuario: {
        findFirst: vi.fn().mockResolvedValue({
          EmpleadoId: 40n,
          Nombre: "juan",
          Persona_Empleado: null,
        }),
      },
      sucursal: {
        findFirst: vi.fn().mockResolvedValue({ Nombre: "Casa Central" }),
        count: vi.fn().mockResolvedValue(1),
      },
      reparto: { findFirst: vi.fn() },
      pendienteCaja: { create: vi.fn(), count: vi.fn().mockResolvedValue(0) },
      articulo: {
        findFirst: vi.fn().mockResolvedValue({
          Id: 200n,
          DescuentaStock: true,
          EsCombo: false,
          ArticulosCombo: [],
        }),
      },
      articuloStock: { upsert },
      motivoBajas: { findFirst: vi.fn().mockResolvedValue({ Id: 5n }), create: vi.fn() },
      bajaArticulo: { create: vi.fn().mockResolvedValue({ Id: 1n }) },
    };
    h.prisma.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
    h.acreditar.mockResolvedValue({ Id: 600n, Numero: 15, Total: "30" });

    const r = await marcarParada({
      tenantId: 1n,
      usuarioId: 20n,
      paradaId: 50n,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 100n, cantidadEntregada: 5.7, motivo: "ROTURA" }],
    });

    expect(tx.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadEntregada: 5.7, MotivoDiferencia: "ROTURA" },
    });
    expect(h.acreditar.mock.calls[0][1].items).toEqual([{ detalleId: 900, cantidad: 0.3 }]);
    expect(tx.bajaArticulo.create.mock.calls[0][0].data.Cantidad).toBe(0.3);
    expect(upsert.mock.calls[0][0].update).toEqual({ Stock: { decrement: 0.3 } });
    expect(r.notaCredito).toMatchObject({ total: 30 });
  });
});

// ---------------------------------------------------------------------------
// Recepción en la tienda
// ---------------------------------------------------------------------------

describe("recepción: unidades, factor, faltante e importes", () => {
  it.each([
    [2, 12, 24],
    [2.5, 12, 30],
    [3, 1.1, 3.3],
    [2, 4.54, 9.08],
    [0.35, 1, 0.35],
  ])("unidades que entran: %s × %s = %s", (recibido, factor, esperado) => {
    expect(unidadesQueEntran(recibido, factor)).toBe(esperado);
  });

  it("factor sugerido: el guardado, si no las unidades por bulto, si no 1", () => {
    expect(factorSugerido({ factorAsociacion: 4.54, unidadesPorBulto: 6 })).toBe(4.54);
    expect(factorSugerido({ unidadesPorBulto: 6 })).toBe(6);
    expect(factorSugerido({})).toBe(1);
  });

  it("faltante sobre lo entregado", () => {
    expect(
      validarRecibido({
        recibido: 5.7,
        estadoPedido: "ENTREGADO",
        cantidadFacturada: 8,
        cantidadEntregada: 6,
        motivo: "ROTURA",
      }),
    ).toEqual({ ok: true, tope: 6, faltante: 0.3, tipo: "DIFERENCIA" });
  });

  it("recibir de más muestra el tope", () => {
    expect(
      validarRecibido({ recibido: 2.36, estadoPedido: "EN_REPARTO", cantidadFacturada: 2.35 }),
    ).toEqual({
      ok: false,
      codigo: "RECIBIDO_DE_MAS",
      error: "No podés recibir más de 2.35: si llegó de más, avisalo en el comentario",
    });
  });

  it("cubierto por NC y diferencia informable", () => {
    const cubierto = cantidadCubiertaPorNc({
      articuloId: 1,
      cantidadFacturada: 6,
      notasCredito: [{ renglones: [{ articuloId: 1, cantidad: 0.1 }] }],
      porEmitir: [{ anulacion: false, renglones: [{ articuloId: 1, cantidad: 0.2 }] }],
    });
    expect(cubierto).toBe(0.3);
    expect(
      cantidadDiferencia({
        estadoPedido: "ENTREGADO",
        cantidadFacturada: 6,
        cubiertoPorNc: cubierto,
        cantidadRecibida: 5.4,
      }),
    ).toBe(0.3);
  });

  it("costo por unidad: a centavos", () => {
    expect(
      costoPorUnidad({ subtotalFacturado: 14160, cantidadFacturada: 2.5, factor: 12 }),
    ).toBe(472);
    expect(costoPorUnidad({ subtotalFacturado: 1000, cantidadFacturada: 3, factor: 1 })).toBe(
      333.33,
    );
    // El costo nuevo se sigue comparando y mostrando a centavos
    expect(avisosDeCosto({ costoNuevo: 472, costoActual: 400 }).costo?.texto).toBe("Sube 18 %");
  });

  it("prorrateo y reparto dejan la suma exacta en el total", () => {
    expect(repartirTotal([33.33, 33.33, 33.33], 100)).toEqual([33.33, 33.33, 33.34]);
    expect(prorratearEnTotal([100, 100, 100], 250)).toEqual([83.33, 83.33, 83.34]);
  });

  it("facturado por artículo: cantidad sumada e importes a centavos", () => {
    const r = facturadoPorArticulo([
      { articuloId: 1, cantidad: 1.25, subtotal: 125.55, subtotalConDescuento: 113 },
      { articuloId: 1, cantidad: 0.1, subtotal: 10.1, subtotalConDescuento: 9.09 },
      { articuloId: null, cantidad: 1, subtotal: 50, subtotalConDescuento: 45 },
    ]);
    expect([...r.entries()]).toEqual([
      [1, { cantidad: 1.35, subtotal: 135.65, subtotalConDescuento: 122.09, precioUnitario: 100.48 }],
    ]);
  });

  it("el pago sugerido sigue en centavos", () => {
    expect(
      pagoSugerido(1500.5, [{ formas: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000.25 }] }]),
    ).toEqual({
      formas: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000.25 },
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 500.25 },
      ],
      cobrado: 1000.25,
      aCuentaCorriente: 500.25,
    });
  });
});
