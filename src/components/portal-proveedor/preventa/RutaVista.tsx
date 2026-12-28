"use client";

/**
 * Ruta del día de un preventista (SPEC-CALLE-001 D8, D10, C2): la lista en orden, que se cambia
 * con subir y bajar, y el mapa. El orden es uno solo por cliente: si se lo visita otro día,
 * también cambia ahí, y se avisa.
 */
import { useEffect, useRef, useState } from "react";
import { Button, Input, addToast } from "@heroui/react";
import { ArrowDown, ArrowUp, ExternalLink } from "lucide-react";
import { Mapa } from "@/components/mapa/Mapa";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { BOTON_PRINCIPAL, EstadoConsulta, MensajeError, SelectorOpcion, mensajeDe } from "./Campos";
import {
  cantidadDeClientes,
  textoDias,
  textoFrecuencia,
  type ClienteDeLaRuta,
  type RutaDelDia,
} from "./tipos";
import { useGuardarOrden, usePermisoPreventa, usePreventistas, useRuta } from "./usePreventa";

function Ruta({ ruta, onRecargar }: { ruta: RutaDelDia; onRecargar: () => Promise<unknown> }) {
  const { puedeEscribir } = usePermisoPreventa();
  const guardar = useGuardarOrden();
  const [clientes, setClientes] = useState(ruta.clientes);
  const [error, setError] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const lista = useRef<HTMLOListElement>(null);
  const foco = useRef<string | null>(null);

  // Mover un renglón puede hacerle perder el foco al botón: se lo devuelve, para seguir con el teclado
  useEffect(() => {
    if (!foco.current) return;
    const [id, sentido] = foco.current.split(":");
    const fila = lista.current?.querySelector(`[data-cliente="${id}"]`);
    const boton = fila?.querySelector<HTMLButtonElement>(`[data-sentido="${sentido}"]:not([disabled])`);
    (boton ?? fila?.querySelector<HTMLButtonElement>("[data-sentido]:not([disabled])"))?.focus();
    foco.current = null;
  }, [clientes]);

  const mover = (desde: number, paso: -1 | 1) => {
    const hasta = desde + paso;
    const cliente = clientes[desde];
    const nueva = [...clientes];
    [nueva[desde], nueva[hasta]] = [nueva[hasta], nueva[desde]];
    foco.current = `${cliente.id}:${paso === -1 ? "subir" : "bajar"}`;
    setClientes(nueva);
    setAnuncio(`${cliente.nombre}, lugar ${hasta + 1} de ${nueva.length}`);
  };

  const cambio = clientes.some((c, i) => c.id !== ruta.clientes[i].id);
  const conOtrosDias = clientes.filter(
    (c, i) => c.otrosDias.length > 0 && c.id !== ruta.clientes[i].id,
  );
  const conUbicacion = clientes.flatMap((c, i) =>
    c.latitud !== null && c.longitud !== null
      ? [{ id: c.id, latitud: c.latitud, longitud: c.longitud, etiqueta: `${i + 1}. ${c.nombre}`, numero: i + 1 }]
      : [],
  );

  const enviar = async () => {
    setError(null);
    try {
      await guardar.mutateAsync({
        preventistaId: ruta.preventista.id,
        fecha: ruta.fecha,
        ids: clientes.map((c) => c.id),
      });
      addToast({ title: "Orden guardado", description: ruta.preventista.nombre, color: "success" });
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar el orden"));
    }
  };

  if (clientes.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
        {ruta.preventista.nombre} no tiene clientes para visitar ese día.
        {ruta.clientesEnCartera > 0 && ` Tiene ${cantidadDeClientes(ruta.clientesEnCartera)} en su cartera.`}
      </p>
    );
  }

  const detalle = (c: ClienteDeLaRuta) =>
    [
      c.frecuenciaSemanas > 1 && textoFrecuencia(c.frecuenciaSemanas),
      c.otrosDias.length > 0 && `También ${textoDias(c.otrosDias)}`,
      c.horarioAtencion,
      c.observaciones,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section aria-label="Clientes de la ruta" className="flex min-w-0 flex-col gap-3">
        <p className="text-sm font-semibold text-slate-700">{cantidadDeClientes(clientes.length)} para visitar</p>
        <p className="sr-only" aria-live="polite">
          {anuncio}
        </p>
        <ol ref={lista} className="flex flex-col divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {clientes.map((c, i) => (
            <li key={c.id} data-cliente={c.id} className="flex items-center gap-3 p-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#0050cb] text-xs font-bold text-white">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-slate-800">{c.nombre}</p>
                <p className="text-xs text-slate-500">
                  {c.direccion}, {c.localidad.nombre}
                </p>
                {detalle(c) && <p className="break-words text-xs text-slate-500">{detalle(c)}</p>}
              </div>
              <a
                href={c.linkMaps}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 p-2 text-slate-500 hover:text-[#0066FF]"
                aria-label={`Abrir ${c.nombre} en Google Maps`}
              >
                <ExternalLink size={16} aria-hidden />
              </a>
              {puedeEscribir && (
                <div className="flex shrink-0 gap-1">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="flat"
                    data-sentido="subir"
                    aria-label={`Subir ${c.nombre}`}
                    isDisabled={i === 0 || guardar.isPending}
                    onPress={() => mover(i, -1)}
                  >
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="flat"
                    data-sentido="bajar"
                    aria-label={`Bajar ${c.nombre}`}
                    isDisabled={i === clientes.length - 1 || guardar.isPending}
                    onPress={() => mover(i, 1)}
                  >
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {conOtrosDias.length > 0 && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            El lugar de cada cliente es el mismo todos los días. También cambia en sus otras visitas:{" "}
            {conOtrosDias
              .slice(0, 3)
              .map((c) => `${c.nombre} (${textoDias(c.otrosDias)})`)
              .join(", ")}
            {conOtrosDias.length > 3 && ` y ${conOtrosDias.length - 3} más`}.
          </p>
        )}
        {error && (
          <div className="flex flex-col items-start gap-2">
            <MensajeError>{error}</MensajeError>
            <Button size="sm" variant="flat" onPress={() => void onRecargar().then(() => setError(null))}>
              Volver a cargar la ruta
            </Button>
          </div>
        )}
        {cambio && (
          <div className="sticky bottom-2 flex justify-end gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-md">
            <Button
              variant="flat"
              isDisabled={guardar.isPending}
              onPress={() => {
                setClientes(ruta.clientes);
                setError(null);
              }}
            >
              Deshacer
            </Button>
            <Button className={BOTON_PRINCIPAL} onPress={enviar} isLoading={guardar.isPending}>
              Guardar orden
            </Button>
          </div>
        )}
      </section>

      <section aria-label="Mapa de la ruta" className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4">
        {ruta.sinUbicacion > 0 && (
          <p className="text-sm text-amber-700">
            {cantidadDeClientes(ruta.sinUbicacion)} sin ubicación: no {ruta.sinUbicacion === 1 ? "sale" : "salen"} en
            el mapa. Se carga desde Cartera.
          </p>
        )}
        {conUbicacion.length > 0 && (
          <Mapa etiqueta={`Ruta de ${ruta.preventista.nombre}`} puntos={conUbicacion} className="h-80 lg:h-[28rem]" />
        )}
      </section>
    </div>
  );
}

export function RutaVista() {
  const preventistas = usePreventistas();
  const opciones = preventistas.data?.data ?? [];
  const [elegido, setElegido] = useState<number | null>(null);
  const [fecha, setFecha] = useState(() => fechaArgentina(new Date()));
  const preventistaId = elegido ?? opciones[0]?.id ?? null;
  const ruta = useRuta(preventistaId, fecha);

  return (
    <EstadoConsulta consulta={preventistas}>
      {opciones.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Todavía no hay preventistas. Asignale el rol Preventista a un empleado para armar su ruta.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-2 sm:flex">
            <SelectorOpcion
              label="Preventista"
              vacio="Elegí un preventista"
              opciones={opciones}
              valor={preventistaId}
              onChange={(id) => id && setElegido(id)}
              className="sm:max-w-64"
            />
            <Input
              type="date"
              label="Día"
              value={fecha}
              onValueChange={setFecha}
              className="sm:max-w-48"
            />
          </div>
          <EstadoConsulta consulta={ruta}>
            {/* La lista se rearma solo si la ruta cambió: volver a esta pestaña la relee, y eso no
                puede borrar un orden sin guardar */}
            {ruta.data && <Ruta key={JSON.stringify(ruta.data)} ruta={ruta.data} onRecargar={ruta.refetch} />}
          </EstadoConsulta>
        </div>
      )}
    </EstadoConsulta>
  );
}
