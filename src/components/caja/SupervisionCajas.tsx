"use client";

import React from "react";
import { LayoutList, Scale, ShieldCheck } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import MonitorCajas from "@/components/caja/MonitorCajas";
import ConsolidadoCajas from "@/components/caja/ConsolidadoCajas";

/**
 * Supervisión de caja (SPEC-CAJA-002 T13): pestañas "Cajas abiertas" y
 * "Consolidados". Es de sólo lectura: desde acá no se vende, cobra ni gasta; lo único
 * que escribe es el cierre excepcional de una caja ajena, con motivo.
 */
export default function SupervisionCajas() {
  const tabs: CrudTabItem[] = [
    {
      key: "abiertas",
      title: "Cajas abiertas",
      icon: <LayoutList size={18} aria-hidden />,
      headerTitle: "Supervisión de caja",
      headerDescription:
        "Cajas abiertas ahora en tus sucursales. Es una consulta: desde acá no se puede vender, cobrar ni gastar.",
      headerIcon: <ShieldCheck size={22} aria-hidden />,
      children: <MonitorCajas />,
    },
    {
      key: "consolidados",
      title: "Consolidados",
      icon: <Scale size={18} aria-hidden />,
      headerTitle: "Supervisión de caja",
      headerDescription:
        "Totales por sucursal o del comercio: cajas abiertas, flujos del período y arqueos cerrados, siempre por separado.",
      headerIcon: <ShieldCheck size={22} aria-hidden />,
      children: <ConsolidadoCajas />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Supervisión de caja" />;
}
