"use client";

/**
 * Configuración de una publicación (SPEC-PROV-004, D3, D4, §5.4): unidad de venta,
 * unidades por bulto, mínimo, múltiplo, cómo se muestra el stock y visibilidad.
 * La comparten "Publicar artículos", la edición, la acción masiva y la tabla de
 * Artículos. Controlada: el padre guarda los valores y la valida con
 * `erroresConfiguracion` antes de enviar.
 */
import type { Dispatch, SetStateAction } from "react";
import Link from "next/link";
import { RUTA_CATEGORIAS } from "./usePublicaciones";
import { Input, Radio, RadioGroup, Switch, Textarea } from "@heroui/react";
import { DESCRIPCION_LARGA_MAXIMA, CANTIDAD_MAXIMA, NOMBRE_UNIDAD_MAXIMO } from "@/lib/marketplace/publicacion";
import {
  erroresConfiguracion,
  type CampoConfiguracion,
  type ValoresConfiguracion,
} from "./configuracion";
import { inputClassNames } from "./modalEstilos";

interface Props {
  valores: ValoresConfiguracion;
  /** El `setState` del padre: se actualiza con función para no pisar cambios seguidos. */
  onChange: Dispatch<SetStateAction<ValoresConfiguracion>>;
  /** Qué bloques mostrar (por defecto todos menos la descripción larga). */
  campos?: readonly CampoConfiguracion[];
  isDisabled?: boolean;
}

const CAMPOS_POR_DEFECTO: readonly CampoConfiguracion[] = [
  "visibilidad",
  "unidad",
  "cantidades",
  "stock",
];

export function ConfiguracionPublicacionForm({
  valores,
  onChange,
  campos = CAMPOS_POR_DEFECTO,
  isDisabled = false,
}: Props) {
  const errores = erroresConfiguracion(valores, campos);
  const cambiar = (cambios: Partial<ValoresConfiguracion>) =>
    onChange((previos) => ({ ...previos, ...cambios }));
  const mostrar = (campo: CampoConfiguracion) => campos.includes(campo);

  return (
    <div className="flex flex-col gap-5">
      {mostrar("unidad") && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Nombre de la unidad de venta"
            placeholder="Caja"
            description="Cómo la ve la tienda: Caja, Pack, Unidad…"
            value={valores.nombreUnidadVenta}
            onValueChange={(v) => cambiar({ nombreUnidadVenta: v })}
            maxLength={NOMBRE_UNIDAD_MAXIMO + 10}
            isInvalid={!!errores.nombreUnidadVenta}
            errorMessage={errores.nombreUnidadVenta}
            isDisabled={isDisabled}
            classNames={inputClassNames}
          />
          <Input
            type="number"
            label="Unidades por bulto"
            description="Cuántas unidades trae (1 si se vende suelta)"
            min={1}
            max={CANTIDAD_MAXIMA}
            step={1}
            value={valores.unidadesPorBulto}
            onValueChange={(v) => cambiar({ unidadesPorBulto: v })}
            isInvalid={!!errores.unidadesPorBulto}
            errorMessage={errores.unidadesPorBulto}
            isDisabled={isDisabled}
            classNames={inputClassNames}
          />
        </div>
      )}

      {mostrar("cantidades") && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            type="number"
            label="Cantidad mínima"
            description="En unidades de venta (cajas, packs…)"
            min={1}
            max={CANTIDAD_MAXIMA}
            step={1}
            value={valores.cantidadMinima}
            onValueChange={(v) => cambiar({ cantidadMinima: v })}
            isInvalid={!!errores.cantidadMinima}
            errorMessage={errores.cantidadMinima}
            isDisabled={isDisabled}
            classNames={inputClassNames}
          />
          <Input
            type="number"
            label="Múltiplo de venta"
            description="Se pide de a este múltiplo (de a 2, de a 6…)"
            min={1}
            max={CANTIDAD_MAXIMA}
            step={1}
            value={valores.multiploVenta}
            onValueChange={(v) => cambiar({ multiploVenta: v })}
            isInvalid={!!errores.multiploVenta}
            errorMessage={errores.multiploVenta}
            isDisabled={isDisabled}
            classNames={inputClassNames}
          />
        </div>
      )}

      {mostrar("stock") && (
        <>
          <RadioGroup
            label="Cómo ve el stock la tienda"
            orientation="horizontal"
            value={valores.mostrarStock}
            onValueChange={(v) => cambiar({ mostrarStock: v === "EXACTO" ? "EXACTO" : "RANGO" })}
            isDisabled={isDisabled}
          >
            <Radio value="RANGO" description="Disponible, Pocas unidades o Sin stock">
              Aviso
            </Radio>
            <Radio value="EXACTO" description="Por ejemplo, 38 cajas">
              Cantidad exacta
            </Radio>
          </RadioGroup>
          <Switch
            isSelected={valores.permitePedirSinStock}
            onValueChange={(v) => cambiar({ permitePedirSinStock: v })}
            isDisabled={isDisabled}
            size="sm"
          >
            Permitir pedir sin stock
          </Switch>
        </>
      )}

      {mostrar("visibilidad") && (
        <RadioGroup
          label="Visibilidad"
          orientation="horizontal"
          value={valores.visibilidad}
          onValueChange={(v) =>
            cambiar({
              visibilidad: v === "PAUSADA" ? "PAUSADA" : v === "PUBLICA" ? "PUBLICA" : "SOLO_CLIENTES",
            })
          }
          isDisabled={isDisabled}
        >
          <Radio value="PUBLICA" description="Aparece en Explorar proveedores y en el catálogo general, sin precio salvo que tu perfil lo permita">
            Pública (visible para tiendas que exploran)
          </Radio>
          <Radio value="SOLO_CLIENTES" description="La ven tus tiendas vinculadas">
            Para clientes
          </Radio>
          <Radio value="PAUSADA" description="No se muestra y conserva la configuración">
            Pausada
          </Radio>
        </RadioGroup>
      )}
      {mostrar("visibilidad") && valores.visibilidad === "PUBLICA" && (
        <p className="-mt-3 text-xs text-slate-500">
          Para ser pública, el rubro del artículo necesita una categoría.{" "}
          <Link href={RUTA_CATEGORIAS} className="font-semibold text-[#0066FF] underline">
            Completar categorías
          </Link>
        </p>
      )}

      {mostrar("descripcion") && (
        <Textarea
          label="Descripción larga (opcional)"
          description="Si la dejás vacía, se muestra el detalle del artículo"
          value={valores.descripcionLarga}
          onValueChange={(v) => cambiar({ descripcionLarga: v })}
          maxLength={DESCRIPCION_LARGA_MAXIMA}
          minRows={3}
          isInvalid={!!errores.descripcionLarga}
          errorMessage={errores.descripcionLarga}
          isDisabled={isDisabled}
        />
      )}
    </div>
  );
}
