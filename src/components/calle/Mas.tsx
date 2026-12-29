"use client";

/** "Más": los pedidos que tomó, su perfil y cerrar sesión (SPEC-CALLE-002, corrección 6). */
import { useState } from "react";
import Link from "next/link";
import { Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import { ChevronRight, UserRound } from "lucide-react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { formatearFecha, formatearFechaHora } from "@/components/marketplace/presentacion";
import { TEXTO_CONDICION_PAGO } from "@/components/portal-proveedor/pedidos/tipos";
import { useCurrency } from "@/hooks/useCurrency";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { textoCantidad } from "@/lib/stock/cantidad";
import { useMisPedidos, usePedidoCalle, usePermisoCalle, type FilaPedido } from "./api";
import { BotonCerrarSesion, Encabezado, EstadoCalle, LINK_BOTON, Marca, TARJETA, VerMas } from "./Piezas";

const COLOR: Partial<Record<FilaPedido["estado"], string>> = {
  EN_REVISION: "bg-amber-100 text-amber-900",
  RECHAZADO: "bg-rose-100 text-rose-800",
  CANCELADO: "bg-rose-100 text-rose-800",
  ANULADO: "bg-rose-100 text-rose-800",
};

function EstadoPedido({ pedido }: { pedido: FilaPedido }) {
  return (
    <>
      <Marca color={COLOR[pedido.estado] ?? "bg-emerald-100 text-emerald-800"}>{pedido.estadoTexto}</Marca>
      {pedido.motivo && (
        <span className="mt-1 block text-sm wrap-anywhere text-slate-700">{pedido.motivo}</span>
      )}
    </>
  );
}

function DetallePedido({ id, onClose }: { id: number; onClose: () => void }) {
  const moneda = useCurrency();
  const { puedeEscribir } = usePermisoCalle();
  const consulta = usePedidoCalle(id);
  const p = consulta.data;
  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => !abierto && onClose()}
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        <ModalHeader>{p ? `Pedido ${p.numeroTexto}` : "Pedido"}</ModalHeader>
        <ModalBody>
          <EstadoCalle consulta={consulta}>
            {p && (
              <div className="flex flex-col gap-3">
                <div>
                  <p className="font-semibold wrap-anywhere text-slate-900">{p.cliente}</p>
                  <p className="mb-1 text-sm text-slate-600">
                    {formatearFechaHora(p.fecha)} · {TEXTO_CONDICION_PAGO[p.condicionPago]}
                  </p>
                  <EstadoPedido pedido={p} />
                </div>
                <ul className="divide-y divide-slate-100">
                  {p.renglones.map((r) => (
                    <li key={r.id} className="flex justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 wrap-anywhere">
                        {textoCantidad(r.cantidad)} × {r.descripcion}
                      </span>
                      <span className="shrink-0 font-semibold">{formatCurrency(r.subtotal, moneda)}</span>
                    </li>
                  ))}
                </ul>
                <p className="flex justify-between text-lg font-bold text-slate-900">
                  <span>Total</span>
                  <span>{formatCurrency(p.total, moneda)}</span>
                </p>
                {p.notas && <p className="text-sm wrap-anywhere text-slate-600">Notas: {p.notas}</p>}
                {p.admiteAgregar && puedeEscribir && (
                  <Link
                    href={`/calle/clientes/${p.clienteId}/pedido?agregar=${p.id}`}
                    className={`${LINK_BOTON} bg-[#0066FF] text-white`}
                  >
                    Agregar a este pedido
                  </Link>
                )}
              </div>
            )}
          </EstadoCalle>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

function MisPedidos() {
  const moneda = useCurrency();
  const [abierto, setAbierto] = useState<number | null>(null);
  const { consulta, filas, total } = useMisPedidos();
  return (
    <>
      <section className="flex flex-col gap-2" aria-labelledby="mis-pedidos">
        <div>
          <h2 id="mis-pedidos" className="text-lg font-bold text-slate-900">
            Mis pedidos
          </h2>
          <p className="text-sm text-slate-600">Los que tomaste en los últimos 30 días</p>
        </div>
        <EstadoCalle consulta={consulta}>
          {total === 0 ? (
            <p className={`${TARJETA} text-center text-slate-600`}>Todavía no tomaste pedidos</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {filas.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setAbierto(p.id)}
                    className={`${TARJETA} flex w-full items-center gap-3 text-left active:bg-slate-50`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold wrap-anywhere text-slate-900">{p.cliente}</span>
                      <span className="mb-1 block text-sm text-slate-600">
                        {p.numeroTexto} · {formatearFecha(p.fecha)}
                      </span>
                      <EstadoPedido pedido={p} />
                    </span>
                    <span className="shrink-0 font-bold text-slate-900">{formatCurrency(p.total, moneda)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <VerMas consulta={consulta} />
        </EstadoCalle>
      </section>
      {abierto !== null && <DetallePedido id={abierto} onClose={() => setAbierto(null)} />}
    </>
  );
}

export function Mas() {
  const { esPreventista } = usePermisoCalle();
  return (
    <>
      <Encabezado titulo="Más" />
      {esPreventista && <MisPedidos />}
      <Link href="/perfil" className={`${TARJETA} flex min-h-14 items-center gap-3 font-semibold text-slate-900`}>
        <UserRound size={20} aria-hidden />
        <span className="flex-1">Mi perfil</span>
        <ChevronRight size={20} className="text-slate-400" aria-hidden />
      </Link>
      <BotonCerrarSesion />
    </>
  );
}
