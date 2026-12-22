"use client";

/**
 * "Registrar nota de crédito" (SPEC-PROV-009, D16, D24): crea en la tienda la NC de proveedor de una
 * NC o devolución que el proveedor emitió sobre el pedido. No mueve stock ni plata y no pide caja;
 * pide confirmación porque se registra una sola vez.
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
import { useRegistrarNotaCreditoPedido, type NcPendienteDto } from "@/hooks/useRecepcionTienda";
import { formatearPesos } from "@/lib/pedidos/numero";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "../modalEstilos";

interface Props {
  pedidoId: number;
  proveedor: string;
  /** NC a registrar; `null` mantiene el modal cerrado. */
  nc: NcPendienteDto | null;
  onClose: () => void;
  onRegistrada?: () => void;
}

export function RegistrarNotaCreditoModal({ pedidoId, proveedor, nc, onClose, onRegistrada }: Props) {
  const registrar = useRegistrarNotaCreditoPedido(pedidoId);

  const confirmar = () => {
    if (!nc) return;
    registrar.mutate(nc.id, {
      onSuccess: () => {
        onRegistrada?.();
        onClose();
      },
      onError: (error) =>
        addToast({
          title: "No se pudo registrar la nota de crédito",
          description: error.message,
          color: "danger",
        }),
    });
  };

  return (
    <Modal
      isOpen={nc !== null}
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
            <ModalHeader className="text-lg font-extrabold text-slate-800">
              Registrar nota de crédito
            </ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-600">
                ¿Registrás <strong>{nc?.tipoTexto} {nc?.numeroTexto}</strong> de {proveedor} por{" "}
                <strong>{formatearPesos(nc?.total ?? 0)}</strong>? Baja lo que le debés al proveedor. No
                mueve stock ni plata, y no se puede registrar dos veces.
              </p>
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={registrar.isPending}>
                Volver
              </Button>
              <Button color="primary" onPress={confirmar} isLoading={registrar.isPending}>
                Registrar nota de crédito
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
