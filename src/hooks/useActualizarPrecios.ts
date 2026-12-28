import { useState, useCallback, useMemo } from "react";
import {
  keepPreviousData,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  plural,
  textoDia,
  type AudienciaManual,
} from "@/components/portal-proveedor/comunicados/tipos";
import { useRefrescarComunicados } from "@/components/portal-proveedor/comunicados/useComunicados";
import type {
  CambioAplicadoAhora,
  CambioProgramado,
  VistaPreviaCambio,
} from "@/lib/precios/cambios";
import {
  TipoAjustePrecio,
  TipoRedondeo,
  TipoObjetivo,
} from "@/lib/validations/actualizar-precios.schema";
import {
  calcularCambio,
  type RenglonCambioPrecio,
} from "@/lib/precios/cambioPrecio";
import { Producto } from "@/lib/validations/producto.schema";
import { dynamicDataQueryOptions } from "@/lib/react-query/queryDefaults";
import { addToast } from "@heroui/react";

export interface FiltrosPrecios {
  q: string;
  marcaId: number | null;
  rubroId: number | null;
  estado: "activo" | "inactivo" | "todos";
}

export interface ReglaActualizacion {
  objetivo: TipoObjetivo;
  listaPrecioId: number | null;
  tipo: TipoAjustePrecio;
  valor: number;
  redondear: boolean;
  redondeoTipo: TipoRedondeo;
}

export interface PreviewResumen {
  articulos: number;
  precios: number;
  preciosConCambio: number;
}

export interface ProductoPreview extends Producto {
  PrecioCostoOriginal: number;
  EsSimulacion: boolean;
  PreciosListaOriginal: Producto["PreciosLista"];
}

/** Lo que se elige al confirmar. Sin fecha, se aplica en el momento (SPEC-PREC-001 D1). */
export interface OpcionesCambio {
  /** "AAAA-MM-DD" */
  vigenteDesde?: string;
  descripcion?: string;
  /** "Avisar a mis clientes": solo al programar. */
  aviso?: { audiencia: AudienciaManual; audienciaRefIds: number[] };
}

type PedidoCambio = ReglaActualizacion & OpcionesCambio & { articuloIds: number[] };
type RespuestaCambio =
  | Omit<CambioAplicadoAhora, "motivo">
  | Omit<CambioProgramado, "motivo">;

const URL_ACTUALIZAR = "/api/precios/actualizar-masivo";

/** Error de la API, con el motivo de cada artículo si lo informa. */
export class ErrorCambioPrecio extends Error {
  constructor(
    mensaje: string,
    readonly detalles: string[] = [],
  ) {
    super(mensaje);
  }
}

/**
 * Los errores llegan como `{ error: { message } }` o `{ error: "texto", detalles }`.
 * `sinRespuesta`: qué decir si se cortó la conexión o no contestó la API.
 */
async function enviar<T>(url: string, init: RequestInit, sinRespuesta: string): Promise<T> {
  let res: Response;
  let cuerpo: any;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
    cuerpo = await res.json();
  } catch {
    throw new ErrorCambioPrecio(sinRespuesta);
  }
  if (res.ok) return cuerpo;
  const error = cuerpo?.error;
  const mensaje =
    error?.details?.issues?.[0]?.message ??
    error?.message ??
    (typeof error === "string" ? error : null);
  throw new ErrorCambioPrecio(
    mensaje || "Ocurrió un error inesperado.",
    Array.isArray(cuerpo?.detalles) ? cuerpo.detalles : [],
  );
}

/** Lo que el navegador no sabe: omitidos, cambios ya programados y alcance del aviso (PD7). */
export function useVistaPreviaCambio(pedido: PedidoCambio) {
  return useQuery<VistaPreviaCambio, ErrorCambioPrecio>({
    queryKey: ["vista-previa-cambio-precio", pedido],
    enabled: pedido.articuloIds.length > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      enviar(
        `${URL_ACTUALIZAR}/vista-previa`,
        { method: "POST", body: JSON.stringify(pedido), signal },
        "No pudimos conectarnos.",
      ),
  });
}

function textoResultado(r: RespuestaCambio): { title: string; description: string } {
  if ("vigenteDesde" in r) {
    const alcanzados = r.aviso?.estado === "ENVIADO" ? r.aviso.alcanzados : undefined;
    return {
      title: "Cambio programado",
      description:
        `El ${textoDia(r.vigenteDesde)} se actualizan los precios de ${plural(r.articulos, "artículo", "artículos")}.` +
        (alcanzados !== undefined
          ? ` El aviso le llegó a ${plural(alcanzados, "tienda", "tiendas")}.`
          : "") +
        " Lo ves en Cambios de precio.",
    };
  }
  return {
    title: "Actualización exitosa",
    description:
      r.cambioId === null
        ? "Los artículos ya tenían esos precios: no cambió ninguno."
        : `Se actualizaron ${plural(r.articulosActualizados, "artículo", "artículos")} y ${plural(r.preciosActualizados, "precio", "precios")}. Lo ves en Cambios de precio.`,
  };
}

function sonReglasIguales(
  izquierda: ReglaActualizacion | null,
  derecha: ReglaActualizacion,
) {
  if (!izquierda) return false;
  return (
    izquierda.objetivo === derecha.objetivo &&
    izquierda.listaPrecioId === derecha.listaPrecioId &&
    izquierda.tipo === derecha.tipo &&
    izquierda.valor === derecha.valor &&
    izquierda.redondear === derecha.redondear &&
    izquierda.redondeoTipo === derecha.redondeoTipo
  );
}

/**
 * Hook para gestionar la actualización masiva de precios.
 * Centraliza filtros, obtención de datos, previsualización y persistencia.
 */
export function useActualizarPrecios() {
  const queryClient = useQueryClient();
  const refrescarComunicados = useRefrescarComunicados();

  // ─── Estado de Filtros ──────────────────────────────────────────────────
  const [filtros, setFiltros] = useState<FiltrosPrecios>({
    q: "",
    marcaId: null,
    rubroId: null,
    estado: "activo",
  });

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(9999);

  const handleSetLimit = (newLimit: number) => {
    setLimit(newLimit);
    setPage(1);
  };

  // ─── Estado de la Regla de Ajuste ────────────────────────────────────────
  const [regla, setRegla] = useState<ReglaActualizacion>({
    objetivo: "costo",
    listaPrecioId: null,
    tipo: "incremento_porcentaje",
    valor: 0,
    redondear: false,
    redondeoTipo: "none",
  });

  // ─── Estado de la UI ─────────────────────────────────────────────────────
  const [previewModo, setPreviewModo] = useState(false);
  const [previewRegla, setPreviewRegla] = useState<ReglaActualizacion | null>(
    null,
  );
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());

  const previewEstaActualizada = useMemo(
    () => previewModo && sonReglasIguales(previewRegla, regla),
    [previewModo, previewRegla, regla],
  );

  // ─── Query: Obtener artículos con precios ────────────────────────────────
  const query = useQuery({
    queryKey: ["articulos-con-precios", filtros, page, limit],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (filtros.q) params.append("q", filtros.q);
      if (filtros.marcaId) params.append("marcaId", String(filtros.marcaId));
      if (filtros.rubroId) params.append("rubroId", String(filtros.rubroId));
      params.append("estado", filtros.estado);
      params.append("page", String(page));
      params.append("limit", String(limit));

      const res = await fetch(
        `/api/productos/con-precios?${params.toString()}`,
        { signal },
      );
      if (!res.ok) throw new Error("Error al cargar artículos con precios");
      return res.json();
    },
    ...dynamicDataQueryOptions,
  });

  const articulosBase = useMemo<Producto[]>(
    () => query.data?.data ?? [],
    [query.data],
  );

  // ─── Mutation: Aplicar cambios ──────────────────────────────────────────
  const mutation = useMutation({
    mutationFn: (pedido: PedidoCambio) =>
      enviar<RespuestaCambio>(
        URL_ACTUALIZAR,
        { method: "PATCH", body: JSON.stringify(pedido) },
        // Repetir a ciegas podría aplicar el ajuste dos veces
        "No pudimos confirmar si el cambio se guardó. Revisalo en Cambios de precio antes de probar de nuevo.",
      ),
    onSuccess: (data) => {
      addToast({ ...textoResultado(data), color: "success" });
      const aviso = "aviso" in data ? data.aviso : null;
      if (aviso?.problema) {
        addToast({
          title: "Revisá el aviso a tus clientes",
          description: aviso.problema,
          color: "warning",
          timeout: 12_000,
        });
      }
      if (aviso) refrescarComunicados();
      void queryClient.invalidateQueries({ queryKey: ["cambios-precio"] });
      // Invalidar caches
      queryClient.removeQueries({ queryKey: ["articulos-con-precios"] });
      queryClient.removeQueries({ queryKey: ["productos-generic"] });
      queryClient.removeQueries({ queryKey: ["producto-detail"] });
      // Limpiar selección
      setSeleccionados(new Set());
      setPreviewModo(false);
    },
  });

  // ─── Lógica de Previsualización (Client-side) ───────────────────────────

  const articulosPreview = useMemo<ProductoPreview[]>(() => {
    const base = articulosBase.map((articulo) => ({
      ...articulo,
      PrecioCostoOriginal: articulo.PrecioCosto,
      EsSimulacion: false,
      PreciosListaOriginal: articulo.PreciosLista,
    }));

    if (!previewModo || !previewRegla) return base;

    // Mismo cálculo que el servidor
    const { renglones } = calcularCambio({
      articulos: articulosBase.map((a) => ({
        id: a.Id,
        costo: a.PrecioCosto,
        listas: a.PreciosLista.map((pl) => ({
          listaPrecioId: pl.ListaPrecioId,
          porcentaje: pl.PorcentajeGanancia,
          precio: pl.PrecioFinal,
        })),
      })),
      regla: previewRegla,
    });

    // Artículo → lista (null = costo) → renglón
    const porArticulo = new Map<
      number,
      Map<number | null, RenglonCambioPrecio<number>>
    >();
    for (const renglon of renglones) {
      const listas = porArticulo.get(renglon.articuloId) ?? new Map();
      listas.set(renglon.listaPrecioId, renglon);
      porArticulo.set(renglon.articuloId, listas);
    }

    return base.map((articulo) => {
      const cambios = porArticulo.get(articulo.Id);
      const costo = cambios?.get(null);
      // En listas, un artículo con costo cuenta como simulado aunque ninguna
      // de sus listas cambie; sin costo, se omite.
      const simulado =
        previewRegla.objetivo === "costo" ? !!costo : articulo.PrecioCosto > 0;
      if (!simulado) return articulo;

      return {
        ...articulo,
        EsSimulacion: true,
        PrecioCosto: costo?.precioNuevo ?? articulo.PrecioCosto,
        PreciosLista: articulo.PreciosLista.map((pl) => {
          const cambio = cambios?.get(pl.ListaPrecioId);
          if (!cambio) return pl;
          return {
            ...pl,
            PorcentajeGanancia: cambio.porcentajeNuevo ?? pl.PorcentajeGanancia,
            PrecioFinal: cambio.precioNuevo,
          };
        }),
      };
    });
  }, [articulosBase, previewModo, previewRegla]);

  // El resumen se deriva directamente del snapshot ya calculado
  const previewResumen = useMemo<PreviewResumen>(() => {
    if (!previewModo || !previewRegla) {
      return { articulos: 0, precios: 0, preciosConCambio: 0 };
    }

    let articulosConPreview = 0;
    let preciosPreview = 0;
    let preciosConCambio = 0;

    for (const art of articulosPreview) {
      if (!art.EsSimulacion) continue;
      articulosConPreview++;
      for (const pl of art.PreciosLista) {
        const original = art.PreciosListaOriginal?.find(
          (p) => p.ListaPrecioId === pl.ListaPrecioId,
        );
        if (!original) continue;
        preciosPreview++;
        if (pl.PrecioFinal !== original.PrecioFinal) preciosConCambio++;
      }
    }

    return {
      articulos: articulosConPreview,
      precios: preciosPreview,
      preciosConCambio,
    };
  }, [articulosPreview, previewModo, previewRegla]);

  // ─── Acciones ───────────────────────────────────────────────────────────

  const toggleSeleccion = useCallback((id: string) => {
    setSeleccionados((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const seleccionarTodos = useCallback((ids: string[]) => {
    setSeleccionados(new Set(ids));
  }, []);

  const generarVistaPrevia = useCallback(() => {
    if (articulosBase.length === 0) {
      addToast({
        title: "Sin artículos para previsualizar",
        description:
          "La grilla no tiene datos cargados con los filtros actuales.",
        color: "warning",
      });
      return;
    }

    if (regla.objetivo === "lista_especifica" && !regla.listaPrecioId) {
      addToast({
        title: "Seleccioná una lista de precios",
        description: "Debés elegir qué lista de precios actualizar.",
        color: "warning",
      });
      return;
    }

    setPreviewRegla({ ...regla });
    setPreviewModo(true);
  }, [articulosBase, regla]);

  const limpiarVistaPrevia = useCallback(() => {
    setPreviewModo(false);
    setPreviewRegla(null);
  }, []);

  /** Lanza `ErrorCambioPrecio` si falla: lo muestra el modal, que sigue abierto. */
  const aplicarASeleccionados = async (opciones: OpcionesCambio = {}) => {
    if (seleccionados.size === 0) {
      addToast({
        title: "Atención",
        description: "No hay artículos seleccionados.",
        color: "warning",
      });
      return;
    }

    if (!previewEstaActualizada) {
      addToast({
        title: "Genera la vista previa",
        description: "Revisá la vista previa antes de aplicar los cambios.",
        color: "warning",
      });
      return;
    }

    if (regla.objetivo === "lista_especifica" && !regla.listaPrecioId) {
      addToast({
        title: "Seleccioná una lista de precios",
        description: "Debés elegir qué lista de precios actualizar.",
        color: "warning",
      });
      return;
    }

    await mutation.mutateAsync({
      ...regla,
      ...opciones,
      articuloIds: Array.from(seleccionados).map(Number),
    });
  };

  const toggleFiltro = (key: keyof FiltrosPrecios, value: any) => {
    setFiltros((prev) => ({ ...prev, [key]: value }));
    setPage(1);
    setSeleccionados(new Set()); // Limpiar selección al filtrar
  };

  return {
    // Estado
    filtros,
    setFiltros: toggleFiltro,
    articulos: articulosBase,
    articulosPreview,
    pagination: query.data?.pagination || {
      total: 0,
      page: 1,
      limit,
      totalPages: 1,
    },
    isLoading: query.isLoading,
    page,
    setPage,
    limit,
    setLimit: handleSetLimit,

    // Regla y Preview
    regla,
    setRegla,
    previewModo,
    previewEstaActualizada,
    previewResumen,
    generarVistaPrevia,
    limpiarVistaPrevia,

    // Selección
    seleccionados,
    toggleSeleccion,
    seleccionarTodos,

    // Mutación
    aplicarASeleccionados,
    isApplying: mutation.isPending,
  };
}
