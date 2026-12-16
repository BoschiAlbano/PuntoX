"use client";

import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { PedidoDetalle } from "@/components/portal-proveedor/pedidos/PedidoDetalle";

/** Detalle de un pedido del proveedor (SPEC-PROV-005, §5.4). */
export default function PedidoDetallePage() {
  const params = useParams();
  const id = Number(params?.id);

  return (
    <div className="flex flex-col items-stretch min-h-full relative pt-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col"
      >
        {Number.isInteger(id) && id > 0 ? (
          <PedidoDetalle id={id} />
        ) : (
          <p role="alert" className="py-10 text-center text-sm text-red-600">
            El pedido no existe
          </p>
        )}
      </motion.div>
    </div>
  );
}
