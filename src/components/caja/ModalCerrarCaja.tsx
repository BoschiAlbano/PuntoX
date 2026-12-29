"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Textarea,
} from "@heroui/react";
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  DollarSign,
  FileText,
  Lock,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  CajaApiError,
  esUltimaCajaOperativaError,
  pendientesDeError,
} from "@/hooks/useCaja";
import { handleMontoConMiles, parseMontoConMiles } from "@/lib/input/number";
import { modalMotionProps } from "@/lib/motionConfig";
import {
  type PresentacionCierre,
  aCentavos,
  deCentavos,
  formatearImporteCierre as imp,
} from "@/lib/caja/presentacionCierre";

/** Largo máximo de los motivos (igual que el servidor). */
export const MOTIVO_CIERRE_MAX = 500;

export type DatosCierre = {
  montoCierre: number;
  motivoDiferencia?: string;
  motivoCierreExcepcional?: string;
};

interface ModalCerrarCajaProps {
  isOpen: boolean;
  onOpenChange: () => void;
  /** ORDINARIO: el responsable. EXCEPCIONAL: supervisión sobre una caja ajena (motivo obligatorio). */
  modo: "ORDINARIO" | "EXCEPCIONAL";
  /** Resumen de la caja abierta (del backend): de acá salen el esperado y los totales. */
  cierre: PresentacionCierre;
  /** Nombre de la persona responsable de la caja (se muestra en el cierre excepcional). */
  responsableNombre?: string | null;
  /** Ganancia comercial de ventas: informativa, no entra al arqueo. */
  gananciaVentas?: number;
  /** El resumen tiene pagos con asociación inconsistente: el servidor va a rechazar el cierre. */
  inconsistente?: boolean;
  /** Lo que conviene saber antes de cerrar; no impide el cierre. */
  aviso?: React.ReactNode;
  isClosing: boolean;
  /** Hace el cierre; si falla, tiene que lanzar el error (se muestra en el modal). */
  onConfirmar: (datos: DatosCierre) => Promise<void>;
  /** Sin esta función no se ofrece "Imprimir Reporte" (ej.: cierre excepcional desde supervisión). */
  onImprimir?: () => void;
}

/** El contado se escribe con punto de miles y coma decimal ("6.000,50"). */
const parseMonto = parseMontoConMiles;

export function ModalCerrarCaja({
  isOpen,
  onOpenChange,
  modo,
  cierre,
  responsableNombre,
  gananciaVentas,
  inconsistente,
  aviso,
  isClosing,
  onConfirmar,
  onImprimir,
}: ModalCerrarCajaProps) {
  const [montoCierre, setMontoCierre] = useState("");
  const [motivoDiferencia, setMotivoDiferencia] = useState("");
  const [motivoExcepcional, setMotivoExcepcional] = useState("");
  const [intento, setIntento] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Al cerrar el modal se limpia todo: la próxima vez arranca vacío.
  useEffect(() => {
    if (!isOpen) {
      setMontoCierre("");
      setMotivoDiferencia("");
      setMotivoExcepcional("");
      setIntento(false);
      setError(null);
    }
  }, [isOpen]);

  const esExcepcional = modo === "EXCEPCIONAL";
  const esperado = cierre.arqueo?.esperado ?? null;
  const contado = parseMonto(montoCierre);

  // Diferencia en vivo = contado - esperado (el arqueo definitivo lo calcula el servidor).
  const diferencia =
    contado !== null && esperado !== null
      ? aCentavos(contado) - aCentavos(esperado)
      : null;
  const hayDiferencia = diferencia !== null && diferencia !== 0;

  const falta = {
    motivoDiferencia: hayDiferencia && !motivoDiferencia.trim(),
    motivoExcepcional: esExcepcional && !motivoExcepcional.trim(),
  };

  const pendientes = pendientesDeError(error);
  const ultimaCajaOperativa = esUltimaCajaOperativaError(error);

  const confirmar = async () => {
    setIntento(true);
    setError(null);
    if (contado === null) return;
    if (falta.motivoDiferencia || falta.motivoExcepcional) return;
    try {
      await onConfirmar({
        montoCierre: contado,
        motivoDiferencia: hayDiferencia ? motivoDiferencia.trim() : undefined,
        motivoCierreExcepcional: esExcepcional
          ? motivoExcepcional.trim()
          : undefined,
      });
    } catch (e) {
      setError(e instanceof Error ? e : new Error("No se pudo cerrar la caja"));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={{
        backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
        wrapper: "z-[1000]",
        base: "font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100 max-w-md",
        header: "border-b border-slate-100 pb-4 pt-5 px-6",
        body: "py-5 px-6",
        footer: "border-t border-slate-100 py-4 px-6",
        closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
      }}
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-[#67afc3]/10 border border-[#67afc3]/20 text-[#67afc3] shrink-0">
                <Lock size={18} strokeWidth={2.5} aria-hidden />
              </div>
              <div>
                <span className="text-lg font-extrabold text-slate-800 leading-none">
                  Cierre de Caja
                </span>
                <p className="text-[11px] text-slate-400 font-medium mt-0.5 capitalize">
                  {esExcepcional
                    ? "Cierre excepcional"
                    : new Date().toLocaleDateString("es-AR", {
                        weekday: "long",
                        day: "2-digit",
                        month: "long",
                        year: "numeric",
                      })}
                </p>
              </div>
            </ModalHeader>

            <ModalBody>
              <div className="space-y-4">
                {esExcepcional && (
                  <div
                    role="note"
                    className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
                  >
                    <ShieldAlert
                      size={16}
                      className="mt-0.5 shrink-0"
                      aria-hidden
                    />
                    <span>
                      Vas a cerrar la caja de{" "}
                      <strong>{responsableNombre || "otro usuario"}</strong> como
                      supervisión. Queda registrado con tu usuario y el motivo.
                    </span>
                  </div>
                )}

                {aviso}

                {inconsistente && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                  >
                    <AlertTriangle
                      size={16}
                      className="mt-0.5 shrink-0"
                      aria-hidden
                    />
                    <span>
                      Hay pagos con una asociación inconsistente: el sistema no
                      va a dejar cerrar la caja hasta resolverlos.
                    </span>
                  </div>
                )}

                {/* Totales del backend: apertura, entradas y salidas de dinero */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-1 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <Coins size={12} className="text-slate-400" aria-hidden />
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                        Apertura
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-slate-700 truncate">
                      {imp(cierre.montoInicial)}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 p-3 bg-emerald-50 border border-emerald-100 rounded-2xl">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <TrendingUp
                        size={12}
                        className="text-emerald-500"
                        aria-hidden
                      />
                      <p className="text-[9px] font-bold text-emerald-500 uppercase tracking-widest">
                        Entradas
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-emerald-600 truncate">
                      {cierre.totales ? imp(cierre.totales.entradas) : "-"}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 p-3 bg-rose-50 border border-rose-100 rounded-2xl">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <TrendingDown
                        size={12}
                        className="text-rose-400"
                        aria-hidden
                      />
                      <p className="text-[9px] font-bold text-rose-400 uppercase tracking-widest">
                        Salidas
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-rose-500 truncate">
                      {cierre.totales ? imp(cierre.totales.salidas) : "-"}
                    </p>
                  </div>
                </div>

                {/* Efectivo esperado: lo calcula el servidor del ledger completo */}
                <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-[#67afc3] to-[#4899b0] shadow-lg shadow-[#67afc3]/25">
                  <p className="text-[9px] font-bold text-white/70 uppercase tracking-widest">
                    Efectivo esperado en el cajón
                  </p>
                  <p className="text-2xl font-black leading-tight mt-1 text-white">
                    {esperado !== null ? imp(esperado) : "No disponible"}
                  </p>
                  <p className="text-[10px] text-white/70 mt-2 leading-tight">
                    Apertura + entradas en efectivo - salidas en efectivo.
                    {typeof gananciaVentas === "number"
                      ? ` Ganancia de ventas (informativa, no es efectivo): ${imp(gananciaVentas)}.`
                      : ""}
                  </p>
                </div>

                {/* Conteo físico */}
                <div className="space-y-2">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                    Conteo de caja
                  </p>
                  <Input
                    autoFocus
                    aria-label="Efectivo contado en la caja"
                    description={
                      montoCierre.trim() === ""
                        ? "Escribí el efectivo que contaste. Si no quedó efectivo, poné 0."
                        : undefined
                    }
                    isRequired
                    placeholder="Efectivo contado"
                    variant="bordered"
                    size="lg"
                    inputMode="decimal"
                    value={montoCierre}
                    onValueChange={(val) => handleMontoConMiles(val, setMontoCierre)}
                    classNames={{
                      label: "text-slate-500 font-semibold text-xs",
                      inputWrapper:
                        "h-16 border-2 border-slate-200 bg-white hover:border-[#67afc3]/50 focus-within:!border-[#67afc3] focus-within:ring-2 focus-within:ring-[#67afc3]/15 transition-all rounded-xl",
                      input: "text-2xl text-slate-800 font-black pl-1",
                    }}
                    startContent={
                      <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#67afc3]/10 border border-[#67afc3]/20 text-[#67afc3] mr-1 shrink-0">
                        <DollarSign size={17} strokeWidth={2.5} aria-hidden />
                      </div>
                    }
                  />

                  {/* Diferencia en tiempo real */}
                  {diferencia !== null && (
                    <div
                      role="status"
                      className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                        diferencia === 0
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : diferencia > 0
                            ? "bg-sky-50 text-sky-700 border border-sky-200"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                      }`}
                    >
                      {diferencia === 0 ? (
                        <CheckCircle2 size={15} strokeWidth={2.5} aria-hidden />
                      ) : (
                        <AlertTriangle size={15} strokeWidth={2.5} aria-hidden />
                      )}
                      <span>
                        Diferencia:{" "}
                        <span className="font-black">
                          {diferencia >= 0 ? "+" : ""}
                          {imp(deCentavos(diferencia))}
                        </span>
                        {diferencia < 0 && " — falta dinero en el cajón"}
                        {diferencia > 0 && " — hay dinero de más"}
                        {diferencia === 0 && " — cuadra perfecto"}
                      </span>
                    </div>
                  )}

                  {hayDiferencia && (
                    <Textarea
                      label="Motivo de la diferencia"
                      placeholder="Contá por qué no coincide el conteo con lo esperado"
                      variant="bordered"
                      isRequired
                      minRows={2}
                      maxLength={MOTIVO_CIERRE_MAX}
                      value={motivoDiferencia}
                      onValueChange={setMotivoDiferencia}
                      isInvalid={intento && falta.motivoDiferencia}
                      errorMessage="Indicá el motivo de la diferencia para cerrar la caja"
                      description={`${motivoDiferencia.length}/${MOTIVO_CIERRE_MAX}`}
                    />
                  )}

                  {esExcepcional && (
                    <Textarea
                      label="Motivo del cierre excepcional"
                      placeholder="Por qué cerrás una caja de otra persona"
                      variant="bordered"
                      isRequired
                      minRows={2}
                      maxLength={MOTIVO_CIERRE_MAX}
                      value={motivoExcepcional}
                      onValueChange={setMotivoExcepcional}
                      isInvalid={intento && falta.motivoExcepcional}
                      errorMessage="El cierre excepcional requiere un motivo"
                      description={`${motivoExcepcional.length}/${MOTIVO_CIERRE_MAX}`}
                    />
                  )}
                </div>

                {/* Error del servidor: pendientes (409) u otro */}
                {error && (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                  >
                    <span className="flex items-start gap-2">
                      <AlertTriangle
                        size={16}
                        className="mt-0.5 shrink-0"
                        aria-hidden
                      />
                      <span>{error.message}</span>
                    </span>
                    {pendientes !== null && (
                      <span className="flex flex-wrap items-center gap-2">
                        <Chip size="sm" variant="flat" color="danger">
                          {pendientes}{" "}
                          {pendientes === 1 ? "cobro pendiente" : "cobros pendientes"}
                        </Chip>
                        <Link
                          href="/caja/cobros"
                          className="font-semibold underline underline-offset-2"
                        >
                          Ir a Cobros
                        </Link>
                      </span>
                    )}
                    {ultimaCajaOperativa && (
                      <span className="text-xs">
                        Sos la última caja operativa de la sucursal: con cobros
                        pendientes solo supervisión puede hacer un cierre
                        excepcional.
                      </span>
                    )}
                    {error instanceof CajaApiError &&
                      error.details?.motivo === "SESION_SUSPENDIDA" && (
                        <span className="text-xs">
                          Hace falta un cierre excepcional de supervisión.
                        </span>
                      )}
                  </div>
                )}
              </div>
            </ModalBody>

            <ModalFooter className="gap-2 flex-wrap">
              {onImprimir && (
                <div className="flex w-full gap-2 mb-2">
                  <Button
                    onPress={onImprimir}
                    className="flex-1 bg-slate-800 hover:bg-slate-900 text-white font-bold px-6 rounded-xl shadow-md transition-all"
                    startContent={<FileText size={15} strokeWidth={2.5} aria-hidden />}
                  >
                    Imprimir Reporte
                  </Button>
                </div>
              )}
              <Button
                variant="flat"
                className="font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
                onPress={onClose}
              >
                Cancelar
              </Button>
              <Button
                onPress={confirmar}
                isLoading={isClosing}
                isDisabled={montoCierre.trim() === ""}
                className="modal-primary-action flex-1 font-bold px-6 rounded-xl transition-all"
                startContent={
                  !isClosing && <Lock size={15} strokeWidth={2.5} aria-hidden />
                }
              >
                Confirmar Cierre
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
