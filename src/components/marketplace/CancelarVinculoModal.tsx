"use client";

/**
 * Cancelar una solicitud pendiente o un vínculo (SPEC-PROV-003, D2, Q3).
 * Pide confirmación y deja un motivo opcional. El proveedor conserva su cliente
 * y el historial; si la tienda quiere volver, solicita de nuevo.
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
import { useModificarVinculo, type VinculoTiendaDto } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "./modalEstilos";
import { nombreProveedor } from "./presentacion";

/** Largo máximo del motivo (igual que el servidor). */
export const MOTIVO_MAX = 500;

interface Props {
  vinculo: VinculoTiendaDto | null;
  onClose: () => void;
}

export function CancelarVinculoModal({ vinculo, onClose }: Props) {
  const modificar = useModificarVinculo();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cerrar = () => {
    setMotivo("");
    setError(null);
    onClose();
  };

  const esSolicitud = vinculo?.estado === "PENDIENTE";
  const nombre = nombreProveedor(vinculo?.proveedor);

  const confirmar = () => {
    if (!vinculo) return;
    setError(null);
    modificar.mutate(
      { id: vinculo.id, accion: "CANCELAR", motivo: motivo.trim() || undefined },
      {
        onSuccess: () => {
          addToast({
            title: esSolicitud ? "Solicitud cancelada" : "Vínculo cancelado",
            description: `Ya no estás vinculado con ${nombre}.`,
            color: "success",
          });
          cerrar();
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <Modal
      isOpen={vinculo !== null}
      onOpenChange={(abierto) => {
        if (!abierto) cerrar();
      }}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">
              {esSolicitud ? "Cancelar la solicitud" : "Cancelar el vínculo"}
            </ModalHeader>
            <ModalBody className="flex flex-col gap-3">
              <p className="text-sm text-slate-600">
                {esSolicitud
                  ? `¿Querés cancelar tu solicitud a ${nombre}?`
                  : `¿Querés dejar de ser cliente de ${nombre}? Sus pedidos ya facturados siguen su camino. Si después querés volver, tenés que solicitarlo de nuevo.`}
              </p>
              <Textarea
                label="Motivo (opcional)"
                variant="bordered"
                minRows={2}
                maxLength={MOTIVO_MAX}
                value={motivo}
                onValueChange={setMotivo}
                isDisabled={modificar.isPending}
              />
              {error && (
                <p role="alert" className="text-sm text-rose-600">
                  {error}
                </p>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={cerrar} isDisabled={modificar.isPending}>
                Volver
              </Button>
              <Button color="danger" onPress={confirmar} isLoading={modificar.isPending}>
                {esSolicitud ? "Cancelar solicitud" : "Cancelar vínculo"}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
