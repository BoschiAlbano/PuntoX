"use client";

/**
 * Buscador de artículos de la tienda para asociar un renglón de la recepción (SPEC-PROV-009, D3):
 * escribís el código o el nombre y elegís de la lista. Usa el mismo buscador que compras.
 */
import { useState } from "react";
import { Input, Spinner } from "@heroui/react";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { formatearPesos } from "@/lib/pedidos/numero";
import { useBuscarArticulos } from "./useRecepcion";
import type { ArticuloElegido } from "./tipos";

interface Props {
  /** Para distinguir los buscadores de cada renglón (lectores de pantalla y tests). */
  etiqueta: string;
  onElegir: (articulo: ArticuloElegido) => void;
  deshabilitado?: boolean;
}

export function BuscadorArticulo({ etiqueta, onElegir, deshabilitado }: Props) {
  const [texto, setTexto] = useState("");
  const buscado = useDebounce(texto, 300);
  const { data, isFetching, isError } = useBuscarArticulos(buscado);
  const hayTexto = texto.trim().length >= 2;

  return (
    <div className="relative">
      <Input
        size="sm"
        aria-label={etiqueta}
        placeholder="Buscar por código o nombre"
        value={texto}
        onValueChange={setTexto}
        isDisabled={deshabilitado}
        startContent={<Search size={14} className="text-slate-400" aria-hidden />}
        endContent={isFetching ? <Spinner size="sm" aria-label="Buscando" /> : null}
        classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none" }}
      />
      {hayTexto && buscado.trim() === texto.trim() && !isFetching && (
        <ul
          role="listbox"
          aria-label={`Resultados para ${etiqueta}`}
          className="absolute z-20 mt-1 max-h-60 w-full min-w-[260px] overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {isError && <li className="px-3 py-2 text-sm text-rose-600">No se pudo buscar. Probá de nuevo.</li>}
          {!isError && (data ?? []).length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">No encontramos ningún artículo.</li>
          )}
          {(data ?? []).map((a) => (
            <li key={a.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => {
                  onElegir(a);
                  setTexto("");
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"
              >
                <span className="min-w-0">
                  <span className="block break-words font-bold text-slate-800">{a.descripcion}</span>
                  <span className="block text-xs text-slate-400">
                    Cód. {a.codigo}
                    {a.codigoBarra ? ` · ${a.codigoBarra}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-500">Costo {formatearPesos(a.precioCosto)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
