"use client";

/** Lo que hizo cada preventista en la calle (SPEC-CALLE-002 D13, PQ5). */
import { TEXTO_MOTIVO } from "@/components/calle/textos";
import { formatearFechaCorta } from "@/components/portal-proveedor/reparto/tipos";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import type { PanelPreventa } from "./tipos";

type Actividad = PanelPreventa["actividad"];

/** En el celular la fila es una tarjeta y cada celda muestra su título; `role` conserva la tabla. */
const CELDA =
  "max-sm:before:block max-sm:before:text-xs max-sm:before:text-slate-500 max-sm:before:content-[attr(data-titulo)]";

/** "Tiene stock 3, por el precio 1": primero el que más se repite. */
function textoMotivos(motivos: Actividad["preventistas"][number]["motivos"]): string {
  return (Object.entries(motivos) as [keyof typeof TEXTO_MOTIVO, number][])
    .sort((a, b) => b[1] - a[1])
    .map(([motivo, cantidad]) => `${TEXTO_MOTIVO[motivo].toLowerCase()} ${cantidad}`)
    .join(", ");
}

export function ActividadPreventistas({
  actividad,
  periodo,
  hoy,
}: {
  actividad: Actividad;
  /** "Esta semana"; si es un solo día se muestra la fecha */
  periodo: string;
  hoy: string;
}) {
  const moneda = useCurrency();
  const { dia } = actividad;
  // Sin autoventas en el período, la columna no aporta nada
  const conAutoventas = actividad.preventistas.some(
    ({ autoventas: a }) => a.contado.cantidad + a.ctaCte.cantidad > 0,
  );
  const cuando = dia === null ? periodo.toLowerCase() : dia === hoy ? "hoy" : `el ${formatearFechaCorta(dia)}`;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="en-la-calle">
      <h2 id="en-la-calle" className="font-bold text-slate-800">
        En la calle, {cuando}
      </h2>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table role="table" className="w-full text-left text-sm max-sm:block sm:min-w-[44rem]">
          <thead role="rowgroup" className="max-sm:sr-only bg-slate-50 text-xs text-slate-600">
            <tr role="row" className="[&>th]:px-4 [&>th]:py-2 [&>th]:font-semibold">
              <th role="columnheader" scope="col">Preventista</th>
              {dia !== null && <th role="columnheader" scope="col">De su ruta</th>}
              <th role="columnheader" scope="col">Visitas</th>
              <th role="columnheader" scope="col">Con pedido</th>
              <th role="columnheader" scope="col">Sin pedido</th>
              <th role="columnheader" scope="col">Cerrado o no atendió</th>
              <th role="columnheader" scope="col">Lejos</th>
              <th role="columnheader" scope="col">Pedidos tomados</th>
              {conAutoventas && <th role="columnheader" scope="col">Autoventas</th>}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-sm:block divide-y divide-slate-100 text-slate-700">
            {actividad.preventistas.map((p) => (
              <tr
                key={p.id}
                role="row"
                className="align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-3 max-sm:p-4 sm:[&>*]:px-4 sm:[&>*]:py-2.5"
              >
                <th role="rowheader" scope="row" className="max-sm:col-span-2 font-semibold text-slate-800">
                  {p.nombre}
                </th>
                {dia !== null && (
                  <td role="cell" data-titulo="De su ruta" className={CELDA}>
                    {p.visitados} de {p.previstos}
                  </td>
                )}
                <td role="cell" data-titulo="Visitas" className={CELDA}>{p.visitas}</td>
                <td role="cell" data-titulo="Con pedido" className={CELDA}>{p.resultados.CON_PEDIDO}</td>
                <td role="cell" data-titulo="Sin pedido" className={CELDA}>
                  {p.resultados.SIN_PEDIDO}
                  {p.resultados.SIN_PEDIDO > 0 && (
                    <span className="block text-xs text-slate-500">{textoMotivos(p.motivos)}</span>
                  )}
                </td>
                <td role="cell" data-titulo="Cerrado o no atendió" className={CELDA}>{p.resultados.CERRADO + p.resultados.NO_ATENDIO}</td>
                <td
                  role="cell"
                  data-titulo="Lejos"
                  className={`${CELDA} ${p.lejos > 0 ? "font-semibold text-amber-700 max-sm:before:font-normal" : ""}`}
                >
                  {p.lejos}
                </td>
                <td role="cell" data-titulo="Pedidos tomados" className={CELDA}>
                  {p.pedidosTomados}
                  {p.pedidosTomados > 0 && (
                    <span className="block text-xs font-semibold text-slate-800">
                      {formatCurrency(p.montoTomado, moneda)}
                    </span>
                  )}
                </td>
                {conAutoventas && (
                  <td role="cell" data-titulo="Autoventas" className={CELDA}>
                    {p.autoventas.contado.cantidad + p.autoventas.ctaCte.cantidad}
                    {p.autoventas.contado.cantidad > 0 && (
                      <span className="block text-xs font-semibold text-slate-800">
                        Contado {formatCurrency(p.autoventas.contado.monto, moneda)}
                      </span>
                    )}
                    {p.autoventas.ctaCte.cantidad > 0 && (
                      <span className="block text-xs font-semibold text-slate-800">
                        Cuenta corriente {formatCurrency(p.autoventas.ctaCte.monto, moneda)}
                      </span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        &quot;Lejos&quot; son las visitas registradas a más de 300 m del cliente.
        {dia !== null && " \"De su ruta\" se calcula con la cartera actual."}
      </p>
    </section>
  );
}
