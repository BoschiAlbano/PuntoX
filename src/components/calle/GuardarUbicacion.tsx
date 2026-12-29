"use client";

/** Guarda dónde queda el cliente, parado en su puerta. Si ya tenía una, pregunta (corrección 12). */
import { useState } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalHeader, addToast } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { modalMotionProps } from "@/lib/motionConfig";
import { ErrorCalle, pedirCalle, useRefrescarCalle, type Ficha } from "./api";
import { BOTON, PRINCIPAL } from "./Piezas";
import { leerUbicacion } from "./useUbicacion";

export function GuardarUbicacion({ ficha }: { ficha: Ficha }) {
  const [preguntar, setPreguntar] = useState(false);
  const refrescar = useRefrescarCalle();
  const guardar = useMutation({
    networkMode: "always",
    mutationFn: async (reemplazar: boolean) => {
      // Una guardada hace un rato puede ser de la cuadra anterior
      const punto = await leerUbicacion(0);
      if (!punto) {
        throw new Error("No pudimos leer la ubicación. Revisá que el teléfono la tenga prendida y permitida");
      }
      return pedirCalle(`clientes/${ficha.id}/ubicacion`, {
        metodo: "PUT",
        cuerpo: { ...punto, ...(reemplazar && { reemplazar }) },
      });
    },
    onSuccess: () => {
      setPreguntar(false);
      void refrescar();
      addToast({ title: "Ubicación guardada", color: "success" });
    },
    onError: (e) => {
      // Otro la cargó mientras tanto: se pregunta igual
      if (e instanceof ErrorCalle && e.motivo === "YA_TIENE_UBICACION") setPreguntar(true);
    },
  });
  const yaTiene = guardar.error instanceof ErrorCalle && guardar.error.motivo === "YA_TIENE_UBICACION";

  return (
    <>
      <Button
        variant="flat"
        className={BOTON}
        isLoading={guardar.isPending && !preguntar}
        startContent={!guardar.isPending && <MapPin size={18} aria-hidden />}
        onPress={() => (ficha.ubicacion ? setPreguntar(true) : guardar.mutate(false))}
      >
        Guardar ubicación
      </Button>
      {!preguntar && guardar.error && <MensajeError>{guardar.error.message}</MensajeError>}
      <Modal
        isOpen={preguntar}
        onOpenChange={(abierto) => !abierto && !guardar.isPending && setPreguntar(false)}
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        classNames={modalClassNames}
      >
        <ModalContent>
          <ModalHeader>¿Reemplazar la ubicación?</ModalHeader>
          <ModalBody>
            <p className="wrap-anywhere text-slate-700">
              {ficha.nombre} ya tiene una ubicación guardada. Hacelo solo si estás en su puerta.
            </p>
            {guardar.error && !yaTiene && <MensajeError>{guardar.error.message}</MensajeError>}
            <Button className={PRINCIPAL} isLoading={guardar.isPending} onPress={() => guardar.mutate(true)}>
              Reemplazar por donde estoy
            </Button>
            <Button
              variant="flat"
              className={BOTON}
              isDisabled={guardar.isPending}
              onPress={() => setPreguntar(false)}
            >
              Dejar la que está
            </Button>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
