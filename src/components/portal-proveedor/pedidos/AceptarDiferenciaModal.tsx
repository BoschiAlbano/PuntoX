"use client";

/**
 * "Aceptar con NC" (SPEC-PROV-009, D11): el proveedor acepta la diferencia que informó la tienda. Se
 * emite la NC (o la devolución, si se facturó con presupuesto o remito) por lo que la tienda contó de
 * menos, a la cuenta corriente de la tienda. Pregunta si la mercadería volvió al depósito: si no
 * volvió, se registra la baja. Después muestra lo que pasó: la NC con lo que dijo ARCA o, si no hay
 * caja del depósito o la factura no tiene CAE, que quedó por emitir en la caja.
 */
import { useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  addToast,
} from "@heroui/react";
import { CheckCircle2, Clock, FileText } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { ResultadoNotaCredito } from "./ResultadoNotaCredito";
import type { ResultadoAceptarDiferencia } from "./tipos";
import { useAceptarDiferencia } from "./usePedidosProveedor";

/** Lo que dejó aceptar la diferencia: la NC con el resultado de ARCA y/o lo que quedó por emitir. */
export function ResultadoDiferenciaAceptada({ resultado }: { resultado: ResultadoAceptarDiferencia }) {
  const nc = resultado.notaCredito;
  const pendiente = resultado.pendiente;
  return (
    <div role="status" data-testid="resultado-diferencia" className="flex flex-col gap-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-slate-700">
        <CheckCircle2 size={18} className="text-emerald-600" aria-hidden /> Aceptaste la diferencia
      </p>
      {nc && <ResultadoNotaCredito nc={nc} testId="diferencia-nc" />}
      {pendiente && (
        <p
          data-testid="diferencia-por-emitir"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900"
        >
          <Clock size={16} className="mt-0.5 shrink-0" aria-hidden />
          {pendiente.esperaArca
            ? "La NC quedó por emitir en la caja: la factura todavía no tiene CAE, se emite cuando ARCA la autorice."
            : "La NC quedó por emitir en la caja: se emite cuando alguien con la caja del depósito la tome."}
        </p>
      )}
      {resultado.bajas > 0 && (
        <p data-testid="diferencia-baja" className="flex items-start gap-2 text-slate-600">
          <FileText size={16} className="mt-0.5 shrink-0" aria-hidden />
          Se registró la baja de la mercadería que no volvió a tu depósito.
        </p>
      )}
      <p className="text-slate-500">La tienda recibe el aviso y registra la nota de crédito en su cuenta.</p>
    </div>
  );
}

interface Props {
  /** Pedido con la diferencia; `null` cierra el modal. */
  pedido: { id: number; numeroTexto: string; cliente: string; esDevolucion?: boolean } | null;
  onClose: () => void;
}

function Contenido({ pedido, onClose }: { pedido: NonNullable<Props["pedido"]>; onClose: () => void }) {
  const aceptar = useAceptarDiferencia();
  // Sin elegir no se confirma: de la respuesta depende si el stock vuelve o se da de baja
  const [volvio, setVolvio] = useState<"SI" | "NO" | "">("");
  const [resultado, setResultado] = useState<ResultadoAceptarDiferencia | null>(null);
  const acreditacion = pedido.esDevolucion ? "una devolución" : "una nota de crédito";

  const confirmar = async () => {
    if (!volvio) return;
    try {
      const r = await aceptar.mutateAsync({ id: pedido.id, volvioAlDeposito: volvio === "SI" });
      setResultado(r);
      addToast({
        title: "Diferencia aceptada",
        description: r.pendiente ? "La NC quedó por emitir en la caja" : `${pedido.numeroTexto} · ${pedido.cliente}`,
        color: r.pendiente ? "warning" : "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo aceptar la diferencia",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 shrink-0">
          <FileText size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            {resultado ? "Diferencia aceptada" : "Aceptar con NC"}
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {pedido.numeroTexto} · {pedido.cliente}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        {resultado ? (
          <ResultadoDiferenciaAceptada resultado={resultado} />
        ) : (
          <>
            <p data-testid="aceptar-diferencia-aviso" className="text-sm text-slate-600">
              Se emite {acreditacion} por lo que la tienda contó de menos, a su cuenta corriente. La tienda recibe el
              aviso.
            </p>
            <RadioGroup
              label="¿La mercadería volvió a tu depósito?"
              orientation="horizontal"
              value={volvio}
              onValueChange={(v) => setVolvio(v as "SI" | "NO")}
              isDisabled={aceptar.isPending}
            >
              <Radio value="SI">Sí, volvió</Radio>
              <Radio value="NO">No volvió</Radio>
            </RadioGroup>
            <p data-testid="aceptar-diferencia-explicacion" className="text-xs text-slate-500">
              Si volvió, vuelve a tu stock. Si no volvió (se rompió, se perdió), se registra la baja de esa mercadería.
            </p>
          </>
        )}
      </ModalBody>
      <ModalFooter>
        {resultado ? (
          <Button color="primary" className="font-bold" onPress={onClose}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="flat" onPress={onClose} isDisabled={aceptar.isPending}>
              Cancelar
            </Button>
            <Button
              className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
              onPress={confirmar}
              isLoading={aceptar.isPending}
              isDisabled={!volvio}
            >
              Aceptar con NC
            </Button>
          </>
        )}
      </ModalFooter>
    </>
  );
}

export function AceptarDiferenciaModal({ pedido, onClose }: Props) {
  return (
    <Modal
      isOpen={pedido !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>{pedido && <Contenido key={pedido.id} pedido={pedido} onClose={onClose} />}</ModalContent>
    </Modal>
  );
}
