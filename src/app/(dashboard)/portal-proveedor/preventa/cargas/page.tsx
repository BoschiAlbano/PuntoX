import { CargasPreventistas } from "@/components/portal-proveedor/preventa/CargasPreventistas";
import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";

/** Cargas de los preventistas (SPEC-CALLE-002 D16, D17). */
export default function CargasPreventistasPage() {
  return (
    <PaginaPreventa
      titulo="Cargas"
      descripcion="La mercadería que lleva cada uno para entregar en el momento o vender, y lo que vuelve."
    >
      <CargasPreventistas />
    </PaginaPreventa>
  );
}
