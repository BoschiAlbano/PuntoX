/**
 * Detección de plataforma para el cartel de instalación (SPEC-PWA-001, §5.2).
 * Todo entra por parámetro: no se toca `window` ni `navigator` global,
 * así se puede testear sin navegador.
 */

/** Resultado mínimo de `matchMedia`. */
interface ResultadoMedia {
  matches: boolean;
}

/** Subconjunto de `window` que necesita `esModoApp`. */
export interface VentanaMinima {
  matchMedia?: (consulta: string) => ResultadoMedia;
  navigator?: { standalone?: boolean };
}

/** Subconjunto de `navigator` que necesita `esIosSafari`. */
export interface NavegadorMinimo {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}

/** Modos de visualización que cuentan como "abierta como app". */
const MODOS_APP = [
  "standalone",
  "fullscreen",
  "minimal-ui",
  "window-controls-overlay",
] as const;

/** Marcas de navegadores de iOS (o de apps) que no son Safari. */
const NO_SAFARI = /CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram|WhatsApp/;

/**
 * Condición 2 de §5.2: la pantalla se usa como app instalada.
 * `true` si algún `display-mode` de la app coincide o si
 * `navigator.standalone === true` (iPhone). Tolera `matchMedia` ausente.
 */
export function esModoApp(win: VentanaMinima): boolean {
  if (typeof win.matchMedia === "function") {
    for (const modo of MODOS_APP) {
      try {
        if (win.matchMedia(`(display-mode: ${modo})`).matches) return true;
      } catch {
        // Un matchMedia que rompe no debe tumbar la detección.
      }
    }
  }
  return win.navigator?.standalone === true;
}

/**
 * `true` en Safari de iPhone, iPod y iPad (SPEC-PWA-001, §5.1).
 * El iPad nuevo se presenta como Mac: se lo reconoce por `MacIntel`
 * con más de un punto táctil. Excluye Chrome/Firefox/Edge en iOS y los
 * navegadores dentro de apps (comparten el motor pero no instalan).
 */
export function esIosSafari(nav: NavegadorMinimo): boolean {
  const ua = nav.userAgent ?? "";
  if (NO_SAFARI.test(ua)) return false;

  const esIphoneOIpod = /iPhone|iPod|iPad/.test(ua);
  const esIpadComoMac =
    nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1;

  return esIphoneOIpod || esIpadComoMac;
}
