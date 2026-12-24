"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addToast, Button } from "@heroui/react";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import GenericCrud from "@/components/shared/GenericCrud";
import RubroForm, { Rubro } from "./RubroForm";
import StatusBadge from "@/components/shared/StatusBadge";
import DetailField from "@/components/shared/DetailField";
import DetailPanel from "@/components/shared/DetailPanel";
import {
  ToggleStatusButton,
  EditButton,
} from "@/components/shared/TableActions";
import { BulkCambiarEstadoModal } from "@/components/shared/BulkCambiarEstadoModal";
import { BajaRubroModal, CODIGO_RUBRO_CON_PRODUCTOS, detallesDeError } from "./BajaRubroModal";

/** El rubro tiene productos activos: hay que resolverlos en el diálogo de baja. */
class RubroConProductosError extends Error {
  constructor(
    public rubroId: number | string,
    message: string,
  ) {
    super(message);
  }
}

async function bulkPatchRubros(
  ids: (number | string)[],
  data: { EstaEliminado?: boolean; Descripcion?: string },
) {
  for (const id of ids) {
    const res = await fetch("/api/rubros", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Id: id, ...data }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const mensaje = extractErrorMessage(err, "Error al actualizar");
      if (res.status === 409 && detallesDeError(err).codigo === CODIGO_RUBRO_CON_PRODUCTOS) {
        throw new RubroConProductosError(id, mensaje);
      }
      throw new Error(mensaje);
    }
  }
}

/**
 * Antes de una baja masiva: rubros activos de la selección que tienen productos activos.
 * Si la ruta no responde (una tienda no tiene este flujo) se sigue como siempre.
 */
async function rubrosConActivos(items: Rubro[]): Promise<{ rubro: Rubro; cantidad: number }[]> {
  const afectados: { rubro: Rubro; cantidad: number }[] = [];
  for (const rubro of items) {
    if (rubro.EstaEliminado) continue;
    try {
      const res = await fetch(`/api/portal-proveedor/rubros/baja?rubroId=${rubro.Id}`);
      if (!res.ok) continue;
      const impacto = (await res.json()) as { articulos?: unknown[] };
      const cantidad = impacto.articulos?.length ?? 0;
      if (cantidad > 0) afectados.push({ rubro, cantidad });
    } catch {
      // sin respuesta: lo decide el PATCH
    }
  }
  return afectados;
}

export default function RubroCRUD() {
  const queryClient = useQueryClient();
  const [rubroABajar, setRubroABajar] = useState<Rubro | null>(null);
  const [rubroHeredado, setRubroHeredado] = useState(false);
  const [bulkEstadoModal, setBulkEstadoModal] = useState<{
    open: boolean;
    items: Rubro[];
    clearSelection?: () => void;
  }>({ open: false, items: [] });
  const [togglingId, setTogglingId] = useState<number | string | null>(null);

  const invalidateRubros = () => {
    queryClient.invalidateQueries({ queryKey: ["rubros-generic"] });
  };

  const handleToggleEstado = async (item: Rubro) => {
    setTogglingId(item.Id);
    try {
      await bulkPatchRubros([item.Id], { EstaEliminado: !item.EstaEliminado });
      addToast({
        title: "Estado actualizado",
        description: `Rubro ${item.EstaEliminado ? "activado" : "desactivado"} correctamente`,
        color: "success",
      });
      invalidateRubros();
    } catch (err: unknown) {
      if (err instanceof RubroConProductosError) {
        // Proveedor con productos activos: se resuelven en el diálogo
        setRubroHeredado(false);
        setRubroABajar(item);
        return;
      }
      addToast({
        title: "Error",
        description:
          err instanceof Error ? err.message : "Error al actualizar el estado",
        color: "danger",
      });
    } finally {
      setTogglingId(null);
    }
  };

  /**
   * Rubro ya dado de baja con productos: consulta el impacto y, si quedan activos heredados,
   * abre el diálogo en modo heredados. Si no queda ninguno, avisa y no abre nada.
   */
  const handleResolverHeredados = async (item: Rubro) => {
    setTogglingId(item.Id);
    try {
      const res = await fetch(`/api/portal-proveedor/rubros/baja?rubroId=${item.Id}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(extractErrorMessage(err, "No se pudo leer el impacto del rubro"));
      }
      const impacto = (await res.json()) as { articulos?: unknown[] };
      if ((impacto.articulos?.length ?? 0) === 0) {
        addToast({
          title: "Sin productos activos",
          description: `${item.Descripcion || "El rubro"} no tiene productos activos para resolver`,
          color: "default",
        });
        return;
      }
      setRubroHeredado(true);
      setRubroABajar(item);
    } catch (err: unknown) {
      addToast({
        title: "Error",
        description: err instanceof Error ? err.message : "No se pudo leer el impacto del rubro",
        color: "danger",
      });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <>
      <GenericCrud<Rubro>
        apiPath="/api/rubros"
        enableInactiveFilter
        enableHardDelete
        showBulkSoftDelete={false}
        queryKey="rubros-generic"
        title="Gestión de Rubros"
        searchPlaceholder="Buscar rubros..."
        FormComponent={RubroForm}
        renderRowPreview={(item) => (
          <DetailPanel>
            <DetailField label="Descripción">{item.Descripcion}</DetailField>
            <DetailField label="Productos">
              {(item.CantidadProductos ?? 0).toLocaleString()}
            </DetailField>
            <DetailField label="Estado">
              <StatusBadge estaEliminado={item.EstaEliminado} />
            </DetailField>
          </DetailPanel>
        )}
        getRowPreviewTitle={(item) => item.Descripcion || "Rubro"}
        enableBulkActions
        exportConfig={{
          filename: "rubros",
          columns: [
            { key: "Id", header: "ID" },
            { key: "Descripcion", header: "Descripción" },
            { key: "Productos", header: "Productos" },
            { key: "Estado", header: "Estado" },
          ],
          mapItem: (r) => ({
            Id: r.Id,
            Descripcion: r.Descripcion ?? "",
            Productos: r.CantidadProductos ?? 0,
            Estado: r.EstaEliminado ? "Inactivo" : "Activo",
          }),
        }}
        bulkActionsDropdown={[
          {
            key: "cambiar-estado",
            label: "Cambiar estado",
            onAction: (ctx) => {
              setBulkEstadoModal({
                open: true,
                items: ctx.items,
                clearSelection: ctx.clearSelection,
              });
            },
          },
        ]}
        columns={[
          {
            uid: "Descripcion",
            name: "DESCRIPCIÓN",
            sortable: true,
            align: "start",
          },
          {
            uid: "CantidadProductos",
            name: "PRODUCTOS",
            align: "center",
          },
          { uid: "Estado", name: "ESTADO" },
          { uid: "acciones", name: "ACCIONES" },
        ]}
        renderCell={(item, columnKey, actions) => {
          switch (columnKey) {
            case "Descripcion":
              return (
                <span className="font-medium text-gray-700">
                  {item.Descripcion}
                </span>
              );
            case "CantidadProductos":
              return (
                <span className="text-gray-600 tabular-nums">
                  {(item.CantidadProductos ?? 0).toLocaleString()}
                </span>
              );
            case "Estado":
              return <StatusBadge estaEliminado={item.EstaEliminado} />;
            case "acciones":
              return (
                <div className="flex sm:gap-2 gap-0 w-full justify-center items-center">
                  <EditButton
                    onPress={() => actions.onEdit(item)}
                    label={`Editar ${item.Descripcion || "rubro"}`}
                  />
                  <ToggleStatusButton
                    isInactive={!!item.EstaEliminado}
                    isDisabled={togglingId === item.Id}
                    onPress={() => handleToggleEstado(item)}
                    label={`${item.EstaEliminado ? "Activar" : "Desactivar"} ${item.Descripcion || "rubro"}`}
                  />
                  {item.EstaEliminado && (item.CantidadProductos ?? 0) > 0 ? (
                    <Button
                      size="sm"
                      variant="flat"
                      isDisabled={togglingId === item.Id}
                      onPress={() => handleResolverHeredados(item)}
                      aria-label={`Resolver productos de ${item.Descripcion || "rubro"}`}
                    >
                      Resolver productos
                    </Button>
                  ) : null}
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <BulkCambiarEstadoModal<Rubro>
        isOpen={bulkEstadoModal.open}
        onClose={() => setBulkEstadoModal({ open: false, items: [] })}
        items={bulkEstadoModal.items}
        entityLabel="rubro"
        getCurrentEstado={(r) => !!r.EstaEliminado}
        onConfirm={async (ids, nuevoEstado) => {
          if (!nuevoEstado) {
            const elegidos = bulkEstadoModal.items.filter((r) => ids.includes(r.Id));
            const afectados = await rubrosConActivos(elegidos);
            if (afectados.length > 0) {
              throw new Error(
                "No se dio de baja ningún rubro. Estos tienen productos activos y hay que resolverlos de a uno (botón desactivar de cada fila): " +
                  afectados.map((a) => `${a.rubro.Descripcion} (${a.cantidad})`).join(", "),
              );
            }
          }
          await bulkPatchRubros(ids, { EstaEliminado: !nuevoEstado });
        }}
        onSuccess={() => {
          bulkEstadoModal.clearSelection?.();
          invalidateRubros();
        }}
      />

      <BajaRubroModal
        isOpen={!!rubroABajar}
        rubro={rubroABajar}
        modoHeredados={rubroHeredado}
        onClose={() => setRubroABajar(null)}
        onSuccess={invalidateRubros}
      />
    </>
  );
}
