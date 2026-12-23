"use client";

/**
 * "Anular pedido" (SPEC-PROV-008, D7, D15): confirma con un motivo opcional, acredita el total de
 * la factura con una NC (o una devolución, si se facturó con presupuesto o remito) y deja el pedido
 * `ANULADO`. Después muestra lo que pasó: la NC con lo que dijo ARCA o, si no hay caja del depósito
 * o la factura no tiene CAE, "La NC quedó pendiente para la caja".
 */
import { useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Textarea,
  addToast,
} from "@heroui/react";
import { Ban, CheckCircle2, Clock } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { ResultadoNotaCredito } from "./ResultadoNotaCredito";
import type { ResultadoAnularPedido } from "./tipos";
import { useAnularPedido } from "./usePedidosProveedor";

/** Largo máximo del motivo (igual que el schema del servidor). */
export const MOTIVO_ANULACION_MAX = 200;

/** Lo que dejó la anulación: la NC con el resultado de ARCA y/o el pendiente para la caja. */
export function ResultadoAnulacion({ resultado }: { resultado: ResultadoAnularPedido }) {
  const nc = resultado.notaCredito;
  const pendiente = resultado.pendiente;
  return (
    <div role="status" data-testid="resultado-anulacion" className="flex flex-col gap-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-slate-700">
        <CheckCircle2 size={18} className="text-emerald-600" aria-hidden /> El pedido quedó anulado
      </p>
      {nc && <ResultadoNotaCredito nc={nc} testId="anulacion-nc" />}
      {pendiente && (
        <p
          data-testid="anulacion-pendiente"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900"
        >
          <Clock size={16} className="mt-0.5 shrink-0" aria-hidden />
          {pendiente.esperaArca
            ? "La NC quedó pendiente para la caja: la factura todavía no tiene CAE, se emite cuando ARCA la autorice."
            : "La NC quedó pendiente para la caja."}
        </p>
      )}
    </div>
  );
}

interface Props {
  /** Pedido a anular; `null` cierra el modal. */
  pedido: { id: number; numeroTexto: string; cliente: string; total: number; esDevolucion?: boolean } | null;
  onClose: () => void;
}

function Contenido({ pedido, onClose }: { pedido: NonNullable<Props["pedido"]>; onClose: () => void }) {
  const anular = useAnularPedido();
  const [motivo, setMotivo] = useState("");
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoAnularPedido | null>(null);
  const motivoLimpio = motivo.trim();
  const acreditacion = pedido.esDevolucion ? "una devolución" : "una nota de crédito";

  const confirmar = async () => {
    setMensajeError(null);
    try {
      const r = await anular.mutateAsync({ id: pedido.id, ...(motivoLimpio ? { motivo: motivoLimpio } : {}) });
      setResultado(r);
      addToast({
        title: "Pedido anulado",
        description: r.pendiente ? "La NC quedó pendiente para la caja" : `${pedido.numeroTexto} · ${pedido.cliente}`,
        color: r.pendiente ? "warning" : "success",
      });
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo anular el pedido");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 shrink-0">
          <Ban size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            {resultado ? "Pedido anulado" : "Anular pedido"}
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {pedido.numeroTexto} · {pedido.cliente}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        {resultado ? (
          <ResultadoAnulacion resultado={resultado} />
        ) : (
          <>
            <p data-testid="anular-aviso" className="text-sm text-slate-600">
              Se emite {acreditacion} por el total del pedido ({formatearPesos(pedido.total)}), la mercadería vuelve al
              depósito y el pedido queda anulado. No se anula la factura. La tienda recibe el aviso.
            </p>
            <Textarea
              label="Motivo (opcional)"
              placeholder="Por ejemplo: el cliente canceló el pedido"
              value={motivo}
              onValueChange={setMotivo}
              maxLength={MOTIVO_ANULACION_MAX}
              minRows={2}
              description={`${motivo.length}/${MOTIVO_ANULACION_MAX}`}
            />
            {mensajeError && (
              <p role="alert" className="text-sm text-red-600">
                {mensajeError}
              </p>
            )}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        {resultado ? (
          <Button color="primary" className="font-bold" onPress={onClose}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="flat" onPress={onClose} isDisabled={anular.isPending}>
              Cancelar
            </Button>
            <Button
              className="bg-rose-500 hover:bg-rose-600 text-white font-bold"
              onPress={confirmar}
              isLoading={anular.isPending}
            >
              Anular pedido
            </Button>
          </>
        )}
      </ModalFooter>
    </>
  );
}

export function AnularPedidoModal({ pedido, onClose }: Props) {
  return (
    <Modal
      isOpen={pedido !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>{pedido && <Contenido key={pedido.id} pedido={pedido} onClose={onClose} />}</ModalContent>
    </Modal>
  );
}
