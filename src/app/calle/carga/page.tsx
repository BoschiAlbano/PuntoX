import { MiCarga } from "@/components/calle/MiCarga";
import { SoloPreventista } from "@/components/calle/SoloPreventista";

/** Lo que llevo para entregar en el momento o vender (SPEC-CALLE-002 D16, SPEC-CALLE-004). */
export default function MiCargaPage() {
  return (
    <SoloPreventista tambienVendedor>
      <MiCarga />
    </SoloPreventista>
  );
}
