/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  EVENTO_PWA_DISPONIBLE,
  EVENTO_PWA_INSTALADA,
  SCRIPT_CAPTURA_PWA,
  type EventoInstalacionPwa,
} from "./capturaTemprana";

/** `beforeinstallprompt` simulado: cancelable y con `prompt` / `userChoice`. */
function crearEventoInstalacion(): EventoInstalacionPwa {
  const evento = new Event("beforeinstallprompt", {
    cancelable: true,
  }) as EventoInstalacionPwa;
  evento.prompt = vi.fn().mockResolvedValue(undefined);
  evento.userChoice = Promise.resolve({ outcome: "accepted" as const });
  return evento;
}

describe("SCRIPT_CAPTURA_PWA (SPEC-PWA-001, R1 y R2)", () => {
  // Cada evaluación agrega listeners a `window`: se evalúa una sola vez.
  beforeAll(() => {
    new Function(SCRIPT_CAPTURA_PWA)();
  });

  afterEach(() => {
    window.__puntoxPwaEvento = undefined;
  });

  it("los nombres de los eventos propios son los del contrato", () => {
    expect(EVENTO_PWA_DISPONIBLE).toBe("puntox:pwa-disponible");
    expect(EVENTO_PWA_INSTALADA).toBe("puntox:pwa-instalada");
  });

  it("el script usa los nombres de las constantes exportadas", () => {
    expect(SCRIPT_CAPTURA_PWA).toContain(`"${EVENTO_PWA_DISPONIBLE}"`);
    expect(SCRIPT_CAPTURA_PWA).toContain(`"${EVENTO_PWA_INSTALADA}"`);
    expect(SCRIPT_CAPTURA_PWA).toContain("beforeinstallprompt");
    expect(SCRIPT_CAPTURA_PWA).toContain("appinstalled");
  });

  it("es JavaScript sin dependencias: ES5, sin import ni require", () => {
    expect(SCRIPT_CAPTURA_PWA).not.toMatch(/=>|\bimport\b|\brequire\b|\bconst\b|\blet\b/);
  });

  it("beforeinstallprompt: lo cancela (R2), lo guarda (R1) y avisa", () => {
    const alDisponible = vi.fn();
    window.addEventListener(EVENTO_PWA_DISPONIBLE, alDisponible);

    const evento = crearEventoInstalacion();
    window.dispatchEvent(evento);

    window.removeEventListener(EVENTO_PWA_DISPONIBLE, alDisponible);
    expect(evento.defaultPrevented).toBe(true);
    expect(window.__puntoxPwaEvento).toBe(evento);
    expect(alDisponible).toHaveBeenCalledTimes(1);
  });

  it("el evento guardado conserva prompt y userChoice para usarlos después", async () => {
    const evento = crearEventoInstalacion();
    window.dispatchEvent(evento);

    await window.__puntoxPwaEvento?.prompt();
    expect(evento.prompt).toHaveBeenCalledTimes(1);
    await expect(window.__puntoxPwaEvento?.userChoice).resolves.toEqual({
      outcome: "accepted",
    });
  });

  it("si llega otro beforeinstallprompt, queda guardado el más nuevo", () => {
    const primero = crearEventoInstalacion();
    const segundo = crearEventoInstalacion();
    window.dispatchEvent(primero);
    window.dispatchEvent(segundo);

    expect(window.__puntoxPwaEvento).toBe(segundo);
    expect(segundo.defaultPrevented).toBe(true);
  });

  it("appinstalled: borra el evento guardado y avisa", () => {
    window.dispatchEvent(crearEventoInstalacion());
    expect(window.__puntoxPwaEvento).toBeTruthy();

    const alInstalada = vi.fn();
    window.addEventListener(EVENTO_PWA_INSTALADA, alInstalada);

    window.dispatchEvent(new Event("appinstalled"));

    window.removeEventListener(EVENTO_PWA_INSTALADA, alInstalada);
    expect(window.__puntoxPwaEvento).toBeNull();
    expect(alInstalada).toHaveBeenCalledTimes(1);
  });

  it("appinstalled sin evento previo no falla y también avisa", () => {
    const alInstalada = vi.fn();
    window.addEventListener(EVENTO_PWA_INSTALADA, alInstalada);

    expect(() => window.dispatchEvent(new Event("appinstalled"))).not.toThrow();

    window.removeEventListener(EVENTO_PWA_INSTALADA, alInstalada);
    expect(window.__puntoxPwaEvento).toBeNull();
    expect(alInstalada).toHaveBeenCalledTimes(1);
  });

  it("appinstalled no dispara el aviso de disponibilidad", () => {
    const alDisponible = vi.fn();
    window.addEventListener(EVENTO_PWA_DISPONIBLE, alDisponible);

    window.dispatchEvent(new Event("appinstalled"));

    window.removeEventListener(EVENTO_PWA_DISPONIBLE, alDisponible);
    expect(alDisponible).not.toHaveBeenCalled();
  });
});
