/**
 * confirmarRecepcion() (SPEC-PROV-009 T06: PD6, D5 a D10, D19, R1 a R8, VINC-3).
 *
 * Prisma mockeado con una transacción "de mentira" que descarta las escrituras si el gancho falla:
 * así se verifica el rollback paso por paso (`escrituras` queda vacío). `crearCompra()` es el real
 * (con su caja mockeada), para ver el stock, el costo y los precios que de verdad se escriben; la
 * lectura del proveedor y `crearNotaCreditoProveedor()` están mockeadas (tienen sus propios tests).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { crearNotaCreditoProveedor } from "@/lib/compras/notaCreditoProveedor";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { confirmarRecepcion } from "./confirmar";
import { leerFacturaDelPedido, type LecturaFactura, type RenglonPedidoLeido } from "./lectura";
import {
  facturaLeida,
  lecturaLeida,
  notaCreditoLeida,
  pedidoLeido,
  renglonFactura,
  renglonPedido,
} from "./fixtures";

vi.mock("@/DB/prisma", () => ({
  default: {
    proveedor: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("./lectura", () => ({ leerFacturaDelPedido: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({ resolveStockNotifications: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
vi.mock("@/lib/compras/notaCreditoProveedor", () => ({ crearNotaCreditoProveedor: vi.fn() }));
vi.mock("@/lib/vinculos/proveedorLocal", () => ({ resolverProveedorLocal: vi.fn() }));

const TIENDA = 100n;
const SUCURSAL = 3n;
const COMPRA_ID = 100n;
const NC_PROVEEDOR_LOCAL_ID = 300n;

/** Artículos de la tienda que existen en el mock (id → fila superset: sirve para el R5 y para `crearCompra`). */
const ARTICULOS = [
  { Id: 50n, Codigo: 1050, Descripcion: "Coca-Cola 500 ml", PrecioCosto: "1000" },
  { Id: 51n, Codigo: 1051, Descripcion: "Sprite 500 ml", PrecioCosto: "1000" },
  { Id: 52n, Codigo: 1052, Descripcion: "Fanta 500 ml", PrecioCosto: "1000" },
  { Id: 60n, Codigo: 1060, Descripcion: "Queso hormas", PrecioCosto: "9000" },
].map((a) => ({
  ...a,
  EsCombo: false,
  EstaEliminado: false,
  Precios: [{ ListaPrecioId: 1n, PorcentajeGanancia: "30" }],
  Iva: { Porcentaje: "21" },
  ArticuloStock: [],
}));

/** Escrituras que sobreviven: se vacía lo hecho dentro de una transacción que falla. */
let escrituras: string[];

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

function escribe<T>(nombre: string, valor: T) {
  return vi.fn(async (..._args: unknown[]) => {
    void _args;
    escrituras.push(nombre);
    return valor;
  });
}

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => [{ Id: 1n }] as unknown),
    // Del pedido y de la recepción
    pedidoB2B: {
      findFirst: vi.fn(async () => ({ ProveedorTenantId: 7n }) as unknown),
      updateMany: escribe("pedido.update", { count: 1 }),
    },
    detallePedidoB2B: { updateMany: escribe("detallePedido.update", { count: 1 }) },
    asociacionArticuloProveedor: { upsert: escribe("asociacion.upsert", {}) },
    pedidoB2BEvento: { create: escribe("evento.create", {}) },
    articulo: {
      findMany: vi.fn(async (args: { where: { Id: { in: bigint[] } } }) =>
        ARTICULOS.filter((a) => args.where.Id.in.includes(a.Id)),
      ),
      update: escribe("articulo.update", {}),
    },
    sucursal: { findFirst: vi.fn(async () => ({ Nombre: "Casa Central" }) as unknown) },
    // De la compra (crearCompra real)
    comprobante: { create: escribe("comprobante.create", { Id: COMPRA_ID, Numero: 15 }) },
    comprobante_Compra: { create: escribe("compra.create", {}) },
    detalleComprobante: { create: escribe("detalleComprobante.create", {}) },
    articuloStock: { upsert: escribe("stock.upsert", {}) },
    precioLista: { updateMany: escribe("precioLista.updateMany", {}), update: escribe("precioLista.update", {}) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: escribe("formaPago.create", {}) },
    caja: { updateMany: escribe("caja.updateMany", { count: 1 }), count: vi.fn(async () => 1) },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: escribe("detalleCaja.update", {}),
      create: escribe("detalleCaja.create", {}),
    },
    movimiento: { create: escribe("movimiento.create", { Id: 200n }) },
    movimiento_CuentaCorrienteProveedor: { create: escribe("movimientoCtaCte.create", {}) },
    comprobante_CtaCteProveedor: { create: escribe("compraCtaCte.create", {}) },
  };
}

/** Lo que se le pasó al `create` de un modelo. */
function datosDe(metodo: { mock: { calls: unknown[][] } }, llamada = 0): Record<string, unknown> {
  return (metodo.mock.calls[llamada][0] as { data: Record<string, unknown> }).data;
}

/** El renglón del ejemplo, ya asociado a "Coca-Cola 500 ml" con factor 12. */
const asociado = (sobre: Record<string, unknown> = {}) => ({
  detalleId: 11,
  articuloId: 50,
  factor: 12,
  cantidadRecibida: 3,
  ...sobre,
});

const pagoCtaCte = (monto = 36000) => [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto }];

function params(extra: Record<string, unknown> = {}) {
  return {
    tiendaTenantId: TIENDA,
    usuarioId: 7n,
    empleadoId: 3n,
    sucursalId: SUCURSAL,
    pedidoId: 1n,
    renglones: [asociado()],
    formasPago: pagoCtaCte(),
    ...extra,
  } as never as Parameters<typeof confirmarRecepcion>[0];
}

/** Pedido de 6 cajas, entregó 4 y el proveedor emitió una NC por 2 (§6). */
function lecturaConNc(sobre: Partial<LecturaFactura> = {}): LecturaFactura {
  return lecturaLeida({
    pedido: pedidoLeido({
      estado: "ENTREGADO_PARCIAL",
      renglones: [renglonPedido({ cantidadFacturada: 6, cantidadEntregada: 4 })],
    }),
    factura: facturaLeida({
      total: 72000,
      renglones: [renglonFactura({ cantidad: 6, subtotal: 72000, subtotalConDescuento: 72000 })],
    }),
    notasCredito: [notaCreditoLeida()],
    ...sobre,
  });
}

/** Pedido de 4 cajas entregadas y facturadas (para la diferencia). */
function lecturaDe4(sobre: Partial<LecturaFactura> = {}): LecturaFactura {
  return lecturaLeida({
    pedido: pedidoLeido({ renglones: [renglonPedido({ cantidadFacturada: 4, cantidadEntregada: 4 })] }),
    factura: facturaLeida({
      total: 48000,
      renglones: [renglonFactura({ cantidad: 4, subtotal: 48000, subtotalConDescuento: 48000 })],
    }),
    ...sobre,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  escrituras = [];
  tx = crearTx();
  vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida());
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({ Id: 9n, RazonSocial: "Distribuidora Norte" } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({} as never);
  vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Nombre: "Casa Central" } as never);
  vi.mocked(prisma.articulo.findMany).mockImplementation((async (args: { where: { Id: { in: bigint[] } } }) =>
    ARTICULOS.filter((a) => args.where.Id.in.includes(a.Id))) as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) => {
    const antes = escrituras.length;
    try {
      return await cb(tx);
    } catch (error) {
      escrituras.length = antes; // rollback: se descarta lo que se escribió en la transacción
      throw error;
    }
  }) as never);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 20n } } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(15);
  vi.mocked(resolveStockNotifications).mockResolvedValue(undefined as never);
  vi.mocked(crearNotaCreditoProveedor).mockImplementation((async () => {
    escrituras.push("nc.crear");
    return { Id: NC_PROVEEDOR_LOCAL_ID };
  }) as never);
});

// ---------------------------------------------------------------------------
// §6: los números
// ---------------------------------------------------------------------------

describe("confirmarRecepcion — primera recepción con conversión (§6)", () => {
  it("2 cajas con factor 4,535 suman 9,070 al stock (SPEC-STOCK-002, A13)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones: [renglonPedido({ cantidadFacturada: 2, cantidadEntregada: 2 })] }),
        factura: facturaLeida({
          total: 24000,
          renglones: [renglonFactura({ cantidad: 2, subtotal: 24000, subtotalConDescuento: 24000 })],
        }),
      }),
    );

    await confirmarRecepcion(
      params({ renglones: [asociado({ factor: 4.535, cantidadRecibida: 2 })], formasPago: pagoCtaCte(24000) }),
    );

    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 9.07 } } }),
    );
    // El importe sigue siendo el de la factura
    expect(datosDe(tx.comprobante.create)).toMatchObject({ Total: 24000 });
  });

  it("3 cajas a $12.000 con factor 12: entran 36 unidades, el costo queda en $1.000 y se guarda la asociación", async () => {
    const r = await confirmarRecepcion(params());

    // Compra por lo facturado × factor, con el costo de D5
    expect(datosDe(tx.comprobante.create)).toMatchObject({ Total: 36000, TipoComprobante: 8, TenantId: TIENDA });
    expect(datosDe(tx.detalleComprobante.create)).toMatchObject({
      ArticuloId: 50n,
      Cantidad: 36,
      Precio: 1000,
      Costo: 1000,
      SubTotal: 36000,
    });
    // Stock por lo recibido × factor (R2)
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: { ArticuloId_SucursalId: { ArticuloId: 50n, SucursalId: SUCURSAL } },
      update: { Stock: { increment: 36 } },
      create: { ArticuloId: 50n, SucursalId: SUCURSAL, Stock: 36, TenantId: TIENDA },
    });
    expect(tx.articulo.update).toHaveBeenCalledWith({ where: { Id: 50n }, data: { PrecioCosto: 1000 } });
    // Precios de lista con el margen de cada lista (30 %)
    expect(tx.precioLista.updateMany).toHaveBeenCalledWith({
      where: { ArticuloId: 50n, ListaPrecioId: 1n },
      data: { PrecioFinal: 1300, PorcentajeGanancia: 30 },
    });
    // Proveedor local, observación y pedido de origen
    expect(datosDe(tx.comprobante_Compra.create)).toMatchObject({
      ProveedorId: 9n,
      PedidoB2BId: 1n,
      Observacion: "Factura A 0003-00004567 de Distribuidora Norte",
    });
    // Asociación con factor 12
    expect(tx.asociacionArticuloProveedor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ ArticuloId: 50n, ArticuloProveedorId: 500n, Factor: 12 }),
      }),
    );
    // Campos del pedido
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 1n, TiendaTenantId: TIENDA, RecepcionConfirmada: false },
      data: {
        RecepcionConfirmada: true,
        FechaRecepcion: expect.any(Date),
        UsuarioRecepcionId: 7n,
        ComprobanteCompraId: COMPRA_ID,
      },
    });
    expect(r).toEqual({
      pedidoId: 1,
      proveedorTenantId: 7,
      compraId: 100,
      notasCreditoIds: [],
      diferenciaInformada: false,
      diferencias: [],
      soloMarcarRecibido: false,
    });
  });

  it("deja el evento RECEPCION_CONFIRMADA con el TenantId del proveedor, visible para la tienda (R4)", async () => {
    await confirmarRecepcion(params());
    expect(tx.pedidoB2B.findFirst).toHaveBeenCalledWith({
      where: { Id: 1n, TiendaTenantId: TIENDA },
      select: { ProveedorTenantId: true },
    });
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
    expect(datosDe(tx.pedidoB2BEvento.create)).toMatchObject({
      TenantId: 7n,
      PedidoId: 1n,
      Accion: "RECEPCION_CONFIRMADA",
      UsuarioId: 7n,
      VisibleTienda: true,
    });
  });

  it("la compra se arma con la sucursal de entrega y la observación va también al movimiento", async () => {
    await confirmarRecepcion(params());
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      expect.anything(),
      { tenantId: TIENDA, usuarioId: 7n, sucursalId: SUCURSAL },
      { permisoDominio: "compras:set" },
    );
    expect(datosDe(tx.movimiento.create).Descripcion).toContain("Factura A 0003-00004567 de Distribuidora Norte");
  });

  it("el pago en efectivo sale de la caja y no queda deuda (D8)", async () => {
    await confirmarRecepcion(params({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 36000 }] }));
    expect(datosDe(tx.formaPago.create)).toMatchObject({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 36000 });
    expect(tx.caja.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { TotalSalidaEfectivo: { increment: 36000 } } }),
    );
    expect(tx.comprobante_CtaCteProveedor.create).not.toHaveBeenCalled();
  });

  it("a cuenta corriente deja la deuda con el proveedor", async () => {
    await confirmarRecepcion(params());
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledWith({
      data: { Id: COMPRA_ID, ProveedorId: 9n, Estado: 1 },
    });
  });

  it("factor 5 por kilo: 2 hormas entran 10 kg y el costo es por kilo", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({
          renglones: [
            renglonPedido({
              articuloId: 600,
              unidadVenta: { nombre: "Horma 5 kg", unidades: 5 },
              precioUnitario: 50000,
              cantidadFacturada: 2,
              cantidadEntregada: 2,
            }),
          ],
        }),
        factura: facturaLeida({
          total: 100000,
          renglones: [
            renglonFactura({ articuloId: 600, cantidad: 2, precio: 50000, subtotal: 100000, subtotalConDescuento: 100000 }),
          ],
        }),
      }),
    );
    await confirmarRecepcion(
      params({
        renglones: [asociado({ articuloId: 60, factor: 5, cantidadRecibida: 2 })],
        formasPago: pagoCtaCte(100000),
      }),
    );
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 10 } } }),
    );
    expect(datosDe(tx.detalleComprobante.create)).toMatchObject({ Cantidad: 10, Costo: 10000, SubTotal: 100000 });
  });

  it("los precios nuevos usan el porcentaje que elige la tienda para una lista (D6)", async () => {
    await confirmarRecepcion(
      params({ renglones: [asociado({ preciosLista: [{ listaPrecioId: 1, porcentajeGanancia: 50 }] })] }),
    );
    expect(tx.precioLista.updateMany).toHaveBeenCalledWith({
      where: { ArticuloId: 50n, ListaPrecioId: 1n },
      data: { PrecioFinal: 1500, PorcentajeGanancia: 50 },
    });
  });

  it("una lista que el artículo no tiene o un porcentaje negativo: 400", async () => {
    await expect(
      confirmarRecepcion(params({ renglones: [asociado({ preciosLista: [{ listaPrecioId: 9, porcentajeGanancia: 10 }] })] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      confirmarRecepcion(params({ renglones: [asociado({ preciosLista: [{ listaPrecioId: 1, porcentajeGanancia: -5 }] })] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(escrituras).toEqual([]);
  });

  it("R6: el centavo que sobra va al último renglón y la compra suma el total de la factura", async () => {
    const renglones = [500, 501, 502].map((articuloId, i) =>
      renglonPedido({
        detalleId: 11 + i,
        articuloId,
        unidadVenta: { nombre: "Unidad", unidades: 1 },
        precioUnitario: 33.33,
        cantidadFacturada: 1,
        cantidadEntregada: 1,
      }),
    );
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones }),
        factura: facturaLeida({
          total: 100,
          renglones: [500, 501, 502].map((articuloId) =>
            renglonFactura({ articuloId, cantidad: 1, precio: 33.33, subtotal: 33.33, subtotalConDescuento: 33.33 }),
          ),
        }),
      }),
    );
    await confirmarRecepcion(
      params({
        renglones: [50, 51, 52].map((articuloId, i) =>
          asociado({ detalleId: 11 + i, articuloId, factor: 1, cantidadRecibida: 1 }),
        ),
        formasPago: pagoCtaCte(100),
      }),
    );
    const subtotales = tx.detalleComprobante.create.mock.calls.map((_, i) => datosDe(tx.detalleComprobante.create, i).SubTotal);
    expect(subtotales).toEqual([33.33, 33.33, 33.34]);
  });
});

describe("confirmarRecepcion — NC en la entrega (6 facturadas, 4 entregadas, NC por 2)", () => {
  beforeEach(() => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaConNc());
  });

  it("compra por 6 cajas, NC de proveedor por 2 y entran 48 unidades", async () => {
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) }),
    );

    // La compra es la factura completa
    expect(datosDe(tx.comprobante.create)).toMatchObject({ Total: 72000 });
    expect(datosDe(tx.detalleComprobante.create)).toMatchObject({ Cantidad: 72, Costo: 1000, SubTotal: 72000 });
    // El stock, por lo recibido
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 48 } } }),
    );
    // La NC de proveedor, en unidades de la tienda y con el monto de la NC
    expect(crearNotaCreditoProveedor).toHaveBeenCalledTimes(1);
    expect(crearNotaCreditoProveedor).toHaveBeenCalledWith({
      tx,
      tenantId: TIENDA,
      usuarioId: 7n,
      empleadoId: 3n,
      sucursalId: SUCURSAL,
      proveedorId: 9,
      compraOrigenId: COMPRA_ID,
      pedidoB2BId: 1n,
      observacion: "NC 0003-00000890 de Distribuidora Norte [nc:910]",
      renglones: [{ articuloId: 50, cantidad: 24, subtotal: 24000 }],
      total: 24000,
      fecha: new Date("2026-12-11T15:00:00Z"),
    });
    expect(r.notasCreditoIds).toEqual([300]);
    // Lo que cubre la NC no es una diferencia (D10)
    expect(r.diferenciaInformada).toBe(false);
    const campos = tx.pedidoB2B.updateMany.mock.calls[0][0] as unknown as { data: Record<string, unknown> };
    expect(campos.data).not.toHaveProperty("EstadoDiferencia");
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
  });

  it("la NC se crea después de la compra y antes de cerrar el pedido, en la misma transacción", async () => {
    await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) }),
    );
    const orden = ["comprobante.create", "stock.upsert", "nc.crear", "asociacion.upsert", "pedido.update", "evento.create"];
    expect(escrituras.filter((e) => orden.includes(e)).filter((e, i, a) => a.indexOf(e) === i)).toEqual(orden);
  });

  it("si recibe menos de lo que entregaron, la diferencia es lo que no cubre la NC", async () => {
    // 6 facturadas, NC por 2, entregó 4: recibe 3 → diferencia 6 − 2 − 3 = 1
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 3, motivo: "ROTURA" })], formasPago: pagoCtaCte(72000) }),
    );
    expect(r.diferencias).toMatchObject([{ cantidad: 1, motivo: "ROTURA" }]);
    expect(r.diferenciaInformada).toBe(true);
  });

  it("una NC por emitir también cubre lo que falta (D10)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaConNc({
        notasCredito: [],
        ncPorEmitir: [
          {
            id: 5,
            paradaId: 1,
            esDevolucion: false,
            anulacion: false,
            esperaArca: false,
            legible: true,
            renglones: [{ detalleId: 11, articuloId: 500, cantidad: 2 }],
          },
        ],
      }),
    );
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) }),
    );
    expect(r.diferenciaInformada).toBe(false);
    expect(crearNotaCreditoProveedor).not.toHaveBeenCalled();
  });

  it("una NC con un artículo que no está en el pedido: 400 y no queda nada", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaConNc({
        notasCredito: [notaCreditoLeida({ renglones: [renglonFactura({ articuloId: 999, cantidad: 2, subtotal: 24000, subtotalConDescuento: 24000 })] })],
      }),
    );
    await expect(
      confirmarRecepcion(params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(escrituras).toEqual([]);
  });
});

describe("confirmarRecepcion — diferencia informada (D10)", () => {
  it("4 entregadas y recibe 3 con ROTURA: entran 36, queda INFORMADA y la deuda sigue siendo la de 4 cajas", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaDe4());
    const r = await confirmarRecepcion(
      params({
        renglones: [asociado({ cantidadRecibida: 3, motivo: "ROTURA", comentario: "Una caja rota" })],
        formasPago: pagoCtaCte(48000),
      }),
    );

    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 36 } } }),
    );
    // La compra sigue siendo la factura completa
    expect(datosDe(tx.comprobante.create)).toMatchObject({ Total: 48000 });
    expect(datosDe(tx.detalleComprobante.create)).toMatchObject({ Cantidad: 48 });
    expect(tx.comprobante_CtaCteProveedor.create).toHaveBeenCalledTimes(1);
    // Lo contado, con su motivo
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 11n, PedidoId: 1n },
      data: { CantidadRecibida: 3, MotivoDiferenciaRecepcion: "ROTURA", ComentarioRecepcion: "Una caja rota" },
    });
    // El pedido queda con diferencia informada
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ RecepcionConfirmada: true, EstadoDiferencia: "INFORMADA" }),
      }),
    );
    expect(r.diferenciaInformada).toBe(true);
    expect(r.diferencias).toEqual([
      { detalleId: 11, articuloProveedorId: 500, descripcion: "Gaseosa 500 ml", cantidad: 1, motivo: "ROTURA" },
    ]);
    // Los dos eventos, visibles para la tienda
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(2);
    expect(datosDe(tx.pedidoB2BEvento.create, 1)).toMatchObject({
      TenantId: 7n,
      Accion: "DIFERENCIA_INFORMADA",
      VisibleTienda: true,
      Detalle: "La tienda informó una diferencia: Gaseosa 500 ml: 1 (rotura)",
    });
  });

  it("en reparto con 4 de 5: no hay diferencia y el motivo se guarda (D22, PQ5)", async () => {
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
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 4, motivo: "FALTANTE" })], formasPago: pagoCtaCte(60000) }),
    );
    expect(r.diferenciaInformada).toBe(false);
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ CantidadRecibida: 4, MotivoDiferenciaRecepcion: "FALTANTE" }),
      }),
    );
    const campos = tx.pedidoB2B.updateMany.mock.calls[0][0] as unknown as { data: Record<string, unknown> };
    expect(campos.data).not.toHaveProperty("EstadoDiferencia");
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
    // entran 48 unidades (4 × 12) y la compra es por las 5 cajas
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 48 } } }),
    );
    expect(datosDe(tx.detalleComprobante.create)).toMatchObject({ Cantidad: 60 });
  });

  it("recibe todo lo entregado: el motivo no se guarda y no hay diferencia", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaDe4());
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 4, motivo: "OTRO" })], formasPago: pagoCtaCte(48000) }),
    );
    expect(r.diferenciaInformada).toBe(false);
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ CantidadRecibida: 4, MotivoDiferenciaRecepcion: null }),
      }),
    );
  });

  it("recibe 0: no entra stock pero sí se registra la compra y la diferencia", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaDe4());
    const r = await confirmarRecepcion(
      params({ renglones: [asociado({ cantidadRecibida: 0, motivo: "FALTANTE" })], formasPago: pagoCtaCte(48000) }),
    );
    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(r.diferencias).toMatchObject([{ cantidad: 4 }]);
  });
});

describe("confirmarRecepcion — presupuesto y remito (TIENDA-7, D7)", () => {
  it("la observación dice 'Presupuesto N.º 120 de …' y la compra va sin datos fiscales", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        factura: facturaLeida({
          tipo: 4,
          tipoTexto: "Presupuesto",
          letra: null,
          esFiscal: false,
          puntoVenta: null,
          numero: "00000120",
          numeroTexto: "00000120",
        }),
      }),
    );
    await confirmarRecepcion(params());
    const compra = datosDe(tx.comprobante_Compra.create);
    expect(compra.Observacion).toBe("Presupuesto N.º 120 de Distribuidora Norte");
    expect(compra.PrecepcionIB).toBe(0);
    expect(compra.PrecepcionTemp).toBe(0);
  });

  it("un remito dice 'Remito N.º 7 de …'", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        factura: facturaLeida({ tipo: 5, tipoTexto: "Remito", letra: null, esFiscal: false, numero: "00000007", numeroTexto: "00000007" }),
      }),
    );
    await confirmarRecepcion(params());
    expect(datosDe(tx.comprobante_Compra.create).Observacion).toBe("Remito N.º 7 de Distribuidora Norte");
  });
});

describe("confirmarRecepcion — errores", () => {
  it("la segunda confirmación responde 409 (R3) y no abre ninguna transacción", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true }) }),
    );
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({
      statusCode: 409,
      message: "Este pedido ya se recibió",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("si otra confirmación llegó primero (0 filas en la actualización condicional): 409 y no queda nada", async () => {
    tx.pedidoB2B.updateMany.mockImplementationOnce(async () => ({ count: 0 }));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({
      statusCode: 409,
      message: "Este pedido ya se recibió",
    });
    expect(escrituras).toEqual([]);
  });

  it("si el pedido se confirmó mientras se esperaba el bloqueo: 409 y no queda nada", async () => {
    vi.mocked(leerFacturaDelPedido)
      .mockResolvedValueOnce(lecturaLeida())
      .mockResolvedValueOnce(lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true }) }));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 409 });
    expect(escrituras).toEqual([]);
  });

  it("sucursal equivocada: 400 con el nombre de la sucursal de entrega (R7) y no se abre la transacción", async () => {
    await expect(confirmarRecepcion(params({ sucursalId: 5n }))).rejects.toMatchObject({
      statusCode: 400,
      message: "Cambiá a la sucursal Casa Central para recibir este pedido",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin caja abierta: el error de caja de siempre y no queda nada", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({
      statusCode: 409,
      message: "No hay una caja abierta en esta sucursal",
    });
    expect(escrituras).toEqual([]);
  });

  it("un pedido de otra tienda: 404 de la lectura", async () => {
    vi.mocked(leerFacturaDelPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("el bloqueo del pedido sin filas (no es de la tienda): 404 y no queda nada", async () => {
    // La 1.ª consulta cruda es el lock de Articulo de crearCompra; la 2.ª, la del pedido
    tx.$queryRaw.mockResolvedValueOnce([{ Id: 1n }]).mockResolvedValueOnce([]);
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(escrituras).toEqual([]);
  });

  it("el pedido se bloquea con FOR UPDATE filtrando por la tienda, antes de releer", async () => {
    await confirmarRecepcion(params());
    // calls[0] es el lock de Articulo de crearCompra; el del pedido es el siguiente
    const [textos, ...valores] = tx.$queryRaw.mock.calls[1] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(textos.join("?")).toMatch(/FROM "PedidoB2B"/);
    expect(textos.join("?")).toMatch(/"TiendaTenantId"/);
    expect(textos.join("?")).toMatch(/FOR UPDATE/);
    expect(valores).toEqual([1n, TIENDA]);
    // la caja se toma antes que el pedido (orden de locks de crearCompra)
    expect(vi.mocked(exigirCajaParaEscritura).mock.invocationCallOrder[0]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder[1],
    );
  });

  it("si el proveedor tocó el pedido mientras se confirmaba (cambió la NC): 409 y no queda nada", async () => {
    vi.mocked(leerFacturaDelPedido)
      .mockResolvedValueOnce(lecturaLeida())
      .mockResolvedValueOnce(lecturaLeida({ notasCredito: [notaCreditoLeida()] }));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 409 });
    expect(escrituras).toEqual([]);
  });

  it("un renglón sin asociar: 400 y no se abre la transacción (D3)", async () => {
    await expect(
      confirmarRecepcion(params({ renglones: [{ detalleId: 11, cantidadRecibida: 3 }] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("recibir de más o sin motivo: 400 (R8)", async () => {
    await expect(confirmarRecepcion(params({ renglones: [asociado({ cantidadRecibida: 4 })] }))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(confirmarRecepcion(params({ renglones: [asociado({ cantidadRecibida: 2 })] }))).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("R5: un artículo combo o ajeno es 400", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([{ ...ARTICULOS[0], EsCombo: true }] as never);
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 400 });
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([] as never);
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("las formas de pago tienen que sumar el total de la factura (400)", async () => {
    await expect(confirmarRecepcion(params({ formasPago: pagoCtaCte(30000) }))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(confirmarRecepcion(params({ formasPago: [] }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      confirmarRecepcion(params({ formasPago: [{ tipoPago: 9, monto: 36000 }] })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("pedido todavía facturado o sin factura: 409", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ pedido: pedidoLeido({ estado: "FACTURADO" }) }));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ factura: null }));
    await expect(confirmarRecepcion(params())).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("confirmarRecepcion — el vínculo no se mira (VINC-3)", () => {
  it("con el vínculo bloqueado o cancelado se confirma igual: solo se busca el proveedor local", async () => {
    // El mock de prisma no tiene `vinculoComercial`: si el código lo consultara, fallaría
    const r = await confirmarRecepcion(params());
    expect(r.compraId).toBe(100);
    expect(prisma.proveedor.findFirst).toHaveBeenCalledWith({
      where: { TenantId: TIENDA, ProveedorTenantId: 7n, EstaEliminado: false },
      select: { Id: true, RazonSocial: true },
    });
  });

  it("si la tienda todavía no tiene el proveedor local, lo resuelve (spec 6) y sigue", async () => {
    vi.mocked(prisma.proveedor.findFirst)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ Id: 9n, RazonSocial: "Distribuidora Norte" } as never);
    vi.mocked(resolverProveedorLocal).mockResolvedValue({ proveedorId: 9, origen: "CREADO" });
    const r = await confirmarRecepcion(params());
    expect(resolverProveedorLocal).toHaveBeenCalledWith(prisma, {
      tiendaTenantId: TIENDA,
      proveedorTenantId: 7,
      eleccion: { crear: {} },
    });
    expect(r.compraId).toBe(100);
  });
});

describe("confirmarRecepcion — rollback: si falla un paso, no queda nada", () => {
  const pasos: [string, () => void][] = [
    ["la compra", () => tx.comprobante.create.mockImplementationOnce(async () => { throw new Error("falla"); })],
    ["el stock", () => tx.articuloStock.upsert.mockImplementationOnce(async () => { throw new Error("falla"); })],
    ["la NC de proveedor", () => vi.mocked(crearNotaCreditoProveedor).mockRejectedValueOnce(new Error("falla"))],
    ["la asociación", () => tx.asociacionArticuloProveedor.upsert.mockImplementationOnce(async () => { throw new Error("falla"); })],
    ["los renglones del pedido", () => tx.detallePedidoB2B.updateMany.mockImplementationOnce(async () => { throw new Error("falla"); })],
    ["el pedido", () => tx.pedidoB2B.updateMany.mockImplementationOnce(async () => { throw new Error("falla"); })],
    ["el evento", () => tx.pedidoB2BEvento.create.mockImplementationOnce(async () => { throw new Error("falla"); })],
  ];

  it("sin fallas, el escenario completo sí escribe (el rollback no es trivial)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaConNc());
    await confirmarRecepcion(params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) }));
    expect(escrituras).toEqual(
      expect.arrayContaining([
        "comprobante.create",
        "stock.upsert",
        "nc.crear",
        "asociacion.upsert",
        "detallePedido.update",
        "pedido.update",
        "evento.create",
      ]),
    );
  });

  it.each(pasos)("falla %s: se descarta todo", async (_nombre, fallar) => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaConNc());
    fallar();
    await expect(
      confirmarRecepcion(params({ renglones: [asociado({ cantidadRecibida: 4 })], formasPago: pagoCtaCte(72000) })),
    ).rejects.toThrow("falla");
    expect(escrituras).toEqual([]);
  });

  it("falla el segundo evento (la diferencia): se descarta todo", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaDe4());
    tx.pedidoB2BEvento.create
      .mockImplementationOnce(async () => {
        escrituras.push("evento.create");
        return {};
      })
      .mockImplementationOnce(async () => {
        throw new Error("falla");
      });
    await expect(
      confirmarRecepcion(
        params({ renglones: [asociado({ cantidadRecibida: 3, motivo: "ROTURA" })], formasPago: pagoCtaCte(48000) }),
      ),
    ).rejects.toThrow("falla");
    expect(escrituras).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// "Marcar como recibido sin cargar la compra" (D19)
// ---------------------------------------------------------------------------

describe("confirmarRecepcion — soloMarcarRecibido (D19)", () => {
  const marcar = (extra: Record<string, unknown> = {}) =>
    confirmarRecepcion(params({ soloMarcarRecibido: true, renglones: [], formasPago: [], ...extra }));

  it("solo cambia los campos del pedido y deja el evento: sin compra, NC, stock ni caja", async () => {
    const r = await marcar();

    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    for (const metodo of [
      tx.comprobante.create,
      tx.comprobante_Compra.create,
      tx.articuloStock.upsert,
      tx.articulo.update,
      tx.precioLista.updateMany,
      tx.formaPago.create,
      tx.caja.updateMany,
      tx.movimiento.create,
      tx.asociacionArticuloProveedor.upsert,
      tx.detallePedidoB2B.updateMany,
    ]) {
      expect(metodo).not.toHaveBeenCalled();
    }
    expect(crearNotaCreditoProveedor).not.toHaveBeenCalled();
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 1n, TiendaTenantId: TIENDA, RecepcionConfirmada: false },
      data: { RecepcionConfirmada: true, FechaRecepcion: expect.any(Date), UsuarioRecepcionId: 7n },
    });
    expect(datosDe(tx.pedidoB2BEvento.create)).toMatchObject({
      Accion: "RECEPCION_CONFIRMADA",
      Detalle: "La tienda marcó el pedido como recibido",
    });
    expect(r).toMatchObject({ compraId: null, notasCreditoIds: [], soloMarcarRecibido: true, diferenciaInformada: false });
  });

  it("bloquea el pedido y valida: ya recibido es 409 y la sucursal equivocada, 400", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true }) }));
    await expect(marcar()).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida());
    await expect(marcar({ sucursalId: 5n })).rejects.toMatchObject({
      statusCode: 400,
      message: "Cambiá a la sucursal Casa Central para recibir este pedido",
    });
    expect(escrituras).toEqual([]);
  });

  it("si viene el conteo, se valida y se guarda; una diferencia queda informada", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaDe4());
    const r = await marcar({ renglones: [{ detalleId: 11, cantidadRecibida: 3, motivo: "ROTURA" }] });
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.asociacionArticuloProveedor.upsert).not.toHaveBeenCalled();
    expect(r.diferenciaInformada).toBe(true);
    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
  });

  it("lo recibido de más es 400 también acá", async () => {
    await expect(marcar({ renglones: [{ detalleId: 11, cantidadRecibida: 9 }] })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("otra confirmación en el medio: 409 y no queda nada", async () => {
    tx.pedidoB2B.updateMany.mockImplementationOnce(async () => ({ count: 0 }));
    await expect(marcar()).rejects.toMatchObject({ statusCode: 409 });
    expect(escrituras).toEqual([]);
  });

  it("falla el evento: se descarta todo", async () => {
    tx.pedidoB2BEvento.create.mockImplementationOnce(async () => {
      throw new Error("falla");
    });
    await expect(marcar()).rejects.toThrow("falla");
    expect(escrituras).toEqual([]);
  });
});

describe("confirmarRecepcion — dos renglones del mismo artículo (SPEC-PROV-013, PD9)", () => {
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

  const contar = (promo = {}, lista = {}, factor = 1) =>
    params({
      renglones: [
        asociado({ factor, cantidadRecibida: 10, ...promo }),
        asociado({ factor, detalleId: 12, cantidadRecibida: 2, ...lista }),
      ],
      formasPago: pagoCtaCte(100000),
    });
  const sumar = (valores: unknown[]) => valores.reduce((s: number, v) => s + Math.round(Number(v) * 100), 0) / 100;

  it("la compra suma 12 unidades y el total exacto de la factura, al costo promedio", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lectura());
    await confirmarRecepcion(contar());

    const detalles = [0, 1].map((i) => datosDe(tx.detalleComprobante.create, i));
    expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(2);
    expect(detalles.map((d) => d.Cantidad)).toEqual([10, 2]);
    expect(detalles.map((d) => d.Costo)).toEqual([8333.33, 8333.33]);
    expect(sumar(detalles.map((d) => d.SubTotal))).toBe(100000);
    expect(datosDe(tx.comprobante.create)).toMatchObject({ Total: 100000 });
    const stock = tx.articuloStock.upsert.mock.calls.map(
      (c) => (c[0] as { update: { Stock: { increment: number } } }).update.Stock.increment,
    );
    expect(stock).toEqual([10, 2]);
  });

  it("entrega parcial con NC por 2: sin diferencia, y la NC pasa una sola vez", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lectura({ notasCredito: [notaCreditoLeida()] }, { cantidadEntregada: 8 }),
    );
    const r = await confirmarRecepcion(contar({ cantidadRecibida: 8 }));
    expect(r.diferencias).toEqual([]);
    expect(crearNotaCreditoProveedor).toHaveBeenCalledTimes(1);
  });

  it("la NC no tapa lo que la tienda contó de menos en el otro renglón", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lectura({ notasCredito: [notaCreditoLeida()] }, { cantidadEntregada: 8 }),
    );
    const r = await confirmarRecepcion(contar({ cantidadRecibida: 8 }, { cantidadRecibida: 1, motivo: "ROTURA" }));
    expect(r.diferencias).toMatchObject([{ detalleId: 12, cantidad: 1, motivo: "ROTURA" }]);
  });

  it.each([
    ["artículo", { articuloId: 51 }],
    ["factor", { factor: 6 }],
    ["porcentajes", { preciosLista: [{ listaPrecioId: 1, porcentajeGanancia: 80 }] }],
  ])("con distinto %s en cada renglón: 400 y no se guarda nada", async (_nombre, distinto) => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lectura());
    await expect(confirmarRecepcion(contar({}, distinto))).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("está en dos renglones"),
    });
    expect(escrituras).toEqual([]);
  });

  it("con los mismos porcentajes en los dos, confirma", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lectura());
    const iguales = { preciosLista: [{ listaPrecioId: 1, porcentajeGanancia: 80 }] };
    await expect(confirmarRecepcion(contar(iguales, iguales))).resolves.toMatchObject({ compraId: 100 });
  });
});
