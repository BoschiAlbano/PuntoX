import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";
import { RutaVista } from "@/components/portal-proveedor/preventa/RutaVista";

/** Ruta del día (SPEC-CALLE-001). */
export default function RutaPage() {
  return (
    <PaginaPreventa titulo="Ruta del día" descripcion="Los clientes que visita un preventista, en orden.">
      <RutaVista />
    </PaginaPreventa>
  );
}
