"use client";

/**
 * Pestaña "Invitaciones": las que mandó el proveedor, con su estado calculado
 * (vigente, usada, vencida, revocada). Acciones: copiar el link, reenviar y
 * revocar (SPEC-PROV-003, D3, §5.4).
 */
import { useState } from "react";
import { Button, addToast } from "@heroui/react";
import GenericCrud from "@/components/shared/GenericCrud";
import ConfirmModal from "@/components/shared/ConfirmModal";
import { EstadoInvitacionChip } from "./EstadoVinculoChip";
import { formatearFecha } from "./formato";
import { useEnviarInvitacion } from "./useEnviarInvitacion";
import {
  VINCULOS_QUERY_KEYS,
  copiarAlPortapapeles,
  useRevocarInvitacion,
  type CanalInvitacion,
  type InvitacionFila,
} from "./useVinculos";

type FilaInvitacion = InvitacionFila & { Id: number };

const aFilas = (data: unknown): FilaInvitacion[] =>
  Array.isArray(data) ? data.map((i: InvitacionFila) => ({ ...i, Id: i.id })) : [];

const COLUMNAS = [
  { uid: "cliente", name: "CLIENTE" },
  { uid: "canal", name: "CANAL" },
  { uid: "estado", name: "ESTADO" },
  { uid: "vence", name: "VENCE" },
  { uid: "acciones", name: "ACCIONES" },
];

const CANAL_LEGIBLE: Record<CanalInvitacion, string> = {
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  LINK: "Link",
};

export function InvitacionesTab() {
  const { enviar } = useEnviarInvitacion();
  const revocar = useRevocarInvitacion();
  const [reenviandoId, setReenviandoId] = useState<number | null>(null);
  const [porRevocar, setPorRevocar] = useState<FilaInvitacion | null>(null);

  const copiar = async (item: FilaInvitacion) => {
    if (!item.url) return;
    const copiado = await copiarAlPortapapeles(item.url);
    addToast(
      copiado
        ? { title: "Link copiado", color: "success" }
        : { title: "No se pudo copiar", description: item.url, color: "warning" },
    );
  };

  /** Reenviar = generar una nueva con el mismo canal; la anterior queda revocada (PD3). */
  const reenviar = async (item: FilaInvitacion) => {
    setReenviandoId(item.id);
    try {
      await enviar(item.cliente.id, item.canal);
    } finally {
      setReenviandoId(null);
    }
  };

  const confirmarRevocar = async () => {
    if (!porRevocar) return;
    try {
      await revocar.mutateAsync(porRevocar.id);
      addToast({ title: "Invitación revocada", color: "success" });
      setPorRevocar(null);
    } catch (e) {
      addToast({
        title: "No se pudo revocar",
        description: e instanceof Error ? e.message : "Error inesperado",
        color: "danger",
      });
    }
  };

  return (
    <>
      <GenericCrud<FilaInvitacion>
        apiPath="/api/portal-proveedor/invitaciones"
        queryKey={VINCULOS_QUERY_KEYS.invitaciones}
        searchPlaceholder="Buscar invitación"
        showNewButton={false}
        showEditInPreview={false}
        transformer={aFilas}
        columns={COLUMNAS}
        renderCell={(item, columnKey) => {
          switch (columnKey) {
            case "cliente":
              return (
                <span className="font-semibold text-slate-800">{item.cliente.nombre}</span>
              );
            case "canal":
              return (
                <span className="text-sm text-slate-600">{CANAL_LEGIBLE[item.canal]}</span>
              );
            case "estado":
              return <EstadoInvitacionChip estado={item.estado} />;
            case "vence":
              return (
                <span className="text-sm text-slate-600">{formatearFecha(item.venceEn)}</span>
              );
            case "acciones":
              return (
                <div className="flex flex-wrap gap-2 justify-center">
                  {item.estado === "VIGENTE" && (
                    <Button size="sm" variant="flat" onPress={() => copiar(item)}>
                      Copiar link
                    </Button>
                  )}
                  {item.estado !== "USADA" && (
                    <Button
                      size="sm"
                      variant="flat"
                      isLoading={reenviandoId === item.id}
                      onPress={() => reenviar(item)}
                    >
                      Reenviar
                    </Button>
                  )}
                  {item.estado === "VIGENTE" && (
                    <Button
                      size="sm"
                      variant="flat"
                      color="danger"
                      onPress={() => setPorRevocar(item)}
                    >
                      Revocar
                    </Button>
                  )}
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <ConfirmModal
        isOpen={porRevocar !== null}
        onClose={() => setPorRevocar(null)}
        onConfirm={confirmarRevocar}
        title="Revocar invitación"
        description={
          <>
            El link que le mandaste a <strong>{porRevocar?.cliente.nombre}</strong> deja de
            funcionar.
          </>
        }
        confirmLabel="Revocar"
        variant="danger"
        isLoading={revocar.isPending}
      />
    </>
  );
}
