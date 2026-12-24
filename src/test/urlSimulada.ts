/**
 * `next/navigation` en memoria: `replace` y `push` cambian la dirección y vuelven a dibujar.
 * Uso: `vi.mock("next/navigation", async () => (await import("@/test/urlSimulada")).navegacion);`
 */
import { useSyncExternalStore } from "react";

let actual = "/";
const oyentes = new Set<() => void>();
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => oyentes.delete(f);
};
const consultaActual = () => actual.split("?")[1] ?? "";

export const direccion = () => actual;
export function irA(url: string) {
  actual = url;
  oyentes.forEach((f) => f());
}

const router = { replace: irA, push: irA, refresh: () => {}, prefetch: () => {}, back: () => {} };
let cache = { texto: "", params: new URLSearchParams() };

export const navegacion = {
  useRouter: () => router,
  usePathname: () => useSyncExternalStore(suscribir, () => actual.split("?")[0]),
  useSearchParams: () => {
    const texto = useSyncExternalStore(suscribir, consultaActual);
    if (cache.texto !== texto) cache = { texto, params: new URLSearchParams(texto) };
    return cache.params;
  },
};
