/**
 * Ayudas para los tests de componente de la tienda en el Marketplace: una API
 * simulada con `fetch` y un `QueryClientProvider`. No se usa fuera de los tests.
 */
import type { ReactElement } from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** Respuesta de `fetch` con un cuerpo JSON. */
export function respuestaJson(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

/** Respuesta de error con el formato de la API (`{ error: { code, message, details } }`). */
export function respuestaError(
  status: number,
  message: string,
  details?: unknown,
  code = "VALIDATION_ERROR",
) {
  return respuestaJson({ error: { code, message, ...(details ? { details } : {}) } }, status);
}

/** Una ruta simulada: devuelve la respuesta si el pedido le corresponde. */
export type RutaSimulada = (
  url: string,
  init?: RequestInit,
) => Promise<unknown> | undefined;

export /** Lo que devuelve `/api/marketplace/sucursales`: solo las activas. */
const SUCURSALES = {
  data: [
    { id: 1, nombre: "Casa Central", direccion: null },
    { id: 2, nombre: "Sucursal Norte", direccion: null },
  ],
};

/** Reemplaza `fetch` por una API simulada; `/api/marketplace/sucursales` responde sola. */
export function simularApi(...rutas: RutaSimulada[]) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    for (const ruta of rutas) {
      const respuesta = ruta(String(url), init);
      if (respuesta) return respuesta;
    }
    if (String(url).startsWith("/api/marketplace/sucursales")) return respuestaJson(SUCURSALES);
    return respuestaJson({ error: { code: "NOT_FOUND", message: "No simulada" } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Los pedidos con ese método (por defecto, los que no son GET). */
export function llamadas(fetchMock: ReturnType<typeof vi.fn>, metodo: string) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === metodo);
}

/** Renderiza con un cliente de TanStack Query sin reintentos. */
export function renderConQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}
