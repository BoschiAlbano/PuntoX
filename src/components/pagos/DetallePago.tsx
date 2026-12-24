"use client";

import { useState } from "react";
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
} from "@heroui/react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import type { OpcionCatalogo } from "@/hooks/useMediosPago";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { modalMotionProps } from "@/lib/motionConfig";
import { MAXIMO_CUOTAS, MAXIMO_CUPON, type TipoTarjetaPago } from "@/lib/pagos/medios";
import { SIN_MEDIOS, type DetalleLinea } from "./usePagoNuevo";

const SUBTIPOS: { key: TipoTarjetaPago; label: string }[] = [
  { key: "CREDITO", label: "Crédito" },
  { key: "DEBITO", label: "Débito" },
];

/** Crédito o Débito. Arranca sin ninguno marcado: lo tiene que elegir quien cobra. */
export function BotonesSubtipo({
  valor,
  onCambio,
  isDisabled,
}: {
  valor: string | null | undefined;
  onCambio: (tipo: TipoTarjetaPago) => void;
  isDisabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Crédito o débito" className="flex w-full gap-2">
      {SUBTIPOS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          aria-pressed={valor === key}
          disabled={isDisabled}
          onClick={() => onCambio(key)}
          className={`h-10 flex-1 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-60 ${
            valor === key
              ? "border-[#0066ff] bg-[#EFF6FF] text-[#0050cb]"
              : "border-slate-300 bg-white text-slate-700 hover:border-[#0066ff]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Explica por qué no se puede cobrar cuando no hay ningún medio para ofrecer. */
export function AvisoSinMedios() {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    >
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span>{SIN_MEDIOS}</span>
    </p>
  );
}

function Lista({
  label,
  opciones,
  valor,
  onCambio,
}: {
  label: string;
  opciones: OpcionCatalogo[];
  valor: number | null | undefined;
  onCambio: (id: number | null) => void;
}) {
  return (
    <Select
      label={label}
      size="sm"
      variant="flat"
      selectedKeys={valor ? [String(valor)] : []}
      onChange={(e) => onCambio(e.target.value ? Number(e.target.value) : null)}
    >
      {opciones.map((o) => (
        <SelectItem key={o.id}>{o.nombre}</SelectItem>
      ))}
    </Select>
  );
}

/**
 * Lo que se agrega a un pago con tarjeta o transferencia: crédito o débito
 * (obligatorio) y, plegado, tarjeta, cuotas, cupón y plataforma. Con los demás
 * medios no muestra nada.
 */
export function DetallePago({
  tipoPago,
  detalle,
  onCambio,
  tarjetas,
  plataformas,
  enVentana = false,
}: {
  tipoPago: number | null;
  detalle: DetalleLinea;
  onCambio: (d: DetalleLinea) => void;
  tarjetas: OpcionCatalogo[];
  plataformas: OpcionCatalogo[];
  /** Los datos opcionales se cargan en una ventana: para los paneles bajos de Ventas y Compras. */
  enVentana?: boolean;
}) {
  const conDatos = !!(
    detalle.tarjetaId ||
    detalle.cuponPago ||
    detalle.cantidadCuotas ||
    detalle.plataformaPagoId
  );
  const [abierto, setAbierto] = useState(() => conDatos && !enVentana);
  const esTarjeta = tipoPago === TIPO_PAGO.TARJETA;
  if (!esTarjeta && !(tipoPago === TIPO_PAGO.TRANSFERENCIA && plataformas.length > 0)) return null;

  const cambiar = (parte: DetalleLinea) => onCambio({ ...detalle, ...parte });
  const que = esTarjeta ? "detalle" : "plataforma";
  const subtipo = esTarjeta && (
    <BotonesSubtipo valor={detalle.tipoTarjeta} onCambio={(tipoTarjeta) => cambiar({ tipoTarjeta })} />
  );
  const campos = (
    <div className="grid grid-cols-2 gap-2">
      {esTarjeta && tarjetas.length > 0 && (
        <Lista
          label="Tarjeta"
          opciones={tarjetas}
          valor={detalle.tarjetaId}
          onCambio={(tarjetaId) => cambiar({ tarjetaId })}
        />
      )}
      {esTarjeta && detalle.tipoTarjeta === "CREDITO" && (
        <Input
          label="Cuotas"
          type="number"
          size="sm"
          variant="flat"
          min={1}
          max={MAXIMO_CUOTAS}
          value={detalle.cantidadCuotas != null ? String(detalle.cantidadCuotas) : ""}
          onValueChange={(v) => cambiar({ cantidadCuotas: v === "" ? null : Number(v) })}
        />
      )}
      {esTarjeta && (
        <Input
          label="Cupón"
          size="sm"
          variant="flat"
          autoComplete="off"
          maxLength={MAXIMO_CUPON}
          value={detalle.cuponPago ?? ""}
          onValueChange={(cuponPago) => cambiar({ cuponPago })}
        />
      )}
      {plataformas.length > 0 && (
        <Lista
          label="Plataforma"
          opciones={plataformas}
          valor={detalle.plataformaPagoId}
          onCambio={(plataformaPagoId) => cambiar({ plataformaPagoId })}
        />
      )}
    </div>
  );

  if (enVentana) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        {subtipo}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setAbierto(true)}
          className="min-h-8 shrink-0 text-xs font-semibold text-[#0050cb] hover:underline"
        >
          {conDatos ? `Editar ${que}` : `Agregar ${que}`}
        </button>
        <Modal
          isOpen={abierto}
          onOpenChange={setAbierto}
          size="sm"
          placement="center"
          backdrop="opaque"
          motionProps={modalMotionProps}
          classNames={{ wrapper: "z-[1000]", base: "bg-white shadow-2xl border border-slate-200" }}
        >
          <ModalContent>
            {(cerrar) => (
              <>
                <ModalHeader className="text-base">Detalle del pago</ModalHeader>
                <ModalBody>
                  <p className="text-xs text-slate-500">
                    Es opcional: sirve para revisar los cobros después.
                  </p>
                  {campos}
                </ModalBody>
                <ModalFooter>
                  <Button color="primary" onPress={cerrar}>
                    Listo
                  </Button>
                </ModalFooter>
              </>
            )}
          </ModalContent>
        </Modal>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 flex-col gap-2">
      {subtipo}
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className="flex min-h-8 items-center gap-1 self-start text-xs font-semibold text-[#0050cb] hover:underline"
      >
        {`Agregar ${que}`}
        <ChevronDown size={13} className={`transition-transform ${abierto ? "rotate-180" : ""}`} />
      </button>
      {abierto && campos}
    </div>
  );
}
