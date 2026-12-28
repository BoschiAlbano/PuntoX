"use client";

/**
 * Ubicación de un cliente (SPEC-CALLE-001 D9): pegar un link de Google Maps, buscar por
 * dirección o marcar el punto en el mapa. Nada se guarda hasta guardar el cliente.
 */
import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { ExternalLink, Search } from "lucide-react";
import { Mapa } from "@/components/mapa/Mapa";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { linkGoogleMaps } from "@/lib/preventa/ubicacion";
import { MensajeError, mensajeDe } from "./Campos";
import type { FilaCartera, OpcionUbicacion } from "./tipos";
import { useBuscarUbicacion, useCentroMapa } from "./usePreventa";

export interface Punto {
  latitud: number;
  longitud: number;
}

const seis = (n: number) => Math.round(n * 1e6) / 1e6;

export function CampoUbicacion({
  cliente,
  punto,
  onChange,
  isDisabled,
}: {
  cliente: Pick<FilaCartera, "id" | "nombre" | "direccion" | "localidad">;
  punto: Punto | null;
  onChange: (punto: Punto | null) => void;
  isDisabled?: boolean;
}) {
  const buscar = useBuscarUbicacion();
  const { data: centro } = useCentroMapa();
  const [link, setLink] = useState("");
  const [opciones, setOpciones] = useState<OpcionUbicacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const elegir = (p: Punto) => {
    onChange({ latitud: seis(p.latitud), longitud: seis(p.longitud) });
    setOpciones(null);
    setError(null);
  };

  const desdeLink = async () => {
    setError(null);
    setOpciones(null);
    try {
      const [opcion] = await buscar.mutateAsync({ link });
      elegir(opcion);
      setLink("");
    } catch (e) {
      setError(mensajeDe(e, "No se pudo leer el link"));
    }
  };

  const desdeDireccion = async () => {
    setError(null);
    try {
      setOpciones(
        await buscar.mutateAsync({ direccion: cliente.direccion, localidadId: cliente.localidad.id }),
      );
    } catch (e) {
      setError(mensajeDe(e, "No se pudo buscar la dirección"));
    }
  };

  const bloqueado = isDisabled || buscar.isPending;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-sm font-bold text-slate-700">Ubicación</legend>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          label="Link de Google Maps"
          size="sm"
          value={link}
          onValueChange={setLink}
          isDisabled={bloqueado}
          classNames={inputClassNames}
          onKeyDown={(e) => {
            if (e.key === "Enter" && link.trim()) {
              e.preventDefault();
              void desdeLink();
            }
          }}
        />
        <Button variant="flat" className="h-12 shrink-0" onPress={desdeLink} isDisabled={bloqueado || !link.trim()}>
          Usar link
        </Button>
        <Button
          variant="flat"
          color="primary"
          className="h-12 shrink-0"
          startContent={<Search size={16} aria-hidden />}
          onPress={desdeDireccion}
          isDisabled={bloqueado || !cliente.direccion.trim()}
        >
          Buscar por dirección
        </Button>
      </div>

      {buscar.isPending && (
        <p role="status" className="text-sm text-slate-500">
          Buscando la ubicación…
        </p>
      )}
      {error && <MensajeError>{error}</MensajeError>}
      {opciones && opciones.length === 0 && (
        <p role="status" className="text-sm text-amber-700">
          No encontramos &quot;{cliente.direccion}, {cliente.localidad.nombre}&quot;. Pegá un link o marcá
          el punto en el mapa.
        </p>
      )}
      {opciones && opciones.length > 0 && (
        <div>
          <p className="mb-1 text-sm text-slate-600">Elegí cuál es:</p>
          <ul className="flex flex-col gap-1">
            {opciones.map((o) => (
              <li key={`${o.latitud},${o.longitud}`} className="flex items-center gap-1">
                <Button size="sm" variant="bordered" className="flex-1 justify-start" onPress={() => elegir(o)}>
                  <span className="truncate">{o.etiqueta}</span>
                </Button>
                <a
                  href={linkGoogleMaps(o, "")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 text-slate-500 hover:text-[#0066FF]"
                  aria-label={`Ver ${o.etiqueta} en Google Maps`}
                >
                  <ExternalLink size={16} aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Mapa
        etiqueta={`Ubicación de ${cliente.nombre}`}
        puntos={punto ? [{ id: cliente.id, ...punto, etiqueta: cliente.nombre }] : []}
        centro={centro}
        onElegir={bloqueado ? undefined : elegir}
        className="h-56"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-slate-500" aria-live="polite">
          {punto ? `Ubicación marcada: ${punto.latitud}, ${punto.longitud}` : "Sin ubicación. Tocá el mapa para marcarla."}
        </span>
        <span className="flex items-center gap-3">
          <a
            href={linkGoogleMaps(punto, `${cliente.direccion}, ${cliente.localidad.nombre}`)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#0066FF] hover:underline"
          >
            Abrir en Google Maps
          </a>
          {punto && (
            <Button size="sm" variant="light" onPress={() => onChange(null)} isDisabled={bloqueado}>
              Quitar ubicación
            </Button>
          )}
        </span>
      </div>
    </fieldset>
  );
}
