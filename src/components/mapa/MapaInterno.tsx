"use client";

/**
 * Mapa con MapLibre (SPEC-CALLE-001 PD11). Usar `Mapa`, que lo descarga solo donde hace falta.
 *
 * Las calles salen de OpenFreeMap (gratis, sin clave ni garantía). `NEXT_PUBLIC_MAPA_ESTILO_URL`
 * permite cambiar de servicio. Los puntos se dibujan en el navegador: al servicio del mapa no le
 * llega ningún dato de los clientes. Los créditos de OpenStreetMap son obligatorios.
 */
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre busca su worker al lado de su propio archivo, y empaquetado no está ahí: Next lo publica
// como archivo aparte y acá se le dice dónde. Sin esto el mapa no carga.
maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

const ESTILO =
  process.env.NEXT_PUBLIC_MAPA_ESTILO_URL || "https://tiles.openfreemap.org/styles/liberty";
const ESPERA_MS = 15_000;
const ARGENTINA = { center: [-64, -37] as [number, number], zoom: 3.6 };
const ZOOM_PUNTO = 15;
/** Se ve la ciudad entera. */
const ZOOM_LOCALIDAD = 12;

const TEXTOS = {
  "NavigationControl.ZoomIn": "Acercar",
  "NavigationControl.ZoomOut": "Alejar",
  "AttributionControl.ToggleAttribution": "Mostrar los créditos del mapa",
  "Map.Title": "Mapa",
  "Marker.Title": "Punto en el mapa",
  "CooperativeGesturesHandler.WindowsHelpText": "Usá Ctrl + la rueda para acercar el mapa",
  "CooperativeGesturesHandler.MacHelpText": "Usá ⌘ + la rueda para acercar el mapa",
  "CooperativeGesturesHandler.MobileHelpText": "Usá dos dedos para mover el mapa",
};

export interface PuntoMapa {
  id: number;
  latitud: number;
  longitud: number;
  etiqueta: string;
  /** Lugar en la ruta; sin número, un pin común. */
  numero?: number;
}

export interface PropsMapa {
  puntos: PuntoMapa[];
  /** Con esto, tocar el mapa o arrastrar el pin elige una ubicación. */
  onElegir?: (punto: { latitud: number; longitud: number }) => void;
  /** Dónde abrir el mapa si no hay puntos; sin esto, en Argentina. */
  centro?: { latitud: number; longitud: number } | null;
  /** Nombre del mapa para lectores de pantalla. */
  etiqueta: string;
  className?: string;
}

function pinNumerado(numero: number): HTMLElement {
  const el = document.createElement("div");
  el.textContent = String(numero);
  el.style.cssText =
    "width:28px;height:28px;border-radius:9999px;background:#0050cb;color:#fff;border:2px solid #fff;" +
    "box-shadow:0 1px 4px rgb(15 23 42/.4);display:grid;place-items:center;font:700 12px/1 sans-serif";
  return el;
}

export default function MapaInterno({ puntos, onElegir, centro, etiqueta, className }: PropsMapa) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const elegir = useRef(onElegir);
  /** Ya se ubicó en algún lugar o la persona lo movió: el centro no lo vuelve a mover. */
  const ubicado = useRef(false);
  const [estado, setEstado] = useState<"CARGANDO" | "LISTO" | "ERROR">("CARGANDO");

  useEffect(() => {
    elegir.current = onElegir;
  }, [onElegir]);

  useEffect(() => {
    if (!contenedor.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: contenedor.current,
        style: ESTILO,
        ...ARGENTINA,
        attributionControl: { compact: false },
        cooperativeGestures: true,
        locale: TEXTOS,
      });
    } catch (e) {
      // Navegador sin WebGL
      console.warn("Mapa:", e);
      setEstado("ERROR");
      return;
    }
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    ubicado.current = false;
    // Solo los movimientos de la persona traen el evento del navegador
    m.on("movestart", (e) => {
      if (e.originalEvent) ubicado.current = true;
    });
    m.on("click", (e) => elegir.current?.({ latitud: e.lngLat.lat, longitud: e.lngLat.lng }));

    const limite = setTimeout(() => setEstado((s) => (s === "CARGANDO" ? "ERROR" : s)), ESPERA_MS);
    m.on("load", () => {
      clearTimeout(limite);
      setEstado("LISTO");
    });
    // Antes de cargar, un error es del servicio; después, una imagen suelta que no molesta
    m.on("error", (e) => {
      console.warn("Mapa:", e.error?.message);
      setEstado((s) => (s === "CARGANDO" && !m.isStyleLoaded() ? "ERROR" : s));
    });
    return () => {
      clearTimeout(limite);
      mapa.current = null;
      m.remove();
    };
  }, []);

  // Los puntos: se comparan por valor para no mover el mapa en cada dibujo de la pantalla
  const clave = JSON.stringify(puntos);
  const editable = !!onElegir;
  useEffect(() => {
    const m = mapa.current;
    if (!m || estado === "ERROR") return;
    const lista = JSON.parse(clave) as PuntoMapa[];
    const marcas = lista.map((p) => {
      const marca = new maplibregl.Marker({
        color: "#0050cb",
        draggable: editable,
        ...(p.numero !== undefined && { element: pinNumerado(p.numero) }),
      })
        .setLngLat([p.longitud, p.latitud])
        .addTo(m);
      marca.getElement().title = p.etiqueta;
      marca.getElement().setAttribute("aria-label", p.etiqueta);
      if (editable) {
        marca.on("dragend", () => {
          const { lat, lng } = marca.getLngLat();
          elegir.current?.({ latitud: lat, longitud: lng });
        });
      }
      return marca;
    });
    if (lista.length > 0) ubicado.current = true;
    if (lista.length === 1) {
      m.jumpTo({ center: [lista[0].longitud, lista[0].latitud], zoom: Math.max(m.getZoom(), ZOOM_PUNTO) });
    } else if (lista.length > 1) {
      const limites = new maplibregl.LngLatBounds();
      for (const p of lista) limites.extend([p.longitud, p.latitud]);
      m.fitBounds(limites, { padding: 50, maxZoom: ZOOM_PUNTO, animate: false });
    }
    return () => marcas.forEach((marca) => marca.remove());
  }, [clave, editable, estado]);

  // El centro puede llegar después que el mapa
  const latitudCentro = centro?.latitud;
  const longitudCentro = centro?.longitud;
  useEffect(() => {
    if (!mapa.current || ubicado.current || latitudCentro === undefined || longitudCentro === undefined) return;
    ubicado.current = true;
    mapa.current.jumpTo({ center: [longitudCentro, latitudCentro], zoom: ZOOM_LOCALIDAD });
  }, [latitudCentro, longitudCentro]);

  if (estado === "ERROR") {
    return (
      <p
        role="status"
        className={`grid place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-500 ${className ?? "h-64"}`}
      >
        No se pudo cargar el mapa. Podés seguir trabajando sin él.
      </p>
    );
  }
  return (
    <div
      role="region"
      aria-label={etiqueta}
      className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${className ?? "h-64"}`}
    >
      {/* Con `absolute` queda sin alto: el CSS de MapLibre le pone `position: relative` */}
      <div ref={contenedor} className="h-full w-full" />
      {estado === "CARGANDO" && (
        <p role="status" className="absolute inset-0 grid place-items-center text-sm text-slate-500">
          Cargando el mapa…
        </p>
      )}
    </div>
  );
}
