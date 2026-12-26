"use client";

/** Estado vacío y aviso de error, iguales en todas las pantallas del Marketplace de la tienda. */
import type { ReactNode } from "react";
import { Button } from "@heroui/react";
import { AlertTriangle, type LucideIcon } from "lucide-react";

export function EstadoVacio({
  icono: Icono,
  children,
  accion,
}: {
  icono: LucideIcon;
  children: ReactNode;
  accion?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <Icono size={32} className="text-slate-300" aria-hidden />
      <p className="max-w-md text-sm text-slate-600">{children}</p>
      {accion}
    </div>
  );
}

const TONO = {
  error: "border-rose-200 bg-rose-50 text-rose-700",
  aviso: "border-amber-200 bg-amber-50 text-amber-800",
};

export function AvisoError({
  children,
  tono = "error",
  onReintentar,
}: {
  children: ReactNode;
  tono?: keyof typeof TONO;
  onReintentar?: () => void;
}) {
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-3 text-sm ${TONO[tono]}`}>
      <AlertTriangle size={16} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
      {onReintentar && (
        <Button size="sm" variant="flat" onPress={onReintentar}>
          Reintentar
        </Button>
      )}
    </div>
  );
}
