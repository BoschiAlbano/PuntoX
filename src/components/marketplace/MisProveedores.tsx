"use client";

/**
 * "Mis proveedores" (SPEC-PROV-003, §5.4): los vínculos de la tienda con sus
 * proveedores, con estado y motivo, y las acciones de la tienda: buscar un
 * proveedor por CUIT, cancelar y cambiar la sucursal de entrega.
 */
import { useCallback, useEffect, useMemo, useState, type Key } from "react";
import Link from "next/link";
import { Button, Chip, Select, SelectItem, Tooltip } from "@heroui/react";
import { AlertTriangle, Building2, Search, Store, XCircle } from "lucide-react";
import GenericTable, { type Column } from "@/components/shared/GenericTable";
import { useMisVinculos, type VinculoTiendaDto } from "@/hooks/useMarketplace";
import { useUserStore } from "@/store/useUserStore";
import { BuscarProveedorModal } from "./BuscarProveedorModal";
import { CambiarSucursalModal } from "./CambiarSucursalModal";
import { CancelarVinculoModal } from "./CancelarVinculoModal";
import { InsigniaVerificado } from "./InsigniaVerificado";
import { LogoProveedor } from "./PerfilProveedorCard";
import {
  colorEstado,
  etiquetaEstado,
  formatearFechaHora,
  nombreProveedor,
  sePuedeCambiarSucursal,
  sePuedeCancelar,
  sePuedeVerCatalogo,
  textoEstado,
} from "./presentacion";

/** Fila de la tabla: `GenericTable` pide un `Id`. */
type FilaVinculo = VinculoTiendaDto & { Id: number };

const columns: Column[] = [
  { uid: "proveedor", name: "Proveedor", sortable: false },
  { uid: "estado", name: "Estado", sortable: false },
  { uid: "sucursal", name: "Sucursal de entrega", sortable: false },
  { uid: "proveedorLocal", name: "Tu proveedor en PuntoX", sortable: false },
  { uid: "desde", name: "Desde", sortable: false },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

const ESTADOS_FILTRO = [
  "PENDIENTE",
  "APROBADO",
  "SUSPENDIDO",
  "BLOQUEADO",
  "RECHAZADO",
  "CANCELADO",
] as const;

export default function MisProveedores() {
  const { permissions, roles } = useUserStore();
  const puedeEscribir =
    roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
    permissions.includes("marketplace:set");

  const { data, isLoading, isError, error, refetch, isFetching } = useMisVinculos();

  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [buscando, setBuscando] = useState(false);
  const [aCancelar, setACancelar] = useState<VinculoTiendaDto | null>(null);
  const [aCambiar, setACambiar] = useState<VinculoTiendaDto | null>(null);

  // En el celular arranca en tarjetas (se decide al montar, no en el servidor)
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) setViewMode("cards");
  }, []);

  const filas = useMemo<FilaVinculo[]>(() => {
    const texto = search.trim().toLowerCase();
    return (data ?? [])
      .filter((v) => filtroEstado === "todos" || v.estado === filtroEstado)
      .filter(
        (v) =>
          !texto ||
          nombreProveedor(v.proveedor).toLowerCase().includes(texto) ||
          (v.proveedor?.razonSocial ?? "").toLowerCase().includes(texto) ||
          v.sucursalEntrega.nombre.toLowerCase().includes(texto),
      )
      .map((v) => ({ ...v, Id: v.id }));
  }, [data, filtroEstado, search]);

  const totalPages = Math.max(1, Math.ceil(filas.length / limit));
  const paginaActual = Math.min(page, totalPages);
  const visibles = filas.slice((paginaActual - 1) * limit, paginaActual * limit);

  const acciones = useCallback(
    (v: FilaVinculo, conTexto: boolean) => {
      const nombre = nombreProveedor(v.proveedor);
      // El catálogo es de solo lectura: lo ve también quien no puede escribir (D7, Q4)
      const verCatalogo = sePuedeVerCatalogo(v.estado) && v.proveedor && (
        conTexto ? (
          <Button
            as={Link}
            href={`/compras/marketplace/proveedores/${v.proveedor.tenantId}`}
            size="sm"
            variant="flat"
            color="primary"
            startContent={<Store size={14} aria-hidden />}
            aria-label={`Ver el catálogo de ${nombre}`}
          >
            Ver catálogo
          </Button>
        ) : (
          <Tooltip content="Ver catálogo">
            <Button
              as={Link}
              href={`/compras/marketplace/proveedores/${v.proveedor.tenantId}`}
              isIconOnly
              size="sm"
              variant="light"
              aria-label={`Ver el catálogo de ${nombre}`}
            >
              <Store size={18} className="text-primary" />
            </Button>
          </Tooltip>
        )
      );
      if (!puedeEscribir) return verCatalogo || null;
      return (
        <div className="flex items-center justify-center gap-1">
          {verCatalogo}
          {sePuedeCambiarSucursal(v.estado) &&
            (conTexto ? (
              <Button
                size="sm"
                variant="flat"
                startContent={<Building2 size={14} aria-hidden />}
                onPress={() => setACambiar(v)}
                aria-label={`Cambiar la sucursal de entrega de ${nombre}`}
              >
                Cambiar sucursal
              </Button>
            ) : (
              <Tooltip content="Cambiar sucursal de entrega">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  onPress={() => setACambiar(v)}
                  aria-label={`Cambiar la sucursal de entrega de ${nombre}`}
                >
                  <Building2 size={18} className="text-default-500" />
                </Button>
              </Tooltip>
            ))}
          {sePuedeCancelar(v.estado) &&
            (conTexto ? (
              <Button
                size="sm"
                variant="flat"
                color="danger"
                startContent={<XCircle size={14} aria-hidden />}
                onPress={() => setACancelar(v)}
                aria-label={`Cancelar ${v.estado === "PENDIENTE" ? "la solicitud a" : "el vínculo con"} ${nombre}`}
              >
                Cancelar
              </Button>
            ) : (
              <Tooltip content={v.estado === "PENDIENTE" ? "Cancelar solicitud" : "Cancelar vínculo"}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  onPress={() => setACancelar(v)}
                  aria-label={`Cancelar ${v.estado === "PENDIENTE" ? "la solicitud a" : "el vínculo con"} ${nombre}`}
                >
                  <XCircle size={18} className="text-danger-500" />
                </Button>
              </Tooltip>
            ))}
        </div>
      );
    },
    [puedeEscribir],
  );

  const chipEstado = (v: VinculoTiendaDto) => (
    <Chip size="sm" variant="flat" color={colorEstado(v.estado)} aria-label={etiquetaEstado(v.estado)}>
      {textoEstado(v.estado, v.motivoEstado)}
    </Chip>
  );

  const celdaProveedor = (v: VinculoTiendaDto) => (
    <div className="flex items-center gap-3 min-w-0">
      <LogoProveedor
        logo={v.proveedor?.logo}
        nombre={nombreProveedor(v.proveedor)}
        className="h-10 w-10"
      />
      <div className="flex flex-col min-w-0">
        <span className="text-sm font-bold text-slate-800 truncate">
          {nombreProveedor(v.proveedor)}
        </span>
        {v.proveedor?.localidad && (
          <span className="text-xs text-slate-400 truncate">{v.proveedor.localidad}</span>
        )}
        {v.verificado && <InsigniaVerificado className="mt-1" />}
      </div>
    </div>
  );

  const renderCell = useCallback(
    (item: FilaVinculo, columnKey: Key) => {
      switch (columnKey) {
        case "proveedor":
          return celdaProveedor(item);
        case "estado":
          return chipEstado(item);
        case "sucursal":
          return item.sucursalEntrega.nombre;
        case "proveedorLocal":
          return item.proveedorLocal?.razonSocial ?? "—";
        case "desde":
          return formatearFechaHora(item.fechaSolicitud);
        case "acciones":
          return acciones(item, false);
        default:
          return null;
      }
    },
    [acciones],
  );

  const renderCards = useCallback(
    (item: FilaVinculo) => (
      <article
        data-testid={`tarjeta-vinculo-${item.id}`}
        className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm"
      >
        {celdaProveedor(item)}
        <div>{chipEstado(item)}</div>
        <p className="text-xs text-slate-500">
          Entrega: {item.sucursalEntrega.nombre}
          {item.proveedorLocal && <> · {item.proveedorLocal.razonSocial}</>}
        </p>
        <p className="text-xs text-slate-400">Desde: {formatearFechaHora(item.fechaSolicitud)}</p>
        <div className="mt-auto flex flex-wrap justify-end gap-1">{acciones(item, true)}</div>
      </article>
    ),
    [acciones],
  );

  const filtros = (
    <Select
      aria-label="Filtrar por estado"
      className="sm:w-[200px]"
      size="sm"
      selectedKeys={[filtroEstado]}
      disallowEmptySelection
      onSelectionChange={(claves) => {
        setFiltroEstado(String([...claves][0] ?? "todos"));
        setPage(1);
      }}
      classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9" }}
    >
      {[
        <SelectItem key="todos">Todos los estados</SelectItem>,
        ...ESTADOS_FILTRO.map((e) => (
          <SelectItem key={e}>{etiquetaEstado(e)}</SelectItem>
        )),
      ]}
    </Select>
  );

  return (
    <div className="flex w-full flex-1 flex-col gap-3">
      {isError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {error instanceof Error ? error.message : "No se pudieron cargar tus proveedores"}
          </span>
        </div>
      )}

      {puedeEscribir && (
        <div className="flex justify-end">
          <Button
            color="primary"
            startContent={<Search size={16} aria-hidden />}
            onPress={() => setBuscando(true)}
          >
            Buscar proveedor por CUIT
          </Button>
        </div>
      )}

      <GenericTable<FilaVinculo>
        data={visibles}
        columns={columns}
        isLoading={isLoading}
        isError={isError}
        search={search}
        onSearchChange={(valor) => {
          setSearch(valor);
          setPage(1);
        }}
        searchPlaceholder="Buscar por proveedor o sucursal..."
        page={paginaActual}
        onPageChange={setPage}
        paginationMeta={{
          total: filas.length,
          page: paginaActual,
          limit,
          totalPages,
        }}
        limit={limit}
        onLimitChange={(valor) => {
          setLimit(valor);
          setPage(1);
        }}
        isRefreshing={isFetching}
        onRefresh={() => {
          void refetch();
        }}
        renderCell={renderCell}
        emptyText="Todavía no tenés proveedores vinculados. Buscá uno por CUIT o esperá la invitación de tu proveedor."
        extraRightContent={filtros}
        defaultVisibleUidsMobile={["proveedor", "estado", "acciones"]}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        renderCards={renderCards}
      />

      <BuscarProveedorModal isOpen={buscando} onOpenChange={setBuscando} />
      <CancelarVinculoModal vinculo={aCancelar} onClose={() => setACancelar(null)} />
      <CambiarSucursalModal vinculo={aCambiar} onClose={() => setACambiar(null)} />
    </div>
  );
}

