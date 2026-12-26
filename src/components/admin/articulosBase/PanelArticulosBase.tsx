"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Checkbox,
  Chip,
  Input,
  Select,
  SelectItem,
  Spinner,
  addToast,
} from "@heroui/react";
import { ChevronLeft, ChevronRight, ImageOff, Pencil, Plus, Search, Trash2 } from "lucide-react";
import ConfirmModal from "@/components/shared/ConfirmModal";
import { useDebounce } from "@/hooks/useDebounce";
import type { EntradaPanel } from "@/lib/articulosBase/panel";
import type { FiltroBase, GrupoArticuloBase } from "@/lib/validations/articuloBase.schema";
import EntradaModal from "./EntradaModal";
import { RUTA_API, leerCategorias, pedir } from "./api";

interface Respuesta {
  data: EntradaPanel[];
  pagination: { page: number; total: number; totalPages: number };
  contadores: Record<FiltroBase, number>;
}
interface ResultadoGrupo {
  actualizadas: number;
  pendientes: { Id: number; CodigoBarra: string; Descripcion: string | null; motivos: string[] }[];
}
type Accion = GrupoArticuloBase["accion"];

const FILTROS: [FiltroBase, string][] = [
  ["DATOS_FALTANTES", "Con datos faltantes"],
  ["SIN_REVISAR", "Sin revisar"],
  ["REVISADO", "Revisados"],
  ["OCULTO", "Ocultos"],
  ["CODIGO_INVALIDO", "Código inválido"],
];
const ESTADO = {
  SIN_REVISAR: { texto: "Sin revisar", clase: "bg-amber-100 text-amber-800" },
  REVISADO: { texto: "Revisado", clase: "bg-emerald-100 text-emerald-800" },
  OCULTO: { texto: "Oculto", clase: "bg-slate-200 text-slate-700" },
};
const HECHO: Record<Accion, string> = {
  APROBAR: "Aprobadas",
  OCULTAR: "Ocultas",
  SIN_REVISAR: "Vueltas a «Sin revisar»",
  CATEGORIA: "Con la categoría nueva",
};

const loQueFalta = (e: EntradaPanel) =>
  [
    !e.Descripcion && "descripción",
    !e.Marca && "marca",
    !e.Categoria && "categoría",
    e.IvaPorcentaje === null && "IVA",
    !e.TipoVenta && "tipo de venta",
    !e.ImageUrl && "foto",
  ].filter(Boolean);

function origen(e: EntradaPanel) {
  const quien = e.Origen.Comercio
    ? [e.Origen.Comercio, e.Origen.Usuario].filter(Boolean).join(" · ")
    : e.Origen.Usuario
      ? `Superadmin · ${e.Origen.Usuario}`
      : e.Origen.Fuente === "OPEN_FOOD_FACTS"
        ? "Open Food Facts"
        : "Sin registro";
  return `${quien} · ${new Date(e.Origen.Fecha).toLocaleDateString("es-AR")}`;
}

function Fila({
  entrada: e,
  elegida,
  onElegir,
  onEditar,
  onEliminar,
}: {
  entrada: EntradaPanel;
  elegida: boolean;
  onElegir: () => void;
  onEditar: () => void;
  onEliminar: () => void;
}) {
  const [sinImagen, setSinImagen] = useState(false);
  const nombre = e.Descripcion || e.CodigoBarra;
  const falta = loQueFalta(e);
  return (
    <li className="flex items-start gap-3 px-2 sm:px-4 py-3">
      <Checkbox
        isSelected={elegida}
        onValueChange={onElegir}
        aria-label={`Elegir ${nombre}`}
        className="mt-2"
      />
      <span className="w-14 h-14 shrink-0 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden">
        {e.ImageUrl && !sinImagen ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={e.ImageUrl}
            alt=""
            loading="lazy"
            className="w-full h-full object-contain"
            onError={() => setSinImagen(true)}
          />
        ) : (
          <ImageOff size={20} className="text-slate-300" />
        )}
      </span>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-slate-900 break-words">
            {e.Descripcion || "Sin descripción"}
          </p>
          <Chip size="sm" className={ESTADO[e.Estado].clase}>
            {ESTADO[e.Estado].texto}
          </Chip>
          {!e.CodigoValido && (
            <Chip size="sm" className="bg-rose-100 text-rose-800">
              Código inválido
            </Chip>
          )}
        </div>
        <p className="text-xs text-slate-600 break-words">
          {[
            e.CodigoBarra,
            e.Marca,
            e.Contenido,
            e.Categoria && `${e.Categoria.Nombre}${e.Categoria.EstaEliminado ? " (deshabilitada)" : ""}`,
            e.IvaPorcentaje !== null && `IVA ${e.IvaPorcentaje.toLocaleString("es-AR")}%`,
            e.TipoVenta && (e.TipoVenta === "PESO" ? "Por peso" : "Por unidad"),
            e.UnidadMedida,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {falta.length > 0 && <p className="text-xs text-amber-700">Falta: {falta.join(", ")}</p>}
        <p className="text-xs text-slate-500">
          Cargó: {origen(e)}
          {e.RevisadoEn &&
            ` — Revisó: ${e.RevisadoPor ?? "superadmin"} · ${new Date(e.RevisadoEn).toLocaleDateString("es-AR")}`}
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-1 shrink-0">
        <Button isIconOnly size="sm" variant="light" aria-label={`Editar ${nombre}`} onPress={onEditar}>
          <Pencil className="w-4 h-4" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="light"
          color="danger"
          aria-label={`Eliminar ${nombre}`}
          onPress={onEliminar}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>
    </li>
  );
}

/** Superadmin › Base de artículos (SPEC-ART-001 T7). */
export default function PanelArticulosBase() {
  const queryClient = useQueryClient();
  const [texto, setTexto] = useState("");
  const q = useDebounce(texto.trim(), 300);
  const [filtro, setFiltro] = useState<FiltroBase | null>(null);
  const [categoriaId, setCategoriaId] = useState("");
  const [page, setPage] = useState(1);
  const [elegidas, setElegidas] = useState<number[]>([]);
  const [categoriaGrupo, setCategoriaGrupo] = useState("");
  const [pendientes, setPendientes] = useState<ResultadoGrupo["pendientes"]>([]);
  const [editando, setEditando] = useState<EntradaPanel | "NUEVA" | null>(null);
  const [aEliminar, setAEliminar] = useState<EntradaPanel | null>(null);

  const parametros = new URLSearchParams({ q, page: String(page), limit: "20" });
  if (filtro) parametros.set("filtro", filtro);
  if (categoriaId) parametros.set("categoriaId", categoriaId);
  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ["admin-articulos-base", parametros.toString()],
    queryFn: () => pedir<Respuesta>(`${RUTA_API}?${parametros}`),
    placeholderData: keepPreviousData,
  });
  const { data: categorias = [] } = useQuery({
    queryKey: ["admin-articulos-base", "categorias"],
    queryFn: leerCategorias,
  });

  const recargar = () => queryClient.invalidateQueries({ queryKey: ["admin-articulos-base"] });
  /** La selección es de lo que se ve: al cambiar la lista, se vacía. */
  const cambiarLista = (cambio: () => void) => {
    cambio();
    setPage(1);
    setElegidas([]);
  };
  const avisarError = (error: Error) =>
    addToast({ title: "No se pudo", description: error.message, color: "danger", timeout: 5000 });

  const grupo = useMutation({
    mutationFn: (accion: Accion) =>
      pedir<ResultadoGrupo>(RUTA_API, "PATCH", {
        Ids: elegidas,
        accion,
        ...(accion === "CATEGORIA" ? { CategoriaId: Number(categoriaGrupo) } : {}),
      }),
    onSuccess: (resultado, accion) => {
      addToast({
        title: `${HECHO[accion]}: ${resultado.actualizadas}`,
        color: resultado.pendientes.length ? "warning" : "success",
        timeout: 4000,
      });
      setPendientes(resultado.pendientes);
      setElegidas([]);
      setCategoriaGrupo("");
      recargar();
    },
    onError: avisarError,
  });
  const eliminar = useMutation({
    mutationFn: (id: number) => pedir(`${RUTA_API}?Id=${id}`, "DELETE"),
    onSuccess: () => {
      addToast({ title: "Eliminada", color: "success", timeout: 3000 });
      setAEliminar(null);
      setElegidas([]);
      recargar();
    },
    onError: avisarError,
  });

  const irA = (destino: number) => {
    setPage(destino);
    setElegidas([]);
  };
  // Se vació la última página (por eliminar o aprobar): se vuelve a la que ahora es la última
  const ultima = Math.max(1, data?.pagination.totalPages ?? 1);
  if (data && !isFetching && page > ultima) setPage(ultima);

  const entradas = data?.data ?? [];
  const todas = entradas.length > 0 && entradas.every((e) => elegidas.includes(e.Id));

  return (
    <main className="min-h-screen sm:p-6 space-y-4">
      <section className="bg-white rounded-xl shadow-lg p-4 md:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Base de artículos</h2>
            <p className="text-sm text-slate-500">
              Lo que cargan los comercios para que otros lo copien. Cambiarlo no modifica los
              artículos de ningún comercio.
            </p>
          </div>
          <Button
            className="font-medium bg-[#0066ff] hover:bg-[#0050cb] text-white shrink-0"
            startContent={<Plus className="w-4 h-4" />}
            onPress={() => setEditando("NUEVA")}
          >
            Agregar
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {FILTROS.map(([clave, nombre]) => (
            <button
              key={clave}
              type="button"
              aria-pressed={filtro === clave}
              onClick={() => cambiarLista(() => setFiltro(filtro === clave ? null : clave))}
              className={`rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#0066ff] ${
                filtro === clave
                  ? "border-[#0066ff] bg-[#0066ff]/5"
                  : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <span className="block text-xl font-bold text-slate-900">
                {data ? data.contadores[clave].toLocaleString("es-AR") : "–"}
              </span>
              <span className="block text-xs text-slate-600">{nombre}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            aria-label="Buscar"
            placeholder="Código, descripción o marca"
            value={texto}
            onValueChange={(v) => cambiarLista(() => setTexto(v))}
            startContent={<Search size={16} className="text-slate-400" />}
            variant="bordered"
            maxLength={100}
          />
          <Select
            aria-label="Filtrar por categoría"
            placeholder="Todas las categorías"
            variant="bordered"
            className="sm:max-w-64"
            selectedKeys={categoriaId ? [categoriaId] : []}
            onChange={(e) => cambiarLista(() => setCategoriaId(e.target.value))}
          >
            {categorias.map((c) => (
              <SelectItem key={String(c.Id)}>{c.Nombre}</SelectItem>
            ))}
          </Select>
        </div>

        {elegidas.length > 0 && (
          <div
            role="region"
            aria-label="Acciones en grupo"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-[#0066ff]/30 bg-[#0066ff]/5 px-4 py-3"
          >
            <span className="text-sm font-semibold text-slate-800 mr-2">
              {elegidas.length === 1 ? "1 elegida" : `${elegidas.length} elegidas`}
            </span>
            {(
              [
                ["APROBAR", "Aprobar"],
                ["OCULTAR", "Ocultar"],
                ["SIN_REVISAR", "Volver a «Sin revisar»"],
              ] as [Accion, string][]
            ).map(([accion, nombre]) => (
              <Button
                key={accion}
                size="sm"
                variant="flat"
                className="bg-white border border-slate-200"
                isDisabled={grupo.isPending}
                onPress={() => grupo.mutate(accion)}
              >
                {nombre}
              </Button>
            ))}
            <Select
              aria-label="Categoría para las elegidas"
              placeholder="Categoría"
              size="sm"
              className="w-44"
              selectedKeys={categoriaGrupo ? [categoriaGrupo] : []}
              onChange={(e) => setCategoriaGrupo(e.target.value)}
            >
              {categorias.map((c) => (
                <SelectItem key={String(c.Id)}>{c.Nombre}</SelectItem>
              ))}
            </Select>
            <Button
              size="sm"
              variant="flat"
              className="bg-white border border-slate-200"
              isDisabled={!categoriaGrupo || grupo.isPending}
              onPress={() => grupo.mutate("CATEGORIA")}
            >
              Asignar
            </Button>
          </div>
        )}

        {pendientes.length > 0 && (
          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-1"
          >
            <div className="flex justify-between items-start gap-3">
              <p className="font-semibold">
                {pendientes.length === 1 ? "Quedó 1 sin aprobar" : `Quedaron ${pendientes.length} sin aprobar`}
              </p>
              <Button size="sm" variant="light" onPress={() => setPendientes([])}>
                Cerrar
              </Button>
            </div>
            <ul className="list-disc pl-5 max-h-48 overflow-y-auto">
              {pendientes.map((p) => (
                <li key={p.Id}>
                  {p.Descripcion || p.CodigoBarra}: {p.motivos.join(", ")}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner label="Cargando…" />
          </div>
        ) : isError ? (
          <p className="text-sm text-danger">No se pudo cargar la base de artículos.</p>
        ) : entradas.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            {q || filtro || categoriaId ? "No hay artículos con esos filtros." : "Todavía no hay artículos."}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between px-2 sm:px-4">
              <Checkbox
                isSelected={todas}
                onValueChange={() => setElegidas(todas ? [] : entradas.map((e) => e.Id))}
              >
                <span className="text-sm">Elegir los de esta página</span>
              </Checkbox>
              <span className="text-xs text-slate-500">
                {data!.pagination.total.toLocaleString("es-AR")} en total
              </span>
            </div>
            <ul aria-label="Artículos de la base" className="divide-y divide-slate-100 border-y border-slate-100">
              {entradas.map((e) => (
                <Fila
                  key={e.Id}
                  entrada={e}
                  elegida={elegidas.includes(e.Id)}
                  onElegir={() =>
                    setElegidas((ids) =>
                      ids.includes(e.Id) ? ids.filter((id) => id !== e.Id) : [...ids, e.Id],
                    )
                  }
                  onEditar={() => setEditando(e)}
                  onEliminar={() => setAEliminar(e)}
                />
              ))}
            </ul>
          </>
        )}

        {data && data.pagination.totalPages > 1 && (
          <div className="flex items-center justify-center gap-3">
            <Button
              size="sm"
              variant="flat"
              isIconOnly
              aria-label="Página anterior"
              isDisabled={page <= 1}
              onPress={() => irA(page - 1)}
            >
              <ChevronLeft size={16} />
            </Button>
            <span className="text-sm text-slate-600">
              Página {page} de {data.pagination.totalPages}
              {isFetching ? "…" : ""}
            </span>
            <Button
              size="sm"
              variant="flat"
              isIconOnly
              aria-label="Página siguiente"
              isDisabled={page >= data.pagination.totalPages}
              onPress={() => irA(page + 1)}
            >
              <ChevronRight size={16} />
            </Button>
          </div>
        )}
      </section>

      {editando && (
        <EntradaModal
          entrada={editando === "NUEVA" ? null : editando}
          categorias={categorias}
          onClose={() => setEditando(null)}
          onGuardada={() => {
            setEditando(null);
            recargar();
          }}
        />
      )}
      <ConfirmModal
        isOpen={!!aEliminar}
        onClose={() => setAEliminar(null)}
        onConfirm={() => aEliminar && eliminar.mutate(aEliminar.Id)}
        title="Eliminar de la base"
        description={`Se borra «${aEliminar?.Descripcion || aEliminar?.CodigoBarra}» con su foto. Si un comercio vuelve a cargar ese código, puede entrar de nuevo: para evitarlo, usá Ocultar.`}
        confirmLabel="Eliminar"
        isLoading={eliminar.isPending}
        variant="danger"
      />
    </main>
  );
}
