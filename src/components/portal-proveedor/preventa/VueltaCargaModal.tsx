"use client";

/**
 * "Registrar la vuelta" (D17): se cuenta lo que vuelve y se compara con lo que tenía que volver. Lo
 * que falta o sobra se ve antes de confirmar.
 */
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
  Textarea,
} from "@heroui/react";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { useCurrency } from "@/hooks/useCurrency";
import { modalMotionProps } from "@/lib/motionConfig";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { BOTON_PRINCIPAL, MensajeError, mensajeDe } from "./Campos";
import { useRegistrarVuelta, type Carga } from "./useCargasPreventista";

/** Entero desde 0, o `null` si está vacío o mal escrito. */
const leerContado = (texto: string): number | null => (/^\d+$/.test(texto.trim()) ? Number(texto) : null);

export function VueltaCargaModal({ carga, onClose }: { carga: Carga; onClose: () => void }) {
  const moneda = useCurrency();
  const registrar = useRegistrarVuelta();
  // Lo que ya no tiene que volver arranca en 0; lo demás se cuenta
  const [contado, setContado] = useState<Record<number, string>>(() =>
    Object.fromEntries(carga.renglones.map((r) => [r.articuloId, r.queda === 0 ? "0" : ""])),
  );
  const [observacion, setObservacion] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cuenta = carga.renglones.map((r) => {
    const vuelve = leerContado(contado[r.articuloId] ?? "");
    return { ...r, vuelve, diferencia: vuelve === null ? 0 : vuelve - r.queda };
  });
  const faltan = cuenta.filter((r) => r.diferencia < 0);
  const sobran = cuenta.filter((r) => r.diferencia > 0);
  const listar = (lista: typeof cuenta) =>
    lista.map((r) => `${textoCantidad(Math.abs(r.diferencia))} de ${r.descripcion}`).join(", ");

  const guardar = async () => {
    const sinContar = cuenta.find((r) => r.vuelve === null);
    if (sinContar) {
      return setError(`Contá cuántas unidades vuelven de ${sinContar.descripcion}. Si no vuelve nada, poné 0`);
    }
    setError(null);
    try {
      const r = await registrar.mutateAsync({
        id: carga.id,
        renglones: cuenta.map((x) => ({ articuloId: x.articuloId, cantidadVuelta: x.vuelve! })),
        ...(observacion.trim() && { observacion: observacion.trim() }),
        ...(sobran.length > 0 && { confirmarDeMas: true }),
      });
      addToast({
        title: `Se registró la vuelta de la carga N.º ${r.numero}`,
        description:
          r.faltantes.length > 0
            ? `Lo que faltó salió del stock, por ${formatCurrency(r.costoFaltantes, moneda)} al costo.`
            : undefined,
        color: r.faltantes.length > 0 ? "warning" : "success",
      });
      onClose();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo registrar la vuelta"));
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
        <ModalHeader className="flex-col">
          <span className="text-lg font-extrabold leading-tight text-slate-800">Registrar la vuelta</span>
          <span className="text-sm font-medium text-slate-500">
            Carga N.º {carga.numero} de {carga.preventista.nombre}
          </span>
        </ModalHeader>
        <ModalBody className="gap-4">
          <ul className="divide-y divide-slate-100">
            {cuenta.map((r) => (
              <li key={r.articuloId} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-slate-700">{r.descripcion}</p>
                  <p className="text-xs text-slate-500">
                    Salieron {textoCantidad(r.salio)} · Entregó {textoCantidad(r.entregado)} · Tienen que volver{" "}
                    <strong>{textoCantidad(r.queda)}</strong>
                  </p>
                  {r.diferencia !== 0 && (
                    <p className="text-xs font-bold text-rose-600">
                      {r.diferencia < 0 ? "Faltan" : "Sobran"} {textoCantidad(Math.abs(r.diferencia))}
                    </p>
                  )}
                </div>
                <Input
                  aria-label={`Vuelven de ${r.descripcion}`}
                  placeholder="Vuelven"
                  inputMode="numeric"
                  size="sm"
                  className="w-28 shrink-0"
                  classNames={inputClassNames}
                  value={contado[r.articuloId] ?? ""}
                  onValueChange={(v) => setContado((c) => ({ ...c, [r.articuloId]: v }))}
                />
              </li>
            ))}
          </ul>
          {(faltan.length > 0 || sobran.length > 0) && (
            <div
              role="status"
              className="flex flex-col gap-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            >
              {faltan.length > 0 && (
                <p>
                  <strong>Faltan {listar(faltan)}.</strong>{" "}Al confirmar salen del stock como &quot;Faltante en
                  calle&quot;, a nombre de {carga.preventista.nombre}.
                </p>
              )}
              {sobran.length > 0 && (
                <p>
                  <strong>Vuelven de más {listar(sobran)}.</strong> Puede haber una entrega mal cargada: revisala
                  antes, porque después de la vuelta ya no se puede deshacer. El stock no cambia por lo que sobra.
                </p>
              )}
            </div>
          )}
          <Textarea
            label="Observación (opcional)"
            minRows={1}
            maxLength={400}
            classNames={inputClassNames}
            value={observacion}
            onValueChange={setObservacion}
          />
          {error && <MensajeError>{error}</MensajeError>}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose} isDisabled={registrar.isPending}>
            Cancelar
          </Button>
          <Button className={BOTON_PRINCIPAL} onPress={guardar} isLoading={registrar.isPending}>
            {sobran.length > 0
              ? "Registrar igual"
              : faltan.length > 0
                ? "Registrar con faltantes"
                : "Registrar la vuelta"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
