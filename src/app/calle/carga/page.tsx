import { MiCarga } from "@/components/calle/MiCarga";
import { SoloPreventista } from "@/components/calle/SoloPreventista";

/** Lo que llevo para entregar en el momento (SPEC-CALLE-002 D16). */
export default function MiCargaPage() {
  return (
    <SoloPreventista>
      <MiCarga />
    </SoloPreventista>
  );
}
