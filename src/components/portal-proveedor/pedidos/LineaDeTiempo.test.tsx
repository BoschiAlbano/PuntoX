/**
 * Línea de tiempo del pedido: todo el historial con el nombre de cada usuario
 * (SPEC-PROV-005, T11, D19, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { LineaDeTiempo, textoAutorPedido } from "./LineaDeTiempo";
import { textoAccion, type EventoPedido } from "./tipos";

const evento = (id: number, extra: Partial<EventoPedido> = {}): EventoPedido => ({
  id,
  fecha: "2026-12-15T15:30:00.000Z",
  accion: "ENVIAR",
  estadoAnterior: null,
  estadoNuevo: "EN_REVISION",
  lado: "TIENDA",
  usuario: "Almacén Don Pepe",
  detalle: null,
  visibleTienda: true,
  comprobanteId: null,
  repartoId: null,
  ...extra,
});

describe("LineaDeTiempo", () => {
  it("sin eventos lo avisa", () => {
    render(<LineaDeTiempo eventos={[]} />);
    expect(screen.getByText("Todavía no hay movimientos.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("lista los eventos en el orden que llegan, con acción, fecha en hora Argentina y autor", () => {
    render(
      <LineaDeTiempo
        eventos={[
          evento(1),
          evento(2, {
            accion: "ACEPTAR",
            lado: "PROVEEDOR",
            usuario: "Juan Pérez",
            fecha: "2026-12-15T16:45:00.000Z",
            detalle: "Quedó todo reservado",
          }),
        ]}
      />,
    );

    const items = within(screen.getByRole("list", { name: /línea de tiempo/i })).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Pedido enviado por la tienda");
    expect(items[0]).toHaveTextContent("15/12/2026 12:30");
    expect(items[0]).toHaveTextContent("Almacén Don Pepe (tienda)");
    expect(items[1]).toHaveTextContent("Pedido aceptado");
    expect(items[1]).toHaveTextContent("15/12/2026 13:45");
    expect(items[1]).toHaveTextContent("Juan Pérez");
    expect(items[1]).toHaveTextContent("Quedó todo reservado");
  });

  it("marca solo los eventos que la tienda ve (D19)", () => {
    render(
      <LineaDeTiempo
        eventos={[
          evento(1, { visibleTienda: true }),
          evento(2, { accion: "CAMBIAR_FORMA_ENTREGA", visibleTienda: false, lado: "PROVEEDOR", usuario: "Juan Pérez" }),
        ]}
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("La tienda lo ve");
    expect(items[1]).not.toHaveTextContent("La tienda lo ve");
  });

  it("un evento sin usuario es una tarea automática", () => {
    render(
      <LineaDeTiempo eventos={[evento(1, { accion: "RESERVA_VENCIDA", lado: "SISTEMA", usuario: null })]} />,
    );
    expect(screen.getByRole("listitem")).toHaveTextContent("Automático");
  });

  it("una acción sin texto propio se escribe legible", () => {
    render(<LineaDeTiempo eventos={[evento(1, { accion: "PAPELES_ENTREGADOS", lado: "PROVEEDOR", usuario: "Ana" })]} />);
    expect(screen.getByRole("listitem")).toHaveTextContent("Papeles entregados");
  });

  it("distingue el pedido que mandó la tienda del que tomó el preventista (SPEC-CALLE-002)", () => {
    expect(textoAccion("ENVIAR", "TIENDA")).toBe("Pedido enviado por la tienda");
    expect(textoAccion("ENVIAR", "PROVEEDOR")).toBe("Pedido tomado por el preventista");
    expect(textoAccion("AGREGAR", "PROVEEDOR")).toBe("Se agregaron artículos");
  });

  it("textoAutorPedido: proveedor, tienda y sistema", () => {
    expect(textoAutorPedido({ lado: "PROVEEDOR", usuario: "Juan Pérez" })).toBe("Juan Pérez");
    expect(textoAutorPedido({ lado: "PROVEEDOR", usuario: null })).toBe("Usuario del proveedor");
    expect(textoAutorPedido({ lado: "TIENDA", usuario: "Don Pepe" })).toBe("Don Pepe (tienda)");
    expect(textoAutorPedido({ lado: "TIENDA", usuario: null })).toBe("La tienda");
    expect(textoAutorPedido({ lado: "SISTEMA", usuario: null })).toBe("Automático");
  });
});
