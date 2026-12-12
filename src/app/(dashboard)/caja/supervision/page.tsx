"use client";

import SupervisionCajas from "@/components/caja/SupervisionCajas";
import { motion } from "framer-motion";

export default function SupervisionCajaPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 bg-white p-2 sm:p-4 relative flex flex-col"
      >
        <div className="relative z-10 flex-1 flex flex-col">
          <SupervisionCajas />
        </div>
      </motion.div>
    </div>
  );
}
