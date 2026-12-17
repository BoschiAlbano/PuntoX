"use client";

/**
 * Selector múltiple de localidades de una zona (SPEC-PROV-007, D1, D9, R4): buscador con
 * resultados; las que ya están en otra zona se marcan ("En la zona Centro") y no se pueden
 * elegir. Las elegidas quedan como chips que se quitan con la cruz.
 */
import { useState } from "react";
import { Chip, Input } from "@heroui/react";
import { Check, Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { useBuscarLocalidades, type LocalidadOpcion } from "@/hooks/useMarketplace";
import type { LocalidadElegida } from "./tipos";

interface Props {
  seleccion: LocalidadElegida[];
  onChange: (seleccion: LocalidadElegida[]) => void;
  /** Localidades ocupadas por otra zona: id → nombre de esa zona. */
  ocupadas: Map<number, string>;
  isDisabled?: boolean;
}

/** "Departamento, Provincia" de una localidad del catálogo. */
function detalleDe(loc: LocalidadOpcion): string {
  return [loc.Departamento?.Descripcion, loc.Departamento?.Provincia?.Descripcion]
    .filter(Boolean)
    .join(", ");
}

export function SelectorLocalidades({ seleccion, onChange, ocupadas, isDisabled = false }: Props) {
  const [texto, setTexto] = useState("");
  const buscado = useDebounce(texto, 300);
  const { data: resultados = [], isFetching } = useBuscarLocalidades(buscado);
  const elegidas = new Set(seleccion.map((l) => l.id));
  const hayBusqueda = buscado.trim().length >= 2;

  const alternar = (loc: LocalidadOpcion) => {
    const id = Number(loc.Id);
    if (elegidas.has(id)) {
      onChange(seleccion.filter((l) => l.id !== id));
    } else {
      onChange([...seleccion, { id, nombre: loc.Descripcion, detalle: detalleDe(loc) }]);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Input
        label="Buscar localidad"
        placeholder="Escribí el nombre (al menos dos letras)"
        variant="bordered"
        value={texto}
        onValueChange={setTexto}
        startContent={<Search size={16} className="text-slate-400" aria-hidden />}
        isDisabled={isDisabled}
        isClearable
        onClear={() => setTexto("")}
      />

      {hayBusqueda && (
        <ul
          aria-label="Resultados de la búsqueda"
          className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200"
        >
          {isFetching && resultados.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-400">Buscando…</li>
          )}
          {!isFetching && resultados.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-400">No hay localidades con ese nombre</li>
          )}
          {resultados.map((loc) => {
            const id = Number(loc.Id);
            const zonaOcupante = ocupadas.get(id);
            const elegida = elegidas.has(id);
            return (
              <li key={String(loc.Id)}>
                <button
                  type="button"
                  disabled={isDisabled || zonaOcupante !== undefined}
                  aria-pressed={elegida}
                  onClick={() => alternar(loc)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors enabled:hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">{loc.Descripcion}</span>
                    <span className="block truncate text-[11px] text-slate-400">{detalleDe(loc)}</span>
                  </span>
                  {zonaOcupante !== undefined ? (
                    <span className="shrink-0 text-[11px] font-bold text-amber-600">
                      En la zona {zonaOcupante}
                    </span>
                  ) : elegida ? (
                    <Check size={16} className="shrink-0 text-[#0066FF]" aria-label="Elegida" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
          Localidades de la zona ({seleccion.length})
        </p>
        {seleccion.length === 0 ? (
          <p className="text-sm text-slate-400">
            Todavía no elegiste ninguna. Podés guardar la zona sin localidades y cargarlas después.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {seleccion.map((l) => (
              <Chip
                key={l.id}
                size="sm"
                variant="flat"
                onClose={isDisabled ? undefined : () => onChange(seleccion.filter((x) => x.id !== l.id))}
                classNames={{ closeButton: "cursor-pointer" }}
              >
                {l.nombre}
              </Chip>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
