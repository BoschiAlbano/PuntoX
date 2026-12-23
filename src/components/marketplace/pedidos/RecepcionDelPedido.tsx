"use client";

/**
 * La recepción en el detalle de un pedido de la tienda (SPEC-PROV-009, §5.4, D1, D15, D16, TIENDA-6).
 *
 * - Antes de confirmar (en reparto, entregado o entregado parcial): "Contar / Confirmar recepción"
 *   que lleva a la pantalla de recepción, y "Conteo guardado el …" si ya se contó.
 * - Después de confirmar: "Recibido el 05/12" con el link a la cuenta corriente del proveedor (o la
 *   aclaración de que se marcó sin cargar la compra), el estado de la diferencia y, si el proveedor
 *   registró algo que la tienda todavía no, "Registrar pago" y "Registrar nota de crédito" con el
 *   saldo "Según Distribuidora Norte".
 *
 * Los datos salen de `GET /api/marketplace/pedidos/[id]/recepcion`. Si falla o el pedido todavía no
 * se puede recibir, el bloque no se muestra: el resto del detalle sigue igual.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, addToast } from "@heroui/react";
import { ClipboardCheck, ExternalLink, PackageCheck } from "lucide-react";
import type { PedidoTiendaDetalleDto } from "@/hooks/useMarketplace";
import {
  useRecepcionDelPedido,
  type NcPendienteDto,
  type PagoPendienteDto,
} from "@/hooks/useRecepcionTienda";
import { usePuedeEscribirMarketplace } from "@/hooks/useMarketplace";
import { formatearPesos } from "@/lib/pedidos/numero";
import { formatearFecha, formatearFechaHora } from "../presentacion";
import { RegistrarNotaCreditoModal } from "./RegistrarNotaCreditoModal";
import { RegistrarPagoModal } from "./RegistrarPagoModal";
import {
  colorEstadoDiferencia,
  ESTADOS_PARA_RECIBIR,
  textoDiferenciaDetalle,
  urlCuentaCorrienteProveedor,
} from "./presentacion";

/** URL de la pantalla de recepción (la hace la tarea de la pantalla de recepción). */
export const urlRecepcion = (pedidoId: number) => `/compras/marketplace/pedidos/${pedidoId}/recepcion`;

/** Estados en los que se busca la recepción: los que se reciben y el anulado después de recibir. */
const ESTADOS_CON_RECEPCION = [...ESTADOS_PARA_RECIBIR, "ANULADO"] as const;

interface Props {
  pedido: Pick<PedidoTiendaDetalleDto, "id" | "numeroTexto" | "estado" | "proveedor">;
}

export function RecepcionDelPedido({ pedido }: Props) {
  const puedeEscribir = usePuedeEscribirMarketplace();
  const aplica = (ESTADOS_CON_RECEPCION as readonly string[]).includes(pedido.estado);
  const { data } = useRecepcionDelPedido(pedido.id, aplica);
  const [pagando, setPagando] = useState<PagoPendienteDto | null>(null);
  const [registrandoNc, setRegistrandoNc] = useState<NcPendienteDto | null>(null);

  if (!aplica || !data) return null;
  const { pantalla, pendientes } = data;
  const recepcion = pantalla.pedido;

  // ------------------------------------------------------------------ antes de confirmar
  if (!recepcion.recepcionConfirmada) {
    if (!(ESTADOS_PARA_RECIBIR as readonly string[]).includes(pedido.estado)) return null;
    return (
      <section
        data-testid="recepcion-pendiente"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"
      >
        <div className="flex min-w-0 items-start gap-3">
          <ClipboardCheck size={20} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
          <div className="min-w-0">
            <p className="font-extrabold text-slate-800">
              {pedido.estado === "EN_REPARTO"
                ? "Tu pedido está en camino"
                : "Todavía no confirmaste la recepción"}
            </p>
            <p className="text-sm text-slate-600">
              {pedido.estado === "EN_REPARTO"
                ? "Cuando llegue, contá lo que recibiste y confirmalo: el stock sube recién ahí."
                : "Contá lo que recibiste y confirmalo: el stock sube recién ahí."}
            </p>
            {pantalla.conteo.guardado && (
              <p data-testid="conteo-guardado" className="mt-1 text-sm font-bold text-slate-700">
                {pantalla.conteo.fecha
                  ? `Conteo guardado el ${formatearFechaHora(pantalla.conteo.fecha)}`
                  : "Conteo guardado"}
              </p>
            )}
          </div>
        </div>
        {puedeEscribir && (
          <Button
            as={Link}
            href={urlRecepcion(pedido.id)}
            color="primary"
            startContent={<PackageCheck size={16} aria-hidden />}
          >
            Contar / Confirmar recepción
          </Button>
        )}
      </section>
    );
  }

  // ------------------------------------------------------------------ después de confirmar
  const local = pantalla.proveedor.local;
  const sinCompra = recepcion.comprobanteCompraId === null;
  const ncDiferencia = pantalla.notasCredito.find((n) => n.origen === "DIFERENCIA");
  const hayPendientes = !!pendientes && (!!pendientes.pago || pendientes.notasCredito.length > 0);

  return (
    <section
      data-testid="recepcion-confirmada"
      className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <PackageCheck size={20} className="mt-0.5 shrink-0 text-sky-700" aria-hidden />
          <div className="min-w-0">
            <p data-testid="recibido-el" className="font-extrabold text-slate-800">
              Recibido el {formatearFecha(recepcion.fechaRecepcion)}
            </p>
            {sinCompra ? (
              <p data-testid="sin-compra" className="text-sm text-slate-600">
                Lo marcaste como recibido sin cargar la compra: no se movió el stock ni la cuenta
                corriente.
              </p>
            ) : (
              local && (
                <Link
                  href={urlCuentaCorrienteProveedor(local)}
                  data-testid="link-cuenta-corriente"
                  className="inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline"
                >
                  Ver la cuenta corriente de {local.razonSocial}
                  <ExternalLink size={12} aria-hidden />
                </Link>
              )
            )}
          </div>
        </div>
        {recepcion.estadoDiferencia && (
          <Chip
            size="sm"
            variant="flat"
            color={colorEstadoDiferencia(recepcion.estadoDiferencia)}
            data-testid="estado-diferencia"
          >
            {`Diferencia: ${textoDiferenciaDetalle(recepcion.estadoDiferencia, {
              numeroNc: ncDiferencia?.numeroTexto,
              comentario: recepcion.comentarioRechazo,
            })}`}
          </Chip>
        )}
      </div>

      {pendientes && (
        <p data-testid="saldo-segun-proveedor" className="text-sm font-medium text-slate-700">
          Según {pendientes.saldoSegunProveedor.proveedor ?? pendientes.proveedor ?? "el proveedor"}:{" "}
          <strong>{formatearPesos(pendientes.saldoSegunProveedor.saldo)}</strong>
        </p>
      )}

      {hayPendientes && pendientes && (
        <ul data-testid="pendientes-de-registro" className="flex flex-col gap-2">
          {pendientes.pago && (
            <li
              data-testid="pago-pendiente"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-sm"
            >
              <span className="text-slate-700">
                {pendientes.proveedor ?? "El proveedor"} registró un cobro de{" "}
                <strong>{formatearPesos(pendientes.pago.monto)}</strong> ({pendientes.pago.medio}) que
                todavía no registraste.
              </span>
              {puedeEscribir && (
                <Button size="sm" color="primary" onPress={() => setPagando(pendientes.pago)}>
                  Registrar pago
                </Button>
              )}
            </li>
          )}
          {pendientes.notasCredito.map((nc) => (
            <li
              key={nc.id}
              data-testid={`nc-pendiente-${nc.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-sm"
            >
              <span className="text-slate-700">
                {nc.tipoTexto} <strong>{nc.numeroTexto}</strong> por{" "}
                <strong>{formatearPesos(nc.total)}</strong> que todavía no registraste.
              </span>
              {puedeEscribir && (
                <Button size="sm" color="primary" variant="flat" onPress={() => setRegistrandoNc(nc)}>
                  Registrar nota de crédito
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <RegistrarPagoModal
        pedidoId={pedido.id}
        proveedor={pendientes?.proveedor ?? pedido.proveedor.nombre}
        pago={pagando}
        onClose={() => setPagando(null)}
        onRegistrado={() =>
          addToast({ title: "Pago registrado", description: "Quedó en la cuenta del proveedor.", color: "success" })
        }
      />
      <RegistrarNotaCreditoModal
        pedidoId={pedido.id}
        proveedor={pendientes?.proveedor ?? pedido.proveedor.nombre}
        nc={registrandoNc}
        onClose={() => setRegistrandoNc(null)}
        onRegistrada={() =>
          addToast({
            title: "Nota de crédito registrada",
            description: "Bajó lo que le debés al proveedor.",
            color: "success",
          })
        }
      />
    </section>
  );
}
