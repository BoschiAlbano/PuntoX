"use client";

/**
 * Modal para crear o editar una zona de reparto (SPEC-PROV-007, D1, D9, §5.4): nombre, días de
 * reparto (al menos uno) y localidades con buscador. Las localidades que ya están en otra zona
 * salen marcadas y no se pueden elegir. Guarda por su cuenta (no usa `onSubmit` de `GenericCrud`)
 * para mostrar los errores 409 de la API dentro del modal ("Quilmes ya está en la zona Centro").
 */
import { useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { Truck } from "lucide-react";
import type { GenericFormProps } from "@/components/shared/GenericCrud";
import { modalMotionProps } from "@/lib/motionConfig";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { SelectorLocalidades } from "./SelectorLocalidades";
import {
  DIAS_SEMANA,
  NOMBRE_ZONA_MAX,
  type LocalidadElegida,
  type ZonaRow,
} from "./tipos";
import { useGuardarZona, useLocalidadesOcupadas } from "./useReparto";

/** Localidades de la zona que se edita, como las usa el selector. */
function elegidasDe(zona: ZonaRow | null): LocalidadElegida[] {
  return (zona?.localidades ?? []).map((l) => ({
    id: l.id,
    nombre: l.nombre,
    detalle: [l.departamento, l.provincia].filter(Boolean).join(", "),
  }));
}

export default function ZonaForm({ isOpen, onClose, initialData }: GenericFormProps<ZonaRow>) {
  const guardar = useGuardarZona();
  const edita = initialData !== null;
  const { data: ocupadasLista = [] } = useLocalidadesOcupadas(initialData?.id ?? null, isOpen);
  const ocupadas = new Map(ocupadasLista.map((o) => [o.localidadId, o.zonaNombre]));

  const [nombre, setNombre] = useState("");
  const [dias, setDias] = useState<string[]>([]);
  const [localidades, setLocalidades] = useState<LocalidadElegida[]>([]);
  const [intentado, setIntentado] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  // Al abrir, el formulario arranca con la zona (o vacío): el modal conserva el estado entre aperturas
  useEffect(() => {
    if (!isOpen) return;
    setNombre(initialData?.nombre ?? "");
    setDias((initialData?.diasReparto ?? []).map(String));
    setLocalidades(elegidasDe(initialData));
    setIntentado(false);
    setErrorApi(null);
  }, [isOpen, initialData]);

  const nombreLimpio = nombre.trim();
  const errorNombre = nombreLimpio.length === 0 ? "El nombre de la zona es obligatorio" : null;
  const errorDias = dias.length === 0 ? "Elegí al menos un día de reparto" : null;

  const enviar = async () => {
    setIntentado(true);
    setErrorApi(null);
    if (errorNombre || errorDias) return;
    try {
      await guardar.mutateAsync({
        ...(initialData ? { id: initialData.id } : {}),
        nombre: nombreLimpio,
        diasReparto: dias.map(Number).sort((a, b) => a - b),
        localidadIds: localidades.map((l) => l.id),
      });
      addToast({
        title: edita ? "Zona actualizada" : "Zona creada",
        description: nombreLimpio,
        color: "success",
      });
      onClose();
    } catch (e) {
      setErrorApi(e instanceof Error ? e.message : "No se pudo guardar la zona");
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      isDismissable={!guardar.isPending}
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        <ModalHeader className="flex items-center gap-3">
          <div className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 p-2 text-[#0066FF]">
            <Truck size={18} strokeWidth={2.5} aria-hidden />
          </div>
          <div>
            <span className="text-lg font-extrabold leading-none text-slate-800">
              {edita ? "Editar zona" : "Nueva zona"}
            </span>
            <p className="mt-0.5 text-[11px] font-medium text-slate-400">
              Una localidad está en una sola zona. Las zonas definen qué días repartís y a dónde.
            </p>
          </div>
        </ModalHeader>
        <ModalBody className="gap-5">
          <Input
            label="Nombre de la zona"
            placeholder="Centro, Zona sur…"
            value={nombre}
            onValueChange={setNombre}
            maxLength={NOMBRE_ZONA_MAX}
            isRequired
            isInvalid={intentado && errorNombre !== null}
            errorMessage={intentado ? errorNombre : undefined}
            isDisabled={guardar.isPending}
            classNames={inputClassNames}
          />

          <CheckboxGroup
            label="Días de reparto"
            description="Los días de la semana en que llegás a esta zona"
            orientation="horizontal"
            value={dias}
            onValueChange={setDias}
            isInvalid={intentado && errorDias !== null}
            errorMessage={intentado ? errorDias : undefined}
            isDisabled={guardar.isPending}
            classNames={{ wrapper: "flex-wrap gap-x-4 gap-y-2" }}
          >
            {DIAS_SEMANA.map((d) => (
              <Checkbox key={d.valor} value={String(d.valor)}>
                {d.largo}
              </Checkbox>
            ))}
          </CheckboxGroup>

          <SelectorLocalidades
            seleccion={localidades}
            onChange={setLocalidades}
            ocupadas={ocupadas}
            isDisabled={guardar.isPending}
          />

          {errorApi && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
            >
              {errorApi}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
            onPress={enviar}
            isLoading={guardar.isPending}
          >
            {edita ? "Guardar cambios" : "Crear zona"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
