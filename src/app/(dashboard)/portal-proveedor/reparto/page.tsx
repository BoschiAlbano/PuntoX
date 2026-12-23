"use client";

import { motion } from "framer-motion";
import { RepartoTabs } from "@/components/portal-proveedor/reparto/RepartoTabs";

/** Reparto del proveedor (SPEC-PROV-007): zonas, configuración y vista previa de la fecha de entrega. */
export default function RepartoPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <RepartoTabs />
      </motion.div>
    </div>
  );
}
