"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  addToast,
} from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import type { RespuestaFiscal } from "@/lib/facturacion/respuestaFiscal";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  calcularNotaCredito,
  type LineaFactura,
} from "@/lib/comprobantes/notaCredito";

interface NotaCreditoModalProps {
  isOpen: boolean;
  onClose: () => void;
  factura: {
    id: number;
    numero: number;
    letra: "A" | "B" | "C";
    subtotal: number;
    descuento: number;
    lineas: LineaFactura[];
  };
  /** Cantidad que queda por acreditar de cada renglón (por Id de renglón). */
  disponibles: Record<string, number>;
  clienteNombre: string;
  clienteCtaCteHabilitada: boolean;
  /** La factura se cobró (total o en parte) en cuenta corriente. */
  cobradaEnCtaCte: boolean;
}

const numero = (texto: string) => Number(texto.replace(",", "."));

/**
 * Nota de Crédito sobre una factura: se eligen los productos y cantidades a
 * devolver. Precios, descuento y letra son los de la factura.
 */
export default function NotaCreditoModal({
  isOpen,
  onClose,
  factura,
  disponibles,
  clienteNombre,
  clienteCtaCteHabilitada,
  cobradaEnCtaCte,
}: NotaCreditoModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const formaInicial =
    clienteCtaCteHabilitada && cobradaEnCtaCte
      ? TIPO_PAGO.CUENTA_CORRIENTE
      : TIPO_PAGO.EFECTIVO;

  const lineas = factura.lineas.filter(
    (l) => (disponibles[l.detalleId] ?? 0) > 0,
  );
  // Sin tocar un renglón, se acredita todo lo disponible
  const [editadas, setEditadas] = useState<Record<number, string>>({});
  const [tipoPago, setTipoPago] = useState<number>(formaInicial);

  const textoDe = (id: number) => editadas[id] ?? String(disponibles[id] ?? 0);
  const items = lineas
    .map((l) => ({ detalleId: l.detalleId, cantidad: numero(textoDe(l.detalleId)) }))
    .filter((i) => Number.isFinite(i.cantidad) && i.cantidad > 0);
  const excedida = lineas.some(
    (l) => numero(textoDe(l.detalleId)) > (disponibles[l.detalleId] ?? 0),
  );

  // Lo ya acreditado = lo facturado menos lo disponible
  const acreditado = factura.lineas.map((l) => ({
    articuloId: l.articuloId,
    cantidad: l.cantidad - (disponibles[l.detalleId] ?? 0),
  }));
  const calculo =
    items.length > 0 && !excedida
      ? calcularNotaCredito(factura, acreditado, items)
      : null;
  const total = calculo?.ok ? calculo.total : null;

  const limpiar = () => {
    setEditadas({});
    setTipoPago(formaInicial);
  };

  const emitir = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/comprobantes/nota-credito", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facturaId: factura.id, items, tipoPago }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          extractErrorMessage(data, "No se pudo emitir la Nota de Crédito"),
        );
      }
      return data.comprobante as {
        id: number;
        numero: number;
        arcaStatus: "AUTORIZADO" | "RECHAZADO" | "PENDIENTE" | null;
        cae?: string;
        arcaErrores?: string;
        /** Estado fiscal real (SPEC-FISC-003); puede faltar en un servidor viejo. */
        fiscal?: RespuestaFiscal;
      };
    },
    onSuccess: (nota) => {
      const nro = String(nota.numero).padStart(8, "0");
      // Éxito solo en `Sí` y `No aplica`; advertencia en por verificar, no, inconsistente,
      // pendiente y procesando; error en rechazada. Sin bloque `fiscal` (servidor viejo)
      // se usan los campos de siempre.
      const aviso = avisoFiscalDe(nota.fiscal);
      if (aviso && !aviso.exitoso) {
        addToast({
          title: `Nota de Crédito registrada: ${aviso.titulo}`,
          description: aviso.mensaje,
          color: aviso.tono,
          timeout: 12000,
        });
      } else if (!aviso && nota.arcaStatus === "RECHAZADO") {
        addToast({
          title: "Nota de Crédito registrada, pero ARCA la rechazó",
          description: `${nota.arcaErrores ?? "Sin detalle"}. Podés reprocesarla desde Caja.`,
          color: "warning",
          timeout: 12000,
        });
      } else {
        addToast({
          title: `Nota de Crédito ${factura.letra} #${nro} emitida`,
          description: nota.cae ? `Autorizada por ARCA. CAE: ${nota.cae}` : undefined,
          color: "success",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["comprobante"] });
      queryClient.invalidateQueries({ queryKey: ["caja"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
      limpiar();
      onClose();
      // ?print=1 abre la impresión del ticket
      router.push(`/comprobantes/${nota.id}?print=1`);
    },
    onError: (error: Error) => {
      addToast({ title: "Error", description: error.message, color: "danger" });
    },
  });

  const cerrar = () => {
    if (emitir.isPending) return;
    limpiar();
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={cerrar}
      placement="center"
      backdrop="opaque"
      motionProps={modalMotionProps}
      size="2xl"
      scrollBehavior="inside"
      isDismissable={!emitir.isPending}
    >
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">Nota de Crédito {factura.letra}</h2>
          <p className="text-sm font-normal text-slate-500">
            Sobre la Factura {factura.letra} #
            {String(factura.numero).padStart(8, "0")} · {clienteNombre}
          </p>
        </ModalHeader>
        <ModalBody className="gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">¿Qué se devuelve?</p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {lineas.map((l) => {
                const max = disponibles[l.detalleId] ?? 0;
                const cantidad = numero(textoDe(l.detalleId));
                return (
                  <li key={l.detalleId} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-semibold text-slate-800">
                        {l.descripcion}
                      </span>
                      <span className="text-xs text-slate-500">
                        {formatCurrency(l.precio)} c/u · hasta {max}
                      </span>
                    </div>
                    <Input
                      aria-label={`Cantidad a devolver de ${l.descripcion}`}
                      className="w-24 shrink-0"
                      size="sm"
                      variant="bordered"
                      inputMode="decimal"
                      value={textoDe(l.detalleId)}
                      onValueChange={(v) =>
                        setEditadas((e) => ({
                          ...e,
                          [l.detalleId]: v.replace(/[^\d.,]/g, ""),
                        }))
                      }
                      isInvalid={cantidad > max}
                      errorMessage={`Máximo ${max}`}
                      isDisabled={emitir.isPending}
                    />
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-slate-500">
              Poné 0 en lo que no se devuelve.
              {factura.descuento > 0 &&
                " Se aplica el mismo descuento que en la factura."}
            </p>
          </div>

          <RadioGroup
            label="Cómo se devuelve el importe"
            value={String(tipoPago)}
            onValueChange={(v) => setTipoPago(Number(v))}
            isDisabled={emitir.isPending}
            classNames={{ label: "text-sm font-medium text-foreground" }}
          >
            {clienteCtaCteHabilitada && (
              <Radio
                value={String(TIPO_PAGO.CUENTA_CORRIENTE)}
                description="Se descuenta del saldo del cliente"
              >
                Cuenta corriente
              </Radio>
            )}
            <Radio value={String(TIPO_PAGO.EFECTIVO)}>Efectivo</Radio>
            <Radio value={String(TIPO_PAGO.TRANSFERENCIA)}>Transferencia</Radio>
            <Radio value={String(TIPO_PAGO.TARJETA)}>Tarjeta</Radio>
          </RadioGroup>
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={cerrar} isDisabled={emitir.isPending}>
            Cancelar
          </Button>
          <Button
            color="primary"
            className="font-semibold"
            onPress={() => emitir.mutate()}
            isDisabled={total === null}
            isLoading={emitir.isPending}
          >
            Emitir {total !== null ? formatCurrency(total) : ""}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
