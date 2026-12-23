"use client";

import Link from "next/link";
import { Button } from "@heroui/react";
import { Link2 } from "lucide-react";
import { motion } from "framer-motion";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { IconoCarrito } from "@/components/marketplace/carrito/IconoCarrito";
import MisPedidos from "@/components/marketplace/pedidos/MisPedidos";

/** "Mis pedidos" de la tienda (SPEC-PROV-005, §5.4): estado, reserva y repetir pedido; acceso a "Artículos asociados" (SPEC-PROV-009, D13). */
export default function MisPedidosPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Mis"
        accentTitle="Pedidos"
        description="Los pedidos que enviaste a tus proveedores y cómo van."
        actions={
          <div className="flex items-center gap-2">
            <Button
              as={Link}
              href="/compras/marketplace/asociaciones"
              size="sm"
              variant="flat"
              startContent={<Link2 size={14} aria-hidden />}
            >
              Artículos asociados
            </Button>
            <IconoCarrito />
          </div>
        }
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col px-4 sm:px-6"
      >
        <MisPedidos />
      </motion.div>
    </div>
  );
}
