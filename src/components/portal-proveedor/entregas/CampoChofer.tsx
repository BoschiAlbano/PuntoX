"use client";

/**
 * Chofer de una carga (SPEC-CALLE-003 PQ6): un repartidor, que la ve en su teléfono, o el nombre de
 * alguien de afuera. Sin repartidores cargados es el campo de texto de siempre.
 */
import { Input, Select, SelectItem } from "@heroui/react";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { useRepartidores } from "./useEntregas";

export interface Chofer {
  empleadoId: number | null;
  /** Nombre de afuera; `null` si no se eligió esa opción. */
  nombre: string | null;
}

export const SIN_CHOFER: Chofer = { empleadoId: null, nombre: null };

/** Lo que se manda: uno de los dos o ninguno. */
export const cuerpoChofer = ({ empleadoId, nombre }: Chofer) =>
  empleadoId !== null
    ? { choferEmpleadoId: empleadoId }
    : nombre?.trim()
      ? { chofer: nombre.trim() }
      : {};

const NINGUNO = "ninguno";
const AFUERA = "afuera";

export function CampoChofer({ valor, onChange }: { valor: Chofer; onChange: (chofer: Chofer) => void }) {
  const { data: repartidores = [] } = useRepartidores();
  const nombre = (label: string) => (
    <Input
      label={label}
      value={valor.nombre ?? ""}
      onValueChange={(texto) => onChange({ empleadoId: null, nombre: texto })}
      maxLength={150}
      classNames={inputClassNames}
    />
  );
  if (repartidores.length === 0 && valor.empleadoId === null) return nombre("Chofer");

  const elegido = repartidores.find((r) => r.empleadoId === valor.empleadoId);
  const opciones = [
    { clave: NINGUNO, texto: "Sin chofer" },
    ...repartidores.map((r) => ({ clave: String(r.empleadoId), texto: r.nombre })),
    // Ya no es repartidor: se ve igual, para no cambiarlo sin querer
    ...(valor.empleadoId !== null && !elegido
      ? [{ clave: String(valor.empleadoId), texto: "El chofer actual" }]
      : []),
    { clave: AFUERA, texto: "Otra persona" },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Select
        label="Chofer"
        items={opciones}
        disallowEmptySelection
        selectedKeys={[
          valor.empleadoId !== null ? String(valor.empleadoId) : valor.nombre !== null ? AFUERA : NINGUNO,
        ]}
        onSelectionChange={(claves) => {
          const clave = String([...claves][0] ?? NINGUNO);
          onChange(
            clave === NINGUNO
              ? SIN_CHOFER
              : clave === AFUERA
                ? { empleadoId: null, nombre: valor.nombre ?? "" }
                : { empleadoId: Number(clave), nombre: null },
          );
        }}
      >
        {(o) => <SelectItem key={o.clave}>{o.texto}</SelectItem>}
      </Select>
      {elegido && !elegido.tieneAccesoDeposito && (
        <p role="note" className="text-sm text-amber-700">
          {elegido.nombre} no tiene acceso a la sucursal del depósito de pedidos: no va a poder entrar a
          Calle. Dáselo en Empleados.
        </p>
      )}
      {valor.nombre !== null && nombre("Nombre del chofer")}
    </div>
  );
}
