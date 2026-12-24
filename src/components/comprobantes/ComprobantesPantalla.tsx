"use client";

import { FileText, Activity } from "lucide-react";
import { useParametrosUrl, useResumenComprobantes } from "@/hooks/useComprobantes";
import ActividadFiscal from "./ActividadFiscal";
import ListadoComprobantes from "./ListadoComprobantes";

const VISTAS = [
  { clave: null, texto: "Comprobantes", icono: FileText },
  { clave: "actividad", texto: "Actividad fiscal", icono: Activity },
] as const;

/** Ventas › Comprobantes: el listado y, si el comercio usa ARCA, la actividad fiscal. */
export default function ComprobantesPantalla() {
  const { params, cambiar } = useParametrosUrl();
  const { data: resumen } = useResumenComprobantes(params);
  const usaArca = !!resumen?.arcaActiva;
  const vista = usaArca && params.get("vista") === "actividad" ? "actividad" : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pt-4 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Comprobantes</h1>
        {usaArca && (
          <div role="group" aria-label="Vista" className="flex rounded-xl bg-slate-100 p-1">
            {VISTAS.map(({ clave, texto, icono: Icono }) => (
              <button
                key={texto}
                type="button"
                aria-pressed={vista === clave}
                onClick={() => cambiar({ vista: clave, lote: null })}
                className={`flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${
                  vista === clave ? "bg-white text-[#0066FF] shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icono size={16} aria-hidden /> {texto}
              </button>
            ))}
          </div>
        )}
      </header>
      {vista === "actividad" ? <ActividadFiscal /> : <ListadoComprobantes />}
    </div>
  );
}
