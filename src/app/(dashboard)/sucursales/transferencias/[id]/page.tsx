"use client";

import { useParams } from "next/navigation";
import { TransferenciaDetalle } from "@/components/sucursales/transferencias/TransferenciaDetalle";

/** Detalle de una transferencia de stock: borrador, recepción y anulación (SPEC-STOCK-001, §5.4). */
export default function TransferenciaPage() {
  const params = useParams();
  const id = Number(params?.id);
  return (
    <div className="flex flex-col items-stretch min-h-full relative pt-4">
      {Number.isInteger(id) && id > 0 ? (
        <TransferenciaDetalle id={id} />
      ) : (
        <p role="alert" className="py-10 text-center text-sm text-red-600">
          La transferencia no existe
        </p>
      )}
    </div>
  );
}
