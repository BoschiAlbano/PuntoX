"use client";

/**
 * Pestaña "Tiendas vinculadas": vínculos aprobados, suspendidos y bloqueados
 * (SPEC-PROV-003, §5.4). Acciones: suspender, bloquear, reactivar y ver el cliente.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, addToast } from "@heroui/react";
import GenericCrud from "@/components/shared/GenericCrud";
import { EstadoVinculoChip } from "./EstadoVinculoChip";
import { formatearFecha } from "./formato";
import { MotivoVinculoModal, type AccionConMotivo } from "./MotivoVinculoModal";
import { VINCULOS_QUERY_KEYS, useCambiarVinculo, type VinculoFila } from "./useVinculos";

type FilaVinculada = VinculoFila & { Id: number };

const aFilas = (data: unknown): FilaVinculada[] =>
  Array.isArray(data) ? data.map((v: VinculoFila) => ({ ...v, Id: v.id })) : [];

const soloVinculadas = () => ({ estado: "APROBADO,SUSPENDIDO,BLOQUEADO" });

const COLUMNAS = [
  { uid: "tienda", name: "TIENDA" },
  { uid: "cliente", name: "CLIENTE" },
  { uid: "sucursal", name: "SUCURSAL DE ENTREGA" },
  { uid: "estado", name: "ESTADO" },
  { uid: "desde", name: "DESDE" },
  { uid: "acciones", name: "ACCIONES" },
];

export function TiendasVinculadasTab() {
  const router = useRouter();
  const cambiar = useCambiarVinculo();
  const [motivo, setMotivo] = useState<{
    accion: AccionConMotivo;
    vinculoId: number;
    tienda: string;
  } | null>(null);
  const [reactivandoId, setReactivandoId] = useState<number | null>(null);

  const reactivar = async (item: FilaVinculada) => {
    setReactivandoId(item.id);
    try {
      await cambiar.mutateAsync({ id: item.id, accion: "REACTIVAR" });
      addToast({
        title: "Vínculo reactivado",
        description: item.tienda?.nombre,
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo reactivar",
        description: e instanceof Error ? e.message : "Error inesperado",
        color: "danger",
      });
    } finally {
      setReactivandoId(null);
    }
  };

  const pedirMotivo = (accion: AccionConMotivo, item: FilaVinculada) =>
    setMotivo({
      accion,
      vinculoId: item.id,
      tienda: item.tienda?.nombre ?? "La tienda",
    });

  return (
    <>
      <GenericCrud<FilaVinculada>
        apiPath="/api/portal-proveedor/vinculos"
        queryKey={VINCULOS_QUERY_KEYS.vinculadas}
        searchPlaceholder="Buscar por tienda o CUIT"
        showNewButton={false}
        showEditInPreview={false}
        transformer={aFilas}
        getApiExtraParams={soloVinculadas}
        columns={COLUMNAS}
        renderCell={(item, columnKey) => {
          switch (columnKey) {
            case "tienda":
              return (
                <span className="font-semibold text-slate-800">
                  {item.tienda?.nombre ?? "—"}
                </span>
              );
            case "cliente":
              return (
                <span className="text-sm text-slate-600">{item.cliente?.nombre ?? "—"}</span>
              );
            case "sucursal":
              return (
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-slate-700">
                    {item.tienda?.sucursalEntrega.nombre ?? "—"}
                  </span>
                  {item.tienda?.sucursalEntrega.direccion && (
                    <span className="text-[11px] text-slate-400">
                      {item.tienda.sucursalEntrega.direccion}
                    </span>
                  )}
                </div>
              );
            case "estado":
              return (
                <div className="flex flex-col items-start gap-1">
                  <EstadoVinculoChip estado={item.estado} />
                  {item.estado !== "APROBADO" && item.motivoEstado && (
                    <span className="text-[11px] text-slate-500 max-w-[180px]">
                      {item.motivoEstado}
                    </span>
                  )}
                </div>
              );
            case "desde":
              return (
                <span className="text-sm text-slate-600">
                  {formatearFecha(item.fechaEstado)}
                </span>
              );
            case "acciones":
              return (
                <div className="flex flex-wrap gap-2 justify-center">
                  {item.estado === "APROBADO" && (
                    <>
                      <Button
                        size="sm"
                        variant="flat"
                        color="warning"
                        onPress={() => pedirMotivo("SUSPENDER", item)}
                      >
                        Suspender
                      </Button>
                      <Button
                        size="sm"
                        variant="flat"
                        color="danger"
                        onPress={() => pedirMotivo("BLOQUEAR", item)}
                      >
                        Bloquear
                      </Button>
                    </>
                  )}
                  {(item.estado === "SUSPENDIDO" || item.estado === "BLOQUEADO") && (
                    <Button
                      size="sm"
                      className="modal-primary-action font-semibold"
                      isLoading={reactivandoId === item.id}
                      onPress={() => reactivar(item)}
                    >
                      Reactivar
                    </Button>
                  )}
                  {item.cliente && (
                    <Button
                      size="sm"
                      variant="flat"
                      onPress={() => router.push(`/clientes/${item.cliente!.id}`)}
                    >
                      Ver cliente
                    </Button>
                  )}
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <MotivoVinculoModal destino={motivo} onClose={() => setMotivo(null)} />
    </>
  );
}
