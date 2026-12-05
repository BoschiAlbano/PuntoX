/**
 * Tests del cartel de instalación (SPEC-PWA-001, tarea 4: §5.5, D5, D6, R5 y R7).
 * Se usa el hook real: el estado del navegador se simula con
 * `window.__puntoxPwaEvento`, `matchMedia` y el `userAgent`.
 * @vitest-environment jsdom
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventoInstalacionPwa } from "@/lib/pwa/capturaTemprana";
import { CLAVE_INSTALACION } from "@/lib/pwa/instalacion";
import { InstalarAppAviso } from "./InstalarAppAviso";

// La ruta actual la controla cada test.
const pantalla = vi.hoisted(() => ({ ruta: "/signin" }));

vi.mock("next/navigation", () => ({
  usePathname: () => pantalla.ruta,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt?: string }) => (
    <img src={src} alt={alt ?? ""} />
  ),
}));

const UA_IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

type Eleccion = "accepted" | "dismissed";

/** Evento `beforeinstallprompt` simulado con `prompt` y `userChoice`. */
function crearEvento(eleccion: Eleccion = "accepted"): EventoInstalacionPwa {
  const evento = new Event("beforeinstallprompt", {
    cancelable: true,
  }) as EventoInstalacionPwa;
  evento.prompt = vi.fn().mockResolvedValue(undefined);
  evento.userChoice = Promise.resolve({ outcome: eleccion });
  return evento;
}

/** jsdom no trae `matchMedia`; también lo consulta framer-motion (reduced motion). */
function mockMatchMedia(standalone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((consulta: string) => ({
      matches: standalone && consulta === "(display-mode: standalone)",
      media: consulta,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

function leerGuardado(): { estado: string; fecha: string } | null {
  const crudo = window.localStorage.getItem(CLAVE_INSTALACION);
  return crudo ? JSON.parse(crudo) : null;
}

const buscarCartel = () => screen.queryByRole("region", { name: "Instalar PuntoX" });

describe("InstalarAppAviso (SPEC-PWA-001, tarea 4)", () => {
  beforeEach(() => {
    pantalla.ruta = "/signin";
    window.localStorage.clear();
    window.__puntoxPwaEvento = undefined;
    mockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.__puntoxPwaEvento = undefined;
    // @ts-expect-error: se borra el mock para volver al jsdom sin matchMedia.
    delete window.matchMedia;
  });

  describe("cuándo se muestra", () => {
    it("sin evento ni iOS no renderiza nada", () => {
      const { container } = render(<InstalarAppAviso />);

      expect(buscarCartel()).not.toBeInTheDocument();
      expect(container).toBeEmptyDOMElement();
    });

    it("con el evento en /signin muestra la región con título, texto y los tres botones", () => {
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      const region = screen.getByRole("region", { name: "Instalar PuntoX" });
      expect(region).toHaveTextContent("Instalá PuntoX en este dispositivo");
      expect(region).toHaveTextContent(
        "Abrilo como una app, desde el escritorio o la pantalla de inicio, sin la barra del navegador.",
      );
      expect(screen.getByRole("button", { name: "Instalar" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "No, gracias" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cerrar" })).toBeInTheDocument();
    });

    it("el evento que llega después de montar hace aparecer el cartel", () => {
      render(<InstalarAppAviso />);
      expect(buscarCartel()).not.toBeInTheDocument();

      act(() => {
        window.__puntoxPwaEvento = crearEvento();
        window.dispatchEvent(new Event("puntox:pwa-disponible"));
      });

      expect(buscarCartel()).toBeInTheDocument();
    });

    it("en /ventas no aparece aunque haya evento", () => {
      pantalla.ruta = "/ventas";
      window.__puntoxPwaEvento = crearEvento();
      const { container } = render(<InstalarAppAviso />);

      expect(buscarCartel()).not.toBeInTheDocument();
      expect(container).toBeEmptyDOMElement();
    });

    it("en modo app (display-mode standalone) no aparece", () => {
      mockMatchMedia(true);
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      expect(buscarCartel()).not.toBeInTheDocument();
    });
  });

  describe("variante instalar: botón Instalar (R4 y D5)", () => {
    it("llama a prompt() y con accepted oculta el cartel y guarda 'instalada'", async () => {
      const evento = crearEvento("accepted");
      window.__puntoxPwaEvento = evento;
      render(<InstalarAppAviso />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Instalar" }));
      });

      expect(evento.prompt).toHaveBeenCalledTimes(1);
      expect(buscarCartel()).not.toBeInTheDocument();
      expect(leerGuardado()?.estado).toBe("instalada");
    });

    it("llama a prompt() y con dismissed oculta el cartel y guarda 'rechazada'", async () => {
      const evento = crearEvento("dismissed");
      window.__puntoxPwaEvento = evento;
      render(<InstalarAppAviso />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Instalar" }));
      });

      expect(evento.prompt).toHaveBeenCalledTimes(1);
      expect(buscarCartel()).not.toBeInTheDocument();
      expect(leerGuardado()?.estado).toBe("rechazada");
    });
  });

  describe("variante instalar: 'No, gracias' y la cruz (D5)", () => {
    it.each(["No, gracias", "Cerrar"])(
      "'%s' oculta el cartel, guarda 'rechazada' y no vuelve a aparecer al montar de nuevo",
      (nombre) => {
        const evento = crearEvento();
        window.__puntoxPwaEvento = evento;
        const primero = render(<InstalarAppAviso />);

        fireEvent.click(screen.getByRole("button", { name: nombre }));

        expect(buscarCartel()).not.toBeInTheDocument();
        expect(leerGuardado()?.estado).toBe("rechazada");
        expect(evento.prompt).not.toHaveBeenCalled();

        primero.unmount();
        window.__puntoxPwaEvento = crearEvento();
        render(<InstalarAppAviso />);

        expect(buscarCartel()).not.toBeInTheDocument();
      },
    );
  });

  describe("variante iOS (§5.5)", () => {
    beforeEach(() => {
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
    });

    it("muestra el título, las instrucciones y los botones de iOS, sin 'Instalar'", () => {
      render(<InstalarAppAviso />);

      const region = screen.getByRole("region", { name: "Instalar PuntoX" });
      expect(region).toHaveTextContent("Agregá PuntoX a tu pantalla de inicio");
      expect(region).toHaveTextContent("Agregar a inicio");
      expect(region).toHaveTextContent("Compartir");
      expect(screen.getByRole("button", { name: "Entendido" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "No, gracias" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cerrar" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Instalar" })).not.toBeInTheDocument();
    });

    it.each(["Entendido", "No, gracias", "Cerrar"])(
      "'%s' oculta el cartel y guarda 'rechazada'",
      (nombre) => {
        render(<InstalarAppAviso />);

        fireEvent.click(screen.getByRole("button", { name: nombre }));

        expect(buscarCartel()).not.toBeInTheDocument();
        expect(leerGuardado()?.estado).toBe("rechazada");
      },
    );

    it("en modo app tampoco aparece", () => {
      mockMatchMedia(true);
      render(<InstalarAppAviso />);

      expect(buscarCartel()).not.toBeInTheDocument();
    });
  });

  describe("demora (R5)", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it("con demoraMs=3000 en /dashboard no aparece a los 2999 ms y sí a los 3000 ms", () => {
      pantalla.ruta = "/dashboard";
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso demoraMs={3000} />);
      expect(buscarCartel()).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(2999);
      });
      expect(buscarCartel()).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(buscarCartel()).toBeInTheDocument();
    });

    it("sin demora (por defecto) aparece al montar, sin esperar timers", () => {
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      expect(buscarCartel()).toBeInTheDocument();
    });

    it("desmontar antes de la demora limpia el timer y no produce errores", () => {
      pantalla.ruta = "/dashboard";
      window.__puntoxPwaEvento = crearEvento();
      const errores = vi.spyOn(console, "error").mockImplementation(() => {});
      const { unmount } = render(<InstalarAppAviso demoraMs={3000} />);
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      unmount();

      expect(vi.getTimerCount()).toBe(0);
      expect(() => {
        act(() => {
          vi.advanceTimersByTime(5000);
        });
      }).not.toThrow();
      expect(errores).not.toHaveBeenCalled();
    });

    it("con la demora y la variante iOS también espera antes de mostrarse", () => {
      pantalla.ruta = "/dashboard";
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(UA_IPHONE_SAFARI);
      render(<InstalarAppAviso demoraMs={3000} />);
      expect(buscarCartel()).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(buscarCartel()).toHaveTextContent("Agregá PuntoX a tu pantalla de inicio");
    });
  });

  describe("posición (spec v1.4.0, D6 y R6)", () => {
    const CLASE_TOP_LOGIN = "top-[max(0.75rem,env(safe-area-inset-top))]";
    const CLASE_TOP_DASHBOARD = "top-[calc(var(--shell-header-height)+0.75rem)]";
    const buscarEspaciador = (contenedor: HTMLElement) =>
      contenedor.querySelector('div[aria-hidden="true"].h-40');
    const clasesBottom = (region: HTMLElement) =>
      region.className.split(/\s+/).filter((c) => /^(md:)?bottom-/.test(c));

    beforeEach(() => {
      window.__puntoxPwaEvento = crearEvento();
    });

    it("por defecto va arriba respetando safe-area-inset-top, sin clases bottom- ni espaciador", () => {
      const { container } = render(<InstalarAppAviso />);

      const region = screen.getByRole("region", { name: "Instalar PuntoX" });
      expect(region).toHaveClass("fixed", CLASE_TOP_LOGIN);
      expect(region).not.toHaveClass(CLASE_TOP_DASHBOARD);
      expect(clasesBottom(region)).toEqual([]);
      expect(buscarEspaciador(container)).toBeNull();
    });

    it("con bajoEncabezado va debajo del encabezado del panel, sin safe-area-inset-top ni bottom-", () => {
      const { container } = render(<InstalarAppAviso bajoEncabezado />);

      const region = screen.getByRole("region", { name: "Instalar PuntoX" });
      expect(region).toHaveClass("fixed", CLASE_TOP_DASHBOARD);
      expect(region).not.toHaveClass(CLASE_TOP_LOGIN);
      expect(clasesBottom(region)).toEqual([]);
      expect(buscarEspaciador(container)).toBeNull();
    });

    it.each([
      ["por defecto", false],
      ["con bajoEncabezado", true],
    ])("%s: desde md va a la derecha con 340px de ancho", (_caso, bajoEncabezado) => {
      render(<InstalarAppAviso bajoEncabezado={bajoEncabezado} />);

      const region = screen.getByRole("region", { name: "Instalar PuntoX" });
      expect(region).toHaveClass("md:right-6", "md:w-[340px]");
      expect(region).not.toHaveClass("md:w-[380px]");
    });
  });

  describe("no es un modal (D6 y R7)", () => {
    it("no hay role='dialog' ni aria-modal", () => {
      window.__puntoxPwaEvento = crearEvento();
      const { container } = render(<InstalarAppAviso />);

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(container.querySelector("[aria-modal]")).toBeNull();
    });

    it("al aparecer no le saca el foco a un campo ya enfocado", () => {
      const campo = document.createElement("input");
      document.body.appendChild(campo);
      campo.focus();
      expect(document.activeElement).toBe(campo);

      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      expect(buscarCartel()).toBeInTheDocument();
      expect(document.activeElement).toBe(campo);
      campo.remove();
    });

    it("al aparecer sin nada enfocado el foco sigue en body", () => {
      expect(document.activeElement).toBe(document.body);

      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      expect(buscarCartel()).toBeInTheDocument();
      expect(document.activeElement).toBe(document.body);
      expect(buscarCartel()).not.toContainElement(
        document.activeElement as HTMLElement,
      );
    });

    it("al aparecer con demora tampoco toma el foco", () => {
      vi.useFakeTimers();
      pantalla.ruta = "/dashboard";
      const campo = document.createElement("input");
      document.body.appendChild(campo);
      campo.focus();
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso demoraMs={3000} />);

      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(buscarCartel()).toBeInTheDocument();
      expect(document.activeElement).toBe(campo);
      campo.remove();
    });

    it("los botones son 'button' alcanzables con teclado (sin tabIndex negativo)", () => {
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      const botones = screen.getAllByRole("button");
      expect(botones).toHaveLength(3);
      for (const boton of botones) {
        expect(boton.tagName).toBe("BUTTON");
        expect(boton).toHaveAttribute("type", "button");
        expect(boton.tabIndex).toBeGreaterThanOrEqual(0);
        expect(boton).not.toBeDisabled();
        boton.focus();
        expect(document.activeElement).toBe(boton);
      }
    });

    it("la región no tiene tabIndex negativo ni atrapa el foco", () => {
      window.__puntoxPwaEvento = crearEvento();
      render(<InstalarAppAviso />);

      expect(screen.getByRole("region", { name: "Instalar PuntoX" })).not.toHaveAttribute(
        "tabindex",
      );
    });
  });
});
