import { extractErrorMessage } from "@/lib/auth/errorHandler";

export const RUTA_API = "/api/admin/articulos-base";

/** Pide y devuelve el JSON; si falla, lanza con el mensaje del servidor. */
export async function pedir<T>(url: string, metodo = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: metodo,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(extractErrorMessage(datos, "No se pudo completar. Probá de nuevo."));
  return datos as T;
}

export interface OpcionCategoria {
  Id: number;
  Nombre: string;
  EstaEliminado: boolean;
}

export const leerCategorias = async () =>
  (await pedir<{ data: OpcionCategoria[] }>("/api/admin/categorias-marketplace")).data.filter(
    (c) => !c.EstaEliminado,
  );
