"use client";

import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
} from "@heroui/react";
import { AlertTriangle } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";

/** Código con el que el servidor frena un stock por debajo de lo reservado (D15). */
export const CODIGO_STOCK_BAJO_COMPROMETIDO = "STOCK_BAJO_COMPROMETIDO";

export interface StockBajoComprometido {
  /** Cantidad reservada por pedidos en la sucursal. */
  reservado: number;
  /** Lo que llevan los preventistas; ausente = nada. */
  enCalle?: number;
  /** Mensaje del servidor, tal cual ("Hay 8 reservadas para pedidos: ..."). */
  mensaje: string;
}

/**
 * Si el error de `PATCH /api/productos` es el aviso D15
 * (`{ error: { code: "STOCK_BAJO_COMPROMETIDO", message, details: { reservado } } }`)
 * devuelve lo que hay que mostrar; si no, `null`.
 */
export function leerStockBajoComprometido(
  error: unknown,
): StockBajoComprometido | null {
  const e = (error as { error?: unknown } | null)?.error;
  if (!e || typeof e !== "object") return null;
  const { code, message, details } = e as {
    code?: unknown;
    message?: unknown;
    details?: { reservado?: unknown; enCalle?: unknown };
  };
  if (code !== CODIGO_STOCK_BAJO_COMPROMETIDO) return null;
  return {
    reservado: Number(details?.reservado ?? 0),
    ...(Number(details?.enCalle ?? 0) > 0 && { enCalle: Number(details?.enCalle) }),
    mensaje:
      typeof message === "string" && message.trim()
        ? message
        : "El stock quedaría por debajo de lo reservado para pedidos",
  };
}

interface Props {
  isOpen: boolean;
  aviso: StockBajoComprometido | null;
  /** Reenvía el guardado con `confirmarBajoComprometido: true`. */
  onConfirm: () => void;
  onClose: () => void;
  isLoading?: boolean;
}

/**
 * Aviso D15 (SPEC-PROV-005): el stock nuevo queda por debajo de lo reservado
 * por pedidos. El usuario puede cancelar o "Confirmar": los pedidos conservan
 * su reserva y el disponible queda negativo hasta que se reponga.
 */
export default function ConfirmarStockBajoModal({
  isOpen,
  aviso,
  onConfirm,
  onClose,
  isLoading = false,
}: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      placement="center"
      backdrop="opaque"
      motionProps={modalMotionProps}
      isDismissable={!isLoading}
      classNames={{
        base: "border border-[#E2E8F0] shadow-2xl",
        header: "border-b border-[#E2E8F0]",
        footer: "border-t border-[#E2E8F0] bg-[#F8FAFC]",
        backdrop: "bg-[#0F172A]/40 backdrop-blur-sm",
      }}
    >
      <ModalContent>
        <ModalHeader className="flex gap-2.5 items-center py-4">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
          >
            <AlertTriangle className="text-[#D97706] w-4 h-4" />
          </div>
          <span className="font-bold text-[#0F2233]">
            El stock queda por debajo de lo {aviso?.enCalle ? "comprometido" : "reservado"}
          </span>
        </ModalHeader>
        <ModalBody className="py-5">
          <p className="text-sm text-[#0F2233] font-medium">{aviso?.mensaje}</p>
          <p className="text-sm text-[#475569]">
            Los pedidos conservan su reserva: vas a tener que reponer mercadería
            para entregarlos. ¿Querés guardar igual?
          </p>
          {aviso?.enCalle ? (
            <p className="text-sm text-[#475569]">
              Lo que está en la calle también cuenta como stock del depósito: si contaste solo lo que
              hay en el estante, sumale lo que lleva el preventista.
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button
            variant="light"
            onPress={onClose}
            isDisabled={isLoading}
            className="text-[#64748B]"
          >
            Cancelar
          </Button>
          <Button
            onPress={onConfirm}
            isLoading={isLoading}
            className="font-bold text-white bg-[#FF6100]"
          >
            Confirmar
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
