"use client";

/** "Visitas del día" (SPEC-CALLE-002 PQ4): una por una, con su foto y su distancia. */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { TEXTO_ESTADO, TEXTO_MOTIVO } from "@/components/calle/textos";
import { textoDistancia } from "@/lib/calle/distancia";
import { EstadoConsulta, SelectorOpcion, type Opcion } from "./Campos";
import type { VisitaDelDia } from "./tipos";
import { useVisitasDelDia } from "./usePreventa";

const HORA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function Visita({ visita: v }: { visita: VisitaDelDia }) {
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <time dateTime={v.fechaHora} className="w-12 shrink-0 font-semibold text-slate-500">
        {HORA.format(new Date(v.fechaHora))}
      </time>
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-anywhere text-slate-800">{v.cliente.nombre}</p>
        <p className="wrap-anywhere text-slate-600">
          {v.preventista} · {TEXTO_ESTADO[v.resultado]}
          {v.motivo && `: ${TEXTO_MOTIVO[v.motivo].toLowerCase()}`}
          {v.pedido && (
            <>
              {" · "}
              <Link
                href={`/portal-proveedor/pedidos/${v.pedido.id}`}
                className="font-semibold text-[#0066FF] hover:underline"
              >
                {v.pedido.numeroTexto}
              </Link>
            </>
          )}
        </p>
        <p className="text-xs text-slate-500">
          {v.distanciaMetros === null ? (
            "Sin distancia"
          ) : (
            <span className={v.lejos ? "font-semibold text-amber-700" : undefined}>
              A {textoDistancia(v.distanciaMetros)} del cliente
            </span>
          )}
          {v.fueraDeRuta && " · Fuera de ruta"}
        </p>
        {v.notas && <p className="mt-1 wrap-anywhere text-slate-600">{v.notas}</p>}
      </div>
      {v.foto && (
        <a
          href={v.foto}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ver la foto de ${v.cliente.nombre}`}
          className="shrink-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- link privado que vence */}
          <img src={v.foto} alt="" loading="lazy" className="size-16 rounded-xl object-cover" />
        </a>
      )}
    </li>
  );
}

export function VisitasDelDia({ fecha, preventistas }: { fecha: string; preventistas: Opcion[] }) {
  const [preventistaId, setPreventistaId] = useState<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const consulta = useVisitasDelDia(fecha, preventistaId, pagina);
  const datos = consulta.data;
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      aria-labelledby="visitas-del-dia"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="visitas-del-dia" className="font-bold text-slate-800">
          Visitas del día{" "}
          {datos && <span className="font-medium text-slate-500">({datos.pagination.total})</span>}
        </h2>
        <SelectorOpcion
          size="sm"
          label="Visitas de"
          vacio="Todos los preventistas"
          opciones={preventistas}
          valor={preventistaId}
          onChange={(id) => {
            setPreventistaId(id);
            setPagina(1);
          }}
          className="sm:max-w-60"
        />
      </div>
      <EstadoConsulta consulta={consulta}>
        {datos?.data.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No hay visitas registradas ese día.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {datos?.data.map((v) => (
              <Visita key={v.id} visita={v} />
            ))}
          </ul>
        )}
        {datos && datos.pagination.totalPages > 1 && (
          <div className="mt-2 flex items-center justify-center gap-3 text-sm text-slate-600">
            <Button size="sm" variant="flat" isDisabled={pagina === 1} onPress={() => setPagina(pagina - 1)}>
              Anterior
            </Button>
            {pagina} de {datos.pagination.totalPages}
            <Button
              size="sm"
              variant="flat"
              isDisabled={pagina >= datos.pagination.totalPages}
              onPress={() => setPagina(pagina + 1)}
            >
              Siguiente
            </Button>
          </div>
        )}
      </EstadoConsulta>
    </section>
  );
}
