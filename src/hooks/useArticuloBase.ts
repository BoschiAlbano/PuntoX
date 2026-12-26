"use client";

/**
 * Buscar en la base común de artículos y copiar uno en "Nuevo artículo" (SPEC-ART-001 T6;
 * plan §7, PD10, PD13).
 *
 * Copiar solo completa el formulario: no crea nada hasta guardar, y nunca toca costo, precio ni
 * stock.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useQuery } from "@tanstack/react-query";
import type { ArticuloPropio, ResultadoArticuloBase } from "@/lib/articulosBase/busqueda";
import {
  armarPropuesta,
  type CatalogosComercio,
  type PropuestaCopia,
  type PropuestaReferencia,
} from "@/lib/articulosBase/copia";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";
import type { Producto } from "@/lib/validations/producto.schema";
import { useDebounce } from "./useDebounce";

interface RespuestaBusqueda {
  data: ResultadoArticuloBase[];
  articuloPropio?: ArticuloPropio | null;
}

type Datos = Partial<Producto>;

const MIN_LETRAS = 3;
const MIN_DIGITOS_CODIGO = 8;

export const esCodigo = (texto: string) =>
  /^\d+$/.test(texto) && texto.length >= MIN_DIGITOS_CODIGO;

async function buscar(parametro: "codigoBarra" | "q", valor: string): Promise<RespuestaBusqueda> {
  const res = await fetch(`/api/articulos-base?${parametro}=${encodeURIComponent(valor)}`);
  if (!res.ok) throw new Error("No se pudo buscar en la base común");
  return res.json();
}

/** Resultados mientras se escribe: por código si son solo dígitos, si no por nombre o marca. */
export function useBusquedaArticuloBase(texto: string) {
  const limpio = useDebounce(texto.trim(), 400);
  const porCodigo = esCodigo(limpio);
  const activa =
    porCodigo || normalizarTexto(limpio).replaceAll(" ", "").length >= MIN_LETRAS;
  const consulta = useQuery({
    queryKey: ["articulos-base", limpio],
    queryFn: () => buscar(porCodigo ? "codigoBarra" : "q", limpio),
    enabled: activa,
    retry: false,
    staleTime: 30_000,
  });
  return {
    /** Lo que se buscó, que puede ir un instante atrás de lo escrito. */
    buscado: activa ? limpio : "",
    resultados: activa ? (consulta.data?.data ?? []) : [],
    articuloPropio: activa ? (consulta.data?.articuloPropio ?? null) : null,
    buscando: activa && consulta.isLoading,
    fallo: activa && consulta.isError,
  };
}

/** Lo que dejó la última copia: si sigue igual, no es algo que haya escrito el usuario. */
export type Copiado = Pick<
  Datos,
  "Descripcion" | "TipoVenta" | "MarcaId" | "RubroId" | "UnidadMedidaId" | "IvaId"
>;

const CAMPOS_ESCRITOS = ["Descripcion", "MarcaId", "RubroId", "UnidadMedidaId", "IvaId"] as const;

/** El código solo no cuenta: es lo que se escanea para buscar. */
export function hayDatosEscritos(datos: Datos, copiado: Copiado): boolean {
  return CAMPOS_ESCRITOS.some((campo) => datos[campo] && datos[campo] !== copiado[campo]);
}

/**
 * Los datos del formulario con la propuesta aplicada. Lo que la entrada no trae se conserva si lo
 * escribió el usuario, y se vacía si venía de una copia anterior.
 */
export function aplicarPropuesta(
  previo: Datos,
  propuesta: PropuestaCopia,
  copiado: Copiado,
): Datos {
  const conservar = <C extends keyof Copiado>(campo: C, vacio: Copiado[C]) =>
    previo[campo] === copiado[campo] ? vacio : previo[campo];
  const id = (r: PropuestaReferencia, campo: "MarcaId" | "RubroId" | "UnidadMedidaId") =>
    r.tipo === "EXISTENTE" ? r.id : r.tipo === "CREAR" ? 0 : conservar(campo, 0);
  const nueva = (r: PropuestaReferencia) => (r.tipo === "CREAR" ? r.nombre : undefined);

  return {
    ...previo,
    CodigoBarra: propuesta.codigoBarra,
    CodigoBarraGenerado: false,
    Descripcion: propuesta.descripcion ?? conservar("Descripcion", ""),
    TipoVenta: propuesta.tipoVenta ?? conservar("TipoVenta", "UNIDAD"),
    MarcaId: id(propuesta.marca, "MarcaId"),
    MarcaNueva: nueva(propuesta.marca),
    RubroId: id(propuesta.rubro, "RubroId"),
    RubroNuevo: nueva(propuesta.rubro),
    UnidadMedidaId: id(propuesta.unidad, "UnidadMedidaId"),
    UnidadNueva: nueva(propuesta.unidad),
    IvaId: propuesta.ivaId ?? conservar("IvaId", 0),
  };
}

/** Solo lo que puso la copia, para reconocerlo después. */
function loCopiado(propuesta: PropuestaCopia): Copiado {
  const id = (r: PropuestaReferencia) => (r.tipo === "EXISTENTE" ? r.id : undefined);
  return {
    Descripcion: propuesta.descripcion ?? undefined,
    TipoVenta: propuesta.tipoVenta ?? undefined,
    MarcaId: id(propuesta.marca),
    RubroId: id(propuesta.rubro),
    UnidadMedidaId: id(propuesta.unidad),
    IvaId: propuesta.ivaId ?? undefined,
  };
}

const conDato = (r: PropuestaReferencia) => r.tipo === "EXISTENTE" || r.tipo === "CREAR";

function resumen(propuesta: PropuestaCopia) {
  const referencias = [
    ["marca", propuesta.marca],
    ["rubro", propuesta.rubro],
    ["unidad de medida", propuesta.unidad],
  ] as const;
  return {
    completados: [
      "código de barras",
      ...(propuesta.descripcion ? ["descripción"] : []),
      ...referencias.filter(([, r]) => conDato(r)).map(([nombre]) => nombre),
      ...(propuesta.tipoVenta ? ["tipo de venta"] : []),
      ...(propuesta.ivaId ? ["IVA"] : []),
    ],
    desactivadas: referencias.flatMap(([campo, r]) =>
      r.tipo === "DESACTIVADA" ? [{ campo, nombre: r.nombre }] : [],
    ),
  };
}

export interface ResumenCopia {
  completados: string[];
  /** Existen en el comercio pero están desactivadas: hay que reactivarlas o elegir otra. */
  desactivadas: { campo: string; nombre: string }[];
  foto: "SIN_FOTO" | "CARGANDO" | "LISTA" | "FALLO";
}

interface Opciones {
  datos: Datos;
  setDatos: Dispatch<SetStateAction<Datos>>;
  foto: string;
  setFoto: (base64: string) => void;
  /** Los ya cargados en el formulario, por si falla la lectura con los desactivados. */
  catalogos: CatalogosComercio;
  /** Después de completar: lleva el foco a Costo. */
  onCopiado: () => void;
}

export function useCopiaArticuloBase(opciones: Opciones) {
  const ultimas = useRef(opciones);
  useEffect(() => {
    ultimas.current = opciones;
  });

  const [ocupado, setOcupado] = useState(false);
  const [pendiente, setPendiente] = useState<{
    entrada: ResultadoArticuloBase;
    codigo: string;
  } | null>(null);
  const [yaLoTenes, setYaLoTenes] = useState<ArticuloPropio | null>(null);
  const [noEsta, setNoEsta] = useState(false);
  const [copia, setCopia] = useState<ResumenCopia | null>(null);
  const [ivaPorConfirmar, setIvaPorConfirmar] = useState(false);

  // Cada pedido lleva su turno: una respuesta de uno anterior se descarta
  const turno = useRef(0);
  const turnoFoto = useRef(0);
  const copiado = useRef<Copiado>({});
  const fotoCopiada = useRef("");

  /** Se escribió otro código o se empezó otra búsqueda: lo que estaba en curso ya no sirve. */
  const descartar = useCallback(() => {
    turno.current += 1;
    setOcupado(false);
    setYaLoTenes(null);
    setNoEsta(false);
  }, []);

  /** El usuario puso, quitó o buscó una foto: gana sobre la que se esté trayendo. */
  const fotoManual = useCallback(() => {
    turnoFoto.current += 1;
    setCopia((c) => (c?.foto === "CARGANDO" ? { ...c, foto: "SIN_FOTO" } : c));
  }, []);

  const traerFoto = async (codigo: string) => {
    const mio = ++turnoFoto.current;
    let imagen = "";
    try {
      const res = await fetch(`/api/productos/buscar-foto?codigoBarra=${encodeURIComponent(codigo)}`);
      const cuerpo = res.ok ? await res.json() : null;
      if (cuerpo?.found) imagen = cuerpo.imageBase64;
    } catch {
      // Sin foto se puede guardar igual
    }
    if (mio !== turnoFoto.current) return;
    if (imagen) {
      fotoCopiada.current = imagen;
      ultimas.current.setFoto(imagen);
    }
    setCopia((c) => c && { ...c, foto: imagen ? "LISTA" : "FALLO" });
  };

  const aplicar = async (entrada: ResultadoArticuloBase, codigo: string) => {
    const mio = ++turno.current;
    setOcupado(true);
    setYaLoTenes(null);
    setNoEsta(false);
    const catalogos = await leerCatalogos(ultimas.current.catalogos);
    if (mio !== turno.current) return;

    const propuesta = armarPropuesta({ ...entrada, CodigoBarra: codigo }, catalogos);
    const anterior = copiado.current;
    ultimas.current.setDatos((previo) => aplicarPropuesta(previo, propuesta, anterior));
    copiado.current = loCopiado(propuesta);
    setIvaPorConfirmar(propuesta.confirmarIva);
    setCopia({ ...resumen(propuesta), foto: entrada.ImageUrl ? "CARGANDO" : "SIN_FOTO" });

    // La foto de una copia anterior se va; una propia queda hasta que llegue la nueva
    if (fotoCopiada.current && ultimas.current.foto === fotoCopiada.current) {
      ultimas.current.setFoto("");
    }
    turnoFoto.current += 1;
    if (entrada.ImageUrl) void traerFoto(entrada.CodigoBarra);
    setOcupado(false);
    ultimas.current.onCopiado();
  };

  /** `codigo`: tal como se escaneó. Al elegir por nombre, el de la entrada. */
  const elegir = (entrada: ResultadoArticuloBase, codigo = entrada.CodigoBarra) => {
    descartar();
    if (entrada.ArticuloPropio) {
      setYaLoTenes(entrada.ArticuloPropio);
      return;
    }
    const { datos, foto } = ultimas.current;
    if (hayDatosEscritos(datos, copiado.current) || (foto && foto !== fotoCopiada.current)) {
      setPendiente({ entrada, codigo });
      return;
    }
    void aplicar(entrada, codigo);
  };

  /** Lector o cámara. Si no está o falla, el artículo se carga a mano como siempre. */
  const leerCodigo = async (codigo: string) => {
    const limpio = codigo.trim();
    if (!limpio) return;
    descartar();
    const mio = turno.current;
    setOcupado(true);
    try {
      const { data, articuloPropio } = await buscar("codigoBarra", limpio);
      if (mio !== turno.current) return;
      setOcupado(false);
      if (articuloPropio) setYaLoTenes(articuloPropio);
      else if (data[0]) elegir(data[0], limpio);
      else setNoEsta(true);
    } catch {
      if (mio === turno.current) setOcupado(false);
    }
  };

  return {
    ocupado,
    /** Hay algo sin terminar: todavía no se puede guardar. */
    bloqueaGuardar: ocupado || ivaPorConfirmar || copia?.foto === "CARGANDO",
    pendiente,
    yaLoTenes,
    noEsta,
    copia,
    ivaPorConfirmar,
    confirmarIva: () => setIvaPorConfirmar(false),
    elegir,
    leerCodigo,
    descartar,
    fotoManual,
    aceptarReemplazo: () => {
      if (!pendiente) return;
      setPendiente(null);
      void aplicar(pendiente.entrada, pendiente.codigo);
    },
    cancelarReemplazo: () => setPendiente(null),
  };
}

export type CopiaArticuloBase = ReturnType<typeof useCopiaArticuloBase>;

/** Marcas, rubros y unidades con los desactivados, para no proponer crear uno que ya existe. */
async function leerCatalogos(cargados: CatalogosComercio): Promise<CatalogosComercio> {
  const leer = async <T>(ruta: string, respaldo: T): Promise<T> => {
    try {
      const res = await fetch(ruta);
      if (!res.ok) return respaldo;
      return ((await res.json()).data as T) ?? respaldo;
    } catch {
      return respaldo;
    }
  };
  const [marcas, rubros, unidades, ivas] = await Promise.all([
    leer("/api/marcas?incluirInactivos=true", cargados.marcas),
    leer("/api/rubros?incluirInactivos=true", cargados.rubros),
    leer("/api/unidades-medidas?incluirInactivos=true", cargados.unidades),
    cargados.ivas.length > 0 ? cargados.ivas : leer("/api/ivas", cargados.ivas),
  ]);
  return { marcas, rubros, unidades, ivas };
}
