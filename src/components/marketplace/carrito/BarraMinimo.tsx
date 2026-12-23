/**
 * Barra hacia el monto mínimo del proveedor (SPEC-PROV-005, D5, §5.4): "Te faltan $12.400
 * para el mínimo de $100.000". El mínimo se compara con el total con IVA y sin percepciones.
 */
import { formatearPesos } from "@/lib/pedidos/numero";

interface Props {
  total: number;
  montoMinimo: number;
  faltante: number;
}

export function BarraMinimo({ total, montoMinimo, faltante }: Props) {
  // Sin mínimo no hay nada que mostrar
  if (montoMinimo <= 0) return null;
  const llega = faltante <= 0;
  const porcentaje = llega ? 100 : Math.min(Math.max((total / montoMinimo) * 100, 0), 100);

  return (
    <div data-testid="barra-minimo" className="flex flex-col gap-1.5">
      <div
        role="progressbar"
        aria-label="Avance hacia el monto mínimo"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(porcentaje)}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className={`h-full rounded-full transition-all ${llega ? "bg-emerald-500" : "bg-[#FF6100]"}`}
          style={{ width: `${porcentaje}%` }}
        />
      </div>
      <p className={`text-xs font-bold ${llega ? "text-emerald-600" : "text-amber-700"}`}>
        {llega
          ? `Llegaste al mínimo de ${formatearPesos(montoMinimo)}`
          : `Te faltan ${formatearPesos(faltante)} para el mínimo de ${formatearPesos(montoMinimo)}`}
      </p>
    </div>
  );
}
