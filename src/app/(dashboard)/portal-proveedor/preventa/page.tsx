import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";
import { PanelPreventa } from "@/components/portal-proveedor/preventa/PanelPreventa";

/** Panel de preventa (SPEC-CALLE-001). */
export default function PreventaPage() {
  return (
    <PaginaPreventa titulo="Panel de preventa" descripcion="Cómo viene cada preventista con su cartera.">
      <PanelPreventa />
    </PaginaPreventa>
  );
}
