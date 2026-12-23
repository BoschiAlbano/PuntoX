"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import ArticulosAsociados from "@/components/marketplace/asociaciones/ArticulosAsociados";

/** "Artículos asociados" de la tienda (SPEC-PROV-009, D13): con qué artículo tuyo entra cada artículo del proveedor. */
export default function ArticulosAsociadosPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Artículos"
        accentTitle="Asociados"
        description="Con qué artículo tuyo entra cada artículo de tus proveedores, y cuántas unidades trae."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <ArticulosAsociados />
      </motion.div>
    </div>
  );
}
