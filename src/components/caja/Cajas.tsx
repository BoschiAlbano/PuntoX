"use client";

import React, { useState, useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import {
  useCajasQuery,
  CajasFilters,
  CajaModalidadFiltro,
  CajaTipoCierreFiltro,
} from "@/hooks/useCajasQuery";
import { Caja } from "@/hooks/useCaja";
import { Chip, Select, SelectItem, Input, Button, Tooltip } from "@heroui/react";
import { CalendarDays, X, Eye, FilterX } from "lucide-react";
import { useRouter } from "next/navigation";
import { textoDiferenciaCierre } from "@/lib/caja/presentacionCierre";
import { staticDataQueryOptions } from "@/lib/react-query/queryDefaults";

const columns: Column[] = [
  { uid: "status", name: "Estado", sortable: false, align: "center" },
  { uid: "apertura", name: "Apertura", sortable: false },
  { uid: "cierre", name: "Cierre", sortable: false },
  { uid: "montoInicial", name: "Monto Inicial", sortable: false, align: "end" },
  { uid: "montoCierre", name: "Monto Cierre", sortable: false, align: "end" },
  { uid: "arqueo", name: "Arqueo", sortable: false },
  { uid: "ganancia", name: "Ganancia", sortable: false, align: "end" },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

const formatMoney = (amount: number | null) => {
  if (amount === null || amount === undefined) return "-";
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(amount);
};

const formatDate = (dateStr: string | null) => {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const ESTADO_OPTIONS = [
  { key: "todas", label: "Todas" },
  { key: "abierta", label: "Abiertas" },
  { key: "cerrada", label: "Cerradas" },
];

const MODALIDAD_OPTIONS: { key: "todas" | CajaModalidadFiltro; label: string }[] = [
  { key: "todas", label: "Todas las modalidades" },
  { key: "TURNO_UNICO", label: "Turno único" },
  { key: "COMPARTIDA", label: "Compartida" },
  { key: "POR_USUARIO", label: "Caja por usuario" },
];

// Los cierres anteriores a CAJA-001 no tienen tipo: no entran en "Ordinario"
// (decisión de Albano), solo aparecen sin filtro de tipo.
const TIPO_CIERRE_OPTIONS: { key: "todos" | CajaTipoCierreFiltro; label: string }[] = [
  { key: "todos", label: "Todos los cierres" },
  { key: "ORDINARIO", label: "Ordinario" },
  { key: "EXCEPCIONAL", label: "Excepcional" },
];

const TODOS_USUARIOS = "todos";

interface UsuarioOpcion {
  id: number;
  nombre: string;
}

/**
 * Usuarios del comercio para los filtros de responsable y usuario de cierre.
 * Reutiliza `GET /api/empleados` (requiere `empleados:get`); si el usuario no
 * lo tiene, el componente cae a los usuarios que aparecen en las cajas listadas.
 */
function useUsuariosFiltro() {
  return useQuery({
    queryKey: ["cajas-filtro-usuarios"],
    queryFn: async (): Promise<UsuarioOpcion[]> => {
      const res = await fetch("/api/empleados?limit=100", {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) throw new Error("No se pudieron cargar los usuarios");
      const json = await res.json();
      const lista: {
        usuarioId: number | null;
        nombreCompleto?: string;
        username?: string | null;
      }[] = json?.data ?? json?.empleados ?? [];
      // Los invitados todavía no tienen usuario: no pueden haber abierto una caja
      return lista
        .filter((e) => e.usuarioId != null)
        .map((e) => ({
          id: Number(e.usuarioId),
          nombre: e.nombreCompleto || e.username || `Usuario ${e.usuarioId}`,
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    },
    ...staticDataQueryOptions,
    // Un 403 (sin `empleados:get`) no se reintenta: se usa el plan B
    retry: false,
  });
}

export default function Cajas() {
  const [filters, setFilters] = useState<CajasFilters>({
    page: 1,
    limit: 10,
    estado: "todas",
  });

  const router = useRouter();

  const { data, isLoading, isError, refetch, isFetching } =
    useCajasQuery(filters);

  const usuariosQuery = useUsuariosFiltro();
  // Nombres de los usuarios elegidos: sostienen la opción si la lista no los trae
  const [etiquetas, setEtiquetas] = useState<Record<string, string>>({});

  const hasDateFilter = !!(filters.fechaDesde || filters.fechaHasta);
  const hasExtraFilters = !!(
    filters.responsableId ||
    filters.usuarioCierreId ||
    filters.modalidad ||
    filters.tipoCierre
  );

  const filas = data?.data;
  const usuarioOpciones = useMemo<UsuarioOpcion[]>(() => {
    const mapa = new Map<number, string>();
    if (usuariosQuery.data) {
      usuariosQuery.data.forEach((u) => mapa.set(u.id, u.nombre));
    } else if (usuariosQuery.isError) {
      // Sin acceso a empleados: los usuarios de las cajas que se ven
      (filas ?? []).forEach((c) => {
        for (const u of [c.UsuarioApertura, c.UsuarioCierre]) {
          if (u?.Id != null) mapa.set(Number(u.Id), u.NombreCompleto || u.Nombre || `Usuario ${u.Id}`);
        }
      });
    }
    Object.entries(etiquetas).forEach(([id, nombre]) => {
      if (!mapa.has(Number(id))) mapa.set(Number(id), nombre);
    });
    return Array.from(mapa, ([id, nombre]) => ({ id, nombre })).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es"),
    );
  }, [usuariosQuery.data, usuariosQuery.isError, filas, etiquetas]);

  const elegirUsuario = (
    campo: "responsableId" | "usuarioCierreId",
    keys: unknown,
  ) => {
    const val = String(Array.from(keys as Iterable<unknown>)[0] ?? TODOS_USUARIOS);
    const id = val === TODOS_USUARIOS ? undefined : Number(val);
    if (id !== undefined) {
      const nombre = usuarioOpciones.find((u) => u.id === id)?.nombre;
      if (nombre) setEtiquetas((prev) => ({ ...prev, [val]: nombre }));
    }
    setFilters((prev) => ({ ...prev, [campo]: id, page: 1 }));
  };

  const limpiarFiltros = () =>
    setFilters((prev) => ({
      ...prev,
      responsableId: undefined,
      usuarioCierreId: undefined,
      modalidad: undefined,
      tipoCierre: undefined,
      page: 1,
    }));

  const handleSearchChange = (val: string) => {
    setFilters((prev) => ({ ...prev, q: val, page: 1 }));
  };

  const handlePageChange = (page: number) => {
    setFilters((prev) => ({ ...prev, page }));
  };

  const renderCell = useCallback((item: Caja, columnKey: React.Key) => {
    switch (columnKey) {
      case "status": {
        const isOpen = !item.FechaCierre;
        return (
          <Chip
            className="capitalize"
            color={isOpen ? "success" : "danger"}
            size="sm"
            variant="flat"
          >
            {isOpen ? "Abierta" : "Cerrada"}
          </Chip>
        );
      }
      case "apertura":
        return (
          <div className="flex flex-col">
            <span className="text-bold text-small">
              {formatDate(item.FechaApertura)}
            </span>
            <span className="text-tiny text-default-400">
              {item.UsuarioApertura?.NombreCompleto ||
                item.UsuarioApertura?.Nombre ||
                "-"}
            </span>
          </div>
        );
      case "cierre":
        if (!item.FechaCierre) return "-";
        return (
          <div className="flex flex-col">
            <span className="text-bold text-small">
              {formatDate(item.FechaCierre)}
            </span>
            <span className="text-tiny text-default-400">
              {item.UsuarioCierre?.NombreCompleto ||
                item.UsuarioCierre?.Nombre ||
                "-"}
              {item.TipoCierre === "EXCEPCIONAL" ? " · cierre excepcional" : ""}
            </span>
          </div>
        );
      case "arqueo": {
        // Abierta: todavía no hay arqueo. Cerrada sin arqueo guardado: es una caja
        // anterior al resumen versionado (legacy); no se reconstruye la diferencia.
        if (!item.FechaCierre) return "-";
        if (item.EfectivoEsperadoCierre == null || item.DiferenciaCierre == null) {
          return (
            <Chip size="sm" variant="flat" color="default">
              Sin arqueo (anterior)
            </Chip>
          );
        }
        const diferencia = Number(item.DiferenciaCierre);
        return (
          <Chip
            size="sm"
            variant="flat"
            color={diferencia === 0 ? "success" : "warning"}
          >
            {textoDiferenciaCierre(item.DiferenciaCierre)}
          </Chip>
        );
      }
      case "montoInicial":
        return formatMoney(item.MontoInicial);
      case "montoCierre":
        return formatMoney(item.MontoCierre);
      case "ganancia": {
        const ganancia = item.GananciaVentas || 0;
        return (
          <span className={ganancia >= 0 ? "text-success" : "text-danger"}>
            {formatMoney(ganancia)}
          </span>
        );
      }
      case "acciones":
        return (
          <div className="flex items-center justify-center">
            <Tooltip content="Ver detalle de caja">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={() => router.push(`/caja/historial/${item.Id}`)}
              >
                <Eye size={18} className="text-default-500" />
              </Button>
            </Tooltip>
          </div>
        );
      default:
        return null;
    }
  }, []);

  const selectClassNames = {
    trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9",
    label: "text-[11px]",
  };

  const filterControls = (
    <div className="grid grid-cols-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
      {/* Estado — fila completa en mobile */}
      <Select
        className="col-span-2 sm:w-[130px]"
        aria-label="Estado de la caja"
        selectedKeys={[filters.estado || "todas"]}
        disallowEmptySelection
        onSelectionChange={(keys) => {
          const val = Array.from(keys)[0] as string;
          setFilters((prev) => ({ ...prev, estado: val as any, page: 1 }));
        }}
        classNames={selectClassNames}
        size="sm"
      >
        {ESTADO_OPTIONS.map((opt) => (
          <SelectItem key={opt.key}>{opt.label}</SelectItem>
        ))}
      </Select>

      {/* Modalidad */}
      <Select
        className="col-span-2 sm:w-[190px]"
        aria-label="Modalidad de caja"
        selectedKeys={[filters.modalidad || "todas"]}
        disallowEmptySelection
        onSelectionChange={(keys) => {
          const val = Array.from(keys)[0] as string;
          setFilters((prev) => ({
            ...prev,
            modalidad: val === "todas" ? undefined : (val as CajaModalidadFiltro),
            page: 1,
          }));
        }}
        classNames={selectClassNames}
        size="sm"
      >
        {MODALIDAD_OPTIONS.map((opt) => (
          <SelectItem key={opt.key}>{opt.label}</SelectItem>
        ))}
      </Select>

      {/* Responsable: quien abrió la caja */}
      <Select
        className="col-span-2 sm:w-[190px]"
        aria-label="Responsable (quien abrió la caja)"
        placeholder="Todos los responsables"
        selectedKeys={[
          filters.responsableId ? String(filters.responsableId) : TODOS_USUARIOS,
        ]}
        disallowEmptySelection
        isLoading={usuariosQuery.isLoading}
        onSelectionChange={(keys) => elegirUsuario("responsableId", keys)}
        classNames={selectClassNames}
        size="sm"
      >
        {[
          <SelectItem key={TODOS_USUARIOS}>Todos los responsables</SelectItem>,
          ...usuarioOpciones.map((u) => (
            <SelectItem key={String(u.id)}>{u.nombre}</SelectItem>
          )),
        ]}
      </Select>

      {/* Tipo de cierre */}
      <Select
        className="col-span-2 sm:w-[170px]"
        aria-label="Tipo de cierre"
        selectedKeys={[filters.tipoCierre || "todos"]}
        disallowEmptySelection
        onSelectionChange={(keys) => {
          const val = Array.from(keys)[0] as string;
          setFilters((prev) => ({
            ...prev,
            tipoCierre: val === "todos" ? undefined : (val as CajaTipoCierreFiltro),
            page: 1,
          }));
        }}
        classNames={selectClassNames}
        size="sm"
      >
        {TIPO_CIERRE_OPTIONS.map((opt) => (
          <SelectItem key={opt.key}>{opt.label}</SelectItem>
        ))}
      </Select>

      {/* Usuario de cierre */}
      <Select
        className="col-span-2 sm:w-[190px]"
        aria-label="Usuario de cierre (quien cerró la caja)"
        placeholder="Todos los usuarios de cierre"
        selectedKeys={[
          filters.usuarioCierreId ? String(filters.usuarioCierreId) : TODOS_USUARIOS,
        ]}
        disallowEmptySelection
        isLoading={usuariosQuery.isLoading}
        onSelectionChange={(keys) => elegirUsuario("usuarioCierreId", keys)}
        classNames={selectClassNames}
        size="sm"
      >
        {[
          <SelectItem key={TODOS_USUARIOS}>Todos los usuarios de cierre</SelectItem>,
          ...usuarioOpciones.map((u) => (
            <SelectItem key={String(u.id)}>{u.nombre}</SelectItem>
          )),
        ]}
      </Select>

      {hasExtraFilters && (
        <Button
          size="sm"
          variant="flat"
          startContent={<FilterX size={14} />}
          onPress={limpiarFiltros}
          className="col-span-2 h-9 text-slate-500 bg-white border border-slate-200"
          aria-label="Limpiar filtros"
        >
          Limpiar filtros
        </Button>
      )}

      {/* Desde — mitad en mobile */}
      <Input
        type="date"
        className="sm:w-[150px]"
        value={filters.fechaDesde || ""}
        startContent={<CalendarDays size={13} className="text-slate-400 shrink-0" />}
        onChange={(e) =>
          setFilters((prev) => ({ ...prev, fechaDesde: e.target.value, page: 1 }))
        }
        classNames={{
          inputWrapper: "bg-white border border-slate-200 shadow-none h-9 min-h-9 px-3 rounded-lg",
        }}
        size="sm"
        aria-label="Desde"
      />

      {/* Hasta — mitad en mobile (+ botón limpiar cuando hay filtro activo) */}
      <div className="flex items-center gap-2">
        <Input
          type="date"
          className="flex-1 sm:w-[150px]"
          value={filters.fechaHasta || ""}
          startContent={<CalendarDays size={13} className="text-slate-400 shrink-0" />}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, fechaHasta: e.target.value, page: 1 }))
          }
          classNames={{
            inputWrapper: "bg-white border border-slate-200 shadow-none h-9 min-h-9 px-3 rounded-lg",
          }}
          size="sm"
          aria-label="Hasta"
        />
        {hasDateFilter && (
          <Button
            size="sm"
            variant="flat"
            isIconOnly
            onPress={() =>
              setFilters((prev) => ({
                ...prev,
                fechaDesde: undefined,
                fechaHasta: undefined,
                page: 1,
              }))
            }
            className="h-9 w-9 text-slate-500 bg-white border border-slate-200 shrink-0"
            aria-label="Limpiar fechas"
          >
            <X size={14} />
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="w-full flex-1 flex flex-col">
      <GenericTable
        data={data?.data || []}
        columns={columns}
        isLoading={isLoading}
        isError={isError}
        search={filters.q || ""}
        onSearchChange={handleSearchChange}
        page={filters.page || 1}
        onPageChange={handlePageChange}
        paginationMeta={
          data?.pagination || { total: 0, page: 1, limit: 10, totalPages: 0 }
        }
        isRefreshing={isFetching}
        onRefresh={refetch}
        renderCell={renderCell}
        emptyText="No se encontraron cajas con los filtros seleccionados"
        searchPlaceholder="Buscar por usuario..."
        extraRightContent={filterControls}
        defaultVisibleUidsMobile={["status", "apertura", "cierre"]}
      />
    </div>
  );
}
