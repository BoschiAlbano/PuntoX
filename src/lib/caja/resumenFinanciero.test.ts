/**
 * Tests del clasificador y agregado financiero de caja (SPEC-CAJA-001 T13).
 * El servicio es puro salvo `leerFilasMonetarias`, que se prueba con un cliente mockeado.
 */
import { describe, it, expect, vi } from "vitest";
import type { Prisma } from "../../../prisma/generated/prisma";
import {
  ETIQUETA_SIN_AUTOR,
  VERSION_RESUMEN_CIERRE,
  calcularEfectivoEsperado,
  clasificarFilas,
  conciliarProyecciones,
  construirAgregado,
  construirSnapshotV1,
  derivarTotales,
  exigirIntegridadFinanciera,
  leerFilasMonetarias,
  leerSnapshot,
  repartirFilasPorCaja,
  resumirCaja,
  totalizarCajas,
  type ContextoFlujo,
  type FilaMonetariaLeida,
  type FilaResumen,
} from "./resumenFinanciero";

const TIPO = {
  FACTURA_B: 2,
  PRESUPUESTO: 4,
  REMITO: 5,
  NOTA_CREDITO: 6,
  DEVOLUCION: 11,
  RECIBO: 7,
  COMPRA: 8,
  NOTA_DEBITO: 10,
};
const EFECTIVO = 1;
const TARJETA = 2;
const CHEQUE = 3;
const CTA_CTE = 4;
const TRANSF = 5;

const CAJA = { tenantId: 1n, cajaId: 7n, sucursalId: 5n, montoInicial: "0" };

let seq = 0;

/** Contexto de un Movimiento de la caja 7 / sucursal 5. */
function ctx(over: Partial<ContextoFlujo> = {}): ContextoFlujo {
  seq++;
  return {
    origen: "MOVIMIENTO",
    referenciaId: String(1000 + seq),
    tenantId: "1",
    cajaId: "7",
    sucursalId: "5",
    direccion: "ENTRADA",
    usuarioId: "10",
    usuarioNombre: "Ana Pérez",
    ...over,
  };
}

/** Una FormaPago leída con un contexto. */
function fila(
  id: number,
  tipoPago: number,
  monto: string,
  over: {
    tipoComprobante?: number | null;
    tenantId?: string;
    contexto?: Partial<ContextoFlujo>;
  } = {},
): FilaMonetariaLeida {
  return {
    formaPagoId: String(id),
    tenantId: over.tenantId ?? "1",
    tipoPago,
    monto,
    tipoComprobante: over.tipoComprobante === undefined ? TIPO.FACTURA_B : over.tipoComprobante,
    contexto: ctx(over.contexto),
  };
}

/** Una FormaPago de gasto (SALIDA). */
function filaGasto(
  id: number,
  tipoPago: number,
  monto: string,
  contexto: Partial<ContextoFlujo> = {},
): FilaMonetariaLeida {
  return fila(id, tipoPago, monto, {
    tipoComprobante: null,
    contexto: { origen: "GASTO", direccion: "SALIDA", ...contexto },
  });
}

const agregar = (filas: FilaMonetariaLeida[], montoInicial = "0") =>
  construirAgregado(filas, { ...CAJA, montoInicial });

describe("clasificador: dinero por FormaPago", () => {
  it("pago mixto: una factura con efectivo y tarjeta genera una fila por medio, sin tocar Movimiento.Monto", () => {
    const a = agregar([fila(1, EFECTIVO, "60.00"), fila(2, TARJETA, "40.00")]);

    expect(a.filas).toEqual([
      { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "60.00" },
      { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: TARJETA, direccion: "ENTRADA", monto: "40.00" },
    ]);
    expect(a.totales.entradas).toBe("100.00");
    expect(a.totales.salidas).toBe("0.00");
    expect(a.integro).toBe(true);
  });

  it("dos líneas del mismo medio e importe son dos pagos legítimos: se suman en la fila", () => {
    const a = agregar([fila(1, EFECTIVO, "50.00"), fila(2, EFECTIVO, "50.00")]);

    expect(a.filas).toHaveLength(1);
    expect(a.filas[0].monto).toBe("100.00");
    expect(a.cantidadFormasPago).toBe(2);
  });

  it("la misma FormaPago traída dos veces por joins (dos Movimientos idénticos) cuenta una sola vez", () => {
    const a = agregar([
      fila(1, EFECTIVO, "50.00"),
      fila(1, EFECTIVO, "50.00"), // misma Id y contexto equivalente, otro Movimiento
    ]);

    expect(a.filas).toEqual([
      { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "50.00" },
    ]);
    expect(a.cantidadFormasPago).toBe(1);
    expect(a.integro).toBe(true);
  });

  it("deduplica por (TenantId, Id): el mismo Id de otro comercio es otra FormaPago", () => {
    const { inconsistencias, lineas } = clasificarFilas(
      [fila(1, EFECTIVO, "10.00"), fila(1, EFECTIVO, "10.00", { tenantId: "2" })],
      CAJA,
    );

    // El del otro comercio no es de esta caja: se informa y no se suma
    expect(lineas).toHaveLength(1);
    expect(inconsistencias).toHaveLength(1);
    expect(inconsistencias[0].motivos).toContain("TENANT_DISTINTO");
  });

  it("más de 50 movimientos: el agregado no tiene límite", () => {
    const filas = Array.from({ length: 120 }, (_, i) => fila(i + 1, EFECTIVO, "10.00"));

    const a = agregar(filas);

    expect(a.cantidadFormasPago).toBe(120);
    expect(a.filas[0].monto).toBe("1200.00");
  });

  it("agrupa por actor, medio y dirección, con el autor histórico al final", () => {
    const a = agregar([
      fila(1, EFECTIVO, "10.00", { contexto: { usuarioId: "11", usuarioNombre: "Beto" } }),
      filaGasto(2, EFECTIVO, "4.00", { usuarioId: null, usuarioNombre: null }),
      fila(3, EFECTIVO, "20.00"),
      fila(4, EFECTIVO, "5.00", { contexto: { direccion: "SALIDA" } }),
    ]);

    expect(a.filas.map((f) => [f.usuarioId, f.tipoPago, f.direccion, f.monto])).toEqual([
      ["10", EFECTIVO, "ENTRADA", "20.00"],
      ["10", EFECTIVO, "SALIDA", "5.00"],
      ["11", EFECTIVO, "ENTRADA", "10.00"],
      [null, EFECTIVO, "SALIDA", "4.00"],
    ]);
    expect(a.filas[3].usuarioNombre).toBe(ETIQUETA_SIN_AUTOR);
    expect(a.totales.porUsuario.map((u) => [u.usuarioId, u.entradas, u.salidas])).toEqual([
      ["10", "20.00", "5.00"],
      ["11", "10.00", "0.00"],
      [null, "0.00", "4.00"],
    ]);
  });
});

describe("clasificador: inconsistencias por Id", () => {
  it("el mismo Id en dos cajas distintas se informa sin elegir una", () => {
    const { lineas, inconsistencias } = clasificarFilas(
      [
        fila(9, EFECTIVO, "30.00", { contexto: { referenciaId: "m1" } }),
        fila(9, EFECTIVO, "30.00", { contexto: { referenciaId: "m2", cajaId: "8" } }),
      ],
      CAJA,
    );

    expect(lineas).toEqual([]);
    expect(inconsistencias).toEqual([
      {
        formaPagoId: "9",
        monto: "30.00",
        motivos: ["CAJA_DISTINTA"],
        contextos: [
          expect.objectContaining({ referenciaId: "m1", cajaId: "7" }),
          expect.objectContaining({ referenciaId: "m2", cajaId: "8" }),
        ],
      },
    ]);
  });

  it("direcciones incompatibles (entrada y salida)", () => {
    const { inconsistencias } = clasificarFilas(
      [
        fila(9, EFECTIVO, "30.00"),
        fila(9, EFECTIVO, "30.00", { contexto: { direccion: "SALIDA" } }),
      ],
      CAJA,
    );

    expect(inconsistencias[0].motivos).toEqual(["DIRECCION_INCOMPATIBLE"]);
  });

  it("actores incompatibles, incluido uno con autor y otro sin autor", () => {
    const a = clasificarFilas(
      [fila(9, EFECTIVO, "30.00"), fila(9, EFECTIVO, "30.00", { contexto: { usuarioId: "11" } })],
      CAJA,
    );
    const b = clasificarFilas(
      [
        filaGasto(8, EFECTIVO, "5.00"),
        filaGasto(8, EFECTIVO, "5.00", { usuarioId: null, usuarioNombre: null }),
      ],
      CAJA,
    );

    expect(a.inconsistencias[0].motivos).toEqual(["ACTOR_INCOMPATIBLE"]);
    expect(b.inconsistencias[0].motivos).toEqual(["ACTOR_INCOMPATIBLE"]);
  });

  it("dirección desconocida (TipoMovimiento fuera de 1 y 2) no se asigna", () => {
    const { lineas, inconsistencias } = clasificarFilas(
      [fila(9, EFECTIVO, "30.00", { contexto: { direccion: null } })],
      CAJA,
    );

    expect(lineas).toEqual([]);
    expect(inconsistencias[0].motivos).toEqual(["DIRECCION_DESCONOCIDA"]);
  });

  it("el movimiento de otra sucursal se informa; el que no tiene sucursal (histórico) no", () => {
    const otra = clasificarFilas(
      [fila(1, EFECTIVO, "10.00", { contexto: { sucursalId: "6" } })],
      CAJA,
    );
    const historico = clasificarFilas(
      [fila(2, EFECTIVO, "10.00", { contexto: { sucursalId: null } })],
      CAJA,
    );

    expect(otra.inconsistencias[0].motivos).toEqual(["SUCURSAL_DISTINTA"]);
    expect(historico.inconsistencias).toEqual([]);
    expect(historico.lineas).toHaveLength(1);
  });

  it("mismo Id con otro importe o medio no es la misma fila", () => {
    const { inconsistencias } = clasificarFilas(
      [fila(9, EFECTIVO, "30.00"), fila(9, TARJETA, "30.00")],
      CAJA,
    );

    expect(inconsistencias[0].motivos).toEqual(["IMPORTE_O_MEDIO_DISTINTO"]);
  });

  it("una inconsistencia no frena al resto del agregado, pero marca que no es íntegro", () => {
    const a = agregar([
      fila(1, EFECTIVO, "10.00"),
      fila(2, EFECTIVO, "99.00", { contexto: { cajaId: "8" } }),
    ]);

    expect(a.integro).toBe(false);
    expect(a.filas[0].monto).toBe("10.00");
    expect(() => exigirIntegridadFinanciera(a)).toThrowError(/inconsistente/i);
  });

  it("exigirIntegridadFinanciera: 409 con el código INTEGRIDAD_FINANCIERA_INCONSISTENTE y el detalle", () => {
    const a = agregar([fila(2, EFECTIVO, "99.00", { contexto: { cajaId: "8" } })]);

    try {
      exigirIntegridadFinanciera(a);
      expect.unreachable();
    } catch (e) {
      const err = e as { statusCode: number; details: { codigo: string; inconsistencias: unknown[] } };
      expect(err.statusCode).toBe(409);
      expect(err.details.codigo).toBe("INTEGRIDAD_FINANCIERA_INCONSISTENTE");
      expect(err.details.inconsistencias).toHaveLength(1);
    }
  });

  it("con datos íntegros exigirIntegridadFinanciera no hace nada", () => {
    expect(() => exigirIntegridadFinanciera(agregar([fila(1, EFECTIVO, "1.00")]))).not.toThrow();
  });
});

describe("clasificador: cuenta corriente, comprobantes sin plata, NC y ND", () => {
  it("la cuenta corriente no es dinero: no entra a las filas ni al efectivo y se informa aparte", () => {
    const a = agregar(
      [
        fila(1, CTA_CTE, "700.00"), // venta a crédito (ENTRADA)
        fila(2, EFECTIVO, "300.00"), // resto cobrado
        fila(3, CTA_CTE, "200.00", {
          tipoComprobante: TIPO.COMPRA,
          contexto: { direccion: "SALIDA" },
        }), // compra a crédito
      ],
      "100",
    );

    expect(a.filas).toEqual([
      { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "300.00" },
    ]);
    expect(a.cuentaCorriente).toEqual({
      creditoOtorgado: "700.00",
      creditoRecibido: "200.00",
      cantidad: 2,
    });
    expect(a.efectivoEsperado).toBe("400.00");
    expect(a.totales.entradas).toBe("300.00");
  });

  it("presupuesto y remito no representan plata aunque tengan Movimiento y pagos", () => {
    const { lineas, descartadas } = clasificarFilas(
      [
        fila(1, EFECTIVO, "500.00", { tipoComprobante: TIPO.PRESUPUESTO }),
        fila(2, EFECTIVO, "500.00", { tipoComprobante: TIPO.REMITO }),
        fila(3, EFECTIVO, "5.00"),
      ],
      CAJA,
    );

    expect(lineas.map((l) => l.formaPagoId)).toEqual(["3"]);
    expect(descartadas).toBe(2);
  });

  it("una Devolución no fiscal en efectivo (SALIDA) sigue a su origen: no resta del efectivo ni del arqueo (D13)", () => {
    const filas = [
      fila(1, EFECTIVO, "500.00", { contexto: { direccion: "ENTRADA" } }),
      fila(2, EFECTIVO, "200.00", {
        tipoComprobante: TIPO.DEVOLUCION,
        contexto: { direccion: "SALIDA" },
      }),
    ];
    const { lineas, descartadas, inconsistencias } = clasificarFilas(filas, CAJA);
    expect(lineas.map((l) => l.formaPagoId)).toEqual(["1"]);
    expect(descartadas).toBe(1);
    expect(inconsistencias).toEqual([]);

    const a = agregar(filas, "100");
    expect(a.integro).toBe(true);
    // 100 de fondo + 500 de entrada; la devolución no resta
    expect(a.efectivoEsperado).toBe("600.00");
  });

  it("NC con devolución pagada es SALIDA por sus formas reales", () => {
    const a = agregar(
      [
        fila(1, EFECTIVO, "800.00"), // venta
        fila(2, EFECTIVO, "120.00", {
          tipoComprobante: TIPO.NOTA_CREDITO,
          contexto: { direccion: "SALIDA" },
        }),
      ],
      "0",
    );

    expect(a.totales.porMedio).toEqual([
      { tipoPago: EFECTIVO, entradas: "800.00", salidas: "120.00", neto: "680.00" },
    ]);
    expect(a.efectivoEsperado).toBe("680.00");
  });

  it("NC aplicada a cuenta corriente sin devolución no es flujo de caja", () => {
    const a = agregar([
      fila(2, CTA_CTE, "120.00", {
        tipoComprobante: TIPO.NOTA_CREDITO,
        contexto: { direccion: "SALIDA" },
      }),
    ]);

    expect(a.filas).toEqual([]);
    expect(a.efectivoEsperado).toBe("0.00");
    expect(a.cuentaCorriente.creditoRecibido).toBe("120.00");
  });

  it("ND cobrada es ENTRADA por sus formas; ND a cuenta corriente no es caja", () => {
    const cobrada = agregar([
      fila(1, EFECTIVO, "50.00", { tipoComprobante: TIPO.NOTA_DEBITO }),
    ]);
    const acredito = agregar([
      fila(2, CTA_CTE, "50.00", { tipoComprobante: TIPO.NOTA_DEBITO }),
    ]);

    expect(cobrada.totales.entradas).toBe("50.00");
    expect(acredito.filas).toEqual([]);
    expect(acredito.cuentaCorriente.creditoOtorgado).toBe("50.00");
  });

  it("un comprobante sin FormaPago (NC o factura sin pagos) no genera flujo por su Total", () => {
    // El lector sólo trae FormaPago: sin filas no hay nada que sumar
    expect(agregar([]).filas).toEqual([]);
  });

  it("recibo de cuenta corriente cobrado en efectivo es ENTRADA real", () => {
    const a = agregar([fila(1, EFECTIVO, "250.00", { tipoComprobante: TIPO.RECIBO })]);

    expect(a.totales.entradas).toBe("250.00");
  });

  it("importe en cero no genera fila", () => {
    const a = agregar([fila(1, EFECTIVO, "0.00")]);

    expect(a.filas).toEqual([]);
  });
});

describe("gastos y fondo inicial", () => {
  it("gastos mixtos son salidas por sus formas, con el actor del gasto", () => {
    const a = agregar([
      filaGasto(1, EFECTIVO, "30.00"),
      filaGasto(2, TRANSF, "70.00"),
      filaGasto(3, CTA_CTE, "55.00"), // gasto a crédito: no es plata
    ]);

    expect(a.filas.map((f) => [f.tipoPago, f.direccion, f.monto])).toEqual([
      [EFECTIVO, "SALIDA", "30.00"],
      [TRANSF, "SALIDA", "70.00"],
    ]);
    expect(a.totales.salidas).toBe("100.00");
    expect(a.cuentaCorriente.creditoRecibido).toBe("55.00");
  });

  it("el fondo inicial sólo suma al efectivo esperado: no es ingreso ni otro medio", () => {
    const a = agregar([fila(1, TARJETA, "300.00"), filaGasto(2, EFECTIVO, "40.00")], "1000");

    expect(a.efectivoEsperado).toBe("960.00");
    expect(a.totales.entradas).toBe("300.00");
    expect(a.montoInicial).toBe("1000.00");
  });

  it("efectivo esperado = inicial + entradas efectivo - salidas efectivo (tarjeta, cheque y transferencia no cuentan)", () => {
    const filas: FilaResumen[] = [
      { usuarioId: "1", usuarioNombre: "A", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "500.00" },
      { usuarioId: "1", usuarioNombre: "A", tipoPago: EFECTIVO, direccion: "SALIDA", monto: "120.50" },
      { usuarioId: "1", usuarioNombre: "A", tipoPago: TARJETA, direccion: "ENTRADA", monto: "999.00" },
      { usuarioId: "1", usuarioNombre: "A", tipoPago: CHEQUE, direccion: "ENTRADA", monto: "10.00" },
      { usuarioId: "1", usuarioNombre: "A", tipoPago: TRANSF, direccion: "SALIDA", monto: "10.00" },
    ];

    expect(calcularEfectivoEsperado("1000", filas)).toBe("1379.50");
  });
});

describe("importes Decimal", () => {
  it("sin errores de coma flotante: 0.1 + 0.2 = 0.30", () => {
    const a = agregar([fila(1, EFECTIVO, "0.10"), fila(2, EFECTIVO, "0.20")]);

    expect(a.filas[0].monto).toBe("0.30");
    expect(a.totales.entradas).toBe("0.30");
  });

  it("muchas líneas de centavos suman exacto", () => {
    const filas = Array.from({ length: 1000 }, (_, i) => fila(i + 1, EFECTIVO, "0.01"));

    expect(agregar(filas).filas[0].monto).toBe("10.00");
  });

  it("acepta montos con un solo decimal o enteros y siempre devuelve dos decimales", () => {
    const a = agregar([fila(1, EFECTIVO, "12.5"), fila(2, EFECTIVO, "7")], "0.1");

    expect(a.filas[0].monto).toBe("19.50");
    expect(a.efectivoEsperado).toBe("19.60");
  });

  it("un neto en cero se devuelve como 0.00 (no -0.00)", () => {
    const a = agregar([
      fila(1, EFECTIVO, "10.00"),
      fila(2, EFECTIVO, "10.00", { contexto: { direccion: "SALIDA" } }),
    ]);

    expect(a.totales.neto).toBe("0.00");
    expect(a.efectivoEsperado).toBe("0.00");
  });
});

describe("snapshot ResumenFinancieroCierre v1", () => {
  const filas: FilaResumen[] = [
    { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "20.00" },
    { usuarioId: null, usuarioNombre: ETIQUETA_SIN_AUTOR, tipoPago: EFECTIVO, direccion: "SALIDA", monto: "4.00" },
  ];

  it("tiene exactamente la forma del contrato: sólo `filas`, con las cinco claves y sin totales", () => {
    const agregado = agregar([fila(1, EFECTIVO, "20.00"), filaGasto(2, EFECTIVO, "4.00", { usuarioId: null })]);

    const snap = construirSnapshotV1(agregado);

    expect(VERSION_RESUMEN_CIERRE).toBe(1);
    expect(snap).toEqual({ filas });
    expect(Object.keys(snap)).toEqual(["filas"]);
    expect(Object.keys(snap.filas[0])).toEqual([
      "usuarioId",
      "usuarioNombre",
      "tipoPago",
      "direccion",
      "monto",
    ]);
    expect(typeof snap.filas[0].monto).toBe("string");
  });

  it("no copia campos de más del agregado (totales, cantidades, plataforma)", () => {
    const snap = construirSnapshotV1({
      filas: [{ ...filas[0], plataforma: "X", total: 1 } as unknown as FilaResumen],
    });

    expect(snap.filas[0]).toEqual(filas[0]);
  });

  it("leerSnapshot lee v1", () => {
    expect(
      leerSnapshot({ ResumenFinancieroCierre: { filas }, VersionResumenCierre: 1 }),
    ).toEqual({ estado: "V1", version: 1, filas });
  });

  it("leerSnapshot: sin snapshot es legacy y no reconstruye nada", () => {
    expect(leerSnapshot({ ResumenFinancieroCierre: null, VersionResumenCierre: null })).toEqual({
      estado: "LEGACY",
    });
    expect(leerSnapshot({})).toEqual({ estado: "LEGACY" });
  });

  it("leerSnapshot: una versión que no conoce no se reinterpreta", () => {
    expect(leerSnapshot({ ResumenFinancieroCierre: { filas }, VersionResumenCierre: 2 })).toEqual({
      estado: "NO_SOPORTADO",
      version: 2,
    });
  });

  it("leerSnapshot: v1 con forma dañada o versión a medias es un error 500, no se adivina", () => {
    expect(() =>
      leerSnapshot({ ResumenFinancieroCierre: { filas: [{ monto: 1 }] }, VersionResumenCierre: 1 }),
    ).toThrowError(/formato inválido/);
    expect(() =>
      leerSnapshot({ ResumenFinancieroCierre: { filas, totales: {} }, VersionResumenCierre: 1 }),
    ).toThrowError(/formato inválido/);
    expect(() => leerSnapshot({ ResumenFinancieroCierre: { filas }, VersionResumenCierre: null })).toThrowError(
      /incompleto/,
    );
  });

  it("ida y vuelta: lo que se construye se lee igual", () => {
    const agregado = agregar([fila(1, TARJETA, "15.00")]);

    const lectura = leerSnapshot({
      ResumenFinancieroCierre: JSON.parse(JSON.stringify(construirSnapshotV1(agregado))),
      VersionResumenCierre: VERSION_RESUMEN_CIERRE,
    });

    expect(lectura).toMatchObject({ estado: "V1", filas: agregado.filas });
  });
});

describe("conciliación con DetalleCaja y acumuladores", () => {
  const filas: FilaResumen[] = [
    { usuarioId: "10", usuarioNombre: "A", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "500.00" },
    { usuarioId: "10", usuarioNombre: "A", tipoPago: EFECTIVO, direccion: "SALIDA", monto: "100.00" },
    { usuarioId: "10", usuarioNombre: "A", tipoPago: TARJETA, direccion: "ENTRADA", monto: "300.00" },
  ];

  it("sin diferencias no hay desfases", () => {
    expect(
      conciliarProyecciones(filas, {
        TotalEntradaEfectivo: "500",
        TotalSalidaEfectivo: "100",
        TotalEntradaTarjeta: "300",
        DetalleCaja: [
          { TipoPago: EFECTIVO, Monto: "400" },
          { TipoPago: TARJETA, Monto: "300" },
        ],
      }),
    ).toEqual([]);
  });

  it("reporta el desfase de un acumulador y de DetalleCaja con la diferencia", () => {
    const desfases = conciliarProyecciones(filas, {
      TotalEntradaEfectivo: "450",
      TotalSalidaEfectivo: "100",
      TotalEntradaTarjeta: "300",
      DetalleCaja: [
        { TipoPago: EFECTIVO, Monto: "111" },
        { TipoPago: TARJETA, Monto: "300" },
      ],
    });

    expect(desfases).toEqual([
      {
        fuente: "ACUMULADOR_CAJA",
        tipoPago: EFECTIVO,
        direccion: "ENTRADA",
        campo: "TotalEntradaEfectivo",
        ledger: "500.00",
        proyeccion: "450.00",
        diferencia: "-50.00",
      },
      {
        fuente: "DETALLE_CAJA",
        tipoPago: EFECTIVO,
        direccion: null,
        campo: "DetalleCaja",
        ledger: "400.00",
        proyeccion: "111.00",
        diferencia: "-289.00",
      },
    ]);
  });

  it("un medio sin acumulador ni DetalleCaja pero con ledger se reporta contra cero", () => {
    const desfases = conciliarProyecciones(
      [{ usuarioId: "1", usuarioNombre: "A", tipoPago: TRANSF, direccion: "ENTRADA", monto: "80.00" }],
      {},
    );

    expect(desfases.map((d) => [d.fuente, d.campo, d.proyeccion])).toEqual([
      ["ACUMULADOR_CAJA", "TotalEntradaTransf", "0.00"],
      ["DETALLE_CAJA", "DetalleCaja", "0.00"],
    ]);
  });

  it("la cuenta corriente de los acumuladores y de DetalleCaja es proyección legacy: no se concilia", () => {
    const desfases = conciliarProyecciones([], {
      TotalEntradaCtaCte: "999",
      TotalSalidaCtaCte: "999",
      DetalleCaja: [{ TipoPago: CTA_CTE, Monto: "999" }],
    } as never);

    expect(desfases).toEqual([]);
  });

  it("el desfase es sólo un reporte: no cambia el efectivo esperado", () => {
    const filasLeidas = [fila(1, EFECTIVO, "500.00"), filaGasto(2, EFECTIVO, "100.00")];
    const antes = agregar(filasLeidas, "1000");

    const desfases = conciliarProyecciones(antes.filas, {
      TotalEntradaEfectivo: "1",
      TotalSalidaEfectivo: "2",
      DetalleCaja: [{ TipoPago: EFECTIVO, Monto: "3" }],
    });
    const despues = agregar(filasLeidas, "1000");

    expect(desfases.length).toBeGreaterThan(0);
    expect(antes.efectivoEsperado).toBe("1400.00");
    expect(despues.efectivoEsperado).toBe("1400.00");
  });
});

describe("totales y varias cajas", () => {
  it("derivarTotales suma por medio desde las filas", () => {
    const t = derivarTotales([
      { usuarioId: "1", usuarioNombre: "A", tipoPago: TARJETA, direccion: "ENTRADA", monto: "10.00" },
      { usuarioId: "2", usuarioNombre: "B", tipoPago: TARJETA, direccion: "ENTRADA", monto: "5.00" },
      { usuarioId: "2", usuarioNombre: "B", tipoPago: TARJETA, direccion: "SALIDA", monto: "3.00" },
    ]);

    expect(t.porMedio).toEqual([
      { tipoPago: TARJETA, entradas: "15.00", salidas: "3.00", neto: "12.00" },
    ]);
  });

  it("totalizarCajas: el total de caja no incluye cuenta corriente y el inicial va sólo al efectivo", () => {
    const f = (tipoPago: number, direccion: "ENTRADA" | "SALIDA", monto: string): FilaResumen => ({
      usuarioId: "1",
      usuarioNombre: "A",
      tipoPago,
      direccion,
      monto,
    });

    const t = totalizarCajas([
      {
        montoInicial: "1000.00",
        filas: [f(EFECTIVO, "ENTRADA", "500.00"), f(EFECTIVO, "SALIDA", "200.00"), f(TARJETA, "ENTRADA", "300.00")],
        cuentaCorriente: { creditoOtorgado: "400.00", creditoRecibido: "0.00" },
      },
      { montoInicial: "500.00", filas: [f(TRANSF, "ENTRADA", "250.10")], cuentaCorriente: null },
      { montoInicial: "100.00", filas: null }, // legacy: sin desglose
    ]);

    expect(t.montoInicial).toBe("1600.00");
    expect(t.efectivo).toBe("1900.00");
    expect(t.tarjeta).toBe("300.00");
    expect(t.transferencia).toBe("250.10");
    expect(t.totalCaja).toBe("2450.10");
    expect(t.creditoOtorgado).toBe("400.00");
  });
});

describe("leerFilasMonetarias y resumirCaja (con la base mockeada)", () => {
  function dbCon(formas: unknown[], rendiciones: unknown[] = []) {
    const findMany = vi.fn().mockResolvedValue(formas);
    return {
      db: {
        formaPago: { findMany },
        movimientoRendicion: { findMany: async () => rendiciones },
      } as unknown as Prisma.TransactionClient,
      findMany,
    };
  }

  const usuario = (id: bigint, nombre: string, persona?: [string, string]) => ({
    Id: id,
    Nombre: nombre,
    Persona_Empleado: persona ? { Persona: { Nombre: persona[0], Apellido: persona[1] } } : null,
  });

  const movimiento = (over: Record<string, unknown> = {}) => ({
    Id: 100n,
    TenantId: 1n,
    CajaId: 7n,
    SucursalId: 5n,
    UsuarioId: 10n,
    TipoMovimiento: 1,
    Usuario: usuario(10n, "ana", ["Ana", "Pérez"]),
    ...over,
  });

  it("suma cambio, faltante, devolución y sobrante a nombre de la persona de la calle (SPEC-CALLE-003)", async () => {
    const mov = (Id: bigint, Tipo: string, Monto: string, TipoPago = EFECTIVO) => ({
      Id, CajaId: 7n, Tipo, TipoPago, Monto,
      Rendicion: { SucursalId: 5n, UsuarioId: 30n, Usuario: usuario(30n, "pedro", ["Pedro", "Gómez"]) },
    });
    const { db } = dbCon([], [
      mov(1n, "CAMBIO", "20000.00"),
      mov(2n, "DEVOLUCION_CAMBIO", "20000.00"),
      mov(3n, "FALTANTE", "630.00"),
      mov(4n, "SOBRANTE", "100.00"),
      mov(5n, "FALTANTE", "150000.00", CHEQUE),
    ]);
    const a = agregar(await leerFilasMonetarias(db, { tenantId: 1n, cajaId: 7n }), "50000");
    expect(a.integro).toBe(true);
    // 50.000 − 20.000 + 20.000 − 630 + 100: el cheque no toca el efectivo
    expect(a.efectivoEsperado).toBe("49470.00");
    expect(a.filas.every((f) => f.usuarioNombre === "Pedro Gómez")).toBe(true);
    expect(a.filas).toContainEqual({
      usuarioId: "30", usuarioNombre: "Pedro Gómez", tipoPago: CHEQUE, direccion: "SALIDA", monto: "150000.00",
    });
  });

  it("trae todo el rango del tenant y la caja, sin take ni paginación", async () => {
    const { db, findMany } = dbCon([]);

    await leerFilasMonetarias(db, { tenantId: 1, cajaId: 7 });

    const arg = findMany.mock.calls[0][0];
    expect(arg).not.toHaveProperty("take");
    expect(arg).not.toHaveProperty("skip");
    expect(arg).not.toHaveProperty("cursor");
    expect(arg.where).toEqual({
      TenantId: 1n,
      EstaEliminado: false,
      OR: [
        {
          Comprobante: {
            TenantId: 1n,
            Movimiento: { some: { CajaId: 7n, TenantId: 1n, EstaEliminado: false } },
          },
        },
        { Gasto: { CajaId: 7n, TenantId: 1n, EstaEliminado: false } },
      ],
    });
    expect(arg.select.Comprobante.select.Movimiento.where).toEqual({ EstaEliminado: false });
  });

  it("devuelve una fila por (FormaPago, contexto) con dirección, actor y nombre", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: 1n,
        TipoPago: 1,
        Monto: "50.5",
        Comprobante: {
          TipoComprobante: 6, // NC: SALIDA
          Movimiento: [movimiento({ Id: 100n, TipoMovimiento: 2 }), movimiento({ Id: 101n, TipoMovimiento: 2 })],
        },
        Gasto: null,
      },
      {
        Id: 2n,
        TenantId: 1n,
        TipoPago: 5,
        Monto: "9",
        Comprobante: null,
        Gasto: {
          Id: 30n,
          TenantId: 1n,
          CajaId: 7n,
          SucursalId: 5n,
          UsuarioId: null,
          EstaEliminado: false,
          Usuario: null,
        },
      },
    ]);

    const filas = await leerFilasMonetarias(db, { tenantId: 1n, cajaId: 7n });

    expect(filas).toHaveLength(3);
    expect(filas[0]).toEqual({
      formaPagoId: "1",
      tenantId: "1",
      tipoPago: 1,
      monto: "50.5",
      tipoComprobante: 6,
      contexto: {
        origen: "MOVIMIENTO",
        referenciaId: "100",
        tenantId: "1",
        cajaId: "7",
        sucursalId: "5",
        direccion: "SALIDA",
        usuarioId: "10",
        usuarioNombre: "Ana Pérez",
      },
    });
    expect(filas[2]).toMatchObject({
      formaPagoId: "2",
      tipoComprobante: null,
      contexto: { origen: "GASTO", direccion: "SALIDA", usuarioId: null, usuarioNombre: null },
    });
  });

  it("un gasto eliminado no es un contexto; el nombre cae al usuario de login si no hay persona", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: 1n,
        TipoPago: 1,
        Monto: "10",
        Comprobante: { TipoComprobante: 2, Movimiento: [movimiento({ Usuario: usuario(10n, "ana") })] },
        Gasto: {
          Id: 30n,
          TenantId: 1n,
          CajaId: 7n,
          SucursalId: 5n,
          UsuarioId: 10n,
          EstaEliminado: true,
          Usuario: null,
        },
      },
    ]);

    const filas = await leerFilasMonetarias(db, { tenantId: 1n, cajaId: 7n });

    expect(filas).toHaveLength(1);
    expect(filas[0].contexto.origen).toBe("MOVIMIENTO");
    expect(filas[0].contexto.usuarioNombre).toBe("ana");
  });

  it("un comprobante con Movimientos en dos cajas deja a la FormaPago con dos contextos (inconsistencia)", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: 1n,
        TipoPago: 1,
        Monto: "10",
        Comprobante: {
          TipoComprobante: 2,
          Movimiento: [movimiento({ Id: 100n }), movimiento({ Id: 101n, CajaId: 8n })],
        },
        Gasto: null,
      },
    ]);

    const filas = await leerFilasMonetarias(db, { tenantId: 1n, cajaId: 7n });
    const { inconsistencias } = clasificarFilas(filas, CAJA);

    expect(inconsistencias).toHaveLength(1);
    expect(inconsistencias[0].motivos).toContain("CAJA_DISTINTA");
  });

  const cajaAbierta = {
    Id: 7n,
    TenantId: 1n,
    SucursalId: 5n,
    MontoInicial: "1000",
    MontoCierre: null,
    FechaCierre: null,
    TotalEntradaEfectivo: "500",
    TotalSalidaEfectivo: "0",
    TotalEntradaTarjeta: "0",
    TotalSalidaTarjeta: "0",
    TotalEntradaCheque: "0",
    TotalSalidaCheque: "0",
    TotalEntradaTransf: "0",
    TotalSalidaTransf: "0",
    DetalleCaja: [{ TipoPago: 1, Monto: "500" }],
  };

  it("resumirCaja de una caja abierta calcula del ledger e informa los desfases", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: 1n,
        TipoPago: 1,
        Monto: "300",
        Comprobante: { TipoComprobante: 2, Movimiento: [movimiento()] },
        Gasto: null,
      },
    ]);

    const r = await resumirCaja(db, cajaAbierta);

    expect(r.resumenFinanciero).toMatchObject({
      origen: "LEDGER",
      legacy: false,
      version: 1,
      montoInicial: "1000.00",
      efectivoEsperado: "1300.00",
      integro: true,
    });
    expect(r.desfases.map((d) => d.campo)).toEqual(["TotalEntradaEfectivo", "DetalleCaja"]);
    expect(r.inconsistencias).toEqual([]);
  });

  it("resumirCaja de una caja cerrada con snapshot lo devuelve sin leer el ledger", async () => {
    const { db, findMany } = dbCon([]);
    const filas: FilaResumen[] = [
      { usuarioId: "10", usuarioNombre: "Ana Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "300.00" },
    ];

    const r = await resumirCaja(db, {
      ...cajaAbierta,
      FechaCierre: new Date(),
      MontoCierre: "1290",
      EfectivoEsperadoCierre: "1300",
      ResumenFinancieroCierre: { filas },
      VersionResumenCierre: 1,
    });

    expect(findMany).not.toHaveBeenCalled();
    expect(r.resumenFinanciero).toMatchObject({
      origen: "SNAPSHOT",
      legacy: false,
      filas,
      efectivoEsperado: "1300.00",
    });
    expect(r.desfases).toEqual([]);
  });

  it("resumirCaja de una caja cerrada sin snapshot es legacy: sólo importes persistidos, sin arqueo", async () => {
    const { db, findMany } = dbCon([]);

    const r = await resumirCaja(db, {
      ...cajaAbierta,
      FechaCierre: new Date(),
      MontoCierre: "1290",
      EfectivoEsperadoCierre: null,
      ResumenFinancieroCierre: null,
      VersionResumenCierre: null,
    });

    expect(findMany).not.toHaveBeenCalled();
    expect(r.resumenFinanciero).toMatchObject({
      origen: "LEGACY",
      legacy: true,
      montoCierre: "1290.00",
      filas: null,
      totales: null,
      efectivoEsperado: null,
    });
    expect((r.resumenFinanciero as { acumuladoresLegacy: Record<string, string> }).acumuladoresLegacy)
      .toMatchObject({ TotalEntradaEfectivo: "500.00" });
  });
});

describe("lectura multi-caja (SPEC-CAJA-002 T08)", () => {
  const dbVacia = () => {
    const findMany = vi.fn().mockResolvedValue([]);
    return {
      db: {
        formaPago: { findMany },
        movimientoRendicion: { findMany: async () => [] },
      } as unknown as Prisma.TransactionClient,
      findMany,
    };
  };

  it("cajaIds: UNA sola consulta para todas las cajas, con CajaId in", async () => {
    const { db, findMany } = dbVacia();

    await leerFilasMonetarias(db, { tenantId: 1, cajaIds: [7, 8n, "9"] });

    expect(findMany).toHaveBeenCalledTimes(1);
    const { where } = findMany.mock.calls[0][0];
    expect(where.OR[0].Comprobante.Movimiento.some).toEqual({
      CajaId: { in: [7n, 8n, 9n] },
      TenantId: 1n,
      EstaEliminado: false,
    });
    expect(where.OR[1].Gasto).toEqual({
      CajaId: { in: [7n, 8n, 9n] },
      TenantId: 1n,
      EstaEliminado: false,
    });
  });

  it("cajaIds vacío no consulta la base", async () => {
    const { db, findMany } = dbVacia();

    expect(await leerFilasMonetarias(db, { tenantId: 1, cajaIds: [] })).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("con rango, filtra Movimiento.Fecha y Gasto.Fecha (desde inclusive, hasta exclusivo)", async () => {
    const { db, findMany } = dbVacia();
    const desde = new Date("2026-12-10T03:00:00.000Z");
    const hasta = new Date("2026-12-11T03:00:00.000Z");

    await leerFilasMonetarias(db, { tenantId: 1, cajaIds: [7], desde, hasta });

    const { where, select } = findMany.mock.calls[0][0];
    const fecha = { Fecha: { gte: desde, lt: hasta } };
    expect(where.OR[0].Comprobante.Movimiento.some).toMatchObject(fecha);
    expect(where.OR[1].Gasto).toMatchObject(fecha);
    // Los contextos que se traen para detectar inconsistencias no se recortan por fecha.
    expect(select.Comprobante.select.Movimiento.where).toEqual({ EstaEliminado: false });
  });

  it("sólo desde, o sólo hasta, arma el límite que se pidió", async () => {
    const { db, findMany } = dbVacia();
    const hasta = new Date("2026-12-11T03:00:00.000Z");

    await leerFilasMonetarias(db, { tenantId: 1, cajaId: 7, hasta });

    expect(findMany.mock.calls[0][0].where.OR[1].Gasto.Fecha).toEqual({ lt: hasta });
  });

  it("repartirFilasPorCaja: cada FormaPago va a su caja y toda caja pedida figura", () => {
    const enCaja = (id: number, cajaId: string) =>
      fila(id, EFECTIVO, "10.00", { contexto: { cajaId } });
    const filas = [enCaja(1, "7"), enCaja(2, "8"), enCaja(3, "7")];

    const porCaja = repartirFilasPorCaja(filas, [7, 8, 9]);

    expect(porCaja.get("7")?.map((f) => f.formaPagoId)).toEqual(["1", "3"]);
    expect(porCaja.get("8")?.map((f) => f.formaPagoId)).toEqual(["2"]);
    expect(porCaja.get("9")).toEqual([]);
  });

  it("repartirFilasPorCaja: una FormaPago que toca dos cajas llega a las dos con todos sus contextos", () => {
    const filas = [
      fila(1, EFECTIVO, "10.00", { contexto: { cajaId: "7" } }),
      fila(1, EFECTIVO, "10.00", { contexto: { cajaId: "8" } }),
    ];

    const porCaja = repartirFilasPorCaja(filas, [7, 8]);

    for (const cajaId of ["7", "8"]) {
      const { lineas, inconsistencias } = clasificarFilas(porCaja.get(cajaId) ?? [], {
        tenantId: 1,
        cajaId,
        sucursalId: 5,
      });
      expect(lineas).toHaveLength(0);
      expect(inconsistencias[0].motivos).toContain("CAJA_DISTINTA");
    }
  });

  it("repartirFilasPorCaja: las FormaPago de cajas no pedidas no se reparten", () => {
    const porCaja = repartirFilasPorCaja([fila(1, EFECTIVO, "10.00", { contexto: { cajaId: "99" } })], [7]);

    expect(porCaja.get("7")).toEqual([]);
    expect(porCaja.has("99")).toBe(false);
  });
});
