"use client";

/**
 * "Agregar pedidos" a una carga armada (SPEC-PROV-008, D3, R7, R13): lista los pedidos para entregar
 * (reparto) que no están en otra carga abierta y suma los que se elijan.
 */
import { useState } from "react";
import {
  Button,
  Checkbox,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { formatearDia, plural, textoCobrar } from "./tipos";
import { useModificarCarga, usePedidosParaAgregar } from "./useEntregas";

interface Props {
  isOpen: boolean;
  cargaId: number;
  /** Pedidos que ya están en la carga (no se ofrecen). */
  pedidoIdsEnCarga: number[];
  onClose: () => void;
}

function Contenido({ cargaId, pedidoIdsEnCarga, onClose }: Omit<Props, "isOpen">) {
  const { data = [], isLoading, isError, error } = usePedidosParaAgregar(true);
  const modificar = useModificarCarga();
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const disponibles = data.filter((p) => !pedidoIdsEnCarga.includes(p.pedidoId));

  const alternar = (id: number) =>
    setElegidos((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(id)) nuevo.delete(id);
      else nuevo.add(id);
      return nuevo;
    });

  const agregar = async () => {
    setMensajeError(null);
    try {
      await modificar.mutateAsync({ id: cargaId, accion: "AGREGAR", pedidoIds: [...elegidos] });
      addToast({ title: "Pedidos agregados a la carga", description: plural(elegidos.size, "pedido", "pedidos"), color: "success" });
      onClose();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudieron agregar los pedidos");
    }
  };

  return (
    <>
      <ModalHeader>
        <span className="text-lg font-extrabold text-slate-800 leading-none">Agregar pedidos</span>
      </ModalHeader>
      <ModalBody className="flex flex-col gap-2">
        {isLoading && <p className="text-sm text-slate-500">Cargando pedidos…</p>}
        {isError && (
          <p role="alert" className="text-sm text-red-600">
            {error instanceof Error ? error.message : "No se pudieron cargar los pedidos"}
          </p>
        )}
        {!isLoading && !isError && disponibles.length === 0 && (
          <p className="text-sm text-slate-500">No hay pedidos para entregar que se puedan sumar.</p>
        )}
        {disponibles.map((p) => (
          <div key={p.pedidoId} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
            <Checkbox
              isSelected={elegidos.has(p.pedidoId)}
              onValueChange={() => alternar(p.pedidoId)}
              aria-label={`Agregar ${p.numero}`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">
                {p.numero} · {p.cliente.nombre}
              </p>
              <p className="text-xs text-slate-400">
                {[p.localidad?.nombre, p.zona?.nombre, formatearDia(p.fechaEstimada)].filter(Boolean).join(" · ")}
              </p>
            </div>
            <span className="text-xs text-slate-500">{textoCobrar(p)}</span>
          </div>
        ))}
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={modificar.isPending}>
          Cancelar
        </Button>
        <Button
          color="primary"
          className="font-bold"
          onPress={agregar}
          isLoading={modificar.isPending}
          isDisabled={elegidos.size === 0}
        >
          Agregar a la carga
        </Button>
      </ModalFooter>
    </>
  );
}

export function AgregarPedidosModal({ isOpen, ...resto }: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={resto.onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>{isOpen && <Contenido {...resto} />}</ModalContent>
    </Modal>
  );
}
