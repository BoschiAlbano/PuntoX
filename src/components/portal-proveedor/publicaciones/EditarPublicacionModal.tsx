"use client";

/**
 * Edición de una publicación (SPEC-PROV-004, D9, §5.4): los mismos campos que al publicar,
 * la descripción larga y una vista previa de la tarjeta como la ve la tienda. Es el
 * `FormComponent` de `GenericCrud`; guarda por su cuenta (el PATCH usa `id`, no `Id`).
 */
import { useMemo, useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { Pencil } from "lucide-react";
import type { GenericFormProps } from "@/components/shared/GenericCrud";
import { TarjetaCatalogo, type ItemTarjetaCatalogo } from "@/components/marketplace/TarjetaCatalogo";
import { precioPorUnidad } from "@/lib/marketplace/importes";
import { estadoStock, textoStock } from "@/lib/marketplace/stock";
import { modalMotionProps } from "@/lib/motionConfig";
import { ConfiguracionPublicacionForm } from "./ConfiguracionPublicacionForm";
import {
  aConfiguracionApi,
  aNumero,
  erroresConfiguracion,
  hayErrores,
  valoresDeFila,
  type ValoresConfiguracion,
} from "./configuracion";
import { modalClassNames } from "./modalEstilos";
import { useEditarPublicacion, type PublicacionRow } from "./usePublicaciones";

/** Entero válido o el valor de respaldo (la vista previa no se rompe con un campo a medio escribir). */
const enteroOReemplazo = (texto: string, respaldo: number) => {
  const n = aNumero(texto);
  return Number.isInteger(n) && n >= 1 ? n : respaldo;
};

/**
 * Tarjeta de ejemplo con lo que se está editando. El precio es el de la lista por defecto
 * (la que ve una tienda sin lista propia); `precioPorUnidad` es la misma función que usa
 * el catálogo en el servidor. El stock mínimo no está en la fila: nunca marca "Pocas unidades".
 */
export function itemDeVistaPrevia(
  fila: PublicacionRow,
  valores: ValoresConfiguracion,
): ItemTarjetaCatalogo | null {
  if (fila.precio === null) return null;
  const unidades = enteroOReemplazo(valores.unidadesPorBulto, fila.unidadesPorBulto);
  const nombreUnidad = valores.nombreUnidadVenta.trim() || "Unidad";
  const estado = estadoStock({
    descuentaStock: fila.articulo.descuentaStock,
    disponible: fila.disponible ?? 0,
    stockMinimo: null,
    mostrar: valores.mostrarStock,
  });
  return {
    descripcion: fila.articulo.descripcion,
    foto: fila.articulo.foto,
    marca: fila.articulo.marca ?? "",
    unidadVenta: { nombre: nombreUnidad, unidades },
    cantidadMinima: enteroOReemplazo(valores.cantidadMinima, fila.cantidadMinima),
    multiploVenta: enteroOReemplazo(valores.multiploVenta, fila.multiploVenta),
    precio: fila.precio,
    precioPorUnidad: precioPorUnidad(fila.precio, unidades),
    precioSinIva: null,
    stock: {
      tipo: estado.tipo,
      ...(estado.cantidad !== undefined ? { cantidad: estado.cantidad } : {}),
      texto: textoStock(estado, nombreUnidad),
    },
  };
}

function Contenido({
  fila,
  onClose,
}: {
  fila: PublicacionRow;
  onClose: () => void;
}) {
  const editar = useEditarPublicacion();
  const [valores, setValores] = useState<ValoresConfiguracion>(() => valoresDeFila(fila));
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const errores = erroresConfiguracion(valores, ["unidad", "cantidades", "descripcion"]);
  const vistaPrevia = useMemo(() => itemDeVistaPrevia(fila, valores), [fila, valores]);

  const guardar = async () => {
    setMensajeError(null);
    try {
      await editar.mutateAsync({ id: fila.id, ...aConfiguracionApi(valores, true) });
      addToast({
        title: "Publicación actualizada",
        description: fila.articulo.descripcion,
        color: "success",
      });
      onClose();
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo guardar la publicación");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-[#67afc3]/15 text-[#67afc3] shrink-0">
          <Pencil size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div className="min-w-0">
          <span className="text-lg font-extrabold text-slate-800 leading-none">
            Editar publicación
          </span>
          <p className="truncate text-[11px] text-slate-400 font-medium mt-0.5">
            {fila.articulo.descripcion}
          </p>
        </div>
      </ModalHeader>

      <ModalBody>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_220px]">
          <ConfiguracionPublicacionForm
            valores={valores}
            onChange={setValores}
            campos={["visibilidad", "unidad", "cantidades", "stock", "descripcion"]}
            isDisabled={editar.isPending}
          />

          <aside aria-label="Vista previa" className="flex flex-col gap-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Así la ve la tienda
            </p>
            {vistaPrevia ? (
              <>
                <TarjetaCatalogo item={vistaPrevia} mostrarProveedor={false} />
                {fila.lista && (
                  <p className="text-[11px] text-slate-400">
                    Con el precio de la lista {fila.lista.nombre}.
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500">
                El artículo no tiene precio en la lista por defecto. Cargalo para ver la tarjeta.
              </p>
            )}
          </aside>
        </div>

        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={editar.isPending}>
          Cancelar
        </Button>
        <Button
          className="modal-primary-action font-semibold"
          onPress={guardar}
          isLoading={editar.isPending}
          isDisabled={hayErrores(errores)}
        >
          Guardar
        </Button>
      </ModalFooter>
    </>
  );
}

export function EditarPublicacionModal({ isOpen, onClose, initialData }: GenericFormProps<PublicacionRow>) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-4xl")}
    >
      <ModalContent>
        {initialData && <Contenido key={initialData.id} fila={initialData} onClose={onClose} />}
      </ModalContent>
    </Modal>
  );
}
