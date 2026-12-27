"use client";

import { motion } from "framer-motion";
import { ComunicadosTabs } from "@/components/portal-proveedor/comunicados/ComunicadosTabs";

/** Comunicados del proveedor y tiendas que lo siguen (SPEC-PROV-012). */
export default function ComunicadosPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <ComunicadosTabs />
      </motion.div>
    </div>
  );
}
