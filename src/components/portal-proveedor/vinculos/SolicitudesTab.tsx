"use client";

/** Pestaña "Solicitudes": vínculos pendientes de aprobación (SPEC-PROV-003, §5.4). */
import { useState } from "react";
import { Button } from "@heroui/react";
import GenericCrud from "@/components/shared/GenericCrud";
import { AprobarSolicitudModal } from "./AprobarSolicitudModal";
import { formatearCuit, formatearFecha } from "./formato";
import { MotivoVinculoModal, type AccionConMotivo } from "./MotivoVinculoModal";
import { VINCULOS_QUERY_KEYS, type VinculoFila } from "./useVinculos";

type FilaSolicitud = VinculoFila & { Id: number };

/** `GenericCrud` espera `Id`: se agrega a partir de `id`. */
const aFilas = (data: unknown): FilaSolicitud[] =>
  Array.isArray(data) ? data.map((v: VinculoFila) => ({ ...v, Id: v.id })) : [];

const soloPendientes = () => ({ estado: "PENDIENTE" });

const COLUMNAS = [
  { uid: "tienda", name: "TIENDA" },
  { uid: "cuit", name: "CUIT" },
  { uid: "localidad", name: "LOCALIDAD" },
  { uid: "mensaje", name: "MENSAJE" },
  { uid: "origen", name: "ORIGEN" },
  { uid: "fecha", name: "FECHA" },
  { uid: "acciones", name: "ACCIONES" },
];

export function origenLegible(origen: VinculoFila["origen"]): string {
  return origen === "INVITACION" ? "Invitación con otro CUIT" : "Solicitud";
}

export function SolicitudesTab() {
  const [aprobandoId, setAprobandoId] = useState<number | null>(null);
  const [motivo, setMotivo] = useState<{
    accion: AccionConMotivo;
    vinculoId: number;
    tienda: string;
  } | null>(null);

  return (
    <>
      <GenericCrud<FilaSolicitud>
        apiPath="/api/portal-proveedor/vinculos"
        queryKey={VINCULOS_QUERY_KEYS.solicitudes}
        searchPlaceholder="Buscar por tienda o CUIT"
        showNewButton={false}
        showEditInPreview={false}
        transformer={aFilas}
        getApiExtraParams={soloPendientes}
        columns={COLUMNAS}
        renderCell={(item, columnKey) => {
          switch (columnKey) {
            case "tienda":
              return (
                <span className="font-semibold text-slate-800">
                  {item.tienda?.nombre ?? "—"}
                </span>
              );
            case "cuit":
              return (
                <span className="text-sm text-slate-600">
                  {formatearCuit(item.tienda?.cuit)}
                </span>
              );
            case "localidad":
              return (
                <span className="text-sm text-slate-600">
                  {item.tienda?.localidad ?? "—"}
                </span>
              );
            case "mensaje":
              return (
                <span className="text-sm text-slate-600 line-clamp-2 max-w-xs">
                  {item.mensajeSolicitud || "—"}
                </span>
              );
            case "origen":
              return (
                <span className="text-sm text-slate-600">{origenLegible(item.origen)}</span>
              );
            case "fecha":
              return (
                <span className="text-sm text-slate-600">
                  {formatearFecha(item.fechaSolicitud)}
                </span>
              );
            case "acciones":
              return (
                <div className="flex gap-2 justify-center">
                  <Button
                    size="sm"
                    className="modal-primary-action font-semibold"
                    onPress={() => setAprobandoId(item.id)}
                  >
                    Aprobar
                  </Button>
                  <Button
                    size="sm"
                    variant="flat"
                    color="danger"
                    onPress={() =>
                      setMotivo({
                        accion: "RECHAZAR",
                        vinculoId: item.id,
                        tienda: item.tienda?.nombre ?? "La tienda",
                      })
                    }
                  >
                    Rechazar
                  </Button>
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <AprobarSolicitudModal vinculoId={aprobandoId} onClose={() => setAprobandoId(null)} />
      <MotivoVinculoModal destino={motivo} onClose={() => setMotivo(null)} />
    </>
  );
}
