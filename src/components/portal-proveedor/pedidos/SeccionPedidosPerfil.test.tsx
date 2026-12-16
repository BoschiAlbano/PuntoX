/**
 * Sección "Pedidos" del perfil: qué se manda y qué errores marca (SPEC-PROV-005, T11, D5 a D7, D17).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PerfilProveedorDto } from "@/components/portal-proveedor/usePerfilProveedor";
import {
  DIAS_TOLERANCIA_MAX,
  MONTO_MINIMO_MAX,
  SeccionPedidosPerfil,
  cambiosDePedidos,
  erroresDePedidos,
} from "./SeccionPedidosPerfil";

const perfil: PerfilProveedorDto = {
  descripcion: null,
  depositoPedidosId: 1,
  depositoPedidosNombre: "Casa Central",
  fechaActualizacion: null,
  montoMinimoPedido: 100000,
  aceptaContraEntrega: true,
  aceptaAnticipado: false,
  diasToleranciaDeudaVencida: 3,
  revisarTodosLosPedidos: false,
  permiteRetiro: false,
};

describe("cambiosDePedidos", () => {
  it("sin borrador no manda nada", () => {
    expect(cambiosDePedidos(perfil, {})).toEqual({});
  });

  it("no manda lo que quedó igual que lo guardado", () => {
    expect(
      cambiosDePedidos(perfil, {
        montoMinimo: "100000",
        dias: "3",
        aceptaContraEntrega: true,
        aceptaAnticipado: false,
        revisarTodos: false,
        permiteRetiro: false,
      }),
    ).toEqual({});
  });

  it("manda cada campo con el nombre que espera el perfil", () => {
    expect(
      cambiosDePedidos(perfil, {
        montoMinimo: "50000,555",
        dias: "10",
        aceptaContraEntrega: false,
        aceptaAnticipado: true,
        revisarTodos: true,
        permiteRetiro: true,
      }),
    ).toEqual({
      montoMinimoPedido: 50000.56,
      diasToleranciaDeudaVencida: 10,
      aceptaContraEntrega: false,
      aceptaAnticipado: true,
      revisarTodosLosPedidos: true,
      permiteRetiro: true,
    });
  });

  it("un monto o unos días con error no se mandan", () => {
    expect(cambiosDePedidos(perfil, { montoMinimo: "-1", dias: "x" })).toEqual({});
  });

  it("0 es un monto válido: sin mínimo", () => {
    expect(cambiosDePedidos(perfil, { montoMinimo: "0" })).toEqual({ montoMinimoPedido: 0 });
  });
});

describe("erroresDePedidos", () => {
  it("sin borrador no hay errores", () => {
    expect(erroresDePedidos({})).toEqual({});
  });

  it("marca el monto vacío, negativo o demasiado alto", () => {
    expect(erroresDePedidos({ montoMinimo: "" }).monto).toBe("Ingresá un monto");
    expect(erroresDePedidos({ montoMinimo: "abc" }).monto).toBe("Ingresá un monto");
    expect(erroresDePedidos({ montoMinimo: "-1" }).monto).toBe("El monto mínimo no puede ser negativo");
    expect(erroresDePedidos({ montoMinimo: String(MONTO_MINIMO_MAX + 1) }).monto).toBe(
      "El monto mínimo es demasiado alto",
    );
    expect(erroresDePedidos({ montoMinimo: "1500,50" }).monto).toBeUndefined();
  });

  it("marca los días vacíos, con decimales, negativos o por encima del tope", () => {
    expect(erroresDePedidos({ dias: "" }).dias).toBe("Ingresá un número entero de días");
    expect(erroresDePedidos({ dias: "1.5" }).dias).toBe("Ingresá un número entero de días");
    expect(erroresDePedidos({ dias: "-2" }).dias).toBe("Los días no pueden ser negativos");
    expect(erroresDePedidos({ dias: String(DIAS_TOLERANCIA_MAX + 1) }).dias).toBe(
      `Los días no pueden superar ${DIAS_TOLERANCIA_MAX}`,
    );
    expect(erroresDePedidos({ dias: "0" }).dias).toBeUndefined();
  });
});

describe("SeccionPedidosPerfil", () => {
  it("avisa cada cambio con solo lo que se tocó", () => {
    const onChange = vi.fn();
    render(<SeccionPedidosPerfil perfil={perfil} borrador={{}} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText(/monto mínimo del pedido/i), { target: { value: "250" } });
    expect(onChange).toHaveBeenLastCalledWith({ montoMinimo: "250" });

    fireEvent.click(screen.getByRole("switch", { name: /pago anticipado/i }));
    expect(onChange).toHaveBeenLastCalledWith({ aceptaAnticipado: true });

    fireEvent.click(screen.getByRole("switch", { name: /revisar todos los pedidos/i }));
    expect(onChange).toHaveBeenLastCalledWith({ revisarTodos: true });
  });

  it("el borrador manda sobre lo guardado", () => {
    render(
      <SeccionPedidosPerfil
        perfil={perfil}
        borrador={{ montoMinimo: "777", permiteRetiro: true }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/monto mínimo del pedido/i)).toHaveValue(777);
    expect(screen.getByRole("switch", { name: /pueden retirar en el local/i })).toBeChecked();
  });
});
