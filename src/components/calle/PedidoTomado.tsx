"use client";

/** Un pedido ya tomado: su detalle, la entrega en el momento y sus papeles (SPEC-CALLE-002 D9, D14, D15). */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { formatearFechaHora } from "@/components/marketplace/presentacion";
import { TEXTO_CONDICION_PAGO } from "@/components/portal-proveedor/pedidos/tipos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { useCurrency } from "@/hooks/useCurrency";
import { formatearPesos } from "@/lib/pedidos/numero";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { pedirCalle, usePedidoCalle, usePermisoCalle, useRefrescarCalle, type FilaPedido, type Pedido } from "./api";
import { recibosDe } from "./CobrarDeuda";
import { CompartirPapel } from "./CompartirPapel";
import { CompartirRecibo } from "./CompartirRecibo";
import { EntregarPedido, type Entregado } from "./EntregarPedido";
import { BOTON, Encabezado, EstadoCalle, LINK_BOTON, Marca, Seccion, TARJETA } from "./Piezas";

const COLOR: Partial<Record<FilaPedido["estado"], string>> = {
  EN_REVISION: "bg-amber-100 text-amber-900",
  RECHAZADO: "bg-rose-100 text-rose-800",
  CANCELADO: "bg-rose-100 text-rose-800",
  ANULADO: "bg-rose-100 text-rose-800",
};

export function EstadoPedido({ pedido }: { pedido: FilaPedido }) {
  return (
    <>
      <Marca color={COLOR[pedido.estado] ?? "bg-emerald-100 text-emerald-800"}>{pedido.estadoTexto}</Marca>
      {pedido.motivo && (
        <span className="mt-1 block text-sm wrap-anywhere text-slate-700">{pedido.motivo}</span>
      )}
    </>
  );
}

/** Cliente, estado, renglones y total. */
export function DatosDelPedido({ pedido: p }: { pedido: Pedido }) {
  const moneda = useCurrency();
  return (
    <>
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
              {p.entrega && r.entregada !== null && r.entregada !== r.cantidad && (
                <span className="block font-semibold text-amber-800">
                  Entregaste {textoCantidad(r.entregada)}
                </span>
              )}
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
    </>
  );
}

/** "Papeles entregados" (D15). */
export function PapelesEntregados({ pedidoId }: { pedidoId: number }) {
  const refrescar = useRefrescarCalle();
  const marcar = useMutation({
    networkMode: "always",
    mutationFn: () => pedirCalle(`pedidos/${pedidoId}`, { metodo: "PATCH", cuerpo: { accion: "PAPELES_ENTREGADOS" } }),
    onSuccess: () => refrescar(),
  });
  return (
    <>
      {marcar.error && <MensajeError>{marcar.error.message}</MensajeError>}
      <Button variant="bordered" className={BOTON} isLoading={marcar.isPending} onPress={() => marcar.mutate()}>
        Papeles entregados
      </Button>
    </>
  );
}

function Entrega({ pedido: p, entrega }: { pedido: Pedido; entrega: NonNullable<Pedido["entrega"]> }) {
  const { puedeEscribir, puedeVender } = usePermisoCalle();
  const papel = { pedidoId: p.id, cliente: p.cliente, telefono: p.telefono };
  return (
    <Seccion titulo="Entregado en el momento">
      <p className="mb-3 text-sm text-slate-700">
        {entrega.fecha && `${formatearFechaHora(entrega.fecha)} · `}
        {entrega.remitoNumero !== null && `Remito N.º ${entrega.remitoNumero} · `}
        {formatearPesos(entrega.total)}
      </p>
      {!entrega.facturaLista && (
        <p className="mb-3 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
          La caja todavía no lo facturó. Te avisamos cuando la factura esté lista.
        </p>
      )}
      {(puedeEscribir || puedeVender) && (
        <div className="flex flex-col gap-2">
          {entrega.facturaLista && <CompartirPapel {...papel} papel="FACTURA" />}
          <CompartirPapel {...papel} papel="REMITO" />
          {entrega.papelesPendientes && <PapelesEntregados pedidoId={p.id} />}
        </div>
      )}
    </Seccion>
  );
}

function Hecho({ pedido: p, entregado: e }: { pedido: Pedido; entregado: Entregado }) {
  const cobrado = e.cobro ? e.cobro.aplicado + e.cobro.excedente : 0;
  return (
    <>
      <div role="status" className="flex flex-col gap-1 rounded-2xl bg-emerald-50 p-4 text-emerald-900">
        <p className="text-lg font-bold">Pedido entregado</p>
        <p>
          Remito N.º {e.remitoNumero} por {formatearPesos(e.total)}
        </p>
        {e.cobro && (
          <p>
            Cobraste {formatearPesos(cobrado)}: queda en tu rendición
            {e.cobro.excedente > 0 && `, con ${formatearPesos(e.cobro.excedente)} a cuenta del cliente`}
          </p>
        )}
        <p>La caja lo factura y te avisamos.</p>
      </div>
      <CompartirPapel pedidoId={p.id} papel="REMITO" cliente={p.cliente} telefono={p.telefono} />
      {e.cobro && <CompartirRecibo ids={recibosDe(e.cobro)} cliente={p.cliente} telefono={p.telefono} />}
      <Link href="/calle" className={`${LINK_BOTON} bg-[#0066FF] text-white`}>
        Seguir con la ruta
      </Link>
    </>
  );
}

function Contenido({ pedido: p, onHecho }: { pedido: Pedido; onHecho: (e: Entregado) => void }) {
  const { puedeEscribir } = usePermisoCalle();
  return (
    <>
      <section className={`${TARJETA} flex flex-col gap-3`} aria-label="Pedido">
        <DatosDelPedido pedido={p} />
      </section>
      {p.entrega && <Entrega pedido={p} entrega={p.entrega} />}
      {puedeEscribir && p.entregar && <EntregarPedido pedido={p} entregar={p.entregar} onHecho={onHecho} />}
      {puedeEscribir && p.admiteAgregar && (
        <Link
          href={`/calle/clientes/${p.clienteId}/pedido?agregar=${p.id}`}
          className={`${LINK_BOTON} border-2 border-[#0066FF] bg-white text-[#0066FF]`}
        >
          Agregar a este pedido
        </Link>
      )}
    </>
  );
}

export function PedidoTomado({ id }: { id: number }) {
  const { esPreventista } = usePermisoCalle();
  const consulta = usePedidoCalle(id);
  // Se guarda con sus datos: al entregarlo la consulta se refresca y ya no se puede entregar
  const [hecho, setHecho] = useState<{ pedido: Pedido; entregado: Entregado } | null>(null);
  const p = consulta.data;
  return (
    <>
      <Encabezado
        titulo={p ? `Pedido ${p.numeroTexto}` : "Pedido"}
        detalle={p?.cliente}
        volver={
          p && esPreventista
            ? { href: `/calle/clientes/${p.clienteId}`, etiqueta: "Volver al cliente" }
            : { href: "/calle/mas", etiqueta: "Volver a Más" }
        }
      />
      {hecho ? (
        <Hecho {...hecho} />
      ) : (
        <EstadoCalle consulta={consulta}>
          {p && <Contenido key={p.id} pedido={p} onHecho={(entregado) => setHecho({ pedido: p, entregado })} />}
        </EstadoCalle>
      )}
    </>
  );
}
