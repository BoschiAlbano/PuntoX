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
  /** Aviso a las tiendas la víspera de la visita (SPEC-CALLE-002 D11). */
  avisarVisita: boolean;
  onAvisarVisita: (avisar: boolean) => void;
}

export function SeccionPreventaPerfil({ activo, guardado, onChange, avisarVisita, onAvisarVisita }: Props) {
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
            Repartidor, para que se los asignes a tus empleados. Quien tenga solo el rol Preventista
            entra directo a Calle, la pantalla para el teléfono: su ruta, sus clientes, las visitas y
            los pedidos.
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
      {activo && (
        <div className="mt-5 flex items-start justify-between gap-4 border-t border-slate-100 pt-5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-700">Avisar a los clientes la víspera de la visita</p>
            <p className="text-xs text-slate-500">
              A las 8:00 del día anterior, los clientes que usan PuntoX reciben una novedad: &quot;Mañana te
              visita Juan&quot;. Quien no quiera recibirlas las puede silenciar.
            </p>
          </div>
          <Switch
            isSelected={avisarVisita}
            onValueChange={onAvisarVisita}
            aria-label="Avisar a los clientes la víspera de la visita"
          />
        </div>
      )}
    </SectionPanel>
  );
}
