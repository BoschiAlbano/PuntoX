/**
 * Formulario compartido de configuración de una publicación (SPEC-PROV-004, D3, D4, R5, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfiguracionPublicacionForm } from "./ConfiguracionPublicacionForm";
import { CONFIGURACION_INICIAL, type CampoConfiguracion, type ValoresConfiguracion } from "./configuracion";

/** Guarda los valores como lo hace un padre real y los deja a la vista para el test. */
function Anfitrion({ campos }: { campos?: readonly CampoConfiguracion[] }) {
  const [valores, setValores] = useState<ValoresConfiguracion>(CONFIGURACION_INICIAL);
  return (
    <>
      <ConfiguracionPublicacionForm valores={valores} onChange={setValores} campos={campos} />
      <output data-testid="valores">{JSON.stringify(valores)}</output>
    </>
  );
}

const valores = () => JSON.parse(screen.getByTestId("valores").textContent ?? "{}");

describe("ConfiguracionPublicacionForm", () => {
  it("muestra los campos por defecto: unidad, unidades por bulto, mínimo, múltiplo, stock y visibilidad", () => {
    render(<Anfitrion />);
    expect(screen.getByLabelText(/nombre de la unidad de venta/i)).toHaveValue("Unidad");
    expect(screen.getByLabelText(/unidades por bulto/i)).toHaveValue(1);
    expect(screen.getByLabelText(/cantidad mínima/i)).toHaveValue(1);
    expect(screen.getByLabelText(/múltiplo de venta/i)).toHaveValue(1);
    expect(screen.getByRole("radio", { name: /aviso/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /cantidad exacta/i })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /para clientes/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /permitir pedir sin stock/i })).not.toBeChecked();
    expect(screen.queryByLabelText(/descripción larga/i)).not.toBeInTheDocument();
  });

  it("mínimo 3 y múltiplo 2: 'La cantidad mínima tiene que ser múltiplo de 2' al lado del campo", () => {
    render(<Anfitrion />);
    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/múltiplo de venta/i), { target: { value: "2" } });

    expect(screen.getByText("La cantidad mínima tiene que ser múltiplo de 2")).toBeInTheDocument();
    expect(screen.getByLabelText(/cantidad mínima/i)).toBeInvalid();
  });

  it("con mínimo 4 y múltiplo 2 no hay error", () => {
    render(<Anfitrion />);
    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(/múltiplo de venta/i), { target: { value: "2" } });

    expect(screen.queryByText(/tiene que ser múltiplo/i)).not.toBeInTheDocument();
  });

  it("marca las unidades por bulto en 0 y el nombre de la unidad vacío", () => {
    render(<Anfitrion />);
    fireEvent.change(screen.getByLabelText(/unidades por bulto/i), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/nombre de la unidad de venta/i), { target: { value: "" } });

    expect(screen.getByText(/unidades por bulto tienen que ser un número entero entre 1 y 100\.000/i)).toBeInTheDocument();
    expect(screen.getByText("El nombre de la unidad es obligatorio")).toBeInTheDocument();
  });

  it("guarda los cambios de stock, pedir sin stock y visibilidad", async () => {
    render(<Anfitrion />);
    const usuario = userEvent.setup();

    await usuario.click(screen.getByRole("radio", { name: /cantidad exacta/i }));
    await usuario.click(screen.getByRole("switch", { name: /permitir pedir sin stock/i }));
    await usuario.click(screen.getByRole("radio", { name: /pausada/i }));

    expect(valores()).toMatchObject({
      mostrarStock: "EXACTO",
      permitePedirSinStock: true,
      visibilidad: "PAUSADA",
    });
  });

  it("ofrece la visibilidad Pública con su explicación y el enlace a categorías al elegirla", async () => {
    render(<Anfitrion />);
    expect(screen.queryByRole("link", { name: /completar categorías/i })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("radio", { name: /pública \(visible para tiendas que exploran\)/i }));

    expect(valores()).toMatchObject({ visibilidad: "PUBLICA" });
    expect(screen.getByText(/explorar proveedores y en el catálogo general/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /completar categorías/i })).toHaveAttribute(
      "href",
      "/portal-proveedor/categorias",
    );
  });

  it("solo muestra los bloques pedidos y la descripción larga si se pide", () => {
    const { unmount } = render(<Anfitrion campos={["cantidades"]} />);
    expect(screen.getByLabelText(/cantidad mínima/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/nombre de la unidad/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    unmount();

    render(<Anfitrion campos={["descripcion"]} />);
    expect(screen.getByLabelText(/descripción larga/i)).toBeInTheDocument();
  });
});
