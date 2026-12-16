"use client";

import { motion } from "framer-motion";
import { PedidosBandeja } from "@/components/portal-proveedor/pedidos/PedidosBandeja";

/** Bandeja de pedidos del proveedor (SPEC-PROV-005, §5.4): en revisión, pendientes, rechazados y cancelados. */
export default function PedidosPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <PedidosBandeja />
      </motion.div>
    </div>
  );
}
