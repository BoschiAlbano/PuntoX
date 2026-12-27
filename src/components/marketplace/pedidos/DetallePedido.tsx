"use client";

/**
 * Detalle de un pedido de la tienda (SPEC-PROV-005, §5.4, D4, D9, D17, D19, D20, D21):
 * estado, motivo del rechazo, forma de entrega, renglones con lo pedido, lo reservado y lo
 * que quedó "a reponer", la línea de tiempo (solo lo que ve la tienda), "Cancelar pedido"
 * (solo en revisión o pendiente) y "Repetir pedido".
 * SPEC-PROV-006 (D10, D11): con el pedido facturado, la factura con su link (o "se está
 * corrigiendo"), lo facturado frente a lo pedido con los agregados, y el aviso de reserva vencida.
 * SPEC-PROV-008 (D5 a D7, D10, D15, D22): con la factura ya emitida y en los estados de la entrega
 * (en reparto, entregado, entregado parcial, no entregado, anulado) se sigue viendo la factura con su
 * estado de pago, el aviso del proveedor ("El proveedor va a emitir una NC por 2 cajas") y la línea
 * de tiempo con los hechos de la entrega.
 * SPEC-PROV-009 (D1, D15, D16): "Contar / Confirmar recepción" antes de confirmar y, después, "Recibido el …",
 * el estado de la diferencia, "Registrar pago", "Registrar nota de crédito" y el saldo según el proveedor.
 * SPEC-PROV-013 (D7): cada renglón muestra su promoción y el precio de lista tachado.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, Skeleton } from "@heroui/react";
import { AlertTriangle, ArrowLeft, ExternalLink, FileText, Truck, XCircle } from "lucide-react";
import {
  usePedidoTienda,
  usePuedeEscribirMarketplace,
  type PedidoTiendaDetalleDto,
  type RenglonPedidoTiendaDto,
} from "@/hooks/useMarketplace";
import { colorEstadoPagoFactura, textoEstadoPagoFactura } from "@/lib/pedidos/estadoPago";
import { formatearPesos } from "@/lib/pedidos/numero";
import { formatearFecha, formatearFechaHora } from "../presentacion";
import { nombreUnidadVenta } from "../TarjetaCatalogo";
import { BotonRepetirPedido } from "./BotonRepetirPedido";
import { CancelarPedidoModal } from "./CancelarPedidoModal";
import { PrecioConLista } from "./PrecioConLista";
import { RecepcionDelPedido } from "./RecepcionDelPedido";
import {
  AVISO_RESERVA_VENCIDA,
  avisoDeEntrega,
  colorEstadoPedido,
  diferenciaFacturado,
  ESTADOS_CON_FACTURA_TIENDA,
  sePuedeCancelarPedido,
  TEXTO_DIFERENCIA,
  TEXTO_FACTURA_CORRIGIENDO,
  textoCondicionPago,
  textoEventoTienda,
  textoPromocion,
  type DiferenciaFacturado,
} from "./presentacion";

export const URL_MIS_PEDIDOS = "/compras/marketplace/pedidos";

function VolverAMisPedidos() {
  return (
    <Button
      as={Link}
      href={URL_MIS_PEDIDOS}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver a Mis pedidos
    </Button>
  );
}

/** "Que te lo traigan a Casa Central" o "Lo retirás en Casa Central, Calle 123" (D17). */
function textoEntrega(pedido: PedidoTiendaDetalleDto): string {
  if (pedido.formaEntrega === "RETIRO") {
    const lugar = pedido.depositoRetiro;
    if (!lugar) return "Retiro en el local";
    return `Retiro en ${lugar.nombre}${lugar.direccion ? `, ${lugar.direccion}` : ""}`;
  }
  return pedido.sucursalEntrega
    ? `Reparto a ${pedido.sucursalEntrega.nombre}${
        pedido.sucursalEntrega.direccion ? `, ${pedido.sucursalEntrega.direccion}` : ""
      }`
    : "Reparto";
}

/** Clases de la celda "Facturado" según la diferencia con lo pedido. */
const CLASE_DIFERENCIA: Record<DiferenciaFacturado, string> = {
  IGUAL: "",
  AGREGADO: "text-[#0066FF]",
  MENOS: "text-amber-700",
  MAS: "text-sky-700",
  SIN_FACTURAR: "text-rose-700",
};

/** La factura del pedido: tipo, número, total, fecha y "Ver factura" (D10). */
function TarjetaFactura({ factura }: { factura: NonNullable<PedidoTiendaDetalleDto["factura"]> }) {
  return (
    <section
      data-testid="tarjeta-factura"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <FileText size={20} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden />
        <div className="min-w-0">
          <p className="font-extrabold text-slate-800">
            {factura.tipo} {factura.numero}
          </p>
          <p className="text-sm text-slate-600">
            {formatearPesos(factura.total)} · {formatearFecha(factura.fecha)}
          </p>
          {factura.pago && (
            <Chip
              size="sm"
              variant="flat"
              color={colorEstadoPagoFactura(factura.pago.estado)}
              data-testid="estado-pago-factura"
              className="mt-1"
            >
              {textoEstadoPagoFactura(factura.pago)}
            </Chip>
          )}
          {factura.corrigiendo && (
            <p role="status" className="mt-1 text-sm font-medium text-amber-800">
              {TEXTO_FACTURA_CORRIGIENDO}
            </p>
          )}
        </div>
      </div>
      {!factura.corrigiendo && factura.link && (
        <Button
          as="a"
          href={factura.link}
          target="_blank"
          rel="noopener noreferrer"
          color="primary"
          startContent={<ExternalLink size={16} aria-hidden />}
        >
          Ver factura
        </Button>
      )}
    </section>
  );
}

/** "Promo: Semana de la galletita (-20 %)"; nada a precio de lista (SPEC-PROV-013, §5.4). */
function PromocionDelRenglon({ renglon }: { renglon: RenglonPedidoTiendaDto }) {
  const texto = textoPromocion(renglon.promocion?.nombre, renglon.porcentaje);
  return texto && <p className="break-words text-xs font-bold text-emerald-700">{texto}</p>;
}

/** Lo facturado frente a lo pedido, con los agregados y las diferencias marcadas (D10). */
function TablaFacturado({ pedido }: { pedido: PedidoTiendaDetalleDto }) {
  return (
    <div className="overflow-x-auto">
      <table data-testid="tabla-facturado" className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-400">
            <th className="py-2 pr-2 font-bold">Artículo</th>
            <th className="px-2 text-right font-bold">Pedido</th>
            <th className="px-2 text-right font-bold">Facturado</th>
            <th className="pl-2 text-right font-bold">Precio</th>
          </tr>
        </thead>
        <tbody>
          {pedido.renglones.map((r) => {
            const diferencia = diferenciaFacturado(r);
            return (
              <tr
                key={r.id}
                data-diferencia={diferencia}
                className={`border-b border-slate-50 last:border-b-0 ${
                  diferencia === "IGUAL" ? "" : "bg-slate-50/60"
                }`}
              >
                <td className="py-2 pr-2">
                  <p className="break-words font-bold text-slate-800">{r.descripcion}</p>
                  <p className="text-xs text-slate-400">{nombreUnidadVenta(r.unidadVenta)}</p>
                  <PromocionDelRenglon renglon={r} />
                  {diferencia !== "IGUAL" && (
                    <span className={`text-xs font-bold ${CLASE_DIFERENCIA[diferencia]}`}>
                      {TEXTO_DIFERENCIA[diferencia]}
                    </span>
                  )}
                </td>
                <td className="px-2 text-right">{r.agregadoAlFacturar ? "—" : r.cantidad}</td>
                <td className={`px-2 text-right font-bold ${CLASE_DIFERENCIA[diferencia]}`}>
                  {r.cantidadFacturada}
                </td>
                <td className="pl-2 text-right">
                  <PrecioConLista precio={r.precioUnitario} precioLista={r.precioLista} />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3} className="pt-3 text-right text-sm font-bold text-slate-600">
              {pedido.factura ? "Total facturado" : "Total con IVA"}
            </td>
            <td
              data-testid="total-pedido"
              className="pl-2 pt-3 text-right text-base font-extrabold text-[#0066FF]"
            >
              {formatearPesos(pedido.factura ? pedido.factura.total : pedido.total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default function DetallePedido({ id }: { id: number }) {
  const { data: pedido, isLoading, isError, error } = usePedidoTienda(id);
  const puedeEscribir = usePuedeEscribirMarketplace();
  const [cancelando, setCancelando] = useState(false);

  if (isLoading) {
    return (
      <div data-testid="pedido-cargando" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (isError || !pedido) {
    const noEncontrado = (error as { status?: number } | null)?.status === 404;
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAMisPedidos />
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {noEncontrado
              ? "No encontramos este pedido."
              : error instanceof Error
                ? error.message
                : "No se pudo cargar el pedido"}
          </span>
        </div>
      </div>
    );
  }

  const pendiente = pedido.estado === "PENDIENTE";
  // Con la factura emitida (facturado y todo lo que sigue) se ve la factura y lo facturado
  const facturado = ESTADOS_CON_FACTURA_TIENDA.includes(pedido.estado);
  const avisoEntrega = avisoDeEntrega(pedido.estado, pedido.lineaDeTiempo);
  const cancelable = puedeEscribir && sePuedeCancelarPedido(pedido.estado);

  return (
    <div className="flex flex-col gap-4">
      <VolverAMisPedidos />

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-slate-800">{pedido.numeroTexto}</h2>
            <p className="text-sm text-slate-500">
              {pedido.proveedor.nombre} · {formatearFechaHora(pedido.fechaCreacion)}
            </p>
            {pedido.entrega?.texto && (
              <p
                data-testid="fecha-entrega-pedido"
                className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-700"
              >
                <Truck size={14} className="shrink-0 text-slate-400" aria-hidden />
                {pedido.entrega.texto}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip size="sm" variant="flat" color={colorEstadoPedido(pedido.estado)}>
              {pedido.estadoTexto}
            </Chip>
            <span className="text-xs font-medium text-slate-500">{pedido.resumen.pago.texto}</span>
          </div>
        </div>

        {pedido.estado === "RECHAZADO" && (
          <p
            role="status"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            Rechazado{pedido.motivoRechazo ? `: ${pedido.motivoRechazo}` : ""}
          </p>
        )}
        {pedido.estado === "EN_REVISION" && (
          <p
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
          >
            El proveedor tiene que revisar el pedido antes de aceptarlo. Todavía no reservó nada.
          </p>
        )}

        {avisoEntrega && (
          <p
            role="status"
            data-testid="aviso-entrega"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
          >
            {avisoEntrega}
          </p>
        )}

        {pedido.reservaVencida && (
          <p
            role="status"
            data-testid="aviso-reserva-vencida"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
          >
            {AVISO_RESERVA_VENCIDA}
          </p>
        )}

        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className="text-slate-500">Entrega:</dt>
            <dd data-testid="entrega-pedido" className="font-medium text-slate-800">
              {textoEntrega(pedido)}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-slate-500">Condición de pago:</dt>
            <dd className="font-medium text-slate-800">{textoCondicionPago(pedido.condicionPago)}</dd>
          </div>
          {pedido.montoMinimo > 0 && (
            <div className="flex gap-2">
              <dt className="text-slate-500">Monto mínimo aplicado:</dt>
              <dd className="font-medium text-slate-800">{formatearPesos(pedido.montoMinimo)}</dd>
            </div>
          )}
          {pedido.notas && (
            <div className="flex gap-2 sm:col-span-2">
              <dt className="text-slate-500">Tus notas:</dt>
              <dd className="whitespace-pre-line break-words font-medium text-slate-800">{pedido.notas}</dd>
            </div>
          )}
        </dl>

        <div className="flex flex-wrap justify-end gap-2">
          {cancelable && (
            <Button
              color="danger"
              variant="flat"
              startContent={<XCircle size={16} aria-hidden />}
              onPress={() => setCancelando(true)}
            >
              Cancelar pedido
            </Button>
          )}
          <BotonRepetirPedido
            pedidoId={pedido.id}
            numeroTexto={pedido.numeroTexto}
            proveedorId={pedido.proveedor.id}
            proveedorNombre={pedido.proveedor.nombre}
          />
        </div>
      </section>

      {facturado && pedido.factura && <TarjetaFactura factura={pedido.factura} />}

      <RecepcionDelPedido pedido={pedido} />

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-500">
          Artículos
        </h3>
        {pedido.hayAReponer && (
          <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Hay artículos sin reserva: el proveedor los repone y te los entrega cuando los tenga.
          </p>
        )}
        {facturado ? (
          <TablaFacturado pedido={pedido} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-400">
                  <th className="py-2 pr-2 font-bold">Artículo</th>
                  <th className="px-2 text-right font-bold">Pedido</th>
                  <th className="px-2 text-right font-bold">Reservado</th>
                  <th className="px-2 text-right font-bold">A reponer</th>
                  <th className="px-2 text-right font-bold">Precio</th>
                  <th className="pl-2 text-right font-bold">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {pedido.renglones.map((r) => (
                  <tr key={r.id} className="border-b border-slate-50 last:border-b-0">
                    <td className="py-2 pr-2">
                      <p className="break-words font-bold text-slate-800">{r.descripcion}</p>
                      <p className="text-xs text-slate-400">{nombreUnidadVenta(r.unidadVenta)}</p>
                      <PromocionDelRenglon renglon={r} />
                    </td>
                    <td className="px-2 text-right">{r.cantidad}</td>
                    <td className="px-2 text-right">{pendiente ? r.reservada : "—"}</td>
                    <td
                      className={`px-2 text-right ${r.aReponer > 0 ? "font-bold text-amber-700" : ""}`}
                    >
                      {r.aReponer > 0 ? r.aReponer : "—"}
                    </td>
                    <td className="px-2 text-right">
                      <PrecioConLista precio={r.precioUnitario} precioLista={r.precioLista} />
                    </td>
                    <td className="pl-2 text-right font-bold">{formatearPesos(r.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="pt-3 text-right text-sm font-bold text-slate-600">
                    Total con IVA
                  </td>
                  <td
                    data-testid="total-pedido"
                    className="pl-2 pt-3 text-right text-base font-extrabold text-[#0066FF]"
                  >
                    {formatearPesos(pedido.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wide text-slate-500">
          Línea de tiempo
        </h3>
        <ol data-testid="linea-de-tiempo" className="flex flex-col gap-3 border-l-2 border-slate-100 pl-4">
          {pedido.lineaDeTiempo.map((e) => (
            <li key={e.id} className="relative text-sm">
              <span
                aria-hidden
                className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#0066FF]"
              />
              <p className="font-bold text-slate-800">
                {textoEventoTienda(e.accion, e.texto, pedido.proveedor.nombre)}
              </p>
              <p className="text-xs text-slate-400">
                {formatearFechaHora(e.fecha)}
                {e.estadoNuevoTexto && ` · ${e.estadoNuevoTexto}`}
              </p>
              {e.detalle && <p className="text-xs text-slate-600">{e.detalle}</p>}
            </li>
          ))}
        </ol>
      </section>

      <CancelarPedidoModal
        pedido={
          cancelando
            ? { id: pedido.id, numeroTexto: pedido.numeroTexto, proveedor: pedido.proveedor.nombre }
            : null
        }
        onClose={() => setCancelando(false)}
      />
    </div>
  );
}
