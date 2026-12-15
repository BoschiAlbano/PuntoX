"use client";

/**
 * Pantalla "Tiendas vinculadas" del proveedor (SPEC-PROV-003, §5.4): tres pestañas con
 * las solicitudes, las tiendas ya vinculadas y las invitaciones enviadas.
 */
import { Inbox, Link2, Send } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import { InvitacionesTab } from "./InvitacionesTab";
import { SolicitudesTab } from "./SolicitudesTab";
import { TiendasVinculadasTab } from "./TiendasVinculadasTab";

export function VinculosTabs() {
  const tabs: CrudTabItem[] = [
    {
      key: "solicitudes",
      title: "Solicitudes",
      icon: <Inbox size={18} aria-hidden />,
      headerTitle: "Solicitudes de tiendas",
      headerDescription:
        "Tiendas que piden ser tus clientes en PuntoX. Aprobá la solicitud y elegí con qué condiciones compran.",
      headerIcon: <Link2 size={22} aria-hidden />,
      children: <SolicitudesTab />,
    },
    {
      key: "vinculadas",
      title: "Tiendas vinculadas",
      icon: <Link2 size={18} aria-hidden />,
      headerTitle: "Tiendas vinculadas",
      headerDescription:
        "Tus clientes que ya compran por PuntoX. Podés suspender o bloquear un vínculo con motivo, y reactivarlo.",
      headerIcon: <Link2 size={22} aria-hidden />,
      children: <TiendasVinculadasTab />,
    },
    {
      key: "invitaciones",
      title: "Invitaciones",
      icon: <Send size={18} aria-hidden />,
      headerTitle: "Invitaciones a clientes",
      headerDescription:
        "Las invitaciones que mandaste a tus clientes. Duran 30 días y se usan una sola vez.",
      headerIcon: <Link2 size={22} aria-hidden />,
      children: <InvitacionesTab />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Tiendas vinculadas" />;
}
