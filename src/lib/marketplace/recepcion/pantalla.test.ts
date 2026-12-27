/**
 * armarPantallaRecepcion() (SPEC-PROV-009 T06: PD4, D2 a D6, D8, D15, D17, D19, R7, R12).
 * Prisma, la lectura del proveedor y la caja mockeados: la pantalla solo lee y calcula.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createError } from "@/lib/errors/types";
import { consultarSesionCaja } from "@/lib/caja/sesionCaja";
import { armarPantallaRecepcion } from "./pantalla";
import { buscarCompraParecida, leerFacturaDelPedido } from "./lectura";
import {
  facturaLeida,
  lecturaLeida,
  notaCreditoLeida,
  pedidoLeido,
  renglonFactura,
  renglonPedido,
} from "./fixtures";
import type { LecturaFactura, RenglonPedidoLeido } from "./lectura";

vi.mock("./lectura", () => ({ leerFacturaDelPedido: vi.fn(), buscarCompraParecida: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({
  consultarSesionCaja: vi.fn(),
  nombreResponsable: vi.fn(() => "Marta"),
}));
vi.mock("@/lib/caja/autorizacionCaja", () => ({ permisoDeDominio: vi.fn(() => true) }));

const TIENDA = 100n;
const SUCURSAL = 3n;

/** "Coca-Cola 500 ml" de la tienda: costo $1.000 y una lista con 30 % de ganancia. */
const COCA = {
  Id: 50n,
  Codigo: 1050,
  Descripcion: "Coca-Cola 500 ml",
  CodigoBarra: "7790895000997",
  PrecioCosto: "1000.00",
  Precios: [
    {
      ListaPrecioId: 1n,
      PorcentajeGanancia: "30.00",
      PrecioFinal: "1300.00",
      ListaPrecio: { Nombre: "Minorista", EstaEliminado: false },
    },
  ],
};

function crearTx() {
  return {
    proveedor: {
      findFirst: vi.fn(async () => ({ Id: 9n, RazonSocial: "Distribuidora Norte" }) as unknown),
    },
    sucursal: { findFirst: vi.fn(async () => ({ Id: 3n, Nombre: "Casa Central" }) as unknown) },
    asociacionArticuloProveedor: { findMany: vi.fn(async () => [] as unknown[]) },
    articulo: {
      findMany: vi.fn(async (args: { where: Record<string, unknown> }) =>
        // La primera búsqueda es por código de barras; la segunda, por id
        (args.where.CodigoBarra ? [{ Id: 50n, CodigoBarra: COCA.CodigoBarra }] : [COCA]) as unknown[],
      ),
    },
  };
}

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

const params = (extra: Record<string, unknown> = {}) => ({
  tiendaTenantId: TIENDA,
  usuarioId: 7n,
  sucursalId: SUCURSAL,
  pedidoId: 1n,
  ahora: new Date("2026-12-15T15:00:00Z"),
  ...extra,
});

const armar = (extra: Record<string, unknown> = {}) => armarPantallaRecepcion(tx as never, params(extra));

const sesionAbierta = (sobre: Record<string, unknown> = {}) =>
  ({
    caja: { Id: 20n },
    capacidades: { operar: true },
    autorizacion: {},
    ...sobre,
  }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida());
  vi.mocked(consultarSesionCaja).mockResolvedValue(sesionAbierta());
});

describe("armarPantallaRecepcion — el renglón (D2)", () => {
  it("el ejemplo de §6: asociado por código de barras, factor 12 sugerido, 36 unidades, costo $1.000", async () => {
    const p = await armar();
    const r = p.renglones[0];

    expect(r).toMatchObject({
      detalleId: 11,
      articuloProveedor: {
        id: 500,
        codigo: 1001,
        descripcion: "Gaseosa 500 ml",
        codigoBarraGenerado: false,
        ivaPorcentaje: 21,
        unidadVenta: { nombre: "Caja x 12", unidades: 12 },
      },
      facturado: 3,
      entregado: 3,
      recibido: 3,
      contado: false,
      tope: 3,
      pideMotivo: false,
      asociacion: "CODIGO_BARRAS",
      factor: 12,
      factorSugerido: 12,
      unidadesQueEntran: 36,
      subtotalFacturado: 36000,
      precioFacturado: 12000,
      precioPedido: 12000,
      costoActual: 1000,
      costoNuevo: 1000,
      avisoCosto: null,
      avisoPrecio: null,
      diferencia: 0,
    });
    expect(r.articuloTienda).toMatchObject({ id: 50, codigo: 1050, descripcion: "Coca-Cola 500 ml", precioCosto: 1000 });
    // D6: el precio nuevo de cada lista con su porcentaje
    expect(r.preciosNuevos).toEqual([
      { listaPrecioId: 1, lista: "Minorista", porcentajeGanancia: 30, precioFinal: 1300 },
    ]);
  });

  it("la asociación guardada gana al código de barras y trae su factor (D3, D4)", async () => {
    tx.asociacionArticuloProveedor.findMany.mockResolvedValue([
      { ArticuloProveedorId: 500n, ArticuloId: 50n, Factor: "6.00" },
    ]);
    const p = await armar();
    expect(p.renglones[0]).toMatchObject({ asociacion: "ASOCIACION", factor: 6, factorSugerido: 6, unidadesQueEntran: 18 });
    // el código de barras ya no hace falta para resolver
    expect(tx.articulo.findMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ CodigoBarra: expect.anything() }) }),
    );
  });

  it("sin asociación ni código de barras igual: 'Sin asociar' con el factor sugerido del bulto", async () => {
    tx.articulo.findMany.mockResolvedValue([]);
    const p = await armar();
    expect(p.renglones[0]).toMatchObject({
      asociacion: "SIN_ASOCIAR",
      articuloTienda: null,
      factor: 12,
      costoActual: null,
      preciosNuevos: [],
    });
    expect(p.resumen.sinAsociar).toBe(1);
  });

  it("el código de barras autogenerado del proveedor no se usa para asociar (D3)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ renglones: [renglonPedido({ codigoBarraGenerado: true })] }) }),
    );
    tx.articulo.findMany.mockResolvedValue([]);
    const p = await armar();
    expect(p.renglones[0].asociacion).toBe("SIN_ASOCIAR");
    expect(tx.articulo.findMany).not.toHaveBeenCalled();
  });

  it("una asociación a un artículo que ya no sirve (baja o combo) se muestra sin asociar", async () => {
    tx.asociacionArticuloProveedor.findMany.mockResolvedValue([
      { ArticuloProveedorId: 500n, ArticuloId: 50n, Factor: "6.00" },
    ]);
    tx.articulo.findMany.mockResolvedValue([]);
    const p = await armar();
    expect(p.renglones[0]).toMatchObject({ asociacion: "SIN_ASOCIAR", articuloTienda: null, factor: 6 });
  });

  it("D20: manda si el código de barras es autogenerado y la alícuota de IVA de la factura", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones: [renglonPedido({ codigoBarraGenerado: true })] }),
        factura: facturaLeida({ renglones: [renglonFactura({ iva: 10.5 })] }),
      }),
    );
    tx.articulo.findMany.mockResolvedValue([]);
    const r = (await armar()).renglones[0];
    expect(r.articuloProveedor).toMatchObject({ codigoBarraGenerado: true, ivaPorcentaje: 10.5 });
  });

  it("sin factura no hay alícuota de IVA", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ factura: null }));
    expect((await armar()).renglones[0].articuloProveedor.ivaPorcentaje).toBeNull();
  });

  it("los renglones sin facturar no aparecen", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones: [renglonPedido(), renglonPedido({ detalleId: 12, articuloId: 501, cantidadFacturada: 0 })] }),
      }),
    );
    const p = await armar();
    expect(p.renglones.map((r) => r.detalleId)).toEqual([11]);
  });
});

describe("armarPantallaRecepcion — lo recibido (R8, D22)", () => {
  it("por defecto es lo entregado", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones: [renglonPedido({ cantidadFacturada: 6, cantidadEntregada: 4 })] }),
        factura: facturaLeida({
          total: 72000,
          renglones: [renglonFactura({ cantidad: 6, subtotal: 72000, subtotalConDescuento: 72000 })],
        }),
        notasCredito: [notaCreditoLeida()],
      }),
    );
    const r = (await armar()).renglones[0];
    expect(r).toMatchObject({ facturado: 6, entregado: 4, recibido: 4, tope: 4, cubiertoPorNc: 2, diferencia: 0, unidadesQueEntran: 48 });
  });

  it("en reparto es lo facturado y todavía no hay diferencia", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({
          estado: "EN_REPARTO",
          renglones: [renglonPedido({ cantidadFacturada: 5, cantidadEntregada: null })],
        }),
        factura: facturaLeida({
          total: 60000,
          renglones: [renglonFactura({ cantidad: 5, subtotal: 60000, subtotalConDescuento: 60000 })],
        }),
      }),
    );
    const p = await armar();
    expect(p.pedido.enReparto).toBe(true);
    expect(p.renglones[0]).toMatchObject({ entregado: null, recibido: 5, tope: 5, diferencia: 0, pideMotivo: false });
  });

  it("el conteo guardado manda: lo contado, el motivo, el comentario y la fecha", async () => {
    const fecha = new Date("2026-12-14T10:00:00Z");
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({
          recepcionContada: true,
          fechaConteo: fecha,
          renglones: [
            renglonPedido({
              cantidadFacturada: 4,
              cantidadEntregada: 4,
              cantidadRecibida: 3,
              motivo: "ROTURA",
              comentario: "Una caja rota",
            }),
          ],
        }),
        factura: facturaLeida({
          total: 48000,
          renglones: [renglonFactura({ cantidad: 4, subtotal: 48000, subtotalConDescuento: 48000 })],
        }),
      }),
    );
    const p = await armar();
    expect(p.conteo).toEqual({ guardado: true, fecha });
    expect(p.renglones[0]).toMatchObject({
      contado: true,
      recibido: 3,
      tope: 4,
      pideMotivo: true,
      motivo: "ROTURA",
      comentario: "Una caja rota",
      diferencia: 1,
      unidadesQueEntran: 36,
    });
  });
});

describe("armarPantallaRecepcion — avisos de costo (D17, R12)", () => {
  it("'Sube 18 %' y 'Pediste a $12.000, se facturó a $14.160', con el resumen de arriba", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        factura: facturaLeida({
          total: 42480,
          renglones: [renglonFactura({ precio: 14160, subtotal: 42480, subtotalConDescuento: 42480 })],
        }),
      }),
    );
    const p = await armar();
    const r = p.renglones[0];
    expect(r.costoNuevo).toBe(1180);
    expect(r.avisoCosto).toMatchObject({ tipo: "SUBE", porcentaje: 18, texto: "Sube 18 %" });
    expect(r.avisoPrecio?.texto).toBe("Pediste a $12.000, se facturó a $14.160");
    expect(p.resumen).toMatchObject({
      suben: 1,
      bajan: 0,
      preciosDistintos: 1,
      textoSuben: "1 artículo sube más del 10 %",
    });
  });

  it("sin costo anterior no hay aviso de costo y el resumen no marca nada", async () => {
    tx.articulo.findMany.mockImplementation((async (args: { where: Record<string, unknown> }) =>
      args.where.CodigoBarra ? [{ Id: 50n, CodigoBarra: COCA.CodigoBarra }] : [{ ...COCA, PrecioCosto: "0.00" }]) as never);
    const p = await armar();
    expect(p.renglones[0].avisoCosto).toBeNull();
    expect(p.resumen.textoSuben).toBeNull();
  });

  it("la pantalla solo lee: no hay ninguna escritura posible en lo que se le pasa", async () => {
    await armar();
    expect(Object.keys(tx).sort()).toEqual(["articulo", "asociacionArticuloProveedor", "proveedor", "sucursal"]);
    for (const modelo of Object.values(tx)) {
      for (const metodo of Object.keys(modelo)) expect(metodo.startsWith("find")).toBe(true);
    }
  });
});

describe("armarPantallaRecepcion — arriba: factura, NC, pago (D2, D8)", () => {
  it("la factura, las NC emitidas y por emitir, el estado de pago y el saldo según el proveedor", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        notasCredito: [notaCreditoLeida()],
        ncPorEmitir: [
          { id: 5, paradaId: 1, esDevolucion: false, anulacion: false, esperaArca: true, legible: true, renglones: [] },
        ],
        estadoPago: { estado: "PARCIAL", pendiente: 20000 },
        saldoTienda: 20000,
      }),
    );
    const p = await armar();
    expect(p.factura).toEqual({
      id: 900,
      tipoTexto: "Factura A",
      letra: "A",
      esFiscal: true,
      numeroTexto: "0003-00004567",
      fecha: new Date("2026-12-10T15:00:00Z"),
      total: 36000,
    });
    expect(p.observacionCompra).toBe("Factura A 0003-00004567 de Distribuidora Norte");
    expect(p.notasCredito).toMatchObject([{ id: 910, origen: "PARADA", numeroTexto: "0003-00000890", total: 24000 }]);
    expect(p.ncPorEmitir).toEqual([{ id: 5, esDevolucion: false, anulacion: false, esperaArca: true }]);
    expect(p.estadoPago).toEqual({ estado: "PARCIAL", pendiente: 20000 });
    expect(p.saldoSegunProveedor).toBe(20000);
  });

  it("pagado en la entrega: el pago sugerido es efectivo por el total", async () => {
    const formas = [{ tipoPago: 1, medio: "Efectivo", monto: 36000 }];
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        cobros: [
          { id: null, fecha: new Date("2026-12-10T15:00:00Z"), tipoPago: 1, medio: "Efectivo", monto: 36000, formas, alFacturar: true },
        ],
        estadoPago: { estado: "PAGADA", pendiente: 0 },
      }),
    );
    const p = await armar();
    expect(p.pagoSugerido).toEqual({ formas: [{ tipoPago: 1, monto: 36000 }], cobrado: 36000, aCuentaCorriente: 0 });
  });

  it("no pagado: el pago sugerido es cuenta corriente por el total", async () => {
    const p = await armar();
    expect(p.pagoSugerido).toEqual({ formas: [{ tipoPago: 4, monto: 36000 }], cobrado: 0, aCuentaCorriente: 36000 });
  });

  it("presupuesto: sin letra y con la observación de presupuesto (TIENDA-7)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        factura: facturaLeida({ tipo: 4, tipoTexto: "Presupuesto", letra: null, esFiscal: false, numero: "00000120", numeroTexto: "00000120" }),
      }),
    );
    const p = await armar();
    expect(p.factura).toMatchObject({ esFiscal: false, letra: null });
    expect(p.observacionCompra).toBe("Presupuesto N.º 120 de Distribuidora Norte");
  });
});

describe("armarPantallaRecepcion — puede confirmar (R7, CAJA-3, D15)", () => {
  it("con la sucursal de entrega activa y una caja abierta que puede usar: sí", async () => {
    const p = await armar();
    expect(p).toMatchObject({ puedeConfirmar: true, motivoNoPuedeConfirmar: null, puedeMarcarRecibido: true, puedeContar: true });
    expect(consultarSesionCaja).toHaveBeenCalledWith(tx, { tenantId: TIENDA, usuarioId: 7n, sucursalId: 3n });
  });

  it("sin caja abierta no puede confirmar pero sí contar y marcar como recibido", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionAbierta({ caja: null }));
    const p = await armar();
    expect(p).toMatchObject({
      puedeConfirmar: false,
      motivoNoPuedeConfirmar: "Lo confirma quien tenga la caja abierta en Casa Central",
      puedeMarcarRecibido: true,
      puedeContar: true,
    });
  });

  it("la caja de otro usuario: no puede confirmar y dice quién la tiene", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionAbierta({ capacidades: { operar: false } }));
    const p = await armar();
    expect(p.puedeConfirmar).toBe(false);
    expect(p.motivoNoPuedeConfirmar).toContain("Marta");
  });

  it("otra sucursal activa: 'Cambiá a la sucursal Casa Central…' y no consulta la caja", async () => {
    const p = await armar({ sucursalId: 5n });
    expect(p).toMatchObject({
      puedeConfirmar: false,
      motivoNoPuedeConfirmar: "Cambiá a la sucursal Casa Central para recibir este pedido",
      puedeMarcarRecibido: false,
      puedeContar: true,
    });
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("ya recibido: no se puede confirmar ni contar", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true, comprobanteCompraId: 100 }) }),
    );
    const p = await armar();
    expect(p).toMatchObject({
      puedeConfirmar: false,
      motivoNoPuedeConfirmar: "Este pedido ya se recibió",
      puedeContar: false,
      puedeMarcarRecibido: false,
    });
    expect(p.pedido.comprobanteCompraId).toBe(100);
  });

  it("un pedido todavía facturado no se puede recibir", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ pedido: pedidoLeido({ estado: "FACTURADO" }) }));
    const p = await armar();
    expect(p).toMatchObject({ puedeConfirmar: false, puedeContar: false });
  });

  it("el vínculo no se mira: la pantalla no lo consulta", async () => {
    // El mock no tiene `vinculoComercial`: si lo consultara, fallaría
    await expect(armar()).resolves.toBeDefined();
  });
});

describe("armarPantallaRecepcion — compra parecida (D19)", () => {
  it("avisa de una compra del proveedor local por el mismo total en los últimos 30 días", async () => {
    vi.mocked(buscarCompraParecida).mockResolvedValue({
      id: 77,
      fecha: new Date("2026-12-05T15:00:00Z"),
      total: 36000,
    });
    const p = await armar();
    expect(p.compraParecida).toEqual({
      compraId: 77,
      texto: "Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12",
    });
    expect(buscarCompraParecida).toHaveBeenCalledWith(tx, {
      tiendaTenantId: TIENDA,
      proveedorLocalId: 9n,
      pedidoId: 1n,
      total: 36000,
      desde: new Date("2026-11-15T15:00:00Z"),
    });
  });

  it("sin compra parecida, no hay aviso; con el pedido ya recibido ni se busca", async () => {
    vi.mocked(buscarCompraParecida).mockResolvedValue(null);
    expect((await armar()).compraParecida).toBeNull();
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true }) }),
    );
    vi.mocked(buscarCompraParecida).mockClear();
    await armar();
    expect(buscarCompraParecida).not.toHaveBeenCalled();
  });

  it("sin proveedor local todavía, no hay con qué comparar", async () => {
    tx.proveedor.findFirst.mockResolvedValue(null);
    const p = await armar();
    expect(p.compraParecida).toBeNull();
    expect(p.proveedor.local).toBeNull();
    expect(buscarCompraParecida).not.toHaveBeenCalled();
  });
});

describe("armarPantallaRecepcion — multi-tenant (R4)", () => {
  it("un pedido de otra tienda es 404 (lo decide la lectura) y no se lee nada más", async () => {
    vi.mocked(leerFacturaDelPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    await expect(armar()).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.proveedor.findFirst).not.toHaveBeenCalled();
    expect(tx.articulo.findMany).not.toHaveBeenCalled();
  });

  it("todo lo de la tienda se busca con el TenantId de la sesión", async () => {
    await armar();
    expect(vi.mocked(leerFacturaDelPedido).mock.calls[0][1]).toMatchObject({ tiendaTenantId: TIENDA, pedidoId: 1n });
    expect(tx.proveedor.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ TenantId: TIENDA, ProveedorTenantId: 7n }) }),
    );
    expect(tx.asociacionArticuloProveedor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ TenantId: TIENDA, ProveedorTenantId: 7n }) }),
    );
    for (const [args] of tx.articulo.findMany.mock.calls) {
      expect(args.where).toMatchObject({ TenantId: TIENDA, EstaEliminado: false });
    }
  });
});

describe("armarPantallaRecepcion — resumen", () => {
  it("suma las unidades que entran y cuenta los renglones", async () => {
    const p = await armar();
    expect(p.resumen).toMatchObject({ renglones: 1, sinAsociar: 0, unidadesQueEntran: 36, suben: 0, bajan: 0 });
    expect(p.pedido).toMatchObject({
      id: 1,
      estado: "ENTREGADO",
      enReparto: false,
      sucursalEntrega: { id: 3, nombre: "Casa Central" },
    });
  });
});

describe("armarPantallaRecepcion — dos renglones del mismo artículo (SPEC-PROV-013, PD9)", () => {
  /** 10 cajas en promoción a $8.000 y 2 a lista a $10.000: $100.000 por 12. */
  const lectura = (
    sobre: Partial<LecturaFactura> = {},
    promo: Partial<RenglonPedidoLeido> = {},
    lista: Partial<RenglonPedidoLeido> = {},
  ) =>
    lecturaLeida({
      pedido: pedidoLeido({
        renglones: [
          renglonPedido({ precioUnitario: 8000, cantidadFacturada: 10, cantidadEntregada: 10, ...promo }),
          renglonPedido({ detalleId: 12, precioUnitario: 10000, cantidadFacturada: 2, cantidadEntregada: 2, ...lista }),
        ],
      }),
      factura: facturaLeida({
        total: 100000,
        renglones: [
          renglonFactura({ cantidad: 10, precio: 8000, subtotal: 80000, subtotalConDescuento: 80000 }),
          renglonFactura({ cantidad: 2, precio: 10000, subtotal: 20000, subtotalConDescuento: 20000 }),
        ],
      }),
      ...sobre,
    });

  it("sin aviso falso de precio, y cada renglón con su parte de la factura al costo promedio", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lectura());
    const p = await armar();
    expect(p.renglones.map((r) => r.avisoPrecio)).toEqual([null, null]);
    expect(p.renglones.map((r) => r.subtotalFacturado)).toEqual([83333.33, 16666.67]);
    // $100.000 / 12 cajas / 12 unidades
    expect(p.renglones.map((r) => r.costoNuevo)).toEqual([694.44, 694.44]);
    // Es un solo artículo que baja, aunque tenga dos renglones
    expect(p.resumen).toMatchObject({ renglones: 2, unidadesQueEntran: 144, bajan: 1, preciosDistintos: 0 });
  });

  it("si de verdad se facturó a otro precio, avisa (y cuenta un artículo)", async () => {
    const l = lectura();
    vi.mocked(leerFacturaDelPedido).mockResolvedValue({
      ...l,
      factura: facturaLeida({
        total: 120000,
        renglones: [renglonFactura({ cantidad: 12, precio: 10000, subtotal: 120000, subtotalConDescuento: 120000 })],
      }),
    });
    const p = await armar();
    expect(p.renglones[0].avisoPrecio).toMatchObject({ precioPedido: 8333.33, precioFacturado: 10000 });
    expect(p.resumen.preciosDistintos).toBe(1);
  });

  it("una NC por 2 no tapa lo que falta en el otro renglón", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lectura({ notasCredito: [notaCreditoLeida()] }, { cantidadEntregada: 8 }, { cantidadRecibida: 1 }),
    );
    const p = await armar();
    expect(p.renglones.map((r) => [r.cubiertoPorNc, r.diferencia])).toEqual([[2, 0], [0, 1]]);
  });
});
