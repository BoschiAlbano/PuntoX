"use client";

/**
 * Buscador de artículos del comercio (`GET /api/productos?q=`) para el pedido interno
 * (D10: cualquier artículo activo, publicado o no). Los combos no se ofrecen y el servidor
 * valida el resto (renglón con error) antes de guardar.
 */
import { BuscadorAsync } from "./BuscadorAsync";

/** Artículo elegido: lo mínimo para mostrarlo y mandar su id. */
export interface ArticuloElegido {
  id: number;
  descripcion: string;
  codigoBarra: string | null;
}

/** Artículo del listado de `/api/productos` (solo lo que se usa acá). */
interface ArticuloBuscado {
  Id: number;
  Descripcion: string;
  CodigoBarra?: string | null;
  Codigo?: number;
  Marca?: { Descripcion: string } | null;
}

const LIMITE = 8;

async function buscarArticulos(q: string): Promise<ArticuloBuscado[]> {
  const params = new URLSearchParams({ limit: String(LIMITE), page: "1", tipo: "articulo" });
  if (q) params.set("q", q);
  const res = await fetch(`/api/productos?${params.toString()}`, { credentials: "include" });
  if (!res.ok) throw new Error("No se pudieron cargar los artículos");
  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

interface Props {
  onElegir: (articulo: ArticuloElegido) => void;
  /** Artículos ya agregados al pedido: no se vuelven a ofrecer. */
  excluirIds?: number[];
  isDisabled?: boolean;
}

export function BuscadorArticulo({ onElegir, excluirIds, isDisabled }: Props) {
  return (
    <BuscadorAsync<ArticuloBuscado>
      etiqueta="Buscar artículo"
      placeholder="Buscar por nombre o código de barras"
      queryKey="pedidos-proveedor-buscar-articulos"
      buscar={buscarArticulos}
      idDe={(a) => a.Id}
      excluirIds={excluirIds}
      isDisabled={isDisabled}
      renderOpcion={(a) => (
        <span className="flex flex-col">
          <span className="font-semibold text-slate-800">{a.Descripcion}</span>
          <span className="text-[11px] text-slate-400">
            {[a.Marca?.Descripcion, a.CodigoBarra].filter(Boolean).join(" · ")}
          </span>
        </span>
      )}
      onElegir={(a) =>
        onElegir({ id: a.Id, descripcion: a.Descripcion, codigoBarra: a.CodigoBarra ?? null })
      }
    />
  );
}
