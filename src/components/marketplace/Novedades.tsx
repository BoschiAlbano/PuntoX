"use client";

/**
 * Novedades de la tienda (SPEC-PROV-012, D11): los comunicados de los proveedores que sigue, del más
 * nuevo al más viejo. `?id=` abre el detalle: es el link de la campanita.
 */
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Chip, Pagination, Select, SelectItem, Skeleton, Switch } from "@heroui/react";
import { Newspaper, Package } from "lucide-react";
import { DetalleNovedadModal } from "./DetalleNovedadModal";
import { AvisoError, EstadoVacio } from "./estados";
import { LogoProveedor } from "./PerfilProveedorCard";
import { formatearFechaHora } from "./presentacion";
import { NOMBRE_TIPO, type TipoNovedad } from "./tiposComunicado";
import { useNovedades, type NovedadDto } from "./useNovedades";

const POR_PAGINA = 12;
const TODOS = "todos";
/** `VISITA` todavía no se envía. */
const TIPOS_FILTRO: TipoNovedad[] = ["NUEVO_PRODUCTO", "PROMOCION", "CAMBIO_PRECIO", "AVISO", "REPOSICION"];

const estiloSelect = { trigger: "bg-white border border-slate-200 shadow-none h-10 min-h-10" };

function TarjetaNovedad({ novedad, onAbrir }: { novedad: NovedadDto; onAbrir: () => void }) {
  const { proveedor, cantidadArticulos, leida } = novedad;
  return (
    <li>
      <button
        type="button"
        onClick={onAbrir}
        className={`flex w-full items-start gap-3 rounded-2xl border p-4 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF] ${
          leida ? "border-slate-200 bg-white" : "border-blue-200 bg-blue-50/60"
        }`}
      >
        <LogoProveedor logo={proveedor.logo} nombre={proveedor.nombre} className="h-11 w-11" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="break-words font-bold text-slate-700">{proveedor.nombre}</span>
            <span>{formatearFechaHora(novedad.fecha)}</span>
            {!leida && (
              <Chip size="sm" color="primary" className="h-5">
                Sin leer
              </Chip>
            )}
          </span>
          <span className={`break-words text-sm text-slate-800 ${leida ? "font-semibold" : "font-extrabold"}`}>
            {novedad.titulo}
          </span>
          <span className="line-clamp-2 break-words text-sm text-slate-600">{novedad.mensaje}</span>
          <span className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
            <span>{NOMBRE_TIPO[novedad.tipo]}</span>
            {cantidadArticulos > 0 && (
              <span className="flex items-center gap-1">
                <Package size={12} aria-hidden />
                {cantidadArticulos} {cantidadArticulos === 1 ? "producto" : "productos"}
              </span>
            )}
          </span>
        </span>
        {novedad.imagenUrl && (
          // La URL es de Supabase Storage: un <img> común alcanza
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={novedad.imagenUrl}
            alt=""
            loading="lazy"
            className="h-16 w-16 shrink-0 rounded-xl bg-slate-50 object-cover sm:h-20 sm:w-20"
          />
        )}
      </button>
    </li>
  );
}

export default function Novedades() {
  const router = useRouter();
  const pathname = usePathname();
  const idParam = Number(useSearchParams()?.get("id"));
  const idAbierta = Number.isSafeInteger(idParam) && idParam > 0 ? idParam : null;

  const [proveedor, setProveedor] = useState(TODOS);
  const [tipo, setTipo] = useState(TODOS);
  const [sinLeer, setSinLeer] = useState(false);
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useNovedades({
    proveedorId: proveedor === TODOS ? undefined : Number(proveedor),
    tipo: tipo === TODOS ? undefined : (tipo as TipoNovedad),
    sinLeer,
    page,
    limit: POR_PAGINA,
  });

  const cambiar = (fn: () => void) => {
    fn();
    setPage(1);
  };

  const novedades = data?.data ?? [];
  const totalPages = data?.pagination.totalPages ?? 0;
  // Con "Sin leer", abrir las últimas puede dejar vacía la página en la que estaba
  if (totalPages > 0 && page > totalPages) setPage(totalPages);
  const filtrando = proveedor !== TODOS || tipo !== TODOS || sinLeer;

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Select
          aria-label="Filtrar por proveedor"
          size="sm"
          className="sm:w-[220px]"
          selectedKeys={[proveedor]}
          disallowEmptySelection
          onSelectionChange={(claves) => cambiar(() => setProveedor(String([...claves][0] ?? TODOS)))}
          classNames={estiloSelect}
        >
          {[
            <SelectItem key={TODOS}>Todos los proveedores</SelectItem>,
            ...(data?.filtros.proveedores ?? []).map((p) => (
              <SelectItem key={String(p.id)}>{p.nombre}</SelectItem>
            )),
          ]}
        </Select>
        <Select
          aria-label="Filtrar por tipo"
          size="sm"
          className="sm:w-[200px]"
          selectedKeys={[tipo]}
          disallowEmptySelection
          onSelectionChange={(claves) => cambiar(() => setTipo(String([...claves][0] ?? TODOS)))}
          classNames={estiloSelect}
        >
          {[
            <SelectItem key={TODOS}>Todos los tipos</SelectItem>,
            ...TIPOS_FILTRO.map((t) => <SelectItem key={t}>{NOMBRE_TIPO[t]}</SelectItem>),
          ]}
        </Select>
        <Switch size="sm" isSelected={sinLeer} onValueChange={(valor) => cambiar(() => setSinLeer(valor))}>
          {data && data.sinLeer > 0 ? `Sin leer (${data.sinLeer})` : "Sin leer"}
        </Switch>
      </div>

      {isError && <AvisoError onReintentar={() => void refetch()}>{error.message}</AvisoError>}

      {isLoading && (
        <div data-testid="novedades-cargando" aria-busy="true" className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      )}

      {data && novedades.length === 0 && (
        <EstadoVacio
          icono={Newspaper}
          accion={
            filtrando ? undefined : (
              <Button as={Link} href="/compras/marketplace/proveedores?tab=explorar" color="primary">
                Explorar proveedores
              </Button>
            )
          }
        >
          {filtrando
            ? "No hay novedades con esos filtros."
            : "Todavía no tenés novedades. Seguí a tus proveedores para enterarte de sus productos, precios y avisos."}
        </EstadoVacio>
      )}

      {novedades.length > 0 && (
        <>
          <ul aria-label="Novedades" className="flex flex-col gap-3">
            {novedades.map((n) => (
              <TarjetaNovedad
                key={n.id}
                novedad={n}
                onAbrir={() => router.push(`${pathname}?id=${n.id}`, { scroll: false })}
              />
            ))}
          </ul>
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                showControls
                page={page}
                total={totalPages}
                onChange={setPage}
                aria-label="Páginas de novedades"
              />
            </div>
          )}
        </>
      )}

      <DetalleNovedadModal id={idAbierta} onCerrar={() => router.replace(pathname, { scroll: false })} />
    </div>
  );
}
