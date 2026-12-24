"use client";

import { Chip } from "@heroui/react";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

/**
 * Tono visual y ayuda de cada uno de los 8 estados fiscales visibles
 * (SPEC-FISC-003, §8.1). Los colores salen de los chips de DESIGN.md:
 * positivo = éxito, error confirmado = rojo, intervención = naranja de acción.
 */
const ESTADOS: Record<
  EstadoVisibleFiscal,
  { clases: string; ayuda: string; pulsa?: boolean }
> = {
  Sí: {
    clases: "bg-[#ECFDF5] text-[#047857]",
    ayuda: "ARCA autorizó el comprobante y tiene CAE.",
  },
  No: {
    clases: "bg-[#F1F5F9] text-[#475569]",
    ayuda: "Todavía no se solicitó la autorización a ARCA.",
  },
  Pendiente: {
    clases: "bg-[#F0F9FF] text-[#0369A1]",
    ayuda: "La solicitud está aceptada y espera su turno de procesamiento.",
  },
  Procesando: {
    clases: "bg-[#EFF6FF] text-[#1D4ED8]",
    ayuda: "La solicitud a ARCA se está ejecutando ahora.",
    pulsa: true,
  },
  Rechazada: {
    clases: "bg-[#FEF2F2] text-[#B91C1C]",
    ayuda: "ARCA rechazó el comprobante. Revisá el motivo y reprocesalo.",
  },
  "Por verificar": {
    clases: "bg-[#FFFBEB] text-[#B45309]",
    ayuda: "No se sabe si ARCA lo autorizó. Verificalo antes de reintentar.",
  },
  Inconsistente: {
    clases: "bg-[#FFEDD5] text-[#9A3412] ring-1 ring-[#FF6100]/40",
    ayuda: "Lo que figura en ARCA no coincide con lo local. Lo resuelve supervisión.",
  },
  "No aplica": {
    clases: "bg-[#F8FAFC] text-[#64748B]",
    ayuda: "Este comprobante no pasa por ARCA.",
  },
};

export interface EstadoFiscalChipProps {
  estado: EstadoVisibleFiscal;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Chip del estado fiscal de un comprobante (los 8 estados visibles). Lo usan el
 * detalle del comprobante y `CajaActual`.
 */
export default function EstadoFiscalChip({
  estado,
  size = "sm",
  className = "",
}: EstadoFiscalChipProps) {
  const config = ESTADOS[estado] ?? ESTADOS["No"];
  return (
    <Chip
      size={size}
      variant="flat"
      title={config.ayuda}
      data-testid="estado-fiscal-chip"
      data-estado={estado}
      className={`font-bold shadow-sm cursor-default shrink-0 ${config.clases} ${className}`}
      startContent={
        <span
          aria-hidden
          className={`ml-1 h-1.5 w-1.5 rounded-full bg-current ${config.pulsa ? "animate-pulse" : ""}`}
        />
      }
    >
      {estado}
    </Chip>
  );
}
