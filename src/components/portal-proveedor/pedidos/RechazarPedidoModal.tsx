"use client";

/**
 * Modal para rechazar un pedido con el motivo (obligatorio) (SPEC-PROV-005, D8, §5.4).
 * La tienda ve el motivo y se libera lo reservado.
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
import { XCircle } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { useRechazarPedido } from "./usePedidosProveedor";

/** Largo máximo del motivo (igual que el schema del servidor). */
export const MOTIVO_RECHAZO_MAX = 500;

interface Props {
  /** Pedido a rechazar; `null` cierra el modal. */
  pedido: { id: number; numeroTexto: string; cliente: string } | null;
  onClose: () => void;
  /** Se llama después de rechazar. */
  onRechazado?: () => void;
}

function Contenido({
  pedido,
  onClose,
  onRechazado,
}: {
  pedido: NonNullable<Props["pedido"]>;
  onClose: () => void;
  onRechazado?: () => void;
}) {
  const rechazar = useRechazarPedido();
  const [motivo, setMotivo] = useState("");
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const motivoLimpio = motivo.trim();

  const confirmar = async () => {
    setMensajeError(null);
    try {
      await rechazar.mutateAsync({ id: pedido.id, motivo: motivoLimpio });
      addToast({
        title: "Pedido rechazado",
        description: `${pedido.numeroTexto} · ${pedido.cliente}`,
        color: "success",
      });
      onClose();
      onRechazado?.();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo rechazar el pedido");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 shrink-0">
          <XCircle size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">Rechazar pedido</span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {pedido.numeroTexto} · {pedido.cliente}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        <p className="text-sm text-slate-500">
          La tienda va a ver el motivo y se libera lo que estaba reservado.
        </p>
        <Textarea
          label="Motivo *"
          placeholder="Por ejemplo: no tenemos reparto en esa zona"
          value={motivo}
          onValueChange={setMotivo}
          maxLength={MOTIVO_RECHAZO_MAX}
          minRows={3}
          isRequired
          description={`${motivo.length}/${MOTIVO_RECHAZO_MAX}`}
        />
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={rechazar.isPending}>
          Cancelar
        </Button>
        <Button
          className="bg-rose-500 hover:bg-rose-600 text-white font-bold"
          onPress={confirmar}
          isLoading={rechazar.isPending}
          isDisabled={motivoLimpio.length === 0}
        >
          Rechazar pedido
        </Button>
      </ModalFooter>
    </>
  );
}

export function RechazarPedidoModal({ pedido, onClose, onRechazado }: Props) {
  return (
    <Modal
      isOpen={pedido !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        {pedido && <Contenido key={pedido.id} pedido={pedido} onClose={onClose} onRechazado={onRechazado} />}
      </ModalContent>
    </Modal>
  );
}
