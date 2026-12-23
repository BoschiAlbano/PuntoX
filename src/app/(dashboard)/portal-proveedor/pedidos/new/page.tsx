"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { NuevoPedidoInterno } from "@/components/portal-proveedor/pedidos/NuevoPedidoInterno";

/** Pedido interno del proveedor (SPEC-PROV-005, D10, §5.4): para cualquier cliente suyo, use o no PuntoX. */
export default function NuevoPedidoPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Nuevo"
        accentTitle="pedido"
        description="Cargá un pedido de un cliente tuyo. Revisalo antes de guardar: reserva la mercadería."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <NuevoPedidoInterno />
      </motion.div>
    </div>
  );
}
