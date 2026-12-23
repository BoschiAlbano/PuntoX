"use client";

/**
 * Borrar una asociación (SPEC-PROV-009, D13): pide confirmación. Las próximas recepciones de ese
 * artículo vuelven a preguntar con cuál de los tuyos se asocia; las ya confirmadas no cambian.
 */
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { useBorrarAsociacion, type AsociacionDto } from "@/hooks/useRecepcionTienda";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "../modalEstilos";

interface Props {
  /** Asociación a borrar; `null` mantiene el modal cerrado. */
  asociacion: AsociacionDto | null;
  onClose: () => void;
}

export function BorrarAsociacionModal({ asociacion, onClose }: Props) {
  const borrar = useBorrarAsociacion();

  const confirmar = () => {
    if (!asociacion) return;
    borrar.mutate(asociacion.id, {
      onSuccess: () => {
        addToast({ title: "Asociación borrada", color: "success" });
        onClose();
      },
      onError: (error) =>
        addToast({ title: "No se pudo borrar la asociación", description: error.message, color: "danger" }),
    });
  };

  return (
    <Modal
      isOpen={asociacion !== null}
      onOpenChange={(abierto) => {
        if (!abierto) onClose();
      }}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">Borrar asociación</ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-600">
                ¿Borrás la asociación de <strong>{asociacion?.descripcionProveedor ?? "este artículo"}</strong>{" "}
                con <strong>{asociacion?.articulo.descripcion}</strong>? En la próxima recepción te vamos a
                volver a preguntar con qué artículo tuyo se asocia. Las recepciones ya confirmadas no cambian.
              </p>
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={borrar.isPending}>
                Volver
              </Button>
              <Button color="danger" onPress={confirmar} isLoading={borrar.isPending}>
                Borrar asociación
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
