"use client";

import { TransferenciaForm } from "@/components/sucursales/transferencias/TransferenciaForm";
import { VolverATransferencias } from "@/components/sucursales/transferencias/TransferenciaDetalle";
import { useSesionTransferencias } from "@/components/sucursales/transferencias/useTransferencias";

/** Nueva transferencia de stock (SPEC-STOCK-001, §5.4). El origen es la sucursal activa. */
export default function NuevaTransferenciaPage() {
  const { sucursalId, puedeEscribir } = useSesionTransferencias();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-8 pt-4 sm:px-6">
      <VolverATransferencias />
      <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Nueva transferencia</h1>
      {sucursalId === null ? (
        <p role="status" className="py-10 text-center text-sm text-slate-500">
          Cargando…
        </p>
      ) : puedeEscribir ? (
        // Otra sucursal activa es otro origen, con otro stock: se empieza de nuevo
        <TransferenciaForm key={sucursalId} />
      ) : (
        <p role="alert" className="py-10 text-center text-sm text-red-600">
          No tenés permiso para armar transferencias
        </p>
      )}
    </div>
  );
}
