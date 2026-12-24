/**
 * Configuración de la autorización de notas en ARCA (SPEC-FISC-005 T3).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PoliticaAutorizacionSettings } from "./PoliticaAutorizacionSettings";

const AUTOMATICA = { modalidad: "AUTOMATICA", solicitarAlConfirmar: true };
const guardada = {
  comercio: AUTOMATICA,
  sucursales: [
    { sucursalId: 5, nombre: "Norte", propia: null },
    { sucursalId: 6, nombre: "Sur", propia: null },
  ],
};
const pedido = vi.fn();
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PoliticaAutorizacionSettings />
    </QueryClientProvider>,
  );
/** HeroUI deja un `<select>` nativo oculto por cada selector: comercio, Norte y Sur. */
const elegir = (indice: number, valor: string) =>
  fireEvent.change(document.querySelectorAll("select")[indice], { target: { value: valor } });
const guardar = () => screen.getByRole("button", { name: "Guardar autorización" });

beforeEach(() => {
  pedido.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => ({ politica: init ? { ...guardada, ...JSON.parse(String(init.body)) } : guardada }),
  }));
  vi.stubGlobal("fetch", pedido);
});
afterEach(() => vi.unstubAllGlobals());

it("arranca automática, sin avisos y sin nada para guardar", async () => {
  montar();
  await screen.findByText("Norte");
  expect(screen.queryByRole("note")).toBeNull();
  expect(guardar()).toBeDisabled();
});

it("al permitir elegir avisa del contador y del orden de fechas, y guarda todo junto", async () => {
  montar();
  await screen.findByText("Norte");
  elegir(0, "elegir-ahora");
  elegir(1, "elegir-despues");
  const nota = await screen.findByRole("note");
  expect(nota).toHaveTextContent(/contador/);
  expect(nota).toHaveTextContent(/fechas en orden/);
  fireEvent.click(guardar());
  await waitFor(() => expect(pedido).toHaveBeenCalledTimes(2));
  expect(JSON.parse(pedido.mock.calls[1][1].body)).toEqual({
    comercio: { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: true },
    sucursales: [
      { sucursalId: 5, propia: { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: false } },
      { sucursalId: 6, propia: null },
    ],
  });
});

it("si no se pudo cargar, ofrece reintentar", async () => {
  pedido.mockResolvedValue({ ok: false, json: async () => ({}) });
  montar();
  expect(await screen.findByRole("alert")).toHaveTextContent(/No se pudo cargar/);
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  await waitFor(() => expect(pedido).toHaveBeenCalledTimes(2));
});
