"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { serialSimulado, simulacionActiva, simulacionDisponible } from "@/lib/balanza/simulador";

function Controles({ flotante }: { flotante?: boolean }) {
  const sim = serialSimulado();
  const estado = useSyncExternalStore(sim.suscribir, sim.leer, sim.leer);
  return (
    <div
      data-testid="balanza-simulada"
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900 ${
        flotante ? "mx-2 mt-2 sm:mx-3" : ""
      }`}
    >
      <span className="font-bold">Balanza simulada (solo en desarrollo)</span>
      <label className="flex items-center gap-1.5">
        Gramos
        <input
          type="number"
          step={5}
          value={estado.gramos}
          onChange={(e) => sim.poner({ gramos: Math.trunc(Number(e.target.value)) || 0 })}
          className="w-24 rounded border border-amber-300 bg-white px-2 py-0.5 text-right tabular-nums"
        />
      </label>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={estado.estable}
          onChange={(e) => sim.poner({ estable: e.target.checked })}
        />
        Quieta
      </label>
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={estado.enchufada}
          onChange={(e) => sim.poner({ enchufada: e.target.checked })}
        />
        Cable enchufado
      </label>
    </div>
  );
}

/** Mandos de la balanza simulada; no existe en producción (PD19). */
export function PanelBalanzaSimulada({ flotante }: { flotante?: boolean }) {
  // Se decide después de montar: el servidor no sabe qué guardó el navegador
  const [activa, setActiva] = useState(false);
  useEffect(() => setActiva(simulacionActiva()), []);
  if (!simulacionDisponible() || !activa) return null;
  return <Controles flotante={flotante} />;
}
