import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";
import { ZonasVentaCRUD } from "@/components/portal-proveedor/preventa/ZonasVentaCRUD";

/** Zonas de venta (SPEC-CALLE-001). */
export default function ZonasVentaPage() {
  return (
    <PaginaPreventa titulo="Zonas de venta" descripcion="Por dónde pasa cada preventista y qué días.">
      <ZonasVentaCRUD />
    </PaginaPreventa>
  );
}
