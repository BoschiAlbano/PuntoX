"use client";

/**
 * Pantalla "Entregas" del proveedor (SPEC-PROV-008, D1, D2, D18, §5.4): "Para entregar" (con
 * "Armar carga"), "Para retirar" (con "Entregar en el local") y "Cargas".
 */
import { ClipboardList, Store, Truck } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import { CargasLista } from "./CargasLista";
import { ParaEntregarTabla } from "./ParaEntregarTabla";

export function EntregasTabs() {
  const tabs: CrudTabItem[] = [
    {
      key: "para-entregar",
      title: "Para entregar",
      icon: <Truck size={18} aria-hidden />,
      headerTitle: "Pedidos para entregar",
      headerDescription:
        "Pedidos facturados que esperan salir. Elegí los de una zona y un día y armá la carga para el reparto.",
      headerIcon: <Truck size={22} aria-hidden />,
      children: <ParaEntregarTabla modo="REPARTO" />,
    },
    {
      key: "para-retirar",
      title: "Para retirar",
      icon: <Store size={18} aria-hidden />,
      headerTitle: "Pedidos para retirar",
      headerDescription: "Pedidos que el cliente pasa a buscar por el depósito. Registrá la entrega y el cobro en el local.",
      headerIcon: <Store size={22} aria-hidden />,
      children: <ParaEntregarTabla modo="RETIRO" />,
    },
    {
      key: "cargas",
      title: "Cargas",
      icon: <ClipboardList size={18} aria-hidden />,
      headerTitle: "Cargas",
      headerDescription: "Las hojas de carga: armadas, en curso y cerradas. Entrá a una para imprimirla o cerrar sus paradas.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <CargasLista />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Entregas" />;
}
