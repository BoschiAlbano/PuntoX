"use client";

/** Busca artículos por nombre, código o con la cámara (SPEC-CALLE-002 D7). */
import { useState } from "react";
import dynamic from "next/dynamic";
import { Button, Input, addToast } from "@heroui/react";
import { Check, Plus, ScanBarcode, Search } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import type { RenglonBorrador } from "@/store/useBorradorCalle";
import type { Articulo } from "./api";
import { EstadoCalle, TARJETA } from "./Piezas";
import { buscarCodigo, useBuscarArticulos } from "./usePedidoCalle";

/** El lector pesa: se baja recién al abrir la cámara. */
const CameraScannerModal = dynamic(() => import("@/components/ventas/CameraScannerModal"), { ssr: false });

/** "Pack x 6"; por unidad no hace falta aclararlo. */
export const textoUnidad = (u: Articulo["unidad"]) => (u.unidades > 1 ? `${u.nombre} x ${u.unidades}` : "");

export const aRenglon = (a: Articulo): RenglonBorrador => ({
  articuloId: a.id,
  cantidad: a.cantidad,
  descripcion: a.descripcion,
  unidad: textoUnidad(a.unidad),
  paso: a.multiploVenta,
  minimo: a.cantidadMinima,
});

export function textoDisponible(disponible: number | null): string | null {
  if (disponible === null) return null;
  return disponible > 0 ? `Disponible: ${textoCantidad(disponible)}` : "Sin stock";
}

function Encontrado({
  articulo: a,
  agregado,
  onAgregar,
}: {
  articulo: Articulo;
  agregado: boolean;
  onAgregar: () => void;
}) {
  const moneda = useCurrency();
  const precio = a.tramos[0]?.precioUnitario ?? a.precioLista;
  return (
    <li>
      <button
        type="button"
        disabled={!a.sePuedeVender || agregado}
        onClick={onAgregar}
        aria-label={agregado ? `${a.descripcion}, ya está en el pedido` : `Agregar ${a.descripcion}`}
        className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left enabled:active:bg-slate-100"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold wrap-anywhere text-slate-900">{a.descripcion}</span>
          {textoUnidad(a.unidad) && (
            <span className="block text-sm text-slate-600">{textoUnidad(a.unidad)}</span>
          )}
          <span className="block text-sm text-slate-600">
            {a.sePuedeVender ? (
              <>
                {precio !== null && <strong>{formatCurrency(precio, moneda)}</strong>}
                {a.promocion && <span className="font-semibold text-emerald-700"> · {a.promocion.nombre}</span>}
                {textoDisponible(a.disponible) && ` · ${textoDisponible(a.disponible)}`}
                {a.enTuCarga > 0 && ` · En tu carga: ${textoCantidad(a.enTuCarga)}`}
              </>
            ) : (
              a.problema
            )}
          </span>
        </span>
        {agregado ? (
          <Check className="shrink-0 text-emerald-600" aria-hidden />
        ) : (
          a.sePuedeVender && <Plus className="shrink-0 text-[#0066FF]" aria-hidden />
        )}
      </button>
    </li>
  );
}

export function PedidoBuscador({
  clienteId,
  agregados,
  onAgregar,
}: {
  clienteId: number;
  agregados: ReadonlySet<number>;
  onAgregar: (r: RenglonBorrador) => void;
}) {
  const { texto, setTexto, activa, consulta } = useBuscarArticulos(clienteId);
  const [camara, setCamara] = useState(false);

  const agregar = (a: Articulo) => {
    onAgregar(aRenglon(a));
    addToast({ title: `Agregaste ${a.descripcion}`, color: "success" });
  };

  const leer = async (codigo: string) => {
    setCamara(false);
    try {
      const { articulos, exactoId } = await buscarCodigo(clienteId, codigo);
      const exacto = articulos.find((a) => a.id === exactoId);
      if (exacto?.sePuedeVender) agregar(exacto);
      // Sin coincidencia exacta se muestra lo encontrado, para que elija
      else setTexto(codigo);
    } catch (e) {
      addToast({ title: "No se pudo buscar el código", description: (e as Error).message, color: "danger" });
    }
  };

  return (
    <section className="flex flex-col gap-2" aria-label="Buscar artículos">
      <div className="flex gap-2">
        <Input
          size="lg"
          type="search"
          aria-label="Buscar artículo"
          placeholder="Nombre o código"
          value={texto}
          onValueChange={setTexto}
          isClearable
          maxLength={100}
          startContent={<Search size={18} className="text-slate-500" aria-hidden />}
        />
        <Button
          isIconOnly
          variant="flat"
          aria-label="Leer código con la cámara"
          className="size-12 shrink-0"
          onPress={() => setCamara(true)}
        >
          <ScanBarcode aria-hidden />
        </Button>
      </div>
      {activa && (
        <div className={`${TARJETA} p-2`}>
          <EstadoCalle consulta={consulta}>
            {consulta.data?.articulos.length === 0 ? (
              <p className="py-4 text-center text-slate-600">No encontramos ese artículo</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {consulta.data?.articulos.map((a) => (
                  <Encontrado
                    key={a.id}
                    articulo={a}
                    agregado={agregados.has(a.id)}
                    onAgregar={() => agregar(a)}
                  />
                ))}
              </ul>
            )}
          </EstadoCalle>
        </div>
      )}
      {camara && <CameraScannerModal isOpen onClose={() => setCamara(false)} onScanSuccess={leer} />}
    </section>
  );
}
