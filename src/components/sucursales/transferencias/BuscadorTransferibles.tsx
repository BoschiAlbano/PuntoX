"use client";

/**
 * Buscador de artículos del armado (SPEC-STOCK-001, D4): código, código de barras o nombre.
 * El servidor no devuelve combos ni artículos que no descuentan stock. Enter agrega el código
 * exacto, así sirve con el lector de códigos de barras.
 */
import { useState } from "react";
import { Input, Spinner } from "@heroui/react";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { conUnidad, type ArticuloTransferible } from "./tipos";
import { useBuscarAhora, useBuscarTransferibles } from "./useTransferencias";

interface Props {
  destinoId: number | null;
  onElegir: (articulo: ArticuloTransferible) => void;
}

export function BuscadorTransferibles({ destinoId, onElegir }: Props) {
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const q = texto.trim();
  const buscado = useDebounce(q, 300);
  const { data = [], isFetching, isError } = useBuscarTransferibles(buscado, destinoId);
  const buscarAhora = useBuscarAhora(destinoId);
  const mostrar = q.length >= 2 && buscado === q && !isFetching;

  const elegir = (a: ArticuloTransferible) => {
    onElegir(a);
    setTexto("");
    setAviso(null);
  };

  const conEnter = async () => {
    if (!q) return;
    try {
      const encontrados = await buscarAhora(q);
      const exacto = encontrados.find((a) => a.codigoBarra === q) ?? encontrados.find((a) => String(a.codigo) === q);
      const elegido = exacto ?? (encontrados.length === 1 ? encontrados[0] : null);
      if (elegido) {
        onElegir(elegido);
        // Si mientras tanto se escribió o leyó otro código, no se borra
        setTexto((actual) => (actual.trim() === q ? "" : actual));
        setAviso(null);
      } else if (encontrados.length === 0) setAviso(`No encontramos "${q}" entre los artículos que se pueden transferir.`);
    } catch {
      setAviso("No se pudo buscar. Probá de nuevo.");
    }
  };

  return (
    <div className="relative">
      <Input
        aria-label="Buscar artículo"
        placeholder={destinoId === null ? "Elegí primero el destino" : "Código, código de barras o nombre"}
        value={texto}
        onValueChange={(v) => {
          setTexto(v);
          setAviso(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          void conEnter();
        }}
        isDisabled={destinoId === null}
        startContent={<Search size={16} className="text-slate-400" aria-hidden />}
        endContent={isFetching ? <Spinner size="sm" aria-label="Buscando" /> : null}
        classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none" }}
      />
      {aviso && (
        <p role="alert" className="mt-1 text-xs text-rose-600">
          {aviso}
        </p>
      )}
      {mostrar && !aviso && (
        <ul
          aria-label="Artículos encontrados"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {isError && <li className="px-3 py-2 text-sm text-rose-600">No se pudo buscar. Probá de nuevo.</li>}
          {!isError && data.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">No encontramos ningún artículo para transferir.</li>
          )}
          {data.map((a) => (
            <li key={a.articuloId}>
              <button
                type="button"
                onClick={() => elegir(a)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 focus-visible:bg-slate-50"
              >
                <span className="min-w-0">
                  <span className="block break-words font-bold text-slate-800">{a.descripcion}</span>
                  <span className="block text-xs text-slate-400">
                    Cód. {a.codigo}
                    {a.codigoBarra ? ` · ${a.codigoBarra}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-slate-500">
                  <span className="block">Disponible {conUnidad(a.disponibleOrigen, a.tipoVenta)}</span>
                  <span className="block">Destino {conUnidad(a.stockDestino, a.tipoVenta)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
