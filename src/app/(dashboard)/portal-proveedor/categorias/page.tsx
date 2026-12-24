"use client";

import { motion } from "framer-motion";
import { CategoriasRubros } from "@/components/portal-proveedor/categorias/CategoriasRubros";

/** Categorías del Marketplace del proveedor (SPEC-PROV-011): una categoría por rubro. */
export default function CategoriasPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        <CategoriasRubros />
      </motion.div>
    </div>
  );
}
