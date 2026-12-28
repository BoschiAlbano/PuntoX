import { Chip } from "@heroui/react";
import { DIAS_SEMANA } from "./tipos";

/** Días de la semana como chips: "Lun", "Mar"… */
export function ChipsDias({ dias }: { dias: number[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {DIAS_SEMANA.filter((d) => dias.includes(d.valor)).map((d) => (
        <Chip key={d.valor} size="sm" variant="flat" color="primary" title={d.largo}>
          {d.corto}
        </Chip>
      ))}
    </div>
  );
}
