import { Suspense } from "react";
import ComprobantesPantalla from "@/components/comprobantes/ComprobantesPantalla";

/** Ventas › Comprobantes (SPEC-FISC-004). Los filtros viven en la dirección. */
export default function ComprobantesPage() {
  return (
    <Suspense fallback={null}>
      <ComprobantesPantalla />
    </Suspense>
  );
}
