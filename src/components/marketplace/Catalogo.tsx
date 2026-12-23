"use client";

/**
 * Catálogo de la tienda (SPEC-PROV-004, §5.4, D10, D14): buscador con debounce,
 * orden, filtros de proveedor, marca y rubro, y una grilla de tarjetas paginada.
 * Con `proveedorFijo` muestra solo el catálogo de ese proveedor. Cada tarjeta suma
 * cantidad y "Agregar" al carrito (SPEC-PROV-005, D3), y hay un acceso al carrito.
 */
import { useState } from "react";
import Link from "next/link";
import {
  Button,
  Input,
  Pagination,
  Select,
  SelectItem,
  Skeleton,
  addToast,
} from "@heroui/react";
import { AlertTriangle, PackageSearch, Search, SlidersHorizontal } from "lucide-react";
import { useCatalogo, type ItemCatalogoDto } from "@/hooks/useMarketplace";
import { useCarritoB2B } from "@/store/useCarritoB2BStore";
import { pluralUnidad } from "@/lib/marketplace/stock";
import { useDebounce } from "@/hooks/useDebounce";
import { CatalogoFiltros, type SeleccionFiltros } from "./CatalogoFiltros";
import { IconoCarrito } from "./carrito/IconoCarrito";
import { TarjetaCatalogo } from "./TarjetaCatalogo";

const POR_PAGINA = 12;

type Orden = "az" | "nuevos";

interface Props {
  /** Id del comercio proveedor: oculta el filtro y la columna de proveedor. */
  proveedorFijo?: number;
}

export default function Catalogo({ proveedorFijo }: Props) {
  const [texto, setTexto] = useState("");
  const [orden, setOrden] = useState<Orden>("az");
  const [seleccion, setSeleccion] = useState<SeleccionFiltros>({});
  const [page, setPage] = useState(1);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);

  const { renglones, agregar } = useCarritoB2B();

  /** Suma al carrito del proveedor y avisa (D3). */
  const agregarAlCarrito = (item: ItemCatalogoDto, cantidad: number) => {
    agregar(item.proveedor.id, item.articuloId, cantidad);
    const unidad = cantidad === 1 ? item.unidadVenta.nombre.trim().toLowerCase() : pluralUnidad(item.unidadVenta.nombre);
    addToast({
      title: "Agregado al carrito",
      description: `${cantidad} ${unidad} de ${item.descripcion}`,
      color: "success",
    });
  };

  const q = useDebounce(texto, 300);
  const proveedorId = proveedorFijo ?? seleccion.proveedorId;

  const { data, isLoading, isError, error } = useCatalogo({
    q,
    proveedorId,
    marcaId: seleccion.marcaId,
    rubroId: seleccion.rubroId,
    orden,
    page,
    limit: POR_PAGINA,
  });

  // Sin ningún proveedor vinculado no hay nada que filtrar: se explica cómo empezar
  if (!proveedorFijo && data?.sinProveedores) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <PackageSearch size={36} className="text-slate-300" aria-hidden />
        <p className="max-w-md text-sm text-slate-600">
          Todavía no tenés proveedores en PuntoX. Pedile a tu proveedor que te invite o buscalo
          por CUIT.
        </p>
        <Button as={Link} href="/compras/marketplace/proveedores" color="primary">
          Mis proveedores
        </Button>
      </div>
    );
  }

  const articulos = data?.data ?? [];
  const totalPages = data?.pagination.totalPages ?? 1;
  const total = data?.pagination.total ?? 0;

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          aria-label="Buscar artículos"
          placeholder="Buscar por descripción, marca o código de barras..."
          size="sm"
          value={texto}
          onValueChange={(valor) => {
            setTexto(valor);
            setPage(1);
          }}
          isClearable
          onClear={() => {
            setTexto("");
            setPage(1);
          }}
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
          onSelectionChange={(claves) => {
            setOrden(String([...claves][0] ?? "az") as Orden);
            setPage(1);
          }}
          classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-10 min-h-10" }}
        >
          <SelectItem key="az">A-Z</SelectItem>
          <SelectItem key="nuevos">Más nuevos</SelectItem>
        </Select>
        <Button
          className="lg:hidden"
          variant="flat"
          startContent={<SlidersHorizontal size={16} aria-hidden />}
          aria-expanded={filtrosAbiertos}
          onPress={() => setFiltrosAbiertos((abierto) => !abierto)}
        >
          Filtros
        </Button>
        <IconoCarrito />
      </div>

      {isError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error instanceof Error ? error.message : "No se pudo cargar el catálogo"}</span>
        </div>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside
          aria-label="Filtros del catálogo"
          className={`${filtrosAbiertos ? "block" : "hidden"} rounded-2xl border border-slate-200 bg-white p-3 pt-6 lg:block lg:w-60 lg:shrink-0`}
        >
          <CatalogoFiltros
            opciones={data?.filtros}
            seleccion={{ ...seleccion, proveedorId }}
            ocultarProveedor={proveedorFijo !== undefined}
            onChange={(cambio) => {
              setSeleccion((previa) => ({ ...previa, ...cambio }));
              setPage(1);
            }}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {isLoading ? (
            <div
              data-testid="catalogo-cargando"
              aria-busy="true"
              className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
            >
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-72 rounded-2xl" />
              ))}
            </div>
          ) : articulos.length === 0 && !isError ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <PackageSearch size={32} className="text-slate-300" aria-hidden />
              <p className="text-sm text-slate-600">No encontramos artículos con esos filtros</p>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                {total} {total === 1 ? "artículo" : "artículos"}
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {articulos.map((item) => (
                  <TarjetaCatalogo
                    key={item.publicacionId}
                    item={item}
                    mostrarProveedor={proveedorFijo === undefined}
                    onAgregar={(cantidad) => agregarAlCarrito(item, cantidad)}
                    enCarrito={
                      renglones.find(
                        (r) => r.proveedorId === item.proveedor.id && r.articuloId === item.articuloId,
                      )?.cantidad ?? 0
                    }
                  />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="flex justify-center">
                  <Pagination
                    showControls
                    page={page}
                    total={totalPages}
                    onChange={setPage}
                    aria-label="Páginas del catálogo"
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
