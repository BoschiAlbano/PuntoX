"use client";

/**
 * Detalle de una novedad (SPEC-PROV-012, D11): mensaje, imagen y artículos con "Ver". El precio, el
 * stock y qué artículos se ven los decide el servidor en el momento. Si avisa un cambio de precio
 * (SPEC-PREC-001, D10), el cliente ve la tabla de precios y los demás, el aviso sin importes.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, Modal, ModalBody, ModalContent, ModalHeader, Skeleton } from "@heroui/react";
import { Package } from "lucide-react";
import { usePuedeEscribirMarketplace } from "@/hooks/useMarketplace";
import { modalMotionProps } from "@/lib/motionConfig";
import { BotonAvisame } from "./BotonAvisame";
import { EstadoCambioPrecio, TablaCambioPrecio } from "./CambioPrecioNovedad";
import { AvisoError } from "./estados";
import { modalClassNames } from "./modalEstilos";
import { LogoProveedor } from "./PerfilProveedorCard";
import { MarcaPromo, PrecioTachado, RotuloPrecioPromo, textoHasta } from "./PrecioPromocion";
import { formatearFechaHora } from "./presentacion";
import { formatearPrecio, nombreUnidadVenta } from "./TarjetaCatalogo";
import { NOMBRE_TIPO } from "./tiposComunicado";
import type { ItemGeneralDto } from "./useCatalogoGeneral";
import { useContarClic, useDetalleNovedad, type DetalleNovedadDto } from "./useNovedades";

const URL_CATALOGO = "/compras/marketplace/productos";
/** Tope del buscador del catálogo. */
const BUSQUEDA_MAX = 100;

/** El catálogo del proveedor, buscando ese artículo. */
function urlArticulo(proveedorId: number, descripcion: string): string {
  const params = new URLSearchParams({
    proveedor: String(proveedorId),
    q: descripcion.trim().slice(0, BUSQUEDA_MAX),
  });
  return `${URL_CATALOGO}?${params}`;
}

function textoPrecio(item: ItemGeneralDto): string {
  if (item.relacion === "CLIENTE") return formatearPrecio(item.precio);
  if (item.precioReferencia !== undefined) return `Precio de referencia: ${formatearPrecio(item.precioReferencia)}`;
  return item.motivoSinReferencia === "OCULTOS" ? "El precio lo ven los clientes" : "Precio no disponible";
}

/** Los dos precios y la marca (SPEC-PROV-013, D12); quien no es cliente ve lo que muestra el proveedor. */
function PromocionArticulo({ item }: { item: ItemGeneralDto }) {
  const esCliente = item.relacion === "CLIENTE";
  if (esCliente ? !item.promocion : !item.enPromocion) return null;
  const lista = esCliente ? item.precio : item.precioReferencia;
  const final = esCliente ? item.promocion?.precio : item.precioPromocion;
  return (
    <p data-testid="promocion-novedad" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
      {lista !== undefined && final !== undefined && (
        <>
          <PrecioTachado>{formatearPrecio(lista)}</PrecioTachado>
          <span className="relative text-sm font-extrabold text-[#0066FF]">
            <RotuloPrecioPromo />
            {formatearPrecio(final)}
          </span>
        </>
      )}
      {esCliente ? <MarcaPromo porcentaje={item.promocion?.porcentaje} /> : <MarcaPromo texto="En promoción" />}
      {esCliente && item.promocion && <span>{textoHasta(item.promocion.fechaHasta)}</span>}
    </p>
  );
}

/** El precio de lista ya va tachado en `PromocionArticulo`: no se repite. */
const tienePrecioPromo = (item: ItemGeneralDto) =>
  item.relacion === "CLIENTE" ? !!item.promocion : item.precioPromocion !== undefined;

interface PropsFila {
  item: ItemGeneralDto;
  /** Sin ningún precio: el aviso de un cambio para quien no es cliente (SPEC-PREC-001, C5). */
  sinImportes: boolean;
  onVer: () => void;
}

function FilaArticulo({ item, sinImportes, onVer }: PropsFila) {
  const sinStock = item.stock.tipo === "SIN_STOCK";
  return (
    <li data-testid="articulo-novedad" className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50">
          {item.foto ? (
            // La URL es de Supabase Storage: un <img> común alcanza
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.foto} alt="" loading="lazy" className="h-full w-full object-contain" />
          ) : (
            <Package size={24} className="text-slate-300" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-sm font-bold text-slate-800">{item.descripcion}</p>
          <p className="text-xs text-slate-500">
            {nombreUnidadVenta(item.unidadVenta)}
            {!sinImportes &&
              (tienePrecioPromo(item)
                ? item.relacion === "NO_CLIENTE" && " · Precio de referencia"
                : ` · ${textoPrecio(item)}`)}
          </p>
          {!sinImportes && <PromocionArticulo item={item} />}
          <p className={`text-xs font-bold ${sinStock ? "text-rose-600" : "text-emerald-600"}`}>{item.stock.texto}</p>
        </div>
        <Link
          href={urlArticulo(item.proveedor.id, item.descripcion)}
          onClick={onVer}
          aria-label={`Ver ${item.descripcion}`}
          className="flex min-h-10 shrink-0 items-center rounded-lg px-3 text-sm font-bold text-[#0066FF] hover:bg-blue-50"
        >
          Ver
        </Link>
      </div>
      {sinStock && <BotonAvisame publicacionId={item.publicacionId} descripcion={item.descripcion} />}
    </li>
  );
}

/** Por qué hay artículos que no se ven: se ofrece ser cliente solo a quien no lo es. */
function ArticulosOcultos({ novedad }: { novedad: DetalleNovedadDto }) {
  const puedeEscribir = usePuedeEscribirMarketplace();
  // En un cambio de precio falta la tabla aunque se vean todos los artículos
  const faltanPrecios = !!novedad.cambioPrecio && !novedad.esCliente;
  if (novedad.articulosOcultos === 0 && !faltanPrecios) return null;
  if (novedad.esCliente) {
    return <p className="text-sm text-slate-600">Algunos productos ya no están disponibles.</p>;
  }
  return puedeEscribir ? (
    <Button
      as={Link}
      href={`/compras/marketplace/proveedores/${novedad.proveedor.id}?solicitar=1`}
      color="primary"
      variant="flat"
      className="h-auto min-h-10 whitespace-normal py-2"
    >
      {faltanPrecios ? "Pedí ser cliente para ver los precios" : "Pedí ser cliente para ver el resto"}
    </Button>
  ) : (
    <p className="text-sm text-slate-600">
      {faltanPrecios ? "Los precios los ven solo sus clientes." : "El resto de los productos lo ven solo sus clientes."}
    </p>
  );
}

interface PropsContenido {
  novedad: DetalleNovedadDto;
  /** Se está pidiendo otra página de la tabla. */
  cargandoPagina: boolean;
  onPagina: (pagina: number) => void;
}

function Contenido({ novedad, cargandoPagina, onPagina }: PropsContenido) {
  const contarClic = useContarClic(novedad.id);
  const cambio = novedad.cambioPrecio;
  const tabla = cambio?.articulos;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <LogoProveedor logo={novedad.proveedor.logo} nombre={novedad.proveedor.nombre} className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-bold text-slate-800">{novedad.proveedor.nombre}</p>
          <p className="text-xs text-slate-500">{formatearFechaHora(novedad.fecha)}</p>
        </div>
        <Chip size="sm" variant="flat">
          {NOMBRE_TIPO[novedad.tipo]}
        </Chip>
      </div>
      {cambio && <EstadoCambioPrecio cambio={cambio} />}
      {novedad.imagenUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={novedad.imagenUrl}
          alt={`Imagen de ${novedad.titulo}`}
          className="max-h-80 w-full rounded-xl bg-slate-50 object-contain"
        />
      )}
      <p className="whitespace-pre-line break-words text-sm text-slate-700">{novedad.mensaje}</p>
      {cambio && tabla && (
        <TablaCambioPrecio
          articulos={tabla}
          cancelado={cambio.estado === "CANCELADO"}
          cargando={cargandoPagina}
          urlArticulo={(descripcion) => urlArticulo(novedad.proveedor.id, descripcion)}
          onVer={contarClic}
          onPagina={onPagina}
        />
      )}
      {!tabla && novedad.articulos.length > 0 && (
        <ul aria-label="Productos" className="flex flex-col gap-2">
          {novedad.articulos.map((item) => (
            <FilaArticulo
              key={item.publicacionId}
              item={item}
              sinImportes={!!cambio && !novedad.esCliente}
              onVer={contarClic}
            />
          ))}
        </ul>
      )}
      {!tabla && <ArticulosOcultos novedad={novedad} />}
      {novedad.tipo === "VISITA" && (
        <Button
          as={Link}
          href={`${URL_CATALOGO}?proveedor=${novedad.proveedor.id}`}
          color="primary"
          className="min-h-10"
          onPress={contarClic}
        >
          Armar mi pedido
        </Button>
      )}
      {novedad.verTodos && (
        <Button
          as={Link}
          href={`${URL_CATALOGO}?proveedor=${novedad.proveedor.id}&orden=nuevos`}
          variant="flat"
        >
          Ver todos los nuevos
        </Button>
      )}
    </div>
  );
}

export function DetalleNovedadModal({ id, onCerrar }: { id: number | null; onCerrar: () => void }) {
  // Se conserva la última para que el contenido no cambie mientras se cierra
  const [mostrada, setMostrada] = useState(id);
  const [pagina, setPagina] = useState(1);
  if (id !== null && id !== mostrada) {
    setMostrada(id);
    setPagina(1);
  }
  const { data, isError, error, refetch, isPlaceholderData } = useDetalleNovedad(mostrada, id !== null, pagina);
  // La tabla se pudo achicar mientras se miraba la última página
  const totalPaginas = data?.cambioPrecio?.articulos?.pagination.totalPages ?? 0;
  if (!isPlaceholderData && totalPaginas > 0 && pagina > totalPaginas) setPagina(totalPaginas);
  return (
    <Modal
      isOpen={id !== null}
      onOpenChange={(abierto) => {
        if (!abierto) onCerrar();
      }}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader className="break-words pr-12 text-lg font-extrabold text-slate-800">
              {data?.titulo ?? "Novedad"}
            </ModalHeader>
            <ModalBody>
              {data ? (
                <Contenido novedad={data} cargandoPagina={isPlaceholderData} onPagina={setPagina} />
              ) : isError ? (
                error.status === 404 ? (
                  <AvisoError tono="aviso">Esta novedad ya no está disponible.</AvisoError>
                ) : (
                  <AvisoError onReintentar={() => void refetch()}>{error.message}</AvisoError>
                )
              ) : (
                <div aria-busy="true" data-testid="novedad-cargando" className="flex flex-col gap-3">
                  <Skeleton className="h-10 rounded-xl" />
                  <Skeleton className="h-32 rounded-xl" />
                </div>
              )}
            </ModalBody>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
