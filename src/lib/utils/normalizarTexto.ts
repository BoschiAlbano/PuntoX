/**
 * Forma de comparar nombres cargados a mano: "  Librería " y "libreria" son
 * el mismo (sin mayúsculas, acentos ni espacios repetidos).
 */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}
