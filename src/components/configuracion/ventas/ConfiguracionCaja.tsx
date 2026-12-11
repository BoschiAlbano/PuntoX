"use client";

import { useEffect, useState } from "react";
import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Radio,
  RadioGroup,
  Select,
  SelectItem,
} from "@heroui/react";
import {
  Landmark,
  ShoppingCart,
  ShoppingBag,
  KeyRound,
  Users,
  Save,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import {
  ConfiguracionApiError,
  useConfiguracion,
  type ModalidadCajaConfig,
  type SucursalBloqueante,
} from "@/hooks/useConfiguracion";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { modalMotionProps } from "@/lib/motionConfig";
import { useUserStore } from "@/store/useUserStore";
import { VentasSection, ToggleRow } from "./VentasPrimitives";
import { useReportDirty } from "../OnboardingDirtyContext";

/** Modalidades que se pueden elegir hoy, con lo que significa cada una. */
const MODALIDADES: {
  key: Exclude<ModalidadCajaConfig, "POR_USUARIO">;
  label: string;
  description: string;
}[] = [
  {
    key: "TURNO_UNICO",
    label: "Turno único",
    description:
      "Cada caja la opera solamente quien la abrió. Es la modalidad de siempre.",
  },
  {
    key: "COMPARTIDA",
    label: "Caja compartida",
    description:
      "Varios usuarios con permiso de caja operan la misma caja abierta y cada movimiento queda a nombre de quien lo hizo. Solo quien la abrió puede cerrarla.",
  },
];

const MODALIDAD_POR_DEFECTO: ModalidadCajaConfig = "TURNO_UNICO";

/** Nombre legible de una modalidad para los textos. */
function etiquetaModalidad(modalidad: ModalidadCajaConfig): string {
  return (
    MODALIDADES.find((m) => m.key === modalidad)?.label ??
    "Por usuario (no disponible)"
  );
}

/** Conflicto 409: hay cajas abiertas en sucursales que heredan la modalidad. */
interface ConflictoModalidad {
  message: string;
  sucursales: SucursalBloqueante[];
}

const selectCls = {
  trigger:
    "h-9 border-slate-200 bg-white hover:border-[#0066ff]/60 data-[focus=true]:border-[#0066ff] rounded-xl text-sm",
};

const paymentOptions = [
  { key: TIPO_PAGO.EFECTIVO, label: "Efectivo" },
  { key: TIPO_PAGO.TARJETA, label: "Tarjeta" },
  { key: TIPO_PAGO.TRANSFERENCIA, label: "Transferencia" },
  { key: TIPO_PAGO.CHEQUE, label: "Cheque" },
  { key: TIPO_PAGO.CUENTA_CORRIENTE, label: "Cta. Corriente" },
];

export function ConfiguracionCaja() {
  const {
    configuracion: configuracionData,
    saveConfiguracion,
    isSavingConfiguracion,
  } = useConfiguracion({ enableConfiguracion: true });

  const { isAdministrador, isSuperAdmin, permissions } = useUserStore();
  // Ver la modalidad alcanza con consultar; cambiarla pide administrar la configuración.
  const puedeCambiarModalidad =
    !!isAdministrador ||
    !!isSuperAdmin ||
    !!permissions?.includes("configuracion:set");

  const [configCaja, setConfigCaja] = useState({
    tipoFormaPagoPorDefectoVenta: 0,
    tipoFormaPagoPorDefectoCompra: 0,
    ingresoManualCajaInicial: false,
    puestoCajaSeparado: false,
    activarRetiroDeCaja: false,
    montoMaximoRetiroCaja: 0,
    modalidadCajaPredeterminada: MODALIDAD_POR_DEFECTO as ModalidadCajaConfig,
  });
  const [conflicto, setConflicto] = useState<ConflictoModalidad | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    if (configuracionData) {
      setConfigCaja({
        tipoFormaPagoPorDefectoVenta: configuracionData.tipoFormaPagoPorDefectoVenta ?? 1,
        tipoFormaPagoPorDefectoCompra: configuracionData.tipoFormaPagoPorDefectoCompra ?? 1,
        ingresoManualCajaInicial: configuracionData.ingresoManualCajaInicial ?? false,
        puestoCajaSeparado: configuracionData.puestoCajaSeparado ?? false,
        activarRetiroDeCaja: configuracionData.activarRetiroDeCaja ?? false,
        montoMaximoRetiroCaja: configuracionData.montoMaximoRetiroCaja ?? 0,
        modalidadCajaPredeterminada:
          configuracionData.modalidadCajaPredeterminada ?? MODALIDAD_POR_DEFECTO,
      });
    }
  }, [configuracionData]);

  const modalidadGuardada: ModalidadCajaConfig =
    configuracionData?.modalidadCajaPredeterminada ?? MODALIDAD_POR_DEFECTO;
  const modalidadCambio =
    !!configuracionData &&
    configCaja.modalidadCajaPredeterminada !== modalidadGuardada;
  const modalidadNoDisponible =
    configuracionData?.modalidadCajaPredeterminadaDisponible === false;

  /** Guarda todo; si la modalidad choca con cajas abiertas, deja el cambio pendiente y explica. */
  const guardar = async () => {
    if (!configuracionData) return;
    // El flag de disponibilidad es solo de lectura y no viaja al guardar.
    const {
      modalidadCajaPredeterminadaDisponible: _disponible,
      modalidadCajaPredeterminada: _guardada,
      ...resto
    } = configuracionData;
    void _disponible;
    void _guardada;
    const { modalidadCajaPredeterminada, ...otros } = configCaja;
    try {
      await saveConfiguracion({
        ...resto,
        ...otros,
        // Sin cambio no se manda: así no toca locks ni choca con cajas abiertas.
        ...(modalidadCambio ? { modalidadCajaPredeterminada } : {}),
      });
      setConflicto(null);
    } catch (error) {
      if (error instanceof ConfiguracionApiError && error.status === 409) {
        setConflicto({
          message: error.message,
          sucursales: error.details?.sucursales ?? [],
        });
      }
      // Otros errores: el hook ya mostró el aviso.
    } finally {
      setConfirmando(false);
    }
  };

  /** Cambiar la modalidad afecta a las sucursales que heredan: se confirma antes. */
  const handleSave = () => {
    if (modalidadCambio) {
      setConfirmando(true);
      return;
    }
    void guardar();
  };

  const hasChanges = configuracionData
    ? modalidadCambio ||
      configCaja.tipoFormaPagoPorDefectoVenta !== (configuracionData.tipoFormaPagoPorDefectoVenta ?? 1) ||
      configCaja.tipoFormaPagoPorDefectoCompra !== (configuracionData.tipoFormaPagoPorDefectoCompra ?? 1) ||
      configCaja.ingresoManualCajaInicial !== (configuracionData.ingresoManualCajaInicial ?? false) ||
      configCaja.puestoCajaSeparado !== (configuracionData.puestoCajaSeparado ?? false) ||
      configCaja.activarRetiroDeCaja !== (configuracionData.activarRetiroDeCaja ?? false) ||
      configCaja.montoMaximoRetiroCaja !== (configuracionData.montoMaximoRetiroCaja ?? 0)
    : false;

  useReportDirty("ventas-caja", hasChanges);

  const disabled = isSavingConfiguracion || !configuracionData;

  return (
    <VentasSection title="Caja y pagos" icon={Landmark}>
      <ToggleRow
        icon={Wallet}
        title="Modalidad de caja"
        description="Cómo se opera la caja en las sucursales que usan la modalidad del comercio. Las sucursales con una modalidad propia no cambian."
      >
        <RadioGroup
          aria-label="Modalidad de caja del comercio"
          value={
            modalidadNoDisponible
              ? ""
              : configCaja.modalidadCajaPredeterminada
          }
          onValueChange={(v) => {
            setConflicto(null);
            setConfigCaja((p) => ({
              ...p,
              modalidadCajaPredeterminada: v as ModalidadCajaConfig,
            }));
          }}
          isDisabled={disabled || !puedeCambiarModalidad}
          classNames={{ wrapper: "gap-3" }}
        >
          {MODALIDADES.map((m) => (
            <Radio
              key={m.key}
              value={m.key}
              description={m.description}
              classNames={{
                base: "m-0 max-w-full items-start",
                label: "text-sm font-semibold text-slate-700",
                description: "text-xs text-slate-500 leading-relaxed",
              }}
            >
              {m.label}
            </Radio>
          ))}
        </RadioGroup>

        {!puedeCambiarModalidad && (
          <p className="mt-2 text-xs text-slate-500">
            Podés consultar la modalidad, pero solo quien administra la
            configuración del comercio puede cambiarla.
          </p>
        )}

        {modalidadNoDisponible && (
          <div
            role="status"
            className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              La modalidad guardada ({modalidadGuardada}) todavía no está
              disponible. Elegí una de las dos modalidades de arriba para
              seguir operando la caja.
            </span>
          </div>
        )}

        {modalidadCambio && !conflicto && (
          <p className="mt-3 text-xs text-slate-500">
            Al guardar, el cambio se aplica a las sucursales que usan la
            modalidad del comercio y solo se puede hacer sin cajas abiertas en
            ellas.
          </p>
        )}

        {conflicto && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            <p className="flex items-start gap-2 font-semibold">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{conflicto.message}</span>
            </p>
            {conflicto.sucursales.length > 0 && (
              <>
                <p className="mt-2 font-medium">
                  Sucursales con la caja abierta:
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-8">
                  {conflicto.sucursales.map((s) => (
                    <li key={s.id}>{s.nombre}</li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-2 text-red-700">
              Tu elección sigue pendiente: cerrá esas cajas y volvé a guardar.
            </p>
          </div>
        )}
      </ToggleRow>

      <ToggleRow
        icon={ShoppingCart}
        title="Forma de pago por defecto — Ventas"
        description="Método preseleccionado al iniciar una nueva venta"
      >
        <Select
          size="sm"
          variant="bordered"
          classNames={selectCls}
          selectedKeys={[configCaja.tipoFormaPagoPorDefectoVenta.toString()]}
          onChange={(e) => {
            if (!e.target.value) return;
            setConfigCaja((p) => ({ ...p, tipoFormaPagoPorDefectoVenta: Number(e.target.value) }));
          }}
          isDisabled={disabled}
          disallowEmptySelection
          className="max-w-[220px]"
        >
          {paymentOptions.map((o) => (
            <SelectItem key={o.key} textValue={o.label}>{o.label}</SelectItem>
          ))}
        </Select>
      </ToggleRow>

      <ToggleRow
        icon={ShoppingBag}
        title="Forma de pago por defecto — Compras"
        description="Método preseleccionado al registrar una nueva compra"
      >
        <Select
          size="sm"
          variant="bordered"
          classNames={selectCls}
          selectedKeys={[configCaja.tipoFormaPagoPorDefectoCompra.toString()]}
          onChange={(e) => {
            if (!e.target.value) return;
            setConfigCaja((p) => ({ ...p, tipoFormaPagoPorDefectoCompra: Number(e.target.value) }));
          }}
          isDisabled={disabled}
          disallowEmptySelection
          className="max-w-[220px]"
        >
          {paymentOptions.map((o) => (
            <SelectItem key={o.key} textValue={o.label}>{o.label}</SelectItem>
          ))}
        </Select>
      </ToggleRow>

      <ToggleRow
        icon={KeyRound}
        title="Ingreso manual de caja inicial"
        description="Permite ingresar manualmente el monto al abrir la caja cada jornada"
        isSelected={configCaja.ingresoManualCajaInicial}
        onValueChange={(v) => setConfigCaja((p) => ({ ...p, ingresoManualCajaInicial: v }))}
        isDisabled={disabled}
      />

      <ToggleRow
        icon={Users}
        title="Separar venta y cobro"
        description="La venta se arma en un puesto y se cobra después en la caja"
        isSelected={configCaja.puestoCajaSeparado}
        onValueChange={(v) => setConfigCaja((p) => ({ ...p, puestoCajaSeparado: v }))}
        isDisabled={disabled}
      />

      {hasChanges && (
        <div className="flex justify-end pt-2">
          <Button
            onPress={handleSave}
            isLoading={isSavingConfiguracion}
            className="bg-linear-to-r from-[#0066ff] to-[#0050cb] text-white font-bold px-6 h-10 shadow-md shadow-[#0066ff]/20 rounded-xl gap-2"
            startContent={!isSavingConfiguracion && <Save size={15} />}
          >
            Guardar caja
          </Button>
        </div>
      )}

      <Modal
        isOpen={confirmando}
        onOpenChange={(abierto) => {
          if (!abierto && !isSavingConfiguracion) setConfirmando(false);
        }}
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        size="md"
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-lg font-extrabold text-slate-800">
                Cambiar la modalidad de caja
              </ModalHeader>
              <ModalBody>
                <p className="text-sm text-slate-600">
                  Vas a pasar de{" "}
                  <strong>{etiquetaModalidad(modalidadGuardada)}</strong> a{" "}
                  <strong>
                    {etiquetaModalidad(configCaja.modalidadCajaPredeterminada)}
                  </strong>
                  . Se aplica a todas las sucursales que usan la modalidad del
                  comercio, y no se puede hacer si alguna tiene la caja abierta.
                </p>
              </ModalBody>
              <ModalFooter className="flex w-full gap-2">
                <Button
                  variant="light"
                  className="flex-1 font-medium text-slate-500"
                  onPress={onClose}
                  isDisabled={isSavingConfiguracion}
                >
                  Volver
                </Button>
                <Button
                  className="flex-1 bg-linear-to-r from-[#0066ff] to-[#0050cb] font-semibold text-white"
                  onPress={() => void guardar()}
                  isLoading={isSavingConfiguracion}
                >
                  Confirmar cambio
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </VentasSection>
  );
}
