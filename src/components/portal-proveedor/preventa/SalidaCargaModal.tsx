"use client";

/** "Registrar la salida": qué mercadería se lleva un preventista o un vendedor, o suma a su carga (D16, SPEC-CALLE-004 D3). */
import { useState } from "react";
import {
  addToast,
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { X } from "lucide-react";
import { BuscadorArticulo } from "@/components/portal-proveedor/pedidos/BuscadorArticulo";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { modalMotionProps } from "@/lib/motionConfig";
import { claveNueva } from "@/store/useBorradorCalle";
import { BOTON_PRINCIPAL, MensajeError, SelectorOpcion, mensajeDe } from "./Campos";
import { useRegistrarSalida } from "./useCargasPreventista";
import { usePreventistas } from "./usePreventa";

/** Entero mayor a 0, o `null`. */
const leerUnidades = (texto: string): number | null =>
  /^\d+$/.test(texto.trim()) && Number(texto) > 0 ? Number(texto) : null;

interface Props {
  /** Ya elegido: suma a la carga que tiene abierta. */
  preventista: { id: number; nombre: string } | null;
  onClose: () => void;
}

/** Se monta al abrirlo: cada salida tiene su clave, así reintentar no la repite. */
export function SalidaCargaModal({ preventista, onClose }: Props) {
  const { data: preventistas } = usePreventistas(!preventista);
  const registrar = useRegistrarSalida();
  const [clave] = useState(claveNueva);
  const [elegido, setElegido] = useState<number | null>(preventista?.id ?? null);
  const [renglones, setRenglones] = useState<{ id: number; descripcion: string; cantidad: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const guardar = async () => {
    if (!elegido) return setError("Elegí quién sale");
    if (renglones.length === 0) return setError("Elegí qué mercadería sale");
    const listos = renglones.map((r) => ({ ...r, unidades: leerUnidades(r.cantidad) }));
    const mal = listos.find((r) => r.unidades === null);
    if (mal) return setError(`Escribí cuántas unidades salen de ${mal.descripcion}, en números enteros`);
    setError(null);
    try {
      const r = await registrar.mutateAsync({
        clave,
        preventistaUsuarioId: elegido,
        renglones: listos.map((x) => ({ articuloId: x.id, cantidad: x.unidades! })),
      });
      addToast({
        title: r.sumada ? `Se sumó a la carga N.º ${r.numero}` : `Salió la carga N.º ${r.numero}`,
        color: "success",
      });
      onClose();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo registrar la salida"));
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      placement="center"
      backdrop="opaque"
      isDismissable={false}
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-2xl")}
    >
      <ModalContent>
        <ModalHeader>
          <span className="text-lg font-extrabold leading-tight text-slate-800">
            {preventista ? `Sumar mercadería a la carga de ${preventista.nombre}` : "Registrar la salida"}
          </span>
        </ModalHeader>
        <ModalBody className="gap-4">
          {!preventista && (
            <SelectorOpcion
              label="Preventista o vendedor"
              vacio="Elegí quién sale"
              opciones={preventistas?.llevanCarga ?? []}
              valor={elegido}
              onChange={setElegido}
              description={
                preventistas?.llevanCarga.length === 0
                  ? "Nadie puede llevar mercadería: prendé la entrega en el momento o la venta desde el vehículo en Perfil comercial."
                  : "Si ya tiene una carga abierta, lo que cargues se suma a esa."
              }
            />
          )}
          <BuscadorArticulo
            excluirIds={renglones.map((r) => r.id)}
            onElegir={(a) =>
              setRenglones((l) => [...l, { id: a.id, descripcion: a.descripcion, cantidad: "" }])
            }
          />
          {renglones.length === 0 ? (
            <p className="text-sm text-slate-500">
              Buscá los artículos que salen. Dejan de estar disponibles en el depósito hasta la vuelta.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {renglones.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-700">
                    {r.descripcion}
                  </span>
                  <Input
                    aria-label={`Unidades de ${r.descripcion}`}
                    placeholder="Unidades"
                    inputMode="numeric"
                    size="sm"
                    className="w-28 shrink-0"
                    classNames={inputClassNames}
                    value={r.cantidad}
                    onValueChange={(cantidad) =>
                      setRenglones((l) => l.map((x) => (x.id === r.id ? { ...x, cantidad } : x)))
                    }
                  />
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label={`Quitar ${r.descripcion}`}
                    onPress={() => setRenglones((l) => l.filter((x) => x.id !== r.id))}
                  >
                    <X size={16} aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {error && <MensajeError>{error}</MensajeError>}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={registrar.isPending}>
            Cancelar
          </Button>
          <Button className={BOTON_PRINCIPAL} onPress={guardar} isLoading={registrar.isPending}>
            {preventista ? "Sumar a la carga" : "Registrar la salida"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
