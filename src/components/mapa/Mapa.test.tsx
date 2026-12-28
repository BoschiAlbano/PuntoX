/**
 * Mapa (SPEC-CALLE-001 PD11, R9): puntos, elección y falla del servicio.
 * @vitest-environment jsdom
 */
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MapaInterno from "./MapaInterno";

type Manejador = (e?: unknown) => void;
const { estado } = vi.hoisted(() => ({
  estado: {
    worker: "",
    sinWebGL: false,
    cargado: false,
    eventos: {} as Record<string, (e?: unknown) => void>,
    marcas: [] as { punto?: number[]; draggable?: boolean; dragend?: (e?: unknown) => void; quitada: boolean }[],
    opciones: null as Record<string, unknown> | null,
  },
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("maplibre-gl", () => ({
  setWorkerUrl: (url: string) => { estado.worker = url; },
  Map: class {
    constructor(opciones: Record<string, unknown>) {
      if (estado.sinWebGL) throw new Error("WebGL");
      estado.opciones = opciones;
    }
    addControl() {}
    on(evento: string, f: Manejador) { estado.eventos[evento] = f; }
    isStyleLoaded() { return estado.cargado; }
    getZoom() { return 4; }
    jumpTo() {}
    fitBounds() {}
    remove() {}
  },
  NavigationControl: class {},
  LngLatBounds: class { extend() {} },
  Marker: class {
    private el = document.createElement("div");
    private yo: (typeof estado.marcas)[number];
    constructor({ draggable }: { draggable: boolean }) {
      this.yo = { draggable, quitada: false };
      estado.marcas.push(this.yo);
    }
    setLngLat(p: number[]) { this.yo.punto = p; return this; }
    addTo() { return this; }
    getElement() { return this.el; }
    getLngLat() { return { lat: -38.5, lng: -62.5 }; }
    on(_: string, f: Manejador) { this.yo.dragend = f; }
    remove() { this.yo.quitada = true; }
  },
}));

const punto = { id: 1, latitud: -38.7, longitud: -62.2, etiqueta: "Don Pepe" };
beforeEach(() => {
  Object.assign(estado, { sinWebGL: false, cargado: false, eventos: {}, marcas: [], opciones: null });
});

describe("Mapa", () => {
  it("dibuja los puntos en longitud, latitud, con los créditos a la vista", () => {
    render(<MapaInterno puntos={[punto]} etiqueta="Ruta" />);
    expect(screen.getByRole("region", { name: "Ruta" })).toBeInTheDocument();
    expect(estado.opciones?.attributionControl).toEqual({ compact: false });
    expect(estado.marcas[0]).toMatchObject({ punto: [-62.2, -38.7], draggable: false });
  });

  it("le dice a MapLibre dónde está su worker: empaquetado no lo encuentra solo", () => {
    expect(estado.worker).toContain("maplibre-gl-worker");
  });

  it("tocar el mapa o arrastrar el pin elige el punto", () => {
    const onElegir = vi.fn();
    render(<MapaInterno puntos={[punto]} onElegir={onElegir} etiqueta="Ubicación" />);
    estado.eventos.click({ lngLat: { lat: -38, lng: -62 } });
    estado.marcas[0].dragend?.();
    expect(onElegir.mock.calls).toEqual([
      [{ latitud: -38, longitud: -62 }],
      [{ latitud: -38.5, longitud: -62.5 }],
    ]);
  });

  it("si el servicio no responde, avisa y no rompe la pantalla", () => {
    render(<MapaInterno puntos={[]} etiqueta="Ruta" />);
    act(() => estado.eventos.error({ error: new Error("503") }));
    expect(screen.getByText(/No se pudo cargar el mapa/)).toBeInTheDocument();
  });

  it("un error suelto con el mapa ya cargado no lo tapa", () => {
    render(<MapaInterno puntos={[]} etiqueta="Ruta" />);
    act(() => estado.eventos.load());
    act(() => estado.eventos.error({ error: new Error("503") }));
    expect(screen.queryByText(/No se pudo cargar/)).toBeNull();
  });

  it("sin WebGL también avisa", () => {
    estado.sinWebGL = true;
    render(<MapaInterno puntos={[punto]} etiqueta="Ruta" />);
    expect(screen.getByText(/No se pudo cargar el mapa/)).toBeInTheDocument();
  });
});
