/**
 * Formulario de planes: los límites son campos reales con opción
 * "Ilimitado" (null) en lugar de un JSON escrito a mano.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import PlanForm, { type Plan } from "./PlanForm";

const planBasico: Plan = {
  Id: 2,
  Nombre: "Plan Básico",
  Descripcion: "",
  CostoMensual: 25000,
  Limites: { maxSucursales: 1, maxUsuarios: 3, maxArticulos: 1000, incluyeAFIP: true },
  LimiteComunicadosDiarios: 7,
  CantidadTenants: 1,
};

const abrir = (initialData?: Plan) => {
  const onSubmit = vi.fn();
  render(
    <PlanForm
      isOpen
      onClose={vi.fn()}
      initialData={initialData}
      onSubmit={onSubmit}
      isSaving={false}
    />,
  );
  return onSubmit;
};

const guardar = () =>
  fireEvent.click(screen.getByRole("button", { name: /guardar cambios|crear plan/i }));

describe("PlanForm", () => {
  it("carga los límites del plan y los envía como números", () => {
    const onSubmit = abrir(planBasico);
    expect(screen.getByRole("spinbutton", { name: /^Usuarios/ })).toHaveValue(3);
    guardar();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ Id: 2, Limites: planBasico.Limites }),
    );
  });

  it("'Ilimitado' envía null", () => {
    const onSubmit = abrir(planBasico);
    fireEvent.click(screen.getByRole("switch", { name: /artículos ilimitado/i }));
    guardar();
    expect(onSubmit.mock.calls[0][0].Limites.maxArticulos).toBeNull();
  });

  it("no deja guardar un límite vacío o en 0", () => {
    const onSubmit = abrir(planBasico);
    fireEvent.change(screen.getByRole("spinbutton", { name: /^Usuarios/ }), { target: { value: "0" } });
    expect(screen.getByText("Tiene que ser al menos 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /guardar cambios/i })).toBeDisabled();
    guardar();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("permite quitar ARCA del plan", () => {
    const onSubmit = abrir(planBasico);
    fireEvent.click(screen.getByRole("switch", { name: /facturación electrónica arca/i }));
    guardar();
    expect(onSubmit.mock.calls[0][0].Limites.incluyeAFIP).toBe(false);
  });

  describe("Comunicados por día", () => {
    const campo = () => screen.getByRole("spinbutton", { name: /^Comunicados por día/ });

    it("un plan nuevo arranca en 3 y muestra la ayuda", () => {
      const onSubmit = abrir();
      expect(campo()).toHaveValue(3);
      expect(screen.getByText("Para proveedores. 0 = solo los automáticos")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/nombre del plan/i), { target: { value: "Plan Nuevo" } });
      guardar();
      expect(onSubmit.mock.calls[0][0].LimiteComunicadosDiarios).toBe(3);
    });

    it("editar otro dato conserva el valor del plan", () => {
      const onSubmit = abrir(planBasico);
      fireEvent.change(screen.getByLabelText(/costo mensual/i), { target: { value: "30000" } });
      guardar();
      expect(onSubmit.mock.calls[0][0]).toMatchObject({
        CostoMensual: 30000,
        LimiteComunicadosDiarios: 7,
      });
    });

    it("acepta 0 y lo envía fuera de Limites", () => {
      const onSubmit = abrir(planBasico);
      fireEvent.change(campo(), { target: { value: "0" } });
      guardar();
      expect(onSubmit.mock.calls[0][0].LimiteComunicadosDiarios).toBe(0);
      expect(onSubmit.mock.calls[0][0].Limites).toEqual(planBasico.Limites);
    });

    it.each(["", "-1", "51", "2.5"])("no deja guardar '%s'", (value) => {
      const onSubmit = abrir(planBasico);
      fireEvent.change(campo(), { target: { value } });
      expect(screen.getByRole("button", { name: /guardar cambios/i })).toBeDisabled();
      guardar();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("en un plan solo para tiendas no se muestra, no se envía ni bloquea el guardado", () => {
      const onSubmit = abrir(planBasico);
      fireEvent.change(campo(), { target: { value: "99" } });
      fireEvent.click(screen.getByRole("radio", { name: "Tiendas" }));
      expect(screen.queryByRole("spinbutton", { name: /^Comunicados por día/ })).toBeNull();
      guardar();
      expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("LimiteComunicadosDiarios");
    });
  });

  describe("campo Para", () => {
    it("un plan nuevo es para Ambos (TipoComercio null)", () => {
      const onSubmit = abrir();
      fireEvent.change(screen.getByLabelText(/nombre del plan/i), { target: { value: "Plan Nuevo" } });
      guardar();
      expect(onSubmit.mock.calls[0][0].TipoComercio).toBeNull();
    });

    it("carga el tipo del plan y permite cambiarlo a Proveedores", () => {
      const onSubmit = abrir({ ...planBasico, TipoComercio: "TIENDA" });
      expect(screen.getByRole("radio", { name: "Tiendas" })).toBeChecked();
      fireEvent.click(screen.getByRole("radio", { name: "Proveedores" }));
      guardar();
      expect(onSubmit.mock.calls[0][0].TipoComercio).toBe("PROVEEDOR");
    });

    it("Ambos envía null", () => {
      const onSubmit = abrir({ ...planBasico, TipoComercio: "PROVEEDOR" });
      fireEvent.click(screen.getByRole("radio", { name: "Ambos" }));
      guardar();
      expect(onSubmit.mock.calls[0][0].TipoComercio).toBeNull();
    });
  });
});
