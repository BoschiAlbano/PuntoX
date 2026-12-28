import { Chip } from "@heroui/react";
import type { CambioDelHistorial } from "@/lib/precios/cambios";
import { estadoVisible } from "./textos";

const COLOR = { PROGRAMADO: "primary", APLICADO: "success", CANCELADO: "default" } as const;

export function EstadoChip({ cambio }: { cambio: CambioDelHistorial }) {
  return (
    <Chip size="sm" variant="flat" color={cambio.enCurso ? "warning" : COLOR[cambio.estado]}>
      {estadoVisible(cambio)}
    </Chip>
  );
}
