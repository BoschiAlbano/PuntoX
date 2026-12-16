"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import PaginaCarrito from "@/components/marketplace/carrito/PaginaCarrito";

/** Carrito de la tienda (SPEC-PROV-005, D3): un carrito por proveedor, validado en el servidor. */
export default function CarritoPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Mi"
        accentTitle="Carrito"
        description="Revisá lo que vas a pedir a cada proveedor y enviá el pedido."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6"
      >
        <PaginaCarrito />
      </motion.div>
    </div>
  );
}
