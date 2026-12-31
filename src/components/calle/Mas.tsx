"use client";

/** "Más": su carga, los pedidos que tomó, su perfil y cerrar sesión (SPEC-CALLE-002, corrección 6). */
import { useState } from "react";
import Link from "next/link";
import { Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import { ChevronRight, PackageOpen, UserRound } from "lucide-react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { formatearFecha } from "@/components/marketplace/presentacion";
import { useCurrency } from "@/hooks/useCurrency";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { useCargaPropia, useMisPedidos, usePedidoCalle, usePermisoCalle } from "./api";
import { DatosDelPedido, EstadoPedido } from "./PedidoTomado";
import { BotonCerrarSesion, Encabezado, EstadoCalle, LINK_BOTON, TARJETA, VerMas } from "./Piezas";

function DetallePedido({ id, onClose }: { id: number; onClose: () => void }) {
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
                <DatosDelPedido pedido={p} />
                {(p.entrega || (p.entregar && puedeEscribir)) && (
                  <Link href={`/calle/pedidos/${p.id}`} className={`${LINK_BOTON} bg-[#0066FF] text-white`}>
                    {p.entrega ? "Ver la entrega y sus papeles" : "Entregar en el momento"}
                  </Link>
                )}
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
          <p className="text-sm text-slate-600">Los que tomaste o vendiste en los últimos 30 días</p>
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

/** Solo si el comercio deja entregar en el momento o vender desde el vehículo, o si todavía tiene mercadería. */
function MiCargaLink() {
  const { data } = useCargaPropia();
  if (!data?.entregaEnCalle && !data?.autoventa && !data?.carga) return null;
  const articulos = data.carga?.renglones.filter((r) => r.queda > 0).length ?? 0;
  return (
    <Link href="/calle/carga" className={`${TARJETA} flex min-h-14 items-center gap-3 font-semibold text-slate-900`}>
      <PackageOpen size={20} aria-hidden />
      <span className="flex-1">
        Mi carga
        <span className="block text-sm font-normal text-slate-600">
          {!data.carga
            ? "Sin mercadería"
            : articulos === 0
              ? "Ya entregaste todo"
              : `Te ${articulos === 1 ? "queda 1 artículo" : `quedan ${articulos} artículos`}`}
        </span>
      </span>
      <ChevronRight size={20} className="text-slate-400" aria-hidden />
    </Link>
  );
}

export function Mas() {
  const { esPreventista, esVendedor } = usePermisoCalle();
  const vende = esPreventista || esVendedor;
  return (
    <>
      <Encabezado titulo="Más" />
      {vende && <MiCargaLink />}
      {vende && <MisPedidos />}
      <Link href="/perfil" className={`${TARJETA} flex min-h-14 items-center gap-3 font-semibold text-slate-900`}>
        <UserRound size={20} aria-hidden />
        <span className="flex-1">Mi perfil</span>
        <ChevronRight size={20} className="text-slate-400" aria-hidden />
      </Link>
      <BotonCerrarSesion />
    </>
  );
}
