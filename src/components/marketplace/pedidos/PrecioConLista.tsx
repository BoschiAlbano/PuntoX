/**
 * Precio que paga la tienda y, si hubo rebaja, el de su lista tachado (SPEC-PROV-013, D7).
 */
import { formatearPesos } from "@/lib/pedidos/numero";
import { PrecioTachado, RotuloPrecioPromo } from "../PrecioPromocion";

interface Props {
  precio: number;
  /** Sin dato (pedidos viejos) o si no es mayor al precio, no se muestra. */
  precioLista?: number | null;
}

export function PrecioConLista({ precio, precioLista }: Props) {
  const rebajado = typeof precioLista === "number" && precioLista > precio;
  if (!rebajado) return <>{formatearPesos(precio)}</>;
  return (
    <>
      <PrecioTachado>{formatearPesos(precioLista)}</PrecioTachado>{" "}
      <span className="relative font-bold text-emerald-700">
        <RotuloPrecioPromo />
        <span>{formatearPesos(precio)}</span>
      </span>
    </>
  );
}
