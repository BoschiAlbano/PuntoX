"use client";

/** Lo que cobró y gastó cada persona de la calle, y lo que le falta rendir (SPEC-CALLE-003 D13). */
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import type { PanelPreventa } from "./tipos";

export function PlataEnLaCalle({ personas }: { personas: PanelPreventa["calle"] }) {
  const moneda = useCurrency();
  const plata = (n: number) => formatCurrency(n, moneda);
  if (personas.length === 0) return null;
  const conPlata = personas.filter((p) => p.sinRendir !== 0 && p.sinRendirDesde);
  return (
    <section
      aria-label="Cobros en la calle"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <h2 className="font-bold text-slate-800">Cobros en la calle</h2>
      {conPlata.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {conPlata.map((p) => (
            <li key={p.id}>
              {p.nombre}: <strong>{plata(p.sinRendir)}</strong> sin rendir desde el{" "}
              {/* La fecha llega como texto */}
              {formatearDia(fechaArgentina(new Date(p.sinRendirDesde!)))}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-xs text-slate-500">
              <th className="py-2 pr-3 font-medium">Persona</th>
              <th className="px-3 py-2 text-right font-medium">Entregas</th>
              <th className="px-3 py-2 text-right font-medium">Efectivo</th>
              <th className="px-3 py-2 text-right font-medium">Cheques</th>
              <th className="px-3 py-2 text-right font-medium">Transferencias</th>
              <th className="px-3 py-2 text-right font-medium">Gastos</th>
              <th className="py-2 pl-3 text-right font-medium">Diferencias del mes</th>
            </tr>
          </thead>
          <tbody>
            {personas.map((p) => (
              <tr key={p.id} className="border-b border-slate-50 text-right tabular-nums text-slate-700">
                <td className="py-2 pr-3 text-left font-semibold text-slate-800">{p.nombre}</td>
                <td className="px-3 py-2">{p.paradas}</td>
                <td className="px-3 py-2">{plata(p.cobrado.efectivo)}</td>
                <td className="px-3 py-2">{plata(p.cobrado.cheque)}</td>
                <td className="px-3 py-2">{plata(p.cobrado.transferencia)}</td>
                <td className="px-3 py-2">{plata(p.gastado)}</td>
                <td className={`py-2 pl-3 font-bold ${p.diferenciaDelMes < 0 ? "text-rose-600" : ""}`}>
                  {plata(p.diferenciaDelMes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
