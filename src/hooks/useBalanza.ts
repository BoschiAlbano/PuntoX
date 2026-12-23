"use client";

import { useEffect, useState } from "react";
import { crearBalanzaPos, type BalanzaPos } from "@/lib/balanza/balanzaPos";

/**
 * Balanza de esta computadora, conectada mientras la pantalla está abierta (R12).
 * No redibuja: quien muestra el peso se suscribe a `leer` (PD14).
 */
export function useBalanza(): BalanzaPos {
  const [balanza] = useState(crearBalanzaPos);
  useEffect(() => {
    balanza.iniciar();
    return () => void balanza.detener();
  }, [balanza]);
  return balanza;
}
