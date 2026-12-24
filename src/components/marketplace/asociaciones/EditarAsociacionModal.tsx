"use client";

/**
 * Editar una asociación (SPEC-PROV-009, D13, R5): cambiar el artículo de la tienda (con el buscador
 * de artículos) o el factor (unidades de la tienda por cada unidad del proveedor, mayor que 0 y con
 * hasta 3 decimales). Los cambios valen para las próximas recepciones, no para las confirmadas.
 */
import { useEffect, useState } from "react";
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
import { X } from "lucide-react";
import { BuscadorArticulo, type ArticuloElegido } from "@/components/portal-proveedor/pedidos/BuscadorArticulo";
import { useActualizarAsociacion, type AsociacionDto } from "@/hooks/useRecepcionTienda";
import { modalMotionProps } from "@/lib/motionConfig";
import { milesimas } from "@/lib/stock/cantidad";
import { modalClassNames } from "../modalEstilos";

interface Props {
  /** Asociación a editar; `null` mantiene el modal cerrado. */
  asociacion: AsociacionDto | null;
  onClose: () => void;
}

/** Factor escrito como número (coma o punto decimal); `NaN` si no es válido. */
export function leerFactor(texto: string): number {
  const numero = Number(texto.trim().replace(",", "."));
  if (!Number.isFinite(numero) || numero <= 0) return NaN;
  // Hasta 3 decimales (D4; SPEC-STOCK-002, D9)
  return Math.abs(numero * 1000 - milesimas(numero)) <= 1e-6 ? numero : NaN;
}

export function EditarAsociacionModal({ asociacion, onClose }: Props) {
  const actualizar = useActualizarAsociacion();
  const [articulo, setArticulo] = useState<ArticuloElegido | null>(null);
  const [factor, setFactor] = useState("");

  // Cada vez que se abre, arranca con lo guardado
  useEffect(() => {
    if (asociacion) {
      setArticulo(null);
      setFactor(String(asociacion.factor));
    }
  }, [asociacion]);

  const factorNumero = leerFactor(factor);
  const factorValido = !Number.isNaN(factorNumero);
  const cambioFactor = asociacion !== null && factorValido && factorNumero !== asociacion.factor;
  const cambioArticulo = articulo !== null && articulo.id !== asociacion?.articulo.id;
  const hayCambios = cambioFactor || cambioArticulo;

  const guardar = () => {
    if (!asociacion || !factorValido || !hayCambios) return;
    actualizar.mutate(
      {
        Id: asociacion.id,
        ...(cambioArticulo && articulo ? { articuloId: articulo.id } : {}),
        ...(cambioFactor ? { factor: factorNumero } : {}),
      },
      {
        onSuccess: () => {
          addToast({
            title: "Asociación guardada",
            description: "Vale para las próximas recepciones.",
            color: "success",
          });
          onClose();
        },
        onError: (error) =>
          addToast({ title: "No se pudo guardar la asociación", description: error.message, color: "danger" }),
      },
    );
  };

  return (
    <Modal
      isOpen={asociacion !== null}
      onOpenChange={(abierto) => {
        if (!abierto) onClose();
      }}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">Editar asociación</ModalHeader>
            <ModalBody className="gap-4">
              <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
                <p className="text-xs font-bold uppercase text-slate-400">Artículo del proveedor</p>
                <p className="font-bold text-slate-800">
                  {asociacion?.codigoProveedor != null && `${asociacion.codigoProveedor} · `}
                  {asociacion?.descripcionProveedor ?? "Artículo del proveedor"}
                </p>
                {asociacion?.proveedor && <p className="text-xs text-slate-500">{asociacion.proveedor}</p>}
              </div>

              <div className="flex flex-col gap-2">
                <p className="text-xs font-bold uppercase text-slate-400">Tu artículo</p>
                <p data-testid="articulo-actual" className="text-sm font-bold text-slate-800">
                  {articulo ? articulo.descripcion : asociacion?.articulo.descripcion}
                </p>
                {articulo && (
                  <Button
                    size="sm"
                    variant="light"
                    className="self-start"
                    startContent={<X size={14} aria-hidden />}
                    onPress={() => setArticulo(null)}
                  >
                    Volver a {asociacion?.articulo.descripcion}
                  </Button>
                )}
                <BuscadorArticulo
                  onElegir={setArticulo}
                  excluirIds={asociacion ? [asociacion.articulo.id] : []}
                />
              </div>

              <Input
                label="Factor"
                description="Unidades tuyas por cada unidad del proveedor (por ejemplo, 12 si la caja trae 12)."
                inputMode="decimal"
                value={factor}
                onValueChange={setFactor}
                variant="bordered"
                isInvalid={factor !== "" && !factorValido}
                errorMessage="Ingresá un número mayor a cero, con hasta 3 decimales"
              />
              <p className="text-xs text-slate-500">
                Los cambios valen para las próximas recepciones; las que ya confirmaste no se tocan.
              </p>
            </ModalBody>
            <ModalFooter>
              <Button variant="light" onPress={onClose} isDisabled={actualizar.isPending}>
                Cancelar
              </Button>
              <Button
                color="primary"
                onPress={guardar}
                isLoading={actualizar.isPending}
                isDisabled={!factorValido || !hayCambios}
              >
                Guardar
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
