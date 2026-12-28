import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";
import { CarteraCRUD } from "@/components/portal-proveedor/preventa/CarteraCRUD";

/** Cartera (SPEC-CALLE-001). */
export default function CarteraPage() {
  return (
    <PaginaPreventa titulo="Cartera" descripcion="Quién visita a cada cliente, qué días y dónde queda.">
      <CarteraCRUD />
    </PaginaPreventa>
  );
}
