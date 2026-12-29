import { SoloPreventista } from "@/components/calle/SoloPreventista";
import { Ruta } from "@/components/calle/Ruta";

/** Ruta de hoy del preventista (SPEC-CALLE-002 D2). */
export default function CallePage() {
  return (
    <SoloPreventista>
      <Ruta />
    </SoloPreventista>
  );
}
