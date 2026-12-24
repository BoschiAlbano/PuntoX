/**
 * "Solicitar autorización en ARCA" en las notas (SPEC-FISC-005 T5), con el hook real.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<typeof import("@heroui/react")>("@heroui/react")),
  addToast,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/useMediosPago", async () => {
  const { mediosDePrueba } = await vi.importActual<typeof import("@/test/mediosPago")>("@/test/mediosPago");
  return { useMediosPago: () => mediosDePrueba({ habilitados: [1, 2, 3, 4, 5] }) };
});

import NotaCreditoModal from "./NotaCreditoModal";
import NotaDebitoModal from "./NotaDebitoModal";

const factura = {
  id: 10, numero: 25, letra: "B" as const, subtotal: 100, descuento: 0,
  lineas: [{ detalleId: 1, articuloId: 1, codigo: "A1", descripcion: "Coca", cantidad: 1, precio: 100, subtotal: 100, iva: 21, costo: 50 }],
};
const POLITICA = "/api/facturacion/politica-autorizacion";
const ofrecida = (valorInicial: boolean) => ({ ofrecer: true, valorInicial, plazoReferencia: "2026-12-29" });

let politica: () => Promise<unknown>;
let emision: () => unknown;
const pedido = vi.fn();
const emisiones = () => pedido.mock.calls.filter(([url]) => !url.startsWith(POLITICA));
const enviado = () => JSON.parse(emisiones()[0][1].body);

const abrirNc = (modo?: "devolucion") => (
  <NotaCreditoModal isOpen modo={modo} onClose={vi.fn()} factura={factura} disponibles={{ 1: 1 }} clienteNombre="Kiosco" clienteEsConsumidorFinal={false} cobradaEnCtaCte={false} />
);
const abrirNd = () => (
  <NotaDebitoModal isOpen onClose={vi.fn()} factura={factura} clienteNombre="Kiosco" clienteCtaCteHabilitada={false} />
);
const montar = (nodo: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{nodo}</QueryClientProvider>,
  );
const control = () => screen.queryByRole("switch", { name: "Solicitar autorización en ARCA" });
const boton = () => screen.getByRole("button", { name: /^Emitir/ });

beforeEach(() => {
  vi.clearAllMocks();
  politica = async () => ({ ok: true, json: async () => ofrecida(false) });
  emision = () => ({
    ok: true,
    json: async () => ({
      comprobante: { id: 500, numero: 7, arcaStatus: "PENDIENTE", fiscal: { estadoVisible: "No", postergada: true, mensaje: "Autorizala desde Ventas › Comprobantes." } },
    }),
  });
  pedido.mockImplementation(async (url: string) => (url.startsWith(POLITICA) ? politica() : emision()));
  vi.stubGlobal("fetch", pedido);
});
afterEach(() => vi.unstubAllGlobals());

const modales = [
  { nombre: "Nota de Crédito", abrir: () => abrirNc(), llenar: () => {} },
  {
    nombre: "Nota de Débito",
    abrir: abrirNd,
    llenar: () => {
      fireEvent.change(screen.getByLabelText("Concepto"), { target: { value: "Intereses" } });
      fireEvent.change(screen.getByLabelText(/^Importe/), { target: { value: "50" } });
    },
  },
];

describe.each(modales)("$nombre", ({ abrir, llenar }) => {
  it.each([[false], [true]])("arranca con la preferencia de la sucursal (%s)", async (valor) => {
    politica = async () => ({ ok: true, json: async () => ofrecida(valor) });
    montar(abrir());
    await waitFor(() => expect(control()).toBeInTheDocument());
    expect((control() as HTMLInputElement).checked).toBe(valor);
  });

  it("confirmar desmarcado no pide nada más y avisa en tono neutral", async () => {
    montar(abrir());
    await waitFor(() => expect(control()).toBeInTheDocument());
    expect(screen.getByText(/hasta el 29\/12/)).toBeInTheDocument();
    llenar();
    fireEvent.click(boton());
    await waitFor(() => expect(addToast).toHaveBeenCalled());
    expect(emisiones()).toHaveLength(1);
    expect(enviado().solicitarArca).toBe(false);
    expect(addToast.mock.calls[0][0]).toMatchObject({ color: "default", title: expect.stringMatching(/autorizar después/) });
  });

  it("un clic lo cambia y se manda lo elegido", async () => {
    montar(abrir());
    await waitFor(() => expect(control()).toBeInTheDocument());
    fireEvent.click(control()!);
    llenar();
    fireEvent.click(boton());
    await waitFor(() => expect(emisiones()).toHaveLength(1));
    expect(enviado().solicitarArca).toBe(true);
  });

  it.each([
    ["no se ofrece", async () => ({ ok: true, json: async () => ({ ofrecer: false, valorInicial: true, plazoReferencia: null }) })],
    ["la consulta falla", async () => ({ ok: false, json: async () => ({}) })],
  ])("si %s, no aparece y no manda el campo", async (_n, respuesta) => {
    politica = respuesta;
    montar(abrir());
    await waitFor(() => expect(boton()).toBeEnabled());
    expect(control()).toBeNull();
    llenar();
    fireEvent.click(boton());
    await waitFor(() => expect(emisiones()).toHaveLength(1));
    expect(enviado()).not.toHaveProperty("solicitarArca");
  });

  it("mientras consulta la política no deja confirmar", async () => {
    let responder!: (v: unknown) => void;
    politica = () => new Promise((r) => (responder = r));
    montar(abrir());
    expect(boton()).toBeDisabled();
    await waitFor(() => expect(pedido).toHaveBeenCalled());
    responder({ ok: true, json: async () => ofrecida(false) });
    await waitFor(() => expect(boton()).toBeEnabled());
  });

  it("si la política cambió, muestra el error y se actualiza", async () => {
    montar(abrir());
    await waitFor(() => expect(control()).toBeInTheDocument());
    llenar();
    emision = () => ({ ok: false, json: async () => ({ error: { message: "La sucursal autoriza en ARCA automáticamente" } }) });
    politica = async () => ({ ok: true, json: async () => ({ ofrecer: false, valorInicial: true, plazoReferencia: null }) });
    fireEvent.click(boton());
    await waitFor(() => expect(control()).toBeNull());
    expect(addToast.mock.calls[0][0]).toMatchObject({ color: "danger", description: expect.stringMatching(/automáticamente/) });
    expect(boton()).toHaveTextContent(/\d/); // lo cargado sigue
  });
});

it("una Devolución no consulta la política ni muestra el control", async () => {
  montar(abrirNc("devolucion"));
  await waitFor(() => expect(boton()).toBeEnabled());
  expect(pedido).not.toHaveBeenCalled();
  expect(control()).toBeNull();
});
