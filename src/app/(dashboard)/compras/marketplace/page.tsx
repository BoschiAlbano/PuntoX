"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import InicioMarketplace from "@/components/marketplace/InicioMarketplace";

/** Marketplace de una tienda (SPEC-PROV-004, D10; SPEC-PROV-011, D13): inicio con el catálogo de sus proveedores. */
export default function MarketplacePage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Marketplace"
        description="Los artículos de tus proveedores en PuntoX, con tus precios."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6"
      >
        <InicioMarketplace />
      </motion.div>
    </div>
  );
}
