/**
 * guardarConteo() (SPEC-PROV-009 T06: PD5, D15, R1, R5, R8, R10, D22).
 * Prisma y la lectura del proveedor mockeados: se verifica lo que se escribe y, sobre todo, lo que
 * NO se toca (stock, compra, caja, cuenta corriente).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createError } from "@/lib/errors/types";
import { crearCompra } from "@/lib/compras/crearCompra";
import { guardarConteo } from "./contar";
import { leerFacturaDelPedido } from "./lectura";
import { lecturaLeida, pedidoLeido, renglonFactura, renglonPedido, facturaLeida } from "./fixtures";

vi.mock("./lectura", () => ({ leerFacturaDelPedido: vi.fn() }));
vi.mock("@/lib/compras/crearCompra", () => ({ crearCompra: vi.fn() }));

const TIENDA = 100n;

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => [{ Id: 1n }] as unknown),
    articulo: {
      findMany: vi.fn(
        async () =>
          [
            {
              Id: 50n,
              Codigo: 1050,
              Descripcion: "Coca-Cola 500 ml",
              EsCombo: false,
              EstaEliminado: false,
              Precios: [],
            },
          ] as unknown[],
      ),
    },
    detallePedidoB2B: { updateMany: vi.fn(async () => ({ count: 1 })) },
    asociacionArticuloProveedor: { upsert: vi.fn(async () => ({})) },
    pedidoB2B: { updateMany: vi.fn(async () => ({ count: 1 })) },
    // Nada de esto se tiene que tocar al contar (R1, R10)
    articuloStock: { upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    comprobante: { create: vi.fn() },
    comprobante_Compra: { create: vi.fn() },
    comprobante_CtaCteProveedor: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    caja: { updateMany: vi.fn() },
    detalleCaja: { create: vi.fn(), update: vi.fn() },
    formaPago: { create: vi.fn() },
    precioLista: { updateMany: vi.fn(), update: vi.fn() },
    pedidoB2BEvento: { create: vi.fn() },
  };
}

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

const params = (renglones: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  tiendaTenantId: TIENDA,
  usuarioId: 7n,
  pedidoId: 1n,
  renglones: renglones as never,
  ...extra,
});

/** El renglón del ejemplo, ya asociado a "Coca-Cola 500 ml" con factor 12. */
const asociado = (sobre: Record<string, unknown> = {}) => ({
  detalleId: 11,
  articuloId: 50,
  factor: 12,
  cantidadRecibida: 3,
  ...sobre,
});

function ejecutar(renglones: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return guardarConteo(tx as never, params(renglones, extra));
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida());
});

describe("guardarConteo — guarda sin tocar nada de la compra (R1, R10)", () => {
  it("guarda lo recibido, el conteo y la asociación; no toca stock, compra, caja ni cuenta corriente", async () => {
    const r = await ejecutar([asociado()]);

    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 11n, PedidoId: 1n },
      data: { CantidadRecibida: 3, MotivoDiferenciaRecepcion: null, ComentarioRecepcion: null },
    });
    expect(tx.asociacionArticuloProveedor.upsert).toHaveBeenCalledWith({
      where: {
        TenantId_ProveedorTenantId_ArticuloProveedorId: {
          TenantId: TIENDA,
          ProveedorTenantId: 7n,
          ArticuloProveedorId: 500n,
        },
      },
      create: {
        TenantId: TIENDA,
        ProveedorTenantId: 7n,
        ArticuloProveedorId: 500n,
        ArticuloId: 50n,
        Factor: 12,
      },
      update: { ArticuloId: 50n, Factor: 12 },
    });
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 1n, TiendaTenantId: TIENDA, RecepcionConfirmada: false },
      data: { RecepcionContada: true, FechaConteo: expect.any(Date), UsuarioConteoId: 7n },
    });
    expect(r).toMatchObject({ pedidoId: 1, renglones: 1, sinAsociar: 0, asociaciones: 1 });

    // R1 y R10: nada de la compra
    expect(crearCompra).not.toHaveBeenCalled();
    for (const metodo of [
      tx.articuloStock.upsert,
      tx.articuloStock.update,
      tx.articuloStock.updateMany,
      tx.comprobante.create,
      tx.comprobante_Compra.create,
      tx.comprobante_CtaCteProveedor.create,
      tx.movimiento.create,
      tx.caja.updateMany,
      tx.detalleCaja.create,
      tx.detalleCaja.update,
      tx.formaPago.create,
      tx.precioLista.updateMany,
      tx.precioLista.update,
      tx.pedidoB2BEvento.create,
    ]) {
      expect(metodo).not.toHaveBeenCalled();
    }
  });

  it("bloquea el pedido de la tienda antes de leer (FOR UPDATE, filtrando TiendaTenantId)", async () => {
    await ejecutar([asociado()]);
    const [textos, ...valores] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(textos.join("?")).toMatch(/FOR UPDATE/);
    expect(textos.join("?")).toMatch(/"TiendaTenantId"/);
    expect(valores).toEqual([1n, TIENDA]);
    // el bloqueo va antes de la lectura
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(leerFacturaDelPedido).mock.invocationCallOrder[0],
    );
  });

  it("se puede repetir: guarda de nuevo el conteo corregido", async () => {
    await ejecutar([asociado({ cantidadRecibida: 3, motivo: "ROTURA" })]);
    await ejecutar([asociado({ cantidadRecibida: 2, motivo: "ROTURA" })]);
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledTimes(2);
  });

  it("un renglón sin artículo se guarda igual y queda sin asociar", async () => {
    const r = await ejecutar([{ detalleId: 11, cantidadRecibida: 3 }]);
    expect(tx.asociacionArticuloProveedor.upsert).not.toHaveBeenCalled();
    expect(tx.articulo.findMany).not.toHaveBeenCalled();
    expect(r).toMatchObject({ sinAsociar: 1, asociaciones: 0 });
  });

  it("menos que lo entregado guarda el motivo y el comentario (D10)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({ renglones: [renglonPedido({ cantidadFacturada: 4, cantidadEntregada: 4 })] }),
        factura: facturaLeida({
          total: 48000,
          renglones: [renglonFactura({ cantidad: 4, subtotal: 48000, subtotalConDescuento: 48000 })],
        }),
      }),
    );
    await ejecutar([asociado({ cantidadRecibida: 3, motivo: "ROTURA", comentario: " Vino una caja rota " })]);
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 11n, PedidoId: 1n },
      data: { CantidadRecibida: 3, MotivoDiferenciaRecepcion: "ROTURA", ComentarioRecepcion: "Vino una caja rota" },
    });
  });

  it("en reparto: 4 de 5 con motivo se guarda (D22)", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({
        pedido: pedidoLeido({
          estado: "EN_REPARTO",
          renglones: [renglonPedido({ cantidadFacturada: 5, cantidadEntregada: null })],
        }),
      }),
    );
    await ejecutar([asociado({ cantidadRecibida: 4, motivo: "FALTANTE" })]);
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ CantidadRecibida: 4, MotivoDiferenciaRecepcion: "FALTANTE" }),
      }),
    );
  });
});

describe("guardarConteo — validaciones", () => {
  it("un pedido de otra tienda es 404 y no se escribe nada", async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(leerFacturaDelPedido).not.toHaveBeenCalled();
  });

  it("la lectura del proveedor también responde 404 si no es de la tienda", async () => {
    vi.mocked(leerFacturaDelPedido).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 404 });
  });

  it("con la recepción ya confirmada responde 409", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ recepcionConfirmada: true }) }),
    );
    await expect(ejecutar([asociado()])).rejects.toMatchObject({
      statusCode: 409,
      message: "Este pedido ya se recibió",
    });
    expect(tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("si se confirmó en el medio (0 filas en la actualización condicional) responde 409", async () => {
    tx.pedidoB2B.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 409 });
  });

  it.each(["FACTURADO", "NO_ENTREGADO", "ANULADO"])(
    "un pedido %s todavía no se puede recibir (409)",
    async (estado) => {
      vi.mocked(leerFacturaDelPedido).mockResolvedValue(
        lecturaLeida({ pedido: pedidoLeido({ estado: estado as never }) }),
      );
      await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 409 });
    },
  );

  it.each(["EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL"])("un pedido %s se puede contar", async (estado) => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ estado: estado as never }) }),
    );
    await expect(ejecutar([asociado()])).resolves.toMatchObject({ renglones: 1 });
  });

  it("sin factura responde 409", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(lecturaLeida({ factura: null }));
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 409 });
  });

  it("falta contar un renglón: 400", async () => {
    await expect(ejecutar([])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un renglón de otro pedido o repetido: 400", async () => {
    await expect(ejecutar([asociado(), asociado({ detalleId: 99 })])).rejects.toMatchObject({ statusCode: 400 });
    await expect(ejecutar([asociado(), asociado()])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("recibir de más: 400 (R8)", async () => {
    await expect(ejecutar([asociado({ cantidadRecibida: 4 })])).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("menos que lo entregado sin motivo: 400 (R8)", async () => {
    await expect(ejecutar([asociado({ cantidadRecibida: 2 })])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un motivo que no existe: 400", async () => {
    await expect(ejecutar([asociado({ cantidadRecibida: 2, motivo: "NADA" })])).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("el factor tiene que ser mayor que 0 y con hasta 3 decimales (D4)", async () => {
    await expect(ejecutar([asociado({ factor: 0 })])).rejects.toMatchObject({ statusCode: 400 });
    await expect(ejecutar([asociado({ factor: -1 })])).rejects.toMatchObject({ statusCode: 400 });
    await expect(ejecutar([asociado({ factor: 4.5355 })])).rejects.toMatchObject({ statusCode: 400 });
    await expect(ejecutar([asociado({ factor: 5 })])).resolves.toBeDefined();
    await expect(ejecutar([asociado({ factor: 2.5 })])).resolves.toBeDefined();
  });

  it("guarda el factor y lo recibido con 3 decimales, sin redondear (SPEC-STOCK-002, A13)", async () => {
    await ejecutar([asociado({ factor: 4.535, cantidadRecibida: 0.355, motivo: "ROTURA" })]);
    expect(tx.asociacionArticuloProveedor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { ArticuloId: 50n, Factor: 4.535 } }),
    );
    expect(tx.detallePedidoB2B.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ CantidadRecibida: 0.355 }) }),
    );
  });

  it("un artículo con artículo pero sin factor: 400", async () => {
    await expect(ejecutar([{ detalleId: 11, articuloId: 50, cantidadRecibida: 3 }])).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("R5: un artículo de otra tienda, dado de baja o combo es 400 y no se guarda nada", async () => {
    tx.articulo.findMany.mockResolvedValueOnce([]);
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 400 });

    tx.articulo.findMany.mockResolvedValueOnce([
      { Id: 50n, Codigo: 1, Descripcion: "Viejo", EsCombo: false, EstaEliminado: true, Precios: [] },
    ]);
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 400 });

    tx.articulo.findMany.mockResolvedValueOnce([
      { Id: 50n, Codigo: 1, Descripcion: "Combo", EsCombo: true, EstaEliminado: false, Precios: [] },
    ]);
    await expect(ejecutar([asociado()])).rejects.toMatchObject({ statusCode: 400 });

    expect(tx.asociacionArticuloProveedor.upsert).not.toHaveBeenCalled();
    expect(tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("el artículo se busca filtrando por la tienda de la sesión", async () => {
    await ejecutar([asociado()]);
    expect(tx.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: { in: [50n] }, TenantId: TIENDA } }),
    );
  });

  it("un comentario de más de 300 caracteres: 400", async () => {
    await expect(ejecutar([asociado({ comentario: "x".repeat(301) })])).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("guardarConteo — dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  it("con distinto factor en cada uno: 400 y no se guarda nada", async () => {
    vi.mocked(leerFacturaDelPedido).mockResolvedValue(
      lecturaLeida({ pedido: pedidoLeido({ renglones: [renglonPedido(), renglonPedido({ detalleId: 12 })] }) }),
    );
    await expect(ejecutar([asociado(), asociado({ detalleId: 12, factor: 6 })])).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("está en dos renglones"),
    });
    expect(tx.asociacionArticuloProveedor.upsert).not.toHaveBeenCalled();
    expect(tx.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });
});
