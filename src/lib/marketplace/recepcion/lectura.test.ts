/**
 * Lectura de la factura del proveedor para la recepción (SPEC-PROV-009, PD2, `TIENDA-1`, R4).
 * Prisma mockeado: se verifica lo que se le pide a la base (filtros y `select` cerrados) y lo
 * que sale armado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { leerMovimientosCtaCte } from "@/lib/cuentaCorriente/movimientos";
import type { MovimientoCtaCte } from "@/lib/cuentaCorriente/estado";
import {
  leerFacturaDelPedido,
  SELECT_COBRO,
  SELECT_FACTURA,
  SELECT_NOTA_CREDITO,
  SELECT_PEDIDO_RECEPCION,
  type DbRecepcion,
} from "./lectura";

vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));

const TIENDA = 100n;
const OTRA_TIENDA = 200n;
const PROVEEDOR = 7n;
const CLIENTE = 55n;
const FACTURA = 900n;
const NC_PARADA = 910n;
const COBRO = 920n;

/** Fila de pedido como la devuelve el `select` cerrado. */
function pedidoDb(sobre: Record<string, unknown> = {}) {
  return {
    Id: 1n,
    Estado: "ENTREGADO_PARCIAL",
    ProveedorTenantId: PROVEEDOR,
    PersonaClienteId: CLIENTE,
    SucursalEntregaId: 3n,
    ComprobanteVentaId: FACTURA,
    NotaCreditoId: null,
    NotaCreditoDiferenciaId: null,
    RecepcionConfirmada: false,
    FechaRecepcion: null,
    ComprobanteCompraId: null,
    EstadoDiferencia: null,
    ComentarioRechazo: null,
    RecepcionContada: false,
    FechaConteo: null,
    Detalles: [
      {
        Id: 11n,
        ArticuloId: 500n,
        CodigoSnapshot: 1001,
        DescripcionSnapshot: "Gaseosa 500 ml",
        CodigoBarraSnapshot: "7790895000997",
        CodigoBarraGeneradoSnapshot: false,
        NombreUnidadVentaSnapshot: "Caja x 12",
        UnidadesPorBultoSnapshot: 12,
        PrecioUnitario: "12000.00",
        CantidadFacturada: "6.00",
        CantidadEntregada: "4.00",
        CantidadRecibida: null,
        MotivoDiferenciaRecepcion: null,
        ComentarioRecepcion: null,
      },
    ],
    Paradas: [{ NotaCreditoId: NC_PARADA }],
    PendientesCaja: [],
    ...sobre,
  };
}

/** Renglón de comprobante como lo devuelve el `select`. */
const renglon = (Id: bigint, ArticuloId: bigint | null, Cantidad: string, Precio: string, SubTotal: string) => ({
  Id,
  ArticuloId,
  Cantidad,
  Iva: "21.00",
  Precio,
  SubTotal,
});

const FACTURA_DB = {
  Id: FACTURA,
  TipoComprobante: 1,
  Numero: 25,
  Fecha: new Date("2026-12-10T15:00:00Z"),
  SubTotal: "80000.00",
  Descuento: "8000.00",
  Total: "72000.00",
  FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 4567 },
  DetalleComprobante: [
    renglon(1n, 500n, "6", "12000.00", "72000.00"),
    renglon(2n, 501n, "1", "8000.00", "8000.00"),
  ],
  FormaPago: [],
};

const NC_DB = {
  Id: NC_PARADA,
  TipoComprobante: 6,
  Numero: 7,
  Fecha: new Date("2026-12-11T15:00:00Z"),
  SubTotal: "24000.00",
  Descuento: "2400.00",
  Total: "21600.00",
  FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 890 },
  DetalleComprobante: [renglon(5n, 500n, "2", "12000.00", "24000.00")],
};

type Opciones = {
  pedido?: ReturnType<typeof pedidoDb> | null;
  factura?: typeof FACTURA_DB | null;
  notas?: (typeof NC_DB)[];
  recibos?: unknown[];
  movimientos?: MovimientoCtaCte[];
};

function crearTx(opciones: Opciones = {}) {
  const { pedido = pedidoDb(), factura = FACTURA_DB, notas = [NC_DB], recibos = [], movimientos = [] } = opciones;
  vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map([[CLIENTE.toString(), movimientos]]));
  const tx = {
    pedidoB2B: { findFirst: vi.fn().mockResolvedValue(pedido) },
    comprobante: {
      findFirst: vi.fn().mockResolvedValue(factura),
      findMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) =>
        "Comprobante_CuentaCorriente" in args.where ? recibos : notas,
      ),
    },
  };
  return tx;
}

const leer = (tx: ReturnType<typeof crearTx>, tienda: bigint = TIENDA) =>
  leerFacturaDelPedido(tx as unknown as DbRecepcion, {
    tiendaTenantId: tienda,
    pedidoId: 1n,
    hoy: "2026-12-21",
  });

/** Claves de un `select` (con las de los selects anidados, en formato `Padre.hijo`). */
function claves(select: Record<string, unknown>, prefijo = ""): string[] {
  return Object.entries(select).flatMap(([k, v]) => {
    const ruta = prefijo ? `${prefijo}.${k}` : k;
    if (v && typeof v === "object" && "select" in v) {
      return [ruta, ...claves((v as { select: Record<string, unknown> }).select, ruta)];
    }
    return [ruta];
  });
}

beforeEach(() => {
  vi.mocked(leerMovimientosCtaCte).mockReset();
});

describe("leerFacturaDelPedido: de qué tienda es el pedido (R4)", () => {
  it("el pedido de otra tienda es igual que uno inexistente: 404", async () => {
    const tx = crearTx({ pedido: null });
    await expect(leer(tx, OTRA_TIENDA)).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.pedidoB2B.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 1n, TiendaTenantId: OTRA_TIENDA });
    // Sin pedido no se lee nada del proveedor
    expect(tx.comprobante.findFirst).not.toHaveBeenCalled();
    expect(tx.comprobante.findMany).not.toHaveBeenCalled();
    expect(leerMovimientosCtaCte).not.toHaveBeenCalled();
  });

  it("filtra siempre el pedido por la tienda de la sesión, y el resto por el proveedor del pedido", async () => {
    const tx = crearTx();
    await leer(tx);
    expect(tx.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 1n, TiendaTenantId: TIENDA });

    // Factura, NC y cobros: del comercio del proveedor que dice el pedido
    expect(tx.comprobante.findFirst.mock.calls[0][0].where).toMatchObject({
      Id: FACTURA,
      TenantId: PROVEEDOR,
      EstaEliminado: false,
    });
    for (const [args] of tx.comprobante.findMany.mock.calls) {
      expect(args.where).toMatchObject({ TenantId: PROVEEDOR, EstaEliminado: false });
    }
    const cobros = tx.comprobante.findMany.mock.calls.find(([a]) => "Comprobante_CuentaCorriente" in a.where)![0];
    expect(cobros.where.Comprobante_CuentaCorriente).toEqual({
      ClienteId: CLIENTE,
      FacturaImputadaId: FACTURA,
      EsperaFactura: false,
    });
    expect(leerMovimientosCtaCte).toHaveBeenCalledWith(tx, PROVEEDOR, [CLIENTE]);
  });
});

describe("leerFacturaDelPedido: lista cerrada de campos", () => {
  it("el select del pedido y de cada comprobante son los esperados", () => {
    expect(claves(SELECT_PEDIDO_RECEPCION).sort()).toEqual(
      [
        "Id",
        "Estado",
        "ProveedorTenantId",
        "PersonaClienteId",
        "SucursalEntregaId",
        "ComprobanteVentaId",
        "NotaCreditoId",
        "NotaCreditoDiferenciaId",
        "RecepcionConfirmada",
        "FechaRecepcion",
        "ComprobanteCompraId",
        "EstadoDiferencia",
        "ComentarioRechazo",
        "RecepcionContada",
        "FechaConteo",
        "Detalles",
        "Detalles.Id",
        "Detalles.ArticuloId",
        "Detalles.CodigoSnapshot",
        "Detalles.DescripcionSnapshot",
        "Detalles.CodigoBarraSnapshot",
        "Detalles.CodigoBarraGeneradoSnapshot",
        "Detalles.NombreUnidadVentaSnapshot",
        "Detalles.UnidadesPorBultoSnapshot",
        "Detalles.PrecioUnitario",
        "Detalles.CantidadFacturada",
        "Detalles.CantidadEntregada",
        "Detalles.CantidadRecibida",
        "Detalles.MotivoDiferenciaRecepcion",
        "Detalles.ComentarioRecepcion",
        "Paradas",
        "Paradas.NotaCreditoId",
        "PendientesCaja",
        "PendientesCaja.Id",
        "PendientesCaja.ParadaId",
        "PendientesCaja.Datos",
        "PendientesCaja.EsperaArca",
      ].sort(),
    );

    const base = [
      "Id",
      "TipoComprobante",
      "Numero",
      "Fecha",
      "SubTotal",
      "Descuento",
      "Total",
      "FacturaElectronica",
      "FacturaElectronica.Estado",
      "FacturaElectronica.PuntoVenta",
      "FacturaElectronica.CbteNumero",
      "DetalleComprobante",
      "DetalleComprobante.Id",
      "DetalleComprobante.ArticuloId",
      "DetalleComprobante.Cantidad",
      "DetalleComprobante.Iva",
      "DetalleComprobante.Precio",
      "DetalleComprobante.SubTotal",
    ];
    expect(claves(SELECT_NOTA_CREDITO).sort()).toEqual([...base].sort());
    expect(claves(SELECT_FACTURA).sort()).toEqual(
      [...base, "FormaPago", "FormaPago.TipoPago", "FormaPago.Monto"].sort(),
    );
    expect(claves(SELECT_COBRO).sort()).toEqual(
      ["Id", "Fecha", "Total", "FormaPago", "FormaPago.TipoPago", "FormaPago.Monto"].sort(),
    );
  });

  it("nunca pide costos, usuarios, notas internas ni el cliente completo", () => {
    const todas = [
      ...claves(SELECT_PEDIDO_RECEPCION),
      ...claves(SELECT_FACTURA),
      ...claves(SELECT_NOTA_CREDITO),
      ...claves(SELECT_COBRO),
    ].join(" ");
    for (const prohibido of [
      "Costo",
      "Usuario",
      "Empleado",
      "NotasProveedor",
      "NotasTienda",
      "MotivoRevision",
      "DepositoId",
      "DatosImpresion",
      "CAE",
    ]) {
      expect(todas).not.toContain(prohibido);
    }
    // El id del cliente se usa para leer la cuenta, pero no se pide la persona ni sus datos
    expect(todas).not.toMatch(/\bPersonaCliente(\.|\s|$)/);
    expect(todas).not.toMatch(/\b(Persona|Tenant|Proveedor|Tienda)\./);
  });

  it("cada consulta usa un select explícito (nunca el objeto entero)", async () => {
    const tx = crearTx({ recibos: [] });
    await leer(tx);
    expect(tx.pedidoB2B.findFirst.mock.calls[0][0].select).toBe(SELECT_PEDIDO_RECEPCION);
    expect(tx.comprobante.findFirst.mock.calls[0][0].select).toBe(SELECT_FACTURA);
    const selects = tx.comprobante.findMany.mock.calls.map(([a]) => a.select);
    expect(selects).toContain(SELECT_NOTA_CREDITO);
    expect(selects).toContain(SELECT_COBRO);
    for (const s of selects) expect(s).toBeTruthy();
  });

  it("la salida no trae el cliente del proveedor ni campos fuera de la lista", async () => {
    const r = await leer(crearTx());
    expect(Object.keys(r).sort()).toEqual(
      ["cobros", "estadoPago", "factura", "ncPorEmitir", "notasCredito", "pedido", "saldoTienda"].sort(),
    );
    expect(Object.keys(r.pedido).sort()).toEqual(
      [
        "comentarioRechazo",
        "comprobanteCompraId",
        "estado",
        "estadoDiferencia",
        "fechaConteo",
        "fechaRecepcion",
        "id",
        "proveedorTenantId",
        "recepcionConfirmada",
        "recepcionContada",
        "renglones",
        "sucursalEntregaId",
      ].sort(),
    );
    expect(JSON.stringify(r)).not.toContain("PersonaClienteId");
    expect(Object.keys(r.pedido.renglones[0]).sort()).toEqual(
      [
        "articuloId",
        "cantidadEntregada",
        "cantidadFacturada",
        "cantidadRecibida",
        "codigo",
        "codigoBarra",
        "codigoBarraGenerado",
        "comentario",
        "descripcion",
        "detalleId",
        "motivo",
        "precioUnitario",
        "unidadVenta",
      ].sort(),
    );
  });
});

describe("leerFacturaDelPedido: lo que sale", () => {
  it("arma el pedido con la foto de sus renglones y números", async () => {
    const r = await leer(crearTx());
    expect(r.pedido).toMatchObject({
      id: 1,
      estado: "ENTREGADO_PARCIAL",
      proveedorTenantId: 7,
      sucursalEntregaId: 3,
      recepcionConfirmada: false,
    });
    expect(r.pedido.renglones[0]).toEqual({
      detalleId: 11,
      articuloId: 500,
      codigo: 1001,
      descripcion: "Gaseosa 500 ml",
      codigoBarra: "7790895000997",
      codigoBarraGenerado: false,
      unidadVenta: { nombre: "Caja x 12", unidades: 12 },
      precioUnitario: 12000,
      cantidadFacturada: 6,
      cantidadEntregada: 4,
      cantidadRecibida: null,
      motivo: null,
      comentario: null,
    });
  });

  it("la factura: tipo, letra, punto de venta y número, total y renglones con el descuento prorrateado", async () => {
    const { factura } = await leer(crearTx());
    expect(factura).toMatchObject({
      id: 900,
      tipo: 1,
      tipoTexto: "Factura A",
      letra: "A",
      esFiscal: true,
      puntoVenta: 3,
      numero: "00004567",
      numeroTexto: "0003-00004567",
      total: 72000,
    });
    // 10 % de descuento: 72.000 → 64.800 y 8.000 → 7.200; los renglones suman el total
    expect(factura?.renglones.map((r) => r.subtotalConDescuento)).toEqual([64800, 7200]);
    expect(factura?.renglones.reduce((s, r) => s + r.subtotalConDescuento, 0)).toBe(72000);
    expect(factura?.renglones[0]).toMatchObject({ articuloId: 500, cantidad: 6, iva: 21, precio: 12000, subtotal: 72000 });
  });

  it("una factura sin CAE muestra el número interno y sin punto de venta", async () => {
    const sinCae = { ...FACTURA_DB, FacturaElectronica: null };
    const { factura } = await leer(crearTx({ factura: sinCae }));
    expect(factura).toMatchObject({ puntoVenta: null, numero: "00000025", numeroTexto: "00000025" });
  });

  it("un presupuesto no es fiscal y no tiene letra (TIENDA-7)", async () => {
    const presupuesto = { ...FACTURA_DB, TipoComprobante: 4, FacturaElectronica: null };
    const { factura } = await leer(crearTx({ factura: presupuesto }));
    expect(factura).toMatchObject({ tipoTexto: "Presupuesto", letra: null, esFiscal: false });
  });

  it("la NC de la parada, con número y renglones", async () => {
    const { notasCredito } = await leer(crearTx());
    expect(notasCredito).toHaveLength(1);
    expect(notasCredito[0]).toMatchObject({
      id: 910,
      origen: "PARADA",
      esDevolucion: false,
      numeroTexto: "0003-00000890",
      total: 21600,
    });
    expect(notasCredito[0].renglones).toEqual([
      { articuloId: 500, cantidad: 2, iva: 21, precio: 12000, subtotal: 24000, subtotalConDescuento: 21600 },
    ]);
  });

  it("junta las NC de la parada, la anulación y la diferencia sin repetir", async () => {
    const pedido = pedidoDb({
      Paradas: [{ NotaCreditoId: 910n }],
      NotaCreditoId: 910n, // la misma NC resuelta desde pendientes: no se repite
      NotaCreditoDiferenciaId: 912n,
    });
    const tx = crearTx({
      pedido,
      notas: [NC_DB, { ...NC_DB, Id: 912n, TipoComprobante: 11, FacturaElectronica: null as never }],
    });
    const { notasCredito } = await leer(tx);

    const ncArgs = tx.comprobante.findMany.mock.calls.find(([a]) => !("Comprobante_CuentaCorriente" in a.where))![0];
    expect(ncArgs.where.Id.in.map(String).sort()).toEqual(["910", "912"]);
    expect(notasCredito.map((n) => [n.id, n.origen, n.esDevolucion])).toEqual([
      [910, "PARADA", false],
      [912, "DIFERENCIA", true],
    ]);
  });

  it("la NC de anulación se lee aunque no haya parada", async () => {
    const tx = crearTx({ pedido: pedidoDb({ Paradas: [], NotaCreditoId: NC_PARADA }) });
    const { notasCredito } = await leer(tx);
    expect(notasCredito[0].origen).toBe("ANULACION");
  });

  it("sin NC no consulta notas", async () => {
    const tx = crearTx({ pedido: pedidoDb({ Paradas: [] }), notas: [] });
    const r = await leer(tx);
    expect(r.notasCredito).toEqual([]);
    // Solo la consulta de cobros
    expect(tx.comprobante.findMany).toHaveBeenCalledTimes(1);
  });

  it("las NC por emitir (PendienteCaja): renglones, anulación y espera de ARCA", async () => {
    const pedido = pedidoDb({
      Paradas: [],
      PendientesCaja: [
        {
          Id: 40n,
          ParadaId: 8n,
          EsperaArca: true,
          Datos: {
            tipo: "nota-credito",
            comprobanteOrigenId: 900,
            renglones: [
              {
                detalleId: 11,
                articuloId: 500,
                descripcion: "Gaseosa",
                cantidadFacturada: 6,
                cantidadEntregada: 4,
                cantidad: 2,
                motivo: "ROTURA",
              },
            ],
          },
        },
        { Id: 41n, ParadaId: null, EsperaArca: false, Datos: { cualquier: "cosa" } },
      ],
    });
    const { ncPorEmitir } = await leer(crearTx({ pedido, notas: [] }));
    expect(ncPorEmitir).toEqual([
      {
        id: 40,
        paradaId: 8,
        esDevolucion: false,
        anulacion: false,
        esperaArca: true,
        renglones: [{ detalleId: 11, articuloId: 500, cantidad: 2 }],
        legible: true,
      },
      {
        id: 41,
        paradaId: null,
        esDevolucion: false,
        anulacion: false,
        esperaArca: false,
        renglones: [],
        legible: false,
      },
    ]);
    // Solo se piden las que esperan (no las resueltas ni las descartadas)
  });

  it("pide solo las NC por emitir pendientes", () => {
    expect(SELECT_PEDIDO_RECEPCION.PendientesCaja.where).toEqual({ Tipo: "NC_POR_EMITIR", Estado: "PENDIENTE" });
  });
});

describe("leerFacturaDelPedido: cobros, estado de pago y saldo", () => {
  const debeFactura: MovimientoCtaCte = {
    comprobanteId: 900,
    fecha: new Date("2026-12-10T15:00:00Z"),
    tipo: "DEBE",
    monto: 72000,
    vencimiento: null,
  };

  it("sin cobros: Pendiente y el saldo es la deuda", async () => {
    const r = await leer(crearTx({ movimientos: [debeFactura] }));
    expect(r.cobros).toEqual([]);
    expect(r.estadoPago).toEqual({ estado: "PENDIENTE", pendiente: 72000 });
    expect(r.saldoTienda).toBe(72000);
  });

  it("cobro parcial: lista el recibo con su medio y calcula lo que falta", async () => {
    const recibos = [
      {
        Id: COBRO,
        Fecha: new Date("2026-12-12T15:00:00Z"),
        Total: "30000.00",
        FormaPago: [
          { TipoPago: 1, Monto: "10000.00" },
          { TipoPago: 5, Monto: "20000.00" },
        ],
      },
    ];
    const cobro: MovimientoCtaCte = {
      comprobanteId: 920,
      fecha: new Date("2026-12-12T15:00:00Z"),
      tipo: "HABER",
      monto: 30000,
      vencimiento: null,
      facturaImputadaId: 900,
    };
    const r = await leer(crearTx({ recibos, movimientos: [debeFactura, cobro] }));
    expect(r.cobros).toEqual([
      {
        id: 920,
        fecha: new Date("2026-12-12T15:00:00Z"),
        tipoPago: 5,
        medio: "Transferencia",
        monto: 30000,
        formas: [
          { tipoPago: 1, medio: "Efectivo", monto: 10000 },
          { tipoPago: 5, medio: "Transferencia", monto: 20000 },
        ],
        alFacturar: false,
      },
    ]);
    expect(r.estadoPago).toEqual({ estado: "PARCIAL", pendiente: 42000 });
    expect(r.saldoTienda).toBe(42000);
  });

  it("lo cobrado al facturar (sin cuenta corriente) también es un cobro, sin recibo", async () => {
    const pagada = { ...FACTURA_DB, FormaPago: [{ TipoPago: 1, Monto: "72000.00" }] };
    const r = await leer(crearTx({ factura: pagada }));
    expect(r.cobros).toEqual([
      {
        id: null,
        fecha: FACTURA_DB.Fecha,
        tipoPago: 1,
        medio: "Efectivo",
        monto: 72000,
        formas: [{ tipoPago: 1, medio: "Efectivo", monto: 72000 }],
        alFacturar: true,
      },
    ]);
    // Sin parte en cuenta corriente: queda pagada
    expect(r.estadoPago).toEqual({ estado: "PAGADA", pendiente: 0 });
  });

  it("el saldo cuenta toda la cuenta del proveedor, no solo este pedido", async () => {
    const otraDeuda: MovimientoCtaCte = {
      comprobanteId: 800,
      fecha: new Date("2026-11-01T15:00:00Z"),
      tipo: "DEBE",
      monto: 1500.5,
      vencimiento: null,
    };
    const r = await leer(crearTx({ movimientos: [otraDeuda, debeFactura] }));
    expect(r.saldoTienda).toBe(73500.5);
    expect(r.estadoPago).toEqual({ estado: "PENDIENTE", pendiente: 72000 });
  });

  it("un pedido sin facturar: sin factura, sin cobros ni estado de pago, pero con saldo", async () => {
    const tx = crearTx({ pedido: pedidoDb({ ComprobanteVentaId: null, Paradas: [] }), factura: null, notas: [] });
    const r = await leer(tx);
    expect(r.factura).toBeNull();
    expect(r.cobros).toEqual([]);
    expect(r.estadoPago).toBeNull();
    expect(tx.comprobante.findFirst).not.toHaveBeenCalled();
    expect(tx.comprobante.findMany).not.toHaveBeenCalled();
    expect(r.saldoTienda).toBe(0);
  });

  it("una factura dada de baja se trata como sin factura", async () => {
    const r = await leer(crearTx({ factura: null }));
    expect(r.factura).toBeNull();
    expect(r.estadoPago).toBeNull();
  });
});
