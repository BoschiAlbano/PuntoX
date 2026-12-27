"use client";

/** Pantalla "Comunicados" del proveedor (SPEC-PROV-012, §5.4): los comunicados y los seguidores. */
import { Megaphone, Users } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import { ComunicadosTab } from "./ComunicadosTab";
import { SeguidoresTab } from "./SeguidoresTab";

export function ComunicadosTabs() {
  const tabs: CrudTabItem[] = [
    {
      key: "comunicados",
      title: "Comunicados",
      icon: <Megaphone size={18} aria-hidden />,
      headerTitle: "Comunicados",
      headerDescription: "Avisales a las tiendas que te siguen: novedades, promociones o cambios de reparto.",
      headerIcon: <Megaphone size={22} aria-hidden />,
      children: <ComunicadosTab />,
    },
    {
      key: "seguidores",
      title: "Seguidores",
      icon: <Users size={18} aria-hidden />,
      headerTitle: "Seguidores",
      headerDescription: "Las tiendas que reciben tus comunicados. Podés invitarlas a ser tus clientes.",
      headerIcon: <Users size={22} aria-hidden />,
      children: <SeguidoresTab />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Comunicados" />;
}
