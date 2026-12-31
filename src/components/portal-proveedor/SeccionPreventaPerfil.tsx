"use client";

/** Bloque "Preventa" del perfil comercial: prende o apaga el módulo (SPEC-CALLE-001 D1, §5.4). */
import { Switch } from "@heroui/react";
import { Route } from "lucide-react";
import { SectionPanel } from "@/components/configuracion/SectionPanel";

/** Lo que se elige con el módulo prendido. */
export interface OpcionesPreventa {
  /** Aviso a las tiendas la víspera de la visita (SPEC-CALLE-002 D11). */
  avisarVisita: boolean;
  /** Foto o firma obligatoria al entregar (SPEC-CALLE-003 D6). */
  pedirComprobanteEntrega: boolean;
  /** Los preventistas cobran en sus visitas (SPEC-CALLE-003 D7). */
  preventistaCobra: boolean;
  /** Llevan mercadería y la entregan en la visita (SPEC-CALLE-002 D9). */
  entregaEnCalle: boolean;
  /** Venden lo que llevan en el vehículo (SPEC-CALLE-004 D1). */
  autoventa: boolean;
}

const OPCIONES: { clave: keyof OpcionesPreventa; titulo: string; detalle: string }[] = [
  {
    clave: "avisarVisita",
    titulo: "Avisar a los clientes la víspera de la visita",
    detalle:
      'A las 8:00 del día anterior, los clientes que usan PuntoX reciben una novedad: "Mañana te visita Juan". Quien no quiera recibirlas las puede silenciar.',
  },
  {
    clave: "preventistaCobra",
    titulo: "Los preventistas pueden cobrar",
    detalle:
      "Cobran en la visita y rinden la plata en la caja del depósito. Los repartidores cobran siempre.",
  },
  {
    clave: "entregaEnCalle",
    titulo: "Los preventistas pueden entregar en el momento",
    detalle:
      "Salen con mercadería, que se registra en Preventa › Cargas, y la entregan en la visita con un remito. La factura la hace después la caja. No se puede apagar con cargas en la calle.",
  },
  {
    clave: "autoventa",
    titulo: "Se puede vender desde el vehículo (autoventa)",
    detalle:
      "Quien tenga el permiso Calle: autoventa vende lo que lleva en su carga a cualquier cliente, o a uno nuevo. La factura la hace después la caja. No se puede apagar con cargas en la calle.",
  },
  {
    clave: "pedirComprobanteEntrega",
    titulo: "Pedir foto o firma al entregar",
    detalle: "El repartidor no puede marcar una entrega desde el teléfono sin una de las dos.",
  },
];

interface Props {
  /** Lo que se ve: el borrador o, sin tocar, lo guardado. */
  activo: boolean;
  guardado: boolean;
  onChange: (activo: boolean) => void;
  opciones: OpcionesPreventa;
  onOpcion: (cambio: Partial<OpcionesPreventa>) => void;
}

export function SeccionPreventaPerfil({ activo, guardado, onChange, opciones, onOpcion }: Props) {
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
      {activo &&
        OPCIONES.map(({ clave, titulo, detalle }) => (
          <div
            key={clave}
            className="mt-5 flex items-start justify-between gap-4 border-t border-slate-100 pt-5"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-700">{titulo}</p>
              <p className="text-xs text-slate-500">{detalle}</p>
            </div>
            <Switch
              isSelected={opciones[clave]}
              onValueChange={(valor) => onOpcion({ [clave]: valor })}
              aria-label={titulo}
            />
          </div>
        ))}
    </SectionPanel>
  );
}
