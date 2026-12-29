"use client";

import { distanciaAlCliente, estaLejos, textoDistancia } from "@/lib/calle/distancia";
import type { UbicacionTelefono } from "./useUbicacion";

/** "Estás a 1,2 km de…": avisa y deja seguir (SPEC-CALLE-002 D6). */
export function AvisoLejos({
  telefono,
  cliente,
}: {
  telefono: UbicacionTelefono | null;
  cliente: { nombre: string; ubicacion: { latitud: number; longitud: number } | null };
}) {
  const metros = distanciaAlCliente(telefono, cliente.ubicacion);
  if (metros === null || !estaLejos(metros)) return null;
  return (
    <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-medium wrap-anywhere text-amber-900">
      Estás a {textoDistancia(metros)} de {cliente.nombre}. Podés guardar igual.
    </p>
  );
}
