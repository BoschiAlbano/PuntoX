"use client";

/**
 * "Armar carga" (SPEC-PROV-008, D2, D3, §5.4): con los pedidos elegidos en "Para entregar", pide la
 * fecha, la zona (opcional), el vehículo, el chofer y las observaciones. Al armarla, cada pedido
 * pasa a "En reparto" y se abre el detalle de la carga.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { Truck } from "lucide-react";
import { modalMotionProps } from "@/lib/motionConfig";
import { inputClassNames, modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import { hoyArgentinaTexto, plural, type FilaParaEntregar } from "./tipos";
import { useArmarCarga } from "./useEntregas";

/** Tope de pedidos por carga (el mismo que valida el servidor). */
export const MAX_PEDIDOS_POR_CARGA = 200;

interface Props {
  /** Pedidos elegidos; una lista vacía cierra el modal. */
  pedidos: FilaParaEntregar[];
  onClose: () => void;
  /** Se llama después de armar (por ejemplo, para limpiar la selección). */
  onArmada?: () => void;
}

/** El valor que comparten todos los pedidos, o `undefined` si difieren. */
function valorComun<T>(valores: T[]): T | undefined {
  return valores.length > 0 && valores.every((v) => v === valores[0]) ? valores[0] : undefined;
}

function Contenido({ pedidos, onClose, onArmada }: Props) {
  const router = useRouter();
  const armar = useArmarCarga();
  const { data: zonas = [] } = useZonasActivas();

  const fechaComun = valorComun(pedidos.map((p) => p.fechaEstimada));
  const zonaComun = valorComun(pedidos.map((p) => p.zona?.id));
  const [fecha, setFecha] = useState(fechaComun ?? hoyArgentinaTexto());
  const [zonaId, setZonaId] = useState<number | null>(zonaComun ?? null);
  const [vehiculo, setVehiculo] = useState("");
  const [chofer, setChofer] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const demasiados = pedidos.length > MAX_PEDIDOS_POR_CARGA;

  const confirmar = async () => {
    setMensajeError(null);
    if (!fecha) {
      setMensajeError("Elegí la fecha de la carga");
      return;
    }
    try {
      const r = await armar.mutateAsync({
        pedidoIds: pedidos.map((p) => p.pedidoId),
        fecha,
        ...(zonaId !== null ? { zonaRepartoId: zonaId } : {}),
        ...(vehiculo.trim() ? { vehiculo: vehiculo.trim() } : {}),
        ...(chofer.trim() ? { chofer: chofer.trim() } : {}),
        ...(observaciones.trim() ? { observaciones: observaciones.trim() } : {}),
      });
      addToast({
        title: `Carga N.º ${r.numero} armada`,
        description:
          r.pedidosConFechaNueva.length > 0
            ? `${plural(pedidos.length, "pedido", "pedidos")}. Se avisó la fecha nueva a ${plural(r.pedidosConFechaNueva.length, "tienda", "tiendas")}.`
            : plural(pedidos.length, "pedido", "pedidos"),
        color: "success",
      });
      onClose();
      onArmada?.();
      router.push(`/portal-proveedor/entregas/cargas/${r.id}`);
    } catch (e) {
      setMensajeError(e instanceof Error ? e.message : "No se pudo armar la carga");
    }
  };

  return (
    <>
      <ModalHeader className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-600 shrink-0">
          <Truck size={18} strokeWidth={2.5} aria-hidden />
        </div>
        <div>
          <span className="text-lg font-extrabold text-slate-800 leading-none">Armar carga</span>
          <p className="text-[11px] text-slate-400 font-medium mt-0.5">
            {plural(pedidos.length, "pedido elegido", "pedidos elegidos")}
          </p>
        </div>
      </ModalHeader>
      <ModalBody className="flex flex-col gap-4">
        <Input
          type="date"
          label="Fecha de la carga"
          value={fecha}
          onValueChange={setFecha}
          isRequired
          classNames={inputClassNames}
        />
        <Select
          label="Zona (opcional)"
          placeholder="Sin zona"
          selectedKeys={zonaId !== null ? [String(zonaId)] : []}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            setZonaId(clave ? Number(clave) : null);
          }}
        >
          {zonas.map((z) => (
            <SelectItem key={String(z.id)}>{z.nombre}</SelectItem>
          ))}
        </Select>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label="Vehículo" value={vehiculo} onValueChange={setVehiculo} maxLength={100} classNames={inputClassNames} />
          <Input label="Chofer" value={chofer} onValueChange={setChofer} maxLength={150} classNames={inputClassNames} />
        </div>
        <Textarea
          label="Observaciones"
          value={observaciones}
          onValueChange={setObservaciones}
          maxLength={500}
          minRows={2}
        />
        {fechaComun !== undefined && fecha !== fechaComun && (
          <p role="note" className="text-sm text-amber-700">
            La fecha es distinta de la estimada de los pedidos: las tiendas reciben el aviso de la fecha nueva.
          </p>
        )}
        {demasiados && (
          <p role="alert" className="text-sm text-red-600">
            Se pueden armar hasta {MAX_PEDIDOS_POR_CARGA} pedidos por carga: sacá algunos de la selección.
          </p>
        )}
        {mensajeError && (
          <p role="alert" className="text-sm text-red-600">
            {mensajeError}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="flat" onPress={onClose} isDisabled={armar.isPending}>
          Cancelar
        </Button>
        <Button
          color="primary"
          className="font-bold"
          onPress={confirmar}
          isLoading={armar.isPending}
          isDisabled={demasiados || pedidos.length === 0}
        >
          Armar carga
        </Button>
      </ModalFooter>
    </>
  );
}

export function ArmarCargaModal(props: Props) {
  return (
    <Modal
      isOpen={props.pedidos.length > 0}
      onClose={props.onClose}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-md")}
    >
      <ModalContent>
        {props.pedidos.length > 0 && (
          <Contenido key={props.pedidos.map((p) => p.pedidoId).join("-")} {...props} />
        )}
      </ModalContent>
    </Modal>
  );
}
