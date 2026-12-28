/**
 * Ruta del día del preventista (SPEC-CALLE-001 D8, R6). Funciones puras: no leen la base ni el
 * reloj. Las fechas son "AAAA-MM-DD" en hora Argentina (`rangoFechas.ts`).
 */

export const FRECUENCIAS = [1, 2, 4] as const;
export type Frecuencia = (typeof FRECUENCIAS)[number];

const MS_POR_DIA = 86_400_000;

/** Lo que hace falta de un cliente para saber si toca y en qué lugar. */
export interface ClienteDeRuta {
  id: number;
  /** 1 = lunes … 7 = domingo */
  diasVisita: readonly number[];
  frecuenciaSemanas: number;
  /** Desde cuándo se cuenta la frecuencia */
  fechaReferencia: string;
  ordenRuta: number | null;
  direccion: string;
}

/** Días desde 1970 de una fecha "AAAA-MM-DD" (sin husos: la fecha ya es la de Argentina). */
function numeroDeDia(fecha: string): number {
  return Math.round(Date.parse(`${fecha}T00:00:00Z`) / MS_POR_DIA);
}

const fechaDeNumero = (n: number) => new Date(n * MS_POR_DIA).toISOString().slice(0, 10);

/** 1 = lunes … 7 = domingo. */
export function diaDeSemana(fecha: string): number {
  // El 01/01/1970 fue jueves (4)
  return ((((numeroDeDia(fecha) + 3) % 7) + 7) % 7) + 1;
}

/** Número de semana de lunes a domingo, para contar cuántas pasaron entre dos fechas. */
function numeroDeSemana(fecha: string): number {
  return Math.floor((numeroDeDia(fecha) + 3) / 7);
}

/**
 * ¿Le toca visita ese día? Tiene que ser uno de sus días y, por frecuencia, su semana. Las
 * semanas van de lunes a domingo (C3): lunes y jueves cada 2 semanas caen en la misma. Antes de
 * la fecha de referencia no hay visitas.
 */
export function tocaVisita(
  c: Pick<ClienteDeRuta, "diasVisita" | "frecuenciaSemanas" | "fechaReferencia">,
  fecha: string,
): boolean {
  if (fecha < c.fechaReferencia) return false;
  if (!c.diasVisita.includes(diaDeSemana(fecha))) return false;
  const semanas = numeroDeSemana(fecha) - numeroDeSemana(c.fechaReferencia);
  return semanas % Math.max(1, c.frecuenciaSemanas) === 0;
}

/** Orden de la ruta: por número, después por dirección; quien no tiene número va al final. */
export function compararEnRuta(
  a: Pick<ClienteDeRuta, "id" | "ordenRuta" | "direccion">,
  b: Pick<ClienteDeRuta, "id" | "ordenRuta" | "direccion">,
): number {
  const orden = (a.ordenRuta ?? Infinity) - (b.ordenRuta ?? Infinity);
  if (orden !== 0 && !Number.isNaN(orden)) return orden;
  return (
    a.direccion.localeCompare(b.direccion, "es", { sensitivity: "base", numeric: true }) ||
    a.id - b.id
  );
}

/** Los clientes de la cartera que se visitan en `fecha`, en el orden de la ruta. */
export function rutaDelDia<T extends ClienteDeRuta>(clientes: readonly T[], fecha: string): T[] {
  return clientes.filter((c) => tocaVisita(c, fecha)).sort(compararEnRuta);
}

/**
 * Próximo día de visita desde `desde` (incluido): la fecha de referencia que se propone. Sin
 * días de visita, el mismo `desde`.
 */
export function proximaVisita(diasVisita: readonly number[], desde: string): string {
  const inicio = numeroDeDia(desde);
  for (let i = 0; i < 7; i++) {
    const fecha = fechaDeNumero(inicio + i);
    if (diasVisita.includes(diaDeSemana(fecha))) return fecha;
  }
  return desde;
}

/**
 * Números nuevos para una ruta reordenada (C2). `cartera` son todos los clientes del
 * preventista; `ids`, los de la ruta en el orden nuevo. Los de la ruta se intercambian los
 * lugares que ya ocupaban, así los que se visitan otros días conservan su posición. Devuelve
 * solo los que cambian.
 */
export function reordenar(
  cartera: readonly Pick<ClienteDeRuta, "id" | "ordenRuta" | "direccion">[],
  ids: readonly number[],
): { id: number; ordenRuta: number }[] {
  const enRuta = new Set(ids);
  const siguientes = [...ids];
  const actual = new Map(cartera.map((c) => [c.id, c.ordenRuta]));
  return [...cartera]
    .sort(compararEnRuta)
    .map((c, i) => ({ id: enRuta.has(c.id) ? siguientes.shift()! : c.id, ordenRuta: i + 1 }))
    .filter((c) => actual.get(c.id) !== c.ordenRuta);
}
