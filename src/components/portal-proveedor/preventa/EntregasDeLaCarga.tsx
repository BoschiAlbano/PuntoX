"use client";

/** Lo que se entregó de una carga, con "Deshacer entrega" (SPEC-CALLE-002 D19). */
import { useState } from "react";
import Link from "next/link";
import { addToast, Button } from "@heroui/react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { EstadoConsulta, mensajeDe } from "./Campos";
import { useCarga, useDeshacerEntrega, type EntregaDeLaCarga } from "./useCargasPreventista";

export function EntregasDeLaCarga({ id, puedeEscribir }: { id: number; puedeEscribir: boolean }) {
  const moneda = useCurrency();
  const consulta = useCarga(id);
  const deshacer = useDeshacerEntrega();
  const [elegida, setElegida] = useState<EntregaDeLaCarga | null>(null);

  const cerrar = () => {
    setElegida(null);
    deshacer.reset();
  };
  const confirmar = () => {
    if (!elegida) return;
    deshacer.mutate(
      { id, pedidoId: elegida.id },
      {
        onSuccess: (r) => {
          addToast({
            title: `Se deshizo la entrega de ${r.numeroTexto}`,
            description:
              r.sinReserva.length > 0 ? `Quedó a reponer: ${r.sinReserva.join(", ")}.` : undefined,
            color: r.sinReserva.length > 0 ? "warning" : "success",
          });
          cerrar();
        },
      },
    );
  };

  return (
    <EstadoConsulta consulta={consulta}>
      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
        {consulta.data?.pedidos.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <p className="break-words font-semibold text-slate-700">
                <Link href={`/portal-proveedor/pedidos/${p.id}`} className="text-[#0066FF] hover:underline">
                  {p.numeroTexto}
                </Link>{" "}
                {p.cliente}
              </p>
              <p className="text-xs text-slate-500">
                {p.fecha && formatearFechaHora(p.fecha)}
                {p.remito && ` · Remito N.º ${p.remito.numero}`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-slate-800">{formatCurrency(p.total, moneda)}</span>
              {puedeEscribir && p.sePuedeDeshacer && (
                <Button size="sm" variant="flat" onPress={() => setElegida(p)}>
                  Deshacer entrega
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmarAccionModal
        isOpen={elegida !== null}
        titulo="Deshacer la entrega"
        descripcion={`La mercadería de ${elegida?.numeroTexto ?? ""} vuelve a la carga del preventista, el remito se anula y el pedido queda pendiente. Si cobró algo, ese cobro sigue a nombre del pedido.`}
        textoConfirmar="Deshacer entrega"
        isLoading={deshacer.isPending}
        error={deshacer.error ? mensajeDe(deshacer.error, "No se pudo deshacer la entrega") : null}
        onConfirmar={confirmar}
        onClose={cerrar}
      />
    </EstadoConsulta>
  );
}
