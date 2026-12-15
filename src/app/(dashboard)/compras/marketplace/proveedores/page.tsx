"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import MisProveedores from "@/components/marketplace/MisProveedores";

/** "Mis proveedores" de una tienda (SPEC-PROV-003, §5.4): vínculos, búsqueda por CUIT y solicitudes. */
export default function MisProveedoresPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Mis"
        accentTitle="Proveedores"
        description="Los proveedores de PuntoX a los que les comprás, y las solicitudes que enviaste."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <MisProveedores />
      </motion.div>
    </div>
  );
}
