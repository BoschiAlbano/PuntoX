/**
 * Captura temprana del evento de instalación (SPEC-PWA-001, R1 y R2).
 * `beforeinstallprompt` llega una sola vez por carga y puede llegar antes
 * de que React monte el cartel: este script mínimo lo escucha desde el
 * arranque, lo guarda en `window` y avisa con un evento propio.
 */

/** Se dispara cuando el navegador avisa que se puede instalar la app. */
export const EVENTO_PWA_DISPONIBLE = "puntox:pwa-disponible";

/** Se dispara cuando la app quedó instalada (`appinstalled`). */
export const EVENTO_PWA_INSTALADA = "puntox:pwa-instalada";

/** `BeforeInstallPromptEvent` no está en los tipos de TypeScript. */
export interface EventoInstalacionPwa extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

declare global {
  interface Window {
    /** Evento de instalación guardado por `SCRIPT_CAPTURA_PWA`. */
    __puntoxPwaEvento?: EventoInstalacionPwa | null;
  }
}

/**
 * Script en línea (ES5, sin dependencias, en una IIFE) que va en el
 * `<head>` del layout raíz. `preventDefault()` evita la barrita propia de
 * Chrome en todas las pantallas (R2).
 */
export const SCRIPT_CAPTURA_PWA = `(function () {
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    window.__puntoxPwaEvento = e;
    window.dispatchEvent(new Event("${EVENTO_PWA_DISPONIBLE}"));
  });
  window.addEventListener("appinstalled", function () {
    window.__puntoxPwaEvento = null;
    window.dispatchEvent(new Event("${EVENTO_PWA_INSTALADA}"));
  });
})();`;
