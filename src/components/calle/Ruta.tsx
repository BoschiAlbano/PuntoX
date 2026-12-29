"use client";

/** La ruta de hoy con su avance (SPEC-CALLE-002 D2). */
import { Progress } from "@heroui/react";
import { useRutaDeHoy, type Ruta as DatosRuta } from "./api";
import { BuscadorClientes } from "./BuscadorClientes";
import { Encabezado, EstadoCalle, FilaCliente, TARJETA } from "./Piezas";

const FECHA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

function SinClientesHoy({ enCartera }: { enCartera: number }) {
  return (
    <div className={`${TARJETA} text-center`}>
      <h2 className="font-bold text-slate-900">Hoy no tenés clientes en la ruta</h2>
      <p className="mt-1 text-slate-600">
        {enCartera === 0
          ? "Todavía no te asignaron clientes. Pedíselo a la administración."
          : "Ninguno de tus clientes tiene visita para hoy. Si pasás por alguno, buscalo abajo."}
      </p>
    </div>
  );
}

function Contenido({ ruta }: { ruta: DatosRuta }) {
  return (
    <>
      {ruta.total === 0 ? (
        <SinClientesHoy enCartera={ruta.clientesEnCartera} />
      ) : (
        <>
          <section className={TARJETA} aria-label="Avance">
            <p className="text-2xl font-bold text-slate-900">
              {ruta.visitados} de {ruta.total}
            </p>
            <p className="mb-2 text-sm text-slate-600">
              {ruta.visitados === ruta.total ? "¡Ruta completa!" : "clientes visitados"}
            </p>
            <Progress
              aria-label="Avance de la ruta"
              value={ruta.visitados}
              maxValue={ruta.total}
              classNames={{ indicator: "bg-[#0066FF]" }}
            />
          </section>
          <ol className="flex flex-col gap-2" aria-label="Clientes de hoy">
            {ruta.clientes.map((c, i) => (
              <FilaCliente key={c.id} cliente={c} orden={i + 1} />
            ))}
          </ol>
        </>
      )}
      {ruta.clientesEnCartera > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="fuera-de-ruta">
          <h2 id="fuera-de-ruta" className="text-lg font-bold text-slate-900">
            Fuera de ruta
          </h2>
          {ruta.fueraDeRuta.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Visitados fuera de ruta">
              {ruta.fueraDeRuta.map((c) => (
                <FilaCliente key={c.id} cliente={c} />
              ))}
            </ul>
          )}
          <BuscadorClientes etiqueta="Buscar otro cliente" soloAlBuscar />
        </section>
      )}
    </>
  );
}

export function Ruta() {
  const consulta = useRutaDeHoy();
  const ruta = consulta.data;
  return (
    <>
      <Encabezado
        titulo="Mi ruta"
        detalle={
          ruta && (
            <span className="first-letter:uppercase inline-block">
              {FECHA.format(new Date(`${ruta.fecha}T00:00:00Z`))}
            </span>
          )
        }
      />
      <EstadoCalle consulta={consulta}>{ruta && <Contenido ruta={ruta} />}</EstadoCalle>
    </>
  );
}
