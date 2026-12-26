"use client";

/**
 * "Solicitar ser cliente" desde la página de un proveedor del directorio (SPEC-PROV-011, D11):
 * reutiliza el formulario de solicitud de SPEC-PROV-003. Sin CUIT de por medio no hay proveedores
 * locales sugeridos: la tienda elige o crea el suyo en el mismo formulario.
 */
import { Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import type { PerfilProveedorDto } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "./modalEstilos";
import { PerfilProveedorCard } from "./PerfilProveedorCard";
import { SolicitarVinculoForm } from "./SolicitarVinculoForm";

interface Props {
  isOpen: boolean;
  onOpenChange: (abierto: boolean) => void;
  proveedor: PerfilProveedorDto;
}

export function SolicitarSerClienteModal({ isOpen, onOpenChange, proveedor }: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="flex flex-col gap-0.5">
              <span className="text-lg font-extrabold text-slate-800">Solicitar ser cliente</span>
              <span className="text-xs font-medium text-slate-400">
                El proveedor revisa tu solicitud y te avisa cuando responda.
              </span>
            </ModalHeader>
            <ModalBody className="flex flex-col gap-4">
              <PerfilProveedorCard proveedor={proveedor} />
              <SolicitarVinculoForm
                proveedor={proveedor}
                sugeridos={[]}
                onCancelar={() => onOpenChange(false)}
                onEnviada={() => onOpenChange(false)}
              />
            </ModalBody>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
