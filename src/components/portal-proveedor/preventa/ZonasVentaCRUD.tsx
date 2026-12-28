"use client";

/** Zonas de venta (SPEC-CALLE-001 D5, §5.4): tabla con `GenericCrud` y el modal de `ZonaVentaForm`. */
import { useState } from "react";
import { addToast } from "@heroui/react";
import { ChipsDias } from "@/components/portal-proveedor/reparto/ChipsDias";
import ConfirmModal from "@/components/shared/ConfirmModal";
import GenericCrud from "@/components/shared/GenericCrud";
import StatusBadge from "@/components/shared/StatusBadge";
import { EditButton, ToggleStatusButton } from "@/components/shared/TableActions";
import { mensajeDe } from "./Campos";
import { cantidadDeClientes, textoDias, textoPreventista, type ZonaVenta, type ZonaVentaRow } from "./tipos";
import {
  URL_ZONAS_VENTA,
  ZONAS_VENTA_QUERY_KEY,
  useCambiarEstadoZonaVenta,
  usePermisoPreventa,
} from "./usePreventa";
import ZonaVentaForm from "./ZonaVentaForm";

const COLUMNAS = [
  { uid: "nombre", name: "ZONA", align: "start" as const },
  { uid: "preventista", name: "PREVENTISTA" },
  { uid: "dias", name: "DÍAS DE VISITA" },
  { uid: "entrega", name: "SE ENTREGA" },
  { uid: "clientes", name: "CLIENTES" },
  { uid: "estado", name: "ESTADO" },
  { uid: "acciones", name: "ACCIONES" },
];

const aFilas = (data: unknown): ZonaVentaRow[] =>
  Array.isArray(data)
    ? data.map((z: ZonaVenta) => ({ ...z, Id: z.id, EstaEliminado: z.estaEliminado }))
    : [];

export function ZonasVentaCRUD() {
  const { puedeEscribir } = usePermisoPreventa();
  const cambiarEstado = useCambiarEstadoZonaVenta();
  const [porDesactivar, setPorDesactivar] = useState<ZonaVentaRow | null>(null);

  const alternar = async (zona: ZonaVentaRow) => {
    try {
      const { estaEliminado } = await cambiarEstado.mutateAsync(zona.id);
      addToast({
        title: estaEliminado ? "Zona desactivada" : "Zona reactivada",
        description: zona.nombre,
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo cambiar el estado",
        description: mensajeDe(e, "Error inesperado"),
        color: "danger",
      });
    } finally {
      setPorDesactivar(null);
    }
  };

  return (
    <>
      <GenericCrud<ZonaVentaRow>
        apiPath={URL_ZONAS_VENTA}
        queryKey={ZONAS_VENTA_QUERY_KEY}
        searchPlaceholder="Buscar por zona..."
        transformer={aFilas}
        columns={puedeEscribir ? COLUMNAS : COLUMNAS.filter((c) => c.uid !== "acciones")}
        defaultVisibleUidsMobile={["nombre", "dias", ...(puedeEscribir ? ["acciones"] : [])]}
        FormComponent={ZonaVentaForm}
        newButtonText="Nueva zona"
        showNewButton={puedeEscribir}
        enableInactiveFilter
        enableHardDelete={puedeEscribir}
        enableBulkActions={puedeEscribir}
        showBulkSoftDelete={false}
        exportConfig={{
          filename: "zonas-de-venta",
          columns: ["Nombre", "Preventista", "Dias", "Entrega", "Clientes", "Estado"].map((key) => ({
            key,
            header: key === "Dias" ? "Días de visita" : key,
          })),
          mapItem: (z) => ({
            Nombre: z.nombre,
            Preventista: textoPreventista(z.preventista),
            Dias: textoDias(z.diasVisita),
            Entrega: textoDias(z.zonaReparto?.diasReparto ?? []),
            Clientes: z.cantidadClientes,
            Estado: z.estaEliminado ? "Inactiva" : "Activa",
          }),
        }}
        printConfig={{ title: "Zonas de venta" }}
        renderCell={(zona, columnKey, actions) => {
          switch (columnKey) {
            case "nombre":
              return <span className="font-semibold text-slate-800">{zona.nombre}</span>;
            case "preventista":
              return (
                <span
                  className={
                    zona.preventista?.vigente ? "text-sm text-slate-700" : "text-sm text-amber-700"
                  }
                >
                  {textoPreventista(zona.preventista)}
                </span>
              );
            case "dias":
              return <ChipsDias dias={zona.diasVisita} />;
            case "entrega":
              return zona.zonaReparto ? (
                <ChipsDias dias={zona.zonaReparto.diasReparto} />
              ) : (
                <span className="text-slate-400">—</span>
              );
            case "clientes":
              return <span className="text-sm text-slate-700">{cantidadDeClientes(zona.cantidadClientes)}</span>;
            case "estado":
              return <StatusBadge estaEliminado={zona.estaEliminado} />;
            case "acciones":
              return (
                <div className="flex w-full items-center justify-center gap-0 sm:gap-2">
                  {!zona.estaEliminado && (
                    <EditButton onPress={() => actions.onEdit(zona)} label={`Editar ${zona.nombre}`} />
                  )}
                  <ToggleStatusButton
                    isInactive={zona.estaEliminado}
                    isDisabled={cambiarEstado.isPending}
                    onPress={() => (zona.estaEliminado ? alternar(zona) : setPorDesactivar(zona))}
                    label={`${zona.estaEliminado ? "Reactivar" : "Desactivar"} ${zona.nombre}`}
                  />
                </div>
              );
            default:
              return null;
          }
        }}
      />
      <ConfirmModal
        isOpen={porDesactivar !== null}
        onClose={() => setPorDesactivar(null)}
        onConfirm={() => porDesactivar && alternar(porDesactivar)}
        title={`Desactivar ${porDesactivar?.nombre ?? "la zona"}`}
        description={
          porDesactivar?.cantidadClientes
            ? `Sus ${cantidadDeClientes(porDesactivar.cantidadClientes)} conservan el preventista y los días, y siguen en la ruta. No vas a poder asignarle más clientes hasta reactivarla.`
            : "Podés reactivarla cuando quieras."
        }
        confirmLabel="Desactivar"
        isLoading={cambiarEstado.isPending}
      />
    </>
  );
}
