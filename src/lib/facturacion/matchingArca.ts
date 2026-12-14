import type { VoucherData } from "@/lib/services/arca.service";
import { aLista, type ResultGetCrudo } from "@/lib/services/wsfev1.client";

/**
 * Matching canónico entre el payload que PuntoX congeló y lo que ARCA devuelve en
 * `FECompConsultar` (SPEC-FISC-003 T07, §9.2 de la spec; Manual WSFEv1 v4.8).
 *
 * Función pura, sin Prisma ni red. Reglas:
 * - Se compara campo por campo y se registra de cada uno qué se envió, qué devolvió ARCA,
 *   si es comparable y el resultado. NUNCA se fabrica una comparación para un dato que ARCA
 *   no devolvió (por ejemplo `CondicionIVAReceptorId`: figura en el request pero no se exige
 *   en la respuesta).
 * - Antes de comparar se canoniza: importes a centavos (escala 2; `MonCotiz` escala 6), fechas
 *   a `YYYYMMDD` (vacío = no informada), números y textos sin espacios, y las colecciones
 *   (`Iva`, `Tributos`, `CbtesAsoc`, ...) ordenadas.
 * - Para un intento individual el rango tiene que ser `CbteDesde = CbteHasta = número reservado`.
 * - Veredicto:
 *     `DISTINTO`  un campo efectivamente devuelto difiere (otro comprobante en ese número).
 *     `AMBIGUO`   no hay diferencias pero tampoco alcanza para PROBAR que es el nuestro:
 *                 falta un campo esencial en la respuesta, falta el CAE o el `Resultado`
 *                 no es `A`. Coincidir sólo en importe y receptor nunca alcanza.
 *     `COINCIDE`  todos los campos esenciales vinieron y coinciden, hay CAE y no hay diferencias.
 *   Sólo `COINCIDE` habilita consolidar el CAE.
 *
 * Límite conocido: dos payloads que difieren únicamente en datos que `FECompConsultar` no
 * devuelve son indistinguibles para ARCA; la numeración de la serie (reserva durable, un solo
 * dueño por número) es lo que respalda que ese número es nuestro.
 */

export type ResultadoCampo = "IGUAL" | "DISTINTO" | "NO_COMPARABLE" | "AUSENTE";

export interface ComparacionCampo {
  campo: string;
  /** Valor canónico enviado localmente (`null` = no se envió o vacío). */
  enviado: unknown;
  /** Valor canónico devuelto por ARCA (`null` = no devolvió el campo o vino vacío). */
  devuelto: unknown;
  /** `true` si ARCA devolvió el campo y por lo tanto se pudo comparar. */
  comparable: boolean;
  resultado: ResultadoCampo;
  /** Si el campo es necesario para poder probar que el comprobante es el nuestro. */
  esencial: boolean;
}

export type VeredictoMatching = "COINCIDE" | "DISTINTO" | "AMBIGUO";

export interface InformeMatching {
  veredicto: VeredictoMatching;
  /** Un registro por campo comparado. */
  campos: ComparacionCampo[];
  /** Campos que difieren. */
  diferencias: string[];
  /** Campos enviados que ARCA no devolvió (no se compararon). */
  noComparables: string[];
  /** Por qué no se puede afirmar la coincidencia (sólo si el veredicto es `AMBIGUO`). */
  motivosAmbiguedad: string[];
  autorizacion: {
    resultado: string | null;
    cae: string | null;
    caeFchVto: string | null;
    emisionTipo: string | null;
    fchProceso: string | null;
  };
}

// ---------------------------------------------------------------------------
// Canonización
// ---------------------------------------------------------------------------

const CAMPOS_ESENCIALES = new Set([
  "CbteDesde",
  "CbteHasta",
  "Concepto",
  "DocTipo",
  "DocNro",
  "CbteFch",
  "ImpTotal",
  "ImpNeto",
  "ImpIVA",
  "MonId",
  "MonCotiz",
]);

function vacio(valor: unknown): boolean {
  return valor === undefined || valor === null || (typeof valor === "string" && valor.trim() === "");
}

/** Número finito o `null` si falta/vino vacío/no es un número. */
function numero(valor: unknown): number | null {
  if (vacio(valor)) return null;
  const n = typeof valor === "number" ? valor : Number(String(valor).trim());
  return Number.isFinite(n) ? n : null;
}

/** Entero escalado (centavos con escala 2) para comparar sin errores de coma flotante. */
function escalado(valor: unknown, escala: number): number | null {
  const n = numero(valor);
  if (n === null) return null;
  return Math.round(n * 10 ** escala);
}

function texto(valor: unknown): string | null {
  if (vacio(valor)) return null;
  return String(valor).trim();
}

/** `YYYYMMDD`. Acepta `YYYY-MM-DD` y descarta lo que no tenga 8 dígitos. Vacío = no informada. */
function fecha(valor: unknown): string | null {
  if (vacio(valor)) return null;
  const digitos = String(valor).replace(/\D/g, "");
  if (digitos === "" || /^0+$/.test(digitos)) return null;
  return digitos.length >= 8 ? digitos.slice(0, 8) : digitos;
}

function mismoValor(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Compara un campo simple. `devueltoPresente` distingue "ARCA no devolvió el campo" (clave
 * ausente en la respuesta) de "lo devolvió vacío".
 */
function compararCampo(
  campo: string,
  enviado: unknown,
  devuelto: unknown,
  devueltoPresente: boolean,
  esencial = CAMPOS_ESENCIALES.has(campo),
): ComparacionCampo {
  const e = enviado ?? null;
  const d = devuelto ?? null;
  // Un campo esencial que vino vacío tampoco se puede comparar: no dice nada del comprobante
  if (!devueltoPresente || (esencial && d === null)) {
    return {
      campo,
      enviado: e,
      devuelto: null,
      comparable: false,
      resultado: e === null ? "AUSENTE" : "NO_COMPARABLE",
      esencial,
    };
  }
  if (e === null && d === null) {
    return { campo, enviado: null, devuelto: null, comparable: true, resultado: "AUSENTE", esencial: false };
  }
  return {
    campo,
    enviado: e,
    devuelto: d,
    comparable: true,
    resultado: mismoValor(e, d) ? "IGUAL" : "DISTINTO",
    esencial,
  };
}

function presente(rg: ResultGetCrudo, clave: string): boolean {
  return Object.prototype.hasOwnProperty.call(rg, clave) && rg[clave] !== undefined;
}

// ---------------------------------------------------------------------------
// Colecciones (ordenadas antes de comparar)
// ---------------------------------------------------------------------------

type Item = Record<string, unknown>;

function ordenar(items: Item[]): Item[] {
  return [...items].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/**
 * Compara dos colecciones ya canonizadas. Los campos "opcionales" de cada ítem se
 * comparan sólo si los dos lados los tienen (si ARCA no devuelve uno, no se inventa).
 */
function compararColeccion(
  campo: string,
  local: Item[],
  remoto: Item[] | null,
  opcionales: string[] = [],
): ComparacionCampo {
  const enviado = local.length > 0 ? ordenar(local) : null;
  if (remoto === null) {
    // ARCA no devolvió el nodo: si enviamos ítems no hay con qué compararlos
    return {
      campo,
      enviado,
      devuelto: null,
      comparable: false,
      resultado: enviado === null ? "AUSENTE" : "NO_COMPARABLE",
      esencial: enviado !== null,
    };
  }
  const devuelto = remoto.length > 0 ? ordenar(remoto) : null;
  if (enviado === null && devuelto === null) {
    return { campo, enviado: null, devuelto: null, comparable: true, resultado: "AUSENTE", esencial: false };
  }
  let iguales = enviado !== null && devuelto !== null && enviado.length === devuelto.length;
  if (iguales) {
    for (let i = 0; i < enviado!.length; i++) {
      const a = enviado![i];
      const b = devuelto![i];
      const claves = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of claves) {
        if (opcionales.includes(k) && (a[k] == null || b[k] == null)) continue;
        if (!mismoValor(a[k] ?? null, b[k] ?? null)) {
          iguales = false;
          break;
        }
      }
      if (!iguales) break;
    }
  }
  return {
    campo,
    enviado,
    devuelto,
    comparable: true,
    resultado: iguales ? "IGUAL" : "DISTINTO",
    esencial: enviado !== null,
  };
}

function itemsDe<T>(nodo: unknown, clave: string): T[] {
  if (nodo == null || typeof nodo !== "object") return [];
  return aLista((nodo as Record<string, unknown>)[clave] as T | T[] | undefined | null);
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/**
 * Compara el payload congelado (`local`) con la respuesta cruda de `FECompConsultar`
 * (`resultGet`) para el número reservado. Ver el encabezado del archivo para las reglas.
 */
export function compararConArca(
  local: VoucherData,
  numeroReservado: number,
  resultGet: ResultGetCrudo,
): InformeMatching {
  const rg = resultGet;
  const campos: ComparacionCampo[] = [];

  // Rango: CbteDesde = CbteHasta = número reservado (la respuesta no trae CbteNro)
  campos.push(
    compararCampo("CbteDesde", numeroReservado, numero(rg.CbteDesde), presente(rg, "CbteDesde")),
    compararCampo("CbteHasta", numeroReservado, numero(rg.CbteHasta), presente(rg, "CbteHasta")),
  );

  // Cabecera
  campos.push(
    compararCampo("Concepto", numero(local.Concepto), numero(rg.Concepto), presente(rg, "Concepto")),
    compararCampo("DocTipo", numero(local.DocTipo), numero(rg.DocTipo), presente(rg, "DocTipo")),
    compararCampo("DocNro", numero(local.DocNro), numero(rg.DocNro), presente(rg, "DocNro")),
    compararCampo("CbteFch", fecha(local.CbteFch), fecha(rg.CbteFch), presente(rg, "CbteFch")),
    // Importes: escala 2
    compararCampo("ImpTotal", escalado(local.ImpTotal, 2), escalado(rg.ImpTotal, 2), presente(rg, "ImpTotal")),
    compararCampo("ImpTotConc", escalado(local.ImpTotConc ?? 0, 2), escalado(rg.ImpTotConc, 2), presente(rg, "ImpTotConc")),
    compararCampo("ImpNeto", escalado(local.ImpNeto, 2), escalado(rg.ImpNeto, 2), presente(rg, "ImpNeto")),
    compararCampo("ImpOpEx", escalado(local.ImpOpEx ?? 0, 2), escalado(rg.ImpOpEx, 2), presente(rg, "ImpOpEx")),
    compararCampo("ImpTrib", escalado(local.ImpTrib ?? 0, 2), escalado(rg.ImpTrib, 2), presente(rg, "ImpTrib")),
    compararCampo("ImpIVA", escalado(local.ImpIVA, 2), escalado(rg.ImpIVA, 2), presente(rg, "ImpIVA")),
    // Fechas opcionales (servicios): vacías = no informadas
    compararCampo("FchServDesde", fecha(local.FchServDesde), fecha(rg.FchServDesde), presente(rg, "FchServDesde")),
    compararCampo("FchServHasta", fecha(local.FchServHasta), fecha(rg.FchServHasta), presente(rg, "FchServHasta")),
    compararCampo("FchVtoPago", fecha(local.FchVtoPago), fecha(rg.FchVtoPago), presente(rg, "FchVtoPago")),
    compararCampo("MonId", texto(local.MonId)?.toUpperCase() ?? null, texto(rg.MonId)?.toUpperCase() ?? null, presente(rg, "MonId")),
    compararCampo("MonCotiz", escalado(local.MonCotiz, 6), escalado(rg.MonCotiz, 6), presente(rg, "MonCotiz")),
    // `FECompConsultar` no lo devuelve según el manual: se compara sólo si viniera; si no, queda "no comparable"
    compararCampo(
      "CondicionIVAReceptorId",
      numero(local.CondicionIVAReceptorId),
      numero(rg.CondicionIVAReceptorId),
      presente(rg, "CondicionIVAReceptorId"),
      false,
    ),
  );

  // Colecciones
  campos.push(
    compararColeccion(
      "Iva",
      (local.Iva ?? []).map((i) => ({
        Id: numero(i.Id),
        BaseImp: escalado(i.BaseImp, 2),
        Importe: escalado(i.Importe, 2),
      })),
      presente(rg, "Iva")
        ? itemsDe<{ Id: unknown; BaseImp: unknown; Importe: unknown }>(rg.Iva, "AlicIva").map((i) => ({
            Id: numero(i.Id),
            BaseImp: escalado(i.BaseImp, 2),
            Importe: escalado(i.Importe, 2),
          }))
        : null,
    ),
    compararColeccion(
      "Tributos",
      (local.Tributos ?? []).map((t) => ({
        Id: numero(t.Id),
        Desc: texto(t.Desc),
        BaseImp: escalado(t.BaseImp, 2),
        Alic: escalado(t.Alic, 2),
        Importe: escalado(t.Importe, 2),
      })),
      presente(rg, "Tributos")
        ? itemsDe<{ Id: unknown; Desc?: unknown; BaseImp: unknown; Alic: unknown; Importe: unknown }>(rg.Tributos, "Tributo").map((t) => ({
            Id: numero(t.Id),
            Desc: texto(t.Desc),
            BaseImp: escalado(t.BaseImp, 2),
            Alic: escalado(t.Alic, 2),
            Importe: escalado(t.Importe, 2),
          }))
        : null,
      ["Desc"],
    ),
    compararColeccion(
      "CbtesAsoc",
      (local.CbtesAsoc ?? []).map((c) => ({
        Tipo: numero(c.Tipo),
        PtoVta: numero(c.PtoVta),
        Nro: numero(c.Nro),
        Cuit: texto(c.Cuit),
        CbteFch: fecha(c.CbteFch),
      })),
      presente(rg, "CbtesAsoc")
        ? itemsDe<{ Tipo: unknown; PtoVta: unknown; Nro: unknown; Cuit?: unknown; CbteFch?: unknown }>(rg.CbtesAsoc, "CbteAsoc").map((c) => ({
            Tipo: numero(c.Tipo),
            PtoVta: numero(c.PtoVta),
            Nro: numero(c.Nro),
            Cuit: texto(c.Cuit),
            CbteFch: fecha(c.CbteFch),
          }))
        : null,
      ["Cuit", "CbteFch"],
    ),
    compararColeccion(
      "Opcionales",
      (local.Opcionales ?? []).map((o) => ({ Id: texto(o.Id), Valor: texto(o.Valor) })),
      presente(rg, "Opcionales")
        ? itemsDe<{ Id: unknown; Valor: unknown }>(rg.Opcionales, "Opcional").map((o) => ({
            Id: texto(o.Id),
            Valor: texto(o.Valor),
          }))
        : null,
    ),
    compararColeccion(
      "Compradores",
      (local.Compradores ?? []).map((c) => ({
        DocTipo: numero(c.DocTipo),
        DocNro: numero(c.DocNro),
        Porcentaje: escalado(c.Porcentaje, 2),
      })),
      presente(rg, "Compradores")
        ? itemsDe<{ DocTipo: unknown; DocNro: unknown; Porcentaje: unknown }>(rg.Compradores, "Comprador").map((c) => ({
            DocTipo: numero(c.DocTipo),
            DocNro: numero(c.DocNro),
            Porcentaje: escalado(c.Porcentaje, 2),
          }))
        : null,
    ),
    compararCampo(
      "PeriodoAsoc",
      local.PeriodoAsoc ? { FchDesde: fecha(local.PeriodoAsoc.FchDesde), FchHasta: fecha(local.PeriodoAsoc.FchHasta) } : null,
      presente(rg, "PeriodoAsoc") && rg.PeriodoAsoc && (!vacio(rg.PeriodoAsoc.FchDesde) || !vacio(rg.PeriodoAsoc.FchHasta))
        ? { FchDesde: fecha(rg.PeriodoAsoc.FchDesde), FchHasta: fecha(rg.PeriodoAsoc.FchHasta) }
        : null,
      presente(rg, "PeriodoAsoc"),
      false,
    ),
  );

  // Cómo se emitió: un CAE nuestro es `CAE` (nunca CAEA)
  const emisionTipo = texto(rg.EmisionTipo)?.toUpperCase() ?? null;
  campos.push(compararCampo("EmisionTipo", "CAE", emisionTipo, presente(rg, "EmisionTipo"), false));

  const autorizacion: InformeMatching["autorizacion"] = {
    resultado: texto(rg.Resultado)?.toUpperCase() ?? null,
    cae: texto(rg.CodAutorizacion),
    caeFchVto: texto(rg.FchVto),
    emisionTipo,
    fchProceso: texto(rg.FchProceso),
  };

  const diferencias = campos.filter((c) => c.resultado === "DISTINTO").map((c) => c.campo);
  const noComparables = campos.filter((c) => c.resultado === "NO_COMPARABLE").map((c) => c.campo);

  const motivosAmbiguedad: string[] = [];
  for (const c of campos) {
    if (c.esencial && !c.comparable) {
      motivosAmbiguedad.push(`ARCA no devolvió ${c.campo}: no se puede probar la identidad del comprobante`);
    }
  }
  if (autorizacion.cae === null) {
    motivosAmbiguedad.push("ARCA no devolvió CodAutorizacion (CAE) para ese número");
  }
  if (autorizacion.resultado !== null && autorizacion.resultado !== "A") {
    motivosAmbiguedad.push(`ARCA informa Resultado ${autorizacion.resultado} (no A) para ese número`);
  }

  let veredicto: VeredictoMatching;
  if (diferencias.length > 0) veredicto = "DISTINTO";
  else if (motivosAmbiguedad.length > 0) veredicto = "AMBIGUO";
  else veredicto = "COINCIDE";

  return {
    veredicto,
    campos,
    diferencias,
    noComparables,
    motivosAmbiguedad: veredicto === "AMBIGUO" ? motivosAmbiguedad : [],
    autorizacion,
  };
}
