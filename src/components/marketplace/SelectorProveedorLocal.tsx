"use client";

/**
 * Elegir el proveedor local de la tienda (SPEC-PROV-003, D7, D13): uno de los
 * sugeridos (mismo CUIT) o "Crear proveedor nuevo con sus datos". Si la API
 * avisó que al proveedor le faltan datos (`faltan`), se piden acá mismo.
 */
import { Input, Radio, RadioGroup, Select, SelectItem } from "@heroui/react";
import {
  useCondicionesIva,
  type ProveedorLocalSugeridoDto,
} from "@/hooks/useMarketplace";
import type { EstadoProveedorLocal } from "./eleccionProveedorLocal";
import { SelectorLocalidad } from "./SelectorLocalidad";
import { formatearCuit } from "./presentacion";

const CREAR = "crear";

interface Props {
  sugeridos: ProveedorLocalSugeridoDto[];
  estado: EstadoProveedorLocal;
  onChange: (estado: EstadoProveedorLocal) => void;
  /** Campos que la API dijo que faltan: `mail`, `localidadId`, `condicionIvaId`. */
  faltan: string[];
  isDisabled?: boolean;
}

export function SelectorProveedorLocal({
  sugeridos,
  estado,
  onChange,
  faltan,
  isDisabled,
}: Props) {
  const pideDatos = estado.modo === "crear" && faltan.length > 0;
  const { data: condiciones = [], isLoading: cargandoCondiciones } = useCondicionesIva(
    pideDatos && faltan.includes("condicionIvaId"),
  );

  const valor = estado.modo === "crear" ? CREAR : String(estado.proveedorId);

  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        label="Tu proveedor en PuntoX"
        description={
          sugeridos.length > 0
            ? "Encontramos proveedores tuyos con el mismo CUIT. Elegí uno para no perder tu historial de compras."
            : "No tenés un proveedor cargado con este CUIT: lo creamos con sus datos."
        }
        value={valor}
        isDisabled={isDisabled}
        onValueChange={(v) =>
          onChange(
            v === CREAR
              ? { ...estado, modo: "crear", proveedorId: null }
              : { ...estado, modo: "existente", proveedorId: Number(v) },
          )
        }
      >
        {sugeridos.map((s) => (
          <Radio
            key={s.id}
            value={String(s.id)}
            description={`CUIT ${formatearCuit(s.cuit)} · ${s.mail}`}
          >
            {s.razonSocial}
          </Radio>
        ))}
        <Radio value={CREAR}>Crear proveedor nuevo con sus datos</Radio>
      </RadioGroup>

      {pideDatos && (
        <div
          role="group"
          aria-label="Datos que faltan del proveedor"
          className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3"
        >
          <p className="text-sm text-amber-800">
            Al proveedor le faltan algunos datos para cargarlo como tu proveedor.
            Completalos acá.
          </p>
          {faltan.includes("mail") && (
            <Input
              type="email"
              label="Mail del proveedor"
              variant="bordered"
              isRequired
              value={estado.mail}
              isDisabled={isDisabled}
              onValueChange={(mail) => onChange({ ...estado, mail })}
            />
          )}
          {faltan.includes("localidadId") && (
            <SelectorLocalidad
              value={estado.localidadId}
              onChange={(localidadId) => onChange({ ...estado, localidadId })}
            />
          )}
          {faltan.includes("condicionIvaId") && (
            <Select
              label="Condición frente al IVA"
              placeholder="Elegí una condición"
              variant="bordered"
              isRequired
              isLoading={cargandoCondiciones}
              isDisabled={isDisabled}
              selectedKeys={
                estado.condicionIvaId !== null ? [String(estado.condicionIvaId)] : []
              }
              onSelectionChange={(claves) => {
                const clave = [...claves][0];
                if (clave !== undefined) {
                  onChange({ ...estado, condicionIvaId: Number(clave) });
                }
              }}
            >
              {condiciones.map((c) => (
                <SelectItem key={String(c.id)} textValue={c.descripcion}>
                  {c.descripcion}
                </SelectItem>
              ))}
            </Select>
          )}
        </div>
      )}
    </div>
  );
}
