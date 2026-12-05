/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVENTO_PWA_DISPONIBLE,
  EVENTO_PWA_INSTALADA,
  type EventoInstalacionPwa,
} from "@/lib/pwa/capturaTemprana";
import { CLAVE_INSTALACION } from "@/lib/pwa/instalacion";
import { useInstalacionPwa } from "./useInstalacionPwa";

const UA_IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

type Eleccion = "accepted" | "dismissed";

/** Evento `beforeinstallprompt` simulado con `prompt` y `userChoice`. */
function crearEvento(
  eleccion: Eleccion = "accepted",
): EventoInstalacionPwa {
  const evento = new Event("beforeinstallprompt", {
    cancelable: true,
  }) as EventoInstalacionPwa;
  evento.prompt = vi.fn().mockResolvedValue(undefined);
  evento.userChoice = Promise.resolve({ outcome: eleccion });
  return evento;
}

/** `window.matchMedia` no existe en jsdom: se define para cada test. */
function mockMatchMedia(standalone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((consulta: string) => ({
      matches: standalone && consulta === "(display-mode: standalone)",
      media: consulta,
    })),
  });
}

function leerGuardado(): { estado: string; fecha: string } | null {
  const crudo = window.localStorage.getItem(CLAVE_INSTALACION);
  return crudo ? JSON.parse(crudo) : null;
}

/** Avisa que el navegador ofrece instalar, como lo hace el script de captura. */
function avisarDisponible(evento: EventoInstalacionPwa) {
  window.__puntoxPwaEvento = evento;
  window.dispatchEvent(new Event(EVENTO_PWA_DISPONIBLE));
}

describe("useInstalacionPwa (SPEC-PWA-001, R1 a R4 y D5)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.__puntoxPwaEvento = undefined;
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.__puntoxPwaEvento = undefined;
    // @ts-expect-error: se borra el mock para volver al jsdom sin matchMedia.
    delete window.matchMedia;
  });

  describe("variante según el estado del navegador", () => {
    it("sin evento ni iOS no hay cartel", () => {
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBeNull();
    });

    it("con el evento guardado antes de montar muestra 'instalar' (R1)", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");
    });

    it("con un evento que llega después por puntox:pwa-disponible muestra 'instalar'", () => {
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBeNull();

      act(() => avisarDisponible(crearEvento()));

      expect(result.current.variante).toBe("instalar");
    });

    it("iOS Safari sin evento muestra 'ios'", () => {
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("ios");
    });

    it("iOS Safari con evento muestra 'instalar' (gana el evento)", () => {
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");
    });
  });

  describe("pantallas permitidas", () => {
    it("en /ventas no hay cartel aunque haya evento", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/ventas"));
      expect(result.current.variante).toBeNull();
    });

    it.each(["/dashboard", "/signin"])("en %s muestra 'instalar'", (ruta) => {
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa(ruta));
      expect(result.current.variante).toBe("instalar");
    });

    it("al cambiar la ruta se recalcula la variante", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { result, rerender } = renderHook(
        ({ ruta }) => useInstalacionPwa(ruta),
        { initialProps: { ruta: "/ventas" } },
      );
      expect(result.current.variante).toBeNull();

      rerender({ ruta: "/dashboard" });
      expect(result.current.variante).toBe("instalar");

      rerender({ ruta: "/ventas" });
      expect(result.current.variante).toBeNull();
    });
  });

  describe("modo app", () => {
    it("con la app abierta en modo standalone no hay cartel", () => {
      mockMatchMedia(true);
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBeNull();
    });

    it("en modo app tampoco aparece la variante iOS", () => {
      mockMatchMedia(true);
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBeNull();
    });
  });

  describe("respuesta guardada (R3)", () => {
    it.each(["rechazada", "instalada"])(
      "con la respuesta '%s' en localStorage no hay cartel",
      (estado) => {
        window.localStorage.setItem(
          CLAVE_INSTALACION,
          JSON.stringify({ estado, fecha: new Date().toISOString() }),
        );
        window.__puntoxPwaEvento = crearEvento();
        const { result } = renderHook(() => useInstalacionPwa("/signin"));
        expect(result.current.variante).toBeNull();
      },
    );

    it("con un valor guardado roto igual muestra el cartel", () => {
      window.localStorage.setItem(CLAVE_INSTALACION, "{no es json");
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");
    });
  });

  describe("instalar() (R4 y D5)", () => {
    it("con userChoice accepted: un solo prompt, guarda 'instalada' y descarta el evento", async () => {
      const evento = crearEvento("accepted");
      window.__puntoxPwaEvento = evento;
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      await act(async () => {
        await result.current.instalar();
      });

      expect(evento.prompt).toHaveBeenCalledTimes(1);
      expect(leerGuardado()?.estado).toBe("instalada");
      expect(result.current.variante).toBeNull();
      expect(window.__puntoxPwaEvento).toBeNull();
    });

    it("con userChoice dismissed: guarda 'rechazada' (D5)", async () => {
      const evento = crearEvento("dismissed");
      window.__puntoxPwaEvento = evento;
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      await act(async () => {
        await result.current.instalar();
      });

      expect(evento.prompt).toHaveBeenCalledTimes(1);
      expect(leerGuardado()?.estado).toBe("rechazada");
      expect(result.current.variante).toBeNull();
      expect(window.__puntoxPwaEvento).toBeNull();
    });

    it("la fecha guardada es una fecha ISO válida", async () => {
      window.__puntoxPwaEvento = crearEvento("accepted");
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      await act(async () => {
        await result.current.instalar();
      });

      const fecha = leerGuardado()?.fecha ?? "";
      expect(new Date(fecha).toISOString()).toBe(fecha);
    });

    it("una doble llamada simultánea abre el diálogo una sola vez", async () => {
      let resolverPrompt: () => void = () => {};
      const evento = crearEvento("accepted");
      evento.prompt = vi.fn().mockImplementation(
        () => new Promise<void>((resolver) => (resolverPrompt = resolver)),
      );
      window.__puntoxPwaEvento = evento;
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      let primera: Promise<void> = Promise.resolve();
      let segunda: Promise<void> = Promise.resolve();
      await act(async () => {
        primera = result.current.instalar();
        segunda = result.current.instalar();
        resolverPrompt();
        await Promise.all([primera, segunda]);
      });

      expect(evento.prompt).toHaveBeenCalledTimes(1);
      expect(leerGuardado()?.estado).toBe("instalada");
      expect(result.current.variante).toBeNull();
    });

    it("sin evento guardado no hace nada", async () => {
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      await act(async () => {
        await result.current.instalar();
      });

      expect(leerGuardado()).toBeNull();
    });

    it.each([
      ["rechaza la promesa", (e: EventoInstalacionPwa) => {
        e.prompt = vi.fn().mockRejectedValue(new Error("no se pudo"));
      }],
      ["lanza de forma síncrona", (e: EventoInstalacionPwa) => {
        e.prompt = vi.fn().mockImplementation(() => {
          throw new Error("ya usado");
        });
      }],
    ])(
      "si prompt() %s: oculta el cartel, no guarda respuesta y descarta el evento",
      async (_caso, configurar) => {
        const evento = crearEvento();
        configurar(evento);
        window.__puntoxPwaEvento = evento;
        const { result } = renderHook(() => useInstalacionPwa("/signin"));
        expect(result.current.variante).toBe("instalar");

        await act(async () => {
          await result.current.instalar();
        });

        expect(result.current.variante).toBeNull();
        expect(leerGuardado()).toBeNull();
        expect(window.__puntoxPwaEvento).toBeNull();
      },
    );
  });

  describe("rechazar()", () => {
    it("guarda 'rechazada' y oculta el cartel", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");

      act(() => result.current.rechazar());

      expect(leerGuardado()?.estado).toBe("rechazada");
      expect(result.current.variante).toBeNull();
    });

    it("al volver a montar el hook (con evento) sigue sin aparecer", () => {
      window.__puntoxPwaEvento = crearEvento();
      const primero = renderHook(() => useInstalacionPwa("/signin"));
      act(() => primero.result.current.rechazar());
      primero.unmount();

      window.__puntoxPwaEvento = crearEvento();
      const segundo = renderHook(() => useInstalacionPwa("/signin"));

      expect(segundo.result.current.variante).toBeNull();
    });

    it("en iOS también guarda 'rechazada' y no vuelve a aparecer", () => {
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
      const primero = renderHook(() => useInstalacionPwa("/signin"));
      expect(primero.result.current.variante).toBe("ios");

      act(() => primero.result.current.rechazar());
      expect(primero.result.current.variante).toBeNull();
      primero.unmount();

      const segundo = renderHook(() => useInstalacionPwa("/dashboard"));
      expect(segundo.result.current.variante).toBeNull();
    });
  });

  describe("puntox:pwa-instalada", () => {
    it("guarda 'instalada' y oculta el cartel", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");

      act(() => {
        window.dispatchEvent(new Event(EVENTO_PWA_INSTALADA));
      });

      expect(leerGuardado()?.estado).toBe("instalada");
      expect(result.current.variante).toBeNull();
    });
  });

  describe("localStorage bloqueado (R3)", () => {
    it("rechazar() oculta el cartel y un nuevo evento no lo vuelve a mostrar", () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("storage bloqueado");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage bloqueado");
      });
      window.__puntoxPwaEvento = crearEvento();
      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");

      expect(() => act(() => result.current.rechazar())).not.toThrow();
      expect(result.current.variante).toBeNull();

      act(() => avisarDisponible(crearEvento()));

      expect(result.current.variante).toBeNull();
    });

    it("instalar() con storage bloqueado igual oculta el cartel", async () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("storage bloqueado");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage bloqueado");
      });
      window.__puntoxPwaEvento = crearEvento("accepted");
      const { result } = renderHook(() => useInstalacionPwa("/signin"));

      await act(async () => {
        await result.current.instalar();
      });

      expect(result.current.variante).toBeNull();
      act(() => avisarDisponible(crearEvento()));
      expect(result.current.variante).toBeNull();
    });

    it("con el acceso a window.localStorage lanzando, el cartel se muestra igual", () => {
      vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
        throw new Error("acceso denegado");
      });
      window.__puntoxPwaEvento = crearEvento();

      const { result } = renderHook(() => useInstalacionPwa("/signin"));
      expect(result.current.variante).toBe("instalar");

      act(() => result.current.rechazar());
      expect(result.current.variante).toBeNull();

      act(() => avisarDisponible(crearEvento()));
      expect(result.current.variante).toBeNull();
    });
  });

  describe("limpieza al desmontar", () => {
    it("quita los dos listeners que agregó", () => {
      const agregar = vi.spyOn(window, "addEventListener");
      const quitar = vi.spyOn(window, "removeEventListener");
      const { unmount } = renderHook(() => useInstalacionPwa("/signin"));

      const agregados = new Map(
        agregar.mock.calls
          .filter(([tipo]) =>
            [EVENTO_PWA_DISPONIBLE, EVENTO_PWA_INSTALADA].includes(tipo),
          )
          .map(([tipo, manejador]) => [tipo, manejador]),
      );
      expect(agregados.size).toBe(2);

      unmount();

      for (const [tipo, manejador] of agregados) {
        expect(quitar).toHaveBeenCalledWith(tipo, manejador);
      }
    });

    it("después de desmontar, los eventos propios ya no guardan nada", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { unmount } = renderHook(() => useInstalacionPwa("/signin"));
      unmount();

      window.dispatchEvent(new Event(EVENTO_PWA_INSTALADA));

      expect(leerGuardado()).toBeNull();
    });
  });
});
