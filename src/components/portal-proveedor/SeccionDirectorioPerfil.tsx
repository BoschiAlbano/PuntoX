"use client";

/**
 * Sección "Directorio y verificación" del perfil comercial (SPEC-PROV-011, F1–F6, D2):
 * estado de la verificación con su observación, lo que falta para pedirla, el botón
 * "Pedir verificación", el interruptor "Aparecer en el directorio" y el selector de
 * precios públicos. Es controlada: el formulario del perfil guarda el borrador.
 */
import { Button, Chip, Select, SelectItem, Switch } from "@heroui/react";
import { BadgeCheck } from "lucide-react";
import { SectionPanel } from "@/components/configuracion/SectionPanel";
import type { PerfilProveedorDto } from "./usePerfilProveedor";

/** Lo que se tocó de la sección; lo que no está, se muestra como está guardado. */
export interface BorradorDirectorio {
  mostrarEnDirectorio?: boolean;
  preciosPublicos?: "OCULTOS" | "LISTA_POR_DEFECTO";
}

export type Faltante = { codigo: string; texto: string };

const labelCls = "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-0.5";

const ESTADOS = {
  SIN_SOLICITAR: { texto: "Sin solicitar", color: "default" },
  PENDIENTE: { texto: "Pendiente de revisión", color: "warning" },
  VERIFICADO: { texto: "Verificado", color: "success" },
  RECHAZADO: { texto: "Rechazado", color: "danger" },
} as const;

const PRECIOS = [
  { clave: "OCULTOS", texto: "Ocultos: solo ven precios tus clientes" },
  { clave: "LISTA_POR_DEFECTO", texto: "Mostrar la lista de precios por defecto" },
] as const;

/** Solo lo que cambió respecto de lo guardado, listo para el PATCH del perfil. */
export function cambiosDeDirectorio(
  perfil: PerfilProveedorDto,
  borrador: BorradorDirectorio,
): BorradorDirectorio {
  const cambios: BorradorDirectorio = {};
  if (
    borrador.mostrarEnDirectorio !== undefined &&
    borrador.mostrarEnDirectorio !== perfil.mostrarEnDirectorio
  ) {
    cambios.mostrarEnDirectorio = borrador.mostrarEnDirectorio;
  }
  if (borrador.preciosPublicos !== undefined && borrador.preciosPublicos !== perfil.preciosPublicos) {
    cambios.preciosPublicos = borrador.preciosPublicos;
  }
  return cambios;
}

interface Props {
  perfil: PerfilProveedorDto;
  faltantes: Faltante[];
  borrador: BorradorDirectorio;
  onChange: (cambio: BorradorDirectorio) => void;
  /** Hay cambios sin guardar en el perfil: se guardan antes de pedir la verificación. */
  hayCambiosSinGuardar: boolean;
  onPedirVerificacion: () => void;
  pidiendo: boolean;
}

export function SeccionDirectorioPerfil({
  perfil,
  faltantes,
  borrador,
  onChange,
  hayCambiosSinGuardar,
  onPedirVerificacion,
  pidiendo,
}: Props) {
  const estado = ESTADOS[perfil.estadoVerificacion] ?? ESTADOS.SIN_SOLICITAR;
  const mostrar = borrador.mostrarEnDirectorio ?? perfil.mostrarEnDirectorio ?? false;
  const precios = borrador.preciosPublicos ?? perfil.preciosPublicos ?? "OCULTOS";
  // Solo se puede pedir sin solicitud previa o tras un rechazo
  const puedePedir =
    perfil.estadoVerificacion === "SIN_SOLICITAR" || perfil.estadoVerificacion === "RECHAZADO";
  const bloqueado = faltantes.length > 0 || hayCambiosSinGuardar;

  return (
    <SectionPanel
      id="directorio-verificacion"
      title="Directorio y verificación"
      description="Cómo te encuentran las tiendas que todavía no son tus clientes."
      summary=""
      icon={<BadgeCheck size={18} strokeWidth={2.5} />}
    >
      <div className="flex flex-col gap-2">
        <p className={labelCls}>Estado de la verificación</p>
        <div className="flex items-center gap-2">
          <Chip size="sm" variant="flat" color={estado.color}>
            {estado.texto}
          </Chip>
        </div>
        {perfil.observacionVerificacion && (
          <p className="text-sm text-slate-600 break-words">
            Observación: {perfil.observacionVerificacion}
          </p>
        )}
      </div>

      {puedePedir && faltantes.length > 0 && (
        <div>
          <p className={labelCls}>Falta para pedir la verificación</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
            {faltantes.map((f) => (
              <li key={f.codigo}>Falta: {f.texto}</li>
            ))}
          </ul>
        </div>
      )}

      {puedePedir && (
        <div className="flex flex-col items-start gap-1">
          <Button
            size="sm"
            variant="flat"
            color="primary"
            onPress={onPedirVerificacion}
            isLoading={pidiendo}
            isDisabled={bloqueado}
          >
            Pedir verificación
          </Button>
          {hayCambiosSinGuardar && (
            <p data-testid="aviso-cambios-sin-guardar" role="status" className="text-xs text-amber-700">
              Guardá primero los cambios del perfil para poder pedir la verificación.
            </p>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-700">Aparecer en el directorio</p>
          <p className="text-xs text-slate-500">
            Solo se ve en el directorio si tu comercio está verificado. Si perdés la
            verificación, queda oculto y, al recuperarla, vuelve a aparecer solo.
          </p>
        </div>
        <Switch
          aria-label="Aparecer en el directorio"
          isSelected={mostrar}
          onValueChange={(v) => onChange({ mostrarEnDirectorio: v })}
        />
      </div>

      <Select
        label="Precios públicos"
        labelPlacement="outside"
        description="Qué precios ve quien explora el directorio sin ser tu cliente. Aplica solo a comercios verificados."
        variant="bordered"
        selectedKeys={[precios]}
        disallowEmptySelection
        onSelectionChange={(keys) => {
          const clave = [...keys][0];
          if (clave === "OCULTOS" || clave === "LISTA_POR_DEFECTO") {
            onChange({ preciosPublicos: clave });
          }
        }}
        classNames={{
          label: labelCls,
          trigger:
            "h-11 border-slate-200 bg-slate-50/50 hover:border-[#0066ff]/60 data-[focus=true]:border-[#0066ff] rounded-xl",
        }}
      >
        {PRECIOS.map((p) => (
          <SelectItem key={p.clave}>{p.texto}</SelectItem>
        ))}
      </Select>
    </SectionPanel>
  );
}
