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
  Select,
  SelectItem,
  addToast,
} from "@heroui/react";
import { AvisoSinMedios } from "@/components/pagos/DetallePago";
import { useMediosPago } from "@/hooks/useMediosPago";
import { mediosElegibles } from "@/lib/pagos/medios";
import { usePoliticaAutorizacion } from "@/hooks/usePoliticaAutorizacion";
import SolicitarArcaSwitch from "@/components/comprobantes/SolicitarArcaSwitch";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import type { RespuestaFiscal } from "@/lib/facturacion/respuestaFiscal";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { ALICUOTAS_NOTA_DEBITO } from "@/lib/validations/notaDebito.schema";

interface NotaDebitoModalProps {
  isOpen: boolean;
  onClose: () => void;
  factura: {
    id: number;
    numero: number;
    letra: "A" | "B" | "C";
  };
  clienteNombre: string;
  clienteCtaCteHabilitada: boolean;
}

/**
 * Nota de Débito sobre una factura: un recargo con concepto e importe libre
 * (intereses, gastos de envío, diferencia de precio). La letra es la de la
 * factura; en la C no se discrimina IVA.
 */
export default function NotaDebitoModal({
  isOpen,
  onClose,
  factura,
  clienteNombre,
  clienteCtaCteHabilitada,
}: NotaDebitoModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { habilitados, refrescar } = useMediosPago();
  const ofrecidos = mediosElegibles("NOTA_DEBITO", habilitados).filter(
    (m) => m !== TIPO_PAGO.CUENTA_CORRIENTE || clienteCtaCteHabilitada,
  );
  const formaInicial = clienteCtaCteHabilitada
    ? TIPO_PAGO.CUENTA_CORRIENTE
    : TIPO_PAGO.EFECTIVO;

  const [concepto, setConcepto] = useState("");
  const [importeTexto, setImporteTexto] = useState("");
  const [alicuota, setAlicuota] = useState<number>(21);
  const [elegido, setElegido] = useState<number | null>(null);
  // Si el medio de siempre está deshabilitado, hay que elegir uno: no se reemplaza solo
  const tipoPago = [elegido, formaInicial].find((m) => m !== null && ofrecidos.includes(m)) ?? null;
  const [intentoEnviar, setIntentoEnviar] = useState(false);
  const politica = usePoliticaAutorizacion("nota-debito", factura.id, isOpen);

  const esC = factura.letra === "C";
  const importe = Number(importeTexto.replace(",", "."));
  const importeValido = Number.isFinite(importe) && importe > 0;
  const conceptoValido = concepto.trim().length >= 3;
  const ivaContenido =
    !esC && importeValido ? (importe * alicuota) / (100 + alicuota) : 0;

  const limpiar = () => {
    setConcepto("");
    setImporteTexto("");
    setAlicuota(21);
    setElegido(null);
    setIntentoEnviar(false);
    politica.limpiar();
  };

  const emitir = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/comprobantes/nota-debito", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facturaId: factura.id,
          concepto: concepto.trim(),
          importe,
          alicuotaIva: alicuota,
          tipoPago,
          solicitarArca: politica.solicitarArca,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : (data?.error?.message ?? "No se pudo emitir la Nota de Débito"),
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
      const numero = String(nota.numero).padStart(8, "0");
      // Éxito solo en `Sí` y `No aplica`; advertencia en por verificar, no, inconsistente,
      // pendiente y procesando; error en rechazada. Sin bloque `fiscal` (servidor viejo)
      // se usan los campos de siempre.
      const aviso = avisoFiscalDe(nota.fiscal);
      if (aviso && !aviso.exitoso) {
        addToast({
          title: `Nota de Débito registrada: ${aviso.titulo}`,
          description: aviso.mensaje,
          color: aviso.tono,
          timeout: 12000,
        });
      } else if (!aviso && nota.arcaStatus === "RECHAZADO") {
        addToast({
          title: "Nota de Débito registrada, pero ARCA la rechazó",
          description: `${nota.arcaErrores ?? "Sin detalle"}. Podés reprocesarla desde Caja.`,
          color: "warning",
          timeout: 12000,
        });
      } else {
        addToast({
          title: `Nota de Débito ${factura.letra} #${numero} emitida`,
          description: nota.cae ? `Autorizada por ARCA. CAE: ${nota.cae}` : undefined,
          color: "success",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["comprobante"] });
      queryClient.invalidateQueries({ queryKey: ["caja"] });
      limpiar();
      onClose();
      router.push(`/comprobantes/${nota.id}`);
    },
    onError: (error: Error) => {
      addToast({ title: "Error", description: error.message, color: "danger" });
      refrescar();
      politica.actualizar();
    },
  });

  const enviar = () => {
    setIntentoEnviar(true);
    if (!conceptoValido || !importeValido) return;
    emitir.mutate();
  };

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
      size="lg"
      isDismissable={!emitir.isPending}
    >
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">Nota de Débito {factura.letra}</h2>
          <p className="text-sm font-normal text-slate-500">
            Recargo sobre la Factura {factura.letra} #
            {String(factura.numero).padStart(8, "0")} · {clienteNombre}
          </p>
        </ModalHeader>
        <ModalBody className="gap-5">
          <Input
            label="Concepto"
            labelPlacement="outside"
            placeholder="Ej. Intereses por pago fuera de término"
            variant="bordered"
            value={concepto}
            onValueChange={setConcepto}
            maxLength={200}
            isRequired
            isInvalid={intentoEnviar && !conceptoValido}
            errorMessage="Escribí el concepto del recargo"
            isDisabled={emitir.isPending}
            autoFocus
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={esC ? "Importe" : "Importe (IVA incluido)"}
              labelPlacement="outside"
              placeholder="0,00"
              variant="bordered"
              inputMode="decimal"
              startContent={<span className="text-sm text-slate-400">$</span>}
              value={importeTexto}
              onValueChange={(v) => setImporteTexto(v.replace(/[^\d.,]/g, ""))}
              isRequired
              isInvalid={intentoEnviar && !importeValido}
              errorMessage="Ingresá un importe mayor a cero"
              isDisabled={emitir.isPending}
            />
            {!esC && (
              <Select
                label="Alícuota de IVA"
                labelPlacement="outside"
                variant="bordered"
                selectedKeys={[String(alicuota)]}
                onChange={(e) => e.target.value && setAlicuota(Number(e.target.value))}
                isDisabled={emitir.isPending}
                disallowEmptySelection
              >
                {ALICUOTAS_NOTA_DEBITO.map((a) => (
                  <SelectItem key={String(a)} textValue={`${String(a).replace(".", ",")}%`}>
                    {String(a).replace(".", ",")}%
                  </SelectItem>
                ))}
              </Select>
            )}
          </div>

          {!esC && importeValido && (
            <p className="-mt-2 text-sm text-slate-500">
              {factura.letra === "A"
                ? `Neto ${formatCurrency(importe - ivaContenido)} + IVA ${formatCurrency(ivaContenido)}`
                : `IVA contenido: ${formatCurrency(ivaContenido)}`}
            </p>
          )}

          <RadioGroup
            label="Forma de cobro"
            value={tipoPago === null ? "" : String(tipoPago)}
            onValueChange={(v) => setElegido(Number(v))}
            isDisabled={emitir.isPending}
            classNames={{ label: "text-sm font-medium text-foreground" }}
          >
            {ofrecidos.includes(TIPO_PAGO.CUENTA_CORRIENTE) && (
              <Radio
                value={String(TIPO_PAGO.CUENTA_CORRIENTE)}
                description="Se suma al saldo del cliente"
              >
                Cuenta corriente
              </Radio>
            )}
            {ofrecidos.includes(TIPO_PAGO.EFECTIVO) && (
              <Radio value={String(TIPO_PAGO.EFECTIVO)}>Efectivo</Radio>
            )}
            {ofrecidos.includes(TIPO_PAGO.TRANSFERENCIA) && (
              <Radio value={String(TIPO_PAGO.TRANSFERENCIA)}>Transferencia</Radio>
            )}
          </RadioGroup>
          {ofrecidos.length === 0 && <AvisoSinMedios />}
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
            onPress={enviar}
            isDisabled={tipoPago === null || politica.cargando}
            isLoading={emitir.isPending}
          >
            Emitir {importeValido ? formatCurrency(importe) : ""}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
