"use client";

/**
 * Formulario del perfil comercial del proveedor (SPEC-PROV-002, D9 y D10).
 * Lo usan la pantalla `/portal-proveedor/perfil` y el paso "Perfil comercial"
 * del onboarding. Muestra de solo lectura los datos de Configuración y deja
 * editar la descripción, el depósito de pedidos y la sección "Pedidos"
 * (SPEC-PROV-005: mínimo, condiciones, tolerancia, revisión y retiro).
 */

import { useState } from "react";
import Link from "next/link";
import { Button, Select, SelectItem, Textarea, addToast } from "@heroui/react";
import { Building2, Save, Warehouse } from "lucide-react";
import { SectionPanel } from "@/components/configuracion/SectionPanel";
import { useReportDirty } from "@/components/configuracion/OnboardingDirtyContext";
import {
  SeccionPedidosPerfil,
  cambiosDePedidos,
  erroresDePedidos,
  type BorradorPedidos,
} from "./pedidos/SeccionPedidosPerfil";
import {
  SeccionDirectorioPerfil,
  cambiosDeDirectorio,
  type BorradorDirectorio,
} from "./SeccionDirectorioPerfil";
import { SeccionPreventaPerfil, type OpcionesPreventa } from "./SeccionPreventaPerfil";
import {
  usePerfilProveedor,
  type CambiosPerfilProveedor,
  type PerfilProveedorCompletoDto,
} from "./usePerfilProveedor";

/** Largo máximo de la descripción (igual que el schema del servidor). */
export const DESCRIPCION_MAX = 1000;

const labelCls =
  "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-0.5";

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  return (
    <div className="min-w-0">
      <p className={labelCls}>{etiqueta}</p>
      <p className="mt-1 text-sm font-medium text-slate-700 break-words">
        {valor?.trim() ? valor : "—"}
      </p>
    </div>
  );
}

function DatosComercio({
  comercio,
}: {
  comercio: PerfilProveedorCompletoDto["comercio"];
}) {
  return (
    <SectionPanel
      id="datos-comercio"
      title="Datos del comercio"
      description="Se toman de la configuración del negocio. Para cambiarlos, editalos allá."
      summary=""
      icon={<Building2 size={18} strokeWidth={2.5} />}
    >
      {comercio ? (
        <div className="flex flex-col sm:flex-row gap-5">
          {comercio.logo && (
            <div className="w-24 h-24 shrink-0 rounded-2xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={comercio.logo}
                alt="Logo del comercio"
                className="object-contain w-full h-full p-2"
              />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 min-w-0">
            <Dato etiqueta="Razón social" valor={comercio.razonSocial} />
            <Dato etiqueta="Nombre de fantasía" valor={comercio.nombreFantasia} />
            <Dato etiqueta="CUIT" valor={comercio.cuit} />
            <Dato etiqueta="Dirección" valor={comercio.direccion} />
            <Dato etiqueta="Teléfono" valor={comercio.telefono} />
            <Dato etiqueta="Celular" valor={comercio.celular} />
            <Dato etiqueta="Email" valor={comercio.email} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">
          Todavía no cargaste los datos de tu comercio.
        </p>
      )}
      <div>
        <Link
          href="/configuracion"
          className="text-sm font-bold text-[#0066FF] hover:text-[#0050cb] hover:underline"
        >
          Editar en Configuración
        </Link>
      </div>
    </SectionPanel>
  );
}

export function PerfilComercialForm() {
  const { query, guardar, pedirVerificacion } = usePerfilProveedor();
  const { data } = query;

  // Borradores: `null` = sin tocar, se muestra lo guardado
  const [descripcionBorrador, setDescripcionBorrador] = useState<string | null>(null);
  const [depositoBorrador, setDepositoBorrador] = useState<number | null>(null);
  const [pedidosBorrador, setPedidosBorrador] = useState<BorradorPedidos>({});
  const [directorioBorrador, setDirectorioBorrador] = useState<BorradorDirectorio>({});

  const [preventaBorrador, setPreventaBorrador] = useState<boolean | null>(null);
  const [opcionesBorrador, setOpcionesBorrador] = useState<Partial<OpcionesPreventa>>({});

  const descripcionGuardada = data?.perfil.descripcion ?? "";
  const descripcion = descripcionBorrador ?? descripcionGuardada;
  const depositoGuardado = data?.perfil.depositoPedidosId ?? null;
  const deposito = depositoBorrador ?? depositoGuardado;

  const descripcionCambio =
    descripcionBorrador !== null && descripcionBorrador !== descripcionGuardada;
  const depositoCambio =
    depositoBorrador !== null && depositoBorrador !== depositoGuardado;
  const cambiosPedidos = data ? cambiosDePedidos(data.perfil, pedidosBorrador) : {};
  const pedidosCambio = Object.keys(cambiosPedidos).length > 0;
  const pedidosConErrores = Object.keys(erroresDePedidos(pedidosBorrador)).length > 0;
  const cambiosDir = data ? cambiosDeDirectorio(data.perfil, directorioBorrador) : {};
  const directorioCambio = Object.keys(cambiosDir).length > 0;
  const preventaGuardada = data?.perfil.moduloPreventaActivo ?? false;
  const preventaCambio = preventaBorrador !== null && preventaBorrador !== preventaGuardada;
  const opcionesGuardadas: OpcionesPreventa = {
    avisarVisita: data?.perfil.avisarVisita ?? false,
    pedirComprobanteEntrega: data?.perfil.pedirComprobanteEntrega ?? false,
    preventistaCobra: data?.perfil.preventistaCobra ?? true,
    entregaEnCalle: data?.perfil.entregaEnCalle ?? false,
    autoventa: data?.perfil.autoventa ?? false,
  };
  const cambiosOpciones = Object.fromEntries(
    Object.entries(opcionesBorrador).filter(
      ([clave, valor]) => valor !== opcionesGuardadas[clave as keyof OpcionesPreventa],
    ),
  ) as Partial<OpcionesPreventa>;
  const hayCambios =
    descripcionCambio ||
    depositoCambio ||
    pedidosCambio ||
    directorioCambio ||
    preventaCambio ||
    Object.keys(cambiosOpciones).length > 0;

  // En el onboarding, avisa al asistente que hay cambios sin guardar
  useReportDirty("perfil-comercial", hayCambios);

  if (query.isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando el perfil comercial…
      </p>
    );
  }

  if (query.isError || !data) {
    return (
      <div className="py-10 flex flex-col items-center gap-3 text-center">
        <p className="text-sm text-red-600" role="alert">
          {query.error instanceof Error
            ? query.error.message
            : "No se pudo cargar el perfil comercial"}
        </p>
        <Button size="sm" variant="flat" onPress={() => query.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  // Sucursales activas; si el depósito guardado ya no está entre ellas, se
  // muestra igual con su nombre (sin poder volver a elegirlo).
  const opciones = data.sucursales.map((s) => ({
    id: s.id,
    nombre: s.nombre,
    deshabilitada: false,
  }));
  if (
    data.perfil.depositoPedidosId !== null &&
    !opciones.some((o) => o.id === data.perfil.depositoPedidosId)
  ) {
    opciones.push({
      id: data.perfil.depositoPedidosId,
      nombre: `${data.perfil.depositoPedidosNombre ?? "Sucursal"} (ya no está activa)`,
      deshabilitada: true,
    });
  }

  const handleGuardar = () => {
    const cambios: CambiosPerfilProveedor = {};
    if (descripcionCambio) {
      // Vacía se guarda como "sin descripción"
      cambios.descripcion = descripcion.trim() === "" ? null : descripcion;
    }
    if (depositoCambio && depositoBorrador !== null) {
      cambios.depositoPedidosId = depositoBorrador;
    }
    if (preventaCambio) cambios.moduloPreventaActivo = preventaBorrador;
    Object.assign(cambios, cambiosOpciones, cambiosPedidos, cambiosDir);
    guardar.mutate(cambios, {
      onSuccess: () => {
        setDescripcionBorrador(null);
        setDepositoBorrador(null);
        setPedidosBorrador({});
        setDirectorioBorrador({});
        setPreventaBorrador(null);
        setOpcionesBorrador({});
        addToast({
          title: "Perfil comercial guardado",
          description: "Los cambios se guardaron correctamente.",
          color: "success",
        });
      },
      onError: (error) => {
        addToast({
          title: "No se pudo guardar",
          description: error.message,
          color: "danger",
        });
      },
    });
  };

  const handlePedirVerificacion = () => {
    pedirVerificacion.mutate(undefined, {
      onSuccess: () =>
        addToast({
          title: "Verificación solicitada",
          description: "Revisamos tu comercio y te avisamos el resultado.",
          color: "success",
        }),
      onError: (error) =>
        addToast({
          title: "No se pudo pedir la verificación",
          description: error.message,
          color: "danger",
        }),
    });
  };

  return (
    <div className="pt-4 max-w-screen-2xl mx-auto flex flex-col gap-5 lg:gap-6">
      <DatosComercio comercio={data.comercio} />

      <SectionPanel
        id="perfil-comercial"
        title="Perfil comercial"
        description="Lo que ven las tiendas sobre tu empresa y dónde se preparan sus pedidos."
        summary=""
        icon={<Warehouse size={18} strokeWidth={2.5} />}
      >
        <div>
          <Textarea
            label="Descripción"
            labelPlacement="outside"
            placeholder="Contá a qué se dedica tu empresa, qué rubros trabajás, zonas de reparto…"
            variant="bordered"
            minRows={4}
            maxLength={DESCRIPCION_MAX}
            value={descripcion}
            onValueChange={setDescripcionBorrador}
            classNames={{
              label: labelCls,
              inputWrapper:
                "border-slate-200 bg-slate-50/50 hover:border-[#0066ff]/60 focus-within:!border-[#0066ff] rounded-xl",
            }}
          />
          <p
            className="mt-1 text-right text-[11px] font-medium text-slate-400"
            aria-live="polite"
          >
            {descripcion.length}/{DESCRIPCION_MAX}
          </p>
        </div>

        <Select
          label="Depósito de pedidos"
          labelPlacement="outside"
          placeholder="Elegí una sucursal"
          description="Sucursal desde donde se preparan los pedidos de las tiendas."
          variant="bordered"
          selectedKeys={deposito !== null ? [String(deposito)] : []}
          disabledKeys={opciones.filter((o) => o.deshabilitada).map((o) => String(o.id))}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            if (clave !== undefined) setDepositoBorrador(Number(clave));
          }}
          disallowEmptySelection
          classNames={{
            label: labelCls,
            trigger:
              "h-11 border-slate-200 bg-slate-50/50 hover:border-[#0066ff]/60 data-[focus=true]:border-[#0066ff] rounded-xl",
          }}
        >
          {opciones.map((o) => (
            <SelectItem key={String(o.id)}>{o.nombre}</SelectItem>
          ))}
        </Select>
      </SectionPanel>

      <SeccionPedidosPerfil
        perfil={data.perfil}
        borrador={pedidosBorrador}
        onChange={(cambio) => setPedidosBorrador((previo) => ({ ...previo, ...cambio }))}
      />

      <SeccionDirectorioPerfil
        perfil={data.perfil}
        faltantes={data.faltaParaVerificar ?? []}
        borrador={directorioBorrador}
        onChange={(cambio) => setDirectorioBorrador((previo) => ({ ...previo, ...cambio }))}
        hayCambiosSinGuardar={hayCambios}
        onPedirVerificacion={handlePedirVerificacion}
        pidiendo={pedirVerificacion.isPending}
      />

      <SeccionPreventaPerfil
        activo={preventaBorrador ?? preventaGuardada}
        guardado={preventaGuardada}
        onChange={setPreventaBorrador}
        opciones={{ ...opcionesGuardadas, ...opcionesBorrador }}
        onOpcion={(cambio) => setOpcionesBorrador((previo) => ({ ...previo, ...cambio }))}
      />

      <div className="flex justify-end pb-6">
        <Button
          onPress={handleGuardar}
          isLoading={guardar.isPending}
          isDisabled={!hayCambios || pedidosConErrores}
          className="bg-linear-to-r from-[#0066ff] to-[#0050cb] text-white font-bold px-8 h-11 shadow-lg shadow-[#0066ff]/30 rounded-xl transform transition-all active:scale-95 hover:shadow-xl gap-2"
          startContent={!guardar.isPending && <Save size={16} />}
        >
          Guardar
        </Button>
      </div>
    </div>
  );
}
