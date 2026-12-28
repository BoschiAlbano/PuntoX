/**
 * "Avisar a mis clientes" de un cambio programado (SPEC-PREC-001: D10, C3 a C6). Solo se muestra a
 * quien puede avisar: el servidor manda `aviso` en la vista previa.
 */
import { Button, Checkbox } from "@heroui/react";
import { Users } from "lucide-react";
import {
  SelectorAudiencia,
  type RefsPorAudiencia,
} from "@/components/portal-proveedor/comunicados/SelectorAudiencia";
import {
  MOTIVO_SIN_TIENDAS,
  plural,
  type AudienciaConRefs,
  type AudienciaManual,
  type Ref,
} from "@/components/portal-proveedor/comunicados/tipos";
import { useAlcance } from "@/components/portal-proveedor/comunicados/useComunicados";
import type { VistaPreviaAviso } from "@/lib/precios/aviso";

interface Props {
  aviso: VistaPreviaAviso;
  avisar: boolean;
  onAvisar: (v: boolean) => void;
  audiencia: AudienciaManual;
  refs: RefsPorAudiencia;
  /** Las refs de la audiencia elegida. */
  refIds: number[];
  audienciaCompleta: boolean;
  onAudiencia: (a: AudienciaManual) => void;
  onRefs: (a: AudienciaConRefs, refs: Ref[]) => void;
  error?: string;
  isDisabled: boolean;
}

export function AvisoClientes({
  aviso,
  avisar,
  onAvisar,
  audiencia,
  refs,
  refIds,
  audienciaCompleta,
  onAudiencia,
  onRefs,
  error,
  isDisabled,
}: Props) {
  const { audienciaSugerida: sugerida } = aviso;
  // La vista previa ya trae la cuenta de la sugerida
  const esSugerida =
    audiencia === sugerida.audiencia &&
    refIds.length === sugerida.audienciaRefIds.length &&
    refIds.every((id) => sugerida.audienciaRefIds.includes(id));
  const alcance = useAlcance(
    { tipo: "CAMBIO_PRECIO", audiencia, refIds },
    avisar && audienciaCompleta && !esSugerida,
  );
  const tiendas = esSugerida ? aviso.tiendas : alcance.data?.tiendas;
  const sinPublicados = aviso.articulosPublicados === 0;

  return (
    <section aria-label="Aviso a los clientes" className="flex flex-col gap-3">
      <Checkbox isSelected={avisar} onValueChange={onAvisar} isDisabled={isDisabled || sinPublicados}>
        Avisar a mis clientes
      </Checkbox>
      {sinPublicados && (
        <p className="text-xs text-slate-500">
          No se puede avisar: ninguno de los artículos que cambian de precio está publicado.
        </p>
      )}
      {avisar && (
        <>
          <SelectorAudiencia
            audiencia={audiencia}
            refs={refs}
            onAudiencia={onAudiencia}
            onRefs={onRefs}
            isDisabled={isDisabled}
          />
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div
            aria-live="polite"
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
          >
            <Users size={18} className="mt-0.5 shrink-0 text-[#67afc3]" aria-hidden />
            <div className="min-w-0">
              {!audienciaCompleta ? (
                <p>Elegí al menos una opción para ver a cuántas tiendas llega.</p>
              ) : !esSugerida && alcance.isFetching ? (
                <p>Calculando a cuántas tiendas llega…</p>
              ) : tiendas === undefined || (!esSugerida && alcance.isError) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert">
                    {alcance.error?.message ?? "No pudimos calcular a cuántas tiendas llega"}.
                  </p>
                  <Button size="sm" variant="flat" onPress={() => void alcance.refetch()}>
                    Reintentar
                  </Button>
                </div>
              ) : tiendas === 0 ? (
                <>
                  <p className="font-bold text-amber-700">El aviso no le llega a ninguna tienda</p>
                  <p>{MOTIVO_SIN_TIENDAS[audiencia]} El cambio se programa igual.</p>
                </>
              ) : (
                <p>
                  <strong>Le llega a {plural(tiendas, "tienda", "tiendas")}</strong>. Lo reciben solo
                  quienes te siguen.
                </p>
              )}
              <p className="text-slate-500">
                Sale apenas confirmes y cuenta para tu límite diario de comunicados.
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
