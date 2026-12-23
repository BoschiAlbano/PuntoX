"use client";

/**
 * Cancelar un pedido enviado (SPEC-PROV-005, D9): pide confirmación. Solo se cancela un
 * pedido en revisión o pendiente; al cancelar se libera lo que el proveedor tenía reservado.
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
import { useCancelarPedidoTienda } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "../modalEstilos";

interface Props {
  /** Pedido a cancelar; `null` mantiene el modal cerrado. */
  pedido: { id: number; numeroTexto: string; proveedor: string } | null;
  onClose: () => void;
}

export function CancelarPedidoModal({ pedido, onClose }: Props) {
  const cancelar = useCancelarPedidoTienda();
  const [error, setError] = useState<string | null>(null);

  const cerrar = () => {
    setError(null);
    onClose();
  };

  const confirmar = () => {
    if (!pedido) return;
    setError(null);
    cancelar.mutate(pedido.id, {
      onSuccess: () => {
        addToast({
          title: "Pedido cancelado",
          description: `Cancelaste el pedido ${pedido.numeroTexto}.`,
          color: "success",
        });
        cerrar();
      },
      onError: (e) => setError(e.message),
    });
  };

  return (
    <Modal
      isOpen={pedido !== null}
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
              Cancelar el pedido
            </ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-600">
                ¿Querés cancelar el pedido <strong>{pedido?.numeroTexto}</strong> a{" "}
                <strong>{pedido?.proveedor}</strong>? Después no se puede deshacer; si lo necesitás de
                nuevo, tenés que hacer otro pedido.
              </p>
              {error && (
                <p role="alert" className="mt-2 text-sm font-medium text-rose-600">
                  {error}
                </p>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={cerrar} isDisabled={cancelar.isPending}>
                Volver
              </Button>
              <Button color="danger" onPress={confirmar} isLoading={cancelar.isPending}>
                Cancelar pedido
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
