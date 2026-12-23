"use client";

/**
 * Filtros del catálogo de la tienda: proveedor, marca y rubro (SPEC-PROV-004, D10, D17).
 * Un proveedor que no puede mostrar su catálogo figura deshabilitado.
 */
import { Select, SelectItem } from "@heroui/react";
import type { FiltrosCatalogoDto } from "@/hooks/useMarketplace";

/** Valores elegidos; `undefined` es "Todos". */
export interface SeleccionFiltros {
  proveedorId?: number;
  marcaId?: number;
  rubroId?: number;
}

interface Props {
  opciones: FiltrosCatalogoDto | undefined;
  seleccion: SeleccionFiltros;
  onChange: (cambio: Partial<SeleccionFiltros>) => void;
  /** Oculta el filtro de proveedor (página de un proveedor). */
  ocultarProveedor?: boolean;
}

const TODOS = "todos";

const estiloSelect = {
  trigger: "bg-white border border-slate-200 shadow-none h-10 min-h-10",
  label: "text-xs font-bold text-slate-500",
};

const aNumero = (claves: unknown): number | undefined => {
  const clave = String([...(claves as Set<string>)][0] ?? TODOS);
  return clave === TODOS ? undefined : Number(clave);
};

export function CatalogoFiltros({ opciones, seleccion, onChange, ocultarProveedor }: Props) {
  const proveedores = opciones?.proveedores ?? [];
  const noDisponibles = proveedores.filter((p) => !p.disponible).map((p) => String(p.id));

  return (
    <div className="flex flex-col gap-3">
      {!ocultarProveedor && (
        <Select
          label="Proveedor"
          labelPlacement="outside"
          placeholder="Todos"
          size="sm"
          selectedKeys={[seleccion.proveedorId ? String(seleccion.proveedorId) : TODOS]}
          disabledKeys={noDisponibles}
          disallowEmptySelection
          onSelectionChange={(claves) => onChange({ proveedorId: aNumero(claves) })}
          classNames={estiloSelect}
        >
          {[
            <SelectItem key={TODOS}>Todos los proveedores</SelectItem>,
            ...proveedores.map((p) => (
              <SelectItem key={String(p.id)}>
                {p.disponible ? p.nombre : `${p.nombre} (no disponible por ahora)`}
              </SelectItem>
            )),
          ]}
        </Select>
      )}

      <Select
        label="Marca"
        labelPlacement="outside"
        placeholder="Todas"
        size="sm"
        selectedKeys={[seleccion.marcaId ? String(seleccion.marcaId) : TODOS]}
        disallowEmptySelection
        onSelectionChange={(claves) => onChange({ marcaId: aNumero(claves) })}
        classNames={estiloSelect}
      >
        {[
          <SelectItem key={TODOS}>Todas las marcas</SelectItem>,
          ...(opciones?.marcas ?? []).map((m) => (
            <SelectItem key={String(m.id)}>{m.nombre}</SelectItem>
          )),
        ]}
      </Select>

      <Select
        label="Rubro"
        labelPlacement="outside"
        placeholder="Todos"
        size="sm"
        selectedKeys={[seleccion.rubroId ? String(seleccion.rubroId) : TODOS]}
        disallowEmptySelection
        onSelectionChange={(claves) => onChange({ rubroId: aNumero(claves) })}
        classNames={estiloSelect}
      >
        {[
          <SelectItem key={TODOS}>Todos los rubros</SelectItem>,
          ...(opciones?.rubros ?? []).map((r) => (
            <SelectItem key={String(r.id)}>{r.nombre}</SelectItem>
          )),
        ]}
      </Select>
    </div>
  );
}
