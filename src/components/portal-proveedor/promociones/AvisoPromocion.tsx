"use client";

/**
 * "Avisar a mis seguidores" (SPEC-PROV-013, D11): si se avisa, qué día, a cuántas tiendas les llega y
 * el cupo. El que ya salió no se toca más.
 */
import { Button, Checkbox, Input } from "@heroui/react";
import { Users } from "lucide-react";
import {
  DIAS_MAX_PROGRAMAR,
  MOTIVO_SIN_CLIENTES,
  plural,
  textoCupo,
  textoDia,
} from "@/components/portal-proveedor/comunicados/tipos";
import { useAlcance, useCupo } from "@/components/portal-proveedor/comunicados/useComunicados";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { sumarDias } from "@/lib/utils/rangoFechas";
import { textoAviso, type AudienciaPromocion, type Promocion } from "./tipos";

interface Props {
  /** El aviso guardado, si hay. */
  aviso: Promocion["aviso"];
  avisar: boolean;
  dia: string;
  hoy: string;
  /** `false`: pausada o agotada. */
  permitido: boolean;
  audiencia: AudienciaPromocion;
  refIds: number[];
  error?: string;
  isDisabled: boolean;
  onAvisar: (v: boolean) => void;
  onDia: (v: string) => void;
}

export function AvisoPromocion({ aviso, avisar, dia, hoy, permitido, audiencia, refIds, ...p }: Props) {
  const cupo = useCupo().data;
  const audienciaCompleta = audiencia === "CLIENTES" || refIds.length > 0;
  const alcance = useAlcance({ tipo: "PROMOCION", audiencia, refIds }, avisar && audienciaCompleta);
  // El aviso de una promoción les llega solo a clientes (D11), también por localidad
  const tiendas = alcance.data?.clientes;

  if (aviso?.estado === "ENVIADO" || aviso?.estado === "RETIRADO") {
    return <p className="text-sm text-slate-600">{textoAviso(aviso, hoy)}</p>;
  }

  const programado = aviso?.estado === "PROGRAMADO";
  const sinManuales = cupo !== undefined && cupo.limite <= 0;
  const motivo = !permitido
    ? "Solo se puede avisar de una promoción activa y con unidades disponibles."
    : sinManuales
      ? "Tu plan solo incluye avisos automáticos."
      : null;
  const yaEstabaEseDia = programado && aviso.fecha === dia;

  return (
    <div className="flex flex-col gap-3">
      <Checkbox
        isSelected={avisar}
        onValueChange={p.onAvisar}
        // Uno ya programado siempre se puede cancelar
        isDisabled={p.isDisabled || (motivo !== null && !avisar && !programado)}
      >
        Avisar a mis seguidores
      </Checkbox>
      {motivo && <p className="text-xs text-slate-500">{motivo}</p>}
      {!avisar && programado && (
        <p className="text-xs text-slate-500">El aviso programado no sale: queda como borrador en Comunicados.</p>
      )}
      {!avisar && aviso?.estado === "BORRADOR" && !motivo && (
        <p className="text-xs text-slate-500">El aviso quedó como borrador. Marcá la casilla y elegí el día para mandarlo.</p>
      )}
      {avisar && (
        <>
          <Input
            type="date"
            label="Día del aviso"
            labelPlacement="outside"
            value={dia}
            onValueChange={p.onDia}
            min={hoy}
            max={sumarDias(hoy, DIAS_MAX_PROGRAMAR)}
            description={
              !dia
                ? undefined
                : dia > hoy
                  ? `Sale el ${textoDia(dia)} a la mañana, desde las 8:00`
                  : yaEstabaEseDia
                    ? "Ya está programado: sale en el próximo envío de las 8:00"
                    : "Sale apenas guardes"
            }
            isInvalid={!!p.error}
            errorMessage={p.error}
            isDisabled={p.isDisabled}
            className="sm:max-w-xs"
            classNames={inputClassNames}
          />
          <div
            aria-live="polite"
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
          >
            <Users size={18} className="mt-0.5 shrink-0 text-[#67afc3]" aria-hidden />
            <div className="min-w-0">
              {!audienciaCompleta ? (
                <p>Elegí al menos una opción para ver a cuántas tiendas llega.</p>
              ) : alcance.isFetching ? (
                <p>Calculando a cuántas tiendas llega…</p>
              ) : alcance.isError || tiendas === undefined ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert">{alcance.error?.message ?? "No pudimos calcular a cuántas tiendas llega"}.</p>
                  <Button size="sm" variant="flat" onPress={() => void alcance.refetch()}>
                    Reintentar
                  </Button>
                </div>
              ) : tiendas === 0 ? (
                <>
                  <p className="font-bold text-amber-700">El aviso no le llega a ninguna tienda</p>
                  <p>{MOTIVO_SIN_CLIENTES} La promoción se aplica igual.</p>
                </>
              ) : (
                <p>
                  <strong>Le llega a {plural(tiendas, "tienda", "tiendas")}</strong>: clientes que te siguen.
                </p>
              )}
              <p className="text-slate-500">
                Cuenta para tu límite diario de comunicados.
                {cupo && dia === hoy && !yaEstabaEseDia && ` ${textoCupo(cupo)}.`}
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
