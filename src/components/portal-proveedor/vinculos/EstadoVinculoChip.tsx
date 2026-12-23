"use client";

import { Chip } from "@heroui/react";
import type { EstadoInvitacion, EstadoVinculo } from "./useVinculos";

const ESTADO_VINCULO: Record<
  EstadoVinculo,
  { label: string; color: "default" | "success" | "warning" | "danger" | "primary" }
> = {
  PENDIENTE: { label: "Pendiente", color: "primary" },
  APROBADO: { label: "Vinculada", color: "success" },
  SUSPENDIDO: { label: "Suspendida", color: "warning" },
  BLOQUEADO: { label: "Bloqueada", color: "danger" },
  RECHAZADO: { label: "Rechazada", color: "default" },
  CANCELADO: { label: "Cancelada", color: "default" },
};

const ESTADO_INVITACION: Record<
  EstadoInvitacion,
  { label: string; color: "default" | "success" | "warning" | "danger" | "primary" }
> = {
  VIGENTE: { label: "Vigente", color: "success" },
  USADA: { label: "Usada", color: "primary" },
  VENCIDA: { label: "Vencida", color: "warning" },
  REVOCADA: { label: "Revocada", color: "default" },
};

/** Texto del estado del vínculo ("Vinculada", "Suspendida"…), para la ficha y la tabla. */
export function etiquetaEstadoVinculo(estado: EstadoVinculo): string {
  return ESTADO_VINCULO[estado].label;
}

/** Chip con el estado de un vínculo comercial. */
export function EstadoVinculoChip({ estado }: { estado: EstadoVinculo }) {
  const { label, color } = ESTADO_VINCULO[estado];
  return (
    <Chip size="sm" variant="flat" color={color}>
      {label}
    </Chip>
  );
}

/** Chip con el estado calculado de una invitación. */
export function EstadoInvitacionChip({ estado }: { estado: EstadoInvitacion }) {
  const { label, color } = ESTADO_INVITACION[estado];
  return (
    <Chip size="sm" variant="flat" color={color}>
      {label}
    </Chip>
  );
}
