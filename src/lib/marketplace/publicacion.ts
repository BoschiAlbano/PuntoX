/**
 * Reglas de una publicación del proveedor (SPEC-PROV-004: R4, R5, D12, D15).
 * Funciones puras: sin Prisma ni red.
 */

/** R5: tope de `UnidadesPorBulto`, `CantidadMinima` y `MultiploVenta` (el piso es 1). */
export const CANTIDAD_MAXIMA = 100_000;
/** R5: largo máximo del nombre de la unidad de venta (`VarChar(30)`). */
export const NOMBRE_UNIDAD_MAXIMO = 30;
/** Largo máximo de la descripción larga (`VarChar(2000)`). */
export const DESCRIPCION_LARGA_MAXIMA = 2000;
/** Cuántos artículos o publicaciones se aceptan en una sola operación. */
export const MAXIMO_POR_LOTE = 500;

/** Textos de R4, D12 y D15 (los usan también las rutas y las pantallas). */
export const MOTIVOS = {
  SOLO_UNIDAD: "Por ahora solo se publican artículos por unidad",
  DADO_DE_BAJA: "El artículo está dado de baja",
  NO_EXISTE: "El artículo no existe",
  ARTICULO_DADO_DE_BAJA: "Artículo dado de baja",
  SIN_LISTAS: "No tenés listas de precios",
} as const;

/** Campos del artículo que importan para saber si se puede publicar. */
export type ArticuloPublicable = {
  EstaEliminado: boolean;
  /** `UNIDAD` o `PESO`. */
  TipoVenta: string;
  EsCombo: boolean;
};

/**
 * R4: motivo por el que un artículo no se puede publicar, o `null` si se puede.
 * `null`/`undefined` como artículo es "no existe" (también si es de otro comercio:
 * no se revela). Un artículo dado de baja gana sobre peso o combo.
 */
export function motivoNoPublicable(
  articulo: ArticuloPublicable | null | undefined,
): string | null {
  if (!articulo) return MOTIVOS.NO_EXISTE;
  if (articulo.EstaEliminado) return MOTIVOS.DADO_DE_BAJA;
  if (articulo.TipoVenta !== "UNIDAD" || articulo.EsCombo) return MOTIVOS.SOLO_UNIDAD;
  return null;
}

/** Entero de 1 a `CANTIDAD_MAXIMA`. */
function esCantidadValida(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA;
}

/**
 * R5: controla la cantidad mínima y el múltiplo (enteros de 1 a 100.000, con el
 * mínimo múltiplo del múltiplo). Devuelve el mensaje de error o `null` si está bien.
 */
export function validarCantidades(params: {
  cantidadMinima: number;
  multiploVenta: number;
}): string | null {
  const { cantidadMinima, multiploVenta } = params;
  if (!esCantidadValida(cantidadMinima)) {
    return `La cantidad mínima tiene que ser un número entero entre 1 y 100.000`;
  }
  if (!esCantidadValida(multiploVenta)) {
    return `El múltiplo de venta tiene que ser un número entero entre 1 y 100.000`;
  }
  if (cantidadMinima % multiploVenta !== 0) {
    return `La cantidad mínima tiene que ser múltiplo de ${multiploVenta}`;
  }
  return null;
}

/** Id de lista o de artículo: acepta bigint, número o texto y se compara como texto. */
type IdCualquiera = bigint | number | string;

/** Lista de precios con lo mínimo para resolver D12. */
export type ListaPrecioBase = {
  Id: IdCualquiera;
  Nombre: string;
  PorDefecto: boolean;
  EstaEliminado: boolean;
};

/**
 * D12: lista de precios que corresponde a un cliente, igual que el POS.
 *
 * 1. La lista del cliente, si no está dada de baja.
 * 2. Si no, la marcada por defecto (no eliminada).
 * 3. Si no, la primera no eliminada por nombre (comparación de texto estable).
 * 4. Si no hay ninguna, `null`.
 */
export function listaParaCliente<T extends ListaPrecioBase>(params: {
  listaCliente: T | null | undefined;
  listas: readonly T[];
}): T | null {
  const { listaCliente, listas } = params;
  if (listaCliente && !listaCliente.EstaEliminado) return listaCliente;

  const vigentes = listas.filter((l) => !l.EstaEliminado);
  const porDefecto = vigentes.find((l) => l.PorDefecto);
  if (porDefecto) return porDefecto;

  // Orden estable: por nombre (sin distinguir mayúsculas ni tildes) y, si empatan, por id.
  const ordenadas = [...vigentes].sort((a, b) => {
    const porNombre = a.Nombre.localeCompare(b.Nombre, "es", { sensitivity: "base" });
    if (porNombre !== 0) return porNombre;
    return String(a.Id).localeCompare(String(b.Id), "en", { numeric: true });
  });
  return ordenadas[0] ?? null;
}

export type TipoAviso = "SIN_PRECIO" | "DADO_DE_BAJA" | "NO_PUBLICABLE" | "SIN_LISTAS" | "SIN_CATEGORIA";

export type AvisoPublicacion = {
  tipo: TipoAviso;
  texto: string;
  /** Solo en `SIN_PRECIO`: la lista donde falta el precio. */
  listaId?: IdCualquiera;
};

/**
 * D15 y D12: avisos que ve el proveedor en una publicación.
 *
 * - `DADO_DE_BAJA`: "Artículo dado de baja".
 * - `NO_PUBLICABLE`: por peso o combo (si cambió después de publicarlo).
 * - `SIN_LISTAS`: "No tenés listas de precios" (y no se avisa lista por lista).
 * - `SIN_PRECIO`: un aviso por cada lista controlada donde no hay precio.
 * - `SIN_CATEGORIA`: lo agrega quien llama (ruta de publicaciones); esta función no lo calcula.
 */
export function avisosDePublicacion(params: {
  articulo: ArticuloPublicable;
  /** La lista por defecto y las de los clientes con vínculo visible (D15). */
  listasControladas: readonly { Id: IdCualquiera; Nombre: string }[];
  /** Ids de las listas donde el artículo SÍ tiene precio. */
  listasConPrecio: Iterable<IdCualquiera>;
  hayListas: boolean;
}): AvisoPublicacion[] {
  const { articulo, listasControladas, listasConPrecio, hayListas } = params;
  const avisos: AvisoPublicacion[] = [];

  if (articulo.EstaEliminado) {
    avisos.push({ tipo: "DADO_DE_BAJA", texto: MOTIVOS.ARTICULO_DADO_DE_BAJA });
  } else if (articulo.TipoVenta !== "UNIDAD" || articulo.EsCombo) {
    avisos.push({ tipo: "NO_PUBLICABLE", texto: MOTIVOS.SOLO_UNIDAD });
  }

  if (!hayListas) {
    avisos.push({ tipo: "SIN_LISTAS", texto: MOTIVOS.SIN_LISTAS });
    return avisos;
  }

  const conPrecio = new Set([...listasConPrecio].map(String));
  for (const lista of listasControladas) {
    if (!conPrecio.has(String(lista.Id))) {
      avisos.push({
        tipo: "SIN_PRECIO",
        texto: `Sin precio en la lista ${lista.Nombre}`,
        listaId: lista.Id,
      });
    }
  }
  return avisos;
}
