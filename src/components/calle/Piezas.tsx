"use client";

/** Piezas que comparten las pantallas de `/calle`: una columna y botones de 44 px o más. */
import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { ChevronLeft, ChevronRight, LogOut, MapPinned, MessageCircle, Phone } from "lucide-react";
import { useCerrarSesion } from "@/components/auth/useCerrarSesion";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import type { EstadoEnRuta } from "@/lib/calle/ruta";
import { normalizarTelefonoWhatsapp } from "@/lib/utils/whatsapp";
import { ErrorCalle } from "./api";
import { TEXTO_ESTADO } from "./textos";

export const TARJETA = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";
export const BOTON = "min-h-12 w-full text-base font-semibold";
export const PRINCIPAL = `${BOTON} bg-[#0066FF] text-white`;
/** Para un link que se ve como botón. */
export const LINK_BOTON =
  "flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-center text-base font-semibold";

const COLOR_ESTADO: Record<EstadoEnRuta, string> = {
  POR_VISITAR: "bg-slate-100 text-slate-700",
  CON_PEDIDO: "bg-emerald-100 text-emerald-800",
  SIN_PEDIDO: "bg-amber-100 text-amber-900",
  CERRADO: "bg-slate-200 text-slate-800",
  NO_ATENDIO: "bg-slate-200 text-slate-800",
};

export const Marca = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${color}`}>{children}</span>
);

export function Encabezado({
  titulo,
  detalle,
  volver,
}: {
  titulo: string;
  detalle?: ReactNode;
  volver?: { href: string; etiqueta: string };
}) {
  return (
    <header className="flex items-start gap-1">
      {volver && (
        <Link
          href={volver.href}
          aria-label={volver.etiqueta}
          className="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-full text-slate-700"
        >
          <ChevronLeft aria-hidden />
        </Link>
      )}
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className="text-xl font-bold wrap-anywhere text-slate-900">{titulo}</h1>
        {detalle && <div className="text-sm text-slate-600">{detalle}</div>}
      </div>
    </header>
  );
}

/** Cliente en la ruta, fuera de ella o en la búsqueda. */
export function FilaCliente({
  cliente: c,
  orden,
}: {
  cliente: {
    id: number;
    nombre: string;
    direccion: string | null;
    localidad?: string;
    horarioAtencion?: string | null;
    estado: EstadoEnRuta;
    pedidoPrevio?: boolean;
    vencido?: number;
  };
  orden?: number;
}) {
  const lugar = [c.direccion, c.localidad].filter(Boolean).join(", ");
  return (
    <li>
      <Link
        href={`/calle/clientes/${c.id}`}
        className={`${TARJETA} flex items-center gap-3 active:bg-slate-50`}
      >
        {orden !== undefined && (
          <span className="w-6 shrink-0 text-center text-sm font-bold text-slate-500">{orden}</span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold wrap-anywhere text-slate-900">{c.nombre}</span>
          {lugar && <span className="block text-sm wrap-anywhere text-slate-600">{lugar}</span>}
          {c.horarioAtencion && (
            <span className="block text-sm wrap-anywhere text-slate-600">{c.horarioAtencion}</span>
          )}
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            <Marca color={COLOR_ESTADO[c.estado]}>{TEXTO_ESTADO[c.estado]}</Marca>
            {c.pedidoPrevio && <Marca color="bg-blue-100 text-blue-800">Pedido previo</Marca>}
            {!!c.vencido && <Marca color="bg-rose-100 text-rose-800">Deuda vencida</Marca>}
          </span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-slate-400" aria-hidden />
      </Link>
    </li>
  );
}

export function BotonCerrarSesion() {
  const { cerrarSesion, cerrando } = useCerrarSesion();
  return (
    <Button
      variant="bordered"
      className={BOTON}
      isLoading={cerrando}
      onPress={() => void cerrarSesion()}
      startContent={!cerrando && <LogOut size={18} aria-hidden />}
    >
      Cerrar sesión
    </Button>
  );
}

/** Motivos por los que nadie puede trabajar en la calle: reintentar no sirve, hay que pedirlo. */
const FRENOS: Record<string, string> = {
  MODULO_APAGADO: "La pantalla de calle está apagada",
  SIN_ACCESO_DEPOSITO: "Todavía no podés trabajar acá",
};

/** Cargando, error (con lo que se puede hacer) o el contenido. */
export function EstadoCalle({
  consulta,
  children,
}: {
  consulta: { isPending: boolean; error: Error | null; data?: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  // Con datos ya en pantalla, una actualización que falla no los borra
  if (consulta.data !== undefined) return <>{children}</>;
  if (consulta.isPending) {
    return (
      <p role="status" className="py-10 text-center text-slate-600">
        Cargando…
      </p>
    );
  }
  const error = consulta.error;
  const freno = error instanceof ErrorCalle && error.motivo ? FRENOS[error.motivo] : undefined;
  if (freno) {
    return (
      <div className={`${TARJETA} flex flex-col gap-4 text-center`}>
        <h2 className="text-lg font-bold text-slate-900">{freno}</h2>
        <p className="text-slate-700">{error?.message}</p>
        <BotonCerrarSesion />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 py-6">
      <MensajeError>{error?.message}</MensajeError>
      <Button variant="flat" className={BOTON} onPress={() => consulta.refetch()}>
        Reintentar
      </Button>
    </div>
  );
}

export function VerMas({
  consulta,
}: {
  consulta: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  if (!consulta.hasNextPage) return null;
  return (
    <Button
      variant="flat"
      className={BOTON}
      isLoading={consulta.isFetchingNextPage}
      onPress={() => consulta.fetchNextPage()}
    >
      Ver más
    </Button>
  );
}

export const Seccion = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section className={TARJETA} aria-label={titulo}>
    <h2 className="mb-2 font-bold text-slate-900">{titulo}</h2>
    {children}
  </section>
);

export const Dato = ({ nombre, children, clase = "text-slate-900" }: { nombre: string; children: ReactNode; clase?: string }) => (
  <div className="flex justify-between gap-3 py-1">
    <dt className="text-slate-600">{nombre}</dt>
    <dd className={`min-w-0 text-right font-semibold wrap-anywhere ${clase}`}>{children}</dd>
  </div>
);

/** Llamar, WhatsApp y Google Maps: solo lo que se puede usar. */
export function Contacto({ telefono: numero, linkMaps }: { telefono: string | null; linkMaps: string | null }) {
  const telefono = numero?.replace(/[^\d+]/g, "");
  const whatsapp = normalizarTelefonoWhatsapp(numero);
  const clase = `${LINK_BOTON} flex-1 basis-28 bg-slate-100 text-slate-800`;
  if (!telefono && !linkMaps) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {telefono && (
        <a href={`tel:${telefono}`} className={clase}>
          <Phone size={18} aria-hidden /> Llamar
        </a>
      )}
      {whatsapp && (
        <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className={clase}>
          <MessageCircle size={18} aria-hidden /> WhatsApp
        </a>
      )}
      {linkMaps && (
        <a href={linkMaps} target="_blank" rel="noopener noreferrer" className={clase}>
          <MapPinned size={18} aria-hidden /> Google Maps
        </a>
      )}
    </div>
  );
}

/** Elegir una opción con botones grandes. */
export function Opciones<T extends string>({
  titulo,
  opciones,
  textos,
  valor,
  onElegir,
}: {
  titulo: string;
  opciones: readonly T[];
  textos: Record<T, string>;
  valor: T | null;
  onElegir: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={titulo} className="flex flex-col gap-2">
      <p className="font-semibold text-slate-900">{titulo}</p>
      {opciones.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={valor === o}
          onClick={() => onElegir(o)}
          className={`min-h-12 rounded-xl border-2 px-4 text-left text-base font-semibold ${
            valor === o ? "border-[#0066FF] bg-blue-50 text-[#0050cb]" : "border-slate-200 text-slate-800"
          }`}
        >
          {textos[o]}
        </button>
      ))}
    </div>
  );
}
