"use client";

/** Busca en toda la cartera del preventista (SPEC-CALLE-002 D2, D3). */
import { useState } from "react";
import { Input } from "@heroui/react";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { useMiCartera } from "./api";
import { EstadoCalle, FilaCliente, VerMas } from "./Piezas";

export function BuscadorClientes({
  etiqueta,
  soloAlBuscar = false,
}: {
  etiqueta: string;
  /** No muestra nada hasta que escriba algo. */
  soloAlBuscar?: boolean;
}) {
  const [texto, setTexto] = useState("");
  const q = useDebounce(texto.trim(), 350);
  const activo = !soloAlBuscar || q !== "";
  const { consulta, filas, total } = useMiCartera(q, activo);

  return (
    <div className="flex flex-col gap-3">
      <Input
        size="lg"
        type="search"
        aria-label={etiqueta}
        placeholder={etiqueta}
        value={texto}
        onValueChange={setTexto}
        isClearable
        maxLength={100}
        startContent={<Search size={18} className="text-slate-500" aria-hidden />}
      />
      {activo && (
        <EstadoCalle consulta={consulta}>
          {total === 0 ? (
            <p className="py-6 text-center text-slate-600">
              {q ? "Ningún cliente de tu cartera coincide" : "Todavía no tenés clientes en tu cartera"}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {filas.map((c) => (
                <FilaCliente key={c.id} cliente={c} />
              ))}
            </ul>
          )}
          <VerMas consulta={consulta} />
        </EstadoCalle>
      )}
    </div>
  );
}
