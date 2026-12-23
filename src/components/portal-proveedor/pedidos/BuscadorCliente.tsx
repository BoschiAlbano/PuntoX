"use client";

/**
 * Buscador de clientes del comercio (`GET /api/clientes?q=`): filtro de la bandeja y cliente
 * del pedido interno. Muestra el cliente elegido con una "x" para sacarlo.
 */
import { Chip } from "@heroui/react";
import { BuscadorAsync } from "./BuscadorAsync";

/** Cliente elegido: lo mínimo para filtrar, armar el pedido y ofrecer la cuenta corriente. */
export interface ClienteElegido {
  id: number;
  nombre: string;
  /** Tiene la cuenta corriente activa (D6). */
  activarCtaCte: boolean;
  /** Usa PuntoX: vínculo con una tienda. */
  vinculado: boolean;
}

/** Cliente del listado de `/api/clientes` (solo lo que se usa acá). */
interface ClienteBuscado {
  Id: number;
  Nombre: string;
  Apellido: string;
  Dni?: string | null;
  Persona_Cliente?: { ActivarCtaCte?: boolean } | null;
  VinculoPuntoX?: { id: number; estado: string } | null;
}

const LIMITE = 8;

async function buscarClientes(q: string): Promise<ClienteBuscado[]> {
  const params = new URLSearchParams({ limit: String(LIMITE), page: "1" });
  if (q) params.set("q", q);
  const res = await fetch(`/api/clientes?${params.toString()}`, { credentials: "include" });
  if (!res.ok) throw new Error("No se pudieron cargar los clientes");
  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

const nombreDe = (c: ClienteBuscado) => `${c.Nombre} ${c.Apellido}`.trim();

interface Props {
  value: ClienteElegido | null;
  onChange: (cliente: ClienteElegido | null) => void;
  etiqueta?: string;
  isDisabled?: boolean;
}

export function BuscadorCliente({ value, onChange, etiqueta = "Buscar cliente", isDisabled }: Props) {
  if (value) {
    return (
      <Chip
        variant="flat"
        color="primary"
        onClose={isDisabled ? undefined : () => onChange(null)}
        classNames={{ base: "h-9", content: "font-semibold" }}
      >
        Cliente: {value.nombre}
      </Chip>
    );
  }
  return (
    <BuscadorAsync<ClienteBuscado>
      etiqueta={etiqueta}
      placeholder="Buscar por nombre, mail o documento"
      queryKey="pedidos-proveedor-buscar-clientes"
      buscar={buscarClientes}
      idDe={(c) => c.Id}
      isDisabled={isDisabled}
      renderOpcion={(c) => (
        <span className="flex flex-col">
          <span className="font-semibold text-slate-800">{nombreDe(c)}</span>
          <span className="text-[11px] text-slate-400">
            {[c.Dni, c.VinculoPuntoX ? "Usa PuntoX" : null].filter(Boolean).join(" · ")}
          </span>
        </span>
      )}
      onElegir={(c) =>
        onChange({
          id: c.Id,
          nombre: nombreDe(c),
          activarCtaCte: c.Persona_Cliente?.ActivarCtaCte === true,
          vinculado: c.VinculoPuntoX != null,
        })
      }
    />
  );
}
