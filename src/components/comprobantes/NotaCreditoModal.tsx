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
import { BotonesSubtipo } from "@/components/pagos/DetallePago";
import { usePoliticaAutorizacion } from "@/hooks/usePoliticaAutorizacion";
import SolicitarArcaSwitch from "@/components/comprobantes/SolicitarArcaSwitch";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import type { RespuestaFiscal } from "@/lib/facturacion/respuestaFiscal";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import {
  TIPO_PAGO,
  TIPO_COMPROBANTE_VENTA_LABELS,
} from "@/lib/constants/comprobantes";
import type { TipoTarjetaPago } from "@/lib/pagos/medios";
import {
  calcularNotaCredito,
  type LineaFactura,
} from "@/lib/comprobantes/notaCredito";

interface NotaCreditoModalProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * Modo de uso: Nota de Crédito sobre una factura (default) o Devolución no
   * fiscal sobre un presupuesto o remito (SPEC-COMP-003, D12).
   */
  modo?: "nota-credito" | "devolucion";
  /** Comprobante que se corrige (en modo devolución, el presupuesto o remito). */
  factura: {
    id: number;
    numero: number;
    /** Solo en la Nota de Crédito; la devolución no tiene letra. */
    letra?: "A" | "B" | "C";
    /** Tipo del origen (4 presupuesto, 5 remito); para el subtítulo de la devolución. */
    tipoComprobante?: number;
    subtotal: number;
    descuento: number;
    lineas: LineaFactura[];
  };
  /** Cantidad que queda por acreditar de cada renglón (por Id de renglón). */
  disponibles: Record<string, number>;
  clienteNombre: string;
  /**
   * El cliente es el Consumidor Final genérico: no se le ofrece cuenta
   * corriente (CTA-2). A cualquier otro cliente sí, tenga o no cuenta activa.
   */
  clienteEsConsumidorFinal: boolean;
  /** El comprobante se cobró (total o en parte) en cuenta corriente. */
  cobradaEnCtaCte: boolean;
}

const numero = (texto: string) => Number(texto.replace(",", "."));

/**
 * Nota de Crédito sobre una factura, o Devolución sobre un presupuesto o remito
 * (`modo`): se eligen los productos y cantidades a devolver. Precios, descuento
 * y letra son los del comprobante de origen.
 */
export default function NotaCreditoModal({
  modo = "nota-credito",
  isOpen,
  onClose,
  factura,
  disponibles,
  clienteNombre,
  clienteEsConsumidorFinal,
  cobradaEnCtaCte,
}: NotaCreditoModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const esDevolucion = modo === "devolucion";
  const ofreceCtaCte = !clienteEsConsumidorFinal;
  const formaInicial =
    ofreceCtaCte && cobradaEnCtaCte
      ? TIPO_PAGO.CUENTA_CORRIENTE
      : TIPO_PAGO.EFECTIVO;

  const lineas = factura.lineas.filter(
    (l) => (disponibles[l.detalleId] ?? 0) > 0,
  );
  // Sin tocar un renglón, se acredita todo lo disponible
  const [editadas, setEditadas] = useState<Record<number, string>>({});
  const [tipoPago, setTipoPago] = useState<number>(formaInicial);
  const [tipoTarjeta, setTipoTarjeta] = useState<TipoTarjetaPago | null>(null);
  const conTarjeta = tipoPago === TIPO_PAGO.TARJETA;
  const politica = usePoliticaAutorizacion("nota-credito", factura.id, isOpen && !esDevolucion);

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
      ? calcularNotaCredito(factura, acreditado, items, modo)
      : null;
  const total = calculo?.ok ? calculo.total : null;

  const limpiar = () => {
    setEditadas({});
    setTipoPago(formaInicial);
    setTipoTarjeta(null);
    politica.limpiar();
  };

  const emitir = useMutation({
    mutationFn: async () => {
      const tarjeta = conTarjeta ? { tipoTarjeta } : {};
      const res = await fetch(
        esDevolucion
          ? "/api/comprobantes/devolucion"
          : "/api/comprobantes/nota-credito",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            esDevolucion
              ? { comprobanteId: factura.id, items, tipoPago, ...tarjeta }
              : {
                  facturaId: factura.id,
                  items,
                  tipoPago,
                  ...tarjeta,
                  solicitarArca: politica.solicitarArca,
                },
          ),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          extractErrorMessage(
            data,
            esDevolucion
              ? "No se pudo emitir la Devolución"
              : "No se pudo emitir la Nota de Crédito",
          ),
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
      if (esDevolucion) {
        // No fiscal: sin ARCA ni letra, siempre éxito
        addToast({ title: `Devolución N.º ${nro} emitida`, color: "success" });
      } else {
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
      politica.actualizar();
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
          <h2 className="text-lg font-bold">
            {esDevolucion ? "Devolución" : `Nota de Crédito ${factura.letra}`}
          </h2>
          <p className="text-sm font-normal text-slate-500">
            {esDevolucion
              ? `Sobre el ${TIPO_COMPROBANTE_VENTA_LABELS[factura.tipoComprobante ?? 0] ?? "comprobante"}`
              : `Sobre la Factura ${factura.letra}`}{" "}
            #{String(factura.numero).padStart(8, "0")} · {clienteNombre}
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
                ` Se aplica el mismo descuento que en ${esDevolucion ? "el comprobante" : "la factura"}.`}
            </p>
          </div>

          <RadioGroup
            label="Cómo se devuelve el importe"
            value={String(tipoPago)}
            onValueChange={(v) => setTipoPago(Number(v))}
            isDisabled={emitir.isPending}
            classNames={{ label: "text-sm font-medium text-foreground" }}
          >
            {ofreceCtaCte && (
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
          {conTarjeta && (
            <BotonesSubtipo valor={tipoTarjeta} onCambio={setTipoTarjeta} isDisabled={emitir.isPending} />
          )}
          {politica.ofrecer && (
            <SolicitarArcaSwitch
              valor={politica.solicitarArca ?? true}
              onCambio={politica.elegir}
              plazoReferencia={politica.plazoReferencia}
              isDisabled={emitir.isPending}
            />
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={cerrar} isDisabled={emitir.isPending}>
            Cancelar
          </Button>
          <Button
            color="primary"
            className="font-semibold"
            onPress={() => emitir.mutate()}
            isDisabled={total === null || (conTarjeta && !tipoTarjeta) || politica.cargando}
            isLoading={emitir.isPending}
          >
            Emitir {total !== null ? formatCurrency(total) : ""}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
