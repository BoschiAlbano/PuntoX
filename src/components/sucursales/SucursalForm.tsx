"use client";

import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { modalMotionProps } from "@/lib/motionConfig";
import { useState, useEffect } from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  Chip,
  Input,
  Select,
  SelectItem,
  Switch,
  addToast,
} from "@heroui/react";
import { AlertTriangle, Building2, MapPin, Phone, Star, Wallet } from "lucide-react";
import { useUserStore } from "@/store/useUserStore";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { SelectorLocalidad } from "@/components/marketplace/SelectorLocalidad";

type Modalidad = "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";

/** Clave del selector para "heredar" (en la API es `null`). */
const HEREDAR = "heredar";

const ETIQUETAS_MODALIDAD: Record<Modalidad, string> = {
  TURNO_UNICO: "Turno único",
  COMPARTIDA: "Caja compartida",
  POR_USUARIO: "Caja por usuario",
};

const AYUDA_MODALIDAD: Record<Modalidad, string> = {
  TURNO_UNICO: "Cada caja la opera solamente quien la abrió.",
  COMPARTIDA:
    "Varios usuarios con permiso de caja operan la misma caja; solo quien la abrió la cierra.",
  POR_USUARIO:
    "Cada cajero abre y cierra su propia caja; varios pueden operar a la vez en la sucursal.",
};

interface Sucursal {
  Id?: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  esPrincipal: boolean;
  estaActiva?: boolean;
  /** Modalidad propia (null = hereda la del comercio). */
  modalidadCajaPropia?: Modalidad | null;
  /** La que rige hoy en la sucursal. */
  modalidadCajaEfectiva?: Modalidad;
  modalidadHeredada?: boolean;
  /** Localidad de entrega (opcional), con su departamento y provincia para mostrarla. */
  localidadId?: number | null;
  localidad?: {
    id: number;
    nombre: string;
    departamento?: string | null;
    provincia?: string | null;
  } | null;
}

/** "Quilmes, Quilmes, Buenos Aires": la localidad con su departamento y provincia. */
function textoLocalidad(l: NonNullable<Sucursal["localidad"]>): string {
  return [l.nombre, l.departamento, l.provincia].filter(Boolean).join(", ");
}

interface SucursalFormProps {
  isOpen: boolean;
  onClose: () => void;
  sucursal: Sucursal | null;
  onSuccess: () => void;
}

export default function SucursalForm({
  isOpen,
  onClose,
  sucursal,
  onSuccess,
}: SucursalFormProps) {
  const userStore = useUserStore();
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    nombre: "",
    direccion: "",
    telefono: "",
    esPrincipal: false,
    estaActiva: true,
  });
  /** Localidad de entrega elegida (`null` = sin localidad). */
  const [localidadId, setLocalidadId] = useState<number | null>(null);
  /** HEREDAR (usa la del comercio) o una modalidad propia. */
  const [modalidadSel, setModalidadSel] = useState<string>(HEREDAR);
  /** Mensaje del 409 por caja abierta: bloquea guardar hasta cambiar la elección. */
  const [conflictoModalidad, setConflictoModalidad] = useState<string | null>(
    null,
  );

  // La modalidad del comercio se necesita para mostrar "Usar la del comercio (X)".
  const { configuracion } = useConfiguracion({ enableConfiguracion: isOpen });

  useEffect(() => {
    setConflictoModalidad(null);
    if (sucursal) {
      setFormData({
        nombre: sucursal.nombre,
        direccion: sucursal.direccion || "",
        telefono: sucursal.telefono || "",
        esPrincipal: sucursal.esPrincipal,
        estaActiva: sucursal.estaActiva ?? true,
      });
      setModalidadSel(sucursal.modalidadCajaPropia ?? HEREDAR);
      setLocalidadId(sucursal.localidadId ?? null);
    } else {
      setFormData({
        nombre: "",
        direccion: "",
        telefono: "",
        esPrincipal: false,
        estaActiva: true,
      });
      setModalidadSel(HEREDAR);
      setLocalidadId(null);
    }
  }, [sucursal, isOpen]);

  const localidadInicial = sucursal?.localidadId ?? null;
  // El selector solo conoce el id: el nombre se muestra mientras sea la localidad guardada.
  const localidadGuardada =
    localidadId !== null && localidadId === localidadInicial
      ? (sucursal?.localidad ?? null)
      : null;

  const modalidadInicial = sucursal?.modalidadCajaPropia ?? null;
  const modalidadElegida =
    modalidadSel === HEREDAR ? null : (modalidadSel as Modalidad);

  // Modalidad del comercio: la efectiva si la sucursal hereda, si no la configurada.
  const modalidadComercio: Modalidad | undefined = sucursal?.modalidadHeredada
    ? sucursal.modalidadCajaEfectiva
    : configuracion?.modalidadCajaPredeterminada;
  const etiquetaComercio = modalidadComercio
    ? ETIQUETAS_MODALIDAD[modalidadComercio]
    : null;
  const modalidadEfectiva = modalidadElegida ?? modalidadComercio ?? null;

  const handleGuardar = async () => {
    if (!formData.nombre.trim()) {
      addToast({
        title: "Error",
        description: "El nombre es requerido",
        color: "danger",
      });
      return;
    }

    try {
      setIsSaving(true);
      const url = sucursal
        ? `/api/sucursales/${sucursal.Id}`
        : "/api/sucursales";
      const method = sucursal ? "PATCH" : "POST";

      // null = hereda la del comercio. Al editar solo se manda si cambió, así un
      // cambio de nombre o teléfono nunca choca con una caja abierta.
      const incluirModalidad = !sucursal || modalidadElegida !== modalidadInicial;

      // Al editar, la localidad solo se manda si cambió (null la quita), así una
      // localidad dada de baja del catálogo no impide guardar otros cambios.
      const incluirLocalidad = !sucursal || localidadId !== localidadInicial;

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          ...(incluirModalidad ? { modalidadCaja: modalidadElegida } : {}),
          ...(incluirLocalidad ? { localidadId } : {}),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const savedSucursal = data?.sucursal;

        if (savedSucursal) {
          if (sucursal) {
            userStore.updateBranch({
              Id: savedSucursal.Id.toString(),
              Nombre: savedSucursal.nombre,
              EsPrincipal: savedSucursal.esPrincipal,
              esDefault: false,
            });
          } else {
            userStore.pushBranch({
              Id: savedSucursal.Id.toString(),
              Nombre: savedSucursal.nombre,
              EsPrincipal: savedSucursal.esPrincipal,
              esDefault: false,
            });
          }
        }

        addToast({
          title: "Éxito",
          description: `Sucursal ${sucursal ? "actualizada" : "creada"} correctamente`,
          color: "success",
        });
        onSuccess();
        onClose();
      } else {
        const errorData = await res.json().catch(() => null);
        const mensaje = extractErrorMessage(errorData, "Error al guardar");
        if (res.status === 409 && incluirModalidad) {
          // Caja abierta: se explica en el formulario y se conserva la elección.
          setConflictoModalidad(mensaje);
        } else {
          addToast({ title: "Error", description: mensaje, color: "danger" });
        }
      }
    } catch (error) {
      addToast({
        title: "Error",
        description: "Error de conexión",
        color: "danger",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={{
        wrapper: "items-end sm:items-center",
        base: "bg-white/90 backdrop-blur-2xl border border-white/20 shadow-2xl rounded-t-[20px] rounded-b-none sm:rounded-3xl w-full sm:w-auto m-0 sm:m-auto max-h-[92vh]",
        header: "border-b border-slate-100/60 pb-4",
        footer: "border-t border-slate-100/60 pt-4",
      }}
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="flex gap-3 items-center">
              <div className="p-2.5 rounded-2xl   bg-linear-to-br from-[#FB6900] to-[#fb6900a1] text-white shadow-lg shadow-[#67afc3]/20">
                <Building2 size={22} strokeWidth={2.5} />
              </div>
              <div className="flex flex-col">
                <h3 className="text-xl font-bold text-slate-800 tracking-tight">
                  {sucursal ? "Editar Sucursal" : "Nueva Sucursal"}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  {sucursal
                    ? "Modifica los datos de la sucursal"
                    : "Registra un nuevo punto de venta"}
                </p>
              </div>
            </ModalHeader>
            <ModalBody className="py-6 space-y-5">
              <Input
                label="Nombre de la sucursal"
                placeholder="Ej: Sede Central"
                autoFocus
                variant="bordered"
                labelPlacement="outside"
                value={formData.nombre}
                onValueChange={(v) => setFormData({ ...formData, nombre: v })}
                classNames={{
                  label:
                    "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-1",
                  inputWrapper:
                    "h-12 border-slate-200 hover:border-[#67afc3] focus-within:!border-[#67afc3] transition-all rounded-xl bg-slate-50/50",
                  input: "text-sm",
                }}
                startContent={
                  <Building2 size={18} className="text-slate-400 mr-1" />
                }
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Dirección"
                  placeholder="Calle y número"
                  variant="bordered"
                  labelPlacement="outside"
                  value={formData.direccion}
                  onValueChange={(v) =>
                    setFormData({ ...formData, direccion: v })
                  }
                  classNames={{
                    label:
                      "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-1",
                    inputWrapper:
                      "h-12 border-slate-200 hover:border-[#67afc3] focus-within:!border-[#67afc3] transition-all rounded-xl bg-slate-50/50",
                    input: "text-sm",
                  }}
                  startContent={
                    <MapPin size={18} className="text-slate-400 mr-1" />
                  }
                />
                <Input
                  label="Teléfono"
                  placeholder="Ej: 011 4444-4444"
                  variant="bordered"
                  labelPlacement="outside"
                  value={formData.telefono}
                  onValueChange={(v) =>
                    setFormData({ ...formData, telefono: v })
                  }
                  classNames={{
                    label:
                      "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-1",
                    inputWrapper:
                      "h-12 border-slate-200 hover:border-[#67afc3] focus-within:!border-[#67afc3] transition-all rounded-xl bg-slate-50/50",
                    input: "text-sm",
                  }}
                  startContent={
                    <Phone size={18} className="text-slate-400 mr-1" />
                  }
                />
              </div>

              <div className="flex flex-col gap-3 p-4 rounded-2xl bg-slate-50/50 border border-slate-100 transition-all hover:bg-white hover:shadow-sm">
                <div className="flex gap-3 items-center">
                  <div className="p-2 rounded-xl bg-blue-50 text-[#0066ff]">
                    <MapPin size={20} />
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-700">
                      Localidad{" "}
                      <span className="text-[11px] font-medium text-slate-400">
                        (opcional)
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Tus proveedores la usan para calcular cuándo te entregan
                    </p>
                  </div>
                </div>
                <SelectorLocalidad
                  label="Localidad de la sucursal"
                  value={localidadId}
                  onChange={setLocalidadId}
                />
                {localidadGuardada && (
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="truncate">
                      Localidad actual:{" "}
                      <span className="font-bold">
                        {textoLocalidad(localidadGuardada)}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="light"
                      color="danger"
                      onPress={() => setLocalidadId(null)}
                      isDisabled={isSaving}
                    >
                      Quitar localidad
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-50/50 border border-slate-100 transition-all hover:bg-white hover:shadow-sm">
                <div className="flex gap-3 items-center">
                  <div className="p-2 rounded-xl bg-amber-50 text-amber-500">
                    <Star
                      size={20}
                      fill={formData.esPrincipal ? "currentColor" : "none"}
                    />
                  </div>
                  <div className="flex flex-col">
                    <p className="text-sm font-bold text-slate-700">
                      Sucursal Principal
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Define esta sede como la predeterminada
                    </p>
                  </div>
                </div>
                <Switch
                  isSelected={formData.esPrincipal}
                  onValueChange={(v) =>
                    setFormData({ ...formData, esPrincipal: v })
                  }
                  color="warning"
                />
              </div>

              <div className="flex flex-col gap-3 p-4 rounded-2xl bg-slate-50/50 border border-slate-100 transition-all hover:bg-white hover:shadow-sm">
                <div className="flex gap-3 items-center">
                  <div className="p-2 rounded-xl bg-blue-50 text-[#0066ff]">
                    <Wallet size={20} />
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-700 flex flex-wrap items-center gap-2">
                      Modalidad de caja
                      <Chip
                        size="sm"
                        variant="flat"
                        color={modalidadSel === HEREDAR ? "default" : "primary"}
                      >
                        {modalidadSel === HEREDAR ? "Heredada" : "Propia"}
                      </Chip>
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {modalidadEfectiva
                        ? `Hoy rige: ${ETIQUETAS_MODALIDAD[modalidadEfectiva]}`
                        : "Usa la modalidad del comercio o elegí una propia"}
                    </p>
                  </div>
                </div>
                <Select
                  aria-label="Modalidad de caja de la sucursal"
                  variant="bordered"
                  selectedKeys={[modalidadSel]}
                  disallowEmptySelection
                  onSelectionChange={(keys) => {
                    const v = Array.from(keys)[0];
                    if (!v) return;
                    setConflictoModalidad(null);
                    setModalidadSel(String(v));
                  }}
                  isDisabled={isSaving}
                  description={
                    modalidadEfectiva
                      ? AYUDA_MODALIDAD[modalidadEfectiva]
                      : undefined
                  }
                >
                  <SelectItem
                    key={HEREDAR}
                    textValue={
                      etiquetaComercio
                        ? `Usar la del comercio (${etiquetaComercio})`
                        : "Usar la del comercio"
                    }
                  >
                    {etiquetaComercio
                      ? `Usar la del comercio (${etiquetaComercio})`
                      : "Usar la del comercio"}
                  </SelectItem>
                  <SelectItem key="TURNO_UNICO" textValue="Turno único">
                    Turno único
                  </SelectItem>
                  <SelectItem key="COMPARTIDA" textValue="Caja compartida">
                    Caja compartida
                  </SelectItem>
                  <SelectItem key="POR_USUARIO" textValue="Caja por usuario">
                    Caja por usuario
                  </SelectItem>
                </Select>
                {conflictoModalidad && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                  >
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <span>
                      {conflictoModalidad} Para guardar otros cambios sin tocar la
                      modalidad, volvé a elegir la que tenía.
                    </span>
                  </div>
                )}
              </div>

              {sucursal && (
                <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-50/50 border border-slate-100 transition-all hover:bg-white hover:shadow-sm">
                  <div className="flex gap-3 items-center">
                    <div
                      className={`p-2 rounded-xl ${formData.estaActiva ? "bg-emerald-50 text-emerald-500" : "bg-slate-100 text-slate-400"}`}
                    >
                      <Building2 size={20} />
                    </div>
                    <div className="flex flex-col">
                      <p className="text-sm font-bold text-slate-700">
                        Estado de Operación
                      </p>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {formData.estaActiva
                          ? "Activa y recibiendo ventas"
                          : "Inactiva temporalmente"}
                      </p>
                    </div>
                  </div>
                  <Switch
                    isSelected={formData.estaActiva}
                    onValueChange={(v) =>
                      setFormData({ ...formData, estaActiva: v })
                    }
                    color="success"
                  />
                </div>
              )}
            </ModalBody>
            <ModalFooter className="gap-3">
              <Button
                variant="light"
                onPress={onClose}
                className="font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
              >
                Cancelar
              </Button>
              <Button
                color="primary"
                onPress={handleGuardar}
                isLoading={isSaving}
                isDisabled={!!conflictoModalidad}
                className="modal-primary-action font-bold px-8 rounded-xl transform transition-transform active:scale-95"
              >
                {sucursal ? "Actualizar Cambios" : "Crear Sucursal"}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
