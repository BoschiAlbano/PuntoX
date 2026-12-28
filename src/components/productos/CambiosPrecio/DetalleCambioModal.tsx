"use client";

/**
 * Detalle de un cambio de precios (SPEC-PREC-001, D9): sus datos y cada artículo con el precio de
 * antes y el de después, en tabla o, en celular, en tarjetas.
 */
import { useState, type ReactNode } from "react";
import {
  Button,
  Chip,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Pagination,
  Spinner,
} from "@heroui/react";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import { modalClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import { formatearFecha } from "@/components/portal-proveedor/vinculos/formato";
import { useCurrency } from "@/hooks/useCurrency";
import { modalMotionProps } from "@/lib/motionConfig";
import type { CambioDelHistorial, RenglonDelHistorial } from "@/lib/precios/cambios";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { EstadoChip } from "./EstadoChip";
import { TEXTO_INCOMPLETO, textoRegla, textoResultadoRenglon, textoResultados } from "./textos";
import { useDetalleCambio, type FiltroResultado } from "./useCambiosPrecio";

const FILTROS: { clave: FiltroResultado | null; texto: string }[] = [
  { clave: null, texto: "Todos" },
  { clave: "HABIA_CAMBIADO", texto: "Había cambiado" },
  { clave: "OMITIDO", texto: "Omitidos" },
];

const COLOR_RESULTADO = {
  APLICADO: "success",
  HABIA_CAMBIADO: "warning",
  OMITIDO: "danger",
} as const;

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{etiqueta}</dt>
      <dd className="break-words text-sm font-semibold text-slate-800">{children}</dd>
    </div>
  );
}

function Datos({ c }: { c: CambioDelHistorial }) {
  const resultados = textoResultados(c);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Dato etiqueta="Estado">
          <EstadoChip cambio={c} />
        </Dato>
        <Dato etiqueta="Vigencia">{formatearDia(c.fecha)}</Dato>
        <Dato etiqueta="Artículos">{c.articulos}</Dato>
        <Dato etiqueta="Regla">{textoRegla(c.regla)}</Dato>
        <Dato etiqueta="Usuario">{c.usuario ?? "—"}</Dato>
        <Dato etiqueta="Cargado el">{formatearFecha(c.fechaCreacion)}</Dato>
        {c.fechaAplicacion && <Dato etiqueta="Aplicado el">{formatearFecha(c.fechaAplicacion)}</Dato>}
        {c.fechaCancelacion && <Dato etiqueta="Cancelado el">{formatearFecha(c.fechaCancelacion)}</Dato>}
        {resultados && <Dato etiqueta="Resultados">{resultados}</Dato>}
      </dl>
      {c.avisado && <p className="text-sm text-slate-600">Avisaste de este cambio a tus clientes.</p>}
      {c.enCurso && <p className="text-sm font-medium text-amber-700">{TEXTO_INCOMPLETO}</p>}
    </>
  );
}

/** Nombre de la columna dentro de la tarjeta, en celular; en la tabla lo da el encabezado. */
const Rotulo = ({ children }: { children: string }) => (
  <span aria-hidden className="text-xs text-slate-500 sm:hidden">
    {children}
  </span>
);

const celda = "flex items-center justify-between gap-3 pt-2 sm:table-cell sm:py-2 sm:pl-3 sm:align-middle";
const celdaPrecio = `${celda} sm:whitespace-nowrap sm:text-right`;

/** Los `role` conservan la tabla para el lector de pantalla cuando se ve como tarjetas. */
function TablaRenglones({
  renglones,
  cambio,
  cargando,
}: {
  renglones: RenglonDelHistorial[];
  cambio: CambioDelHistorial;
  cargando: boolean;
}) {
  const currency = useCurrency();
  return (
    <table
      role="table"
      aria-label="Artículos del cambio"
      aria-busy={cargando}
      className={`block w-full text-left text-sm sm:table ${cargando ? "opacity-60" : ""}`}
    >
      <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
        <tr role="row" className="border-b border-slate-200 text-xs text-slate-500">
          {["Artículo", "Lista", "Antes", "Después", "Resultado"].map((t) => (
            <th
              key={t}
              role="columnheader"
              scope="col"
              className={`py-2 font-bold ${t === "Artículo" ? "" : "pl-3"} ${t === "Antes" || t === "Después" ? "text-right" : ""}`}
            >
              {t}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="flex flex-col gap-2 sm:table-row-group">
        {renglones.map((r) => (
          <tr
            key={r.Id}
            role="row"
            className="block rounded-xl border border-slate-200 p-3 sm:table-row sm:rounded-none sm:border-0 sm:border-b sm:border-slate-100 sm:p-0"
          >
            <td role="cell" className="block sm:table-cell sm:py-2 sm:align-middle">
              <span className="block break-words font-semibold text-slate-800">{r.descripcion}</span>
              <span className="text-xs text-slate-500">Código {r.codigo}</span>
            </td>
            <td role="cell" className={celda}>
              <Rotulo>Lista</Rotulo>
              <span className="text-slate-700">{r.lista}</span>
            </td>
            <td role="cell" className={celdaPrecio}>
              <Rotulo>Antes</Rotulo>
              <span className="text-slate-600">{formatCurrency(r.precioAnterior, currency)}</span>
            </td>
            <td role="cell" className={celdaPrecio}>
              <Rotulo>Después</Rotulo>
              <span className="font-bold text-slate-800">{formatCurrency(r.precioNuevo, currency)}</span>
            </td>
            <td role="cell" className={celda}>
              <Rotulo>Resultado</Rotulo>
              <Chip size="sm" variant="flat" color={r.resultado ? COLOR_RESULTADO[r.resultado] : "default"}>
                {textoResultadoRenglon(r.resultado, cambio.estado)}
              </Chip>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Borrar un producto se lleva sus renglones y deja los totales (C9). */
function textoVacio(c: CambioDelHistorial, filtro: FiltroResultado | null): string {
  if (filtro === "HABIA_CAMBIADO" && c.habiaCambiado === 0) return "Ningún precio había cambiado.";
  if (filtro === "OMITIDO" && c.omitidos === 0) return "No se omitió ningún artículo.";
  return "Estos productos se borraron definitivamente: del cambio quedan solo los totales.";
}

interface Props {
  cambio: CambioDelHistorial;
  onClose: () => void;
}

export function DetalleCambioModal({ cambio: delListado, onClose }: Props) {
  const [filtro, setFiltro] = useState<FiltroResultado | null>(null);
  const [page, setPage] = useState(1);
  const { data, error, isFetching, isPlaceholderData, refetch } = useDetalleCambio(delListado.Id, filtro, page);
  const c = data?.cambio ?? delListado;

  return (
    <Modal
      isOpen
      onClose={onClose}
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames("max-w-4xl")}
    >
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <span className="pr-6 text-lg font-extrabold leading-tight text-slate-800">
            Cambio de precios N.º {c.numero}
          </span>
          {c.descripcion && (
            <span className="break-words text-sm font-normal text-slate-500">{c.descripcion}</span>
          )}
        </ModalHeader>
        <ModalBody>
          <Datos c={c} />

          {c.estado === "APLICADO" && (
            <div role="group" aria-label="Filtrar artículos" className="flex flex-wrap gap-2">
              {FILTROS.map(({ clave, texto }) => (
                <Button
                  key={texto}
                  size="sm"
                  variant={filtro === clave ? "solid" : "flat"}
                  color={filtro === clave ? "primary" : "default"}
                  aria-pressed={filtro === clave}
                  onPress={() => {
                    setFiltro(clave);
                    setPage(1);
                  }}
                >
                  {texto}
                </Button>
              ))}
            </div>
          )}
          {filtro === "HABIA_CAMBIADO" && (
            <p className="text-xs text-slate-500">
              Cuando se aplicó, el precio ya no era el de &quot;Antes&quot;. Igual quedó el de
              &quot;Después&quot;.
            </p>
          )}
          {filtro === "OMITIDO" && (
            <p className="text-xs text-slate-500">
              No se tocaron: el artículo estaba dado de baja o ya no tenía esa lista.
            </p>
          )}

          {error ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-600">
              <span>{error.message}</span>
              <Button size="sm" variant="flat" onPress={() => void refetch()} isLoading={isFetching}>
                Reintentar
              </Button>
            </div>
          ) : !data ? (
            <div role="status" className="flex items-center gap-3 py-6 text-sm text-slate-600">
              <Spinner size="sm" />
              <span>Cargando los artículos...</span>
            </div>
          ) : data.data.length === 0 && !isPlaceholderData ? (
            <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
              {textoVacio(c, filtro)}
            </p>
          ) : (
            <TablaRenglones renglones={data.data} cambio={c} cargando={isPlaceholderData} />
          )}

          {data && !error && data.pagination.totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                showControls
                size="sm"
                page={page}
                total={data.pagination.totalPages}
                onChange={setPage}
                aria-label="Páginas de artículos del cambio"
              />
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" onPress={onClose}>
            Cerrar
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
