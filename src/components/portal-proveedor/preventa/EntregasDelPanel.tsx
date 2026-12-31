"use client";

/**
 * Lo de la entrega en el momento en el panel (SPEC-CALLE-002 D13, D17): mercadería en la calle,
 * faltantes del período, lo entregado sin facturar y las facturas por llevar.
 */
import Link from "next/link";
import { formatearFechaCorta } from "@/components/portal-proveedor/reparto/tipos";
import { useCurrency } from "@/hooks/useCurrency";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import type { PanelPreventa } from "./tipos";

type Cargas = PanelPreventa["cargas"];

const CARGAS = "/portal-proveedor/preventa/cargas";
const linkCls = "font-semibold text-[#0066FF] hover:underline";
/** Las fechas llegan como texto. */
const dia = (fecha: Date | null) => (fecha ? formatearFechaCorta(fechaArgentina(new Date(fecha))) : "");

function Pedidos({ titulo, lista }: { titulo: string; lista: Cargas["sinFacturar"] }) {
  const moneda = useCurrency();
  if (lista.total === 0) return null;
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-bold text-slate-700">
        {titulo} <span className="font-medium text-slate-500">({lista.total})</span>
      </h3>
      <ul className="mt-1 max-h-72 divide-y divide-slate-100 overflow-y-auto">
        {lista.data.map((p) => (
          <li key={p.id} className="flex items-start justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <p className="break-words font-semibold text-slate-700">
                <Link href={`/portal-proveedor/pedidos/${p.id}`} className={linkCls}>
                  {p.numeroTexto}
                </Link>{" "}
                {p.cliente}
              </p>
              <p className="text-xs text-slate-500">
                {p.preventista} · {dia(p.fecha)}
              </p>
            </div>
            <p className="shrink-0 font-bold text-slate-800">{formatCurrency(p.total, moneda)}</p>
          </li>
        ))}
      </ul>
      {lista.total > lista.data.length && (
        <p className="mt-1 text-xs text-slate-500">Se muestran los primeros {lista.data.length}.</p>
      )}
    </div>
  );
}

export function EntregasDelPanel({ cargas }: { cargas: Cargas }) {
  const moneda = useCurrency();
  const { abiertas, faltantes, sinFacturar, papeles } = cargas;
  if (abiertas.length + faltantes.total + sinFacturar.total + papeles.total === 0) return null;
  return (
    <section
      aria-label="Entregas en el momento"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-slate-800">Entregas en el momento</h2>
        <Link href={CARGAS} className={`text-sm ${linkCls}`}>
          Ver las cargas
        </Link>
      </div>
      <div className="mt-3 grid items-start gap-5 lg:grid-cols-2">
        {abiertas.length > 0 && (
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-700">Mercadería en la calle</h3>
            <ul className="mt-1 divide-y divide-slate-100">
              {abiertas.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-slate-700">{c.preventista}</p>
                    <p className="text-xs text-slate-500">
                      Carga N.º {c.numero} · Salió el {dia(c.fechaSalida)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-bold text-slate-800">Le quedan {textoCantidad(c.queda)}</p>
                    <p className="text-xs text-slate-500">
                      Entregó {textoCantidad(c.entregado)} de {textoCantidad(c.salio)}
                    </p>
                    {c.vendido > 0 && (
                      <p className="text-xs font-semibold text-slate-700">
                        Vendió {formatCurrency(c.vendido, moneda)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {faltantes.total > 0 && (
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-700">
              Faltantes del período{" "}
              <span className="font-bold text-rose-600">{formatCurrency(faltantes.costo, moneda)} al costo</span>
            </h3>
            <ul className="mt-1 max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {faltantes.data.map((f, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-slate-700">
                      {textoCantidad(f.cantidad)} de {f.descripcion}
                    </p>
                    <p className="text-xs text-slate-500">
                      {f.preventista} · Carga N.º {f.cargaNumero}
                    </p>
                  </div>
                  <p className="shrink-0 font-bold text-slate-800">{formatCurrency(f.costo, moneda)}</p>
                </li>
              ))}
            </ul>
            {faltantes.total > faltantes.data.length && (
              <p className="mt-1 text-xs text-slate-500">Se muestran los primeros {faltantes.data.length}.</p>
            )}
          </div>
        )}
        <Pedidos titulo="Entregados sin facturar" lista={sinFacturar} />
        <Pedidos titulo="Sin llevarle los papeles" lista={papeles} />
      </div>
    </section>
  );
}
