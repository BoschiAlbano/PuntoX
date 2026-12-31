"use client";

/**
 * Detalle de un pedido del proveedor (SPEC-PROV-005, §5.4, D8, D17, D19; SPEC-PROV-006, D10,
 * D11, D13, D17): cliente, tienda y sucursal de entrega, condición de pago, renglones (pedido,
 * reservado, a reponer; en un pedido facturado, pedido frente a facturado), motivo y detalle de
 * la revisión, la factura con su link, la reserva (vence o vencida, con "Volver a reservar"),
 * línea de tiempo completa y las acciones "Aceptar", "Generar venta", "Rechazar", "Cambiar a
 * retiro/reparto" y "Compartir aviso". Escribir pide `pedidos_b2b:set`. SPEC-PROV-007: la fecha
 * estimada de entrega (o de retiro) bajo el número del pedido y la zona en "Entrega".
 * SPEC-PROV-008 (D5 a D8, D15): los estados nuevos, la tarjeta "Entrega y cobro" (carga, resultado,
 * NC, cobro y pendientes para la caja), "Entregar en el local" (D18, pide `entregas:set`) y "Anular pedido" en un pedido facturado o no entregado
 * (pide además `ventas:set`, porque emite la NC).
 * SPEC-PROV-009 (D10, D11, D14): la tarjeta "Recepción de la tienda" con las diferencias informadas
 * y las acciones "Aceptar con NC" y "Rechazar".
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, addToast } from "@heroui/react";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  ExternalLink,
  PackageCheck,
  Receipt,
  RefreshCw,
  Share2,
  Store,
  Truck,
  XCircle,
} from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { colorEstadoPagoFactura, textoEstadoPagoFactura } from "@/lib/pedidos/estadoPago";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import {
  EntregarEnLocalModal,
  type PedidoParaEntregarEnLocal,
} from "@/components/portal-proveedor/entregas/EntregarEnLocalModal";
import { usePermisoEntregas } from "@/components/portal-proveedor/entregas/useEntregas";
import { usePerfilProveedor } from "@/components/portal-proveedor/usePerfilProveedor";
import { AnularPedidoModal } from "./AnularPedidoModal";
import { EntregaDelPedido } from "./EntregaDelPedido";
import { EstadoPedidoChip } from "./EstadoPedidoChip";
import { LineaDeTiempo, textoAutorPedido } from "./LineaDeTiempo";
import { RechazarPedidoModal } from "./RechazarPedidoModal";
import { RecepcionDeLaTienda } from "./RecepcionDeLaTienda";
import {
  ESTADOS_CON_FACTURA,
  TEXTO_CONDICION_PAGO,
  TEXTO_FORMA_ENTREGA,
  TEXTO_MOTIVO_REVISION,
  TEXTO_ORIGEN,
  textoOrigen,
  formatearCantidad,
  formatearDiaMes,
  formatearFechaHora,
  sePuedeAnularPedido,
  sePuedeEntregarEnLocal,
  type PedidoDetalle as PedidoDetalleDto,
} from "./tipos";
import {
  useAceptarPedido,
  useCambiarFormaEntrega,
  usePedidoDetalle,
  usePendientesDelPedido,
  usePermisoPedidos,
  useVolverAReservar,
} from "./usePedidosProveedor";

function Tarjeta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">{titulo}</h2>
      {children}
    </section>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{etiqueta}</p>
      <p className="mt-0.5 break-words text-sm font-medium text-slate-700">{valor?.trim() ? valor : "—"}</p>
    </div>
  );
}

/**
 * Pedido frente a facturado (PROV-006, D2): marca "Agregado" en lo que se sumó al facturar y
 * resalta lo que salió distinto de lo pedido.
 */
function TablaFacturado({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            <th className="py-2 pr-3">Artículo</th>
            <th className="px-3 py-2 text-right">Pedido</th>
            <th className="px-3 py-2 text-right">Facturado</th>
            <th className="px-3 py-2 text-right">Precio del pedido</th>
            <th className="py-2 pl-3 text-right">Subtotal del pedido</th>
          </tr>
        </thead>
        <tbody>
          {pedido.renglones.map((r) => {
            const distinto = r.cantidadFacturada !== r.cantidad;
            return (
              <tr key={r.id} className="border-b border-slate-50 align-top">
                <td className="py-2 pr-3">
                  <span className="font-semibold text-slate-800">{r.descripcion}</span>
                  {r.agregadoAlFacturar && (
                    <Chip size="sm" variant="flat" color="secondary" className="ml-2 align-middle">
                      Agregado
                    </Chip>
                  )}
                  <span className="block text-[11px] text-slate-400">
                    Cód. {r.codigo} · {r.unidad}
                    {r.unidadesPorBulto > 1 ? ` (${r.unidadesPorBulto} u.)` : ""}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium text-slate-700">
                  {r.agregadoAlFacturar ? "—" : formatearCantidad(r.cantidad)}
                </td>
                <td
                  className={
                    distinto
                      ? "bg-amber-50 px-3 py-2 text-right font-bold text-amber-700"
                      : "px-3 py-2 text-right font-medium text-slate-700"
                  }
                  data-diferencia={distinto ? "true" : undefined}
                >
                  {formatearCantidad(r.cantidadFacturada)}
                </td>
                <td className="px-3 py-2 text-right text-slate-700">{formatCurrency(r.precioUnitario, currency)}</td>
                <td className="py-2 pl-3 text-right font-medium text-slate-800">
                  {formatCurrency(r.subtotal, currency)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="pt-3 text-right text-sm font-bold text-slate-500">
              Total del pedido (con IVA)
            </td>
            <td className="pt-3 text-right text-base font-extrabold text-slate-900">
              {formatCurrency(pedido.total, currency)}
            </td>
          </tr>
          {pedido.venta && (
            <tr>
              <td colSpan={4} className="pt-1 text-right text-sm font-bold text-slate-500">
                Total facturado
              </td>
              <td className="pt-1 text-right text-base font-extrabold text-slate-900">
                {formatCurrency(pedido.venta.total, currency)}
              </td>
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}

/** La factura del pedido (PROV-006, D10): tipo, número, total, fecha, quién facturó y el link. */
function TarjetaFactura({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
  const venta = pedido.venta;
  if (!venta) return null;
  return (
    <Tarjeta titulo="Factura">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-extrabold text-slate-900">
              {venta.tipo} {venta.numero}
            </p>
            <p className="text-xs text-slate-500">
              {formatearFechaHora(venta.fecha)}
              {venta.facturadoPor ? ` · Facturado por ${venta.facturadoPor}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <p className="text-lg font-extrabold text-slate-900">{formatCurrency(venta.total, currency)}</p>
            {venta.pago && (
              <Chip
                size="sm"
                variant="flat"
                color={colorEstadoPagoFactura(venta.pago.estado)}
                data-testid="estado-pago-factura"
              >
                {textoEstadoPagoFactura(venta.pago)}
              </Chip>
            )}
          </div>
        </div>
        {venta.link && (
          <a
            href={venta.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline"
          >
            <ExternalLink size={14} aria-hidden /> Ver factura
          </a>
        )}
        {venta.facturaPendiente && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            La factura se está autorizando/corrigiendo en ARCA: el aviso sale cuando esté autorizada.
          </p>
        )}
      </div>
    </Tarjeta>
  );
}

/** Lo pedido y lo que ya recibió el cliente, hasta que se factura (SPEC-CALLE-002 D9). */
function TablaEntregado({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
  const entregada = (r: PedidoDetalleDto["renglones"][number]) => r.cantidadEntregada ?? 0;
  const total =
    pedido.entregadoEnElMomento?.remito?.total ??
    pedido.renglones.reduce((s, r) => s + entregada(r) * r.precioUnitario, 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            <th className="py-2 pr-3">Artículo</th>
            <th className="px-3 py-2 text-right">Pedido</th>
            <th className="px-3 py-2 text-right">Entregado</th>
            <th className="px-3 py-2 text-right">Precio</th>
            <th className="py-2 pl-3 text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {pedido.renglones.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 align-top text-slate-700">
              <td className="py-2 pr-3">
                <span className="font-semibold text-slate-800">{r.descripcion}</span>
                <span className="block text-[11px] text-slate-400">
                  Cód. {r.codigo} · {r.unidad}
                </span>
              </td>
              <td className="px-3 py-2 text-right">{formatearCantidad(r.cantidad)}</td>
              <td className="px-3 py-2 text-right font-bold">{formatearCantidad(entregada(r))}</td>
              <td className="px-3 py-2 text-right">{formatCurrency(r.precioUnitario, currency)}</td>
              <td className="py-2 pl-3 text-right font-medium text-slate-800">
                {formatCurrency(entregada(r) * r.precioUnitario, currency)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="pt-3 text-right text-sm font-bold text-slate-500">
              Total entregado (con IVA)
            </td>
            <td className="pt-3 text-right text-base font-extrabold text-slate-900">
              {formatCurrency(total, currency)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** El remito, los recibos y la factura de una entrega en el momento, juntos (SPEC-CALLE-002 D15). */
function PapelesDeLaEntrega({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
  const entrega = pedido.entregadoEnElMomento;
  if (!entrega) return null;
  const papel = "flex flex-wrap items-center justify-between gap-2 py-2 text-sm";
  const link = "font-bold text-[#0066FF] hover:underline";
  return (
    <Tarjeta titulo="Entregado en el momento">
      <div data-testid="papeles-de-la-entrega">
        <p className="text-sm text-slate-600">
          {entrega.por ? `Lo entregó ${entrega.por}` : "Entregado"}
          {entrega.fecha && ` el ${formatearFechaHora(entrega.fecha)}`}.
        </p>
        <ul className="mt-2 divide-y divide-slate-100">
          {entrega.remito && (
            <li className={papel}>
              <Link href={`/comprobantes/${entrega.remito.id}`} className={link}>
                Remito N.º {entrega.remito.numero}
              </Link>
              <span className="font-bold text-slate-800">{formatCurrency(entrega.remito.total, currency)}</span>
            </li>
          )}
          {entrega.cobros.map((c) => (
            <li key={c.id} className={papel}>
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/comprobantes/${c.id}`} className={link}>
                  Recibo N.º {c.numero}
                </Link>
                <Chip size="sm" variant="flat" color={c.rendido ? "success" : "warning"}>
                  {c.rendido ? "Rendido" : "A rendir"}
                </Chip>
              </span>
              <span className="font-bold text-slate-800">{formatCurrency(c.total, currency)}</span>
            </li>
          ))}
          <li className={papel}>
            {pedido.venta ? (
              <>
                <Link href={`/comprobantes/${pedido.venta.comprobanteId}`} className={link}>
                  {pedido.venta.tipo} {pedido.venta.numero}
                </Link>
                <span className="font-bold text-slate-800">{formatCurrency(pedido.venta.total, currency)}</span>
              </>
            ) : (
              <span className="text-slate-500">Factura: falta hacerla en la caja</span>
            )}
          </li>
        </ul>
        {entrega.papelesPendientes && pedido.venta && (
          <p role="status" className="mt-2 text-sm font-medium text-amber-700">
            Falta llevarle la factura al cliente: el preventista la ve en la próxima visita.
          </p>
        )}
      </div>
    </Tarjeta>
  );
}

/** Los renglones con lo pedido, lo reservado y lo que quedó "a reponer". */
function TablaRenglones({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
  if (pedido.entregadoEnElMomento) return <TablaEntregado pedido={pedido} />;
  // Solo un pedido pendiente tiene reserva; en revisión todavía no, y cerrado ya se liberó
  const conReserva = pedido.estado === "PENDIENTE";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            <th className="py-2 pr-3">Artículo</th>
            <th className="px-3 py-2 text-right">Pedido</th>
            <th className="px-3 py-2 text-right">Reservado</th>
            <th className="px-3 py-2 text-right">A reponer</th>
            <th className="px-3 py-2 text-right">Precio</th>
            <th className="py-2 pl-3 text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {pedido.renglones.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 align-top">
              <td className="py-2 pr-3">
                <span className="font-semibold text-slate-800">{r.descripcion}</span>
                <span className="block text-[11px] text-slate-400">
                  Cód. {r.codigo} · {r.unidad}
                  {r.unidadesPorBulto > 1 ? ` (${r.unidadesPorBulto} u.)` : ""}
                </span>
              </td>
              <td className="px-3 py-2 text-right font-medium text-slate-700">{formatearCantidad(r.cantidad)}</td>
              <td className="px-3 py-2 text-right text-slate-700">
                {conReserva ? formatearCantidad(r.reservada) : "—"}
              </td>
              <td className="px-3 py-2 text-right">
                {r.aReponer > 0 ? (
                  <span className="font-semibold text-amber-600">{formatearCantidad(r.aReponer)}</span>
                ) : (
                  <span className="text-slate-300">—</span>
                )}
              </td>
              <td className="px-3 py-2 text-right text-slate-700">{formatCurrency(r.precioUnitario, currency)}</td>
              <td className="py-2 pl-3 text-right font-medium text-slate-800">
                {formatCurrency(r.subtotal, currency)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} className="pt-3 text-right text-sm font-bold text-slate-500">
              Total (con IVA)
            </td>
            <td className="pt-3 text-right text-base font-extrabold text-slate-900">
              {formatCurrency(pedido.total, currency)}
            </td>
          </tr>
        </tfoot>
      </table>
      {pedido.estado === "EN_REVISION" && (
        <p className="mt-2 text-[11px] text-slate-400">
          Todavía no hay nada reservado: al aceptar se reserva lo que haya y lo que falte queda a reponer.
        </p>
      )}
    </div>
  );
}

export function PedidoDetalle({ id }: { id: number }) {
  const { data: pedido, isLoading, isError, error, refetch } = usePedidoDetalle(id);
  const { esProveedor, puedeEscribir, puedeAnular } = usePermisoPedidos();
  const { puedeEscribir: puedeEntregar } = usePermisoEntregas();
  // Si el usuario no puede leer el perfil (es solo del administrador) no se sabe: se ofrece
  // igual y la API rechaza el retiro si el proveedor no lo ofrece (R11)
  const perfil = usePerfilProveedor().query;
  const permiteRetiro = perfil.isError || (perfil.data?.perfil.permiteRetiro ?? false);
  const aceptar = useAceptarPedido();
  const cambiarEntrega = useCambiarFormaEntrega();
  const volverAReservar = useVolverAReservar();
  const router = useRouter();
  const [rechazando, setRechazando] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [entregando, setEntregando] = useState<PedidoParaEntregarEnLocal | null>(null);
  // Los pendientes para la caja solo existen en un pedido ya facturado (entrega o anulación)
  const { data: pendientes = [] } = usePendientesDelPedido(
    pedido?.id ?? null,
    esProveedor && !!pedido && ESTADOS_CON_FACTURA.includes(pedido.estado),
  );

  if (isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando el pedido…
      </p>
    );
  }
  if (isError || !pedido) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-sm text-red-600" role="alert">
          {error instanceof Error ? error.message : "No se pudo cargar el pedido"}
        </p>
        <Button size="sm" variant="flat" onPress={() => refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const abierto = pedido.estado === "EN_REVISION" || pedido.estado === "PENDIENTE";
  /** Ya lo tiene el cliente (SPEC-CALLE-002): solo queda facturarlo. */
  const entregado = !!pedido.entregadoEnElMomento;
  const nuevaForma = pedido.formaEntrega === "RETIRO" ? "REPARTO" : "RETIRO";
  // Retiro solo si el proveedor lo ofrece (R11); volver a reparto siempre se puede
  const puedeCambiarEntrega = abierto && !entregado && (nuevaForma === "REPARTO" || permiteRetiro);
  const conFactura = ESTADOS_CON_FACTURA.includes(pedido.estado);
  const puedeAnularEste = puedeAnular && sePuedeAnularPedido(pedido.estado);
  const puedeEntregarEste = puedeEntregar && sePuedeEntregarEnLocal(pedido.estado);
  const motivoAnulacion = [...pedido.lineaDeTiempo].reverse().find((e) => e.accion === "ANULAR")?.detalle ?? null;

  const aceptarPedido = async () => {
    try {
      const r = await aceptar.mutateAsync(pedido.id);
      addToast({
        title: "Pedido aceptado",
        description: r.hayAReponer
          ? "Algunos artículos quedaron sin reserva (a reponer)."
          : `${pedido.numeroTexto} quedó pendiente y reservado.`,
        color: r.hayAReponer ? "warning" : "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo aceptar",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  const cambiarForma = async () => {
    try {
      await cambiarEntrega.mutateAsync({ id: pedido.id, formaEntrega: nuevaForma });
      addToast({
        title: nuevaForma === "RETIRO" ? "Ahora es para retirar en el local" : "Ahora es para reparto",
        description: pedido.tienda ? "La tienda recibe el aviso." : undefined,
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo cambiar la entrega",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  /**
   * "Entregar en el local" (D18). Se guarda una copia: al confirmar, el pedido deja de estar
   * facturado y el modal tiene que seguir mostrando el resultado.
   */
  const entregarEnLocal = () =>
    setEntregando({
      pedidoId: pedido.id,
      numero: pedido.numeroTexto,
      cliente: { nombre: pedido.cliente.nombre },
      condicionPago: pedido.condicionPago,
      montoACobrar: pedido.condicionPago === "ANTICIPADO" ? 0 : (pedido.venta?.pago?.pendiente ?? 0),
      renglones: pedido.renglones
        .filter((r) => r.cantidadFacturada > 0)
        .map((r) => ({
          detalleId: r.id,
          articuloId: r.articuloId,
          descripcion: r.descripcion,
          unidad: r.unidad,
          cantidadFacturada: r.cantidadFacturada,
        })),
    });

  /** "Volver a reservar" (D13): reserva lo que alcance; lo que no, queda a reponer. */
  const reservarDeNuevo = async () => {
    try {
      const r = await volverAReservar.mutateAsync(pedido.id);
      const faltantes = r.renglones
        .filter((x) => x.aReponer > 0)
        .map((x) => `${x.descripcion} (${formatearCantidad(x.aReponer)})`);
      addToast({
        title: "Reserva renovada",
        description: r.hayAReponer
          ? `Quedó a reponer: ${faltantes.join(", ")}.`
          : `${pedido.numeroTexto} quedó reservado hasta el ${formatearDiaMes(r.reservaVenceEn)}.`,
        color: r.hayAReponer ? "warning" : "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo volver a reservar",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  /** "Compartir aviso" (D17): abre WhatsApp con el texto ya armado por el servidor. */
  const compartirAviso = () => {
    if (!pedido.textoAviso) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(pedido.textoAviso)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-8 sm:px-6">
      <Link
        href="/portal-proveedor/pedidos"
        className="inline-flex w-fit items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline"
      >
        <ArrowLeft size={16} aria-hidden /> Volver a pedidos
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{pedido.numeroTexto}</h1>
            <EstadoPedidoChip estado={pedido.estado} entregado={entregado} />
            <Chip size="sm" variant="flat">
              {pedido.origen === "PREVENTISTA" || pedido.origen === "AUTOVENTA"
                ? textoOrigen({ origen: pedido.origen, preventista: pedido.creadoPor.usuario ?? undefined })
                : TEXTO_ORIGEN[pedido.origen]}
            </Chip>
          </div>
          <p className="text-xs text-slate-400">
            {pedido.resumen.texto} · Creado el {formatearFechaHora(pedido.fechaCreacion)} por{" "}
            {textoAutorPedido(pedido.creadoPor)}
          </p>
          {pedido.entrega?.texto && !entregado && (
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              {pedido.formaEntrega === "RETIRO" ? (
                <Store size={14} aria-hidden />
              ) : (
                <Truck size={14} aria-hidden />
              )}
              {pedido.entrega.texto}
            </p>
          )}
        </div>

        {(pedido.estado === "FACTURADO" || entregado) && pedido.textoAviso && (
          <Button
            variant="flat"
            startContent={<Share2 size={16} aria-hidden />}
            onPress={compartirAviso}
          >
            Compartir aviso
          </Button>
        )}

        {puedeEntregarEste && (
          <Button
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
            data-testid="entregar-en-local"
            startContent={<PackageCheck size={16} aria-hidden />}
            onPress={entregarEnLocal}
          >
            Entregar en el local
          </Button>
        )}

        {puedeAnularEste && (
          <Button
            color="danger"
            variant="flat"
            data-testid="anular-pedido"
            startContent={<Ban size={16} aria-hidden />}
            onPress={() => setAnulando(true)}
          >
            Anular pedido
          </Button>
        )}

        {puedeEscribir && abierto && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="bg-[#FF6100] font-bold text-white"
              startContent={<Receipt size={16} aria-hidden />}
              onPress={() => router.push(`/ventas?pedido=${pedido.id}`)}
            >
              Generar venta
            </Button>
            {pedido.estado === "EN_REVISION" && (
              <Button
                className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
                startContent={!aceptar.isPending && <Check size={16} aria-hidden />}
                isLoading={aceptar.isPending}
                onPress={aceptarPedido}
              >
                Aceptar
              </Button>
            )}
            {puedeCambiarEntrega && (
              <Button
                variant="flat"
                startContent={
                  nuevaForma === "RETIRO" ? <Store size={16} aria-hidden /> : <Truck size={16} aria-hidden />
                }
                isLoading={cambiarEntrega.isPending}
                onPress={cambiarForma}
              >
                {nuevaForma === "RETIRO" ? "Cambiar a retiro" : "Cambiar a reparto"}
              </Button>
            )}
            {!entregado && (
              <Button
                color="danger"
                variant="flat"
                startContent={<XCircle size={16} aria-hidden />}
                onPress={() => setRechazando(true)}
              >
                Rechazar
              </Button>
            )}
          </div>
        )}
      </header>

      {pedido.estado === "EN_REVISION" && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900"
        >
          <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden />
          <div>
            <p className="text-sm font-bold">
              En revisión
              {pedido.motivoRevision ? `: ${TEXTO_MOTIVO_REVISION[pedido.motivoRevision]}` : ""}
            </p>
            {pedido.detalleRevision && <p className="mt-0.5 text-sm">{pedido.detalleRevision}</p>}
          </div>
        </div>
      )}
      {pedido.estado === "PENDIENTE" && !entregado && pedido.reserva.vencida && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden />
            <div>
              <p className="text-sm font-bold">Reserva vencida el {formatearDiaMes(pedido.reserva.venceEn)}</p>
              <p className="mt-0.5 text-sm">La mercadería volvió al stock disponible. Podés reservarla de nuevo.</p>
            </div>
          </div>
          {puedeEscribir && (
            <Button
              color="danger"
              variant="flat"
              startContent={!volverAReservar.isPending && <RefreshCw size={16} aria-hidden />}
              isLoading={volverAReservar.isPending}
              onPress={reservarDeNuevo}
            >
              Volver a reservar
            </Button>
          )}
        </div>
      )}
      {pedido.estado === "PENDIENTE" && !entregado && !pedido.reserva.vencida && pedido.reserva.venceEn && (
        <p className="text-sm font-medium text-slate-500">
          Reserva hasta el {formatearDiaMes(pedido.reserva.venceEn)}
        </p>
      )}
      {pedido.estado === "RECHAZADO" && (
        <div role="status" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <p className="text-sm font-bold">Rechazado</p>
          {pedido.motivoRechazo && <p className="mt-0.5 text-sm">{pedido.motivoRechazo}</p>}
        </div>
      )}

      {pedido.estado === "ANULADO" && (
        <div role="status" data-testid="aviso-anulado" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-slate-800">
          <p className="text-sm font-bold">Pedido anulado</p>
          {motivoAnulacion && <p className="mt-0.5 text-sm">{motivoAnulacion}</p>}
        </div>
      )}
      {pedido.estado === "NO_ENTREGADO" && (
        <div role="status" data-testid="aviso-no-entregado" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <p className="text-sm font-bold">No se pudo entregar</p>
          <p className="mt-0.5 text-sm">Vuelve a &quot;Para entregar&quot; para una carga nueva, o se puede anular.</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Tarjeta titulo="Cliente">
          <div className="flex flex-col gap-3">
            <Dato etiqueta="Nombre" valor={pedido.cliente.nombre} />
            <Dato etiqueta="Dirección" valor={pedido.cliente.direccion} />
            <Dato etiqueta="Teléfono" valor={pedido.cliente.telefono} />
            <Dato etiqueta="Email" valor={pedido.cliente.mail} />
          </div>
        </Tarjeta>
        <Tarjeta titulo="Entrega">
          <div className="flex flex-col gap-3">
            <Dato etiqueta="Tienda" valor={pedido.tienda?.nombre ?? "No usa PuntoX"} />
            <Dato etiqueta="Forma de entrega" valor={TEXTO_FORMA_ENTREGA[pedido.formaEntrega]} />
            {pedido.entrega?.zonaNombre && <Dato etiqueta="Zona de reparto" valor={pedido.entrega.zonaNombre} />}
            <Dato
              etiqueta="Sucursal de entrega"
              valor={
                pedido.sucursalEntrega
                  ? [pedido.sucursalEntrega.nombre, pedido.sucursalEntrega.direccion].filter(Boolean).join(" · ")
                  : null
              }
            />
            <Dato etiqueta="Depósito" valor={pedido.deposito.nombre} />
          </div>
        </Tarjeta>
        <Tarjeta titulo="Pago">
          <div className="flex flex-col gap-3">
            <Dato etiqueta="Condición de pago" valor={TEXTO_CONDICION_PAGO[pedido.condicionPago]} />
            {pedido.notasTienda && <Dato etiqueta="Notas de la tienda" valor={pedido.notasTienda} />}
            {pedido.notasProveedor && <Dato etiqueta="Notas internas" valor={pedido.notasProveedor} />}
            {pedido.aceptadoPor && (
              <Dato
                etiqueta="Aceptado"
                valor={`${formatearFechaHora(pedido.fechaAceptacion)} · ${textoAutorPedido(pedido.aceptadoPor)}`}
              />
            )}
          </div>
        </Tarjeta>
      </div>

      <PapelesDeLaEntrega pedido={pedido} />

      <TarjetaFactura pedido={pedido} />

      <RecepcionDeLaTienda pedido={pedido} />

      <EntregaDelPedido
        eventos={pedido.lineaDeTiempo}
        pendientes={pendientes}
        enLaCalle={pedido.entregaEnLaCalle}
      />

      <Tarjeta titulo="Artículos">
        {conFactura ? <TablaFacturado pedido={pedido} /> : <TablaRenglones pedido={pedido} />}
      </Tarjeta>

      <Tarjeta titulo="Línea de tiempo">
        <LineaDeTiempo eventos={pedido.lineaDeTiempo} />
      </Tarjeta>

      <EntregarEnLocalModal pedido={entregando} onClose={() => setEntregando(null)} />

      <AnularPedidoModal
        pedido={
          anulando
            ? {
                id: pedido.id,
                numeroTexto: pedido.numeroTexto,
                cliente: pedido.cliente.nombre,
                total: pedido.venta?.total ?? pedido.total,
                esDevolucion: pedido.venta?.tipo === "Presupuesto" || pedido.venta?.tipo === "Remito",
              }
            : null
        }
        onClose={() => setAnulando(false)}
      />

      <RechazarPedidoModal
        pedido={
          rechazando
            ? { id: pedido.id, numeroTexto: pedido.numeroTexto, cliente: pedido.cliente.nombre }
            : null
        }
        onClose={() => setRechazando(false)}
      />
    </div>
  );
}
