"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import VentasScreen from "@/components/ventas/VentasScreen";
import { motion } from "framer-motion";

/** Lee `?pedido={id}` y `&desde=caja` (POS en modo pedido, SPEC-PROV-006). */
function VentasConPedido() {
  const params = useSearchParams();
  const crudo = params.get("pedido");
  const id = crudo && /^\d{1,15}$/.test(crudo) ? Number(crudo) : null;
  const desde = params.get("desde") === "caja" ? "caja" : "pedido";
  return <VentasScreen pedidoId={id && id > 0 ? id : null} desde={desde} />;
}

export default function VentasPage() {
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.08, ease: "easeOut" }}
        className="flex-1 min-h-0 relative flex flex-col"
      >
        <div className="relative z-10 flex-1 min-h-0 flex flex-col">
          <Suspense fallback={null}>
            <VentasConPedido />
          </Suspense>
        </div>
      </motion.div>
    </div>
  );
}
