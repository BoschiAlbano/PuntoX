"use client";

/** Confirmación de Cancelar y Aplicar ahora. El botón de salida dice "Volver": "Cancelar" es una de las acciones. */
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { modalMotionProps } from "@/lib/motionConfig";
import type { TextosConfirmacion } from "./textos";

interface Props {
  textos: TextosConfirmacion;
  peligro: boolean;
  isLoading: boolean;
  error: string | null;
  onConfirmar: () => void;
  onClose: () => void;
}

export function ConfirmarCambioModal({ textos, peligro, isLoading, error, onConfirmar, onClose }: Props) {
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isLoading) onClose();
      }}
      isDismissable={!isLoading}
      hideCloseButton={isLoading}
      placement="center"
      backdrop="opaque"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        <ModalHeader>
          <span className="pr-6 text-lg font-extrabold leading-tight text-slate-800">{textos.titulo}</span>
        </ModalHeader>
        <ModalBody>
          <p className="text-sm text-slate-600">{textos.descripcion}</p>
          {textos.aviso && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm font-medium text-amber-800">
              {textos.aviso}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={isLoading}>
            Volver
          </Button>
          <Button
            color={peligro ? "danger" : "primary"}
            className="font-bold"
            onPress={onConfirmar}
            isLoading={isLoading}
          >
            {textos.boton}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
