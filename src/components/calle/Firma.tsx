"use client";

/** Firma con el dedo: sale como imagen y sigue el mismo camino que la foto (SPEC-CALLE-003 PD11). */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { modalMotionProps } from "@/lib/motionConfig";
import { BOTON, PRINCIPAL } from "./Piezas";

const ANCHO = 900;
const ALTO = 450;

export function Firma({ onListo, onClose }: { onListo: (firma: File) => void; onClose: () => void }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [firmada, setFirmada] = useState(false);
  const [error, setError] = useState(false);

  const limpiar = () => {
    const dibujo = lienzo.current?.getContext("2d");
    if (!dibujo) return;
    dibujo.fillStyle = "#fff";
    dibujo.fillRect(0, 0, ANCHO, ALTO);
    dibujo.strokeStyle = "#0f172a";
    dibujo.lineWidth = 5;
    dibujo.lineCap = "round";
    dibujo.lineJoin = "round";
    setFirmada(false);
  };
  useEffect(limpiar, []);

  const trazar = (e: PointerEvent<HTMLCanvasElement>, empieza: boolean) => {
    const dibujo = lienzo.current?.getContext("2d");
    if (!dibujo || (!empieza && !e.currentTarget.hasPointerCapture(e.pointerId))) return;
    const caja = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - caja.left) * ANCHO) / caja.width;
    const y = ((e.clientY - caja.top) * ALTO) / caja.height;
    if (empieza) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dibujo.beginPath();
      dibujo.moveTo(x, y);
      return;
    }
    dibujo.lineTo(x, y);
    dibujo.stroke();
    setFirmada(true);
  };

  const guardar = () =>
    lienzo.current?.toBlob(
      (blob) => {
        if (!blob) return setError(true);
        onListo(new File([blob], "firma.jpg", { type: "image/jpeg" }));
        onClose();
      },
      "image/jpeg",
      0.85,
    );

  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => !abierto && onClose()}
      isDismissable={false}
      placement="center"
      backdrop="opaque"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        <ModalHeader>Firma de quien recibe</ModalHeader>
        <ModalBody>
          <canvas
            ref={lienzo}
            width={ANCHO}
            height={ALTO}
            role="img"
            aria-label="Firmá acá con el dedo"
            className="aspect-2/1 w-full touch-none rounded-xl border-2 border-dashed border-slate-300 bg-white"
            onPointerDown={(e) => trazar(e, true)}
            onPointerMove={(e) => trazar(e, false)}
          />
          {error && <MensajeError>No se pudo guardar la firma. Probá con una foto</MensajeError>}
          <Button className={PRINCIPAL} isDisabled={!firmada} onPress={guardar}>
            Usar esta firma
          </Button>
          <Button variant="light" className={BOTON} onPress={limpiar}>
            Borrar y firmar de nuevo
          </Button>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
