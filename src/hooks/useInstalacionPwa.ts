import { useCallback, useEffect, useRef, useState } from "react";
import {
  EVENTO_PWA_DISPONIBLE,
  EVENTO_PWA_INSTALADA,
} from "@/lib/pwa/capturaTemprana";
import {
  debeMostrarCartel,
  guardarRespuesta,
  leerRespuesta,
  type EstadoInstalacion,
  type RespuestaInstalacion,
  type VarianteCartel,
} from "@/lib/pwa/instalacion";
import {
  esIosSafari,
  esModoApp,
  type VentanaMinima,
} from "@/lib/pwa/plataforma";

/** `localStorage` puede lanzar con el acceso bloqueado (modo privado estricto). */
function obtenerStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Estado del cartel de instalación (SPEC-PWA-001, R1, R2, R4 y D5).
 * Lee el evento guardado por `SCRIPT_CAPTURA_PWA`, decide la variante con
 * las funciones puras de `src/lib/pwa` y expone `instalar` y `rechazar`.
 * Todo acceso a `window`, `navigator` y `localStorage` ocurre dentro de
 * `useEffect` o de los manejadores, así no rompe el render del servidor.
 * @param ruta Pantalla actual (`usePathname()`); se recalcula si cambia.
 */
export function useInstalacionPwa(ruta: string) {
  const [variante, setVariante] = useState<VarianteCartel | null>(null);
  // Respuesta en memoria: vale mientras la pestaña esté abierta aunque no haya storage (R3).
  const respuestaRef = useRef<RespuestaInstalacion | null>(null);
  const instalandoRef = useRef(false);

  /** Recalcula la variante con el estado actual del navegador. */
  const recalcular = useCallback(() => {
    setVariante(
      debeMostrarCartel({
        ruta,
        // `navigator.standalone` es de iOS y no está en los tipos del DOM.
        modoApp: esModoApp(window as VentanaMinima),
        respuesta:
          respuestaRef.current ?? leerRespuesta(obtenerStorage()),
        hayEvento: Boolean(window.__puntoxPwaEvento),
        esIosSafari: esIosSafari(navigator),
      }),
    );
  }, [ruta]);

  /** Guarda la respuesta (storage + memoria) y oculta el cartel. */
  const registrar = useCallback((estado: EstadoInstalacion) => {
    respuestaRef.current = guardarRespuesta(obtenerStorage(), estado);
    setVariante(null);
  }, []);

  useEffect(() => {
    recalcular();

    const alInstalada = () => registrar("instalada");
    window.addEventListener(EVENTO_PWA_DISPONIBLE, recalcular);
    window.addEventListener(EVENTO_PWA_INSTALADA, alInstalada);
    return () => {
      window.removeEventListener(EVENTO_PWA_DISPONIBLE, recalcular);
      window.removeEventListener(EVENTO_PWA_INSTALADA, alInstalada);
    };
  }, [recalcular, registrar]);

  /** "Instalar": abre el diálogo del navegador una sola vez (R4). */
  const instalar = useCallback(async () => {
    const evento = window.__puntoxPwaEvento;
    if (!evento || instalandoRef.current) return;
    instalandoRef.current = true;
    try {
      await evento.prompt();
      const { outcome } = await evento.userChoice;
      registrar(outcome === "accepted" ? "instalada" : "rechazada");
    } catch {
      // Si `prompt()` falla no fue un "no" del usuario: se oculta sin guardar.
      setVariante(null);
    } finally {
      // El evento se usa una sola vez.
      window.__puntoxPwaEvento = null;
      instalandoRef.current = false;
    }
  }, [registrar]);

  /** "No, gracias", la cruz o "Entendido": no vuelve a aparecer (D5). */
  const rechazar = useCallback(() => registrar("rechazada"), [registrar]);

  return { variante, instalar, rechazar };
}
