"use client";

/** El mapa, descargado solo en las pantallas que lo muestran. Ver `MapaInterno`. */
import dynamic from "next/dynamic";

export const Mapa = dynamic(() => import("./MapaInterno"), {
  ssr: false,
  loading: () => (
    <p role="status" className="grid h-64 place-items-center rounded-xl bg-slate-100 text-sm text-slate-500">
      Cargando el mapa…
    </p>
  ),
});
export type { PropsMapa, PuntoMapa } from "./MapaInterno";
