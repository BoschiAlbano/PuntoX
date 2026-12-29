"use client";

/**
 * Línea de tiempo completa del pedido (SPEC-PROV-005, D19, §5.4): todo el historial, con el
 * nombre de cada usuario del proveedor. La tienda ve solo una parte; acá se marca cuáles eventos
 * le llegan. El historial no se edita: lo trae la API ordenado del más viejo al más nuevo.
 */
import { Eye } from "lucide-react";
import { textoAccion, formatearFechaHora, type AutorPedido, type EventoPedido } from "./tipos";

/** "Juan Pérez", "Almacén Don Pepe" (la tienda) o "Automático". */
function textoAutor(e: Pick<EventoPedido, "lado" | "usuario">): string {
  if (e.lado === "SISTEMA") return "Automático";
  const nombre = e.usuario?.trim();
  if (e.lado === "TIENDA") return nombre ? `${nombre} (tienda)` : "La tienda";
  return nombre || "Usuario del proveedor";
}

export function textoAutorPedido(a: AutorPedido): string {
  return textoAutor(a);
}

export function LineaDeTiempo({ eventos }: { eventos: EventoPedido[] }) {
  if (eventos.length === 0) {
    return <p className="text-sm text-slate-500">Todavía no hay movimientos.</p>;
  }
  return (
    <ol aria-label="Línea de tiempo del pedido" className="relative flex flex-col gap-4 border-l-2 border-slate-200 pl-5">
      {eventos.map((e) => (
        <li key={e.id} className="relative">
          <span
            aria-hidden
            className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#0066FF]"
          />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-slate-800">{textoAccion(e.accion, e.lado)}</span>
            {e.visibleTienda && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400"
                title="La tienda ve este movimiento"
              >
                <Eye size={12} aria-hidden /> La tienda lo ve
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            {formatearFechaHora(e.fecha)} · {textoAutor(e)}
          </p>
          {e.detalle && <p className="mt-0.5 text-sm text-slate-600">{e.detalle}</p>}
        </li>
      ))}
    </ol>
  );
}
