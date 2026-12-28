"use client";

/** "Invitar a PuntoX" por WhatsApp, email o link (SPEC-PROV-003 D3): ficha del cliente y cartera. */
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from "@heroui/react";
import { ChevronDown, Copy, Mail, MessageCircle } from "lucide-react";
import { useEnviarInvitacion } from "./useEnviarInvitacion";
import type { CanalInvitacion } from "./useVinculos";

export function BotonInvitar({
  clienteId,
  size = "md",
  etiqueta,
}: {
  clienteId: number;
  size?: "sm" | "md";
  /** Nombre accesible cuando hay varios en la pantalla. */
  etiqueta?: string;
}) {
  const { enviar, isPending } = useEnviarInvitacion();
  return (
    <Dropdown placement="bottom-start">
      <DropdownTrigger>
        <Button
          size={size}
          variant="flat"
          className="font-semibold"
          isLoading={isPending}
          aria-label={etiqueta}
          endContent={<ChevronDown size={16} aria-hidden />}
        >
          Invitar a PuntoX
        </Button>
      </DropdownTrigger>
      <DropdownMenu
        aria-label="Cómo invitar a la tienda"
        onAction={(key) => void enviar(clienteId, String(key) as CanalInvitacion)}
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
  );
}
