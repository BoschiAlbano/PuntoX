"use client";

/**
 * Pantalla "Reparto" del proveedor (SPEC-PROV-007, D9, §5.4): dos pestañas, las zonas de
 * reparto y la configuración (corte, preparación, fuera de zona, fechas sin reparto y vista previa).
 */
import { Settings, Truck } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import { ConfiguracionRepartoTab } from "./ConfiguracionReparto";
import { ZonasCRUD } from "./ZonasCRUD";

export function RepartoTabs() {
  const tabs: CrudTabItem[] = [
    {
      key: "zonas",
      title: "Zonas",
      icon: <Truck size={18} aria-hidden />,
      headerTitle: "Zonas de reparto",
      headerDescription:
        "Agrupá las localidades que repartís y elegí qué días llegás a cada zona. Una localidad está en una sola zona.",
      headerIcon: <Truck size={22} aria-hidden />,
      children: <ZonasCRUD />,
    },
    {
      key: "configuracion",
      title: "Configuración",
      icon: <Settings size={18} aria-hidden />,
      headerTitle: "Configuración del reparto",
      headerDescription:
        "Horario de corte, días de preparación y fechas sin reparto: con esto se calcula la fecha que ven tus clientes.",
      headerIcon: <Settings size={22} aria-hidden />,
      children: <ConfiguracionRepartoTab />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Reparto" />;
}
