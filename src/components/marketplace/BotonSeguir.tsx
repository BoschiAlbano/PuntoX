"use client";

/**
 * "Seguir" / "Siguiendo" (SPEC-PROV-012, D1, D2, §5.4). Con "Siguiendo" se abre el menú para silenciar,
 * elegir qué novedades recibir y dejar de seguir. Sin `marketplace:set` no se muestra.
 */
import { useState } from "react";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Switch,
} from "@heroui/react";
import { Bell, BellOff, ChevronDown, Heart, HeartOff, SlidersHorizontal } from "lucide-react";
import { usePuedeEscribirMarketplace } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { TIPOS_SILENCIABLES, type TipoSilenciable } from "@/lib/validations/comunicados.schema";
import { modalClassNames } from "./modalEstilos";
import { NOMBRE_TIPO } from "./tiposComunicado";
import { useCambiarSeguimiento, type SeguimientoDto } from "./useSeguimiento";

interface Props {
  proveedor: { id: number; nombre: string };
  /** `null` si no lo sigue; `undefined` si todavía no se sabe (no se muestra nada). */
  seguimiento: SeguimientoDto | null | undefined;
}

const silenciables = (tipos: string[]): TipoSilenciable[] =>
  TIPOS_SILENCIABLES.filter((t) => tipos.includes(t));

/** Qué novedades de este proveedor recibir. Se monta al abrir: arranca siempre de lo guardado. */
function FormularioPreferencias({
  seguimiento,
  onGuardar,
  onCerrar,
}: {
  seguimiento: SeguimientoDto;
  onGuardar: (silenciado: boolean, tipos: TipoSilenciable[]) => void;
  onCerrar: () => void;
}) {
  const [silenciado, setSilenciado] = useState(seguimiento.silenciado);
  const [tipos, setTipos] = useState(() => silenciables(seguimiento.tiposSilenciados));
  return (
    <>
      <ModalBody className="flex flex-col gap-4">
        <Switch size="sm" isSelected={silenciado} onValueChange={setSilenciado}>
          Silenciar todo
        </Switch>
        <div role="group" aria-label="Novedades que recibís" className="flex flex-col gap-3 border-t border-slate-100 pt-4">
          {TIPOS_SILENCIABLES.map((tipo) => (
            <Switch
              key={tipo}
              size="sm"
              isDisabled={silenciado}
              isSelected={!silenciado && !tipos.includes(tipo)}
              onValueChange={(recibe) =>
                setTipos((previos) => (recibe ? previos.filter((t) => t !== tipo) : [...previos, tipo]))
              }
            >
              {NOMBRE_TIPO[tipo]}
            </Switch>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          Los avisos de tus pedidos y los de “Avisame cuando haya” te llegan siempre.
        </p>
      </ModalBody>
      <ModalFooter>
        <Button variant="light" onPress={onCerrar}>
          Cancelar
        </Button>
        <Button color="primary" onPress={() => onGuardar(silenciado, silenciables(tipos))}>
          Guardar
        </Button>
      </ModalFooter>
    </>
  );
}

export function BotonSeguir({ proveedor, seguimiento }: Props) {
  const puedeEscribir = usePuedeEscribirMarketplace();
  const cambiar = useCambiarSeguimiento(proveedor.id, seguimiento ?? null);
  const [eligiendo, setEligiendo] = useState(false);

  if (!puedeEscribir || seguimiento === undefined) return null;

  if (seguimiento === null) {
    return (
      <Button
        size="sm"
        variant="bordered"
        color="primary"
        isDisabled={cambiar.isPending}
        startContent={<Heart size={14} aria-hidden />}
        aria-label={`Seguir a ${proveedor.nombre}`}
        onPress={() => cambiar.mutate({ accion: "SEGUIR" })}
      >
        Seguir
      </Button>
    );
  }

  const { silenciado } = seguimiento;
  const guardar = (silenciar: boolean, tiposSilenciados: TipoSilenciable[]) =>
    cambiar.mutate({ accion: "PREFERENCIAS", silenciado: silenciar, tiposSilenciados });

  const alElegir = (clave: string) => {
    if (clave === "silenciar") guardar(!silenciado, silenciables(seguimiento.tiposSilenciados));
    if (clave === "elegir") setEligiendo(true);
    if (clave === "dejar") cambiar.mutate({ accion: "DEJAR" });
  };

  return (
    <>
      <Dropdown placement="bottom-end">
        <DropdownTrigger>
          <Button
            size="sm"
            variant="flat"
            color="primary"
            isDisabled={cambiar.isPending}
            startContent={
              silenciado ? <BellOff size={14} aria-hidden /> : <Heart size={14} fill="currentColor" aria-hidden />
            }
            endContent={<ChevronDown size={14} aria-hidden />}
            aria-label={`Siguiendo a ${proveedor.nombre}${silenciado ? ", silenciado" : ""}. Ver opciones`}
          >
            Siguiendo
          </Button>
        </DropdownTrigger>
        <DropdownMenu
          aria-label={`Opciones de ${proveedor.nombre}`}
          onAction={(clave) => alElegir(String(clave))}
        >
          <DropdownItem
            key="silenciar"
            startContent={silenciado ? <Bell size={16} aria-hidden /> : <BellOff size={16} aria-hidden />}
          >
            {silenciado ? "Volver a recibir novedades" : "Silenciar"}
          </DropdownItem>
          <DropdownItem key="elegir" startContent={<SlidersHorizontal size={16} aria-hidden />}>
            Elegir qué recibir
          </DropdownItem>
          <DropdownItem
            key="dejar"
            className="text-danger"
            color="danger"
            startContent={<HeartOff size={16} aria-hidden />}
          >
            Dejar de seguir
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>

      <Modal
        isOpen={eligiendo}
        onOpenChange={setEligiendo}
        backdrop="opaque"
        placement="center"
        scrollBehavior="inside"
        motionProps={modalMotionProps}
        classNames={modalClassNames}
      >
        <ModalContent>
          {(cerrar) => (
            <>
              <ModalHeader className="flex flex-col gap-0.5">
                <span className="text-lg font-extrabold text-slate-800">Qué querés recibir</span>
                <span className="break-words text-xs font-medium text-slate-500">
                  Novedades de {proveedor.nombre}
                </span>
              </ModalHeader>
              <FormularioPreferencias
                seguimiento={seguimiento}
                onCerrar={cerrar}
                onGuardar={(silenciar, tipos) => {
                  guardar(silenciar, tipos);
                  cerrar();
                }}
              />
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
