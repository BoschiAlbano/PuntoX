/**
 * ventaStore en modo pedido (SPEC-PROV-006, PD6): carga, cliente fijo, limpieza y
 * que el pedido no se persista.
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from "vitest";
import { useVentaStore, type PedidoEnVenta } from "./ventaStore";

const pedido: PedidoEnVenta = {
  id: 7,
  numeroTexto: "PED-000007",
  tiendaNombre: "Almacén Don Pepe",
  condicionPago: "CTA_CTE",
  depositoId: 3,
  depositoNombre: "Depósito Central",
  desde: "pedido",
  cantidadesPedidas: { 11: 5 },
  cantidadesReservadas: { 11: 5 },
};
const cliente = { Id: 40, Nombre: "Almacén Don Pepe", ListaPrecioId: 2 } as any;
const item = {
  Id: 11, ArticuloId: 11, Codigo: 101, Descripcion: "Coca", cantidad: 5, precio: 1000, subtotal: 5000,
} as any;

describe("ventaStore: pedido", () => {
  beforeEach(() => {
    localStorage.clear();
    useVentaStore.getState().clearVenta();
  });

  it("empieza sin pedido", () => {
    expect(useVentaStore.getState().pedido).toBeNull();
  });

  it("cargarPedido reemplaza el carrito, fija el cliente y toma su lista de precios", () => {
    useVentaStore.setState({ descuentoPorcentaje: 10, pagos: [{ tipoPago: 1, monto: 5 }] });
    useVentaStore.getState().cargarPedido({ pedido, cliente, items: [item] });

    const estado = useVentaStore.getState();
    expect(estado.pedido).toEqual(pedido);
    expect(estado.items).toEqual([item]);
    expect(estado.cliente).toBe(cliente);
    expect(estado.listaPrecios).toBe(2);
    expect(estado.descuentoPorcentaje).toBe(0);
    expect(estado.pagos).toEqual([]);
  });

  it("con un pedido el cliente no se puede cambiar", () => {
    useVentaStore.getState().cargarPedido({ pedido, cliente, items: [item] });
    useVentaStore.getState().setCliente({ Id: 99, Nombre: "Otro" } as any);

    expect(useVentaStore.getState().cliente.Id).toBe(40);
  });

  it("sin pedido el cliente se cambia como siempre", () => {
    useVentaStore.getState().setCliente({ Id: 99, Nombre: "Otro", ListaPrecioId: 4 } as any);

    expect(useVentaStore.getState().cliente.Id).toBe(99);
    expect(useVentaStore.getState().listaPrecios).toBe(4);
  });

  it("clearVenta limpia el pedido", () => {
    useVentaStore.getState().cargarPedido({ pedido, cliente, items: [item] });
    useVentaStore.getState().clearVenta();

    const estado = useVentaStore.getState();
    expect(estado.pedido).toBeNull();
    expect(estado.items).toEqual([]);
    expect(estado.cliente.Id).toBe(0);
  });

  it("no persiste el pedido ni su carrito: una recarga sin ?pedido arranca vacía", () => {
    useVentaStore.getState().cargarPedido({ pedido, cliente, items: [item] });

    const guardado = JSON.parse(localStorage.getItem("venta-storage") ?? "{}");
    expect(guardado.state.pedido).toBeUndefined();
    expect(guardado.state.items).toEqual([]);
    expect(guardado.state.cliente.Id).toBe(0);
  });

  it("sin pedido sigue persistiendo el carrito", () => {
    useVentaStore.setState({ items: [item] });

    const guardado = JSON.parse(localStorage.getItem("venta-storage") ?? "{}");
    expect(guardado.state.items).toHaveLength(1);
  });
});
