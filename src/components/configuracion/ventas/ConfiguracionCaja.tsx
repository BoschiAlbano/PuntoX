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
  CreditCard,
  Smartphone,
} from "lucide-react";
import {
  ConfiguracionApiError,
  useConfiguracion,
  type ModalidadCajaConfig,
  type SucursalBloqueante,
} from "@/hooks/useConfiguracion";
import { MEDIOS_PAGO, textoMedio } from "@/lib/pagos/medios";
import { modalMotionProps } from "@/lib/motionConfig";
import { useUserStore } from "@/store/useUserStore";
import { CatalogoPagos } from "./CatalogoPagos";
import { MediosHabilitados } from "./MediosHabilitados";
import { VentasSection, ToggleRow } from "./VentasPrimitives";
import { useReportDirty } from "../OnboardingDirtyContext";

/** Modalidades que se pueden elegir, con lo que significa cada una. */
const MODALIDADES: {
  key: ModalidadCajaConfig;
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
  {
    key: "POR_USUARIO",
    label: "Caja por usuario",
    description:
      "Cada cajero abre y cierra su propia caja. Varios cajeros pueden operar a la vez en la misma sucursal, cada uno con su arqueo, y un supervisor ve todas las cajas abiertas.",
  },
];

const MODALIDAD_POR_DEFECTO: ModalidadCajaConfig = "TURNO_UNICO";

/** Nombre legible de una modalidad para los textos. */
function etiquetaModalidad(modalidad: ModalidadCajaConfig): string {
  return MODALIDADES.find((m) => m.key === modalidad)?.label ?? modalidad;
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

/** Los habilitados, más el elegido aunque esté deshabilitado: no se cambia solo (SPEC-PAGO-001 PD13). */
const opcionesPorDefecto = (habilitados: readonly number[], elegido: number | null) =>
  MEDIOS_PAGO.filter((m) => habilitados.includes(m) || m === elegido).map((m) => ({
    key: m,
    label: `${textoMedio(m)}${habilitados.includes(m) ? "" : " (deshabilitado)"}`,
  }));

export function ConfiguracionCaja() {
  const {
    configuracion: configuracionData,
    saveConfiguracion,
    isSavingConfiguracion,
  } = useConfiguracion({ enableConfiguracion: true });

  const { isAdministrador, isSuperAdmin, permissions } = useUserStore();
  // Ver alcanza con consultar; cambiar la modalidad o los medios pide administrar la configuración.
  const puedeAdministrar =
    !!isAdministrador ||
    !!isSuperAdmin ||
    !!permissions?.includes("configuracion:set");

  const [configCaja, setConfigCaja] = useState({
    tipoFormaPagoPorDefectoVenta: null as number | null,
    tipoFormaPagoPorDefectoCompra: null as number | null,
    mediosPagoHabilitados: [...MEDIOS_PAGO],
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
        tipoFormaPagoPorDefectoVenta: configuracionData.tipoFormaPagoPorDefectoVenta ?? null,
        tipoFormaPagoPorDefectoCompra: configuracionData.tipoFormaPagoPorDefectoCompra ?? null,
        mediosPagoHabilitados: configuracionData.mediosPagoHabilitados ?? [...MEDIOS_PAGO],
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

  /** Guarda todo; si la modalidad choca con cajas abiertas, deja el cambio pendiente y explica. */
  const guardar = async () => {
    if (!configuracionData) return;
    // La modalidad solo viaja si cambió (ver más abajo).
    const { modalidadCajaPredeterminada: _guardada, ...resto } =
      configuracionData;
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
      configCaja.tipoFormaPagoPorDefectoVenta !== (configuracionData.tipoFormaPagoPorDefectoVenta ?? null) ||
      configCaja.tipoFormaPagoPorDefectoCompra !== (configuracionData.tipoFormaPagoPorDefectoCompra ?? null) ||
      MEDIOS_PAGO.some(
        (m) =>
          configCaja.mediosPagoHabilitados.includes(m) !==
          (configuracionData.mediosPagoHabilitados ?? MEDIOS_PAGO).includes(m),
      ) ||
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
          value={configCaja.modalidadCajaPredeterminada}
          onValueChange={(v) => {
            setConflicto(null);
            setConfigCaja((p) => ({
              ...p,
              modalidadCajaPredeterminada: v as ModalidadCajaConfig,
            }));
          }}
          isDisabled={disabled || !puedeAdministrar}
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

        {!puedeAdministrar && (
          <p className="mt-2 text-xs text-slate-500">
            Podés consultar la modalidad, pero solo quien administra la
            configuración del comercio puede cambiarla.
          </p>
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

      <MediosHabilitados
        habilitados={configCaja.mediosPagoHabilitados}
        porDefecto={{
          ventas: configCaja.tipoFormaPagoPorDefectoVenta,
          compras: configCaja.tipoFormaPagoPorDefectoCompra,
        }}
        onCambio={(medios) => setConfigCaja((p) => ({ ...p, mediosPagoHabilitados: medios }))}
        isDisabled={disabled || !puedeAdministrar}
      />

      <ToggleRow
        icon={ShoppingCart}
        title="Forma de pago por defecto — Ventas"
        description="Método preseleccionado al iniciar una nueva venta"
      >
        <Select
          size="sm"
          variant="bordered"
          classNames={selectCls}
          aria-label="Forma de pago por defecto en ventas"
          placeholder="Elegí el medio"
          selectedKeys={
            configCaja.tipoFormaPagoPorDefectoVenta === null
              ? []
              : [String(configCaja.tipoFormaPagoPorDefectoVenta)]
          }
          onChange={(e) => {
            if (!e.target.value) return;
            setConfigCaja((p) => ({ ...p, tipoFormaPagoPorDefectoVenta: Number(e.target.value) }));
          }}
          isDisabled={disabled || !puedeAdministrar}
          disallowEmptySelection
          className="max-w-[260px]"
        >
          {opcionesPorDefecto(
            configCaja.mediosPagoHabilitados,
            configCaja.tipoFormaPagoPorDefectoVenta,
          ).map((o) => (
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
          aria-label="Forma de pago por defecto en compras"
          placeholder="Elegí el medio"
          selectedKeys={
            configCaja.tipoFormaPagoPorDefectoCompra === null
              ? []
              : [String(configCaja.tipoFormaPagoPorDefectoCompra)]
          }
          onChange={(e) => {
            if (!e.target.value) return;
            setConfigCaja((p) => ({ ...p, tipoFormaPagoPorDefectoCompra: Number(e.target.value) }));
          }}
          isDisabled={disabled || !puedeAdministrar}
          disallowEmptySelection
          className="max-w-[260px]"
        >
          {opcionesPorDefecto(
            configCaja.mediosPagoHabilitados,
            configCaja.tipoFormaPagoPorDefectoCompra,
          ).map((o) => (
            <SelectItem key={o.key} textValue={o.label}>{o.label}</SelectItem>
          ))}
        </Select>
      </ToggleRow>

      <CatalogoPagos
        icon={CreditCard}
        titulo="Tarjetas"
        descripcion="Nombres para distinguir las tarjetas al cobrar. No cargues números de tarjeta."
        singular="tarjeta"
        ejemplo="Visa, Mastercard…"
        ruta="/api/tarjetas"
        campo="Descripcion"
        maximo={250}
        puedeEditar={puedeAdministrar}
      />

      <CatalogoPagos
        icon={Smartphone}
        titulo="Plataformas de pago"
        descripcion="Por dónde entró una tarjeta o una transferencia. Es una anotación: no se conecta con la plataforma."
        singular="plataforma"
        ejemplo="Mercado Pago, Payway…"
        ruta="/api/plataformas-pago"
        campo="Nombre"
        maximo={80}
        puedeEditar={puedeAdministrar}
      />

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
