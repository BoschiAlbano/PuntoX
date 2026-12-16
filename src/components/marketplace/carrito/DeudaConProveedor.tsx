/**
 * Lo que debe la tienda con ese proveedor, "Según {proveedor}" (SPEC-PROV-005, D13,
 * `TIENDA-6`): es la cuenta del proveedor y puede no coincidir con la que la tienda lleva.
 */
import type { CarritoValidadoDto } from "@/hooks/useMarketplace";
import { formatearPesos } from "@/lib/pedidos/numero";

export function DeudaConProveedor({ deuda }: { deuda: CarritoValidadoDto["deuda"] }) {
  const sinDeuda = deuda.saldo === 0 && deuda.vencido === 0 && deuda.aCuentaDePedidos === 0;

  return (
    <section
      aria-label="Lo que debés a este proveedor"
      className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm"
    >
      <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
        {deuda.etiqueta}
      </h4>
      {sinDeuda ? (
        <p className="mt-1 text-slate-600">No tenés deuda con este proveedor.</p>
      ) : (
        <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
          <dt className="text-slate-600">Saldo</dt>
          <dd className="text-right font-bold text-slate-800">{formatearPesos(deuda.saldo)}</dd>
          {deuda.vencido > 0 && (
            <>
              <dt className="font-bold text-rose-700">
                Vencido
                {deuda.diasAtraso > 0 &&
                  ` (hace ${deuda.diasAtraso} ${deuda.diasAtraso === 1 ? "día" : "días"})`}
              </dt>
              <dd className="text-right font-bold text-rose-700">{formatearPesos(deuda.vencido)}</dd>
            </>
          )}
          {deuda.aCuentaDePedidos > 0 && (
            <>
              <dt className="text-slate-600">A cuenta de pedidos sin facturar</dt>
              <dd className="text-right font-bold text-slate-800">
                {formatearPesos(deuda.aCuentaDePedidos)}
              </dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
