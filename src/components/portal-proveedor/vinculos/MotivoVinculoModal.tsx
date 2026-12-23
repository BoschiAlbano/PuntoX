"use client";

/**
 * Modal con el motivo para rechazar (opcional), suspender o bloquear (obligatorio)
 * un vínculo (SPEC-PROV-003, D2, D8, D9). La tienda ve el motivo.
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
import { ShieldAlert } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { useCambiarVinculo, type AccionVinculo } from "./useVinculos";

export type AccionConMotivo = Extract<AccionVinculo, "RECHAZAR" | "SUSPENDER" | "BLOQUEAR">;

const MOTIVO_MAX = 500;

const TEXTOS: Record<
  AccionConMotivo,
  {
    titulo: string;
    ayuda: string;
    confirmar: string;
    exito: string;
    obligatorio: boolean;
  }
> = {
  RECHAZAR: {
    titulo: "Rechazar solicitud",
    ayuda: "La tienda va a ver el motivo, si lo escribís.",
    confirmar: "Rechazar",
    exito: "Solicitud rechazada",
    obligatorio: false,
  },
  SUSPENDER: {
    titulo: "Suspender vínculo",
    ayuda:
      "Los pedidos nuevos de la tienda van a revisión. Lo ya facturado sigue su camino. La tienda ve el motivo.",
    confirmar: "Suspender",
    exito: "Vínculo suspendido",
    obligatorio: true,
  },
  BLOQUEAR: {
    titulo: "Bloquear vínculo",
    ayuda:
      "La tienda no puede hacer pedidos nuevos. Lo ya facturado sigue su camino. La tienda ve el motivo.",
    confirmar: "Bloquear",
    exito: "Vínculo bloqueado",
    obligatorio: true,
  },
};

interface Props {
  /** Qué hacer y con qué vínculo; `null` cierra el modal. */
  destino: { accion: AccionConMotivo; vinculoId: number; tienda: string } | null;
  onClose: () => void;
}

function Contenido({
  destino,
  onClose,
}: {
  destino: NonNullable<Props["destino"]>;
  onClose: () => void;
}) {
  const textos = TEXTOS[destino.accion];
  const cambiar = useCambiarVinculo();
  const [motivo, setMotivo] = useState("");
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const motivoLimpio = motivo.trim();
  const puedeConfirmar = !textos.obligatorio || motivoLimpio.length > 0;

  const confirmar = async () => {
    setMensajeError(null);
    try {
      await cambiar.mutateAsync({
        id: destino.vinculoId,
        accion: destino.accion,
        ...(motivoLimpio ? { motivo: motivoLimpio } : {}),
      });
      addToast({ title: textos.exito, description: destino.tienda, color: "success" });
      onClose();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo completar la acción");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 shrink-0">
          <ShieldAlert size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            {textos.titulo}
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">{destino.tienda}</p>
        </div>
      </ModalHeader>
      <ModalBody>
        <p className="text-sm text-slate-500">{textos.ayuda}</p>
        <Textarea
          label={textos.obligatorio ? "Motivo *" : "Motivo (opcional)"}
          placeholder="Por ejemplo: deuda vencida"
          value={motivo}
          onValueChange={setMotivo}
          maxLength={MOTIVO_MAX}
          minRows={3}
          isRequired={textos.obligatorio}
          description={`${motivo.length}/${MOTIVO_MAX}`}
        />
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={cambiar.isPending}>
          Cancelar
        </Button>
        <Button
          className="bg-rose-500 hover:bg-rose-600 text-white font-bold"
          onPress={confirmar}
          isLoading={cambiar.isPending}
          isDisabled={!puedeConfirmar}
        >
          {textos.confirmar}
        </Button>
      </ModalFooter>
    </>
  );
}

export function MotivoVinculoModal({ destino, onClose }: Props) {
  return (
    <Modal
      isOpen={destino !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={{
        backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
        wrapper: "z-[1000]",
        base: "font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100 max-w-md",
        header: "border-b border-slate-100 pb-4 pt-5 px-6",
        body: "py-5 px-6",
        footer: "border-t border-slate-100 py-4 px-6",
        closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
      }}
    >
      <ModalContent>
        {destino && (
          <Contenido
            key={`${destino.accion}-${destino.vinculoId}`}
            destino={destino}
            onClose={onClose}
          />
        )}
      </ModalContent>
    </Modal>
  );
}
