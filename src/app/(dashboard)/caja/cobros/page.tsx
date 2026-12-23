import { Suspense } from "react";
import { CobrosScreen } from "@/components/cobros/CobrosScreen";

export default function CobrosPage() {
  return (
    <div className="flex flex-col min-h-full relative">
      {/* CobrosScreen lee ?tab= con useSearchParams, que pide un límite de Suspense */}
      <Suspense fallback={null}>
        <CobrosScreen />
      </Suspense>
    </div>
  );
}
