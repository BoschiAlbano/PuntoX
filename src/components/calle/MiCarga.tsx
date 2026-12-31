"use client";

/** "Mi carga": lo que salió, lo entregado y lo que le queda (SPEC-CALLE-002 D16). */
import { formatearFechaHora } from "@/components/marketplace/presentacion";
import { textoCantidad } from "@/lib/stock/cantidad";
import { useCargaPropia } from "./api";
import { Encabezado, EstadoCalle, TARJETA } from "./Piezas";

export function MiCarga() {
  const consulta = useCargaPropia();
  const carga = consulta.data?.carga;
  return (
    <>
      <Encabezado
        titulo="Mi carga"
        detalle={carga && `N.º ${carga.numero} · salió el ${formatearFechaHora(carga.fechaSalida)}`}
        volver={{ href: "/calle/mas", etiqueta: "Volver a Más" }}
      />
      <EstadoCalle consulta={consulta}>
        {!carga ? (
          <div className={`${TARJETA} text-center`}>
            <h2 className="font-bold text-slate-900">No tenés mercadería cargada</h2>
            <p className="mt-1 text-slate-600">
              {consulta.data?.entregaEnCalle || consulta.data?.autoventa
                ? "La oficina registra lo que te llevás antes de salir."
                : "En este comercio los preventistas no entregan en el momento."}
            </p>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-2" aria-label="Lo que llevás">
              {carga.renglones.map((r) => (
                <li key={r.articuloId} className={`${TARJETA} flex items-center gap-3`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold wrap-anywhere text-slate-900">{r.descripcion}</span>
                    <span className="block text-sm text-slate-600">
                      Salieron {textoCantidad(r.salio)} · entregaste {textoCantidad(r.entregado)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs text-slate-600">Te quedan</span>
                    <strong className={`text-xl ${r.queda > 0 ? "text-slate-900" : "text-slate-500"}`}>
                      {textoCantidad(r.queda)}
                    </strong>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-slate-600">
              Al volver, la oficina cuenta lo que queda. Si algo no coincide, avisales antes.
            </p>
          </>
        )}
      </EstadoCalle>
    </>
  );
}
