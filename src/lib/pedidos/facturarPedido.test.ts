import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { liberar } = vi.hoisted(() => ({ liberar: vi.fn() }));
const { crearOReutilizarEnlace } = vi.hoisted(() => ({ crearOReutilizarEnlace: vi.fn() }));
const { notificarAdministradores, notificarUsuarios } = vi.hoisted(() => ({
  notificarAdministradores: vi.fn(),
  notificarUsuarios: vi.fn(),
}));
vi.mock("@/lib/stock/disponible", () => ({ liberar, reservarHasta: vi.fn() }));
vi.mock("@/lib/comprobantes/enlaces", () => ({ crearOReutilizarEnlace }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores, notificarUsuarios }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));

import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import type { CreateComprobanteData } from "@/lib/services/comprobantes";
import {
  avisarFactura,
  datosParaVenta,
  facturaLista,
  huboCorrimientoAlFacturar,
  prepararVentaPedido,
  textoAvisoFactura,
  textoCambiosFactura,
  urlFactura,
} from "./facturarPedido";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TENANT = 7;
const USUARIO = 20;
const DEPOSITO = 2;

/** Pedido PED-000123: 5 Coca-Cola (todas reservadas) y 2 Sprite, a cuenta corriente. */
function pedidoBase(cambios: Record<string, unknown> = {}) {
  return {
    Id: 55n,
    ProveedorTenantId: 7n,
    Estado: "PENDIENTE",
    NumeroPedido: 123,
    PersonaClienteId: 9n,
    TiendaTenantId: 3n,
    DepositoId: 2n,
    CondicionPago: "CTA_CTE",
    FormaEntrega: "REPARTO",
    Deposito: { Nombre: "Depósito Central" },
    Detalles: [
      {
        Id: 100n,
        ArticuloId: 10n,
        DescripcionSnapshot: "Coca-Cola",
        CantidadReservada: "5",
        PrecioUnitario: "10500",
        Articulo: { EsCombo: false, ArticulosCombo: [] },
      },
      {
        Id: 101n,
        ArticuloId: 11n,
        DescripcionSnapshot: "Sprite",
        CantidadReservada: "2",
        PrecioUnitario: "9000",
        Articulo: { EsCombo: false, ArticulosCombo: [] },
      },
    ],
    ...cambios,
  };
}

function renglon(articuloId: number, cantidad: number, precio: number, descripcion = `Art ${articuloId}`) {
  return {
    articuloId,
    codigo: String(articuloId * 100),
    descripcion,
    cantidad,
    precio,
    iva: 21,
    subtotal: cantidad * precio,
    costo: 0,
  };
}

/** Venta del ejemplo de la spec: Coca-Cola 5 y Sprite baja a 1. */
function ventaBase(cambios: Partial<CreateComprobanteData> = {}): CreateComprobanteData {
  return {
    tipoComprobante: 2,
    clienteId: 9,
    descuento: 0,
    detalles: [renglon(10, 5, 10_500, "Coca-Cola"), renglon(11, 1, 9_000, "Sprite")],
    formasPago: [],
    ...cambios,
  };
}

/**
 * Base falsa: hace de `db` y de `tx` a la vez. `pedidoB2B.findFirst` devuelve el pedido
 * (sirve para el control inicial y para `transicionarPedido`, que lee `Estado`).
 */
function crearDb(
  opts: {
    pedido?: ReturnType<typeof pedidoBase> | null;
    estadoEnLock?: string;
    /** Zonas activas del proveedor (SPEC-PROV-007); sin ellas, el pedido no tiene fecha (R6). */
    zonas?: Array<{ Id: bigint; Nombre: string; DiasReparto: number[]; LocalidadIds: bigint[] }>;
    /** Configuración de reparto del perfil. */
    reparto?: { HorarioCorte?: string | null; DiasPreparacion?: number; DiasEntregaFueraZona?: number | null };
    /** Historial del pedido que lee el aviso (`FACTURAR` y `FECHA_ENTREGA`). */
    eventos?: Array<{ Id: bigint; Accion: string }>;
  } = {},
) {
  const pedido = opts.pedido === undefined ? pedidoBase() : opts.pedido;
  const db = {
    pedidoB2B: {
      findFirst: vi.fn().mockResolvedValue(pedido),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(1),
    },
    pedidoB2BEvento: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue(opts.eventos ?? []),
    },
    // Lo que lee la fecha de entrega (SPEC-PROV-007)
    sucursal: { findFirst: vi.fn().mockResolvedValue({ LocalidadId: null }) },
    persona: { findFirst: vi.fn().mockResolvedValue({ LocalidadId: 100n }) },
    perfilProveedor: {
      findUnique: vi.fn().mockResolvedValue({
        HorarioCorte: null,
        DiasPreparacion: 1,
        DiasEntregaFueraZona: null,
        ...opts.reparto,
      }),
    },
    zonaReparto: {
      findMany: vi.fn().mockResolvedValue(
        (opts.zonas ?? []).map((z) => ({
          Id: z.Id,
          Nombre: z.Nombre,
          DiasReparto: z.DiasReparto,
          Localidades: z.LocalidadIds.map((LocalidadId) => ({ LocalidadId })),
        })),
      ),
    },
    fechaSinReparto: { findMany: vi.fn().mockResolvedValue([]) },
    detallePedidoB2B: {
      findMany: vi.fn().mockResolvedValue([
        { Id: 100n, ArticuloId: 10n, CantidadPedida: "5", CantidadReservada: "5", PrecioUnitario: "10500" },
        { Id: 101n, ArticuloId: 11n, CantidadPedida: "2", CantidadReservada: "2", PrecioUnitario: "9000" },
      ]),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    articulo: { findMany: vi.fn().mockResolvedValue([]) },
    // Los cobros de la calle que esperan esta factura (SPEC-CALLE-003 D14)
    comprobante_CuentaCorriente: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ Estado: opts.estadoEnLock ?? pedido?.Estado ?? "PENDIENTE" }]),
  };
  return db;
}
type DbFalsa = ReturnType<typeof crearDb>;

/** `prepararVentaPedido` con los datos de siempre; cada test cambia lo suyo. */
function preparar(
  db: DbFalsa,
  cambios: { sucursalId?: number; datosVenta?: CreateComprobanteData; pedidoId?: number } = {},
) {
  return prepararVentaPedido(db as never, {
    tenantId: TENANT,
    usuarioId: USUARIO,
    sucursalId: cambios.sucursalId ?? DEPOSITO,
    pedidoId: cambios.pedidoId ?? 55,
    datosVenta: cambios.datosVenta ?? ventaBase(),
  });
}

const COMPROBANTE_B = { Id: 900n, Numero: 15, TipoComprobante: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  liberar.mockResolvedValue(undefined);
  crearOReutilizarEnlace.mockResolvedValue({ token: "TOKEN22CARACTERES_AAAA", creado: true });
  notificarAdministradores.mockResolvedValue(undefined);
});

// ---------------------------------------------------------------------------
// prepararVentaPedido: controles
// ---------------------------------------------------------------------------

describe("prepararVentaPedido: controles", () => {
  it("el pedido tiene que ser del comercio de la sesión (404)", async () => {
    const db = crearDb({ pedido: null });

    await expect(preparar(db)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
  });

  it.each(["PENDIENTE", "EN_REVISION"])("un pedido %s se puede facturar", async (estado) => {
    const db = crearDb({ pedido: pedidoBase({ Estado: estado }) });

    const r = await preparar(db);

    expect(r.pedido).toMatchObject({ id: 55, numeroTexto: "PED-000123", estado, tiendaTenantId: 3 });
  });

  it("un pedido ya facturado responde 409 con el texto de la spec", async () => {
    const db = crearDb({ pedido: pedidoBase({ Estado: "FACTURADO" }) });

    await expect(preparar(db)).rejects.toMatchObject({
      statusCode: 409,
      message: "Este pedido ya fue facturado",
    });
  });

  it.each([
    ["CANCELADO", "El pedido está cancelado: no se puede facturar"],
    ["RECHAZADO", "El pedido está rechazado: no se puede facturar"],
  ])("un pedido %s responde 409 con el texto de pantalla", async (estado, mensaje) => {
    const db = crearDb({ pedido: pedidoBase({ Estado: estado }) });

    await expect(preparar(db)).rejects.toMatchObject({ statusCode: 409, message: mensaje });
  });

  it.each([6, 7, 10])("el comprobante tipo %s no sirve para facturar un pedido (400)", async (tipo) => {
    const db = crearDb();

    await expect(preparar(db, { datosVenta: ventaBase({ tipoComprobante: tipo }) })).rejects.toMatchObject({
      statusCode: 400,
      message: "Un pedido se factura con factura, presupuesto o remito",
    });
  });

  it.each([1, 2, 3, 4, 5])("el comprobante tipo %s sirve para facturar un pedido", async (tipo) => {
    const db = crearDb();

    await expect(preparar(db, { datosVenta: ventaBase({ tipoComprobante: tipo }) })).resolves.toBeDefined();
  });

  it("la sucursal activa tiene que ser el depósito del pedido (400, D1)", async () => {
    const db = crearDb();

    await expect(preparar(db, { sucursalId: 5 })).rejects.toMatchObject({
      statusCode: 400,
      message: "Este pedido se factura desde Depósito Central. Cambiá de sucursal",
    });
  });

  it.each([
    ["otro cliente", 77],
    ["Consumidor Final", 0],
    ["sin cliente", null],
  ])("el cliente de la venta tiene que ser el del pedido: %s (400, R3)", async (_caso, clienteId) => {
    const db = crearDb();

    await expect(preparar(db, { datosVenta: ventaBase({ clienteId }) })).rejects.toMatchObject({
      statusCode: 400,
      message: "El cliente de la venta tiene que ser el del pedido",
    });
  });

  it("un renglón del pedido con otro precio pasa: precios con los permisos de siempre del POS (D2)", async () => {
    const db = crearDb();
    const datos = ventaBase({ detalles: [renglon(10, 5, 9_000, "Coca-Cola"), renglon(11, 1, 9_000, "Sprite")] });

    await expect(preparar(db, { datosVenta: datos })).resolves.toBeDefined();
  });

  it("un artículo agregado lleva el precio que calcula el POS (no se compara con el pedido)", async () => {
    const db = crearDb();
    const datos = ventaBase({ detalles: [renglon(10, 5, 10_500), renglon(12, 2, 7_777, "Fanta")] });

    await expect(preparar(db, { datosVenta: datos })).resolves.toBeDefined();
  });

  it("subir o bajar cantidades al precio del pedido pasa (D2)", async () => {
    const db = crearDb();
    const datos = ventaBase({ detalles: [renglon(10, 6, 10_500)] });

    await expect(preparar(db, { datosVenta: datos })).resolves.toBeDefined();
  });

  it("los controles no tocan nada: la base solo se lee", async () => {
    const db = crearDb();

    await preparar(db);

    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(liberar).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// prepararVentaPedido: opciones para crearVenta()
// ---------------------------------------------------------------------------

describe("prepararVentaPedido: opciones", () => {
  it.each(["CTA_CTE", "CONTRA_ENTREGA", "ANTICIPADO"])(
    "%s: descuenta stock con cualquier comprobante y nunca queda diferida (R9, D8)",
    async (condicion) => {
      const db = crearDb({ pedido: pedidoBase({ CondicionPago: condicion }) });

      const { opciones } = await preparar(db);

      expect(opciones.descuentaStock).toBe(true);
      expect(opciones.permitirDiferido).toBe(false);
      expect(typeof opciones.antesDeComprobante).toBe("function");
    },
  );

  it("CTA_CTE: vence con el plazo del cliente y exige la cuenta corriente activa", async () => {
    const db = crearDb({ pedido: pedidoBase({ CondicionPago: "CTA_CTE" }) });

    const { opciones } = await preparar(db);

    expect(opciones.vencimientoPago).toEqual({ tipo: "PLAZO_CLIENTE" });
    expect(opciones.permitirCtaCteSinActivar).toBeUndefined();
  });

  it("CONTRA_ENTREGA: sin vencimiento y deja usar la cuenta corriente sin activar (D3, D19)", async () => {
    const db = crearDb({ pedido: pedidoBase({ CondicionPago: "CONTRA_ENTREGA" }) });

    const { opciones } = await preparar(db);

    expect(opciones.vencimientoPago).toEqual({ tipo: "SIN_VENCIMIENTO" });
    expect(opciones.permitirCtaCteSinActivar).toBe(true);
  });

  it("ANTICIPADO: no pide vencimiento ni cuenta corriente sin activar (se cobra en la venta)", async () => {
    const db = crearDb({ pedido: pedidoBase({ CondicionPago: "ANTICIPADO" }) });

    const { opciones } = await preparar(db);

    expect(opciones.vencimientoPago).toBeUndefined();
    expect(opciones.permitirCtaCteSinActivar).toBeUndefined();
  });

  it("reservaPropia: lo reservado por artículo, sin los renglones sin reserva (D6)", async () => {
    const pedido = pedidoBase();
    pedido.Detalles[1].CantidadReservada = "0";
    const db = crearDb({ pedido });

    const { opciones } = await preparar(db);

    expect(opciones.reservaPropia).toEqual(new Map([[10, 5]]));
  });

  it("reservaPropia: dos renglones del mismo artículo suman su reserva (SPEC-PROV-013)", async () => {
    const pedido = pedidoBase();
    pedido.Detalles[1].ArticuloId = 10n;
    const db = crearDb({ pedido });

    const { opciones } = await preparar(db);

    expect(opciones.reservaPropia).toEqual(new Map([[10, 7]]));
  });

  it("reservaPropia: con un combo, la reserva va a sus componentes", async () => {
    const pedido = pedidoBase();
    pedido.Detalles[1] = {
      ...pedido.Detalles[1],
      ArticuloId: 50n,
      CantidadReservada: "2",
      Articulo: {
        EsCombo: true,
        ArticulosCombo: [
          { ComponenteId: 10n, CantidadRequerida: "3" },
          { ComponenteId: 60n, CantidadRequerida: "1" },
        ],
      },
    } as never;
    const db = crearDb({ pedido });

    const { opciones } = await preparar(db);

    // Coca-Cola: 5 propias + 2 combos × 3; el componente 60: 2 × 1; el combo en sí no cuenta
    expect(opciones.reservaPropia).toEqual(new Map([[10, 11], [60, 2]]));
  });
});

// ---------------------------------------------------------------------------
// antesDeComprobante
// ---------------------------------------------------------------------------

describe("antesDeComprobante", () => {
  it("bloquea la fila del pedido y libera su reserva antes de la venta (R4)", async () => {
    const db = crearDb();
    const { opciones } = await preparar(db);

    await opciones.antesDeComprobante!(db as never);

    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    const texto = String(db.$queryRaw.mock.calls[0][0].join("?"));
    expect(texto).toContain("FOR UPDATE");
    expect(texto).toContain('"PedidoB2B"');
    expect(liberar).toHaveBeenCalledTimes(2);
    expect(liberar).toHaveBeenCalledWith(db, { tenantId: 7n, articuloId: 10n, sucursalId: 2n, cantidad: 5 });
    expect(liberar).toHaveBeenCalledWith(db, { tenantId: 7n, articuloId: 11n, sucursalId: 2n, cantidad: 2 });
    expect(db.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { PedidoId: 55n },
      data: { CantidadReservada: 0 },
    });
  });

  it("si otro ya lo facturó, responde 409 y no libera nada", async () => {
    const db = crearDb({ estadoEnLock: "FACTURADO" });
    const { opciones } = await preparar(db);

    await expect(opciones.antesDeComprobante!(db as never)).rejects.toMatchObject({
      statusCode: 409,
      message: "Este pedido ya fue facturado",
    });
    expect(liberar).not.toHaveBeenCalled();
    expect(db.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("si lo cancelaron entre el control y el lock, responde el texto de pantalla", async () => {
    const db = crearDb({ estadoEnLock: "CANCELADO" });
    const { opciones } = await preparar(db);

    await expect(opciones.antesDeComprobante!(db as never)).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido está cancelado: no se puede facturar",
    });
    expect(liberar).not.toHaveBeenCalled();
  });

  it("si el pedido desapareció, 404", async () => {
    const db = crearDb();
    const { opciones } = await preparar(db);
    db.$queryRaw.mockResolvedValue([]);

    await expect(opciones.antesDeComprobante!(db as never)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("un pedido en revisión (sin reserva) no libera nada", async () => {
    const db = crearDb({ pedido: pedidoBase({ Estado: "EN_REVISION" }) });
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { Id: 100n, ArticuloId: 10n, CantidadReservada: "0" },
      { Id: 101n, ArticuloId: 11n, CantidadReservada: "0" },
    ]);
    const { opciones } = await preparar(db);

    await opciones.antesDeComprobante!(db as never);

    expect(liberar).not.toHaveBeenCalled();
    expect(db.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("la lectura de los renglones es del pedido bloqueado", async () => {
    const db = crearDb();
    const { opciones } = await preparar(db);

    await opciones.antesDeComprobante!(db as never);

    expect(db.detallePedidoB2B.findMany.mock.calls[0][0].where).toEqual({ PedidoId: 55n });
  });
});

// ---------------------------------------------------------------------------
// alConfirmar
// ---------------------------------------------------------------------------

/** Prepara, corre `antesDeComprobante` (como `crearVenta`) y devuelve lo necesario. */
async function confirmar(
  db: DbFalsa,
  cambios: { datosVenta?: CreateComprobanteData; comprobante?: typeof COMPROBANTE_B } = {},
) {
  const prep = await preparar(db, { datosVenta: cambios.datosVenta });
  await prep.opciones.antesDeComprobante!(db as never);
  await prep.alConfirmar(db as never, cambios.comprobante ?? COMPROBANTE_B);
  return prep;
}

describe("alConfirmar", () => {
  it("no se puede confirmar sin haber bloqueado el pedido (500)", async () => {
    const db = crearDb();
    const prep = await preparar(db);

    await expect(prep.alConfirmar(db as never, COMPROBANTE_B)).rejects.toMatchObject({ statusCode: 500 });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("guarda la CantidadFacturada de cada renglón; el que se quitó queda en 0 (R3)", async () => {
    const db = crearDb();
    // Coca-Cola 5 y se quita el Sprite
    await confirmar(db, { datosVenta: ventaBase({ detalles: [renglon(10, 5, 10_500)] }) });

    expect(db.detallePedidoB2B.update).toHaveBeenCalledTimes(1);
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadFacturada: 5 },
    });
  });

  it("el ejemplo de la spec: Sprite baja a 1", async () => {
    const db = crearDb();

    await confirmar(db);

    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({ where: { Id: 100n }, data: { CantidadFacturada: 5 } });
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({ where: { Id: 101n }, data: { CantidadFacturada: 1 } });
    expect(db.detallePedidoB2B.createMany).not.toHaveBeenCalled();
  });

  it("subir la cantidad por encima de lo pedido: pedido 5, facturado 6", async () => {
    const db = crearDb();

    await confirmar(db, { datosVenta: ventaBase({ detalles: [renglon(10, 6, 10_500), renglon(11, 2, 9_000)] }) });

    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({ where: { Id: 100n }, data: { CantidadFacturada: 6 } });
    // No se toca CantidadPedida: lo pedido queda como estaba
    for (const [arg] of db.detallePedidoB2B.update.mock.calls) {
      expect(arg.data).not.toHaveProperty("CantidadPedida");
    }
  });

  it("el mismo artículo en dos renglones suma lo facturado", async () => {
    const db = crearDb();

    await confirmar(db, {
      datosVenta: ventaBase({ detalles: [renglon(10, 3, 10_500), renglon(10, 2, 10_500), renglon(11, 2, 9_000)] }),
    });

    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({ where: { Id: 100n }, data: { CantidadFacturada: 5 } });
  });

  // SPEC-PROV-013 PD8: 10 en promoción a $800 y 2 a $1.000 del mismo artículo
  it.each<[string, Array<[number, number]>, number, number]>([
    ["todo como se pidió", [[10, 800], [2, 1000]], 10, 2],
    ["9 al precio de la promoción", [[9, 800], [2, 1000]], 9, 2],
    ["los renglones en otro orden", [[2, 1000], [9, 800]], 9, 2],
    ["menos del renglón común", [[10, 800], [1, 1000]], 10, 1],
    ["sin el renglón de la promoción", [[2, 1000]], 0, 2],
    ["sin el renglón común", [[10, 800]], 10, 0],
    ["más en promoción que lo pedido", [[13, 800], [2, 1000]], 13, 2],
    ["más a precio de lista que lo pedido", [[10, 800], [5, 1000]], 10, 5],
    ["precio de la promoción cambiado en caja", [[10, 750], [2, 1000]], 10, 2],
    ["los dos precios cambiados en caja", [[10, 700], [2, 900]], 10, 2],
    ["los dos cambiados y menos cantidad", [[11, 700]], 10, 1],
    ["agregado a otro precio: el sobrante va al último", [[10, 800], [2, 1000], [3, 1100]], 10, 5],
    ["por peso, sin error de coma flotante", [[9.1, 800], [0.1, 1000], [0.2, 1000]], 9.1, 0.3],
  ])("dos renglones del mismo artículo: %s", async (_caso, ventas, promo, comun) => {
    const db = crearDb();
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { Id: 100n, ArticuloId: 10n, CantidadPedida: "10", CantidadReservada: "10", PrecioUnitario: "800.00" },
      { Id: 101n, ArticuloId: 10n, CantidadPedida: "2", CantidadReservada: "2", PrecioUnitario: "1000.00" },
    ]);

    await confirmar(db, { datosVenta: ventaBase({ detalles: ventas.map(([c, p]) => renglon(10, c, p)) }) });

    const facturado = new Map(
      db.detallePedidoB2B.update.mock.calls.map(([a]) => [a.where.Id, a.data.CantidadFacturada]),
    );
    expect(facturado.get(100n) ?? 0).toBe(promo);
    expect(facturado.get(101n) ?? 0).toBe(comun);
    // Nada se pierde ni se cuenta dos veces, y no se crea un renglón agregado
    expect(promo + comun).toBeCloseTo(ventas.reduce((s, [c]) => s + c, 0), 3);
    expect(db.detallePedidoB2B.createMany).not.toHaveBeenCalled();
    // La reserva de los dos renglones se libera entera
    expect(liberar.mock.calls.map(([, p]) => p.cantidad)).toEqual([10, 2]);
  });

  it("dos renglones con el mismo precio: hasta lo pedido y el sobrante al último", async () => {
    const db = crearDb();
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { Id: 100n, ArticuloId: 10n, CantidadPedida: "10", CantidadReservada: "0", PrecioUnitario: "900" },
      { Id: 101n, ArticuloId: 10n, CantidadPedida: "2", CantidadReservada: "0", PrecioUnitario: "900" },
    ]);

    await confirmar(db, { datosVenta: ventaBase({ detalles: [renglon(10, 13, 900)] }) });

    expect(db.detallePedidoB2B.update.mock.calls.map(([a]) => a.data.CantidadFacturada)).toEqual([10, 3]);
  });

  it("un artículo agregado se suma como renglón marcado, con su foto y su precio (D5)", async () => {
    const db = crearDb();
    db.articulo.findMany.mockResolvedValue([
      {
        Id: 12n,
        Codigo: 1200,
        CodigoBarra: "7791200",
        CodigoBarraGenerado: true,
        Descripcion: "Fanta",
        Publicacion: { EstaEliminado: false, NombreUnidadVenta: "Caja", UnidadesPorBulto: 6 },
      },
    ]);

    await confirmar(db, {
      datosVenta: ventaBase({ detalles: [renglon(10, 5, 10_500), renglon(11, 2, 9_000), renglon(12, 2, 8_000, "Fanta")] }),
    });

    expect(db.articulo.findMany.mock.calls[0][0].where).toEqual({ Id: { in: [12n] }, TenantId: 7n });
    expect(db.detallePedidoB2B.createMany).toHaveBeenCalledWith({
      data: [
        {
          PedidoId: 55n,
          ArticuloId: 12n,
          CodigoSnapshot: 1200,
          DescripcionSnapshot: "Fanta",
          CodigoBarraSnapshot: "7791200",
          CodigoBarraGeneradoSnapshot: true,
          NombreUnidadVentaSnapshot: "Caja",
          UnidadesPorBultoSnapshot: 6,
          CantidadPedida: 0,
          CantidadReservada: 0,
          PrecioUnitario: 8_000,
          Subtotal: 16_000,
          CantidadFacturada: 2,
          AgregadoAlFacturar: true,
        },
      ],
    });
  });

  it("un agregado sin publicación lleva la unidad por defecto", async () => {
    const db = crearDb();
    db.articulo.findMany.mockResolvedValue([
      { Id: 12n, Codigo: 1200, CodigoBarra: "", Descripcion: "Fanta", Publicacion: null },
    ]);

    await confirmar(db, { datosVenta: ventaBase({ detalles: [renglon(10, 5, 10_500), renglon(12, 1, 8_000)] }) });

    expect(db.detallePedidoB2B.createMany.mock.calls[0][0].data[0]).toMatchObject({
      NombreUnidadVentaSnapshot: "Unidad",
      UnidadesPorBultoSnapshot: 1,
      // Sin el dato en el artículo, la foto queda en false como los pedidos viejos
      CodigoBarraGeneradoSnapshot: false,
    });
  });

  it("un agregado en dos renglones se suma en uno solo", async () => {
    const db = crearDb();
    db.articulo.findMany.mockResolvedValue([
      { Id: 12n, Codigo: 1200, CodigoBarra: "", Descripcion: "Fanta", Publicacion: null },
    ]);

    await confirmar(db, {
      datosVenta: ventaBase({ detalles: [renglon(10, 5, 10_500), renglon(12, 1, 8_000), renglon(12, 2, 8_000)] }),
    });

    const filas = db.detallePedidoB2B.createMany.mock.calls[0][0].data;
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ CantidadFacturada: 3, Subtotal: 24_000 });
  });

  it("un agregado que no es del comercio se rechaza (404) y no pasa el pedido a FACTURADO", async () => {
    const db = crearDb();
    db.articulo.findMany.mockResolvedValue([]);

    await expect(
      confirmar(db, { datosVenta: ventaBase({ detalles: [renglon(10, 5, 10_500), renglon(99, 1, 100)] }) }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("pasa el pedido a FACTURADO con la factura, quién facturó y el evento (T8, R2)", async () => {
    const db = crearDb();

    await confirmar(db);

    const { where, data } = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ Id: 55n, ProveedorTenantId: 7n, Estado: "PENDIENTE" });
    expect(data).toMatchObject({
      Estado: "FACTURADO",
      ComprobanteVentaId: 900n,
      UsuarioFacturacionId: 20n,
    });
    expect(data.FechaFacturacion).toBeInstanceOf(Date);
    // Estaba pendiente: no cuenta como aceptado ahora
    expect(data).not.toHaveProperty("FechaAceptacion");
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7n,
      PedidoId: 55n,
      Accion: "FACTURAR",
      EstadoAnterior: "PENDIENTE",
      EstadoNuevo: "FACTURADO",
      UsuarioId: 20n,
      ComprobanteId: 900n,
      VisibleTienda: true,
    });
  });

  it("un pedido en revisión cuenta como aceptado al facturarlo (D16)", async () => {
    const db = crearDb({ pedido: pedidoBase({ Estado: "EN_REVISION" }) });

    await confirmar(db);

    const { where, data } = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ Estado: "EN_REVISION" });
    expect(data).toMatchObject({ Estado: "FACTURADO", UsuarioAceptacionId: 20n });
    expect(data.FechaAceptacion).toBeInstanceOf(Date);
  });

  it.each([
    [1, true],
    [2, true],
    [3, true],
    [4, false],
    [5, false],
  ])("AvisoFacturaPendiente con el comprobante tipo %s: %s (solo lo fiscal espera a ARCA)", async (tipo, pendiente) => {
    const db = crearDb();

    await confirmar(db, {
      datosVenta: ventaBase({ tipoComprobante: tipo }),
      comprobante: { ...COMPROBANTE_B, TipoComprobante: tipo },
    });

    expect(db.pedidoB2B.updateMany.mock.calls[0][0].data.AvisoFacturaPendiente).toBe(pendiente);
  });

  it("si otro cambió el pedido a último momento, 409 y no queda el evento (R2)", async () => {
    const db = crearDb();
    const prep = await preparar(db);
    await prep.opciones.antesDeComprobante!(db as never);
    // La actualización condicional no encuentra el pedido en el estado que leyó
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });

    await expect(prep.alConfirmar(db as never, COMPROBANTE_B)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// avisarFactura
// ---------------------------------------------------------------------------

/** Pedido ya facturado, como lo lee `avisarFactura`. */
function pedidoFacturado(cambios: Record<string, unknown> = {}) {
  const pedido = {
    Id: 55n,
    NumeroPedido: 123,
    TiendaTenantId: 3n,
    FormaEntrega: "REPARTO",
    ComprobanteVentaId: 900n,
    AvisoFacturaPendiente: true,
    UsuarioFacturacionId: 20n,
    Deposito: { Nombre: "Depósito Central" },
    Detalles: [
      { DescripcionSnapshot: "Coca-Cola", CantidadPedida: "5", CantidadFacturada: "5", AgregadoAlFacturar: false },
      { DescripcionSnapshot: "Sprite", CantidadPedida: "2", CantidadFacturada: "1", AgregadoAlFacturar: false },
    ],
    ...cambios,
  };
  // Un artículo distinto por renglón, salvo que el test diga otra cosa
  return { ...pedido, Detalles: pedido.Detalles.map((d, i) => ({ ArticuloId: BigInt(i + 1), ...d })) };
}

function dbAviso(pedido: ReturnType<typeof pedidoFacturado> | null = pedidoFacturado()) {
  return crearDb({ pedido: pedido as never });
}

function avisar(db: DbFalsa, cambios: Partial<Parameters<typeof avisarFactura>[1]> = {}) {
  return avisarFactura(db as never, {
    pedidoId: 55,
    tenantId: TENANT,
    usuarioId: USUARIO,
    autorizado: true,
    origen: "https://app.puntox.test",
    ...cambios,
  });
}

describe("avisarFactura", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("factura autorizada: crea el link, avisa a la tienda con lo facturado y el link, y registra el evento", async () => {
    const db = dbAviso();

    const r = await avisar(db);

    expect(r).toEqual({ avisado: true, token: "TOKEN22CARACTERES_AAAA", tiendaNotificada: true });
    expect(crearOReutilizarEnlace).toHaveBeenCalledWith(900n, 7n, 20n);
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    const [tenantTienda, aviso] = notificarAdministradores.mock.calls[0];
    expect(tenantTienda).toBe(3n);
    expect(aviso).toMatchObject({
      tipo: "SUCCESS",
      titulo: "Pedido PED-000123 facturado",
      accionUrl: "/compras/marketplace/pedidos/55",
      entidadTipo: "PEDIDO_B2B",
      entidadId: "55",
    });
    expect(aviso.mensaje).toContain("Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega.");
    // Lo facturado frente a lo pedido: solo lo que cambió
    expect(aviso.mensaje).toContain("Cambios: Sprite: 1 de 2.");
    expect(aviso.mensaje).not.toContain("Coca-Cola");
    expect(aviso.mensaje).toContain("Factura: https://app.puntox.test/c/TOKEN22CARACTERES_AAAA");
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "AVISO_FACTURA",
      PedidoId: 55n,
      ComprobanteId: 900n,
      EstadoAnterior: null,
      EstadoNuevo: null,
    });
  });

  it("apaga AvisoFacturaPendiente con una actualización condicional", async () => {
    const db = dbAviso();

    await avisar(db);

    expect(db.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 55n, ProveedorTenantId: 7n, AvisoFacturaPendiente: true },
      data: { AvisoFacturaPendiente: false },
    });
  });

  it("si otra corrida ya avisó (la marca ya estaba apagada), no repite el aviso", async () => {
    const db = dbAviso();
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });

    const r = await avisar(db);

    expect(r).toEqual({ avisado: false, motivo: "YA_AVISADO" });
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("con la factura sin autorizar no hace nada: queda pendiente para la tarea diaria", async () => {
    const db = dbAviso();

    const r = await avisar(db, { autorizado: false });

    expect(r).toEqual({ avisado: false, motivo: "NO_AUTORIZADA" });
    expect(db.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(crearOReutilizarEnlace).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("una factura fiscal sin CAE: el link falla, no avisa, no apaga la marca y no lanza", async () => {
    const db = dbAviso();
    crearOReutilizarEnlace.mockRejectedValue(new Error("Esta factura todavía no tiene CAE"));

    const r = await avisar(db);

    expect(r).toEqual({ avisado: false, motivo: "ERROR" });
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("un comprobante que no es fiscal (la marca ya estaba apagada) avisa sin tocar la marca", async () => {
    const db = dbAviso(pedidoFacturado({ AvisoFacturaPendiente: false }));

    const r = await avisar(db);

    expect(r).toMatchObject({ avisado: true, tiendaNotificada: true });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("pedido para retirar: el aviso dice dónde", async () => {
    const db = dbAviso(pedidoFacturado({ FormaEntrega: "RETIRO" }));

    await avisar(db);

    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain(
      "Tu pedido PED-000123 fue facturado. Listo para retirar en Depósito Central.",
    );
  });

  it("sin tienda (el cliente no usa PuntoX): crea el link y registra el evento, pero no notifica", async () => {
    const db = dbAviso(pedidoFacturado({ TiendaTenantId: null }));

    const r = await avisar(db);

    expect(r).toEqual({ avisado: true, token: "TOKEN22CARACTERES_AAAA", tiendaNotificada: false });
    expect(crearOReutilizarEnlace).toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data.Accion).toBe("AVISO_FACTURA");
  });

  it("los artículos agregados y los quitados aparecen en el aviso", async () => {
    const db = dbAviso(
      pedidoFacturado({
        Detalles: [
          { DescripcionSnapshot: "Coca-Cola", CantidadPedida: "5", CantidadFacturada: "6", AgregadoAlFacturar: false },
          { DescripcionSnapshot: "Sprite", CantidadPedida: "2", CantidadFacturada: "0", AgregadoAlFacturar: false },
          { DescripcionSnapshot: "Fanta", CantidadPedida: "0", CantidadFacturada: "2", AgregadoAlFacturar: true },
        ],
      }),
    );

    await avisar(db);

    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain(
      "Coca-Cola: 6 (pediste 5), Sprite: sin facturar, Fanta: se agregó 2",
    );
  });

  it("dos renglones del mismo artículo se cuentan juntos en el aviso (SPEC-PROV-013)", async () => {
    const db = dbAviso(
      pedidoFacturado({
        Detalles: [
          { ArticuloId: 10n, DescripcionSnapshot: "Coca-Cola", CantidadPedida: "10", CantidadFacturada: "9", AgregadoAlFacturar: false },
          { ArticuloId: 10n, DescripcionSnapshot: "Coca-Cola", CantidadPedida: "2", CantidadFacturada: "2", AgregadoAlFacturar: false },
        ],
      }),
    );

    await avisar(db);

    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain("Cambios: Coca-Cola: 11 de 12.");
  });

  it("sin cambios, el aviso no trae el bloque de cambios", async () => {
    const db = dbAviso(
      pedidoFacturado({
        Detalles: [
          { DescripcionSnapshot: "Coca-Cola", CantidadPedida: "5", CantidadFacturada: "5", AgregadoAlFacturar: false },
        ],
      }),
    );

    await avisar(db);

    expect(notificarAdministradores.mock.calls[0][1].mensaje).not.toContain("Cambios");
  });

  it("el mensaje no pasa de 500 caracteres y siempre conserva el link", async () => {
    const detalles = Array.from({ length: 40 }, (_, i) => ({
      DescripcionSnapshot: `Artículo con un nombre bastante largo número ${i}`,
      CantidadPedida: "10",
      CantidadFacturada: "1",
      AgregadoAlFacturar: false,
    }));
    const db = dbAviso(pedidoFacturado({ Detalles: detalles }));

    await avisar(db);

    const { mensaje } = notificarAdministradores.mock.calls[0][1];
    expect(mensaje.length).toBeLessThanOrEqual(500);
    expect(mensaje).toContain("Factura: https://app.puntox.test/c/TOKEN22CARACTERES_AAAA");
    expect(mensaje).toContain("…");
  });

  it("la tarea diaria no manda usuario: usa el que facturó el pedido", async () => {
    const db = dbAviso();

    await avisar(db, { usuarioId: null });

    expect(crearOReutilizarEnlace).toHaveBeenCalledWith(900n, 7n, 20n);
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data.UsuarioId).toBeNull();
  });

  it("sin usuario y sin quién facturó, no puede crear el link: error al log, no lanza", async () => {
    const db = dbAviso(pedidoFacturado({ UsuarioFacturacionId: null }));

    const r = await avisar(db, { usuarioId: null });

    expect(r).toEqual({ avisado: false, motivo: "ERROR" });
    expect(crearOReutilizarEnlace).not.toHaveBeenCalled();
  });

  it("un pedido sin factura no avisa", async () => {
    const db = dbAviso(pedidoFacturado({ ComprobanteVentaId: null }));

    expect(await avisar(db)).toEqual({ avisado: false, motivo: "SIN_FACTURA" });
    expect(crearOReutilizarEnlace).not.toHaveBeenCalled();
  });

  it("un pedido de otro comercio no avisa: se lee filtrado por el tenant", async () => {
    const db = dbAviso(null);

    expect(await avisar(db)).toEqual({ avisado: false, motivo: "SIN_FACTURA" });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
  });

  it("si falla la notificación o la base, no lanza (la venta ya está hecha)", async () => {
    const db = dbAviso();
    notificarAdministradores.mockRejectedValue(new Error("boom"));

    await expect(avisar(db)).resolves.toEqual({ avisado: false, motivo: "ERROR" });

    db.pedidoB2B.findFirst.mockRejectedValue(new Error("base caída"));
    await expect(avisar(db)).resolves.toEqual({ avisado: false, motivo: "ERROR" });
  });
});

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

describe("textos del aviso", () => {
  it("reparto: te avisamos el día de entrega (D17)", () => {
    expect(textoAvisoFactura({ numeroTexto: "PED-000123", formaEntrega: "REPARTO" })).toBe(
      "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega",
    );
  });

  it("retiro: listo para retirar en la sucursal", () => {
    expect(
      textoAvisoFactura({ numeroTexto: "PED-000123", formaEntrega: "RETIRO", sucursalNombre: "Casa Central" }),
    ).toBe("Tu pedido PED-000123 fue facturado. Listo para retirar en Casa Central");
  });

  it("retiro sin sucursal conocida", () => {
    expect(textoAvisoFactura({ numeroTexto: "PED-000123", formaEntrega: "RETIRO" })).toBe(
      "Tu pedido PED-000123 fue facturado. Listo para retirar en el local",
    );
  });

  it("para compartir con un cliente sin PuntoX arranca con el comercio", () => {
    expect(
      textoAvisoFactura({ numeroTexto: "PED-000124", formaEntrega: "REPARTO", proveedorNombre: "Distribuidora Norte" }),
    ).toBe("Distribuidora Norte: tu pedido PED-000124 fue facturado. Te avisamos el día de entrega");
  });

  it("textoCambiosFactura: solo lo que cambió, vacío si no cambió nada", () => {
    expect(
      textoCambiosFactura([
        { descripcion: "Coca-Cola", pedida: 5, facturada: 5, agregado: false },
        { descripcion: "Sprite", pedida: 2, facturada: 1, agregado: false },
        { descripcion: "Fanta", pedida: 0, facturada: 2, agregado: true },
        { descripcion: "7Up", pedida: 3, facturada: 0, agregado: false },
        { descripcion: "Pepsi", pedida: 1, facturada: 4, agregado: false },
      ]),
    ).toBe("Sprite: 1 de 2, Fanta: se agregó 2, 7Up: sin facturar, Pepsi: 4 (pediste 1)");
    expect(textoCambiosFactura([{ descripcion: "Coca-Cola", pedida: 5, facturada: 5, agregado: false }])).toBe("");
    expect(textoCambiosFactura([])).toBe("");
  });

  it("urlFactura: con origen, sin la barra final; sin origen, el sitio de PuntoX", () => {
    expect(urlFactura("ABC", "https://app.puntox.test/")).toBe("https://app.puntox.test/c/ABC");
    expect(urlFactura("ABC", "http://localhost:3000")).toBe("http://localhost:3000/c/ABC");
    expect(urlFactura("ABC")).toMatch(/\/c\/ABC$/);
  });

  it("facturaLista: autorizada por ARCA o sin ARCA", () => {
    expect(facturaLista("Sí")).toBe(true);
    expect(facturaLista("No aplica")).toBe(true);
    for (const estado of ["No", "Pendiente", "Procesando", "Rechazada", "Por verificar", "Inconsistente", null, undefined]) {
      expect(facturaLista(estado)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// datosParaVenta
// ---------------------------------------------------------------------------

function pedidoParaPos(cambios: Record<string, unknown> = {}) {
  return {
    Id: 55n,
    NumeroPedido: 123,
    Estado: "PENDIENTE",
    CondicionPago: "CONTRA_ENTREGA",
    FormaEntrega: "RETIRO",
    Origen: "MARKETPLACE",
    Total: "61500",
    PersonaClienteId: 9n,
    DepositoId: 2n,
    Deposito: { Nombre: "Depósito Central" },
    Tienda: { Id: 3n, Nombre: "Almacén Don Pepe SRL" },
    PersonaCliente: {
      ActivarCtaCte: true,
      DiasPlazoPago: 15,
      ListaPrecio: { Id: 4n, Nombre: "Mayorista" },
      Persona: { Nombre: "Almacén Don Pepe", Apellido: "-" },
    },
    Detalles: [
      {
        ArticuloId: 10n,
        CodigoSnapshot: 1000,
        DescripcionSnapshot: "Coca-Cola",
        NombreUnidadVentaSnapshot: "Caja",
        CantidadPedida: "5",
        CantidadReservada: "3",
        PrecioUnitario: "10500",
        Subtotal: "52500",
        Articulo: { DescuentaStock: true },
      },
      {
        ArticuloId: 11n,
        CodigoSnapshot: 1100,
        DescripcionSnapshot: "Servicio de entrega",
        NombreUnidadVentaSnapshot: "Unidad",
        CantidadPedida: "1",
        CantidadReservada: "0",
        PrecioUnitario: "9000",
        Subtotal: "9000",
        Articulo: { DescuentaStock: false },
      },
    ],
    ...cambios,
  };
}

describe("datosParaVenta", () => {
  it("arma lo que el POS precarga: pedido, cliente, depósito, tienda y renglones", async () => {
    const db = crearDb({ pedido: pedidoParaPos() as never });

    const r = await datosParaVenta(db as never, { tenantId: TENANT, pedidoId: 55 });

    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
    expect(r).toEqual({
      pedido: {
        id: 55,
        numero: 123,
        numeroTexto: "PED-000123",
        estado: "PENDIENTE",
        facturable: true,
        condicionPago: "CONTRA_ENTREGA",
        formaEntrega: "RETIRO",
        origen: "MARKETPLACE",
        total: 61_500,
      },
      cliente: {
        id: 9,
        nombre: "Almacén Don Pepe",
        listaPrecio: { id: 4, nombre: "Mayorista" },
        activarCtaCte: true,
        diasPlazoPago: 15,
      },
      deposito: { id: 2, nombre: "Depósito Central" },
      tienda: { tenantId: 3, nombre: "Almacén Don Pepe SRL" },
      renglones: [
        {
          articuloId: 10,
          codigo: 1000,
          descripcion: "Coca-Cola",
          unidad: "Caja",
          cantidadPedida: 5,
          cantidadReservada: 3,
          precioUnitario: 10_500,
          subtotal: 52_500,
          descuentaStock: true,
        },
        {
          articuloId: 11,
          codigo: 1100,
          descripcion: "Servicio de entrega",
          unidad: "Unidad",
          cantidadPedida: 1,
          cantidadReservada: 0,
          precioUnitario: 9_000,
          subtotal: 9_000,
          descuentaStock: false,
        },
      ],
    });
  });

  it("informa la promoción solo en el renglón que la tiene (SPEC-PROV-013)", async () => {
    const pedido = pedidoParaPos();
    const [a, b] = pedido.Detalles;
    const db = crearDb({
      pedido: {
        ...pedido,
        Detalles: [{ ...a, Promocion: { Nombre: "Verano" } }, { ...b, ArticuloId: 10n, Promocion: null }],
      } as never,
    });

    const { renglones } = await datosParaVenta(db as never, { tenantId: TENANT, pedidoId: 55 });

    expect(renglones[0]).toMatchObject({ articuloId: 10, promocion: { nombre: "Verano" } });
    expect(renglones[1].articuloId).toBe(10);
    expect(renglones[1]).not.toHaveProperty("promocion");
  });

  it("un pedido sin tienda y sin lista de precios", async () => {
    const base = pedidoParaPos();
    const db = crearDb({
      pedido: pedidoParaPos({
        Tienda: null,
        PersonaCliente: { ...base.PersonaCliente, ListaPrecio: null, DiasPlazoPago: null },
      }) as never,
    });

    const r = await datosParaVenta(db as never, { tenantId: TENANT, pedidoId: 55 });

    expect(r.tienda).toBeNull();
    expect(r.cliente.listaPrecio).toBeNull();
    expect(r.cliente.diasPlazoPago).toBeNull();
  });

  it.each([
    ["PENDIENTE", true],
    ["EN_REVISION", true],
    ["FACTURADO", false],
    ["CANCELADO", false],
    ["RECHAZADO", false],
  ])("un pedido %s: facturable %s (no lanza)", async (estado, facturable) => {
    const db = crearDb({ pedido: pedidoParaPos({ Estado: estado }) as never });

    const r = await datosParaVenta(db as never, { tenantId: TENANT, pedidoId: 55 });

    expect(r.pedido).toMatchObject({ estado, facturable });
  });

  it("un pedido de otro comercio es 404", async () => {
    const db = crearDb({ pedido: null });

    await expect(datosParaVenta(db as never, { tenantId: TENANT, pedidoId: 55 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

// ---------------------------------------------------------------------------
// Fecha de entrega (SPEC-PROV-007)
// ---------------------------------------------------------------------------

/** Zona "Centro": martes y viernes, con la localidad 100 (la del cliente de la base falsa). */
const ZONA_CENTRO = { Id: 7n, Nombre: "Centro", DiasReparto: [2, 5], LocalidadIds: [100n] };
/** Corte a las 18 h y un día de preparación. */
const CORTE_18 = { HorarioCorte: "18:00", DiasPreparacion: 1 };
/** viernes 11/12/2026 19 h en Argentina (22 h UTC): ya pasó el corte. */
const VIERNES_19H = new Date("2026-12-11T22:00:00.000Z");
/** jueves 10/12/2026 11 h en Argentina (14 h UTC): antes del corte. */
const JUEVES_11H = new Date("2026-12-10T14:00:00.000Z");
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

describe("alConfirmar: fecha de entrega (SPEC-PROV-007 D8, R5)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("al facturar después del corte la fecha se corre para adelante y queda el hecho FECHA_ENTREGA", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(VIERNES_19H);
    const db = crearDb({
      pedido: pedidoBase({ FechaEntregaEstimada: dia("2026-12-11"), ZonaRepartoId: 7n }),
      zonas: [ZONA_CENTRO],
      reparto: CORTE_18,
    });

    await confirmar(db);

    // 1.ª actualización: el estado; 2.ª: la fecha y la zona
    expect(db.pedidoB2B.updateMany.mock.calls[0][0].data).toMatchObject({ Estado: "FACTURADO" });
    expect(db.pedidoB2B.updateMany.mock.calls[1][0]).toEqual({
      where: { Id: 55n, ProveedorTenantId: 7n },
      data: { FechaEntregaEstimada: dia("2026-12-15"), ZonaRepartoId: 7n },
    });
    const eventos = db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
    expect(eventos.map((e) => e.Accion)).toEqual(["FACTURAR", "FECHA_ENTREGA"]);
    expect(eventos[1]).toMatchObject({
      PedidoId: 55n,
      TenantId: 7n,
      UsuarioId: 20n,
      Detalle: "Del viernes 11/12 al martes 15/12",
    });
  });

  it("R5: si la fecha nueva sería anterior a la guardada, queda la guardada y no hay hecho", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUEVES_11H);
    const db = crearDb({
      pedido: pedidoBase({ FechaEntregaEstimada: dia("2026-12-15"), ZonaRepartoId: 7n }),
      zonas: [ZONA_CENTRO],
      reparto: CORTE_18,
    });

    await confirmar(db);

    expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
    expect(db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).toEqual(["FACTURAR"]);
  });

  it("si da el mismo día, no toca nada", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JUEVES_11H);
    const db = crearDb({
      pedido: pedidoBase({ FechaEntregaEstimada: dia("2026-12-11"), ZonaRepartoId: 7n }),
      zonas: [ZONA_CENTRO],
      reparto: CORTE_18,
    });

    await confirmar(db);

    expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
    expect(db.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
  });

  it("R6: un proveedor sin zonas factura igual que antes (sin fecha ni hecho)", async () => {
    const db = crearDb();

    await confirmar(db);

    expect(db.pedidoB2B.updateMany).toHaveBeenCalledTimes(1);
    expect(db.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data.Accion)).toEqual(["FACTURAR"]);
  });

  it("un pedido para retirar toma la fecha de retiro aunque no haya zonas (D11)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(VIERNES_19H);
    const db = crearDb({
      pedido: pedidoBase({ FormaEntrega: "RETIRO", FechaEntregaEstimada: dia("2026-12-12") }),
      reparto: CORTE_18,
    });

    await confirmar(db);

    // viernes 19 h: base sábado 12 + 1 día de preparación = domingo 13
    expect(db.pedidoB2B.updateMany.mock.calls[1][0].data).toEqual({
      FechaEntregaEstimada: dia("2026-12-13"),
      ZonaRepartoId: null,
    });
    expect(db.pedidoB2BEvento.create.mock.calls[1][0].data).toMatchObject({
      Accion: "FECHA_ENTREGA",
      Detalle: "Del sábado 12/12 al domingo 13/12",
    });
  });
});

describe("avisarFactura: día de entrega (SPEC-PROV-007 D8, corrección 2)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  const mensaje = () => notificarAdministradores.mock.calls[0][1].mensaje as string;

  it("reparto con fecha: 'Llega el martes 15/12'", async () => {
    const db = dbAviso(pedidoFacturado({ FechaEntregaEstimada: dia("2026-12-15") }));
    db.pedidoB2BEvento.findMany.mockResolvedValue([{ Id: 10n, Accion: "FACTURAR" }]);

    await avisar(db);

    expect(mensaje()).toContain("Tu pedido PED-000123 fue facturado. Llega el martes 15/12.");
    expect(mensaje()).not.toContain("Te avisamos");
    expect(db.pedidoB2BEvento.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n,
      PedidoId: 55n,
      Accion: { in: ["FACTURAR", "FECHA_ENTREGA"] },
    });
  });

  it("si la fecha se corrió al facturar, lo cuenta", async () => {
    const db = dbAviso(pedidoFacturado({ FechaEntregaEstimada: dia("2026-12-17") }));
    db.pedidoB2BEvento.findMany.mockResolvedValue([
      { Id: 10n, Accion: "FACTURAR" },
      { Id: 11n, Accion: "FECHA_ENTREGA" },
    ]);

    await avisar(db);

    expect(mensaje()).toContain(
      "Tu pedido PED-000123 fue facturado. Cambió la fecha de entrega: ahora llega el jueves 17/12.",
    );
  });

  it("retiro con fecha: 'Listo para retirar en Depósito Central desde el martes 15/12'", async () => {
    const db = dbAviso(pedidoFacturado({ FormaEntrega: "RETIRO", FechaEntregaEstimada: dia("2026-12-15") }));

    await avisar(db);

    expect(mensaje()).toContain(
      "Tu pedido PED-000123 fue facturado. Listo para retirar en Depósito Central desde el martes 15/12.",
    );
  });

  it("R6: sin fecha, los textos de siempre y sin leer el historial", async () => {
    const reparto = dbAviso();
    await avisar(reparto);
    expect(mensaje()).toContain("fue facturado. Te avisamos el día de entrega.");
    expect(reparto.pedidoB2BEvento.findMany).not.toHaveBeenCalled();

    vi.clearAllMocks();
    notificarAdministradores.mockResolvedValue(undefined);
    crearOReutilizarEnlace.mockResolvedValue({ token: "TOKEN22CARACTERES_AAAA", creado: true });
    const retiro = dbAviso(pedidoFacturado({ FormaEntrega: "RETIRO" }));
    await avisar(retiro);
    expect(mensaje()).toContain("fue facturado. Listo para retirar en Depósito Central.");
  });
});

describe("textoAvisoFactura con fecha de entrega", () => {
  const base = { numeroTexto: "PED-000123" };

  it("reparto: llega el día; con cambio, ahora llega", () => {
    expect(textoAvisoFactura({ ...base, formaEntrega: "REPARTO", fechaEntrega: "2026-12-15", fechaCambio: false })).toBe(
      "Tu pedido PED-000123 fue facturado. Llega el martes 15/12",
    );
    expect(textoAvisoFactura({ ...base, formaEntrega: "REPARTO", fechaEntrega: "2026-12-17", fechaCambio: true })).toBe(
      "Tu pedido PED-000123 fue facturado. Cambió la fecha de entrega: ahora llega el jueves 17/12",
    );
  });

  it("retiro: desde el día, con el nombre de la sucursal", () => {
    expect(
      textoAvisoFactura({ ...base, formaEntrega: "RETIRO", sucursalNombre: "Casa Central", fechaEntrega: "2026-12-15" }),
    ).toBe("Tu pedido PED-000123 fue facturado. Listo para retirar en Casa Central desde el martes 15/12");
    expect(
      textoAvisoFactura({
        ...base,
        formaEntrega: "RETIRO",
        sucursalNombre: "Casa Central",
        fechaEntrega: "2026-12-17",
        fechaCambio: true,
      }),
    ).toBe("Tu pedido PED-000123 fue facturado. Cambió la fecha: listo para retirar en Casa Central desde el jueves 17/12");
  });

  it("sin fecha (null) o sin cambio informado, los textos de siempre", () => {
    expect(textoAvisoFactura({ ...base, formaEntrega: "REPARTO", fechaEntrega: null, fechaCambio: true })).toBe(
      "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega",
    );
    expect(
      textoAvisoFactura({ ...base, formaEntrega: "RETIRO", sucursalNombre: "Casa Central", fechaEntrega: null }),
    ).toBe("Tu pedido PED-000123 fue facturado. Listo para retirar en Casa Central");
  });

  it("para compartir con un cliente sin PuntoX arranca con el comercio y dice el día", () => {
    expect(
      textoAvisoFactura({
        ...base,
        formaEntrega: "REPARTO",
        proveedorNombre: "Distribuidora Norte",
        fechaEntrega: "2026-12-15",
      }),
    ).toBe("Distribuidora Norte: tu pedido PED-000123 fue facturado. Llega el martes 15/12");
  });
});

describe("huboCorrimientoAlFacturar", () => {
  it("hay un FECHA_ENTREGA después del último FACTURAR", () => {
    expect(
      huboCorrimientoAlFacturar([
        { Id: 12n, Accion: "FECHA_ENTREGA" },
        { Id: 10n, Accion: "FACTURAR" },
      ]),
    ).toBe(true);
  });

  it("un FECHA_ENTREGA anterior a la factura (al aceptar, al cambiar la forma) no cuenta", () => {
    expect(
      huboCorrimientoAlFacturar([
        { Id: 3n, Accion: "FECHA_ENTREGA" },
        { Id: 10n, Accion: "FACTURAR" },
      ]),
    ).toBe(false);
  });

  it("sin factura o sin historial, no hubo corrimiento", () => {
    expect(huboCorrimientoAlFacturar([{ Id: 3n, Accion: "FECHA_ENTREGA" }])).toBe(false);
    expect(huboCorrimientoAlFacturar([])).toBe(false);
  });

  it("acepta ids numéricos", () => {
    expect(
      huboCorrimientoAlFacturar([
        { Id: 1, Accion: "FACTURAR" },
        { Id: 2, Accion: "FECHA_ENTREGA" },
      ]),
    ).toBe(true);
  });
});

describe("cantidades a 3 decimales (SPEC-STOCK-002, R4)", () => {
  it("un artículo por peso agregado en dos renglones guarda la misma cantidad que la factura", async () => {
    const db = crearDb();
    db.articulo.findMany.mockResolvedValue([
      { Id: 12n, Codigo: 1200, CodigoBarra: "", Descripcion: "Queso", Publicacion: null },
    ]);

    await confirmar(db, {
      datosVenta: ventaBase({
        detalles: [renglon(10, 5, 10_500), renglon(12, 0.355, 10_000), renglon(12, 0.355, 10_000)],
      }),
    });

    const filas = db.detallePedidoB2B.createMany.mock.calls[0][0].data;
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ CantidadPedida: 0, CantidadFacturada: 0.71, Subtotal: 7_100 });
  });

  it("un renglón del pedido repetido en la venta suma sin error de coma flotante", async () => {
    const db = crearDb();

    await confirmar(db, {
      datosVenta: ventaBase({ detalles: [renglon(10, 0.1, 10_000), renglon(10, 0.255, 10_000)] }),
    });

    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 100n },
      data: { CantidadFacturada: 0.355 },
    });
  });

  it("reservaPropia: la reserva de un componente conserva el tercer decimal", async () => {
    const pedido = pedidoBase();
    pedido.Detalles[0].CantidadReservada = "0.055";
    pedido.Detalles[1] = {
      ...pedido.Detalles[1],
      ArticuloId: 50n,
      CantidadReservada: "3",
      Articulo: { EsCombo: true, ArticulosCombo: [{ ComponenteId: 10n, CantidadRequerida: "0.100" }] },
    } as never;

    const { opciones } = await preparar(crearDb({ pedido }));

    expect(opciones.reservaPropia).toEqual(new Map([[10, 0.355]]));
  });
});

// ---------------------------------------------------------------------------
// Ya entregado en el momento (SPEC-CALLE-002 D9, T9, PQ3)
// ---------------------------------------------------------------------------

describe("un pedido ya entregado en el momento", () => {
  const ENTREGA = new Date("2026-12-28T15:00:00Z");
  /** Se entregaron 4 Coca-Cola de 5 y ninguna Sprite. */
  const entregado = (cambios: Record<string, unknown> = {}) => {
    const base = pedidoBase();
    return pedidoBase({
      EntregadoEnCalle: true,
      FechaEntregaCalle: ENTREGA,
      EntregadoPorUsuarioId: 31n,
      Detalles: base.Detalles.map((d, i) => ({ ...d, CantidadReservada: ["4", "0"][i], CantidadEntregada: ["4", "0"][i] })),
      ...cambios,
    });
  };
  const CTA_CTE = [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 42_000 }];
  const venta = (cambios: Partial<CreateComprobanteData> = {}) =>
    ventaBase({ detalles: [renglon(10, 4, 10_500, "Coca-Cola")], formasPago: CTA_CTE as never, ...cambios });
  const base = (pedido = entregado()) => {
    const db = crearDb({ pedido });
    db.$queryRaw.mockResolvedValue([{ Estado: "PENDIENTE", EntregadoEnCalle: true }]);
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { Id: 100n, ArticuloId: 10n, CantidadPedida: "5", CantidadReservada: "4", CantidadEntregada: "4", PrecioUnitario: "10500" },
      { Id: 101n, ArticuloId: 11n, CantidadPedida: "2", CantidadReservada: "0", CantidadEntregada: "0", PrecioUnitario: "9000" },
    ]);
    return db;
  };

  it("se factura tal cual y pasa directo a ENTREGADO, con la fecha y quién lo entregó", async () => {
    const db = base();
    const prep = await preparar(db, { datosVenta: venta() });
    await prep.opciones.antesDeComprobante!(db as never);
    await prep.alConfirmar(db as never, COMPROBANTE_B);

    expect(prep.opciones.descuentaStock).toBe(true);
    expect(liberar.mock.calls.map(([, p]) => p.cantidad)).toEqual([4]);
    expect(db.pedidoB2B.updateMany.mock.calls[0][0].data).toMatchObject({
      Estado: "ENTREGADO",
      ComprobanteVentaId: 900n,
      FechaEntrega: ENTREGA,
      UsuarioEntregaId: 31n,
    });
    // La fecha de entrega ya no corre
    expect(db.zonaReparto.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ["otra cantidad", { detalles: [renglon(10, 5, 10_500)] }],
    ["otro precio", { detalles: [renglon(10, 4, 10_000)] }],
    ["un artículo de más", { detalles: [renglon(10, 4, 10_500), renglon(11, 1, 9_000)] }],
    ["otro artículo", { detalles: [renglon(12, 4, 10_500)] }],
    ["descuento general", { descuento: 10 }],
    ["descuento en el renglón", { detalles: [{ ...renglon(10, 4, 10_500), subtotal: 40_000 }] }],
    ["pago en efectivo", { formasPago: [{ tipoPago: 1, monto: 42_000 }] as never }],
  ])("%s: 400 y no toca nada (PQ3)", async (_caso, cambios) => {
    const db = base();
    await expect(preparar(db, { datosVenta: venta(cambios) })).rejects.toMatchObject({
      statusCode: 400,
      details: { codigo: "YA_ENTREGADO" },
    });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it.each(["CONTRA_ENTREGA", "ANTICIPADO"])("%s: lo que no se cobró vence el día de la entrega", async (condicion) => {
    const { opciones } = await preparar(base(entregado({ CondicionPago: condicion })), { datosVenta: venta() });
    expect(opciones.vencimientoPago).toEqual({ tipo: "FECHA", fecha: "2026-12-28" });
    expect(opciones.permitirCtaCteSinActivar).toBe(true);
  });

  it("CTA_CTE: vence con el plazo del cliente", async () => {
    const { opciones } = await preparar(base(), { datosVenta: venta() });
    expect(opciones.vencimientoPago).toEqual({ tipo: "PLAZO_CLIENTE" });
  });

  it("si se entregó o se deshizo mientras se facturaba, 409", async () => {
    const seDeshizo = base();
    const a = await preparar(seDeshizo, { datosVenta: venta() });
    seDeshizo.$queryRaw.mockResolvedValue([{ Estado: "PENDIENTE", EntregadoEnCalle: false }]);
    await expect(a.opciones.antesDeComprobante!(seDeshizo as never)).rejects.toMatchObject({ statusCode: 409 });

    const seEntrego = crearDb();
    const b = await preparar(seEntrego);
    seEntrego.$queryRaw.mockResolvedValue([{ Estado: "PENDIENTE", EntregadoEnCalle: true }]);
    await expect(b.opciones.antesDeComprobante!(seEntrego as never)).rejects.toMatchObject({ statusCode: 409 });
    expect(liberar).not.toHaveBeenCalled();
  });

  it("si se volvió a entregar otra cantidad en el medio, tampoco pasa", async () => {
    const db = base();
    const prep = await preparar(db, { datosVenta: venta() });
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { Id: 100n, ArticuloId: 10n, CantidadPedida: "5", CantidadReservada: "3", CantidadEntregada: "3", PrecioUnitario: "10500" },
    ]);
    await expect(prep.opciones.antesDeComprobante!(db as never)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("datosParaVenta trae solo lo entregado, cuándo y lo que ya se cobró", async () => {
    const db = base();
    const pos = pedidoParaPos({ EntregadoEnCalle: true, FechaEntregaCalle: ENTREGA });
    db.pedidoB2B.findFirst.mockResolvedValue({
      ...pos,
      Detalles: pos.Detalles.map((d, i) => ({ ...d, CantidadEntregada: ["2", "0"][i] })),
    });
    const comprobante = { findMany: vi.fn(), aggregate: vi.fn().mockResolvedValue({ _sum: { Total: "10000" } }) };

    const r = await datosParaVenta({ ...db, comprobante } as never, { tenantId: TENANT, pedidoId: 55 });

    expect(r.pedido.entregado).toEqual({ fecha: ENTREGA, cobrado: 10_000 });
    expect(r.renglones).toHaveLength(1);
    expect(r.renglones[0]).toMatchObject({ cantidadPedida: 5, cantidadEntregada: 2, subtotal: 21_000 });
  });

  it("avisa a la tienda que ya lo recibió, y a quien lo entregó que la factura está lista (D14)", async () => {
    const db = dbAviso(pedidoFacturado({ EntregadoEnCalle: true, EntregadoPorUsuarioId: 31n }));
    await avisar(db);

    expect(notificarAdministradores.mock.calls[0][1].mensaje).toContain("Ya lo recibiste");
    expect(notificarUsuarios).toHaveBeenCalledWith(
      7n,
      [31n],
      expect.objectContaining({
        titulo: "La factura del pedido PED-000123 está lista",
        accionUrl: "/calle/pedidos/55",
      }),
    );
  });
});
