"use client";

/**
 * Pestaña "Zonas" del reparto (SPEC-PROV-007, D1, D9, §5.4): tabla de zonas con `GenericCrud`
 * (nombre, días como chips, cantidad de localidades) y el modal de `ZonaForm`. Desactivar una
 * zona libera sus localidades; reactivarla la deja sin localidades ("Cargá sus localidades").
 */
import { useState } from "react";
import { Chip, addToast } from "@heroui/react";
import GenericCrud from "@/components/shared/GenericCrud";
import ConfirmModal from "@/components/shared/ConfirmModal";
import StatusBadge from "@/components/shared/StatusBadge";
import { EditButton, ToggleStatusButton } from "@/components/shared/TableActions";
import {
  DIAS_SEMANA,
  textoCantidadLocalidades,
  type Zona,
  type ZonaRow,
} from "./tipos";
import ZonaForm from "./ZonaForm";
import { URL_ZONAS, ZONAS_QUERY_KEY, useCambiarEstadoZona, usePermisoReparto } from "./useReparto";

const COLUMNAS = [
  { uid: "nombre", name: "NOMBRE", sortable: true, align: "start" as const },
  { uid: "diasReparto", name: "DÍAS" },
  { uid: "cantidadLocalidades", name: "LOCALIDADES", sortKey: "cantidadLocalidades", sortable: true },
  { uid: "estado", name: "ESTADO" },
  { uid: "acciones", name: "ACCIONES" },
];

const aFilas = (data: unknown): ZonaRow[] =>
  Array.isArray(data)
    ? data.map((z: Zona) => ({ ...z, Id: z.id, EstaEliminado: z.estaEliminado }))
    : [];

/** Los días de reparto como chips: "Lun", "Mar"… */
function ChipsDias({ dias }: { dias: number[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {DIAS_SEMANA.filter((d) => dias.includes(d.valor)).map((d) => (
        <Chip key={d.valor} size="sm" variant="flat" color="primary" title={d.largo}>
          {d.corto}
        </Chip>
      ))}
    </div>
  );
}

export function ZonasCRUD() {
  const { puedeEscribir } = usePermisoReparto();
  const cambiarEstado = useCambiarEstadoZona();
  const [porDesactivar, setPorDesactivar] = useState<ZonaRow | null>(null);

  /** Alterna la baja de una zona y avisa qué pasó con sus localidades. */
  const alternar = async (zona: ZonaRow) => {
    try {
      const r = await cambiarEstado.mutateAsync(zona.id);
      if (r.estaEliminado) {
        const n = r.localidadesLiberadas ?? 0;
        addToast({
          title: "Zona desactivada",
          description:
            n > 0
              ? `${zona.nombre}: ${n === 1 ? "se liberó 1 localidad" : `se liberaron ${n} localidades`}.`
              : zona.nombre,
          color: "success",
        });
      } else {
        addToast({
          title: "Zona reactivada",
          description: r.sinLocalidades
            ? `${zona.nombre} volvió sin localidades: cargá sus localidades para que cuente en el reparto.`
            : zona.nombre,
          color: r.sinLocalidades ? "warning" : "success",
        });
      }
    } catch (e) {
      addToast({
        title: "No se pudo cambiar el estado",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    } finally {
      setPorDesactivar(null);
    }
  };

  return (
    <>
      <GenericCrud<ZonaRow>
        apiPath={URL_ZONAS}
        queryKey={ZONAS_QUERY_KEY}
        searchPlaceholder="Buscar por zona o localidad..."
        transformer={aFilas}
        columns={COLUMNAS}
        FormComponent={ZonaForm}
        newButtonText="Nueva zona"
        showNewButton={puedeEscribir}
        enableInactiveFilter
        enableHardDelete={puedeEscribir}
        enableBulkActions={puedeEscribir}
        showBulkSoftDelete={false}
        exportConfig={{
          filename: "zonas-de-reparto",
          columns: [
            { key: "Nombre", header: "Nombre" },
            { key: "Dias", header: "Días" },
            { key: "Localidades", header: "Localidades" },
            { key: "Estado", header: "Estado" },
          ],
          mapItem: (z) => ({
            Nombre: z.nombre,
            Dias: DIAS_SEMANA.filter((d) => z.diasReparto.includes(d.valor))
              .map((d) => d.largo)
              .join(", "),
            Localidades: z.localidades.map((l) => l.nombre).join(", "),
            Estado: z.estaEliminado ? "Inactiva" : "Activa",
          }),
        }}
        printConfig={{ title: "Zonas de reparto" }}
        renderCell={(zona, columnKey, actions) => {
          switch (columnKey) {
            case "nombre":
              return <span className="font-semibold text-slate-800">{zona.nombre}</span>;
            case "diasReparto":
              return <ChipsDias dias={zona.diasReparto} />;
            case "cantidadLocalidades":
              return (
                <div className="flex min-w-[140px] flex-col">
                  <span
                    className={
                      zona.cantidadLocalidades === 0
                        ? "text-sm font-semibold text-amber-600"
                        : "text-sm font-medium text-slate-700"
                    }
                  >
                    {textoCantidadLocalidades(zona.cantidadLocalidades)}
                  </span>
                  {zona.localidades.length > 0 && (
                    <span className="max-w-[260px] truncate text-[11px] text-slate-400">
                      {zona.localidades
                        .slice(0, 3)
                        .map((l) => l.nombre)
                        .join(", ")}
                      {zona.localidades.length > 3 ? "…" : ""}
                    </span>
                  )}
                </div>
              );
            case "estado":
              return <StatusBadge estaEliminado={zona.estaEliminado} />;
            case "acciones":
              if (!puedeEscribir) return null;
              return (
                <div className="flex w-full items-center justify-center gap-0 sm:gap-2">
                  {/* Una zona desactivada no se edita: primero se reactiva */}
                  {!zona.estaEliminado && (
                    <EditButton
                      onPress={() => actions.onEdit(zona)}
                      label={`Editar ${zona.nombre}`}
                    />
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
          porDesactivar && porDesactivar.cantidadLocalidades > 0
            ? porDesactivar.cantidadLocalidades === 1
              ? "Se libera su localidad para que puedas usarla en otra zona. Si la reactivás, vuelve sin localidades."
              : `Se liberan sus ${porDesactivar.cantidadLocalidades} localidades para que puedas usarlas en otra zona. Si la reactivás, vuelve sin localidades.`
            : "La zona deja de contar en el reparto. Podés reactivarla cuando quieras."
        }
        confirmLabel="Desactivar"
        isLoading={cambiarEstado.isPending}
      />
    </>
  );
}
