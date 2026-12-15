"use client";

/**
 * Acciones masivas con datos de la tabla de publicaciones (SPEC-PROV-004, D9, PD6):
 * "Cambiar mínimo y múltiplo" y "Cambiar unidad". Un solo PATCH `{ ids, cambios }` para
 * todas las filas elegidas; la validación es la misma de R5 que usa la API.
 */
import { useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { Layers } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { ConfiguracionPublicacionForm } from "./ConfiguracionPublicacionForm";
import {
  CONFIGURACION_INICIAL,
  aNumero,
  erroresConfiguracion,
  hayErrores,
  type CampoConfiguracion,
  type ValoresConfiguracion,
} from "./configuracion";
import { modalClassNames } from "./modalEstilos";
import { useAccionMasiva, type CambiosMasivos } from "./usePublicaciones";

export type TipoAccionMasiva = "CANTIDADES" | "UNIDAD";

export interface DestinoAccionMasiva {
  tipo: TipoAccionMasiva;
  ids: number[];
  /** Limpia la selección de la tabla al terminar. */
  clearSelection?: () => void;
}

const TEXTOS: Record<
  TipoAccionMasiva,
  { titulo: string; ayuda: string; campos: CampoConfiguracion[] }
> = {
  CANTIDADES: {
    titulo: "Cambiar mínimo y múltiplo",
    ayuda: "Se aplica igual a todas las publicaciones elegidas.",
    campos: ["cantidades"],
  },
  UNIDAD: {
    titulo: "Cambiar unidad",
    ayuda: "El nombre de la unidad de venta y cuántas unidades trae. Se aplica a todas las elegidas.",
    campos: ["unidad"],
  },
};

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function Contenido({ destino, onClose }: { destino: DestinoAccionMasiva; onClose: () => void }) {
  const textos = TEXTOS[destino.tipo];
  const aplicar = useAccionMasiva();
  const [valores, setValores] = useState<ValoresConfiguracion>(CONFIGURACION_INICIAL);
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const errores = erroresConfiguracion(valores, textos.campos);

  const confirmar = async () => {
    setMensajeError(null);
    const cambios: CambiosMasivos =
      destino.tipo === "CANTIDADES"
        ? {
            cantidadMinima: aNumero(valores.cantidadMinima),
            multiploVenta: aNumero(valores.multiploVenta),
          }
        : {
            nombreUnidadVenta: valores.nombreUnidadVenta.trim(),
            unidadesPorBulto: aNumero(valores.unidadesPorBulto),
          };
    try {
      const r = await aplicar.mutateAsync({ ids: destino.ids, cambios });
      addToast({
        title: textos.titulo,
        description: `${plural(r.actualizadas, "publicación actualizada", "publicaciones actualizadas")}.`,
        color: "success",
      });
      destino.clearSelection?.();
      onClose();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo aplicar el cambio");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-[#67afc3]/15 text-[#67afc3] shrink-0">
          <Layers size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">{textos.titulo}</span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {plural(destino.ids.length, "publicación elegida", "publicaciones elegidas")}
          </p>
        </div>
      </ModalHeader>
      <ModalBody>
        <p className="text-sm text-slate-500">{textos.ayuda}</p>
        <ConfiguracionPublicacionForm
          valores={valores}
          onChange={setValores}
          campos={textos.campos}
          isDisabled={aplicar.isPending}
        />
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={aplicar.isPending}>
          Cancelar
        </Button>
        <Button
          className="modal-primary-action font-semibold"
          onPress={confirmar}
          isLoading={aplicar.isPending}
          isDisabled={hayErrores(errores)}
        >
          Aplicar
        </Button>
      </ModalFooter>
    </>
  );
}

interface Props {
  /** Qué hacer y con cuáles; `null` cierra el modal. */
  destino: DestinoAccionMasiva | null;
  onClose: () => void;
}

export function AccionMasivaModal({ destino, onClose }: Props) {
  return (
    <Modal
      isOpen={destino !== null}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        {destino && (
          <Contenido key={`${destino.tipo}-${destino.ids.join(",")}`} destino={destino} onClose={onClose} />
        )}
      </ModalContent>
    </Modal>
  );
}
