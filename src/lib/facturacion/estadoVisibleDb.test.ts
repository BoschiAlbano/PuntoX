/**
 * SPEC-FISC-004 T1 (PD4, PD5): el filtro de base y el cálculo del chip tienen que coincidir
 * en TODAS las combinaciones. Un intérprete chico evalúa el `where` como lo haría la base
 * (una comparación contra NULL nunca es verdadera).
 */
import { describe, expect, it } from "vitest";
import { ESTADOS_VISIBLES_FISCALES } from "./estadoVisible";
import { estadoVisibleDeFila, whereEstadoVisible, type FilaParaEstado } from "./estadoVisibleDb";

const AHORA = new Date("2026-12-24T15:00:00.000Z");
const VIVO = new Date(AHORA.getTime() + 60_000);
const VENCIDO = new Date(AHORA.getTime() - 60_000);

const OPERADORES = ["is", "in", "notIn", "not", "gt", "lte"];
const valor = (v: any) => (v instanceof Date ? v.getTime() : v);

function cumpleCampo(dato: any, cond: any): boolean {
  if (cond === null) return dato === null;
  if (typeof cond !== "object" || cond instanceof Date) return dato !== null && valor(dato) === valor(cond);
  return Object.entries(cond).every(([op, esperado]: [string, any]) => {
    if (!OPERADORES.includes(op)) throw new Error(`Operador sin soporte en el test: ${op}`);
    if (op === "is") return esperado === null ? dato === null : dato !== null && cumple(dato, esperado);
    if (op === "not" && esperado === null) return dato !== null;
    if (dato === null) return false; // NULL en SQL: ni igual ni distinto
    if (op === "in") return esperado.includes(dato);
    if (op === "notIn") return !esperado.includes(dato);
    if (op === "not") return dato !== esperado;
    if (op === "gt") return valor(dato) > valor(esperado);
    return valor(dato) <= valor(esperado);
  });
}

function cumple(fila: any, where: any): boolean {
  return Object.entries(where).every(([clave, cond]: [string, any]) => {
    if (clave === "AND") return cond.every((w: any) => cumple(fila, w));
    if (clave === "OR") return cond.some((w: any) => cumple(fila, w));
    if (!(clave in fila)) throw new Error(`Campo inexistente en la fila: ${clave}`);
    return cumpleCampo(fila[clave], cond);
  });
}

const SUBESTADOS = [
  "NO_FISCAL",
  "HISTORICO_OTRA_MODALIDAD",
  "NO_SOLICITADA",
  "ERROR_PREVALIDACION",
  "HISTORICO_SIN_EVIDENCIA",
  "PENDIENTE_PROCESAMIENTO",
  "SOLICITANDO",
  "RESULTADO_INCIERTO",
  "RECHAZO_ARCA_CONFIRMADO",
  "AUTORIZADO",
  "INCONSISTENTE",
];
const TURNOS = [
  null,
  { SerieFiscal: null },
  { SerieFiscal: { LeaseExpiraEn: null } },
  { SerieFiscal: { LeaseExpiraEn: VENCIDO } },
  { SerieFiscal: { LeaseExpiraEn: AHORA } },
  { SerieFiscal: { LeaseExpiraEn: VIVO } },
];

function todasLasFilas(): FilaParaEstado[] {
  const filas: FilaParaEstado[] = [];
  for (const TipoComprobante of [1, 2, 3, 4, 5, 6, 7, 10, 11]) {
    filas.push({ TipoComprobante, FacturaElectronica: null });
    for (const Estado of ["PENDIENTE", "RECHAZADO", "AUTORIZADO"])
      for (const EstadoTecnico of SUBESTADOS)
        for (const CAE of [null, "", "74123456789012"])
          for (const CbteNumero of [null, 12])
            for (const IntentoVigente of TURNOS)
              filas.push({
                TipoComprobante,
                FacturaElectronica: { Estado, EstadoTecnico, CAE, CbteNumero, IntentoVigente },
              });
  }
  return filas;
}

describe("whereEstadoVisible", () => {
  it.each([true, false])("coincide con el chip en todas las combinaciones (ARCA activa: %s)", (arcaActiva) => {
    const ctx = { arcaActiva, ahora: AHORA };
    const wheres = ESTADOS_VISIBLES_FISCALES.map((e) => [e, whereEstadoVisible(e, ctx)] as const);
    const vistos = new Set<string>();
    const distintos: unknown[] = [];
    for (const fila of todasLasFilas()) {
      const esperado = estadoVisibleDeFila(fila, ctx);
      const segunLaBase = wheres.filter(([, w]) => cumple(fila, w)).map(([e]) => e);
      vistos.add(esperado);
      // Exactamente uno: ni se pierde una fila ni se cuenta dos veces
      if (segunLaBase.length !== 1 || segunLaBase[0] !== esperado) {
        distintos.push({ fila, esperado, segunLaBase });
      }
    }
    expect(distintos.slice(0, 3)).toEqual([]);
    expect([...vistos].sort()).toEqual([...ESTADOS_VISIBLES_FISCALES].sort());
  });

  it("una solicitud abandonada es Por verificar y una en curso, Procesando", () => {
    const fila = (LeaseExpiraEn: Date): FilaParaEstado => ({
      TipoComprobante: 2,
      FacturaElectronica: {
        Estado: "PENDIENTE",
        EstadoTecnico: "SOLICITANDO",
        CAE: null,
        CbteNumero: 5,
        IntentoVigente: { SerieFiscal: { LeaseExpiraEn } },
      },
    });
    const ctx = { arcaActiva: true, ahora: AHORA };
    expect(estadoVisibleDeFila(fila(VENCIDO), ctx)).toBe("Por verificar");
    expect(estadoVisibleDeFila(fila(VIVO), ctx)).toBe("Procesando");
  });

  it("sin ARCA, una factura sin registro es No aplica; con ARCA, No", () => {
    const fila: FilaParaEstado = { TipoComprobante: 2, FacturaElectronica: null };
    expect(estadoVisibleDeFila(fila, { arcaActiva: false, ahora: AHORA })).toBe("No aplica");
    expect(estadoVisibleDeFila(fila, { arcaActiva: true, ahora: AHORA })).toBe("No");
  });
});
