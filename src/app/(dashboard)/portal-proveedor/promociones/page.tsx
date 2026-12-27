"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PromocionesCRUD } from "@/components/portal-proveedor/promociones/PromocionesCRUD";

/** Promociones del proveedor para sus clientes (SPEC-PROV-013, §5.4). */
export default function PromocionesPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Promociones"
        accentTitle="para clientes"
        description="Descuentos con fecha de inicio y fin: tus clientes los ven en el catálogo y se aplican solos en el carrito."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <PromocionesCRUD />
      </motion.div>
    </div>
  );
}
