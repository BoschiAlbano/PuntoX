/**
 * Lo que responde el servidor antes de confirmar (SPEC-PREC-001 PD7): cuántos artículos cambian,
 * cuántos se omiten y cuáles ya tienen otro cambio programado (D8, C1).
 */
import { Button } from "@heroui/react";
import { TriangleAlert } from "lucide-react";
import { plural } from "@/components/portal-proveedor/comunicados/tipos";
import type { Superposiciones, VistaPreviaCambio } from "@/lib/precios/cambios";

const CAMBIOS_A_LA_VISTA = 4;

/** "AAAA-MM-DD" como "05/12". */
const diaMes = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;

function AvisoSuperposiciones({
  superposiciones: { articulos, cambios },
  programar,
}: {
  superposiciones: Superposiciones;
  programar: boolean;
}) {
  if (articulos === 0) return null;
  const fechas = new Set(cambios.map((c) => c.fecha));
  const unaFecha = fechas.size === 1;
  const quienes = `${plural(articulos, "artículo", "artículos")} ${programar ? "ya " : ""}${articulos === 1 ? "tiene" : "tienen"}`;
  const que = unaFecha ? `un cambio programado para el ${diaMes(cambios[0].fecha)}` : "cambios programados";
  const despues = programar
    ? ""
    : `, que después ${unaFecha ? "va" : "van"} a reemplazar este precio`;
  const resto = cambios.length - CAMBIOS_A_LA_VISTA;

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p>
          {quienes} {que}
          {despues}
          {unaFecha ? "." : ":"}
        </p>
        {!unaFecha && (
          <ul className="mt-1 list-disc pl-5">
            {cambios.slice(0, CAMBIOS_A_LA_VISTA).map((c) => (
              <li key={c.id}>
                {diaMes(c.fecha)}: {plural(c.articulos, "artículo", "artículos")}
              </li>
            ))}
            {resto > 0 && <li>y {resto} más</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

interface Props {
  /** Sin datos ni error, está calculando. */
  data?: VistaPreviaCambio;
  error: Error | null;
  onReintentar: () => void;
  /** Artículos elegidos. */
  total: number;
  programar: boolean;
}

export function ResumenVistaPrevia({ data, error, onReintentar, total, programar }: Props) {
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <p role="alert">
          No pudimos revisar el cambio: {error.message.replace(/\.$/, "")}. Podés seguir igual.
        </p>
        <Button size="sm" variant="flat" onPress={onReintentar}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <p role="status" className="text-sm text-slate-500">
        Revisando los artículos…
      </p>
    );
  }

  const iguales = total - data.articulos - data.omitidos;
  return (
    <>
      <div className="text-sm text-slate-600">
        <p>
          <strong className="text-[#0F2233]">
            {data.articulos === 0
              ? "No cambia ningún precio"
              : `${plural(data.articulos, "artículo cambia", "artículos cambian")} de precio`}
          </strong>
          {data.omitidos > 0 && ` · ${plural(data.omitidos, "se omite", "se omiten")}`}
          {iguales > 0 && ` · ${plural(iguales, "queda igual", "quedan iguales")}`}
        </p>
        {data.omitidos > 0 && (
          <p className="text-xs text-slate-500">
            Se omiten los que no tienen un costo o un precio para calcular
            {programar && ", y los dados de baja"}.
          </p>
        )}
      </div>
      <AvisoSuperposiciones superposiciones={data.superposiciones} programar={programar} />
    </>
  );
}
