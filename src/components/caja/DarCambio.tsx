"use client";

/** Dar cambio a un repartidor o a un preventista (SPEC-CALLE-003 D10). Lo hace quien abrió la caja. */
import { useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { HandCoins } from "lucide-react";
import { MensajeError, SelectorOpcion } from "@/components/portal-proveedor/preventa/Campos";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import type { SesionCajaDto } from "@/hooks/useCaja";
import { handleMontoConMiles, parseMontoConMiles } from "@/lib/input/number";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearPesos } from "@/lib/pedidos/numero";
import { modulosActivos } from "@/lib/tenant/modulos";
import { useUserStore } from "@/store/useUserStore";
import { useDarCambio, usePersonasDeLaCalle } from "./useRendiciones";

function DarCambio({ onClose }: { onClose: () => void }) {
  const personas = usePersonasDeLaCalle();
  const dar = useDarCambio();
  const [persona, setPersona] = useState<number | null>(null);
  const [monto, setMonto] = useState("");
  const importe = parseMontoConMiles(monto);
  const confirmar = () =>
    dar.mutate(
      { usuarioId: persona!, monto: importe! },
      {
        onSuccess: (r) => {
          addToast({
            title: `Cambio para ${r.persona}`,
            description: `${formatearPesos(r.monto)} salieron de la caja. Los devuelve al rendir.`,
            color: "success",
          });
          onClose();
        },
      },
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      isDismissable={!dar.isPending}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        <ModalHeader>Dar cambio</ModalHeader>
        <ModalBody className="gap-4">
          <p className="text-sm text-slate-600">
            El efectivo sale de tu caja y vuelve cuando la persona rinde.
          </p>
          <SelectorOpcion
            label="¿A quién?"
            vacio="Elegí una persona"
            opciones={personas.data?.data ?? []}
            valor={persona}
            onChange={setPersona}
            isDisabled={personas.isLoading}
          />
          {personas.data?.data.length === 0 && (
            <p className="text-sm text-amber-700">
              No hay repartidores ni preventistas activos. Asignales el rol en Empleados.
            </p>
          )}
          <Input
            label="Monto"
            inputMode="decimal"
            autoComplete="off"
            startContent={<span className="text-slate-500">$</span>}
            value={monto}
            onValueChange={(v) => handleMontoConMiles(v, setMonto)}
          />
          {(dar.error ?? personas.error) && (
            <MensajeError>{(dar.error ?? personas.error)!.message}</MensajeError>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={dar.isPending}>
            Cancelar
          </Button>
          <Button
            color="primary"
            className="font-bold"
            isDisabled={persona === null || !importe}
            isLoading={dar.isPending}
            onPress={confirmar}
          >
            {importe ? `Dar ${formatearPesos(importe)}` : "Dar cambio"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function BotonDarCambio({ sesion }: { sesion: SesionCajaDto | null | undefined }) {
  const conPreventa = modulosActivos(useUserStore().tenant).includes("PREVENTA");
  const [abierto, setAbierto] = useState(false);
  if (!conPreventa || !sesion?.esResponsable || !sesion.capacidades.operar) return null;
  return (
    <>
      <Button
        onPress={() => setAbierto(true)}
        variant="flat"
        className="flex-1 sm:flex-none h-9 px-4 rounded-xl text-sm font-medium"
        startContent={<HandCoins size={14} aria-hidden />}
      >
        Dar cambio
      </Button>
      {abierto && <DarCambio onClose={() => setAbierto(false)} />}
    </>
  );
}
