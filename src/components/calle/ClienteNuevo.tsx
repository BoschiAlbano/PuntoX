"use client";

/**
 * Alta rápida de un cliente en la calle (SPEC-CALLE-004 D5, R8). Si ya existe ofrece usar ese, y si
 * hay uno parecido pregunta antes de cargarlo.
 */
import { useState } from "react";
import { Button, Input, Select, SelectItem } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { BuscadorAsync } from "@/components/portal-proveedor/pedidos/BuscadorAsync";
import type { ClienteParaVender } from "@/lib/calle/autoventa";
import { ErrorCalle, pedirCalle } from "./api";
import { PieEnvio } from "./PieEnvio";
import { BOTON, TARJETA } from "./Piezas";
import { useEnvio } from "./useEnvio";

interface Localidad {
  Id: number;
  Descripcion: string;
  Departamento?: { Descripcion: string; Provincia?: { Descripcion: string } };
}

const leer = async <T,>(url: string): Promise<T[]> => {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error("No se pudo cargar la lista");
  const datos = await res.json();
  return Array.isArray(datos) ? datos : (datos?.data ?? []);
};

const lugarDe = (l: Localidad) =>
  [l.Departamento?.Descripcion, l.Departamento?.Provincia?.Descripcion].filter(Boolean).join(", ");

export function ClienteNuevo({
  onListo,
  onCancelar,
}: {
  onListo: (c: ClienteParaVender) => void;
  onCancelar: () => void;
}) {
  const [datos, setDatos] = useState({ nombre: "", direccion: "", telefono: "", documento: "" });
  const [localidad, setLocalidad] = useState<Localidad | null>(null);
  const [condicion, setCondicion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const campo = (clave: keyof typeof datos) => ({
    size: "lg" as const,
    value: datos[clave],
    onValueChange: (texto: string) => setDatos((antes) => ({ ...antes, [clave]: texto })),
  });

  const condiciones = useQuery({
    queryKey: ["condiciones-iva"],
    queryFn: () => leer<{ id: number; descripcion: string }>("/api/condiciones-iva"),
  });
  // Sin elegir, el servidor usa Consumidor Final: se muestra lo mismo
  const elegida =
    condicion ?? String(condiciones.data?.find((c) => /consumidor final/i.test(c.descripcion))?.id ?? "");

  const envio = useEnvio(
    (cuerpo: object, clave) =>
      pedirCalle<ClienteParaVender>("autoventa/clientes", { metodo: "POST", cuerpo: { ...cuerpo, clave } }),
    onListo,
  );
  const rechazo = envio.error instanceof ErrorCalle ? envio.error : null;
  const parecido = rechazo?.motivo === "PARECIDO";
  const existente =
    parecido || rechazo?.motivo === "YA_EXISTE"
      ? ((rechazo?.detalles?.cliente as ClienteParaVender | null | undefined) ?? null)
      : null;

  const guardar = (confirmarParecido = false) => {
    const documento = datos.documento.replace(/\D/g, "");
    const falta = !datos.nombre.trim()
      ? "Escribí el nombre"
      : !datos.direccion.trim()
        ? "Escribí la dirección"
        : !localidad
          ? "Elegí la localidad"
          : null;
    setError(falta);
    if (falta || !localidad) return;
    envio.enviar({
      nombre: datos.nombre.trim(),
      direccion: datos.direccion.trim(),
      localidadId: Number(localidad.Id),
      ...(datos.telefono.trim() && { telefono: datos.telefono.trim() }),
      ...(documento && { documento }),
      ...(elegida && { condicionIvaId: Number(elegida) }),
      ...(confirmarParecido && { confirmarParecido }),
    });
  };

  return (
    <section className={`${TARJETA} flex flex-col gap-4`} aria-label="Cliente nuevo">
      <fieldset disabled={envio.fijo} className="flex min-w-0 flex-col gap-4">
        <Input label="Nombre del negocio o la persona" autoComplete="off" maxLength={200} {...campo("nombre")} />
        <Input label="Dirección" autoComplete="off" maxLength={400} {...campo("direccion")} />
        {localidad ? (
          <div className="flex items-center gap-3 rounded-xl bg-slate-100 p-3">
            <p className="min-w-0 flex-1 wrap-anywhere">
              <span className="block text-xs text-slate-600">Localidad</span>
              <strong>{localidad.Descripcion}</strong>
              {lugarDe(localidad) && <span className="block text-sm text-slate-600">{lugarDe(localidad)}</span>}
            </p>
            <Button variant="light" className="min-h-11" onPress={() => setLocalidad(null)}>
              Cambiar
            </Button>
          </div>
        ) : (
          <BuscadorAsync<Localidad>
            etiqueta="Localidad"
            placeholder="Escribí la localidad"
            queryKey="calle-localidades"
            buscar={(q) => leer<Localidad>(`/api/localidades?q=${encodeURIComponent(q)}`)}
            idDe={(l) => Number(l.Id)}
            onElegir={setLocalidad}
            renderOpcion={(l) => (
              <span className="block min-h-9">
                <span className="block font-medium text-slate-900">{l.Descripcion}</span>
                <span className="block text-xs text-slate-600">{lugarDe(l)}</span>
              </span>
            )}
          />
        )}
        <Input label="Teléfono (opcional)" type="tel" autoComplete="off" maxLength={25} {...campo("telefono")} />
        <Input
          label="CUIT o DNI (opcional)"
          inputMode="numeric"
          autoComplete="off"
          maxLength={13}
          {...campo("documento")}
        />
        <Select
          label="Condición de IVA"
          size="lg"
          isLoading={condiciones.isLoading}
          selectedKeys={elegida ? [elegida] : []}
          disallowEmptySelection
          onSelectionChange={(claves) => {
            const [clave] = Array.from(claves);
            if (clave !== undefined) setCondicion(String(clave));
          }}
        >
          {(condiciones.data ?? []).map((c) => (
            <SelectItem key={String(c.id)}>{c.descripcion}</SelectItem>
          ))}
        </Select>
      </fieldset>
      <p className="text-sm text-slate-600">
        Hasta que la oficina lo revise, se le vende solo al contado.
      </p>
      <PieEnvio
        envio={envio}
        texto={parecido ? "Es otro: cargarlo igual" : "Guardar y venderle"}
        error={error}
        onEnviar={() => guardar(parecido)}
      />
      {existente && (
        <Button className={`${BOTON} bg-emerald-700 text-white`} onPress={() => onListo(existente)}>
          Venderle a {existente.nombre}
        </Button>
      )}
      {!envio.fijo && (
        <Button variant="flat" className={BOTON} onPress={onCancelar}>
          Volver a buscar
        </Button>
      )}
    </section>
  );
}
