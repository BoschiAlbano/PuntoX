"use client";

/**
 * Lo que se cobró en cada parada de una carga desde esta pantalla (SPEC-PROV-008, D11): sirve para los
 * "totales por medio" de "Cerrar carga" ("Efectivo a rendir"). El servidor guarda cada cobro como
 * recibo pero no lo agrupa por carga, así que se recuerda en la pestaña (`sessionStorage`).
 */
import { useCallback, useState } from "react";
import type { CobroDeParada } from "./tipos";

const clave = (cargaId: number) => `entregas-cobros-carga-${cargaId}`;

function leer(cargaId: number): CobroDeParada[] {
  if (typeof window === "undefined") return [];
  try {
    const crudo = window.sessionStorage.getItem(clave(cargaId));
    const datos = crudo ? JSON.parse(crudo) : [];
    return Array.isArray(datos) ? datos : [];
  } catch {
    return [];
  }
}

export function useCobrosDeLaCarga(cargaId: number) {
  const [cobros, setCobros] = useState<CobroDeParada[]>(() => leer(cargaId));

  const registrar = useCallback(
    (cobro: CobroDeParada) => {
      setCobros((prev) => {
        // Una parada se marca una sola vez: si se repite, se reemplaza
        const nuevo = [...prev.filter((c) => c.paradaId !== cobro.paradaId), cobro];
        try {
          window.sessionStorage.setItem(clave(cargaId), JSON.stringify(nuevo));
        } catch {
          // Sin almacenamiento disponible los totales valen solo mientras la pantalla siga abierta
        }
        return nuevo;
      });
    },
    [cargaId],
  );

  return { cobros, registrar };
}
