/** Ayudas para los tests de las pantallas de preventa. */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { vi } from "vitest";

/** Responde por parte de la URL; guarda lo que se mandó en `enviados`. */
export function simularApi(respuestas: Record<string, unknown>) {
  const enviados: { url: string; metodo: string; cuerpo: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    if (metodo !== "GET") {
      enviados.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    }
    const clave =
      Object.keys(respuestas).find((k) => k.startsWith(`${metodo} `) && url.includes(k.slice(metodo.length + 1))) ??
      Object.keys(respuestas).find((k) => metodo === "GET" && url.includes(k));
    const cuerpo = clave ? respuestas[clave] : { data: [] };
    if (cuerpo instanceof Error) {
      return { ok: false, status: 400, json: async () => ({ error: { message: cuerpo.message } }) };
    }
    return { ok: true, status: 200, json: async () => cuerpo };
  });
  vi.stubGlobal("fetch", fetchMock);
  return { enviados, fetchMock };
}

export function dibujar(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}
