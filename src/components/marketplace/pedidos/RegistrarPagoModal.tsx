"use client";

/**
 * "Registrar pago" (SPEC-PROV-009, D16, D21): el pago al proveedor por lo que el proveedor cobró y la
 * tienda todavía no registró. Viene con el monto y el medio sugeridos, que se pueden corregir. Sale de
 * la caja abierta de quien lo registra; si algo falla (caja cerrada, ya registrado), el servidor lo
 * dice y se muestra tal cual.
 */
import { useEffect, useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  addToast,
} from "@heroui/react";
import { useMediosPago } from "@/hooks/useMediosPago";
import { useRegistrarPagoPedido, type PagoPendienteDto } from "@/hooks/useRecepcionTienda";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { formatearPesos } from "@/lib/pedidos/numero";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "../modalEstilos";

/** Medios con los que se le paga a un proveedor (la cuenta corriente no es plata). */
const MEDIOS = [
  { clave: TIPO_PAGO.EFECTIVO, texto: "Efectivo" },
  { clave: TIPO_PAGO.TRANSFERENCIA, texto: "Transferencia" },
  { clave: TIPO_PAGO.CHEQUE, texto: "Cheque" },
] as const;

interface Props {
  pedidoId: number;
  proveedor: string;
  /** Pago sugerido; `null` mantiene el modal cerrado. */
  pago: PagoPendienteDto | null;
  onClose: () => void;
  onRegistrado?: () => void;
}

/** Texto escrito como número ("12.500,50" no se admite: coma o punto decimal). */
function leerMonto(texto: string): number {
  return Number(texto.trim().replace(",", "."));
}

export function RegistrarPagoModal({ pedidoId, proveedor, pago, onClose, onRegistrado }: Props) {
  const registrar = useRegistrarPagoPedido(pedidoId);
  const [monto, setMonto] = useState("");
  const [elegido, setMedio] = useState<number>(TIPO_PAGO.EFECTIVO);
  const { habilitados, refrescar } = useMediosPago();
  // El medio con el que cobró el proveedor vale aunque esté deshabilitado (SPEC-PAGO-001 PD9)
  const ofrecidos = MEDIOS.filter((m) => habilitados.includes(m.clave) || m.clave === pago?.tipoPago);
  const medio = ofrecidos.some((m) => m.clave === elegido) ? elegido : null;

  // Cada vez que se abre, vuelve a lo sugerido
  useEffect(() => {
    if (pago) {
      setMonto(String(pago.monto));
      setMedio(MEDIOS.some((m) => m.clave === pago.tipoPago) ? pago.tipoPago : TIPO_PAGO.EFECTIVO);
    }
  }, [pago]);

  const montoNumero = leerMonto(monto);
  const montoValido = Number.isFinite(montoNumero) && montoNumero > 0;

  const confirmar = () => {
    if (!pago || !montoValido || medio === null) return;
    registrar.mutate(
      { monto: montoNumero, formasPago: [{ tipoPago: medio, monto: montoNumero }] },
      {
        onSuccess: () => {
          onRegistrado?.();
          onClose();
        },
        onError: (error) => {
          addToast({ title: "No se pudo registrar el pago", description: error.message, color: "danger" });
          refrescar();
        },
      },
    );
  };

  return (
    <Modal
      isOpen={pago !== null}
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
            <ModalHeader className="text-lg font-extrabold text-slate-800">Registrar pago</ModalHeader>
            <ModalBody>
              <p className="text-sm text-slate-600">
                {proveedor} registró un cobro de <strong>{formatearPesos(pago?.monto ?? 0)}</strong> de
                esta factura. Al registrarlo, sale de tu caja abierta y baja lo que le debés.
              </p>
              <Input
                label="Monto"
                inputMode="decimal"
                value={monto}
                onValueChange={setMonto}
                variant="bordered"
                startContent={<span className="text-small text-default-400">$</span>}
                isInvalid={monto !== "" && !montoValido}
                errorMessage="Ingresá un monto mayor a cero"
              />
              <Select
                label="Medio de pago"
                placeholder="Elegí el medio"
                selectedKeys={medio === null ? [] : [String(medio)]}
                disallowEmptySelection
                variant="bordered"
                onSelectionChange={(claves) => {
                  const elegido = Number([...claves][0]);
                  if (Number.isInteger(elegido)) setMedio(elegido);
                }}
              >
                {ofrecidos.map((m) => (
                  <SelectItem key={String(m.clave)}>{m.texto}</SelectItem>
                ))}
              </Select>
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={registrar.isPending}>
                Volver
              </Button>
              <Button
                color="primary"
                onPress={confirmar}
                isLoading={registrar.isPending}
                isDisabled={!montoValido || medio === null}
              >
                Registrar pago
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
