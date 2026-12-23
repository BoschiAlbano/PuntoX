"use client";

import { motion } from "framer-motion";
import { TransferenciasLista } from "@/components/sucursales/transferencias/TransferenciasLista";

/** Transferencias de stock entre sucursales (SPEC-STOCK-001). */
export default function TransferenciasPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <TransferenciasLista />
      </motion.div>
    </div>
  );
}
