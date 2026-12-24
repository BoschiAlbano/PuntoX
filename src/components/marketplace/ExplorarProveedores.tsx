"use client";

/**
 * "Explorar proveedores" (SPEC-PROV-011, D9, D10, F4): el directorio de proveedores verificados
 * que eligieron aparecer. Filtros de texto, categoría y "Entregan en mi zona" (deshabilitado si la
 * tienda no tiene localidad). Si la API responde 429 se avisa y se conserva la lista que ya se veía.
 */
import { useState } from "react";
import Link from "next/link";
import {
  Button,
  Chip,
  Input,
  Pagination,
  Select,
  SelectItem,
  Skeleton,
  Switch,
} from "@heroui/react";
import { AlertTriangle, MapPin, Search, Store, Truck } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import type { ErrorApi } from "@/hooks/useMarketplace";
import { LogoProveedor } from "./PerfilProveedorCard";
import { colorEstado, textoEstado } from "./presentacion";
import {
  MIN_TEXTO_DIRECTORIO,
  useCategoriasMarketplace,
  useExplorarProveedores,
  type ProveedorDirectorioDto,
  type RespuestaDirectorio,
} from "./useExplorarProveedores";

const POR_PAGINA = 12;
const TODAS = "todas";

/** Aviso cuando la tienda no tiene localidad cargada (F4). */
export const AVISO_SIN_LOCALIDAD =
  "Para filtrar por tu zona, cargá la localidad de tu comercio (en Configuración) o de tu sucursal.";

const formatoPesos = (valor: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(valor);

/** Tarjeta de un proveedor del directorio. */
export function TarjetaProveedorDirectorio({ proveedor }: { proveedor: ProveedorDirectorioDto }) {
  const { estadoVinculo } = proveedor;
  return (
    <article
      data-testid={`proveedor-${proveedor.id}`}
      className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-center gap-3 min-w-0">
        <LogoProveedor logo={proveedor.logo} nombre={proveedor.nombre} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-extrabold text-slate-800">{proveedor.nombre}</h3>
          {proveedor.localidad && (
            <p className="flex items-center gap-1 truncate text-xs font-medium text-slate-500">
              <MapPin size={12} aria-hidden />
              {proveedor.localidad}
            </p>
          )}
        </div>
      </div>

      {proveedor.descripcion && (
        <p className="line-clamp-3 break-words text-xs text-slate-600">{proveedor.descripcion}</p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {proveedor.repartoEnTuZona === true && (
          <Chip
            size="sm"
            variant="flat"
            color="success"
            startContent={<Truck size={12} aria-hidden />}
          >
            {proveedor.diasReparto ? `Reparte en tu zona: ${proveedor.diasReparto}` : "Reparte en tu zona"}
          </Chip>
        )}
        {proveedor.repartoEnTuZona === false && (
          <Chip size="sm" variant="flat" color="default">
            {proveedor.diasEntregaFueraZona !== null
              ? proveedor.diasEntregaFueraZona === 0
                ? "Fuera de tu zona: entrega en el día"
                : `Fuera de tu zona: entrega en ${proveedor.diasEntregaFueraZona} días`
              : "Fuera de tu zona"}
          </Chip>
        )}
        <Chip size="sm" variant="flat">
          {proveedor.montoMinimo > 0 ? `Mínimo ${formatoPesos(proveedor.montoMinimo)}` : "Sin mínimo"}
        </Chip>
        {estadoVinculo && (
          <Chip size="sm" variant="flat" color={colorEstado(estadoVinculo)}>
            {textoEstado(estadoVinculo)}
          </Chip>
        )}
      </div>

      <div className="mt-auto flex justify-end">
        <Button
          as={Link}
          href={`/compras/marketplace/proveedores/${proveedor.id}`}
          size="sm"
          variant="flat"
          color="primary"
          startContent={<Store size={14} aria-hidden />}
          aria-label={`Ver a ${proveedor.nombre}`}
        >
          Ver proveedor
        </Button>
      </div>
    </article>
  );
}

export default function ExplorarProveedores() {
  const [texto, setTexto] = useState("");
  const [categoria, setCategoria] = useState(TODAS);
  const [soloMiZona, setSoloMiZona] = useState(false);
  const [page, setPage] = useState(1);
  // La última lista buena: si la API limita las consultas (429) no se vacía la pantalla
  const [ultima, setUltima] = useState<RespuestaDirectorio | null>(null);

  const q = useDebounce(texto.trim(), 350);
  const textoValido = q.length >= MIN_TEXTO_DIRECTORIO ? q : "";
  const categoriaId = categoria === TODAS ? undefined : Number(categoria);

  const categorias = useCategoriasMarketplace();
  const consulta = useExplorarProveedores({
    q: textoValido,
    categoriaId,
    soloMiZona,
    page,
    limit: POR_PAGINA,
  });

  if (consulta.data && consulta.data !== ultima) setUltima(consulta.data);
  const respuesta = consulta.data ?? ultima;

  // Sin localidad el filtro por zona no se puede usar (F4)
  const zonaDisponible = respuesta?.zonaDisponible !== false;
  const error = consulta.error as ErrorApi | null;
  const limitado = consulta.isError && error?.status === 429;
  const listaCategorias = categorias.data ?? [];

  const cambiarFiltro = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        <Input
          aria-label="Buscar proveedor"
          placeholder="Buscar por nombre o razón social..."
          size="sm"
          startContent={<Search size={16} className="text-slate-400" aria-hidden />}
          value={texto}
          onValueChange={(valor) => cambiarFiltro(() => setTexto(valor))}
          description={
            texto.trim().length > 0 && texto.trim().length < MIN_TEXTO_DIRECTORIO
              ? `Escribí al menos ${MIN_TEXTO_DIRECTORIO} letras.`
              : undefined
          }
          className="sm:max-w-sm"
        />

        {listaCategorias.length > 0 && (
          <Select
            aria-label="Filtrar por categoría"
            size="sm"
            className="sm:w-[220px]"
            selectedKeys={[categoria]}
            disallowEmptySelection
            onSelectionChange={(claves) =>
              cambiarFiltro(() => setCategoria(String([...claves][0] ?? TODAS)))
            }
            classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9" }}
          >
            {[
              <SelectItem key={TODAS}>Todas las categorías</SelectItem>,
              ...listaCategorias.map((c) => <SelectItem key={String(c.id)}>{c.nombre}</SelectItem>),
            ]}
          </Select>
        )}

        <Switch
          size="sm"
          isSelected={soloMiZona && zonaDisponible}
          isDisabled={!zonaDisponible}
          onValueChange={(valor) => cambiarFiltro(() => setSoloMiZona(valor))}
        >
          Entregan en mi zona
        </Switch>
      </div>

      {!zonaDisponible && (
        <p
          role="status"
          data-testid="aviso-sin-localidad"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
        >
          {AVISO_SIN_LOCALIDAD}
        </p>
      )}

      {limitado && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>Hiciste muchas consultas seguidas. Esperá un momento y volvé a intentar.</span>
        </div>
      )}

      {consulta.isError && !limitado && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error?.message ?? "No se pudo cargar el directorio de proveedores"}</span>
        </div>
      )}

      {!respuesta && consulta.isLoading && (
        <div data-testid="directorio-cargando" aria-busy="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))}
        </div>
      )}

      {respuesta && respuesta.data.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600">
          No encontramos proveedores con esos filtros.
        </p>
      )}

      {respuesta && respuesta.data.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {respuesta.data.map((p) => (
              <TarjetaProveedorDirectorio key={p.id} proveedor={p} />
            ))}
          </div>
          {respuesta.pagination.totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                page={respuesta.pagination.page}
                total={respuesta.pagination.totalPages}
                onChange={setPage}
                showControls
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
