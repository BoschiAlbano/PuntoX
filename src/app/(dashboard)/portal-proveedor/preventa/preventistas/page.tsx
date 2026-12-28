import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";
import { PreventistasLista } from "@/components/portal-proveedor/preventa/PreventistasLista";

/** Preventistas (SPEC-CALLE-001). */
export default function PreventistasPage() {
  return (
    <PaginaPreventa titulo="Preventistas" descripcion="Quiénes salen a la calle.">
      <PreventistasLista />
    </PaginaPreventa>
  );
}
