"use client";

/**
 * "Entregado en el momento" (SPEC-CALLE-002 D9, D15, D18, PQ2): lo que entrega de su carga, lo que
 * cobra y si el cliente quiere los papeles. Un error o un corte no borran lo cargado.
 */
import { useState } from "react";
import { Checkbox } from "@heroui/react";
import { armarCobro } from "@/components/portal-proveedor/entregas/cuerpoEntrega";
import type { CobroEnviado, ResultadoEntrega } from "@/components/portal-proveedor/entregas/tipos";
import { redondear2 } from "@/lib/marketplace/importes";
import { formatearPesos } from "@/lib/pedidos/numero";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { pedirCalle, type Pedido } from "./api";
import { CamposCobro, useCobro } from "./Cobro";
import { Cantidad } from "./PedidoRenglon";
import { PieEnvio } from "./PieEnvio";
import { TARJETA } from "./Piezas";
import { useEnvio } from "./useEnvio";

export interface Entregado {
  total: number;
  remitoNumero: number;
  cobro: NonNullable<ResultadoEntrega["cobro"]> | null;
}

type Entregar = NonNullable<Pedido["entregar"]>;

/** Lo pedido, o lo que le queda en la carga si es menos: dos renglones del mismo artículo se reparten. */
function sugeridas(pedido: Pedido, entregar: Entregar): Record<number, number> {
  const queda = new Map(entregar.enTuCarga.map((a) => [a.articuloId, a.queda]));
  return Object.fromEntries(
    pedido.renglones.map((r) => {
      const hay = queda.get(r.articuloId);
      if (hay === undefined) return [r.id, r.cantidad];
      const entrega = Math.min(r.cantidad, hay);
      queda.set(r.articuloId, redondearCantidad(hay - entrega));
      return [r.id, entrega];
    }),
  );
}

export function EntregarPedido({
  pedido,
  entregar,
  onHecho,
}: {
  pedido: Pedido;
  entregar: Entregar;
  onHecho: (e: Entregado) => void;
}) {
  const [cantidades, setCantidades] = useState(() => sugeridas(pedido, entregar));
  const [cobrarElegido, setCobrar] = useState<boolean | null>(null);
  const [quierePapeles, setPapeles] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entregada = (r: Pedido["renglones"][number]) => cantidades[r.id] ?? 0;
  const total = redondear2(
    pedido.renglones.reduce((s, r) => s + redondear2(entregada(r) * r.precioUnitario), 0),
  );
  const aCobrar = Math.max(redondear2(total - entregar.cobrado), 0);
  const cobro = useCobro(aCobrar);
  const obligatorio = entregar.cobroObligatorio && aCobrar > 0;
  const cobrar =
    entregar.puedeCobrar &&
    aCobrar > 0 &&
    (obligatorio || (cobrarElegido ?? pedido.condicionPago === "CONTRA_ENTREGA"));

  /** Lo que se quiere entregar de más, por artículo */
  const quedaDe = new Map(entregar.enTuCarga.map((a) => [a.articuloId, a.queda]));
  const pedida = new Map<number, number>();
  for (const r of pedido.renglones) {
    pedida.set(r.articuloId, redondearCantidad((pedida.get(r.articuloId) ?? 0) + entregada(r)));
  }
  const noAlcanza = (articuloId: number) =>
    milesimas(pedida.get(articuloId) ?? 0) > milesimas(quedaDe.get(articuloId) ?? Infinity);

  const envio = useEnvio(
    (datos: { renglones: { detalleId: number; cantidad: number }[]; cobro?: CobroEnviado; quierePapeles: boolean }, clave) =>
      pedirCalle<Entregado>(`pedidos/${pedido.id}`, {
        metodo: "PATCH",
        cuerpo: { accion: "ENTREGAR", clave, ...datos },
      }),
    onHecho,
  );

  const confirmar = () => {
    const armado = cobrar ? armarCobro(cobro.medios) : null;
    const falta =
      total === 0 && !pedido.renglones.some((r) => entregada(r) > 0)
        ? "Indicá qué entregaste"
        : armado && !armado.ok
          ? armado.error
          : obligatorio && cobro.total < aCobrar
            ? `Este pedido se paga antes de recibirlo: cobrá ${formatearPesos(aCobrar)}`
            : null;
    setError(falta);
    if (falta) return;
    envio.enviar({
      renglones: pedido.renglones.map((r) => ({ detalleId: r.id, cantidad: entregada(r) })),
      ...(armado?.ok && { cobro: armado.cobro }),
      quierePapeles,
    });
  };

  return (
    <section className={`${TARJETA} flex flex-col gap-5`} aria-label="Entregar en el momento">
      <fieldset disabled={envio.fijo} className="contents">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Entregar en el momento</h2>
          <p className="text-sm text-slate-600">Revisá lo que le dejás al cliente. Sale de tu carga.</p>
        </div>
        <ul className="flex flex-col gap-3" aria-label="Lo que entregás">
          {pedido.renglones.map((r) => {
            const queda = quedaDe.get(r.articuloId);
            const falta = noAlcanza(r.articuloId);
            return (
              <li key={r.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
                <p className="font-semibold wrap-anywhere text-slate-900">{r.descripcion}</p>
                <p className="text-sm text-slate-600">
                  Pidió {textoCantidad(r.cantidad)}
                  {queda !== undefined && ` · en tu carga: ${textoCantidad(queda)}`}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Cantidad
                    descripcion={r.descripcion}
                    cantidad={entregada(r)}
                    minimo={0}
                    maximo={r.cantidad}
                    onCambiar={(n) => setCantidades((antes) => ({ ...antes, [r.id]: n }))}
                  />
                  <strong className="text-right wrap-anywhere">
                    {formatearPesos(redondear2(entregada(r) * r.precioUnitario))}
                  </strong>
                </div>
                {falta && (
                  <p role="alert" className="text-sm font-semibold text-rose-700">
                    Te {queda === 1 ? "queda" : "quedan"} {textoCantidad(queda ?? 0)} en la carga
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        <div>
          <p className="flex justify-between gap-3 text-lg font-bold text-slate-900">
            <span>Entregás</span>
            <span data-testid="total-entrega">{formatearPesos(total)}</span>
          </p>
          {entregar.cobrado > 0 && (
            <p className="flex justify-between gap-3 text-sm text-slate-700">
              <span>Ya cobrado de este pedido</span>
              <span>{formatearPesos(entregar.cobrado)}</span>
            </p>
          )}
        </div>
        {entregar.puedeCobrar && aCobrar > 0 && (
          <div className="flex flex-col gap-3">
            {obligatorio ? (
              <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
                Este cliente paga antes de recibir: hay que cobrar todo lo que entregás.
              </p>
            ) : (
              <Checkbox size="lg" className="min-h-11" isSelected={cobrar} onValueChange={setCobrar}>
                Cobré
              </Checkbox>
            )}
            {cobrar ? (
              <CamposCobro cobro={cobro} queDebe="Por este pedido se cobran" />
            ) : (
              <p className="text-sm text-slate-600">Queda en la cuenta corriente del cliente cuando se facture.</p>
            )}
          </div>
        )}
        <Checkbox size="lg" className="min-h-11" isSelected={quierePapeles} onValueChange={setPapeles}>
          El cliente quiere los papeles impresos
        </Checkbox>
      </fieldset>
      <PieEnvio
        envio={envio}
        texto="Confirmar entrega"
        error={error}
        isDisabled={pedido.renglones.some((r) => noAlcanza(r.articuloId))}
        onEnviar={confirmar}
      />
    </section>
  );
}
