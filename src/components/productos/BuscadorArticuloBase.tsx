"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, CardBody, Chip, Input, Spinner } from "@heroui/react";
import { CheckCircle2, ImageOff, Info, PackageSearch, ScanBarcode, Search } from "lucide-react";
import ConfirmModal from "@/components/shared/ConfirmModal";
import {
  esCodigo,
  useBusquedaArticuloBase,
  type CopiaArticuloBase,
} from "@/hooks/useArticuloBase";
import type { ArticuloPropio, ResultadoArticuloBase } from "@/lib/articulosBase/busqueda";
import type { Producto } from "@/lib/validations/producto.schema";

const rutaDe = (a: ArticuloPropio) =>
  a.EsCombo ? `/productos/promociones-combo/${a.Id}` : `/productos/${a.Id}`;

const enumerar = (partes: string[]) =>
  partes.length < 2 ? partes.join("") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;

function faltantes(datos: Partial<Producto>, ivaPorConfirmar: boolean): string[] {
  return [
    !datos.Descripcion?.trim() && "la descripción",
    !datos.MarcaId && !datos.MarcaNueva && "la marca",
    !datos.RubroId && !datos.RubroNuevo && "el rubro",
    !datos.UnidadMedidaId && !datos.UnidadNueva && "la unidad de medida",
    !datos.IvaId ? "el IVA" : ivaPorConfirmar && "confirmar el IVA",
    !datos.PrecioCosto && "el costo",
    !datos.PreciosLista?.some((p) => (p.PrecioFinal ?? 0) > 0) && "el precio",
  ].filter((f): f is string => !!f);
}

function YaLoTenes({ articulo }: { articulo: ArticuloPropio }) {
  return (
    <div
      role="status"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <p>
        Ya tenés este artículo: <strong>{articulo.Descripcion}</strong>
      </p>
      <Button
        as={Link}
        href={rutaDe(articulo)}
        size="sm"
        className="bg-amber-600 text-white font-semibold self-start sm:self-auto shrink-0"
      >
        Abrirlo
      </Button>
    </div>
  );
}

function Resultado({
  entrada,
  onElegir,
  isDisabled,
}: {
  entrada: ResultadoArticuloBase;
  onElegir: () => void;
  isDisabled: boolean;
}) {
  const [sinImagen, setSinImagen] = useState(false);
  const detalle = [entrada.Marca, entrada.Contenido, entrada.Categoria?.Nombre].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        onClick={onElegir}
        disabled={isDisabled}
        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#67afc3] disabled:opacity-50"
      >
        <span className="w-11 h-11 shrink-0 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden">
          {entrada.ImageUrl && !sinImagen ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={entrada.ImageUrl}
              alt=""
              loading="lazy"
              className="w-full h-full object-contain"
              onError={() => setSinImagen(true)}
            />
          ) : (
            <ImageOff size={18} className="text-slate-300" />
          )}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-slate-800 break-words">
            {entrada.Descripcion || "Sin descripción"}
          </span>
          <span className="block text-xs text-slate-500 break-words">
            {[...detalle, entrada.CodigoBarra].join(" · ")}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1 shrink-0">
          {entrada.ArticuloPropio && (
            <Chip size="sm" variant="flat" color="warning">
              Ya lo tenés
            </Chip>
          )}
          {!entrada.Revisado && (
            <Chip size="sm" variant="flat" className="bg-slate-100 text-slate-600">
              Sin revisar
            </Chip>
          )}
        </span>
      </button>
    </li>
  );
}

interface Props {
  copia: CopiaArticuloBase;
  datos: Partial<Producto>;
  onEscanear: () => void;
  /** Se leyó un código en el buscador: pasa al campo "Código de Barras" y se busca. */
  onCodigo: (codigo: string) => void;
  isDisabled: boolean;
}

/** Buscador de la base común, arriba de "Nuevo artículo" (SPEC-ART-001 T6). */
export default function BuscadorArticuloBase({
  copia,
  datos,
  onEscanear,
  onCodigo,
  isDisabled,
}: Props) {
  const [texto, setTexto] = useState("");
  const busqueda = useBusquedaArticuloBase(texto);
  const sinResultados =
    !!busqueda.buscado &&
    !busqueda.buscando &&
    !busqueda.fallo &&
    busqueda.resultados.length === 0 &&
    !busqueda.articuloPropio;

  const elegir = (entrada: ResultadoArticuloBase) => {
    // Si se buscó por código, queda como lo escribió o escaneó: es el que va a leer la caja
    copia.elegir(entrada, esCodigo(busqueda.buscado) ? busqueda.buscado : undefined);
    setTexto("");
  };

  const falta = copia.copia ? faltantes(datos, copia.ivaPorConfirmar) : [];

  return (
    <Card className="shadow-sm border border-slate-200/60 bg-white overflow-visible mb-6">
      <CardBody className="p-6 gap-3 overflow-visible">
        <div>
          <h3 className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <PackageSearch size={18} className="text-[#67afc3] shrink-0" /> Copiar de la base común
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Si otro comercio ya lo cargó, se completan los datos y solo ponés costo, precio y stock.
          </p>
        </div>

        <div className="flex gap-2">
          <Input
            aria-label="Buscar en la base común"
            placeholder="Nombre, marca o código de barras"
            value={texto}
            onValueChange={(valor) => {
              setTexto(valor);
              copia.descartar();
            }}
            onKeyDown={(e) => {
              const codigo = texto.trim();
              if (e.key !== "Enter" || !esCodigo(codigo)) return;
              e.preventDefault();
              setTexto("");
              onCodigo(codigo);
            }}
            maxLength={100}
            autoComplete="off"
            isClearable
            onClear={() => setTexto("")}
            isDisabled={isDisabled}
            startContent={<Search size={18} className="text-slate-400 shrink-0" />}
            classNames={{
              inputWrapper:
                "h-12 bg-white border border-slate-200 shadow-none hover:border-slate-300 focus-within:!border-[#67afc3]",
            }}
          />
          <Button
            isIconOnly
            variant="flat"
            aria-label="Escanear con la cámara"
            onPress={onEscanear}
            isDisabled={isDisabled}
            className="h-12 min-w-12 bg-[#67afc3]/10 text-[#67afc3] hover:bg-[#67afc3]/20 border border-[#67afc3]/20"
          >
            <ScanBarcode size={20} />
          </Button>
        </div>

        {(copia.ocupado || busqueda.buscando) && (
          <div role="status" className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner size="sm" /> Buscando…
          </div>
        )}
        {busqueda.fallo && (
          <p role="status" className="text-sm text-slate-500">
            No se pudo buscar en la base común. Podés cargar los datos a mano.
          </p>
        )}
        {(sinResultados || copia.noEsta) && (
          <p role="status" className="text-sm text-slate-500">
            Todavía no está en la base común. Cargá los datos a mano.
          </p>
        )}
        {(copia.yaLoTenes || (busqueda.articuloPropio && busqueda.resultados.length === 0)) && (
          <YaLoTenes articulo={(copia.yaLoTenes ?? busqueda.articuloPropio)!} />
        )}

        {busqueda.resultados.length > 0 && (
          <ul
            aria-label="Artículos encontrados"
            className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100"
          >
            {busqueda.resultados.map((entrada) => (
              <Resultado
                key={entrada.CodigoBarra}
                entrada={entrada}
                onElegir={() => elegir(entrada)}
                isDisabled={isDisabled || copia.ocupado}
              />
            ))}
          </ul>
        )}

        {copia.copia && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 space-y-1"
          >
            <p className="flex items-start gap-2">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              <span>
                Se completó:{" "}
                {enumerar([
                  ...copia.copia.completados,
                  ...(copia.copia.foto === "LISTA" ? ["foto"] : []),
                ])}
                .
              </span>
            </p>
            {falta.length > 0 && (
              <p className="flex items-start gap-2">
                <Info size={16} className="mt-0.5 shrink-0" />
                <span>
                  Falta: <strong>{enumerar(falta)}</strong>.
                </span>
              </p>
            )}
            {copia.copia.desactivadas.map(({ campo, nombre }) => (
              <p key={campo} className="pl-6">
                {campo === "rubro"
                  ? `Tenés el rubro «${nombre}» desactivado: reactivalo o elegí otro.`
                  : `Tenés la ${campo} «${nombre}» desactivada: reactivala o elegí otra.`}
              </p>
            ))}
            {copia.copia.foto === "CARGANDO" && <p className="pl-6">Trayendo la foto…</p>}
            {copia.copia.foto === "FALLO" && (
              <p className="pl-6">No se pudo traer la foto. Podés guardar igual o subir una.</p>
            )}
          </div>
        )}
      </CardBody>

      <ConfirmModal
        isOpen={!!copia.pendiente}
        onClose={copia.cancelarReemplazo}
        onConfirm={copia.aceptarReemplazo}
        title="¿Reemplazar lo que cargaste?"
        description={`Se van a completar los datos de «${copia.pendiente?.entrada.Descripcion ?? "este artículo"}» sobre los que ya escribiste. El costo, el precio y el stock no cambian.`}
        confirmLabel="Reemplazar"
      />
    </Card>
  );
}
