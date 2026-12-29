"use client";

import { useSyncExternalStore } from "react";

function suscribir(avisar: () => void) {
  window.addEventListener("online", avisar);
  window.addEventListener("offline", avisar);
  return () => {
    window.removeEventListener("online", avisar);
    window.removeEventListener("offline", avisar);
  };
}

/** ¿El teléfono dice tener conexión? Con señal mala puede decir que sí y fallar igual. */
export const useConexion = () =>
  useSyncExternalStore(
    suscribir,
    () => navigator.onLine,
    () => true,
  );
