"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  Textarea,
  addToast,
} from "@heroui/react";
import { Download } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import {
  MOTIVO_MAX,
  MOTIVO_MIN,
  type AccionResolucion,
} from "@/lib/facturacion/accionesResolucion";
import { historialFiscalKey } from "./HistorialFiscal";

export { MOTIVO_MIN, MOTIVO_MAX };
export type { AccionResolucion };

/** Lo que usa la pantalla de la respuesta de `POST .../[id]/resolver`. */
export interface ResultadoResolucionUi {
  success: boolean;
  accion: AccionResolucion;
  resuelto: boolean;
  estadoVisible: string;
  mensaje: string;
  exportacionSoporte?: unknown;
}

const ACCIONES: { valor: AccionResolucion; titulo: string; ayuda: string }[] = [
  {
    valor: "REVERIFICAR_Y_CONSOLIDAR",
    titulo: "Volver a verificar en ARCA",
    ayuda:
      "Consultamos de nuevo a ARCA. Si ahora coincide por completo con este comprobante, queda autorizado; si no, sigue inconsistente. No se carga ningún CAE a mano.",
  },
  {
    valor: "DERIVAR_A_SOPORTE",
    titulo: "Derivar a soporte técnico",
    ayuda:
      "No cambia el estado del comprobante. Queda registrada la derivación y te damos un archivo con el historial, sin datos sensibles, para mandarle a soporte.",
  },
];

async function mensajeDeError(res: Response, porDefecto: string) {
  try {
    const body = await res.json();
    const e = body?.error;
    return (typeof e === "string" ? e : e?.message) || porDefecto;
  } catch {
    return porDefecto;
  }
}

/** Descarga un objeto como archivo JSON. */
export function descargarJson(datos: unknown, nombre: string) {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ResolverInconsistenciaModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Id del comprobante inconsistente. */
  comprobanteId: number;
  /** Ej. "Factura B #00000012", para el encabezado. */
  etiqueta?: string;
}

/**
 * Resolución supervisada de un comprobante Inconsistente (SPEC-FISC-003 T13).
 * Pide el motivo (obligatorio) y una de las dos acciones permitidas; nunca deja
 * cargar un CAE ni liberar la reserva. Requiere `facturacion_supervision:set`
 * (la pantalla decide si muestra el botón; la API lo vuelve a validar).
 */
export default function ResolverInconsistenciaModal({
  isOpen,
  onClose,
  comprobanteId,
  etiqueta,
}: ResolverInconsistenciaModalProps) {
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const [accion, setAccion] = useState<AccionResolucion>("REVERIFICAR_Y_CONSOLIDAR");
  const [intentoEnviar, setIntentoEnviar] = useState(false);
  const [resultado, setResultado] = useState<ResultadoResolucionUi | null>(null);

  const motivoLimpio = motivo.trim();
  const motivoValido = motivoLimpio.length >= MOTIVO_MIN && motivoLimpio.length <= MOTIVO_MAX;

  const limpiar = () => {
    setMotivo("");
    setAccion("REVERIFICAR_Y_CONSOLIDAR");
    setIntentoEnviar(false);
    setResultado(null);
  };

  const resolver = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/facturacion/electronica/${comprobanteId}/resolver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivoLimpio, accion }),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo resolver la inconsistencia"));
      return (await res.json()) as ResultadoResolucionUi;
    },
    onSuccess: (r) => {
      addToast({
        title: r.resuelto
          ? "Inconsistencia resuelta"
          : r.accion === "DERIVAR_A_SOPORTE"
            ? "Derivación a soporte registrada"
            : "Verificación hecha: sigue inconsistente",
        description: r.mensaje,
        color: r.resuelto ? "success" : r.accion === "DERIVAR_A_SOPORTE" ? "primary" : "warning",
        timeout: 10000,
      });
      queryClient.invalidateQueries({ queryKey: ["comprobante"] });
      queryClient.invalidateQueries({ queryKey: historialFiscalKey(comprobanteId) });
      setResultado(r);
    },
    onError: (error: Error) => {
      addToast({ title: "No se pudo resolver", description: error.message, color: "danger" });
    },
  });

  const enviar = () => {
    setIntentoEnviar(true);
    if (!motivoValido) return;
    resolver.mutate();
  };

  const cerrar = () => {
    if (resolver.isPending) return;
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
      isDismissable={!resolver.isPending}
    >
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">Resolver inconsistencia</h2>
          <p className="text-sm font-normal text-slate-500">
            {etiqueta ? `${etiqueta} · ` : ""}Lo que figura en ARCA no coincide con lo que
            tenemos guardado.
          </p>
        </ModalHeader>

        {resultado ? (
          <>
            <ModalBody className="gap-3">
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-sm ${
                  resultado.resuelto
                    ? "border-emerald-200 bg-[#ECFDF5] text-[#047857]"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                {resultado.mensaje}
              </div>
              {resultado.accion === "DERIVAR_A_SOPORTE" && resultado.exportacionSoporte != null && (
                <Button
                  variant="bordered"
                  className="w-fit font-semibold"
                  startContent={<Download size={16} />}
                  onPress={() =>
                    descargarJson(
                      resultado.exportacionSoporte,
                      `soporte-fiscal-comprobante-${comprobanteId}.json`,
                    )
                  }
                >
                  Descargar archivo para soporte (JSON)
                </Button>
              )}
            </ModalBody>
            <ModalFooter>
              <Button color="primary" className="font-semibold" onPress={cerrar}>
                Listo
              </Button>
            </ModalFooter>
          </>
        ) : (
          <>
            <ModalBody className="gap-5">
              <RadioGroup
                label="¿Qué querés hacer?"
                value={accion}
                onValueChange={(v) => setAccion(v as AccionResolucion)}
                isDisabled={resolver.isPending}
                classNames={{ label: "text-sm font-medium text-foreground" }}
              >
                {ACCIONES.map((a) => (
                  <Radio key={a.valor} value={a.valor} description={a.ayuda}>
                    {a.titulo}
                  </Radio>
                ))}
              </RadioGroup>

              <Textarea
                label="Motivo"
                labelPlacement="outside"
                placeholder="Contá por qué resolvés esto ahora (queda en el historial)"
                variant="bordered"
                value={motivo}
                onValueChange={setMotivo}
                maxLength={MOTIVO_MAX}
                minRows={3}
                isRequired
                isInvalid={intentoEnviar && !motivoValido}
                errorMessage={`El motivo debe tener al menos ${MOTIVO_MIN} caracteres`}
                description={`${motivoLimpio.length}/${MOTIVO_MAX} (mínimo ${MOTIVO_MIN})`}
                isDisabled={resolver.isPending}
              />
            </ModalBody>
            <ModalFooter>
              <Button variant="flat" onPress={cerrar} isDisabled={resolver.isPending}>
                Cancelar
              </Button>
              <Button
                color="primary"
                className="font-semibold"
                onPress={enviar}
                isLoading={resolver.isPending}
              >
                {accion === "DERIVAR_A_SOPORTE" ? "Derivar a soporte" : "Verificar y consolidar"}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
