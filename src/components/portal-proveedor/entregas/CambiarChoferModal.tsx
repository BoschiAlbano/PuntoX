"use client";

/** Cambiar el chofer hasta que la carga se cierra (SPEC-CALLE-003 PQ6). */
import { useState } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, addToast } from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { CampoChofer, cuerpoChofer, type Chofer } from "./CampoChofer";
import type { DatosHoja } from "./tipos";
import { useModificarCarga } from "./useEntregas";

export function CambiarChoferModal({ carga, onClose }: { carga: DatosHoja["carga"]; onClose: () => void }) {
  const [chofer, setChofer] = useState<Chofer>({
    empleadoId: carga.choferEmpleadoId ?? null,
    nombre: carga.choferEmpleadoId ? null : carga.chofer,
  });
  const modificar = useModificarCarga();
  const guardar = () =>
    modificar.mutate(
      { id: carga.id, accion: "CHOFER", ...cuerpoChofer(chofer) },
      {
        onSuccess: () => {
          addToast({ title: "Chofer guardado", color: "success" });
          onClose();
        },
      },
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      isDismissable={!modificar.isPending}
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        <ModalHeader>Chofer de la carga N.º {carga.numero}</ModalHeader>
        <ModalBody>
          <CampoChofer valor={chofer} onChange={setChofer} />
          <p className="text-sm text-slate-500">
            Un repartidor ve la carga en su teléfono y marca las entregas desde ahí.
          </p>
          {modificar.error && (
            <p role="alert" className="text-sm text-red-600">
              {modificar.error.message}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={modificar.isPending}>
            Cancelar
          </Button>
          <Button color="primary" className="font-bold" onPress={guardar} isLoading={modificar.isPending}>
            Guardar
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
