"use client";

/**
 * Modal de una zona de venta (SPEC-CALLE-001 D5, D7, PQ5). Guardar no toca a los clientes: si
 * cambiaron el preventista o los días y la zona tiene clientes, un segundo paso pregunta si
 * pasárselos.
 */
import { useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { MapPinned } from "lucide-react";
import {
  inputClassNames,
  modalClassNames,
} from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import type { GenericFormProps } from "@/components/shared/GenericCrud";
import { modalMotionProps } from "@/lib/motionConfig";
import {
  BOTON_PRINCIPAL,
  MensajeError,
  SelectorDias,
  SelectorOpcion,
  mensajeDe,
  opcionesDePreventista,
} from "./Campos";
import {
  cantidadDeClientes,
  textoDias,
  type CambiosDeZona,
  type ZonaVenta,
  type ZonaVentaRow,
} from "./tipos";
import { useGuardarZonaVenta, usePreventistas, useReasignarZona } from "./usePreventa";

export default function ZonaVentaForm({ isOpen, onClose, initialData }: GenericFormProps<ZonaVentaRow>) {
  const guardar = useGuardarZonaVenta();
  const reasignar = useReasignarZona();
  const { data: preventistas } = usePreventistas(isOpen);
  const { data: zonasReparto = [] } = useZonasActivas(isOpen);

  const [nombre, setNombre] = useState("");
  const [dias, setDias] = useState<number[]>([]);
  const [preventistaId, setPreventistaId] = useState<number | null>(null);
  const [zonaRepartoId, setZonaRepartoId] = useState<number | null>(null);
  const [intentado, setIntentado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** La zona recién guardada, mientras se pregunta por sus clientes. */
  const [guardada, setGuardada] = useState<{ zona: ZonaVenta; cambios: CambiosDeZona } | null>(null);
  const [pasarPreventista, setPasarPreventista] = useState(true);
  const [pasarDias, setPasarDias] = useState(true);
  const [incluirPropios, setIncluirPropios] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNombre(initialData?.nombre ?? "");
    setDias(initialData?.diasVisita ?? []);
    setPreventistaId(initialData?.preventista?.id ?? null);
    setZonaRepartoId(initialData?.zonaReparto?.id ?? null);
    setIntentado(false);
    setError(null);
    setGuardada(null);
    setPasarPreventista(true);
    setPasarDias(true);
    setIncluirPropios(false);
  }, [isOpen, initialData]);

  const ocupado = guardar.isPending || reasignar.isPending;
  const errorNombre = nombre.trim() ? null : "El nombre de la zona es obligatorio";
  const errorDias = dias.length ? null : "Elegí al menos un día de visita";
  const reparto = zonasReparto.find((z) => z.id === zonaRepartoId);

  const enviar = async () => {
    setIntentado(true);
    setError(null);
    if (errorNombre || errorDias) return;
    try {
      const zona = await guardar.mutateAsync({
        ...(initialData && { id: initialData.id }),
        nombre: nombre.trim(),
        diasVisita: dias,
        preventistaId,
        zonaRepartoId,
      });
      addToast({
        title: initialData ? "Zona actualizada" : "Zona creada",
        description: zona.nombre,
        color: "success",
      });
      const { cambios } = zona;
      if (cambios && zona.cantidadClientes > 0 && (cambios.preventista || cambios.dias)) {
        setGuardada({ zona, cambios });
      } else {
        onClose();
      }
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar la zona"));
    }
  };

  const pasar = async () => {
    if (!guardada) return;
    const { zona, cambios } = guardada;
    setError(null);
    try {
      await reasignar.mutateAsync({
        id: zona.id,
        preventista: cambios.preventista && pasarPreventista,
        dias: cambios.dias && pasarDias,
        diasAnteriores: cambios.diasAnteriores,
        incluirDiasPropios: incluirPropios,
      });
      addToast({ title: "Clientes actualizados", description: zona.nombre, color: "success" });
      onClose();
    } catch (e) {
      setError(mensajeDe(e, "No se pudieron pasar los clientes"));
    }
  };

  const nadaElegido =
    !guardada ||
    !((guardada.cambios.preventista && pasarPreventista) || (guardada.cambios.dias && pasarDias));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      isDismissable={!ocupado}
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        <ModalHeader className="flex items-center gap-3">
          <div className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 p-2 text-[#0066FF]">
            <MapPinned size={18} strokeWidth={2.5} aria-hidden />
          </div>
          <div>
            <span className="text-lg font-extrabold leading-none text-slate-800">
              {guardada ? "¿Pasar los cambios a sus clientes?" : initialData ? "Editar zona" : "Nueva zona de venta"}
            </span>
            <p className="mt-0.5 text-[11px] font-medium text-slate-400">
              {guardada
                ? "La zona ya se guardó. Los clientes siguen como estaban."
                : "Por dónde pasa el preventista y qué días."}
            </p>
          </div>
        </ModalHeader>

        {guardada ? (
          <>
            <ModalBody className="gap-4">
              <p className="text-sm text-slate-700">
                La zona {guardada.zona.nombre} tiene {cantidadDeClientes(guardada.zona.cantidadClientes)}.
              </p>
              {guardada.cambios.preventista && (
                <Checkbox isSelected={pasarPreventista} onValueChange={setPasarPreventista}>
                  Pasar los clientes a {guardada.zona.preventista?.nombre}
                </Checkbox>
              )}
              {guardada.cambios.dias && (
                <Checkbox isSelected={pasarDias} onValueChange={setPasarDias}>
                  Cambiar los días de visita a {textoDias(guardada.zona.diasVisita)}
                </Checkbox>
              )}
              {guardada.cambios.dias && guardada.cambios.clientesConDiasPropios > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm text-amber-800">
                    {cantidadDeClientes(guardada.cambios.clientesConDiasPropios)}{" "}
                    {guardada.cambios.clientesConDiasPropios === 1 ? "tiene" : "tienen"} días distintos a
                    los que tenía la zona: no se {guardada.cambios.clientesConDiasPropios === 1 ? "toca" : "tocan"}.
                  </p>
                  <Checkbox
                    size="sm"
                    className="mt-1"
                    isSelected={incluirPropios}
                    onValueChange={setIncluirPropios}
                    isDisabled={!pasarDias}
                  >
                    Cambiarlos también
                  </Checkbox>
                </div>
              )}
              {error && <MensajeError>{error}</MensajeError>}
            </ModalBody>
            <ModalFooter>
              <Button variant="flat" onPress={onClose} isDisabled={ocupado}>
                Dejarlos como están
              </Button>
              <Button className={BOTON_PRINCIPAL} onPress={pasar} isLoading={ocupado} isDisabled={nadaElegido}>
                Pasar a los clientes
              </Button>
            </ModalFooter>
          </>
        ) : (
          <>
            <ModalBody className="gap-5">
              <Input
                label="Nombre de la zona"
                placeholder="Centro, Ruta 3…"
                value={nombre}
                onValueChange={setNombre}
                maxLength={80}
                isRequired
                isInvalid={intentado && !!errorNombre}
                errorMessage={intentado ? errorNombre : undefined}
                isDisabled={ocupado}
                classNames={inputClassNames}
              />
              <SelectorDias
                dias={dias}
                onChange={setDias}
                error={intentado ? errorDias : null}
                isDisabled={ocupado}
              />
              <SelectorOpcion
                label="Preventista"
                vacio="Sin preventista"
                description="Se propone al asignar clientes a la zona"
                opciones={opcionesDePreventista(preventistas, initialData?.preventista)}
                valor={preventistaId}
                onChange={setPreventistaId}
                isDisabled={ocupado}
              />
              {(zonasReparto.length > 0 || initialData?.zonaReparto) && (
                <SelectorOpcion
                  label="Zona de reparto"
                  vacio="Ninguna"
                  description={
                    reparto ? `Se entrega ${textoDias(reparto.diasReparto)}` : "Para ver los días de entrega"
                  }
                  opciones={
                    initialData?.zonaReparto && !zonasReparto.some((z) => z.id === initialData.zonaReparto!.id)
                      ? [...zonasReparto, initialData.zonaReparto]
                      : zonasReparto
                  }
                  valor={zonaRepartoId}
                  onChange={setZonaRepartoId}
                  isDisabled={ocupado}
                />
              )}
              {error && <MensajeError>{error}</MensajeError>}
            </ModalBody>
            <ModalFooter>
              <Button variant="flat" onPress={onClose} isDisabled={ocupado}>
                Cancelar
              </Button>
              <Button className={BOTON_PRINCIPAL} onPress={enviar} isLoading={ocupado}>
                {initialData ? "Guardar cambios" : "Crear zona"}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
