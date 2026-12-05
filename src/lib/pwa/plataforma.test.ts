/**
 * Tests de la detección de plataforma del cartel de instalación
 * (SPEC-PWA-001, §5.1 y §5.2, condición 2).
 */
import { describe, expect, it, vi } from "vitest";
import { esIosSafari, esModoApp, type VentanaMinima } from "./plataforma";

/** `matchMedia` falso que solo coincide con los display-mode indicados. */
function ventanaConModos(
  modos: string[],
  extra: Partial<VentanaMinima> = {},
): VentanaMinima {
  return {
    matchMedia: (consulta: string) => ({
      matches: modos.some((m) => consulta === `(display-mode: ${m})`),
    }),
    ...extra,
  };
}

describe("esModoApp", () => {
  it.each([
    "standalone",
    "fullscreen",
    "minimal-ui",
    "window-controls-overlay",
  ])("display-mode %s cuenta como modo app", (modo) => {
    expect(esModoApp(ventanaConModos([modo]))).toBe(true);
  });

  it("navigator.standalone === true (iPhone) cuenta como modo app", () => {
    expect(
      esModoApp(ventanaConModos([], { navigator: { standalone: true } })),
    ).toBe(true);
  });

  it("navigator.standalone === true sin matchMedia sigue siendo modo app", () => {
    expect(esModoApp({ navigator: { standalone: true } })).toBe(true);
  });

  it("sin ningún modo de app (pestaña de navegador) es false", () => {
    expect(esModoApp(ventanaConModos(["browser"]))).toBe(false);
    expect(esModoApp(ventanaConModos([]))).toBe(false);
  });

  it("navigator.standalone === false o ausente es false", () => {
    expect(
      esModoApp(ventanaConModos([], { navigator: { standalone: false } })),
    ).toBe(false);
    expect(esModoApp(ventanaConModos([], { navigator: {} }))).toBe(false);
  });

  it("sin matchMedia y sin standalone es false", () => {
    expect(esModoApp({})).toBe(false);
    expect(esModoApp({ navigator: {} })).toBe(false);
  });

  it("un matchMedia que lanza no rompe y da false", () => {
    const win: VentanaMinima = {
      matchMedia: () => {
        throw new Error("matchMedia roto");
      },
    };
    expect(() => esModoApp(win)).not.toThrow();
    expect(esModoApp(win)).toBe(false);
  });

  it("un matchMedia que lanza no tapa el standalone de iPhone", () => {
    const win: VentanaMinima = {
      matchMedia: () => {
        throw new Error("matchMedia roto");
      },
      navigator: { standalone: true },
    };
    expect(esModoApp(win)).toBe(true);
  });

  it("consulta los cuatro display-mode de la app", () => {
    const matchMedia = vi.fn(() => ({ matches: false }));
    esModoApp({ matchMedia });
    const consultas = matchMedia.mock.calls.map((c) => (c as unknown[])[0]);
    expect(consultas).toEqual([
      "(display-mode: standalone)",
      "(display-mode: fullscreen)",
      "(display-mode: minimal-ui)",
      "(display-mode: window-controls-overlay)",
    ]);
  });
});

describe("esIosSafari", () => {
  const UA = {
    safariIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    safariIpadViejo:
      "Mozilla/5.0 (iPad; CPU OS 12_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1",
    safariIpadNuevo:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    safariMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    chromeIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
    firefoxIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15",
    edgeIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/126.2592.87 Mobile/15E148 Safari/605.1.15",
    instagramIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 340.0.0.28.101 (iPhone14,5; iOS 17_5; es_AR; es; scale=3.00; 1170x2532; 612020410)",
    facebookIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0.0.43.109;FBBV/582838520;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/es_LA;FBOP/5]",
    whatsappIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.10.80 Safari/604.1",
    chromeAndroid:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    chromeWindows:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    firefoxEscritorio:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
  };

  it("Safari de iPhone: true", () => {
    expect(
      esIosSafari({
        userAgent: UA.safariIphone,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("Safari de iPad viejo (con 'iPad' en el UA): true", () => {
    expect(
      esIosSafari({
        userAgent: UA.safariIpadViejo,
        platform: "iPad",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("iPad nuevo (UA de Macintosh, MacIntel y 5 puntos táctiles): true", () => {
    expect(
      esIosSafari({
        userAgent: UA.safariIpadNuevo,
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("Mac de escritorio con Safari (MacIntel, sin táctil): false (Q2)", () => {
    expect(
      esIosSafari({
        userAgent: UA.safariMac,
        platform: "MacIntel",
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  it("Mac de escritorio sin maxTouchPoints informado: false", () => {
    expect(
      esIosSafari({ userAgent: UA.safariMac, platform: "MacIntel" }),
    ).toBe(false);
  });

  it("Chrome en iOS (CriOS): false", () => {
    expect(
      esIosSafari({
        userAgent: UA.chromeIos,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Firefox en iOS (FxiOS): false", () => {
    expect(
      esIosSafari({
        userAgent: UA.firefoxIos,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Edge en iOS (EdgiOS): false", () => {
    expect(
      esIosSafari({
        userAgent: UA.edgeIos,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Instagram dentro de iPhone: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.instagramIphone,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Facebook (FBAN/FBAV) dentro de iPhone: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.facebookIphone,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("WhatsApp dentro de iPhone: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.whatsappIphone,
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("navegador dentro de una app en iPad que se presenta como Mac: false", () => {
    expect(
      esIosSafari({
        userAgent: `${UA.safariIpadNuevo} Instagram 340.0.0.28.101`,
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Chrome en Android: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.chromeAndroid,
        platform: "Linux armv81",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("Chrome en Windows: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.chromeWindows,
        platform: "Win32",
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  it("Firefox de escritorio: false", () => {
    expect(
      esIosSafari({
        userAgent: UA.firefoxEscritorio,
        platform: "Win32",
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  it("solo con userAgent de iPhone (sin platform ni táctil): true", () => {
    expect(esIosSafari({ userAgent: UA.safariIphone })).toBe(true);
  });
});
