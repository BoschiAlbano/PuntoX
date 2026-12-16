"use client";

/**
 * "Repetir pedido" (SPEC-PROV-005, D21, Q10, Q11): arma el carrito del proveedor con lo
 * pedido, validado con los precios, el stock y las reglas de hoy. Si ese carrito ya tiene
 * artículos pregunta si se suman o se reemplaza. No envía nada: la tienda revisa y envía.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { RotateCcw } from "lucide-react";
import { useRepetirPedido, type ModoRepetir } from "@/hooks/useMarketplace";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";
import { modalMotionProps } from "@/lib/motionConfig";
import { URL_CARRITO } from "../carrito/IconoCarrito";
import { modalClassNames } from "../modalEstilos";
import { textoArticulos } from "./presentacion";

interface Props {
  pedidoId: number;
  numeroTexto: string;
  proveedorId: number;
  proveedorNombre: string;
  /** Solo el ícono (para las filas de la tabla). */
  soloIcono?: boolean;
}

export function BotonRepetirPedido({
  pedidoId,
  numeroTexto,
  proveedorId,
  proveedorNombre,
  soloIcono = false,
}: Props) {
  const router = useRouter();
  const { de } = useCarritoB2B();
  const repetir = useRepetirPedido();
  const [preguntando, setPreguntando] = useState(false);

  const enCarrito = de(proveedorId).length;

  const ejecutar = (modo: ModoRepetir) => {
    setPreguntando(false);
    repetir.mutate(
      { pedidoId, modo },
      {
        onSuccess: (r) => {
          addToast({
            title: "Pedido repetido en el carrito",
            description: `${textoArticulos(r.renglones)} de ${proveedorNombre} en tu carrito. Revisalo y enviá el pedido.`,
            color: "success",
          });
          router.push(URL_CARRITO);
        },
        onError: (e) =>
          addToast({ title: "No se pudo repetir el pedido", description: e.message, color: "danger" }),
      },
    );
  };

  // Con el carrito de ese proveedor vacío no hay nada que decidir (Q10)
  const alPresionar = () => (enCarrito > 0 ? setPreguntando(true) : ejecutar("REEMPLAZAR"));
  const etiqueta = `Repetir el pedido ${numeroTexto}`;

  return (
    <>
      {soloIcono ? (
        <Button
          isIconOnly
          size="sm"
          variant="light"
          aria-label={etiqueta}
          isLoading={repetir.isPending}
          onPress={alPresionar}
        >
          <RotateCcw size={18} className="text-primary" />
        </Button>
      ) : (
        <Button
          variant="flat"
          color="primary"
          aria-label={etiqueta}
          startContent={<RotateCcw size={16} aria-hidden />}
          isLoading={repetir.isPending}
          onPress={alPresionar}
        >
          Repetir pedido
        </Button>
      )}

      <Modal
        isOpen={preguntando}
        onOpenChange={setPreguntando}
        backdrop="opaque"
        placement="center"
        motionProps={modalMotionProps}
        classNames={modalClassNames}
      >
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="text-lg font-extrabold text-slate-800">Repetir pedido</ModalHeader>
              <ModalBody>
                <p className="text-sm text-slate-600">
                  Ya tenés {textoArticulos(enCarrito)} de <strong>{proveedorNombre}</strong> en el
                  carrito. ¿Querés sumar los del pedido {numeroTexto} o reemplazar el carrito?
                </p>
              </ModalBody>
              <ModalFooter className="flex-wrap gap-2">
                <Button variant="light" onPress={() => setPreguntando(false)}>
                  Cancelar
                </Button>
                <Button variant="flat" color="danger" onPress={() => ejecutar("REEMPLAZAR")}>
                  Reemplazar el carrito
                </Button>
                <Button color="primary" onPress={() => ejecutar("SUMAR")}>
                  Sumar al carrito
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
