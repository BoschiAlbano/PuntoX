"use client";

/**
 * Catálogo general del Marketplace (SPEC-PROV-011, D12): los productos de los proveedores de la
 * tienda (con carrito, como siempre) y los públicos de proveedores del directorio (sin precio ni
 * carrito, con "Solicitar ser cliente"). Filtros de texto, categoría, proveedor, marca, "Solo mis
 * proveedores" y "Entregan en mi zona" (deshabilitado sin localidad, F4).
 *
 * SPEC-PROV-012: al filtrar por un proveedor se lo puede seguir, y `?proveedor=&q=&orden=nuevos` lo abre
 * ya filtrado (los links de una novedad). SPEC-PROV-013: filtro "En promoción" (`?enPromocion=true`).
 */
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Input,
  Pagination,
  Select,
  SelectItem,
  Skeleton,
  Switch,
  addToast,
} from "@heroui/react";
import { AlertTriangle, PackageSearch, Search } from "lucide-react";
import {
  usePerfilProveedorMarketplace,
  usePuedeEscribirMarketplace,
  type ErrorApi,
  type ItemCatalogoDto,
} from "@/hooks/useMarketplace";
import { useDebounce } from "@/hooks/useDebounce";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";
import { pluralUnidad } from "@/lib/marketplace/stock";
import { BotonSeguir } from "./BotonSeguir";
import { IconoCarrito } from "./carrito/IconoCarrito";
import { AVISO_SIN_LOCALIDAD } from "./ExplorarProveedores";
import { TarjetaCatalogo } from "./TarjetaCatalogo";
import { TarjetaProductoPublico } from "./TarjetaProductoPublico";
import {
  MIN_TEXTO_CATALOGO_GENERAL,
  useCatalogoGeneral,
  type RespuestaCatalogoGeneral,
} from "./useCatalogoGeneral";
import { AvisoError, EstadoVacio } from "./estados";
import type { DatosDirectorioProveedor } from "./useExplorarProveedores";

const POR_PAGINA = 24;
const TODOS = "todos";

type Orden = "az" | "nuevos";

const estiloSelect = { trigger: "bg-white border border-slate-200 shadow-none h-10 min-h-10" };

/** "Seguir" del proveedor filtrado. El catálogo no trae el seguimiento: sale de la página del proveedor. */
function SeguirFiltrado({ proveedorId }: { proveedorId: number }) {
  const { data } = usePerfilProveedorMarketplace(proveedorId);
  if (!data) return null;
  return (
    <div data-testid="seguir-filtrado" className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 break-words text-sm font-bold text-slate-800">{data.nombre}</span>
      <BotonSeguir
        proveedor={{ id: data.id, nombre: data.nombre }}
        seguimiento={(data as DatosDirectorioProveedor).seguimiento}
      />
    </div>
  );
}

/** Lee la URL con `useSearchParams`, que pide un límite de Suspense. */
export default function CatalogoGeneral() {
  return (
    <Suspense fallback={null}>
      <Contenido />
    </Suspense>
  );
}

function Contenido() {
  const url = useSearchParams();
  const puedeEscribir = usePuedeEscribirMarketplace();
  const [texto, setTexto] = useState(url?.get("q") ?? "");
  const [marca, setMarca] = useState("");
  const [categoria, setCategoria] = useState(TODOS);
  const [proveedor, setProveedor] = useState(() => {
    const id = url?.get("proveedor") ?? "";
    return /^[1-9]\d*$/.test(id) ? id : TODOS;
  });
  const [soloMisProveedores, setSoloMisProveedores] = useState(false);
  const [entreganEnMiZona, setEntreganEnMiZona] = useState(false);
  const [enPromocion, setEnPromocion] = useState(url?.get("enPromocion") === "true");
  const [orden, setOrden] = useState<Orden>(url?.get("orden") === "nuevos" ? "nuevos" : "az");
  const [page, setPage] = useState(1);
  // La última respuesta buena: ante un 429 no se vacía la pantalla
  const [ultima, setUltima] = useState<RespuestaCatalogoGeneral | null>(null);

  const { renglones, agregar } = useCarritoB2B();

  const q = useDebounce(texto.trim(), 300);
  const marcaDebounced = useDebounce(marca.trim(), 300);

  const consulta = useCatalogoGeneral({
    q: q.length >= MIN_TEXTO_CATALOGO_GENERAL ? q : undefined,
    marca: marcaDebounced || undefined,
    categoriaId: categoria === TODOS ? undefined : Number(categoria),
    proveedorId: proveedor === TODOS ? undefined : Number(proveedor),
    soloMisProveedores,
    entreganEnMiZona,
    enPromocion,
    orden,
    page,
    limit: POR_PAGINA,
  });

  if (consulta.data && consulta.data !== ultima) setUltima(consulta.data);
  const respuesta = consulta.data ?? ultima;

  const zonaDisponible = respuesta?.zonaDisponible !== false;
  const error = consulta.error as ErrorApi | null;
  const limitado = consulta.isError && error?.status === 429;
  const items = respuesta?.data ?? [];
  const total = respuesta?.pagination.total ?? 0;
  const totalPages = respuesta?.pagination.totalPages ?? 1;

  const cambiar = (fn: () => void) => {
    fn();
    setPage(1);
  };

  /** Suma al carrito del proveedor (solo ítems de clientes) y avisa. */
  const agregarAlCarrito = (item: ItemCatalogoDto, cantidad: number) => {
    agregar(item.proveedor.id, item.articuloId, cantidad);
    const unidad =
      cantidad === 1 ? item.unidadVenta.nombre.trim().toLowerCase() : pluralUnidad(item.unidadVenta.nombre);
    addToast({
      title: "Agregado al carrito",
      description: `${cantidad} ${unidad} de ${item.descripcion}`,
      color: "success",
    });
  };

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          aria-label="Buscar productos"
          placeholder="Buscar por descripción, marca o código de barras..."
          size="sm"
          value={texto}
          onValueChange={(valor) => cambiar(() => setTexto(valor))}
          isClearable
          onClear={() => cambiar(() => setTexto(""))}
          description={
            texto.trim().length > 0 && texto.trim().length < MIN_TEXTO_CATALOGO_GENERAL
              ? `Escribí al menos ${MIN_TEXTO_CATALOGO_GENERAL} letras.`
              : undefined
          }
          startContent={<Search size={16} className="text-slate-400" aria-hidden />}
          classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none h-10" }}
          className="sm:flex-1"
        />
        <Select
          aria-label="Ordenar"
          size="sm"
          className="sm:w-[180px]"
          selectedKeys={[orden]}
          disallowEmptySelection
          onSelectionChange={(claves) =>
            cambiar(() => setOrden(String([...claves][0] ?? "az") as Orden))
          }
          classNames={estiloSelect}
        >
          <SelectItem key="az">A-Z</SelectItem>
          <SelectItem key="nuevos">Más nuevos</SelectItem>
        </Select>
        <IconoCarrito />
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 lg:flex-row lg:flex-wrap lg:items-center">
        <Select
          aria-label="Filtrar por categoría"
          size="sm"
          className="lg:w-[200px]"
          selectedKeys={[categoria]}
          disallowEmptySelection
          onSelectionChange={(claves) =>
            cambiar(() => setCategoria(String([...claves][0] ?? TODOS)))
          }
          classNames={estiloSelect}
        >
          {[
            <SelectItem key={TODOS}>Todas las categorías</SelectItem>,
            ...(respuesta?.filtros.categorias ?? []).map((c) => (
              <SelectItem key={String(c.id)}>{c.nombre}</SelectItem>
            )),
          ]}
        </Select>
        <Select
          aria-label="Filtrar por proveedor"
          size="sm"
          className="lg:w-[220px]"
          selectedKeys={[proveedor]}
          disallowEmptySelection
          onSelectionChange={(claves) =>
            cambiar(() => setProveedor(String([...claves][0] ?? TODOS)))
          }
          classNames={estiloSelect}
        >
          {[
            <SelectItem key={TODOS}>Todos los proveedores</SelectItem>,
            ...(respuesta?.filtros.proveedores ?? []).map((p) => (
              <SelectItem key={String(p.id)}>{p.nombre}</SelectItem>
            )),
          ]}
        </Select>
        <Input
          aria-label="Filtrar por marca"
          placeholder="Marca"
          size="sm"
          value={marca}
          onValueChange={(valor) => cambiar(() => setMarca(valor))}
          classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none h-10" }}
          className="lg:w-[160px]"
        />
        <Switch
          size="sm"
          isSelected={soloMisProveedores}
          onValueChange={(valor) => cambiar(() => setSoloMisProveedores(valor))}
        >
          Solo mis proveedores
        </Switch>
        <Switch
          size="sm"
          isSelected={entreganEnMiZona && zonaDisponible}
          isDisabled={!zonaDisponible}
          onValueChange={(valor) => cambiar(() => setEntreganEnMiZona(valor))}
        >
          Entregan en mi zona
        </Switch>
        <Switch
          size="sm"
          isSelected={enPromocion}
          onValueChange={(valor) => cambiar(() => setEnPromocion(valor))}
        >
          En promoción
        </Switch>
      </div>

      {puedeEscribir && proveedor !== TODOS && <SeguirFiltrado proveedorId={Number(proveedor)} />}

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
        <AvisoError tono="aviso">
          Hiciste muchas consultas seguidas. Esperá un momento y volvé a intentar.
        </AvisoError>
      )}

      {consulta.isError && !limitado && (
        <AvisoError onReintentar={() => void consulta.refetch()}>
          {error?.message ?? "No se pudo cargar el catálogo general"}
        </AvisoError>
      )}

      {!respuesta && consulta.isLoading && (
        <div
          data-testid="catalogo-general-cargando"
          aria-busy="true"
          className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
        >
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-72 rounded-2xl" />
          ))}
        </div>
      )}

      {respuesta && items.length === 0 && (
        <EstadoVacio icono={PackageSearch}>No encontramos productos con esos filtros</EstadoVacio>
      )}

      {respuesta && items.length > 0 && (
        <>
          <p className="text-xs text-slate-500">
            {total} {total === 1 ? "producto" : "productos"}
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {items.map((item) =>
              item.relacion === "CLIENTE" ? (
                <TarjetaCatalogo
                  key={`c-${item.publicacionId}`}
                  item={item}
                  onAgregar={(cantidad) => agregarAlCarrito(item, cantidad)}
                  enCarrito={
                    renglones.find(
                      (r) => r.proveedorId === item.proveedor.id && r.articuloId === item.articuloId,
                    )?.cantidad ?? 0
                  }
                />
              ) : (
                <TarjetaProductoPublico key={`n-${item.publicacionId}`} item={item} />
              ),
            )}
          </div>
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                showControls
                page={respuesta.pagination.page}
                total={totalPages}
                onChange={setPage}
                aria-label="Páginas del catálogo general"
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
