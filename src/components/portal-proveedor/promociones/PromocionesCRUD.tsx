"use client";

/**
 * Listado de promociones del proveedor (SPEC-PROV-013, D10 y D13): estado, vigencia, resultados y las
 * acciones que corresponden a cada una. Sin `comunicados:set`, solo lectura.
 */
import { useState, type ReactNode } from "react";
import { Button, Chip, Select, SelectItem, addToast } from "@heroui/react";
import { usePermisoComunicados } from "@/components/portal-proveedor/comunicados/useComunicados";
import { plural } from "@/components/portal-proveedor/comunicados/tipos";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import GenericCrud from "@/components/shared/GenericCrud";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { TEXTOS_ACCION, accionesDe, descripcionAccion, sePuedeEditar, type Accion } from "./acciones";
import { PromocionModal } from "./PromocionModal";
import {
  TEXTO_ESTADO,
  formatearNumero,
  textoAudiencia,
  textoAviso,
  textoRebaja,
  textoVigencia,
  type EstadoPromocion,
  type Promocion,
} from "./tipos";
import {
  PROMOCIONES_QUERY_KEY,
  URL_PROMOCIONES,
  ejecutarAccion,
  useRefrescarPromociones,
} from "./usePromociones";

/** Pocas columnas a propósito: las acciones tienen que verse sin desplazar la tabla en 1280 px. */
const COLUMNAS = [
  { uid: "nombre", name: "PROMOCIÓN" },
  { uid: "estado", name: "ESTADO" },
  { uid: "audiencia", name: "PARA QUIÉN" },
  { uid: "resultados", name: "RESULTADOS" },
  { uid: "acciones", name: "ACCIONES" },
];

const COLOR_ESTADO = {
  PROGRAMADA: "primary",
  VIGENTE: "success",
  AGOTADA: "danger",
  PAUSADA: "warning",
  TERMINADA: "default",
} as const satisfies Record<EstadoPromocion, string>;

const ESTADOS = Object.keys(TEXTO_ESTADO) as EstadoPromocion[];

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{etiqueta}</dt>
      <dd className="break-words text-sm font-semibold text-slate-800">{children}</dd>
    </div>
  );
}

/** Todo lo de una promoción, para mirar. */
function Detalle({ p, hoy, currency }: { p: Promocion; hoy: string; currency: string }) {
  const { unidades, pedidos, importeDescontado, unidadesUsadas } = p.resultados;
  const aviso = textoAviso(p.aviso, hoy);
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Dato etiqueta="Descuento">{textoRebaja(p)}</Dato>
        <Dato etiqueta="Estado">{TEXTO_ESTADO[p.estado]}</Dato>
        <Dato etiqueta="Vigencia">{textoVigencia(p, hoy)}</Dato>
        <Dato etiqueta="Para quién">{textoAudiencia(p)}</Dato>
        <Dato etiqueta="Tope por pedido">
          {p.topePorPedido === null ? "Sin tope" : formatearNumero(p.topePorPedido)}
        </Dato>
        <Dato etiqueta="Tope total">{p.topeTotal === null ? "Sin tope" : formatearNumero(p.topeTotal)}</Dato>
      </dl>
      {aviso && <p className="text-sm text-slate-600">{aviso}</p>}
      <section aria-label="Resultados" className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <dl className="grid grid-cols-2 gap-3">
          <Dato etiqueta="Unidades vendidas">{formatearNumero(unidades)}</Dato>
          <Dato etiqueta="Pedidos">{pedidos}</Dato>
          <Dato etiqueta="Importe descontado">{formatCurrency(importeDescontado, currency)}</Dato>
          <Dato etiqueta="Usadas del tope">
            {formatearNumero(unidadesUsadas)}
            {p.topeTotal !== null && ` de ${formatearNumero(p.topeTotal)}`}
          </Dato>
        </dl>
        <p className="mt-2 text-xs text-slate-500">Lo vendido y lo descontado salen de los pedidos facturados.</p>
      </section>
      <section aria-label="Artículos">
        <p className="mb-1 text-sm font-semibold text-slate-700">
          {plural(p.articulos.length, "artículo", "artículos")}
        </p>
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto text-sm text-slate-700">
          {p.articulos.map((a) => (
            <li key={a.id} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 break-words">{a.descripcion}</span>
              {a.precioEspecial !== null && (
                <strong className="shrink-0">{formatCurrency(a.precioEspecial, currency)}</strong>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function PromocionesCRUD() {
  const { puedeEscribir } = usePermisoComunicados();
  const refrescar = useRefrescarPromociones();
  const currency = useCurrency();
  const hoy = fechaArgentina(new Date());
  const [estado, setEstado] = useState<EstadoPromocion | null>(null);
  /** `"nueva"`, el id que se edita o `null` (cerrado). */
  const [abierta, setAbierta] = useState<"nueva" | number | null>(null);
  const [pedida, setPedida] = useState<{ accion: Accion; promocion: Promocion } | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    if (!pedida || enCurso) return;
    const { accion, promocion } = pedida;
    setEnCurso(true);
    setError(null);
    try {
      const aviso = await ejecutarAccion(promocion.Id, accion);
      addToast({
        title: TEXTOS_ACCION[accion].listo,
        description: aviso?.problema ?? textoAviso(aviso, hoy) ?? undefined,
        color: aviso?.problema ? "warning" : "success",
      });
      setPedida(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción");
    } finally {
      setEnCurso(false);
      refrescar();
    }
  };

  const boton = (texto: string, p: Promocion, onPress: () => void, peligro = false) => (
    <Button
      key={texto}
      size="sm"
      variant="flat"
      color={peligro ? "danger" : "default"}
      onPress={onPress}
      aria-label={`${texto}: ${p.nombre}`}
    >
      {texto}
    </Button>
  );

  return (
    <>
      <GenericCrud<Promocion>
        apiPath={URL_PROMOCIONES}
        queryKey={PROMOCIONES_QUERY_KEY}
        searchPlaceholder="Buscar por nombre"
        columns={COLUMNAS}
        defaultVisibleUidsMobile={["nombre", "acciones"]}
        showNewButton={puedeEscribir}
        newButtonText="Nueva promoción"
        onNewClick={() => setAbierta("nueva")}
        showEditInPreview={false}
        getApiExtraParams={() => (estado ? { estado } : ({} as Record<string, string>))}
        toolbarExtraContent={
          <Select
            aria-label="Filtrar por estado"
            placeholder="Todos los estados"
            size="sm"
            variant="bordered"
            className="w-44"
            selectedKeys={estado ? [estado] : []}
            onSelectionChange={(keys) => setEstado(([...keys][0] as EstadoPromocion | undefined) ?? null)}
          >
            {ESTADOS.map((e) => (
              <SelectItem key={e}>{TEXTO_ESTADO[e]}</SelectItem>
            ))}
          </Select>
        }
        getRowPreviewTitle={(p) => p.nombre}
        renderRowPreview={(p) => <Detalle p={p} hoy={hoy} currency={currency} />}
        renderCell={(p, columna, { onPreview }) => {
          switch (columna) {
            case "nombre":
              return (
                <div className="flex min-w-[140px] flex-col max-sm:max-w-[150px] max-sm:whitespace-normal">
                  <span className="break-words font-semibold text-slate-800">{p.nombre}</span>
                  <span className="text-[11px] text-slate-500">{textoRebaja(p)}</span>
                  {/* En celular no hay columna Estado: no entraría junto con las acciones */}
                  <span className="text-[11px] text-slate-500 sm:hidden">
                    {`${TEXTO_ESTADO[p.estado]} · ${textoVigencia(p, hoy)}`}
                  </span>
                </div>
              );
            case "estado":
              return (
                <div className="flex flex-col items-center gap-1">
                  <Chip size="sm" variant="flat" color={COLOR_ESTADO[p.estado]}>
                    {TEXTO_ESTADO[p.estado]}
                  </Chip>
                  <span className="text-[11px] text-slate-500">{textoVigencia(p, hoy)}</span>
                </div>
              );
            case "audiencia":
              return (
                <div className="flex flex-col text-sm text-slate-600">
                  <span>{textoAudiencia(p)}</span>
                  <span className="text-[11px] text-slate-500">
                    {plural(p.articulos.length, "artículo", "artículos")}
                  </span>
                </div>
              );
            case "resultados": {
              const { unidades, pedidos, importeDescontado, unidadesUsadas } = p.resultados;
              return (
                <div className="flex min-w-[150px] flex-col text-sm text-slate-600">
                  <span>
                    {plural(pedidos, "pedido", "pedidos")} · {formatearNumero(unidades)} u.
                  </span>
                  <span>{formatCurrency(importeDescontado, currency)} de descuento</span>
                  {p.topeTotal !== null && (
                    <span className="text-[11px] text-slate-500">
                      Tope: {formatearNumero(unidadesUsadas)} de {formatearNumero(p.topeTotal)}
                    </span>
                  )}
                </div>
              );
            }
            case "acciones":
              return (
                <div className="flex flex-wrap justify-center gap-2">
                  {boton("Ver", p, () => onPreview?.(p))}
                  {puedeEscribir && sePuedeEditar(p) && boton("Editar", p, () => setAbierta(p.Id))}
                  {puedeEscribir &&
                    accionesDe(p, hoy).map((accion) =>
                      boton(
                        TEXTOS_ACCION[accion].fila,
                        p,
                        () => {
                          setError(null);
                          setPedida({ accion, promocion: p });
                        },
                        accion === "BORRAR",
                      ),
                    )}
                </div>
              );
            default:
              return null;
          }
        }}
      />

      <PromocionModal
        isOpen={abierta !== null}
        promocionId={typeof abierta === "number" ? abierta : null}
        onClose={() => setAbierta(null)}
      />

      <ConfirmarAccionModal
        isOpen={pedida !== null}
        titulo={pedida ? TEXTOS_ACCION[pedida.accion].titulo : ""}
        descripcion={pedida ? descripcionAccion(pedida.accion, pedida.promocion) : ""}
        textoConfirmar={pedida ? TEXTOS_ACCION[pedida.accion].boton : ""}
        isLoading={enCurso}
        error={error}
        onConfirmar={confirmar}
        onClose={() => setPedida(null)}
      />
    </>
  );
}
