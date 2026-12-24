import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";

/**
 * Cálculo de la fecha estimada de entrega (SPEC-PROV-007, D4, D5, D11).
 * Función pura: no toca la base. Todo se mide en días calendario de hora Argentina
 * ("AAAA-MM-DD"), nunca sumando horas a un Date en UTC (R2).
 */

const ZONA_AR = "America/Argentina/Buenos_Aires";
/** Tope de búsqueda del primer día de reparto (D4). */
const MAX_DIAS_BUSQUEDA = 60;

const NOMBRES_DIA = [
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
  "domingo",
];

export type FormaEntrega = "REPARTO" | "RETIRO";

export type TipoFechaEntrega =
  | "ZONA"
  | "FUERA_DE_ZONA"
  | "SIN_FECHA"
  | "RETIRO"
  | "SIN_ZONAS";

export interface ZonaEntrada {
  id: number;
  nombre: string;
  /** 1 = lunes … 7 = domingo */
  diasReparto: number[];
  localidadIds: number[];
}

export interface PerfilEntrada {
  /** "HH:mm" en hora Argentina; null = sin corte */
  horarioCorte: string | null;
  /** Días corridos de preparación */
  diasPreparacion: number;
  /** null = fuera de zona no se estima */
  diasEntregaFueraZona: number | null;
}

export interface EntradaFechaEntrega {
  ahora: Date;
  localidadId: number | null;
  formaEntrega?: FormaEntrega;
  zonas: ZonaEntrada[];
  perfil: PerfilEntrada;
  /** Fechas "AAAA-MM-DD" en las que el proveedor no reparte ni atiende */
  fechasSinReparto: string[];
}

export interface ResultadoFechaEntrega {
  /** "AAAA-MM-DD" o null si no hay fecha */
  fecha: string | null;
  zonaId: number | null;
  zonaNombre: string | null;
  tipo: TipoFechaEntrega;
  /** Horario de corte "HH:mm" del proveedor (null = sin corte) */
  corte: string | null;
  /** Días de reparto de la zona (1 = lunes … 7 = domingo); null sin zona */
  diasReparto: number[] | null;
  /** true si hay corte y `ahora` (hora AR) es estrictamente anterior */
  antesDelCorte: boolean;
}

/** Fecha "AAAA-MM-DD" y minutos desde la medianoche de `ahora` en hora Argentina. */
function momentoArgentina(ahora: Date): { dia: string; minutos: number } {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONA_AR,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(ahora);
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? 0);
  const minuto = Number(partes.find((p) => p.type === "minute")?.value ?? 0);
  return { dia: fechaArgentina(ahora), minutos: (hora % 24) * 60 + minuto };
}

/** Minutos desde la medianoche de un "HH:mm"; null si está vacío o es inválido. */
function minutosDeCorte(corte: string | null): number | null {
  if (!corte) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(corte.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Día de la semana de un "AAAA-MM-DD": 1 = lunes … 7 = domingo. */
function diaDeSemana(fecha: string): number {
  const [a, m, d] = fecha.split("-").map(Number);
  const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0 = domingo
  return dow === 0 ? 7 : dow;
}

/**
 * Calcula la fecha estimada de entrega (o de retiro).
 * - Día base: hoy (hora AR) si no hay corte o es antes del corte; si no, mañana.
 * - RETIRO (D11): base + preparación, corrida al próximo día que no sea sin reparto.
 * - REPARTO con zona (D4): primer día de reparto de la zona desde base + preparación.
 * - REPARTO fuera de zona (D5): base + días fuera de zona, o sin fecha.
 * - REPARTO sin zonas (D6, D13): sin fecha.
 */
export function calcularFechaEntrega(
  entrada: EntradaFechaEntrega
): ResultadoFechaEntrega {
  const { ahora, localidadId, zonas, perfil } = entrada;
  const formaEntrega = entrada.formaEntrega ?? "REPARTO";
  const sinReparto = new Set(entrada.fechasSinReparto);

  const { dia: hoy, minutos } = momentoArgentina(ahora);
  const corteMin = minutosDeCorte(perfil.horarioCorte);
  const corte = corteMin === null ? null : perfil.horarioCorte;
  // El corte es estricto: a la hora en punto ya es después
  const antesDelCorte = corteMin !== null && minutos < corteMin;
  const diaBase = corteMin === null || antesDelCorte ? hoy : sumarDias(hoy, 1);

  const resultado = (
    parcial: Partial<ResultadoFechaEntrega> & { tipo: TipoFechaEntrega }
  ): ResultadoFechaEntrega => ({
    fecha: null,
    zonaId: null,
    zonaNombre: null,
    corte,
    diasReparto: null,
    antesDelCorte,
    ...parcial,
  });

  const diasPrep = Math.max(0, Math.trunc(perfil.diasPreparacion || 0));
  const desde = sumarDias(diaBase, diasPrep);

  // D11: el retiro ignora zonas y días de reparto
  if (formaEntrega === "RETIRO") {
    for (let i = 0; i < MAX_DIAS_BUSQUEDA; i++) {
      const dia = sumarDias(desde, i);
      if (!sinReparto.has(dia)) return resultado({ tipo: "RETIRO", fecha: dia });
    }
    return resultado({ tipo: "RETIRO" });
  }

  // D6/D13: sin zonas no hay fecha de reparto, aunque haya días fuera de zona
  if (zonas.length === 0) return resultado({ tipo: "SIN_ZONAS" });

  const zona =
    localidadId === null
      ? undefined
      : zonas.find((z) => z.localidadIds.includes(localidadId));

  // D5: localidad fuera de las zonas
  if (!zona) {
    const dias = perfil.diasEntregaFueraZona;
    if (dias === null || dias === undefined) return resultado({ tipo: "SIN_FECHA" });
    return resultado({
      tipo: "FUERA_DE_ZONA",
      fecha: sumarDias(diaBase, Math.max(0, Math.trunc(dias))),
    });
  }

  // D4: primer día de reparto de la zona que no sea fecha sin reparto
  const diasReparto = [...new Set(zona.diasReparto)].sort((a, b) => a - b);
  const base = {
    zonaId: zona.id,
    zonaNombre: zona.nombre,
    diasReparto,
  };
  for (let i = 0; i < MAX_DIAS_BUSQUEDA; i++) {
    const dia = sumarDias(desde, i);
    if (diasReparto.includes(diaDeSemana(dia)) && !sinReparto.has(dia)) {
      return resultado({ ...base, tipo: "ZONA", fecha: dia });
    }
  }
  // La zona existe pero no se halló día de reparto en 60 días
  return resultado({ ...base, tipo: "SIN_FECHA" });
}

// ─── Textos ──────────────────────────────────────────────────────────────────

/** Plazo fuera de zona: 0 → "Entrega en el día"; 1 → "1 día"; N → "N días". */
export function textoEntregaFueraZona(dias: number): string {
  if (dias <= 0) return "Entrega en el día";
  return dias === 1 ? "1 día" : `${dias} días`;
}

/** "2026-12-11" → "viernes 11/12". */
export function textoDia(fecha: string): string {
  const [, mes, dia] = fecha.split("-").map(Number);
  return `${NOMBRES_DIA[diaDeSemana(fecha) - 1]} ${dia}/${mes}`;
}

/** [2, 5] → "martes y viernes"; [1, 3, 5] → "lunes, miércoles y viernes". */
export function textoDiasReparto(dias: number[]): string {
  const nombres = [...new Set(dias)]
    .filter((d) => d >= 1 && d <= 7)
    .sort((a, b) => a - b)
    .map((d) => NOMBRES_DIA[d - 1]);
  if (nombres.length <= 1) return nombres[0] ?? "";
  return `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

/** "18:00" → "18 h"; "18:30" → "18:30 h". */
function textoCorte(corte: string): string {
  const [h, m] = corte.split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)}:${m} h`;
}

/** Texto de la entrega en el carrito (D7, D11). null si no corresponde mostrar nada. */
export function textoCarrito(
  r: ResultadoFechaEntrega,
  opciones: { sucursalRetiro?: string } = {}
): string | null {
  switch (r.tipo) {
    case "ZONA":
      if (!r.fecha) return null;
      return r.corte && r.antesDelCorte
        ? `Si pedís antes de las ${textoCorte(r.corte)}, te llega el ${textoDia(r.fecha)}`
        : `Te llega el ${textoDia(r.fecha)}`;
    case "FUERA_DE_ZONA":
      return r.fecha
        ? `Fuera de las zonas de reparto: fecha aproximada, ${textoDia(r.fecha)}`
        : "Fuera de las zonas de reparto: consultá con el proveedor";
    case "SIN_FECHA":
      // Con zona pero sin día de reparto en 60 días no es "fuera de zona"
      return r.zonaId !== null
        ? "Consultá con el proveedor la fecha de entrega"
        : "Fuera de las zonas de reparto: consultá con el proveedor";
    case "RETIRO":
      return r.fecha
        ? `Listo para retirar en ${opciones.sucursalRetiro?.trim() || "el local"} desde el ${textoDia(r.fecha)}`
        : null;
    case "SIN_ZONAS":
      return null;
  }
}

/** Texto de la entrega en un pedido ("Mis pedidos", bandeja, detalle). */
export function textoPedido(p: {
  fecha: string | null;
  formaEntrega: FormaEntrega;
  zonaId: number | null;
}): string | null {
  if (!p.fecha) return null;
  if (p.formaEntrega === "RETIRO") return `Para retirar desde el ${textoDia(p.fecha)}`;
  return p.zonaId !== null
    ? `Entrega estimada: ${textoDia(p.fecha)}`
    : `Entrega estimada: ${textoDia(p.fecha)} (aproximada)`;
}

/** Texto de la página del proveedor para la tienda (D14). */
export function textoZonaTienda(r: ResultadoFechaEntrega): string | null {
  if (r.tipo === "ZONA" || (r.tipo === "SIN_FECHA" && r.zonaId !== null)) {
    if (!r.diasReparto?.length) return null;
    const base = `Reparte en tu zona: ${textoDiasReparto(r.diasReparto)}`;
    return r.corte ? `${base} · Corte ${textoCorte(r.corte)}` : base;
  }
  if (r.tipo === "FUERA_DE_ZONA" || r.tipo === "SIN_FECHA") {
    return "Tu localidad está fuera de sus zonas de reparto";
  }
  return null;
}

/** Detalle del historial al correrse la fecha: "Del viernes 11/12 al martes 15/12". */
export function textoCambioFecha(anterior: string, nueva: string): string {
  return `Del ${textoDia(anterior)} al ${textoDia(nueva)}`;
}

/**
 * ¿`nueva` es posterior a `actual`? Para la regla "solo para adelante" (R5).
 * Sin fecha nueva no hay corrimiento; sin fecha actual, cualquier fecha cuenta.
 */
export function esPosterior(nueva: string | null, actual: string | null): boolean {
  if (!nueva) return false;
  if (!actual) return true;
  return nueva > actual; // "AAAA-MM-DD" ordena como texto
}
