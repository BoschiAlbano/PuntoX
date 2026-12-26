"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import CatalogoGeneral from "@/components/marketplace/CatalogoGeneral";

/** Catálogo general del Marketplace (SPEC-PROV-011, D12): productos de tus proveedores y del directorio. */
export default function ProductosMarketplacePage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Todos los productos"
        description="Los productos de tus proveedores y de los proveedores del directorio."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6"
      >
        <CatalogoGeneral />
      </motion.div>
    </div>
  );
}
