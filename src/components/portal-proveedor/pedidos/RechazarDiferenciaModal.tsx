"use client";

/**
 * "Rechazar" la diferencia que informó la tienda (SPEC-PROV-009, D11): el comentario es obligatorio
 * (hasta 500 caracteres) y la tienda lo ve. No se emite nada: la deuda de la tienda no cambia.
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
import { useRechazarDiferencia } from "./usePedidosProveedor";

/** Largo máximo del comentario (igual que el schema del servidor). */
export const COMENTARIO_RECHAZO_DIFERENCIA_MAX = 500;

interface Props {
  /** Pedido con la diferencia; `null` cierra el modal. */
  pedido: { id: number; numeroTexto: string; cliente: string } | null;
  onClose: () => void;
}

function Contenido({ pedido, onClose }: { pedido: NonNullable<Props["pedido"]>; onClose: () => void }) {
  const rechazar = useRechazarDiferencia();
  const [comentario, setComentario] = useState("");
  const comentarioLimpio = comentario.trim();

  const confirmar = async () => {
    try {
      await rechazar.mutateAsync({ id: pedido.id, comentario: comentarioLimpio });
      addToast({
        title: "Diferencia rechazada",
        description: `${pedido.numeroTexto} · ${pedido.cliente}`,
        color: "success",
      });
      onClose();
    } catch (e) {
      addToast({
        title: "No se pudo rechazar la diferencia",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 shrink-0">
          <XCircle size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">Rechazar la diferencia</span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {pedido.numeroTexto} · {pedido.cliente}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        <p className="text-sm text-slate-500">
          La tienda va a ver tu comentario y su deuda no cambia: no se emite ninguna nota de crédito.
        </p>
        <Textarea
          label="Comentario *"
          placeholder="Por ejemplo: la caja salió sana, consta en la hoja firmada"
          value={comentario}
          onValueChange={setComentario}
          maxLength={COMENTARIO_RECHAZO_DIFERENCIA_MAX}
          minRows={3}
          isRequired
          description={`${comentario.length}/${COMENTARIO_RECHAZO_DIFERENCIA_MAX}`}
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={rechazar.isPending}>
          Cancelar
        </Button>
        <Button
          className="bg-rose-500 hover:bg-rose-600 text-white font-bold"
          onPress={confirmar}
          isLoading={rechazar.isPending}
          isDisabled={comentarioLimpio.length === 0}
        >
          Rechazar la diferencia
        </Button>
      </ModalFooter>
    </>
  );
}

export function RechazarDiferenciaModal({ pedido, onClose }: Props) {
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
