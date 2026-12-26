"use client";

import { Chip } from "@heroui/react";
import { BadgeCheck } from "lucide-react";

export const ALCANCE_VERIFICACION =
  "PuntoX verificó los datos de este comercio. No es una garantía comercial ni financiera.";

/** Insignia del proveedor con `EstadoVerificacion` en `VERIFICADO` (SPEC-PROV-011 1.4.0). */
export function InsigniaVerificado({ className }: { className?: string }) {
  return (
    <span className={`inline-flex w-fit ${className ?? ""}`} title={ALCANCE_VERIFICACION}>
      <Chip
        size="sm"
        variant="flat"
        color="primary"
        startContent={<BadgeCheck size={12} aria-hidden />}
      >
        Proveedor verificado
      </Chip>
    </span>
  );
}
