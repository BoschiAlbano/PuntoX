"use client";

/**
 * Panel de preventa (SPEC-CALLE-001 D11): tarjetas por preventista, avisos y clientes a mirar.
 * SPEC-CALLE-002 D13 suma lo que pasó en la calle: visitas, motivos, no visitados y el detalle del día.
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, Input } from "@heroui/react";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { formatearFechaCorta } from "@/components/portal-proveedor/reparto/tipos";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { ActividadPreventistas } from "./ActividadPreventistas";
import { EstadoConsulta, SelectorOpcion } from "./Campos";
import { EntregasDelPanel } from "./EntregasDelPanel";
import { PlataEnLaCalle } from "./PlataEnLaCalle";
import { cantidadDeClientes, type PanelPreventa as DatosPanel } from "./tipos";
import { usePanel } from "./usePreventa";
import { VisitasDelDia } from "./VisitasDelDia";

const PERIODOS = [
  { clave: "hoy", texto: "Hoy" },
  { clave: "semana", texto: "Esta semana" },
  { clave: "mes", texto: "Este mes" },
] as const;

/** Hasta cuántos días atrás se puede mirar un día (el mismo tope del servidor). */
const DIAS_ATRAS = 30;

const CARTERA = "/portal-proveedor/preventa/cartera";
const linkCls = "font-semibold text-[#0066FF] hover:underline";

function Dato({ etiqueta, children, alerta }: { etiqueta: string; children: ReactNode; alerta?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{etiqueta}</dt>
      <dd className={`break-words text-sm font-bold ${alerta ? "text-rose-600" : "text-slate-800"}`}>{children}</dd>
    </div>
  );
}

function Avisos({ avisos }: { avisos: DatosPanel["avisos"] }) {
  const items: { clave: string; texto: string; href: string; link?: string }[] = [
    ...(avisos.altasNuevas > 0
      ? [
          {
            clave: "altas",
            texto: `${cantidadDeClientes(avisos.altasNuevas)} de la calle sin revisar`,
            href: "/portal-proveedor/preventa/clientes-nuevos",
            link: "Revisar",
          },
        ]
      : []),
    ...(avisos.sinPreventista > 0
      ? [
          {
            clave: "sin",
            texto: `${cantidadDeClientes(avisos.sinPreventista)} de la cartera sin preventista`,
            href: `${CARTERA}?sinAsignar=true`,
          },
        ]
      : []),
    ...avisos.yaNoSonPreventistas.map((p) => ({
      clave: String(p.id),
      texto: `${cantidadDeClientes(p.clientes)} con ${p.nombre}, que ya no es preventista`,
      href: `${CARTERA}?preventistaId=${p.id}`,
    })),
    ...(avisos.sinCartera > 0
      ? [
          {
            clave: "fuera",
            texto: `${cantidadDeClientes(avisos.sinCartera)} todavía fuera de la cartera`,
            href: `${CARTERA}?sinAsignar=true`,
          },
        ]
      : []),
  ];
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      {items.map((i) => (
        <li key={i.clave}>
          {i.texto}.{" "}
          <Link href={i.href} className={linkCls}>
            {i.link ?? "Ver en Cartera"}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Una lista corta de clientes, con el total cuando no entran todos. */
function ListaClientes({
  titulo,
  vacio,
  total,
  filas,
}: {
  titulo: string;
  vacio: string;
  total: number;
  filas: { id: number; nombre: string; preventista: string | null; dato: string; detalle?: string }[];
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="font-bold text-slate-800">
        {titulo} <span className="font-medium text-slate-500">({total})</span>
      </h2>
      {filas.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{vacio}</p>
      ) : (
        <ul className="mt-2 max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {filas.map((f) => (
            <li key={f.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="break-words font-semibold text-slate-700">{f.nombre}</p>
                <p className="text-xs text-slate-500">{f.preventista ?? "Sin preventista"}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-bold text-slate-800">{f.dato}</p>
                {f.detalle && <p className="text-xs text-slate-500">{f.detalle}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {total > filas.length && (
        <p className="mt-2 text-xs text-slate-500">Se muestran los primeros {filas.length}.</p>
      )}
    </section>
  );
}

function PrimerosPasos() {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="font-bold text-slate-800">Para empezar</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>
          Asignale el rol Preventista a un empleado, en{" "}
          <Link href="/empleados" className={linkCls}>
            Empleados
          </Link>
          .
        </li>
        <li>
          Creá una{" "}
          <Link href="/portal-proveedor/preventa/zonas" className={linkCls}>
            zona de venta
          </Link>{" "}
          con sus días de visita.
        </li>
        <li>
          En la{" "}
          <Link href={CARTERA} className={linkCls}>
            Cartera
          </Link>
          , elegí los clientes y asignales la zona.
        </li>
      </ol>
    </div>
  );
}

export function PanelPreventa() {
  const moneda = useCurrency();
  const [periodo, setPeriodo] = useState<string>("semana");
  const [preventistaId, setPreventistaId] = useState<number | null>(null);
  const [hoy] = useState(() => fechaArgentina(new Date()));
  const [fecha, setFecha] = useState(hoy);
  const unDia = periodo === "hoy";
  // Un campo de fecha se puede dejar vacío o con un día fuera del rango mientras se escribe
  const desde = sumarDias(hoy, -DIAS_ATRAS);
  const diaElegido = fecha >= desde && fecha <= hoy ? fecha : hoy;
  const consulta = usePanel(
    periodo,
    preventistaId,
    unDia && diaElegido !== hoy ? diaElegido : undefined,
  );
  const panel = consulta.data;
  const plata = (n: number) => formatCurrency(n, moneda);
  const actividad = panel && panel.actividad.preventistas.length > 0 && (
    <ActividadPreventistas
      actividad={panel.actividad}
      periodo={PERIODOS.find((p) => p.clave === panel.periodo)?.texto ?? ""}
      hoy={panel.fecha}
    />
  );

  return (
    <EstadoConsulta consulta={consulta}>
      {panel && (
        <div className="flex flex-col gap-4">
          {panel.preventistas.length === 0 && <PrimerosPasos />}
          <Avisos avisos={panel.avisos} />
          {(panel.preventistas.length > 0 || panel.calle.length > 0 || actividad) && (
              <div role="group" aria-label="Período" className="flex flex-wrap items-center gap-2">
                {PERIODOS.map((p) => (
                  <Button
                    key={p.clave}
                    size="sm"
                    variant={periodo === p.clave ? "solid" : "bordered"}
                    color={periodo === p.clave ? "primary" : "default"}
                    aria-pressed={periodo === p.clave}
                    onPress={() => setPeriodo(p.clave)}
                  >
                    {p.texto}
                  </Button>
                ))}
                {unDia && (
                  <Input
                    type="date"
                    size="sm"
                    aria-label="Día"
                    className="w-40"
                    value={fecha}
                    min={desde}
                    max={hoy}
                    onValueChange={setFecha}
                  />
                )}
                {consulta.isFetching && (
                  <span role="status" className="text-xs text-slate-500">
                    Actualizando…
                  </span>
                )}
              </div>
          )}
          <PlataEnLaCalle personas={panel.calle} />
          <EntregasDelPanel cargas={panel.cargas} />
          {/* Un comercio puede tener solo vendedores, sin preventistas (SPEC-CALLE-004) */}
          {panel.preventistas.length === 0 && actividad}
          {panel.preventistas.length > 0 && (
            <>
              <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {panel.preventistas.map((p) => (
                  <li key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="min-w-0 truncate font-bold text-slate-800">{p.nombre}</h2>
                      <Link href={`${CARTERA}?preventistaId=${p.id}`} className={`shrink-0 text-sm ${linkCls}`}>
                        {cantidadDeClientes(p.clientes)}
                      </Link>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <Dato etiqueta="Para visitar hoy">{p.visitasHoy}</Dato>
                      <Dato etiqueta="Vendido a su cartera">{plata(p.vendido)}</Dato>
                      <Dato etiqueta="Pedidos">{p.pedidos}</Dato>
                      <Dato etiqueta="Con deuda vencida" alerta={p.conDeudaVencida > 0}>
                        {cantidadDeClientes(p.conDeudaVencida)}
                      </Dato>
                      <Dato etiqueta="Deuda vencida" alerta={p.deudaVencida > 0}>
                        {plata(p.deudaVencida)}
                      </Dato>
                      <Dato etiqueta="Sin compras en 30 días">{p.sinCompras}</Dato>
                    </dl>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-500">
                &quot;Vendido a su cartera&quot; es todo lo que compraron sus clientes, también en el local,
                menos las devoluciones.
              </p>
              {actividad}
              {unDia ? (
                <VisitasDelDia
                  key={diaElegido}
                  fecha={diaElegido}
                  preventistas={panel.actividad.preventistas}
                />
              ) : (
                <Button
                  size="sm"
                  variant="bordered"
                  className="self-start"
                  onPress={() => {
                    setFecha(hoy);
                    setPeriodo("hoy");
                  }}
                >
                  Ver las visitas de un día
                </Button>
              )}
            </>
          )}
          {panel.preventistas.length > 0 && (
            <>
              <SelectorOpcion
                size="sm"
                label="Clientes de"
                vacio="Toda la cartera"
                opciones={panel.preventistas}
                valor={preventistaId}
                onChange={setPreventistaId}
                className="sm:max-w-64"
              />
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {panel.actividad.noVisitados && (
                  <ListaClientes
                    titulo="No visitados"
                    vacio="Se visitaron todos los clientes de la ruta."
                    total={panel.actividad.noVisitados.total}
                    filas={panel.actividad.noVisitados.data.map((c) => ({ ...c, dato: "Sin visita" }))}
                  />
                )}
                <ListaClientes
                  titulo="Tres visitas seguidas sin pedido"
                  vacio="Ningún cliente tiene tres visitas seguidas sin pedido."
                  total={panel.actividad.sinPedido.total}
                  filas={panel.actividad.sinPedido.data.map((c) => ({
                    ...c,
                    dato: formatearFechaCorta(c.ultimaVisita),
                    detalle: "Última visita",
                  }))}
                />
                <ListaClientes
                  titulo="Con deuda vencida"
                  vacio="Ningún cliente tiene deuda vencida."
                  total={panel.deudaVencida.total}
                  filas={panel.deudaVencida.data.map((c) => ({
                    ...c,
                    dato: plata(c.vencido),
                    detalle: `Hace ${c.diasAtraso} ${c.diasAtraso === 1 ? "día" : "días"}`,
                  }))}
                />
                <ListaClientes
                  titulo="Sin compras en 30 días"
                  vacio="Todos compraron en los últimos 30 días."
                  total={panel.sinCompras.total}
                  filas={panel.sinCompras.data.map((c) => ({
                    ...c,
                    dato: c.ultimaCompra ? formatearFechaCorta(c.ultimaCompra) : "Nunca compró",
                    detalle: c.ultimaCompra ? "Última compra" : undefined,
                  }))}
                />
              </div>
            </>
          )}
        </div>
      )}
    </EstadoConsulta>
  );
}
