"use client";

/** Bloque "Preventa" del perfil comercial: prende o apaga el módulo (SPEC-CALLE-001 D1, §5.4). */
import { Switch } from "@heroui/react";
import { Route } from "lucide-react";
import { SectionPanel } from "@/components/configuracion/SectionPanel";

interface Props {
  /** Lo que se ve: el borrador o, sin tocar, lo guardado. */
  activo: boolean;
  guardado: boolean;
  onChange: (activo: boolean) => void;
}

export function SeccionPreventaPerfil({ activo, guardado, onChange }: Props) {
  return (
    <SectionPanel
      id="preventa"
      title="Preventa"
      description="Para distribuidoras con preventistas que visitan a sus clientes. Está incluido en tu plan."
      summary=""
      icon={<Route size={18} strokeWidth={2.5} />}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-700">Usar el módulo de preventa</p>
          <p className="text-xs text-slate-500">
            Suma el menú Preventa (zonas, cartera, ruta del día y panel) y crea los roles Preventista y
            Repartidor, para que se los asignes a tus empleados. Por ahora, un empleado que tenga solo
            esos roles ve únicamente el inicio: la pantalla para trabajar en la calle llega más
            adelante.
          </p>
          {guardado && !activo && (
            <p role="status" className="mt-1 text-xs font-medium text-amber-700">
              Al guardar se oculta el menú Preventa. Las zonas, la cartera y los roles se conservan.
            </p>
          )}
        </div>
        <Switch
          isSelected={activo}
          onValueChange={onChange}
          aria-label="Usar el módulo de preventa"
        />
      </div>
    </SectionPanel>
  );
}
