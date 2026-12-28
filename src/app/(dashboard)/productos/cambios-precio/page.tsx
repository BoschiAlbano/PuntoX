"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import CambiosPrecio from "@/components/productos/CambiosPrecio";

/** Cambios de precio programados, aplicados y cancelados (SPEC-PREC-001, D9). */
export default function CambiosPrecioPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Cambios"
        accentTitle="de precio"
        description="Lo que programaste y el historial de las actualizaciones masivas."
      />
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col min-w-0 px-4 sm:px-6"
      >
        <CambiosPrecio />
      </motion.div>
    </div>
  );
}
