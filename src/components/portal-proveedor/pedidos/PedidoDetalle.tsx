"use client";

/**
 * Detalle de un pedido del proveedor (SPEC-PROV-005, §5.4, D8, D17, D19): cliente, tienda y
 * sucursal de entrega, condición de pago, renglones (pedido, reservado, a reponer), motivo
 * y detalle de la revisión, línea de tiempo completa y las acciones "Aceptar", "Rechazar" y
 * "Cambiar a retiro/reparto". Escribir pide `pedidos_b2b:set`.
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, Chip, addToast } from "@heroui/react";
import { AlertTriangle, ArrowLeft, Check, Truck, Store, XCircle } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { usePerfilProveedor } from "@/components/portal-proveedor/usePerfilProveedor";
import { EstadoPedidoChip } from "./EstadoPedidoChip";
import { LineaDeTiempo, textoAutorPedido } from "./LineaDeTiempo";
import { RechazarPedidoModal } from "./RechazarPedidoModal";
import {
  TEXTO_CONDICION_PAGO,
  TEXTO_FORMA_ENTREGA,
  TEXTO_MOTIVO_REVISION,
  TEXTO_ORIGEN,
  formatearCantidad,
  formatearFechaHora,
  type PedidoDetalle as PedidoDetalleDto,
} from "./tipos";
import {
  useAceptarPedido,
  useCambiarFormaEntrega,
  usePedidoDetalle,
  usePermisoPedidos,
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

/** Los renglones con lo pedido, lo reservado y lo que quedó "a reponer". */
function TablaRenglones({ pedido }: { pedido: PedidoDetalleDto }) {
  const currency = useCurrency();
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
  const { puedeEscribir } = usePermisoPedidos();
  // Si el usuario no puede leer el perfil (es solo del administrador) no se sabe: se ofrece
  // igual y la API rechaza el retiro si el proveedor no lo ofrece (R11)
  const perfil = usePerfilProveedor().query;
  const permiteRetiro = perfil.isError || (perfil.data?.perfil.permiteRetiro ?? false);
  const aceptar = useAceptarPedido();
  const cambiarEntrega = useCambiarFormaEntrega();
  const [rechazando, setRechazando] = useState(false);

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
  const nuevaForma = pedido.formaEntrega === "RETIRO" ? "REPARTO" : "RETIRO";
  // Retiro solo si el proveedor lo ofrece (R11); volver a reparto siempre se puede
  const puedeCambiarEntrega = abierto && (nuevaForma === "REPARTO" || permiteRetiro);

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
            <EstadoPedidoChip estado={pedido.estado} />
            <Chip size="sm" variant="flat">
              {TEXTO_ORIGEN[pedido.origen]}
            </Chip>
          </div>
          <p className="text-xs text-slate-400">
            {pedido.resumen.texto} · Creado el {formatearFechaHora(pedido.fechaCreacion)} por{" "}
            {textoAutorPedido(pedido.creadoPor)}
          </p>
        </div>

        {puedeEscribir && abierto && (
          <div className="flex flex-wrap items-center gap-2">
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
            <Button
              color="danger"
              variant="flat"
              startContent={<XCircle size={16} aria-hidden />}
              onPress={() => setRechazando(true)}
            >
              Rechazar
            </Button>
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
      {pedido.estado === "RECHAZADO" && (
        <div role="status" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <p className="text-sm font-bold">Rechazado</p>
          {pedido.motivoRechazo && <p className="mt-0.5 text-sm">{pedido.motivoRechazo}</p>}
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

      <Tarjeta titulo="Artículos">
        <TablaRenglones pedido={pedido} />
      </Tarjeta>

      <Tarjeta titulo="Línea de tiempo">
        <LineaDeTiempo eventos={pedido.lineaDeTiempo} />
      </Tarjeta>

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
