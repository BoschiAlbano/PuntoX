// Argentina no tiene horario de verano: el offset es fijo (UTC-3).
const OFFSET_AR = "-03:00";
const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Interpreta el inicio de un rango de fechas recibido por query string.
 * Un valor "YYYY-MM-DD" (lo que envían los filtros de la UI) es el comienzo de ese día en Argentina.
 */
export function parseFechaDesde(valor: string): Date {
  return SOLO_FECHA.test(valor)
    ? new Date(`${valor}T00:00:00.000${OFFSET_AR}`)
    : new Date(valor);
}

/**
 * Interpreta el fin de un rango de fechas recibido por query string.
 * Un valor "YYYY-MM-DD" incluye TODO ese día (hasta 23:59:59.999 en Argentina); sin esto,
 * `lte: new Date("2026-10-22")` corta a medianoche y excluye las ventas del último día.
 */
export function parseFechaHasta(valor: string): Date {
  return SOLO_FECHA.test(valor)
    ? new Date(`${valor}T23:59:59.999${OFFSET_AR}`)
    : new Date(valor);
}

const ZONA_AR = "America/Argentina/Buenos_Aires";

/** Fecha calendario (YYYY-MM-DD) de `fecha` en hora de Argentina. */
export function fechaArgentina(fecha: Date): string {
  // en-CA formatea como YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_AR,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(fecha);
}

/** Suma días a una fecha "YYYY-MM-DD" (sin depender de la zona del servidor). */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Lee una columna `@db.Date` como "AAAA-MM-DD". Prisma la devuelve a medianoche UTC:
 * NO usar `fechaArgentina()` acá, que restaría tres horas y daría el día anterior.
 */
export function fechaDbAString(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Arma el valor para guardar en una columna `@db.Date` desde un "AAAA-MM-DD". */
export function fechaStringADb(fecha: string): Date {
  const d = SOLO_FECHA.test(fecha) ? new Date(`${fecha}T00:00:00.000Z`) : null;
  // Rechaza también días que no existen (2026-02-30), que Date corre al mes siguiente
  if (!d || Number.isNaN(d.getTime()) || fechaDbAString(d) !== fecha) {
    throw new Error(`Fecha inválida: se esperaba AAAA-MM-DD y llegó "${fecha}"`);
  }
  return d;
}

/**
 * Un día completo en hora Argentina: `desde` inclusive, `hasta` exclusivo.
 * `dias` corre el día (−1 = ayer). El servidor (Vercel) está en UTC: sin esto,
 * "hoy" terminaba a las 21 h de Argentina.
 */
export function rangoDiaArgentina(ahora: Date = new Date(), dias = 0) {
  const fecha = sumarDias(fechaArgentina(ahora), dias);
  return {
    fecha,
    desde: parseFechaDesde(fecha),
    hasta: parseFechaDesde(sumarDias(fecha, 1)),
  };
}

/** Un mes calendario en hora Argentina (`meses` −1 = mes anterior). */
export function rangoMesArgentina(ahora: Date = new Date(), meses = 0) {
  const [anio, mes] = fechaArgentina(ahora).split("-").map(Number);
  const inicio = new Date(Date.UTC(anio, mes - 1 + meses, 1));
  const fin = new Date(Date.UTC(anio, mes + meses, 1));
  return {
    desde: parseFechaDesde(inicio.toISOString().slice(0, 10)),
    hasta: parseFechaDesde(fin.toISOString().slice(0, 10)),
  };
}
