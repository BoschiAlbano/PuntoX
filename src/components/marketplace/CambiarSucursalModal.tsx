"use client";

/**
 * Cambiar la sucursal de entrega de un vínculo (SPEC-PROV-003, D1, R8).
 */
import { useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { useModificarVinculo, type VinculoTiendaDto } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "./modalEstilos";
import { nombreProveedor } from "./presentacion";
import { SelectorSucursalEntrega } from "./SelectorSucursalEntrega";

interface Props {
  vinculo: VinculoTiendaDto | null;
  onClose: () => void;
}

export function CambiarSucursalModal({ vinculo, onClose }: Props) {
  const modificar = useModificarVinculo();
  // `null` = sin tocar: se muestra la sucursal actual del vínculo
  const [elegida, setElegida] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cerrar = () => {
    setElegida(null);
    setError(null);
    onClose();
  };

  const actual = vinculo?.sucursalEntrega.id ?? null;
  const valor = elegida ?? actual;
  const hayCambio = elegida !== null && elegida !== actual;

  const confirmar = () => {
    if (!vinculo || !hayCambio || elegida === null) return;
    setError(null);
    modificar.mutate(
      { id: vinculo.id, accion: "CAMBIAR_SUCURSAL", sucursalEntregaId: elegida },
      {
        onSuccess: () => {
          addToast({
            title: "Sucursal de entrega actualizada",
            description: `Los pedidos a ${nombreProveedor(vinculo.proveedor)} llegan a la nueva sucursal.`,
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
              Cambiar la sucursal de entrega
            </ModalHeader>
            <ModalBody className="flex flex-col gap-3">
              <p className="text-sm text-slate-600">
                Elegí la sucursal que recibe los pedidos de{" "}
                <strong>{nombreProveedor(vinculo?.proveedor)}</strong>.
              </p>
              <SelectorSucursalEntrega
                value={valor}
                onChange={setElegida}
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
              <Button
                color="primary"
                onPress={confirmar}
                isDisabled={!hayCambio}
                isLoading={modificar.isPending}
              >
                Guardar
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
