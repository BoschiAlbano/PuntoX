"use client";

/** Paso 2 de "Vender": qué le deja, de lo que lleva en la carga y con el precio del cliente (SPEC-CALLE-004 D6). */
import { useState } from "react";
import dynamic from "next/dynamic";
import { Button, Input, addToast } from "@heroui/react";
import { ScanBarcode, Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { formatearPesos } from "@/lib/pedidos/numero";
import { textoCantidad } from "@/lib/stock/cantidad";
import type { RenglonVenta } from "@/store/useVentaCalle";
import { textoUnidad } from "./PedidoBuscador";
import { Cantidad } from "./PedidoRenglon";
import { EstadoCalle, TARJETA } from "./Piezas";
import { buscarCodigoDeVenta, useArticulosDeLaCarga, type ArticuloVenta, type Validacion } from "./useVender";

/** El lector pesa: se baja recién al abrir la cámara. */
const CameraScannerModal = dynamic(() => import("@/components/ventas/CameraScannerModal"), { ssr: false });

/** Lo que no controla stock no tiene tope. */
const topeDe = (a: ArticuloVenta) => (a.disponible === null ? undefined : Math.trunc(a.enTuCarga));

function Articulo({
  articulo: a,
  cantidad,
  validado: v,
  onCambiar,
}: {
  articulo: ArticuloVenta;
  cantidad: number;
  validado: Validacion["renglones"][number] | undefined;
  onCambiar: (cantidad: number) => void;
}) {
  const precio = v?.precioUnitario ?? a.tramos[0]?.precioUnitario ?? a.precioLista;
  const promociones = v
    ? v.tramos.filter((t) => t.promocion).map((t) => ({ nombre: t.promocion!, cantidad: t.cantidad }))
    : a.promocion
      ? [{ nombre: a.promocion.nombre, cantidad }]
      : [];
  return (
    <li className={`${TARJETA} flex flex-col gap-2 ${cantidad > 0 ? "border-[#0066FF]" : ""}`}>
      <div>
        <p className="font-semibold wrap-anywhere text-slate-900">{a.descripcion}</p>
        {textoUnidad(a.unidad) && <p className="text-sm text-slate-600">{textoUnidad(a.unidad)}</p>}
        <p className="text-sm text-slate-600">
          {precio !== null && <strong>{formatearPesos(precio)}</strong>}
          {a.disponible !== null && ` · En tu carga: ${textoCantidad(a.enTuCarga)}`}
        </p>
        {promociones.map((p) => (
          <p key={p.nombre} className="text-sm font-semibold text-emerald-700">
            {p.nombre}
            {/* La promoción puede alcanzar para una parte: el resto va a precio de lista */}
            {p.cantidad < cantidad && ` en ${textoCantidad(p.cantidad)}`}
          </p>
        ))}
      </div>
      {a.sePuedeVender ? (
        <div className="flex items-center justify-between gap-2">
          <Cantidad
            descripcion={a.descripcion}
            cantidad={cantidad}
            minimo={0}
            maximo={topeDe(a)}
            onCambiar={onCambiar}
          />
          {v && cantidad > 0 && !v.error && (
            <strong className="text-right wrap-anywhere">{formatearPesos(v.subtotal)}</strong>
          )}
        </div>
      ) : (
        <p className="text-sm text-rose-700">{a.problema}</p>
      )}
      {cantidad > 0 && v?.error && (
        <p role="alert" className="text-sm font-semibold text-rose-700">
          {v.error}
        </p>
      )}
    </li>
  );
}

export function VenderArticulos({
  clienteId,
  renglones,
  validacion,
  onCambiar,
}: {
  clienteId: number;
  renglones: RenglonVenta[];
  validacion: Validacion | undefined;
  onCambiar: (r: RenglonVenta) => void;
}) {
  const [texto, setTexto] = useState("");
  const [camara, setCamara] = useState(false);
  const q = useDebounce(texto.trim(), 350);
  const consulta = useArticulosDeLaCarga(clienteId, q);
  const articulos = consulta.data?.articulos ?? [];
  const cantidadDe = (id: number) => renglones.find((r) => r.articuloId === id)?.cantidad ?? 0;
  const validados = new Map(validacion?.renglones.map((r) => [r.articuloId, r]));
  // Lo elegido que hoy no está en la carga (se vendió o la carga es otra) hay que poder sacarlo
  const perdidos =
    q === "" && consulta.data && !consulta.isPlaceholderData
      ? renglones.filter((r) => !articulos.some((a) => a.id === r.articuloId))
      : [];

  const leer = async (codigo: string) => {
    setCamara(false);
    try {
      const { articulos: encontrados, exactoId } = await buscarCodigoDeVenta(clienteId, codigo);
      const a = encontrados.find((x) => x.id === exactoId);
      if (!a?.sePuedeVender) {
        // Sin coincidencia exacta se muestra lo encontrado
        setTexto(codigo);
        return;
      }
      const cantidad = Math.min(cantidadDe(a.id) + 1, topeDe(a) ?? Infinity);
      onCambiar({ articuloId: a.id, descripcion: a.descripcion, cantidad });
      addToast({ title: `${a.descripcion}: ${cantidad}`, color: "success" });
    } catch (e) {
      addToast({ title: "No se pudo buscar el código", description: (e as Error).message, color: "danger" });
    }
  };

  return (
    <>
      <div className="flex gap-2">
        <Input
          size="lg"
          type="search"
          aria-label="Buscar en tu carga"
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
      {perdidos.length > 0 && (
        <ul className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          {perdidos.map((r) => (
            <li key={r.articuloId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 wrap-anywhere">{r.descripcion} ya no está en tu carga</span>
              <Button size="sm" variant="flat" className="min-h-11" onPress={() => onCambiar({ ...r, cantidad: 0 })}>
                Quitar
              </Button>
            </li>
          ))}
        </ul>
      )}
      <EstadoCalle consulta={consulta}>
        {articulos.length === 0 ? (
          <p className="py-6 text-center text-slate-600">
            {q ? "No llevás ese artículo" : "Ya no te queda mercadería en la carga"}
          </p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Lo que llevás">
            {articulos.map((a) => (
              <Articulo
                key={a.id}
                articulo={a}
                cantidad={cantidadDe(a.id)}
                validado={validados.get(a.id)}
                onCambiar={(cantidad) => onCambiar({ articuloId: a.id, descripcion: a.descripcion, cantidad })}
              />
            ))}
          </ul>
        )}
      </EstadoCalle>
      {camara && <CameraScannerModal isOpen onClose={() => setCamara(false)} onScanSuccess={leer} />}
    </>
  );
}
