/**
 * Tests de pagos y NC por registrar (SPEC-PROV-009, T07, PD9, D16, D21, D24, R11).
 * Prisma, la lectura del proveedor y los núcleos de compras van mockeados: se prueba la lógica de
 * pendientes, los dos registros y que lo registrado no vuelve a aparecer (R11).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { registrarPagoProveedor } from "@/lib/compras/registrarPagoProveedor";
import { crearNotaCreditoProveedor } from "@/lib/compras/notaCreditoProveedor";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { AppErrorClass } from "@/lib/errors/types";
import {
  calcularPagoPendiente,
  calcularPendientes,
  ncIdDeObservacion,
  observacionNcProveedor,
  registrarNcPendiente,
  registrarPagoPendiente,
  type DbPendientes,
} from "./pendientes";
import {
  leerFacturaDelPedido,
  type CobroLeido,
  type LecturaFactura,
  type NotaCreditoLeida,
} from "./lectura";

vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/compras/registrarPagoProveedor", () => ({ registrarPagoProveedor: vi.fn() }));
vi.mock("@/lib/compras/notaCreditoProveedor", () => ({ crearNotaCreditoProveedor: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn(), bloquearClave: vi.fn() }));
vi.mock("@/lib/vinculos/proveedorLocal", () => ({ resolverProveedorLocal: vi.fn() }));
vi.mock("./lectura", () => ({ leerFacturaDelPedido: vi.fn() }));

const TIENDA = 7n;
const PROVEEDOR_TENANT = 90;
const PROVEEDOR_LOCAL = 55;
const PEDIDO = 123n;
const COMPRA = 400;

// ---------------------------------------------------------------------------
// Armado de datos
// ---------------------------------------------------------------------------

function cobro(
  id: number | null,
  tipoPago: number,
  monto: number,
  extra: Partial<CobroLeido> = {},
): CobroLeido {
  return {
    id,
    fecha: new Date("2026-12-10T12:00:00Z"),
    tipoPago,
    medio: "x",
    monto,
    formas: [{ tipoPago, medio: "x", monto }],
    alFacturar: id === null,
    ...extra,
  };
}

function nc(id: number, extra: Partial<NotaCreditoLeida> = {}): NotaCreditoLeida {
  return {
    id,
    origen: "PARADA",
    esDevolucion: false,
    tipoTexto: "Nota de Crédito",
    puntoVenta: 3,
    numero: String(880 + id).padStart(8, "0"),
    numeroTexto: `0003-${String(880 + id).padStart(8, "0")}`,
    fecha: new Date("2026-12-11T12:00:00Z"),
    total: 24000,
    renglones: [
      { articuloId: 800, cantidad: 2, precio: 12000, subtotal: 24000, subtotalConDescuento: 24000 },
    ],
    ...extra,
  };
}

function lectura(extra: Partial<LecturaFactura> = {}, pedido: Partial<LecturaFactura["pedido"]> = {}): LecturaFactura {
  return {
    pedido: {
      id: Number(PEDIDO),
      estado: "ENTREGADO",
      proveedorTenantId: PROVEEDOR_TENANT,
      sucursalEntregaId: 3,
      recepcionConfirmada: true,
      fechaRecepcion: new Date("2026-12-12T12:00:00Z"),
      comprobanteCompraId: COMPRA,
      estadoDiferencia: null,
      comentarioRechazo: null,
      recepcionContada: true,
      fechaConteo: null,
      renglones: [
        {
          detalleId: 1,
          articuloId: 800,
          codigo: 15,
          descripcion: "Gaseosa 500 ml",
          codigoBarra: "7790000000001",
          codigoBarraGenerado: false,
          unidadVenta: { nombre: "Caja x 12", unidades: 12 },
          precioUnitario: 12000,
          cantidadFacturada: 3,
          cantidadEntregada: 3,
          cantidadRecibida: 3,
          motivo: null,
          comentario: null,
        },
      ],
      ...pedido,
    },
    factura: null,
    notasCredito: [],
    ncPorEmitir: [],
    cobros: [],
    estadoPago: null,
    saldoTienda: 36000,
    ...extra,
  };
}

/** Lo que "hay en la base" de la tienda: los registros se suman acá, así R11 se prueba de punta a punta. */
interface Estado {
  lectura: LecturaFactura;
  filasPedido: { Id: bigint }[];
  formasDeLaCompra: number[];
  pagosTipo9: number[];
  observacionesNc: string[];
  asociaciones: { ArticuloProveedorId: bigint; ArticuloId: bigint; Factor: number }[];
}

let estado: Estado;
let tx: ReturnType<typeof crearTx>;

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => estado.filasPedido),
    proveedor: {
      findFirst: vi.fn(async () => ({ Id: BigInt(PROVEEDOR_LOCAL), RazonSocial: "Distribuidora Norte" })),
    },
    formaPago: { findMany: vi.fn(async () => estado.formasDeLaCompra.map((Monto) => ({ Monto }))) },
    comprobante_CtaCteProveedor: {
      findMany: vi.fn(async () => estado.pagosTipo9.map((Total) => ({ Comprobante: { Total } }))),
    },
    comprobante_Compra: {
      findMany: vi.fn(async () => estado.observacionesNc.map((Observacion) => ({ Observacion }))),
    },
    asociacionArticuloProveedor: { findMany: vi.fn(async () => estado.asociaciones) },
  };
}

const comoDb = (t: ReturnType<typeof crearTx>) => t as unknown as DbPendientes;

async function falla(promesa: Promise<unknown>): Promise<AppErrorClass> {
  try {
    await promesa;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("Tendría que haber fallado");
}

beforeEach(() => {
  vi.resetAllMocks();
  estado = {
    lectura: lectura(),
    filasPedido: [{ Id: PEDIDO }],
    formasDeLaCompra: [],
    pagosTipo9: [],
    observacionesNc: [],
    asociaciones: [{ ArticuloProveedorId: 800n, ArticuloId: 5000n, Factor: 12 }],
  };
  tx = crearTx();
  vi.mocked(leerFacturaDelPedido).mockImplementation((async () => estado.lectura) as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: unknown) => Promise<unknown>) =>
    cb(tx)) as never);
  vi.mocked(resolverProveedorLocal).mockResolvedValue({ proveedorId: PROVEEDOR_LOCAL, origen: "EXISTENTE" });
  vi.mocked(configurarTimeoutLocks).mockResolvedValue(undefined);
  vi.mocked(registrarPagoProveedor).mockImplementation((async (p: { monto: number }) => {
    estado.pagosTipo9.push(p.monto);
    return { Id: 900n };
  }) as never);
  vi.mocked(crearNotaCreditoProveedor).mockImplementation((async (p: { observacion: string }) => {
    estado.observacionesNc.push(p.observacion);
    return { Id: 901n };
  }) as never);
});

// ---------------------------------------------------------------------------
// Convención de la observación
// ---------------------------------------------------------------------------

describe("observacionNcProveedor / ncIdDeObservacion", () => {
  it("arma 'NC {numero} de {proveedor} [nc:{id}]' y se lee de vuelta", () => {
    const texto = observacionNcProveedor({ numero: "0003-00000890", proveedor: "Distribuidora Norte", ncId: 17 });
    expect(texto).toBe("NC 0003-00000890 de Distribuidora Norte [nc:17]");
    expect(ncIdDeObservacion(texto)).toBe(17);
  });

  it("acepta el id como bigint o texto", () => {
    expect(observacionNcProveedor({ numero: "1", proveedor: "P", ncId: 5n })).toBe("NC 1 de P [nc:5]");
    expect(ncIdDeObservacion(observacionNcProveedor({ numero: "1", proveedor: "P", ncId: "42" }))).toBe(42);
  });

  it("recorta el proveedor para que la marca entre en los 300 caracteres de la columna", () => {
    const texto = observacionNcProveedor({ numero: "0003-00000890", proveedor: "X".repeat(400), ncId: 123456 });
    expect(texto.length).toBeLessThanOrEqual(300);
    expect(ncIdDeObservacion(texto.slice(0, 300))).toBe(123456);
  });

  it("saca los corchetes del número y del proveedor: no pueden falsificar la marca", () => {
    const texto = observacionNcProveedor({ numero: "[nc:99]", proveedor: "Tienda [nc:98]", ncId: 7 });
    expect(texto.match(/\[nc:/g)).toHaveLength(1);
    expect(ncIdDeObservacion(texto)).toBe(7);
  });

  it("sin marca (o vacía) devuelve null", () => {
    expect(ncIdDeObservacion(null)).toBeNull();
    expect(ncIdDeObservacion(undefined)).toBeNull();
    expect(ncIdDeObservacion("")).toBeNull();
    expect(ncIdDeObservacion("NC 0003-00000890 de Distribuidora Norte")).toBeNull();
    expect(ncIdDeObservacion("[nc:12] y algo más")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Pago pendiente (puro)
// ---------------------------------------------------------------------------

describe("calcularPagoPendiente (D21)", () => {
  it("sin cobros no hay nada", () => {
    expect(calcularPagoPendiente({ cobros: [], pagadoPorLaTienda: 0 })).toBeNull();
  });

  it("lo cobrado y no pagado por la tienda es el pago, con el medio y el recibo del cobro", () => {
    const pago = calcularPagoPendiente({
      cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 100000)],
      pagadoPorLaTienda: 0,
    });
    expect(pago).toMatchObject({
      monto: 100000,
      tipoPago: TIPO_PAGO.EFECTIVO,
      medio: "Efectivo",
      cobroProveedorId: 31,
    });
  });

  it("lo que la tienda ya pagó se resta; si queda en 0, no hay pago", () => {
    const cobros = [cobro(null, TIPO_PAGO.EFECTIVO, 36000)];
    expect(calcularPagoPendiente({ cobros, pagadoPorLaTienda: 36000 })).toBeNull();
    expect(calcularPagoPendiente({ cobros, pagadoPorLaTienda: 40000 })).toBeNull();
    expect(calcularPagoPendiente({ cobros, pagadoPorLaTienda: 30000 })?.monto).toBe(6000);
  });

  it("usa el medio del último cobro no cubierto", () => {
    const cobros = [
      cobro(null, TIPO_PAGO.EFECTIVO, 20000),
      cobro(40, TIPO_PAGO.TRANSFERENCIA, 5000),
    ];
    // La tienda ya pagó lo cobrado al facturar: queda la transferencia del recibo
    const pago = calcularPagoPendiente({ cobros, pagadoPorLaTienda: 20000 });
    expect(pago).toMatchObject({ monto: 5000, tipoPago: TIPO_PAGO.TRANSFERENCIA, medio: "Transferencia", cobroProveedorId: 40 });
  });

  it("con dos cobros sin cubrir, el medio y el recibo son los del más nuevo", () => {
    const cobros = [cobro(41, TIPO_PAGO.EFECTIVO, 100), cobro(42, TIPO_PAGO.CHEQUE, 200)];
    const pago = calcularPagoPendiente({ cobros, pagadoPorLaTienda: 0 });
    expect(pago).toMatchObject({ monto: 300, tipoPago: TIPO_PAGO.CHEQUE, cobroProveedorId: 42 });
  });

  it("un pago parcial cubre primero el cobro más viejo", () => {
    const cobros = [cobro(41, TIPO_PAGO.EFECTIVO, 100), cobro(42, TIPO_PAGO.CHEQUE, 200)];
    const pago = calcularPagoPendiente({ cobros, pagadoPorLaTienda: 150 });
    expect(pago).toMatchObject({ monto: 150, tipoPago: TIPO_PAGO.CHEQUE, cobroProveedorId: 42 });
  });

  it("lo cobrado al facturar no tiene recibo: cobroProveedorId es null", () => {
    const pago = calcularPagoPendiente({
      cobros: [cobro(null, TIPO_PAGO.EFECTIVO, 36000)],
      pagadoPorLaTienda: 0,
    });
    expect(pago?.cobroProveedorId).toBeNull();
  });

  it("la cuenta corriente de un cobro no es plata", () => {
    const cobros = [
      cobro(41, TIPO_PAGO.EFECTIVO, 1000, {
        formas: [
          { tipoPago: TIPO_PAGO.EFECTIVO, medio: "Efectivo", monto: 600 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, medio: "Cuenta Corriente", monto: 400 },
        ],
      }),
    ];
    expect(calcularPagoPendiente({ cobros, pagadoPorLaTienda: 0 })?.monto).toBe(600);
  });

  it("calcula en centavos (sin errores de coma flotante)", () => {
    const cobros = [cobro(41, TIPO_PAGO.EFECTIVO, 0.3)];
    expect(calcularPagoPendiente({ cobros, pagadoPorLaTienda: 0.1 + 0.2 })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// calcularPendientes
// ---------------------------------------------------------------------------

describe("calcularPendientes", () => {
  it("sin recepción confirmada no hay pagos ni NC por registrar, pero sí el saldo", async () => {
    estado.lectura = lectura(
      { cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 1000)], notasCredito: [nc(10)] },
      { recepcionConfirmada: false },
    );
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r).toMatchObject({
      recepcionConfirmada: false,
      pago: null,
      notasCredito: [],
      saldoSegunProveedor: { proveedor: "Distribuidora Norte", saldo: 36000 },
    });
    // Ni siquiera mira lo que la tienda registró
    expect(tx.formaPago.findMany).not.toHaveBeenCalled();
  });

  it("recibido sin cargar la compra: la tienda lo lleva a mano, no hay pendientes", async () => {
    estado.lectura = lectura(
      { cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 1000)], notasCredito: [nc(10)] },
      { comprobanteCompraId: null },
    );
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.recepcionConfirmada).toBe(true);
    expect(r.pago).toBeNull();
    expect(r.notasCredito).toEqual([]);
  });

  it("lee el pedido con la tienda de la sesión (otra tienda: 404 de la lectura)", async () => {
    await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(leerFacturaDelPedido).toHaveBeenCalledWith(tx, { tiendaTenantId: TIENDA, pedidoId: PEDIDO });

    vi.mocked(leerFacturaDelPedido).mockRejectedValue(
      Object.assign(new Error("Pedido no encontrado"), { statusCode: 404 }),
    );
    await expect(calcularPendientes(comoDb(tx), { tiendaTenantId: 8n, pedidoId: PEDIDO })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("filtra todo por la tienda de la sesión", async () => {
    estado.lectura = lectura({ cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 1000)] });
    await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(tx.formaPago.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ TenantId: TIENDA, ComprobanteId: BigInt(COMPRA), EstaEliminado: false }),
      }),
    );
    const donde = (tx.comprobante_CtaCteProveedor.findMany.mock.calls[0] as unknown as [{ where: unknown }])[0].where;
    expect(donde).toMatchObject({ PedidoB2BId: PEDIDO, Comprobante: { TenantId: TIENDA } });
    const dondeNc = (tx.comprobante_Compra.findMany.mock.calls[0] as unknown as [{ where: unknown }])[0].where;
    expect(dondeNc).toMatchObject({ PedidoB2BId: PEDIDO, Comprobante: { TenantId: TIENDA } });
  });

  it("pago: lo cobrado por el proveedor menos lo que la tienda pagó al confirmar y después", async () => {
    estado.lectura = lectura({
      cobros: [cobro(null, TIPO_PAGO.EFECTIVO, 20000), cobro(31, TIPO_PAGO.EFECTIVO, 100000)],
    });
    estado.formasDeLaCompra = [20000];
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.pago).toMatchObject({ monto: 100000, medio: "Efectivo", cobroProveedorId: 31 });

    // Con un pago al proveedor ya registrado con ese PedidoB2BId, no vuelve a aparecer (R11)
    estado.pagosTipo9 = [100000];
    expect((await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO })).pago).toBeNull();
  });

  it("el sobrante cobrado sin aplicar a la factura no aparece (no está entre los cobros del pedido)", async () => {
    // La lectura devuelve solo lo aplicado a la factura: el sobrante sin aplicar no viene
    estado.lectura = lectura({ cobros: [cobro(null, TIPO_PAGO.EFECTIVO, 36000)] });
    estado.formasDeLaCompra = [36000];
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.pago).toBeNull();
  });

  it("NC: las emitidas menos las ya registradas por la marca de la observación (R11)", async () => {
    estado.lectura = lectura({ notasCredito: [nc(10), nc(11, { origen: "DIFERENCIA" })] });
    estado.observacionesNc = [
      observacionNcProveedor({ numero: "0003-00000890", proveedor: "Distribuidora Norte", ncId: 10 }),
    ];
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.notasCredito).toHaveLength(1);
    expect(r.notasCredito[0]).toMatchObject({
      id: 11,
      origen: "DIFERENCIA",
      numeroTexto: "0003-00000891",
      total: 24000,
    });
  });

  it("una NC de proveedor sin marca (cargada de otra forma) no cuenta como registrada", async () => {
    estado.lectura = lectura({ notasCredito: [nc(10)] });
    estado.observacionesNc = ["Nota de crédito cargada a mano"];
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.notasCredito.map((n) => n.id)).toEqual([10]);
  });
});

// ---------------------------------------------------------------------------
// registrarPagoPendiente
// ---------------------------------------------------------------------------

const PARAMS = {
  tiendaTenantId: TIENDA,
  usuarioId: 4n,
  empleadoId: 5n,
  sucursalId: 3n,
  pedidoId: PEDIDO,
};

describe("registrarPagoPendiente", () => {
  beforeEach(() => {
    estado.lectura = lectura({ cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 100000)] });
  });

  it("registra el pago sugerido: monto, medio, PedidoB2BId y CobroProveedorId, en una transacción con el pedido bloqueado", async () => {
    const r = await registrarPagoPendiente(PARAMS);

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 30000 });
    // Bloqueo del pedido de la tienda (FOR UPDATE)
    const sql = (tx.$queryRaw.mock.calls[0] as unknown as [string[]])[0].join("?");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain('"TiendaTenantId"');
    expect(tx.$queryRaw.mock.calls[0]).toContain(TIENDA);
    expect(vi.mocked(configurarTimeoutLocks)).toHaveBeenCalledWith(tx);

    expect(resolverProveedorLocal).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ tiendaTenantId: TIENDA, proveedorTenantId: PROVEEDOR_TENANT }),
    );
    expect(registrarPagoProveedor).toHaveBeenCalledWith({
      tx,
      tenantId: TIENDA,
      usuarioId: 4n,
      empleadoId: 5n,
      sucursalId: 3n,
      proveedorId: PROVEEDOR_LOCAL,
      monto: 100000,
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100000 }],
      operacionPago: "PAGO_RECEPCION",
      mediosPermitidos: [TIPO_PAGO.EFECTIVO],
      pedidoB2BId: PEDIDO,
      cobroProveedorId: 31,
    });
    expect(r).toEqual({ comprobanteId: 900, monto: 100000, restante: 0 });
  });

  it("un cobro al facturar (sin recibo) se registra sin CobroProveedorId", async () => {
    estado.lectura = lectura({ cobros: [cobro(null, TIPO_PAGO.EFECTIVO, 36000)] });
    await registrarPagoPendiente(PARAMS);
    const llamada = vi.mocked(registrarPagoProveedor).mock.calls[0][0];
    expect(llamada).not.toHaveProperty("cobroProveedorId");
    expect(llamada.pedidoB2BId).toBe(PEDIDO);
  });

  it("R11: registrarlo dos veces → la segunda da 409 y no crea otro pago", async () => {
    await registrarPagoPendiente(PARAMS);
    const error = await falla(registrarPagoPendiente(PARAMS));
    expect(error.statusCode).toBe(409);
    expect(error.message).toBe("Ese pago ya está registrado");
    expect(registrarPagoProveedor).toHaveBeenCalledTimes(1);
  });

  it("si no hay nada pendiente responde 409 sin llamar al pago", async () => {
    estado.lectura = lectura({ cobros: [cobro(null, TIPO_PAGO.EFECTIVO, 36000)] });
    estado.formasDeLaCompra = [36000];
    const error = await falla(registrarPagoPendiente(PARAMS));
    expect(error.statusCode).toBe(409);
    expect(registrarPagoProveedor).not.toHaveBeenCalled();
  });

  it("permite corregir el monto y el medio (D16)", async () => {
    const r = await registrarPagoPendiente({
      ...PARAMS,
      monto: 40000,
      formasPago: [{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 40000 }],
    });
    expect(vi.mocked(registrarPagoProveedor).mock.calls[0][0]).toMatchObject({
      monto: 40000,
      formasPago: [{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 40000 }],
      cobroProveedorId: 31,
    });
    expect(r.restante).toBe(60000);

    // Lo que queda sigue pendiente: se puede registrar el resto
    const resto = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(resto.pago?.monto).toBe(60000);
  });

  it("solo con el medio corregido, sin monto: paga todo lo pendiente con ese medio", async () => {
    await registrarPagoPendiente({
      ...PARAMS,
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 70000 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 30000 },
      ],
    });
    expect(vi.mocked(registrarPagoProveedor).mock.calls[0][0].monto).toBe(100000);
  });

  it("un monto mayor que lo pendiente → 400", async () => {
    const error = await falla(registrarPagoPendiente({ ...PARAMS, monto: 100000.01 }));
    expect(error.statusCode).toBe(400);
    expect(registrarPagoProveedor).not.toHaveBeenCalled();
  });

  it("un monto en cero o negativo → 400, antes de abrir la transacción", async () => {
    for (const monto of [0, -5, Number.NaN]) {
      const error = await falla(registrarPagoPendiente({ ...PARAMS, monto }));
      expect(error.statusCode).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("el pedido de otra tienda (el bloqueo no encuentra la fila) → 404", async () => {
    estado.filasPedido = [];
    const error = await falla(registrarPagoPendiente({ ...PARAMS, tiendaTenantId: 8n }));
    expect(error.statusCode).toBe(404);
    expect(registrarPagoProveedor).not.toHaveBeenCalled();
  });

  it("sin recepción confirmada → 400", async () => {
    estado.lectura = lectura({ cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 1000)] }, { recepcionConfirmada: false });
    const error = await falla(registrarPagoPendiente(PARAMS));
    expect(error.statusCode).toBe(400);
  });

  it("el error de caja del pago (sin caja abierta) sale tal cual y no queda nada registrado", async () => {
    vi.mocked(registrarPagoProveedor).mockRejectedValue(
      Object.assign(new Error("No hay caja abierta"), { statusCode: 409 }),
    );
    await expect(registrarPagoPendiente(PARAMS)).rejects.toMatchObject({ statusCode: 409 });
    expect(estado.pagosTipo9).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// registrarNcPendiente
// ---------------------------------------------------------------------------

describe("registrarNcPendiente", () => {
  beforeEach(() => {
    estado.lectura = lectura({ notasCredito: [nc(10)] });
  });

  it("crea la NC de proveedor sin caja, en unidades de la tienda, con la marca en la observación", async () => {
    const r = await registrarNcPendiente({ ...PARAMS, ncId: 10 });

    const sql = (tx.$queryRaw.mock.calls[0] as unknown as [string[]])[0].join("?");
    expect(sql).toContain("FOR UPDATE");
    expect(registrarPagoProveedor).not.toHaveBeenCalled();
    expect(crearNotaCreditoProveedor).toHaveBeenCalledWith({
      tx,
      tenantId: TIENDA,
      usuarioId: 4n,
      empleadoId: 5n,
      sucursalId: 3n,
      proveedorId: PROVEEDOR_LOCAL,
      compraOrigenId: BigInt(COMPRA),
      pedidoB2BId: PEDIDO,
      observacion: "NC 0003-00000890 de Distribuidora Norte [nc:10]",
      // 2 cajas × factor 12 = 24 unidades de la tienda, por el monto de la NC
      renglones: [{ articuloId: 5000n, cantidad: 24, subtotal: 24000 }],
      total: 24000,
    });
    expect(r).toEqual({ comprobanteId: 901, total: 24000 });
  });

  it("usa el factor de la asociación guardada de cada artículo del proveedor", async () => {
    estado.lectura = lectura({
      notasCredito: [
        nc(10, {
          total: 1500,
          renglones: [
            { articuloId: 800, cantidad: 2, precio: 500, subtotal: 1000, subtotalConDescuento: 1000 },
            { articuloId: 801, cantidad: 1, precio: 500, subtotal: 500, subtotalConDescuento: 500 },
          ],
        }),
      ],
    });
    estado.asociaciones = [
      { ArticuloProveedorId: 800n, ArticuloId: 5000n, Factor: 12 },
      { ArticuloProveedorId: 801n, ArticuloId: 5001n, Factor: 0.5 },
    ];
    await registrarNcPendiente({ ...PARAMS, ncId: 10 });
    expect(vi.mocked(crearNotaCreditoProveedor).mock.calls[0][0].renglones).toEqual([
      { articuloId: 5000n, cantidad: 24, subtotal: 1000 },
      { articuloId: 5001n, cantidad: 0.5, subtotal: 500 },
    ]);
  });

  it("R6: los montos de los renglones suman exactamente el total de la NC (el centavo va al último)", async () => {
    estado.lectura = lectura({
      notasCredito: [
        nc(10, {
          total: 66.67,
          renglones: [
            { articuloId: 800, cantidad: 1, precio: 33.33, subtotal: 33.33, subtotalConDescuento: 33.33 },
            { articuloId: 800, cantidad: 1, precio: 33.33, subtotal: 33.33, subtotalConDescuento: 33.33 },
          ],
        }),
      ],
    });
    await registrarNcPendiente({ ...PARAMS, ncId: 10 });
    const { renglones, total } = vi.mocked(crearNotaCreditoProveedor).mock.calls[0][0];
    const suma = renglones.reduce((s, r) => s + Math.round(r.subtotal * 100), 0);
    expect(suma).toBe(Math.round(total * 100));
    expect(renglones.map((r) => r.subtotal)).toEqual([33.33, 33.34]);
  });

  it("R11: registrarla dos veces → la segunda da 409 y no crea otra", async () => {
    await registrarNcPendiente({ ...PARAMS, ncId: 10 });
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 10 }));
    expect(error.statusCode).toBe(409);
    expect(error.message).toBe("Esa nota de crédito ya está registrada");
    expect(crearNotaCreditoProveedor).toHaveBeenCalledTimes(1);

    // Tampoco aparece en los pendientes
    const r = await calcularPendientes(comoDb(tx), { tiendaTenantId: TIENDA, pedidoId: PEDIDO });
    expect(r.notasCredito).toEqual([]);
  });

  it("una NC que no es de ese pedido → 404", async () => {
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 999 }));
    expect(error.statusCode).toBe(404);
    expect(crearNotaCreditoProveedor).not.toHaveBeenCalled();
  });

  it("el pedido de otra tienda → 404", async () => {
    estado.filasPedido = [];
    const error = await falla(registrarNcPendiente({ ...PARAMS, tiendaTenantId: 8n, ncId: 10 }));
    expect(error.statusCode).toBe(404);
  });

  it("sin asociación de un artículo del proveedor → 400 con el nombre del artículo", async () => {
    estado.asociaciones = [];
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 10 }));
    expect(error.statusCode).toBe(400);
    expect(error.message).toContain("Gaseosa 500 ml");
    expect(crearNotaCreditoProveedor).not.toHaveBeenCalled();
  });

  it("busca las asociaciones de esa tienda y de ese proveedor", async () => {
    await registrarNcPendiente({ ...PARAMS, ncId: 10 });
    expect(tx.asociacionArticuloProveedor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          TenantId: TIENDA,
          ProveedorTenantId: BigInt(PROVEEDOR_TENANT),
          ArticuloProveedorId: { in: [800n] },
        },
      }),
    );
  });

  it("sin recepción confirmada → 400", async () => {
    estado.lectura = lectura({ notasCredito: [nc(10)] }, { recepcionConfirmada: false });
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 10 }));
    expect(error.statusCode).toBe(400);
  });

  it("recibido sin cargar la compra → 400: no hay a qué aplicar la NC", async () => {
    estado.lectura = lectura({ notasCredito: [nc(10)] }, { comprobanteCompraId: null });
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 10 }));
    expect(error.statusCode).toBe(400);
    expect(crearNotaCreditoProveedor).not.toHaveBeenCalled();
  });

  it("una NC con un renglón sin artículo → 400", async () => {
    estado.lectura = lectura({
      notasCredito: [
        nc(10, {
          renglones: [{ articuloId: null, cantidad: 1, precio: 100, subtotal: 100, subtotalConDescuento: 100 }],
          total: 100,
        }),
      ],
    });
    const error = await falla(registrarNcPendiente({ ...PARAMS, ncId: 10 }));
    expect(error.statusCode).toBe(400);
  });

  it("funciona con el vínculo bloqueado o cancelado: nunca lo consulta (VINC-3)", async () => {
    // La transacción de prueba no tiene modelo de vínculo: si lo consultara, fallaría
    await expect(registrarNcPendiente({ ...PARAMS, ncId: 10 })).resolves.toBeDefined();
    estado.lectura = lectura({ cobros: [cobro(31, TIPO_PAGO.EFECTIVO, 1000)] });
    await expect(registrarPagoPendiente(PARAMS)).resolves.toBeDefined();
  });
});
