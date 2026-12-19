"use client";

/** Confirmación corta de una acción de la carga ("Salió", "Quitar de la carga"). */
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";

interface Props {
  isOpen: boolean;
  titulo: string;
  descripcion: string;
  textoConfirmar: string;
  isLoading?: boolean;
  /** Mensaje de error de la última vez que se intentó. */
  error?: string | null;
  onConfirmar: () => void;
  onClose: () => void;
}

export function ConfirmarAccionModal({
  isOpen,
  titulo,
  descripcion,
  textoConfirmar,
  isLoading = false,
  error,
  onConfirmar,
  onClose,
}: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      isDismissable={!isLoading}
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        <ModalHeader>
          <span className="text-lg font-extrabold text-slate-800 leading-none">{titulo}</span>
        </ModalHeader>
        <ModalBody>
          <p className="text-sm text-slate-600">{descripcion}</p>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={isLoading}>
            Cancelar
          </Button>
          <Button color="primary" className="font-bold" onPress={onConfirmar} isLoading={isLoading}>
            {textoConfirmar}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
