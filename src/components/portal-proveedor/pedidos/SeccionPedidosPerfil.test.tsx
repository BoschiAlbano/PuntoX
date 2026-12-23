/**
 * Sección "Pedidos" del perfil: qué se manda y qué errores marca (SPEC-PROV-005, T11, D5 a D7, D17).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PerfilProveedorDto } from "@/components/portal-proveedor/usePerfilProveedor";
import {
  DIAS_TOLERANCIA_MAX,
  DIAS_VIGENCIA_MAX,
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
  diasVigenciaReserva: 3,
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
        diasVigencia: "3",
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
        diasVigencia: "7",
      }),
    ).toEqual({
      diasVigenciaReserva: 7,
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

  it("0 días de vigencia es válido (la reserva no vence) y se manda", () => {
    expect(cambiosDePedidos(perfil, { diasVigencia: "0" })).toEqual({ diasVigenciaReserva: 0 });
  });

  it("unos días de vigencia con error no se mandan", () => {
    expect(cambiosDePedidos(perfil, { diasVigencia: "31" })).toEqual({});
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

describe("erroresDePedidos: vigencia de la reserva", () => {
  it("marca los días vacíos, con decimales, negativos o por encima de 30", () => {
    expect(erroresDePedidos({ diasVigencia: "" }).vigencia).toBe("Ingresá un número entero de días");
    expect(erroresDePedidos({ diasVigencia: "1.5" }).vigencia).toBe("Ingresá un número entero de días");
    expect(erroresDePedidos({ diasVigencia: "-1" }).vigencia).toBe("Los días no pueden ser negativos");
    expect(erroresDePedidos({ diasVigencia: String(DIAS_VIGENCIA_MAX + 1) }).vigencia).toBe(
      `Los días no pueden superar ${DIAS_VIGENCIA_MAX}`,
    );
    expect(erroresDePedidos({ diasVigencia: "0" }).vigencia).toBeUndefined();
    expect(erroresDePedidos({ diasVigencia: "30" }).vigencia).toBeUndefined();
  });
});

describe("SeccionPedidosPerfil", () => {
  it("muestra 'Días de vigencia de la reserva' con lo guardado y su ayuda", () => {
    render(<SeccionPedidosPerfil perfil={perfil} borrador={{}} onChange={vi.fn()} />);
    expect(screen.getByLabelText(/días de vigencia de la reserva/i)).toHaveValue(3);
    expect(screen.getByText("0 = la reserva no vence.")).toBeInTheDocument();
  });

  it("avisa el cambio de los días de vigencia", () => {
    const onChange = vi.fn();
    render(<SeccionPedidosPerfil perfil={perfil} borrador={{}} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText(/días de vigencia de la reserva/i), { target: { value: "5" } });
    expect(onChange).toHaveBeenLastCalledWith({ diasVigencia: "5" });
  });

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
