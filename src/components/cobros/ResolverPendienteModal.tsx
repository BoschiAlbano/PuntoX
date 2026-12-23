"use client";

/**
 * "Resolver" un pendiente de entregas con la caja abierta (SPEC-PROV-008, D15, CAJA-6):
 * - NC por emitir: confirma y emite la NC (o la devolución) con los renglones que quedaron guardados;
 *   muestra lo que dijo ARCA.
 * - Cobro por registrar: el monto y los medios que trajo el repartidor, que la caja puede corregir si
 *   recibió otra cosa, y los registra aplicados a la factura del pedido.
 */
import { useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { CheckCircle2, FileMinus2, Wallet } from "lucide-react";
import { ResultadoNotaCredito } from "@/components/portal-proveedor/pedidos/ResultadoNotaCredito";
import {
  TITULO_PENDIENTE,
  mediosDeCobroPendiente,
  nombreDeMedio,
  textoCobroResuelto,
  textoDePendiente,
  type MedioDeCobro,
  type PendienteCajaDto,
  type ResultadoResolverPendiente,
} from "@/components/portal-proveedor/pedidos/entrega";
import { modalClassNames, inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { useResolverPendiente } from "./usePendientesEntregas";

/** Pasa un texto con coma o punto a número (`null` si no es un número). */
function aNumero(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Centavos enteros, para comparar montos sin errores de coma flotante. */
const aCentavos = (monto: number) => Math.round(monto * 100);

function Contenido({ pendiente, onClose }: { pendiente: PendienteCajaDto; onClose: () => void }) {
  const resolver = useResolverPendiente();
  const esCobro = pendiente.tipo === "COBRO_POR_REGISTRAR";
  const originales = esCobro ? mediosDeCobroPendiente(pendiente.datos) : [];
  const [montos, setMontos] = useState<string[]>(originales.map((m) => String(m.monto).replace(".", ",")));
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoResolverPendiente | null>(null);

  const medios: MedioDeCobro[] = originales.map((m, i) => ({ ...m, monto: aNumero(montos[i] ?? "") ?? NaN }));
  const montosValidos = medios.every((m) => Number.isFinite(m.monto) && m.monto >= 0);
  const conMonto = medios.filter((m) => m.monto > 0);
  const total = montosValidos ? conMonto.reduce((acc, m) => acc + m.monto, 0) : 0;
  const sinCobro = esCobro && (!montosValidos || conMonto.length === 0);
  const corregido = esCobro && originales.some((m, i) => aCentavos(m.monto) !== aCentavos(medios[i].monto));

  const confirmar = async () => {
    setMensajeError(null);
    try {
      const r = await resolver.mutateAsync({
        pendiente,
        // Solo se manda lo corregido: sin cambios, la API usa lo que dejó quien marcó la parada
        ...(corregido
          ? {
              datos: {
                monto: Math.round(total * 100) / 100,
                formasPago: conMonto.map((m) => ({
                  tipoPago: m.tipoPago,
                  monto: m.monto,
                  ...(m.chequeId ? { chequeId: m.chequeId } : {}),
                })),
              },
            }
          : {}),
      });
      setResultado(r);
      addToast({
        title: esCobro ? "Cobro registrado" : "Nota de crédito emitida",
        description: `${pendiente.numeroPedido} · ${pendiente.cliente}`,
        color: "success",
      });
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo resolver el pendiente");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 shrink-0">
          {esCobro ? <Wallet size={18} strokeWidth={2.5} aria-hidden /> : <FileMinus2 size={18} strokeWidth={2.5} aria-hidden />}
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            {resultado ? "Pendiente resuelto" : TITULO_PENDIENTE[pendiente.tipo]}
          </span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {pendiente.numeroPedido} · {pendiente.cliente}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        {resultado ? (
          <div role="status" data-testid="resultado-pendiente" className="flex flex-col gap-3 text-sm">
            <p className="flex items-center gap-2 font-semibold text-slate-700">
              <CheckCircle2 size={18} className="text-emerald-600" aria-hidden /> Quedó resuelto
            </p>
            {resultado.notaCredito && <ResultadoNotaCredito nc={resultado.notaCredito} testId="pendiente-nc" />}
            {resultado.cobro && (
              <p
                data-testid="pendiente-cobro"
                className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900"
              >
                {textoCobroResuelto(resultado.cobro)}
              </p>
            )}
            {resultado.bajas > 0 && (
              <p className="text-slate-600">
                Se registró {resultado.bajas === 1 ? "1 baja" : `${resultado.bajas} bajas`} de stock por rotura o vencido.
              </p>
            )}
          </div>
        ) : esCobro ? (
          <>
            <p className="text-sm text-slate-600">
              Lo que se cobró en la entrega, para registrarlo en esta caja. Si recibiste otra cosa, corregí los montos.
            </p>
            <div className="flex flex-col gap-2">
              {originales.map((m, i) => (
                <Input
                  key={`${m.tipoPago}-${i}`}
                  label={nombreDeMedio(m.tipoPago)}
                  inputMode="decimal"
                  startContent={<span className="text-slate-400">$</span>}
                  value={montos[i] ?? ""}
                  onValueChange={(v) => setMontos((prev) => prev.map((x, j) => (j === i ? v : x)))}
                  isInvalid={!Number.isFinite(medios[i].monto) || medios[i].monto < 0}
                  classNames={inputClassNames}
                />
              ))}
            </div>
            <p data-testid="total-cobro-pendiente" className="text-sm font-bold text-slate-700">
              Total a registrar: {formatearPesos(total)}
            </p>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              Se emite la nota de crédito (o la devolución) con la caja abierta de esta sucursal. La mercadería vuelve
              al depósito y lo roto o vencido se da de baja.
            </p>
            <p data-testid="detalle-pendiente" className="rounded-xl bg-slate-50 p-3 text-sm font-medium text-slate-700">
              {textoDePendiente(pendiente)}
            </p>
          </>
        )}
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        {resultado ? (
          <Button color="primary" className="font-bold" onPress={onClose}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="flat" onPress={onClose} isDisabled={resolver.isPending}>
              Cancelar
            </Button>
            <Button
              className="bg-[#FF6100] font-bold text-white"
              onPress={confirmar}
              isLoading={resolver.isPending}
              isDisabled={sinCobro}
            >
              {esCobro ? "Registrar cobro" : "Emitir nota de crédito"}
            </Button>
          </>
        )}
      </ModalFooter>
    </>
  );
}

interface Props {
  /** Pendiente a resolver; `null` cierra el modal. */
  pendiente: PendienteCajaDto | null;
  onClose: () => void;
}

export function ResolverPendienteModal({ pendiente, onClose }: Props) {
  return (
    <Modal
      isOpen={pendiente !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>{pendiente && <Contenido key={pendiente.id} pendiente={pendiente} onClose={onClose} />}</ModalContent>
    </Modal>
  );
}
