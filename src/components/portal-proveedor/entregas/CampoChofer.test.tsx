/**
 * Chofer de la carga: un repartidor o un nombre de afuera (SPEC-CALLE-003 PQ6).
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { CambiarChoferModal } from "./CambiarChoferModal";

afterEach(() => vi.unstubAllGlobals());

const carga = (extra: object = {}) => ({ id: 15, numero: 15, chofer: null, ...extra }) as never;
const REPARTIDORES = {
  data: [
    { empleadoId: 30, nombre: "Pedro", tieneAccesoDeposito: true },
    { empleadoId: 31, nombre: "Luis", tieneAccesoDeposito: false },
  ],
};
const elegir = async (nombre: string) => {
  fireEvent.click(await screen.findByRole("button", { name: /Chofer/ }));
  fireEvent.click(await screen.findByRole("option", { name: nombre }));
};
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

describe("CambiarChoferModal", () => {
  it("elige un repartidor y avisa si no tiene acceso al depósito", async () => {
    const { enviados } = simularApi({ "PATCH /cargas": {}, "/repartidores": REPARTIDORES });
    dibujar(<CambiarChoferModal carga={carga()} onClose={vi.fn()} />);
    await elegir("Luis");
    expect(await screen.findByRole("note")).toHaveTextContent("Luis no tiene acceso");
    guardar();
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toEqual({ id: 15, accion: "CHOFER", choferEmpleadoId: 31 }),
    );
  });

  it("escribe el nombre de alguien de afuera", async () => {
    const { enviados } = simularApi({ "PATCH /cargas": {}, "/repartidores": REPARTIDORES });
    dibujar(<CambiarChoferModal carga={carga({ chofer: "Pedro", choferEmpleadoId: 30 })} onClose={vi.fn()} />);
    await elegir("Otra persona");
    fireEvent.change(await screen.findByLabelText("Nombre del chofer"), { target: { value: " Fletes Sur " } });
    guardar();
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toEqual({ id: 15, accion: "CHOFER", chofer: "Fletes Sur" }),
    );
  });

  it("sin repartidores es el campo de texto de siempre", async () => {
    simularApi({ "/repartidores": { data: [] } });
    dibujar(<CambiarChoferModal carga={carga({ chofer: "Juan" })} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Chofer")).toHaveValue("Juan");
  });
});
