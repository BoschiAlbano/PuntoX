"use client";

import { motion } from "framer-motion";
import { EntregasTabs } from "@/components/portal-proveedor/entregas/EntregasTabs";

/** Entregas del proveedor (SPEC-PROV-008): para entregar, para retirar y cargas. */
export default function EntregasPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <EntregasTabs />
      </motion.div>
    </div>
  );
}
