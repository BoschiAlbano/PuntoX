"use client";

/**
 * Vista previa de la fecha de entrega (SPEC-PROV-007, D9): el proveedor elige una localidad, la
 * forma de entrega y el momento del pedido, y ve qué fecha daría su configuración guardada
 * ("Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12") y qué texto vería
 * la tienda. El cálculo es del servidor (R1): acá solo se muestra.
 */
import { useState } from "react";
import { Input, Radio, RadioGroup } from "@heroui/react";
import { CalendarClock } from "lucide-react";
import { SelectorLocalidad } from "@/components/marketplace/SelectorLocalidad";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { momentoAIso, type FormaEntregaReparto } from "./tipos";
import { useVistaPrevia } from "./useReparto";

export function VistaPreviaReparto() {
  const [localidadId, setLocalidadId] = useState<number | null>(null);
  const [formaEntrega, setFormaEntrega] = useState<FormaEntregaReparto>("REPARTO");
  // "AAAA-MM-DDTHH:mm" en hora Argentina; vacío = ahora
  const [momento, setMomento] = useState("");

  const { data, isFetching, isError, error } = useVistaPrevia({
    formaEntrega,
    localidadId,
    momento: momento ? momentoAIso(momento) : null,
  });
  const faltaLocalidad = formaEntrega === "REPARTO" && localidadId === null;

  return (
    <section
      aria-labelledby="vista-previa-titulo"
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <div>
        <h2 id="vista-previa-titulo" className="text-base font-extrabold text-slate-900">
          Vista previa
        </h2>
        <p className="text-sm text-slate-500">
          Probá qué fecha vería un cliente con tu configuración guardada.
        </p>
      </div>

      <RadioGroup
        label="Forma de entrega"
        orientation="horizontal"
        value={formaEntrega}
        onValueChange={(v) => setFormaEntrega(v === "RETIRO" ? "RETIRO" : "REPARTO")}
      >
        <Radio value="REPARTO">Reparto</Radio>
        <Radio value="RETIRO">Retiro en el local</Radio>
      </RadioGroup>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {formaEntrega === "REPARTO" && (
          <SelectorLocalidad value={localidadId} onChange={setLocalidadId} label="Localidad del cliente" />
        )}
        <Input
          type="datetime-local"
          label="Momento del pedido"
          description="Hora de Argentina. Vacío = ahora."
          value={momento}
          onValueChange={setMomento}
          classNames={inputClassNames}
        />
      </div>

      <div role="status" aria-live="polite" className="min-h-[56px]">
        {faltaLocalidad ? (
          <p className="text-sm text-slate-400">Elegí una localidad para ver la fecha.</p>
        ) : isError ? (
          <p role="alert" className="text-sm font-medium text-rose-600">
            {error instanceof Error ? error.message : "No se pudo calcular la vista previa"}
          </p>
        ) : isFetching && !data ? (
          <p className="text-sm text-slate-400">Calculando…</p>
        ) : data ? (
          <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-slate-800">
            <CalendarClock size={20} className="mt-0.5 shrink-0 text-[#0066FF]" aria-hidden />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-bold">{data.frase}</p>
              {data.texto && (
                <p className="text-xs text-slate-500">
                  La tienda ve en el carrito: <span className="font-medium text-slate-700">{data.texto}</span>
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
