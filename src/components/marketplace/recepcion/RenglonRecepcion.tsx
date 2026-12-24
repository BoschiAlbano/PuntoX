"use client";

/**
 * Un renglón de la recepción (SPEC-PROV-009, D2): lo facturado y entregado, lo recibido (con motivo si
 * llegó menos), el artículo de la tienda ("Sin asociar" en naranja, buscador y "Crear artículo"), el
 * factor, las unidades que entran, el costo anterior y el nuevo, el precio nuevo por lista con su
 * porcentaje editable (D6) y los avisos de costo y de precio (D17).
 */
import { useState } from "react";
import { Button, Chip, Input } from "@heroui/react";
import { PackagePlus, Repeat2 } from "lucide-react";
import { formatearPesos } from "@/lib/pedidos/numero";
import { BuscadorArticulo } from "./BuscadorArticulo";
import {
  COLOR_SIN_ASOCIAR,
  OPCIONES_MOTIVO,
  textoCantidad,
  textoEntran,
  textoUnidadVenta,
  type CalculoRenglon,
} from "./presentacion";
import type { ArticuloElegido, BorradorRenglon, MotivoRecepcion, RenglonRecepcionDto } from "./tipos";

const TEXTO_ORIGEN: Record<BorradorRenglon["origen"], string | null> = {
  ASOCIACION: "Asociado",
  CODIGO_BARRAS: "Mismo código de barras",
  SIN_ASOCIAR: null,
  ELEGIDO: "Elegido recién",
};

interface Props {
  renglon: RenglonRecepcionDto;
  borrador: BorradorRenglon;
  calculo: CalculoRenglon;
  /** El pedido está en reparto: lo recibido va hasta lo facturado y todavía no hay "entregado". */
  enReparto: boolean;
  /** Se puede editar (el pedido todavía no se recibió). */
  editable: boolean;
  /** El usuario tiene `productos:set`: ve "Crear artículo" (PQ3). */
  puedeCrearArticulo: boolean;
  onCambio: (cambios: Partial<BorradorRenglon>) => void;
  onElegirArticulo: (articulo: ArticuloElegido) => void;
  onCambiarPorcentaje: (listaPrecioId: number, texto: string) => void;
  onCrearArticulo: () => void;
}

const inputPequeno = { inputWrapper: "bg-white border border-slate-200 shadow-none" } as const;

export function RenglonRecepcion({
  renglon,
  borrador,
  calculo,
  enReparto,
  editable,
  puedeCrearArticulo,
  onCambio,
  onElegirArticulo,
  onCambiarPorcentaje,
  onCrearArticulo,
}: Props) {
  const [cambiando, setCambiando] = useState(false);
  const descripcion = renglon.articuloProveedor.descripcion;
  const articulo = borrador.articulo;
  const mostrarBuscador = editable && (articulo === null || cambiando);
  const textoOrigen = TEXTO_ORIGEN[borrador.origen];

  return (
    <>
      <tr
        data-testid={`renglon-${renglon.detalleId}`}
        data-sin-asociar={calculo.sinAsociar ? "true" : "false"}
        className="border-t border-slate-100 align-top"
      >
        {/* Artículo del proveedor */}
        <td className="min-w-[180px] py-3 pr-3">
          <p className="break-words font-bold text-slate-800">{descripcion}</p>
          <p className="text-xs text-slate-400">
            Cód. {renglon.articuloProveedor.codigo} · {textoUnidadVenta(renglon.articuloProveedor.unidadVenta)}
          </p>
          {renglon.articuloProveedor.codigoBarra && (
            <p className="text-xs text-slate-400">{renglon.articuloProveedor.codigoBarra}</p>
          )}
        </td>

        {/* Facturado y entregado */}
        <td className="whitespace-nowrap px-2 py-3 text-sm text-slate-600">
          <p>
            Facturado <strong className="text-slate-800">{textoCantidad(renglon.facturado)}</strong>
          </p>
          <p>
            Entregado{" "}
            <strong className="text-slate-800">
              {renglon.entregado === null ? "—" : textoCantidad(renglon.entregado)}
            </strong>
          </p>
        </td>

        {/* Recibido */}
        <td className="min-w-[120px] px-2 py-3">
          <Input
            size="sm"
            // Texto y no "number": un campo numérico muestra vacío un valor con coma ("0,355")
            type="text"
            inputMode="decimal"
            aria-label={`Recibido de ${descripcion}`}
            value={borrador.recibido}
            onValueChange={(recibido) => onCambio({ recibido })}
            isDisabled={!editable}
            isInvalid={calculo.errorRecibido !== null}
            errorMessage={calculo.errorRecibido ?? undefined}
            description={`Hasta ${textoCantidad(renglon.tope)}${enReparto ? " (lo facturado)" : ""}`}
            classNames={inputPequeno}
          />
        </td>

        {/* Artículo de la tienda y factor */}
        <td className="min-w-[240px] px-2 py-3">
          {articulo ? (
            <div className="mb-2">
              <p className="break-words font-bold text-slate-800">{articulo.descripcion}</p>
              <p className="text-xs text-slate-400">
                Cód. {articulo.codigo}
                {textoOrigen ? ` · ${textoOrigen}` : ""}
              </p>
              {editable && !cambiando && (
                <Button
                  size="sm"
                  variant="light"
                  className="-ml-2 h-7"
                  startContent={<Repeat2 size={13} aria-hidden />}
                  onPress={() => setCambiando(true)}
                  aria-label={`Cambiar el artículo de ${descripcion}`}
                >
                  Cambiar
                </Button>
              )}
            </div>
          ) : (
            <Chip
              size="sm"
              variant="flat"
              data-testid={`sin-asociar-${renglon.detalleId}`}
              className="mb-2 font-bold text-white"
              style={{ backgroundColor: COLOR_SIN_ASOCIAR }}
            >
              Sin asociar
            </Chip>
          )}

          {mostrarBuscador && (
            <div className="mb-2 space-y-2">
              <BuscadorArticulo
                etiqueta={`Buscar artículo para ${descripcion}`}
                onElegir={(a) => {
                  onElegirArticulo(a);
                  setCambiando(false);
                }}
              />
              {puedeCrearArticulo && articulo === null && (
                <Button
                  size="sm"
                  variant="flat"
                  color="primary"
                  startContent={<PackagePlus size={14} aria-hidden />}
                  onPress={onCrearArticulo}
                  aria-label={`Crear artículo para ${descripcion}`}
                >
                  Crear artículo
                </Button>
              )}
              {cambiando && (
                <Button size="sm" variant="light" onPress={() => setCambiando(false)}>
                  Dejar el que estaba
                </Button>
              )}
            </div>
          )}

          <div>
            <Input
              size="sm"
              type="text"
              inputMode="decimal"
              aria-label={`Factor de ${descripcion}`}
              startContent={<span className="text-xs font-bold text-slate-400">Factor</span>}
              value={borrador.factor}
              onValueChange={(factor) => onCambio({ factor })}
              isDisabled={!editable}
              isInvalid={calculo.errorFactor !== null}
              errorMessage={calculo.errorFactor ?? undefined}
              classNames={{ ...inputPequeno, base: "max-w-[170px]" }}
            />
            <p className="mt-1 text-sm font-bold text-[#0066FF]" data-testid={`unidades-${renglon.detalleId}`}>
              {textoEntran(calculo.unidades)}
            </p>
          </div>
        </td>

        {/* Costos y precios */}
        <td className="min-w-[250px] py-3 pl-2 text-sm">
          {articulo ? (
            <>
              <p data-testid={`costo-${renglon.detalleId}`} className="text-slate-600">
                Costo {formatearPesos(articulo.precioCosto)} → <strong className="text-slate-800">{formatearPesos(calculo.costoNuevo)}</strong>
              </p>
              {calculo.avisoCosto && (
                <Chip
                  size="sm"
                  variant="flat"
                  data-testid={`aviso-costo-${renglon.detalleId}`}
                  className={`mt-1 font-bold ${
                    calculo.avisoCosto.tipo === "SUBE" ? "bg-[#FF6100]/15 text-[#a53c00]" : "bg-sky-100 text-sky-800"
                  }`}
                >
                  {calculo.avisoCosto.texto}
                </Chip>
              )}
              {calculo.precios.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {calculo.precios.map((p) => (
                    <li key={p.listaPrecioId} className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-500">{p.lista}</span>
                      <Input
                        size="sm"
                        // Texto y no "number": un campo numérico muestra vacío un valor con coma
                        type="text"
                        inputMode="decimal"
                        aria-label={`Porcentaje de ganancia de ${p.lista} para ${descripcion}`}
                        value={p.porcentajeTexto}
                        onValueChange={(texto) => onCambiarPorcentaje(p.listaPrecioId, texto)}
                        isDisabled={!editable}
                        isInvalid={p.porcentaje === null}
                        endContent={<span className="text-xs text-slate-400">%</span>}
                        classNames={{ ...inputPequeno, base: "w-[90px]" }}
                      />
                      <span className="text-xs text-slate-600">
                        {formatearPesos(p.precioActual)} →{" "}
                        <strong data-testid={`precio-${renglon.detalleId}-${p.listaPrecioId}`} className="text-slate-800">
                          {formatearPesos(p.precioNuevo)}
                        </strong>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">Asociá el artículo para ver el costo y los precios.</p>
          )}
          {renglon.avisoPrecio && (
            <p data-testid={`aviso-precio-${renglon.detalleId}`} className="mt-2 text-xs font-medium text-amber-700">
              {renglon.avisoPrecio.texto}
            </p>
          )}
        </td>
      </tr>

      {calculo.pideMotivo && (
        <tr data-testid={`motivo-${renglon.detalleId}`} className="bg-slate-50/70">
          <td colSpan={5} className="px-3 py-3">
            <div className="flex flex-wrap items-start gap-3">
              <p className="pt-2 text-sm font-bold text-slate-700">
                {textoCantidad(renglon.tope - (calculo.recibido ?? 0))} sin llegar:
              </p>
              <div className="flex flex-col text-xs font-bold text-slate-500">
                <span>Motivo</span>
                <select
                  aria-label={`Motivo de ${descripcion}`}
                  value={borrador.motivo}
                  onChange={(e) => onCambio({ motivo: e.target.value as MotivoRecepcion | "" })}
                  disabled={!editable}
                  className={`mt-1 h-9 rounded-lg border bg-white px-2 text-sm font-normal text-slate-800 ${
                    calculo.falta.motivo ? "border-rose-400" : "border-slate-200"
                  }`}
                >
                  <option value="">Elegí un motivo</option>
                  {OPCIONES_MOTIVO.map((o) => (
                    <option key={o.clave} value={o.clave}>
                      {o.texto}
                    </option>
                  ))}
                </select>
                {calculo.falta.motivo && <span className="mt-1 text-xs font-medium text-rose-600">Elegí el motivo</span>}
              </div>
              <Input
                size="sm"
                aria-label={`Comentario de ${descripcion}`}
                placeholder="Comentario: qué pasó (opcional)"
                maxLength={300}
                value={borrador.comentario}
                onValueChange={(comentario) => onCambio({ comentario })}
                isDisabled={!editable}
                classNames={{ ...inputPequeno, base: "min-w-[220px] flex-1" }}
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
