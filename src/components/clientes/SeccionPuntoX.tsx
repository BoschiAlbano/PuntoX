"use client";

/**
 * Sección "PuntoX" de la ficha del cliente (SPEC-PROV-003, D3, §5.4). Solo la ven los
 * comercios proveedor y solo al editar un cliente existente.
 *
 * - Con vínculo aprobado, suspendido, bloqueado o pendiente: muestra el estado.
 * - Sin vínculo (o rechazado/cancelado): "Invitar a PuntoX" con WhatsApp, email o copiar
 *   el link. El CUIT que cuenta es el guardado del cliente; si no es válido, avisa
 *   que hay que cargarlo.
 */
import { Button, Card, Chip, CardBody, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from "@heroui/react";
import { ChevronDown, Link2, Mail, MessageCircle, Copy } from "lucide-react";
import { cuitInvitable } from "@/components/portal-proveedor/vinculos/formato";
import { useEnviarInvitacion } from "@/components/portal-proveedor/vinculos/useEnviarInvitacion";
import type { CanalInvitacion } from "@/components/portal-proveedor/vinculos/useVinculos";
import type { Cliente } from "@/lib/validations/cliente.schema";

/** Estados con los que el cliente ya no se puede invitar (D3) o está en trámite. */
const ESTADOS_QUE_MUESTRAN_ESTADO: ReadonlyArray<string> = [
  "PENDIENTE",
  "APROBADO",
  "SUSPENDIDO",
  "BLOQUEADO",
];

const ESTADO_FICHA: Record<string, { texto: string; color: "primary" | "success" | "warning" | "danger" }> = {
  PENDIENTE: { texto: "Pendiente", color: "primary" },
  APROBADO: { texto: "Vinculada", color: "success" },
  SUSPENDIDO: { texto: "Suspendida", color: "warning" },
  BLOQUEADO: { texto: "Bloqueada", color: "danger" },
};

export function SeccionPuntoX({ cliente }: { cliente: Cliente }) {
  const { enviar, isPending } = useEnviarInvitacion();
  const estado = cliente.VinculoPuntoX?.estado;
  const muestraEstado = !!estado && ESTADOS_QUE_MUESTRAN_ESTADO.includes(estado);
  const puedeInvitar = cuitInvitable(cliente.Dni);

  const invitar = (canal: CanalInvitacion) => {
    void enviar(cliente.Id, canal);
  };

  return (
    <Card className="shadow-sm border border-slate-200/60 bg-white" data-testid="seccion-puntox">
      <CardBody className="p-6">
        <h3 className="text-base font-semibold text-slate-800 mb-5 flex items-center gap-2">
          <Link2 size={18} className="text-[#67afc3]" /> PuntoX
        </h3>

        {muestraEstado ? (
          <Chip variant="flat" color={ESTADO_FICHA[estado!].color}>
            Tienda en PuntoX · {ESTADO_FICHA[estado!].texto}
          </Chip>
        ) : !puedeInvitar ? (
          <p className="text-sm text-slate-500">Cargá el CUIT del cliente para invitarlo</p>
        ) : (
          <div className="flex flex-col gap-2 items-start">
            {estado === "CANCELADO" && (
              <p className="text-sm text-slate-500">
                Tienda en PuntoX · Cancelada. Podés invitarla de nuevo.
              </p>
            )}
            <Dropdown placement="bottom-start">
              <DropdownTrigger>
                <Button
                  variant="flat"
                  className="font-semibold"
                  isLoading={isPending}
                  endContent={<ChevronDown size={16} aria-hidden />}
                >
                  Invitar a PuntoX
                </Button>
              </DropdownTrigger>
              <DropdownMenu
                aria-label="Cómo invitar a la tienda"
                onAction={(key) => invitar(String(key) as CanalInvitacion)}
              >
                <DropdownItem key="WHATSAPP" startContent={<MessageCircle size={16} aria-hidden />}>
                  WhatsApp
                </DropdownItem>
                <DropdownItem key="EMAIL" startContent={<Mail size={16} aria-hidden />}>
                  Email
                </DropdownItem>
                <DropdownItem key="LINK" startContent={<Copy size={16} aria-hidden />}>
                  Copiar link
                </DropdownItem>
              </DropdownMenu>
            </Dropdown>
            <p className="text-xs text-slate-400">
              Le mandás un link para que compre por PuntoX. Vence a los 30 días.
            </p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
