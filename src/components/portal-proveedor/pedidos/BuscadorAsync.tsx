"use client";

/**
 * Buscador con lista de resultados: se escribe, se consulta la API (con demora) y se elige
 * una opción. Lo usan el filtro de cliente de la bandeja y el pedido interno (clientes y
 * artículos). Sin selección propia: quien lo usa decide qué hace con lo elegido.
 */
import { useId, useState, type ReactNode } from "react";
import { Input, Spinner } from "@heroui/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";

interface Props<T> {
  /** Texto accesible del campo. */
  etiqueta: string;
  placeholder: string;
  /** Clave de la consulta (se le suma lo que se escribe). */
  queryKey: string;
  buscar: (q: string) => Promise<T[]>;
  idDe: (item: T) => number;
  renderOpcion: (item: T) => ReactNode;
  onElegir: (item: T) => void;
  /** Ids que no se ofrecen (por ejemplo, los artículos ya agregados). */
  excluirIds?: number[];
  isDisabled?: boolean;
}

export function BuscadorAsync<T>({
  etiqueta,
  placeholder,
  queryKey,
  buscar,
  idDe,
  renderOpcion,
  onElegir,
  excluirIds = [],
  isDisabled,
}: Props<T>) {
  const listaId = useId();
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const q = useDebounce(texto.trim(), 300);

  const { data = [], isFetching, isError } = useQuery({
    queryKey: [queryKey, q],
    queryFn: () => buscar(q),
    enabled: abierto,
    // Mientras llega la búsqueda nueva se siguen viendo los resultados anteriores: si no, la
    // lista se vacía en cada tecla y la opción desaparece justo cuando el usuario la toca
    placeholderData: keepPreviousData,
  });
  const opciones = data.filter((item) => !excluirIds.includes(idDe(item)));

  const elegir = (item: T) => {
    onElegir(item);
    setTexto("");
    setAbierto(false);
  };

  return (
    <div className="relative">
      <Input
        aria-label={etiqueta}
        aria-controls={listaId}
        aria-expanded={abierto}
        placeholder={placeholder}
        value={texto}
        onValueChange={(v) => {
          setTexto(v);
          setAbierto(true);
        }}
        onClick={() => setAbierto(true)}
        onFocus={() => setAbierto(true)}
        onBlur={() => setAbierto(false)}
        isDisabled={isDisabled}
        variant="bordered"
        startContent={<Search size={16} className="text-slate-400" aria-hidden />}
        endContent={isFetching ? <Spinner size="sm" /> : null}
        classNames={{ inputWrapper: "bg-white border border-[#e5e7eb] shadow-none focus-within:!border-[#67afc3]" }}
      />
      {abierto && (
        // El mousedown no le saca el foco al campo: así el clic en una opción llega a destino
        <ul
          id={listaId}
          role="listbox"
          aria-label={`Resultados: ${etiqueta}`}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
        >
          {isError ? (
            <li role="alert" className="px-3 py-2 text-sm text-red-600">
              No se pudo buscar
            </li>
          ) : opciones.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">
              {isFetching ? "Buscando…" : "No hay resultados"}
            </li>
          ) : (
            opciones.map((item) => (
              <li key={idDe(item)} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => elegir(item)}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                >
                  {renderOpcion(item)}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
