"use client";

/**
 * Asignar a varios clientes a la vez (SPEC-CALLE-001 D10). Elegir una zona completa su
 * preventista y sus días, que se pueden cambiar antes de confirmar. Lo que queda en
 * "No cambiar" no se toca.
 */
import { useEffect, useState } from "react";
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
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { modalMotionProps } from "@/lib/motionConfig";
import { BOTON_PRINCIPAL, MensajeError, SelectorDias, SelectorOpcion, mensajeDe } from "./Campos";
import { FRECUENCIAS, cantidadDeClientes } from "./tipos";
import { useCambiarCartera, usePreventistas, useZonasDeVenta } from "./usePreventa";

interface Props {
  /** `null`: cerrado. */
  ids: number[] | null;
  onClose: () => void;
  onListo: () => void;
}

export function AsignarModal({ ids, onClose, onListo }: Props) {
  const abierto = ids !== null;
  const asignar = useCambiarCartera();
  const { data: preventistas } = usePreventistas(abierto);
  const { data: zonas = [] } = useZonasDeVenta(abierto);
  const [zonaId, setZonaId] = useState<number | null>(null);
  const [preventistaId, setPreventistaId] = useState<number | null>(null);
  const [cambiaDias, setCambiaDias] = useState(false);
  const [dias, setDias] = useState<number[]>([]);
  const [frecuencia, setFrecuencia] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setZonaId(null);
    setPreventistaId(null);
    setCambiaDias(false);
    setDias([]);
    setFrecuencia(null);
    setError(null);
  }, [abierto]);

  const elegirZona = (id: number | null) => {
    setZonaId(id);
    const zona = zonas.find((z) => z.id === id);
    if (!zona) return;
    setCambiaDias(true);
    setDias(zona.diasVisita);
    if (zona.preventista?.vigente) setPreventistaId(zona.preventista.id);
  };

  const faltanDias = cambiaDias && dias.length === 0;
  const nada = zonaId === null && preventistaId === null && !cambiaDias && frecuencia === null;

  const enviar = async () => {
    if (!ids) return;
    setError(null);
    try {
      const r = await asignar.mutateAsync({
        accion: "ASIGNAR",
        ids,
        ...(zonaId !== null && { zonaVentaId: zonaId }),
        ...(preventistaId !== null && { preventistaId }),
        ...(cambiaDias && { diasVisita: dias }),
        ...(frecuencia !== null && { frecuenciaSemanas: frecuencia }),
      });
      addToast({
        title: "Cartera actualizada",
        description: cantidadDeClientes(r.clientes ?? ids.length),
        color: "success",
      });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo asignar"));
    }
  };

  return (
    <Modal
      isOpen={abierto}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      isDismissable={!asignar.isPending}
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        <ModalHeader className="flex flex-col">
          <span className="text-lg font-extrabold leading-tight text-slate-800">
            Asignar {cantidadDeClientes(ids?.length ?? 0)}
          </span>
          <span className="text-xs font-medium text-slate-500">
            Lo que dejes en &quot;No cambiar&quot; queda como está en cada cliente.
          </span>
        </ModalHeader>
        <ModalBody className="gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorOpcion
              label="Zona de venta"
              vacio="No cambiar"
              description="Completa el preventista y los días"
              opciones={zonas}
              valor={zonaId}
              onChange={elegirZona}
              isDisabled={asignar.isPending}
            />
            <SelectorOpcion
              label="Preventista"
              vacio="No cambiar"
              opciones={preventistas?.data ?? []}
              valor={preventistaId}
              onChange={setPreventistaId}
              isDisabled={asignar.isPending}
            />
          </div>
          <div className="flex flex-col gap-2">
            {/* Con una zona elegida los días siempre van: son los que se ven acá */}
            <Checkbox
              isSelected={cambiaDias}
              onValueChange={setCambiaDias}
              isDisabled={asignar.isPending || zonaId !== null}
            >
              Cambiar los días de visita
            </Checkbox>
            {cambiaDias && (
              <SelectorDias
                dias={dias}
                onChange={setDias}
                error={faltanDias ? "Elegí al menos un día" : null}
                isDisabled={asignar.isPending}
              />
            )}
          </div>
          <SelectorOpcion
            label="Frecuencia"
            vacio="No cambiar"
            description={
              frecuencia && frecuencia > 1 ? "Se cuenta desde la próxima visita" : undefined
            }
            opciones={FRECUENCIAS.map((f) => ({ id: f.valor, nombre: f.texto }))}
            valor={frecuencia}
            onChange={setFrecuencia}
            isDisabled={asignar.isPending}
          />
          {error && <MensajeError>{error}</MensajeError>}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={asignar.isPending}>
            Cancelar
          </Button>
          <Button
            className={BOTON_PRINCIPAL}
            onPress={enviar}
            isLoading={asignar.isPending}
            isDisabled={nada || faltanDias}
          >
            Asignar
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
