"use client";

import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PerfilComercialForm } from "@/components/portal-proveedor/PerfilComercialForm";

/** Perfil comercial del proveedor (SPEC-PROV-002, D9): solo para administradores de un proveedor. */
export default function PerfilComercialPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Perfil"
        accentTitle="Comercial"
        description="Cómo te ven las tiendas y desde qué depósito preparás sus pedidos."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <PerfilComercialForm />
      </motion.div>
    </div>
  );
}
