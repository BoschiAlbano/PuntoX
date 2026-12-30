"use client";

/** Ficha del cliente (SPEC-CALLE-002 D4): datos, cuenta, historial, promociones y acciones. */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { formatearFecha, formatearFechaHora } from "@/components/marketplace/presentacion";
import { TEXTO_CONDICION_PAGO } from "@/components/portal-proveedor/pedidos/tipos";
import { BotonInvitar } from "@/components/portal-proveedor/vinculos/BotonInvitar";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { useFicha, usePermisoCalle, type Ficha as DatosFicha } from "./api";
import { CobrarDeuda } from "./CobrarDeuda";
import { GuardarUbicacion } from "./GuardarUbicacion";
import { PapelesEntregados } from "./PedidoTomado";
import { BOTON, Contacto, Dato, Encabezado, EstadoCalle, LINK_BOTON, Seccion, TARJETA } from "./Piezas";
import { RegistrarVisita } from "./RegistrarVisita";
import { TEXTO_ESTADO, TEXTO_MOTIVO } from "./textos";

function Cuenta({ cuenta }: { cuenta: DatosFicha["cuenta"] }) {
  const moneda = useCurrency();
  return (
    <Seccion titulo="Cuenta">
      {cuenta.vencido > 0 && (
        <p className="mb-2 rounded-xl bg-rose-50 p-3 font-bold text-rose-700">
          Debe {formatCurrency(cuenta.vencido, moneda)} vencidos
          {cuenta.diasAtraso > 0 && ` hace ${cuenta.diasAtraso} ${cuenta.diasAtraso === 1 ? "día" : "días"}`}
        </p>
      )}
      <dl>
        <Dato nombre={cuenta.saldo < 0 ? "Saldo a favor" : "Saldo"}>
          {formatCurrency(Math.abs(cuenta.saldo), moneda)}
        </Dato>
        {cuenta.creditoDisponible !== null && (
          <Dato nombre="Crédito disponible" clase={cuenta.creditoDisponible > 0 ? undefined : "text-rose-700"}>
            {formatCurrency(Math.max(cuenta.creditoDisponible, 0), moneda)}
          </Dato>
        )}
        {cuenta.condicionesPago.length > 0 && (
          <Dato nombre="Paga con">
            {cuenta.condicionesPago.map((c) => TEXTO_CONDICION_PAGO[c]).join(", ")}
          </Dato>
        )}
      </dl>
    </Seccion>
  );
}

function PedidosPrevios({ ficha }: { ficha: DatosFicha }) {
  const moneda = useCurrency();
  const { puedeEscribir } = usePermisoCalle();
  return ficha.pedidosPrevios.map((p) => (
    <section key={p.id} className="rounded-2xl border border-blue-200 bg-blue-50 p-4" aria-label={`Pedido ${p.numeroTexto}`}>
      <p className="font-bold text-blue-900">Ya pidió por el Marketplace</p>
      <p className="mb-3 text-sm text-blue-900">
        {p.numeroTexto} · {formatearFecha(p.fecha)} · {p.estadoTexto} · {formatCurrency(p.total, moneda)}
      </p>
      {puedeEscribir && (
        <Link
          href={`/calle/clientes/${ficha.id}/pedido?agregar=${p.id}`}
          className={`${LINK_BOTON} border-2 border-[#0066FF] bg-white text-[#0066FF]`}
        >
          Agregar a este pedido
        </Link>
      )}
    </section>
  ));
}

/** Lo que hay que traerle impreso (SPEC-CALLE-002 D15). */
function Papeles({ ficha }: { ficha: DatosFicha }) {
  const { puedeEscribir } = usePermisoCalle();
  return ficha.papeles.map((p) => (
    <section
      key={p.pedidoId}
      className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"
      aria-label={`Papeles del pedido ${p.numeroTexto}`}
    >
      <p className="wrap-anywhere text-amber-900">
        <strong>Llevar en papel:</strong>{" "}
        {[p.remitoNumero !== null && `remito N.º ${p.remitoNumero}`, p.factura].filter(Boolean).join(" y ")}
        <span className="block text-sm">
          Pedido {p.numeroTexto}
          {!p.factura && " · la factura todavía no está"}
        </span>
      </p>
      {puedeEscribir && (
        <>
          <Link href={`/calle/pedidos/${p.pedidoId}`} className={`${LINK_BOTON} bg-white text-slate-800`}>
            Ver para imprimir o compartir
          </Link>
          <PapelesEntregados pedidoId={p.pedidoId} />
        </>
      )}
    </section>
  ));
}

function Contenido({ ficha }: { ficha: DatosFicha }) {
  const moneda = useCurrency();
  const { puedeEscribir, puedeInvitar } = usePermisoCalle();
  const [registrando, setRegistrando] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const ultimo = ficha.ultimoPedido;
  return (
    <>
      <Contacto telefono={ficha.telefono} linkMaps={ficha.linkMaps} />
      {(ficha.horarioAtencion || ficha.observaciones) && (
        <div className={`${TARJETA} text-sm wrap-anywhere text-slate-700`}>
          {ficha.horarioAtencion && <p>Atiende: {ficha.horarioAtencion}</p>}
          {ficha.observaciones && <p className="whitespace-pre-line">{ficha.observaciones}</p>}
        </div>
      )}
      <Papeles ficha={ficha} />
      <PedidosPrevios ficha={ficha} />
      {ficha.motivoSinPedido && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{ficha.motivoSinPedido}</p>
      )}
      {puedeEscribir && (
        <div className="flex flex-col gap-2">
          {!ficha.motivoSinPedido && (
            <Link href={`/calle/clientes/${ficha.id}/pedido`} className={`${LINK_BOTON} bg-[#0066FF] text-white`}>
              Tomar pedido
            </Link>
          )}
          <Button variant="bordered" className={BOTON} onPress={() => setRegistrando(true)}>
            {ficha.visitaDeHoy
              ? `Visita de hoy: ${TEXTO_ESTADO[ficha.visitaDeHoy.resultado].toLowerCase()}`
              : "Registrar visita"}
          </Button>
          {ficha.puedeCobrar && (
            <Button variant="bordered" className={BOTON} onPress={() => setCobrando(true)}>
              Cobrar
            </Button>
          )}
        </div>
      )}
      <Cuenta cuenta={ficha.cuenta} />
      {ficha.promociones.length > 0 && (
        <Seccion titulo="Promociones para este cliente">
          <ul className="flex flex-col gap-3">
            {ficha.promociones.map((p) => (
              <li key={p.id} className="text-sm wrap-anywhere text-slate-700">
                <p className="font-semibold text-slate-900">
                  {p.nombre}
                  {p.porcentaje !== null && ` · ${p.porcentaje.toLocaleString("es-AR")}% de descuento`}
                </p>
                <p>
                  {p.articulos
                    .map((a) =>
                      a.precioEspecial === null
                        ? a.descripcion
                        : `${a.descripcion} a ${formatCurrency(a.precioEspecial, moneda)}`,
                    )
                    .join(", ")}
                  {p.otrosArticulos > 0 && ` y ${p.otrosArticulos} más`}
                </p>
              </li>
            ))}
          </ul>
        </Seccion>
      )}
      <Seccion titulo="Último pedido">
        {ultimo ? (
          <Link href={`/calle/pedidos/${ultimo.id}`} className="block min-h-11 text-sm text-slate-700">
            {ultimo.numeroTexto} · {formatearFecha(ultimo.fecha)} · {ultimo.estadoTexto} ·{" "}
            <strong>{formatCurrency(ultimo.total, moneda)}</strong>
            <span className="block font-semibold text-[#0066FF]">Ver el pedido</span>
          </Link>
        ) : (
          <p className="text-sm text-slate-600">Todavía no hizo pedidos</p>
        )}
      </Seccion>
      <Seccion titulo="Últimas visitas">
        {ficha.visitas.length === 0 ? (
          <p className="text-sm text-slate-600">Todavía no tiene visitas</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {ficha.visitas.map((v) => (
              <li key={v.id} className="text-sm wrap-anywhere text-slate-700">
                <p>
                  {formatearFechaHora(v.fechaHora)} · <strong>{TEXTO_ESTADO[v.resultado]}</strong>
                  {v.motivo && `: ${TEXTO_MOTIVO[v.motivo].toLowerCase()}`}
                </p>
                <p className="text-slate-600">
                  {v.preventista}
                  {v.notas && ` — ${v.notas}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Seccion>
      {puedeEscribir && <GuardarUbicacion ficha={ficha} />}
      {puedeInvitar && !ficha.vinculo && (
        <div className="[&_button]:min-h-12 [&_button]:w-full [&_button]:text-base">
          <BotonInvitar clienteId={ficha.id} />
        </div>
      )}
      {registrando && <RegistrarVisita ficha={ficha} onClose={() => setRegistrando(false)} />}
      {cobrando && (
        <CobrarDeuda clienteId={ficha.id} telefono={ficha.telefono} onClose={() => setCobrando(false)} />
      )}
    </>
  );
}

export function Ficha({ id }: { id: number }) {
  const consulta = useFicha(id);
  const ficha = consulta.data;
  return (
    <>
      <Encabezado
        titulo={ficha?.nombre ?? "Cliente"}
        detalle={ficha && [ficha.direccion, ficha.localidad].filter(Boolean).join(", ")}
        volver={{ href: "/calle", etiqueta: "Volver a la ruta" }}
      />
      <EstadoCalle consulta={consulta}>{ficha && <Contenido ficha={ficha} />}</EstadoCalle>
    </>
  );
}
