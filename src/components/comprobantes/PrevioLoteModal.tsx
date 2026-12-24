"use client";

import { useState } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Spinner } from "@heroui/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pedirJson, type ClaveFiltro } from "@/hooks/useComprobantes";
import { DIAS_PLAZO_ARCA } from "@/lib/constants/afip";
import { modalMotionProps } from "@/lib/motionConfig";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";

/** Qué se quiere hacer: sobre los comprobantes marcados o sobre todos los del filtro. */
export type PedidoLote = { accion: "autorizar" | "verificar" } & (
  | { comprobantesIds: number[]; filtros?: undefined }
  | { filtros: Partial<Record<ClaveFiltro, string>>; comprobantesIds?: undefined }
);

interface Previa {
  comprobantesIds: number[];
  total: number;
  elegibles: number;
  fueraDePlazo: number;
  excluidos: { comprobanteId: number; motivo: string }[];
  noEncontrados: number;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/**
 * Pre-resumen de un lote (SPEC-FISC-004 PD10): cuántos entran y cuáles no, con su motivo, antes
 * de confirmar. No se crea nada hasta tocar el botón.
 */
export default function PrevioLoteModal({ pedido, onCerrar, onCreado }: {
  pedido: PedidoLote;
  onCerrar: () => void;
  onCreado: (loteId: number) => void;
}) {
  const autoriza = pedido.accion === "autorizar";
  const hoy = fechaArgentina(new Date());
  const [fecha, setFecha] = useState("");

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["lote-previa", pedido, fecha],
    queryFn: () =>
      pedirJson<Previa>(
        "/api/facturacion/lotes/previa",
        "No se pudo armar el resumen",
        json({ ...pedido, ...(autoriza && fecha && { fecha }) }),
      ),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const confirmar = useMutation({
    mutationFn: (previa: Previa) =>
      pedirJson<{ loteId: number }>(
        autoriza ? "/api/facturacion/electronica/bulk-reprocesar" : "/api/facturacion/lotes/verificar",
        "No se pudo crear el lote",
        json({ comprobantesIds: previa.comprobantesIds, ...(autoriza && fecha && { fecha }) }),
      ),
    onSuccess: ({ loteId }) => onCreado(loteId),
  });

  const porMotivo = new Map<string, number>();
  for (const e of data?.excluidos ?? []) porMotivo.set(e.motivo, (porMotivo.get(e.motivo) ?? 0) + 1);
  const mensajeError = (error ?? confirmar.error)?.message;

  return (
    <Modal isOpen onOpenChange={(abierto) => !abierto && onCerrar()} placement="center" backdrop="opaque"
      motionProps={modalMotionProps} scrollBehavior="inside">
      <ModalContent>
        <ModalHeader>{autoriza ? "Autorizar en ARCA" : "Verificar en ARCA"}</ModalHeader>
        <ModalBody className="gap-4">
          <p className="text-sm text-slate-600">
            {autoriza
              ? "Se piden las autorizaciones en segundo plano: podés cerrar la pantalla y seguir el avance en Actividad fiscal."
              : "Solo consulta qué tiene registrado ARCA. No cambia ningún comprobante."}
          </p>
          {isFetching && !data && <Spinner label="Revisando los comprobantes…" />}
          {data && (
            <>
              <dl className="grid grid-cols-3 gap-2 text-center" aria-busy={isFetching}>
                {[
                  ["Seleccionados", data.total],
                  [autoriza ? "Se autorizan" : "Se verifican", data.elegibles],
                  ["Quedan afuera", data.excluidos.length + data.noEncontrados],
                ].map(([nombre, n]) => (
                  <div key={nombre} className="flex flex-col-reverse rounded-xl bg-slate-50 p-3">
                    <dt className="text-xs font-semibold text-slate-600">{nombre}</dt>
                    <dd className="text-xl font-black text-slate-900">{n}</dd>
                  </div>
                ))}
              </dl>
              {porMotivo.size > 0 && (
                <ul aria-label="Motivos" className="flex flex-col gap-1 text-sm text-slate-700">
                  {[...porMotivo].map(([motivo, n]) => (
                    <li key={motivo}>
                      <strong>{n}</strong> · {motivo}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {autoriza && (data?.fueraDePlazo || fecha) ? (
            <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
              Fecha nueva
              <input
                type="date" value={fecha} min={sumarDias(hoy, -DIAS_PLAZO_ARCA)} max={hoy}
                onChange={(e) => setFecha(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 px-2 text-sm"
              />
              <span className="text-xs font-normal text-slate-500">
                Se aplica a todos los comprobantes que se autorizan en este lote.
              </span>
            </label>
          ) : null}
          {mensajeError && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{mensajeError}</p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onCerrar}>Cancelar</Button>
          {error ? (
            <Button color="primary" onPress={() => refetch()}>Reintentar</Button>
          ) : (
            <Button
              color="primary"
              isLoading={confirmar.isPending}
              isDisabled={!data || isFetching || data.elegibles === 0}
              onPress={() => data && confirmar.mutate(data)}
            >
              {autoriza ? "Autorizar" : "Verificar"} {data?.elegibles ?? ""}
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
