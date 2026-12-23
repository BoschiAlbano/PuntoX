/**
 * "Balanza de esta computadora" (SPEC-VENT-002, TB4), con la balanza simulada.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { perfilDe } from "@/lib/balanza/perfiles";
import {
  estaHabilitada,
  guardarPreferencias,
  huella,
  leerPreferencias,
} from "@/lib/balanza/preferencias";
import { activarSimulacion, serialSimulado } from "@/lib/balanza/simulador";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<typeof import("@heroui/react")>("@heroui/react")),
  addToast,
}));

import { BalanzaComputadora } from "./BalanzaComputadora";

const sim = serialSimulado();
const cuora = perfilDe("cuora").datos;
const largo = { timeout: 10_000 };
const pesar = (c: Parameters<typeof sim.poner>[0]) => act(async () => sim.poner(c));
const lectura = (t: string) =>
  waitFor(() => expect(screen.getByTestId("balanza-lectura")).toHaveTextContent(t), largo);
const situacion = () => screen.getByTestId("balanza-habilitada");
const boton = (name: string) => screen.getByRole("button", { name });
const habilitar = () =>
  guardarPreferencias({ datos: cuora, puerto: "simulada", prueba: huella(cuora, "simulada") });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  activarSimulacion(true);
  sim.poner({ datos: cuora, gramos: 0, estable: true, tara: 0, enchufada: true, ocupada: false, muda: false });
});
afterEach(() => cleanup());

describe("Balanza de esta computadora", () => {
  it("se conecta, pasa la prueba y queda habilitada (B5)", async () => {
    const user = userEvent.setup();
    render(<BalanzaComputadora />);
    expect(situacion()).toHaveTextContent("Sin configurar");
    await user.click(boton("Conectar balanza"));
    await lectura("0,000 kg · estable");
    expect(situacion()).toHaveTextContent("Falta la prueba de peso");
    expect(screen.getByText(/todavía no se probó con una/)).toBeInTheDocument();

    // Vacía tiene que dar 0
    await pesar({ gramos: 5 });
    await lectura("0,005");
    await user.click(boton("Comprobar vacía"));
    expect(screen.getByRole("alert")).toHaveTextContent("tiene que ser 0");
    await pesar({ gramos: 0 });
    await lectura("0,000");
    await user.click(boton("Comprobar vacía"));

    // Primer producto: no coincide y después sí
    const peso = () => screen.getByLabelText("Peso que muestra la balanza (kg)");
    await pesar({ gramos: 355 });
    await lectura("0,355");
    await user.type(peso(), "3,55{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("escribiste 3,550 kg y se leyó 0,355 kg");
    await user.clear(peso());
    await user.type(peso(), "0,355{Enter}");

    // El segundo tiene que ser distinto
    await user.type(peso(), "0,355{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("mismo peso");
    expect(estaHabilitada(leerPreferencias())).toBe(false);
    await pesar({ gramos: 1200 });
    await lectura("1,200");
    await user.clear(peso());
    await user.type(peso(), "1,2{Enter}");
    await waitFor(() => expect(situacion()).toHaveTextContent("Habilitada para las ventas"));
    expect(estaHabilitada(leerPreferencias())).toBe(true);
  }, 30_000);

  it("cambiar un dato la deshabilita y obliga a repetir la prueba (B5)", async () => {
    habilitar();
    const user = userEvent.setup();
    render(<BalanzaComputadora />);
    expect(situacion()).toHaveTextContent("Habilitada");
    await lectura("0,000 kg");
    await user.click(screen.getByText("Datos avanzados"));
    const decimales = screen.getByLabelText("Decimales sin coma");
    await user.clear(decimales);
    expect(screen.getByText("Los decimales van de 0 a 4.")).toBeInTheDocument();
    await user.type(decimales, "2");
    expect(situacion()).toHaveTextContent("Falta la prueba de peso");
    expect(leerPreferencias()).toMatchObject({ datos: { decimales: 2 }, prueba: null });
    expect(boton("Comprobar vacía")).toBeInTheDocument();
  }, 20_000);

  it("Detectar carga el perfil y la dirección que contestan", async () => {
    const datos = { ...cuora, direccion: 2 };
    sim.poner({ datos });
    const user = userEvent.setup();
    render(<BalanzaComputadora />);
    await user.click(boton("Conectar balanza"));
    await user.click(await screen.findByRole("button", { name: "Detectar" }));
    await waitFor(
      () =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Balanza encontrada" }),
        ),
      largo,
    );
    await lectura("0,000 kg · estable");
    expect(leerPreferencias()).toMatchObject({ datos, prueba: null });
  }, 30_000);

  it("muestra lo que manda la balanza y el aviso de puerto ocupado (B9)", async () => {
    habilitar();
    render(<BalanzaComputadora />);
    await waitFor(
      () => expect(screen.getByTestId("balanza-mensajes")).toHaveTextContent("14 01 30 30 30 30 30 30 65"),
      largo,
    );
    await pesar({ enchufada: false, ocupada: true });
    await pesar({ enchufada: true });
    await lectura("lo esté usando otra pestaña");
  }, 20_000);

  it("Quitar borra la configuración", async () => {
    habilitar();
    const user = userEvent.setup();
    render(<BalanzaComputadora />);
    await user.click(boton("Quitar"));
    expect(situacion()).toHaveTextContent("Sin configurar");
    expect(leerPreferencias()).toBeNull();
  });

  it("sin Web Serial explica qué navegador usar (R17)", () => {
    activarSimulacion(false);
    render(<BalanzaComputadora />);
    expect(screen.getByText(/Usá Chrome o Edge/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conectar balanza" })).toBeNull();
  });

  it("en producción no se ofrece la balanza simulada (PD19)", () => {
    vi.stubEnv("NODE_ENV", "production");
    render(<BalanzaComputadora />);
    expect(screen.queryByText("Usar una balanza simulada")).toBeNull();
    expect(screen.queryByTestId("balanza-simulada")).toBeNull();
    vi.unstubAllEnvs();
  });
});
