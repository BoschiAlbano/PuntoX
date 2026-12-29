"use client";

/** Una parada: cómo llegar, qué se entrega y marcarla (SPEC-CALLE-003 D5, §5.4). */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import {
  textoCobrar,
  textoCobroRegistrado,
  textosPendientes,
  TEXTO_CONDICION_PAGO,
  TEXTO_RESULTADO,
  type ResultadoEntrega,
} from "@/components/portal-proveedor/entregas/tipos";
import { formatearCantidad } from "@/components/portal-proveedor/pedidos/tipos";
import { useMiParada, usePermisoCalle, type Parada as DatosParada } from "./api";
import { COLOR_PARADA } from "./Cargas";
import { CobrarDeuda, recibosDe } from "./CobrarDeuda";
import { CompartirRecibo } from "./CompartirRecibo";
import { FormularioParada } from "./FormularioParada";
import { BOTON, Contacto, Dato, Encabezado, EstadoCalle, LINK_BOTON, Marca, Seccion } from "./Piezas";

const rutaDeLaCarga = (p: DatosParada) => `/calle/cargas?carga=${p.carga.id}`;

function Hecho({ parada, resultado: r }: { parada: DatosParada; resultado: ResultadoEntrega }) {
  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="flex flex-col gap-1 rounded-2xl bg-emerald-50 p-4 text-emerald-900">
        <p className="text-lg font-bold">Parada marcada</p>
        {r.cobro && <p>{textoCobroRegistrado(r.cobro)}</p>}
        {textosPendientes(r.pendientes).map((t) => (
          <p key={t}>{t}</p>
        ))}
        {r.cargaCerrada && <p>Era la última: la carga quedó cerrada.</p>}
      </div>
      {r.cobro && (
        <CompartirRecibo
          ids={recibosDe(r.cobro)}
          cliente={parada.cliente.nombre}
          telefono={parada.telefono}
        />
      )}
      <Link href={rutaDeLaCarga(parada)} className={`${LINK_BOTON} bg-[#0066FF] text-white`}>
        Seguir con la carga
      </Link>
    </div>
  );
}

function Contenido({ parada: p, onHecho }: { parada: DatosParada; onHecho: (r: ResultadoEntrega) => void }) {
  const { puedeRepartir } = usePermisoCalle();
  const [cobrando, setCobrando] = useState(false);
  const pendiente = p.resultado === "PENDIENTE";
  return (
    <>
      <Contacto telefono={p.telefono} linkMaps={p.linkMaps} />
      <Seccion titulo={`Pedido ${p.pedido.numero}`}>
        <p className="text-2xl font-bold text-slate-900">{textoCobrar(p)}</p>
        <dl className="text-sm">
          {p.comprobante && (
            <Dato nombre="Comprobante">{`${p.comprobante.tipo} ${p.comprobante.numero}`}</Dato>
          )}
          <Dato nombre="Paga con">{TEXTO_CONDICION_PAGO[p.condicionPago]}</Dato>
          <Dato nombre="Bultos">{formatearCantidad(p.bultos)}</Dato>
          {p.horarioAtencion && <Dato nombre="Atiende">{p.horarioAtencion}</Dato>}
        </dl>
        {p.notas && <p className="mt-1 text-sm whitespace-pre-line wrap-anywhere text-slate-700">{p.notas}</p>}
        <details className="mt-2">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-slate-800">
            Qué lleva
          </summary>
          <ul className="divide-y divide-slate-100 text-sm text-slate-700">
            {p.renglones.map((r) => (
              <li key={r.detalleId} className="py-1.5 wrap-anywhere">
                {formatearCantidad(r.cantidadFacturada)} × {r.descripcion}
              </li>
            ))}
          </ul>
        </details>
      </Seccion>
      {!pendiente ? (
        <Seccion titulo="Resultado">
          <Marca color={COLOR_PARADA[p.resultado]}>{TEXTO_RESULTADO[p.resultado]}</Marca>
          <p className="mt-2 text-sm text-slate-600">Si hay un error, lo corrige la oficina.</p>
        </Seccion>
      ) : p.carga.estado === "ARMADO" ? (
        <Link href={rutaDeLaCarga(p)} className={`${LINK_BOTON} bg-amber-100 text-amber-900`}>
          Marcá la salida de la carga para poder entregar
        </Link>
      ) : (
        puedeRepartir && <FormularioParada parada={p} onHecho={onHecho} />
      )}
      {puedeRepartir && p.carga.estado !== "ARMADO" && (
        <Button variant="bordered" className={BOTON} onPress={() => setCobrando(true)}>
          Cobrar otra deuda del cliente
        </Button>
      )}
      {cobrando && (
        <CobrarDeuda clienteId={p.cliente.id} telefono={p.telefono} onClose={() => setCobrando(false)} />
      )}
    </>
  );
}

export function Parada({ id }: { id: number }) {
  const consulta = useMiParada(id);
  // Se guarda con sus datos: al marcarla, la consulta se refresca y ya no está pendiente
  const [hecho, setHecho] = useState<{ parada: DatosParada; resultado: ResultadoEntrega } | null>(null);
  const p = consulta.data;
  return (
    <>
      <Encabezado
        titulo={p?.cliente.nombre ?? "Parada"}
        detalle={p && [p.direccion, p.localidad].filter(Boolean).join(", ")}
        volver={{ href: p ? rutaDeLaCarga(p) : "/calle/cargas", etiqueta: "Volver a la carga" }}
      />
      {hecho ? (
        <Hecho {...hecho} />
      ) : (
        <EstadoCalle consulta={consulta}>
          {p && <Contenido parada={p} onHecho={(resultado) => setHecho({ parada: p, resultado })} />}
        </EstadoCalle>
      )}
    </>
  );
}
