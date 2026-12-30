"use client";

/** Al cerrar la caja: lo que entregaron y falta recibir (SPEC-CALLE-003 PQ5). Solo avisa. */
import { Info } from "lucide-react";
import { formatearPesos } from "@/lib/pedidos/numero";
import { tipoComercioDe } from "@/lib/tenant/modulos";
import { useUserStore } from "@/store/useUserStore";
import { useRendiciones } from "./useRendiciones";

const MAXIMO = 5;

export function AvisoRendiciones() {
  const esProveedor = tipoComercioDe(useUserStore().tenant?.Tipo) === "PROVEEDOR";
  const { data } = useRendiciones("ENTREGADA", 1, MAXIMO, esProveedor);
  if (!data?.data?.length) return null;
  const otras = data.pagination.total - data.data.length;
  return (
    <div
      role="note"
      className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
    >
      <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div>
        {data.data.map((r) => (
          <p key={r.id}>
            {r.persona} entregó {formatearPesos(r.efectivoDeclarado ?? 0)} y falta recibirla.
          </p>
        ))}
        {otras > 0 && <p>Y {otras} más.</p>}
        <p className="mt-1 text-xs">
          Podés cerrar igual: la recibe quien abra la próxima caja, en Rendiciones.
        </p>
      </div>
    </div>
  );
}
