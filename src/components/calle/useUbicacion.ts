"use client";

/**
 * Ubicación del teléfono al abrir una visita o un pedido (SPEC-CALLE-002 D5, D6). Es una ayuda:
 * sin permiso, sin GPS o si tarda, todo se puede guardar igual (R6).
 */
import { useCallback, useEffect, useRef, useState } from "react";

export interface UbicacionTelefono {
  latitud: number;
  longitud: number;
  precision: number;
}

const ESPERA_GPS = 15_000;
/** Lo que se espera al guardar si el GPS todavía no contestó. */
const ESPERA_AL_GUARDAR = 3_000;

/** Pide la ubicación una vez. `null`: no se pudo o no dio permiso. */
export const leerUbicacion = (maximumAge = 60_000) =>
  new Promise<UbicacionTelefono | null>((listo) => {
    if (!navigator.geolocation) return listo(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        listo({ latitud: coords.latitude, longitud: coords.longitude, precision: coords.accuracy }),
      () => listo(null),
      { enableHighAccuracy: true, timeout: ESPERA_GPS, maximumAge },
    );
  });

export function useUbicacion(activa = true) {
  const pedido = useRef<Promise<UbicacionTelefono | null> | null>(null);
  const [ubicacion, setUbicacion] = useState<UbicacionTelefono | null>(null);
  const [buscando, setBuscando] = useState(activa);

  useEffect(() => {
    if (!activa) return;
    let vigente = true;
    setBuscando(true);
    pedido.current = leerUbicacion();
    void pedido.current.then((u) => {
      if (!vigente) return;
      setUbicacion(u);
      setBuscando(false);
    });
    return () => {
      vigente = false;
    };
  }, [activa]);

  /** Para mandar al guardar: espera un momento, nunca frena. */
  const paraGuardar = useCallback(
    async () =>
      (await Promise.race([
        pedido.current,
        new Promise<null>((listo) => setTimeout(() => listo(null), ESPERA_AL_GUARDAR)),
      ])) ?? undefined,
    [],
  );

  return { ubicacion, buscando, paraGuardar };
}
