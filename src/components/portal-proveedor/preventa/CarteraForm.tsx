"use client";

/** Modal de un cliente de la cartera (SPEC-CALLE-001 D6, D9): preventista, días y ubicación. */
import { useEffect, useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Textarea,
  addToast,
} from "@heroui/react";
import {
  inputClassNames,
  modalClassNames,
} from "@/components/portal-proveedor/publicaciones/modalEstilos";
import type { GenericFormProps } from "@/components/shared/GenericCrud";
import { modalMotionProps } from "@/lib/motionConfig";
import { proximaVisita } from "@/lib/preventa/ruta";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { CampoUbicacion, type Punto } from "./CampoUbicacion";
import {
  BOTON_PRINCIPAL,
  MensajeError,
  SelectorDias,
  SelectorOpcion,
  mensajeDe,
  opcionesDePreventista,
} from "./Campos";
import { FRECUENCIAS, textoDias, type CarteraRow } from "./tipos";
import { useCambiarCartera, usePreventistas, useZonasDeVenta } from "./usePreventa";

interface Borrador {
  zonaVentaId: number | null;
  preventistaId: number | null;
  diasVisita: number[];
  frecuenciaSemanas: number;
  /** Vacía: la próxima visita. */
  fechaReferencia: string;
  punto: Punto | null;
  horarioAtencion: string;
  observaciones: string;
}

const borradorDe = (c: CarteraRow | null): Borrador => ({
  zonaVentaId: c?.zona?.id ?? null,
  preventistaId: c?.preventista?.id ?? null,
  diasVisita: c?.diasVisita ?? [],
  frecuenciaSemanas: c?.frecuenciaSemanas ?? 1,
  fechaReferencia: c?.fechaReferencia ?? "",
  punto: c?.latitud != null && c.longitud != null ? { latitud: c.latitud, longitud: c.longitud } : null,
  horarioAtencion: c?.horarioAtencion ?? "",
  observaciones: c?.observaciones ?? "",
});

export default function CarteraForm({ isOpen, onClose, initialData }: GenericFormProps<CarteraRow>) {
  const guardar = useCambiarCartera();
  const { data: preventistas } = usePreventistas(isOpen);
  const { data: zonas = [] } = useZonasDeVenta(isOpen);
  const [b, setB] = useState<Borrador>(() => borradorDe(initialData));
  const [error, setError] = useState<string | null>(null);
  const cambiar = (cambio: Partial<Borrador>) => setB((previo) => ({ ...previo, ...cambio }));

  useEffect(() => {
    if (!isOpen) return;
    setB(borradorDe(initialData));
    setError(null);
  }, [isOpen, initialData]);

  if (!initialData) return null;
  const cliente = initialData;
  const hoy = fechaArgentina(new Date());

  /** Al elegir una zona se proponen su preventista y sus días; se pueden cambiar (D7). */
  const elegirZona = (id: number | null) => {
    const zona = zonas.find((z) => z.id === id);
    cambiar({
      zonaVentaId: id,
      ...(zona && { diasVisita: zona.diasVisita }),
      ...(zona?.preventista?.vigente && { preventistaId: zona.preventista.id }),
    });
  };

  const enviar = async () => {
    setError(null);
    const { punto, fechaReferencia, ...datos } = b;
    try {
      await guardar.mutateAsync({
        id: cliente.id,
        ...datos,
        ...(fechaReferencia && { fechaReferencia }),
        latitud: punto?.latitud ?? null,
        longitud: punto?.longitud ?? null,
      });
      addToast({ title: "Cartera actualizada", description: cliente.nombre, color: "success" });
      onClose();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar"));
    }
  };

  const zonaElegida = zonas.find((z) => z.id === b.zonaVentaId);
  const referencia = b.fechaReferencia || proximaVisita(b.diasVisita, hoy);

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
        <ModalHeader className="flex flex-col">
          <span className="text-lg font-extrabold leading-tight text-slate-800">{cliente.nombre}</span>
          <span className="text-xs font-medium text-slate-500">
            {cliente.direccion}, {cliente.localidad.nombre}
          </span>
        </ModalHeader>
        <ModalBody className="gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectorOpcion
              label="Zona de venta"
              vacio="Sin zona"
              description={
                zonaElegida?.zonaReparto
                  ? `Se entrega ${textoDias(zonaElegida.zonaReparto.diasReparto)}`
                  : undefined
              }
              // La zona que tenía se ve aunque hoy esté desactivada
              opciones={
                cliente.zona && !zonas.some((z) => z.id === cliente.zona!.id)
                  ? [...zonas, cliente.zona]
                  : zonas
              }
              valor={b.zonaVentaId}
              onChange={elegirZona}
              isDisabled={guardar.isPending}
            />
            <SelectorOpcion
              label="Preventista"
              vacio="Sin preventista"
              opciones={opcionesDePreventista(preventistas, cliente.preventista)}
              valor={b.preventistaId}
              onChange={(preventistaId) => cambiar({ preventistaId })}
              isDisabled={guardar.isPending}
            />
          </div>
          <SelectorDias
            dias={b.diasVisita}
            onChange={(diasVisita) => cambiar({ diasVisita })}
            description={b.diasVisita.length === 0 ? "Sin días, no aparece en ninguna ruta" : undefined}
            isDisabled={guardar.isPending}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Frecuencia"
              selectedKeys={[String(b.frecuenciaSemanas)]}
              disallowEmptySelection
              onSelectionChange={(claves) => cambiar({ frecuenciaSemanas: Number([...claves][0]) })}
              isDisabled={guardar.isPending}
            >
              {FRECUENCIAS.map((f) => (
                <SelectItem key={String(f.valor)}>{f.texto}</SelectItem>
              ))}
            </Select>
            <Input
              type="date"
              label={b.frecuenciaSemanas === 1 ? "Se visita desde" : "Contando desde"}
              description={
                b.frecuenciaSemanas === 1 ? undefined : "Se cuentan las semanas desde la de esta fecha"
              }
              value={referencia}
              onValueChange={(fechaReferencia) => cambiar({ fechaReferencia })}
              isDisabled={guardar.isPending}
              classNames={inputClassNames}
            />
          </div>
          <CampoUbicacion
            cliente={cliente}
            punto={b.punto}
            onChange={(punto) => cambiar({ punto })}
            isDisabled={guardar.isPending}
          />
          <Input
            label="Horario de atención"
            placeholder="8 a 13 y 17 a 21"
            value={b.horarioAtencion}
            onValueChange={(horarioAtencion) => cambiar({ horarioAtencion })}
            maxLength={150}
            isDisabled={guardar.isPending}
            classNames={inputClassNames}
          />
          <Textarea
            label="Observaciones"
            placeholder="Cierra a la siesta, preguntar por Marta…"
            value={b.observaciones}
            onValueChange={(observaciones) => cambiar({ observaciones })}
            maxLength={500}
            minRows={2}
            isDisabled={guardar.isPending}
            classNames={inputClassNames}
          />
          {error && <MensajeError>{error}</MensajeError>}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button className={BOTON_PRINCIPAL} onPress={enviar} isLoading={guardar.isPending}>
            Guardar cambios
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
