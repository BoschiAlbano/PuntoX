"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import PublicacionesCRUD from "@/components/portal-proveedor/publicaciones/PublicacionesCRUD";

/** Publicaciones del proveedor (SPEC-PROV-004, §5.4): los artículos que ofrece a sus tiendas vinculadas. */
export default function PublicacionesPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Publicaciones"
        accentTitle="para clientes"
        description="Los artículos que ofrecés a tus tiendas vinculadas: publicá, pausá y cambiá cómo se venden."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <PublicacionesCRUD />
      </motion.div>
    </div>
  );
}
