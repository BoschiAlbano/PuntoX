import { describe, it, expect } from "vitest";
import {
  aCentavos,
  deCentavos,
  formatearImporteCierre,
  presentarCierre,
  resumenDesdeCaja,
  textoDiferenciaCierre,
} from "./presentacionCierre";

const filas = [
  { usuarioId: "1", usuarioNombre: "Juan", tipoPago: 1, direccion: "ENTRADA", monto: "100.10" },
  { usuarioId: "1", usuarioNombre: "Juan", tipoPago: 1, direccion: "ENTRADA", monto: "0.20" },
  { usuarioId: "2", usuarioNombre: "Ana", tipoPago: 2, direccion: "ENTRADA", monto: "50.00" },
  { usuarioId: "2", usuarioNombre: "Ana", tipoPago: 1, direccion: "SALIDA", monto: "20.30" },
  { usuarioId: null, usuarioNombre: "Sin autor (histórico)", tipoPago: 1, direccion: "SALIDA", monto: "5.00" },
] as const;

const cajaCerrada = {
  MontoInicial: "1000.00",
  MontoCierre: "1120.00",
  FechaCierre: new Date("2026-11-26T23:30:00Z"),
  EfectivoEsperadoCierre: "1074.90",
  DiferenciaCierre: "45.10",
  MotivoDiferencia: "Propina",
  TipoCierre: "EXCEPCIONAL",
  MotivoCierreExcepcional: "Responsable ausente",
  ResumenFinancieroCierre: { filas },
  VersionResumenCierre: 1,
};

describe("importes", () => {
  it("convierte a centavos enteros sin errores de coma flotante", () => {
    expect(aCentavos("100.10") + aCentavos("0.20")).toBe(10030);
    expect(deCentavos(aCentavos("0.1") + aCentavos("0.2"))).toBe("0.30");
    expect(aCentavos({ toString: () => "12.345" })).toBe(1235); // Decimal de Prisma
    expect(aCentavos(null)).toBe(0);
    expect(() => aCentavos("abc")).toThrow();
  });

  it("formatea sin '-0.00' y con signo", () => {
    expect(deCentavos(0)).toBe("0.00");
    expect(deCentavos(-5)).toBe("-0.05");
    expect(formatearImporteCierre("6000.00")).toBe("$6.000,00");
    expect(formatearImporteCierre("-100.00")).toBe("-$100,00");
    expect(textoDiferenciaCierre("-100.00")).toBe("Faltan $100,00");
    expect(textoDiferenciaCierre("0.00")).toBe("Sin diferencia");
    expect(textoDiferenciaCierre("0.50")).toBe("Sobran $0,50");
  });
});

describe("resumenDesdeCaja", () => {
  it("caja abierta: no hay snapshot", () => {
    expect(resumenDesdeCaja({ ...cajaCerrada, FechaCierre: null })).toBeNull();
  });

  it("cerrada sin snapshot: LEGACY", () => {
    const r = resumenDesdeCaja({ FechaCierre: new Date(), VersionResumenCierre: null, ResumenFinancieroCierre: null });
    expect(r?.origen).toBe("LEGACY");
  });

  it("versión desconocida o JSON dañado no se reconstruyen", () => {
    expect(resumenDesdeCaja({ ...cajaCerrada, VersionResumenCierre: 2 })?.origen).toBe("NO_SOPORTADO");
    expect(
      resumenDesdeCaja({ ...cajaCerrada, ResumenFinancieroCierre: { filas: [{ monto: "1" }] } })?.origen,
    ).toBe("ILEGIBLE");
    expect(
      resumenDesdeCaja({ ...cajaCerrada, ResumenFinancieroCierre: null })?.origen,
    ).toBe("ILEGIBLE");
  });
});

describe("presentarCierre", () => {
  const p = presentarCierre(resumenDesdeCaja(cajaCerrada), cajaCerrada);

  it("agrupa el snapshot por medio con entradas, salidas y neto", () => {
    expect(p.origen).toBe("SNAPSHOT");
    expect(p.legacy).toBe(false);
    expect(p.totales).toEqual({ entradas: "150.30", salidas: "25.30", neto: "125.00" });
    expect(p.porMedio).toEqual([
      { tipoPago: 1, medio: "Efectivo", entradas: "100.30", salidas: "25.30", neto: "75.00" },
      { tipoPago: 2, medio: "Tarjeta", entradas: "50.00", salidas: "0.00", neto: "50.00" },
    ]);
  });

  it("agrupa por usuario y marca al actor histórico desconocido", () => {
    expect(p.porUsuario?.map((u) => u.nombre)).toEqual(["Juan", "Ana", "Sin autor (histórico)"]);
    expect(p.porUsuario?.map((u) => u.desconocido)).toEqual([false, false, true]);
    const ana = p.porUsuario?.[1];
    expect(ana?.entradas).toBe("50.00");
    expect(ana?.salidas).toBe("20.30");
    expect(ana?.medios.map((m) => m.medio)).toEqual(["Efectivo", "Tarjeta"]);
  });

  it("toma el arqueo guardado, no lo recalcula", () => {
    expect(p.arqueo).toEqual({
      esperado: "1074.90",
      contado: "1120.00",
      diferencia: "45.10",
      motivoDiferencia: "Propina",
      tipoCierre: "EXCEPCIONAL",
      motivoCierreExcepcional: "Responsable ausente",
    });
  });

  it("sin diferencia no hay motivo; ordinario no muestra motivo excepcional", () => {
    const sinDif = presentarCierre(
      resumenDesdeCaja({ ...cajaCerrada, DiferenciaCierre: "0.00", TipoCierre: "ORDINARIO" }),
      { ...cajaCerrada, DiferenciaCierre: "0.00", TipoCierre: "ORDINARIO" },
    );
    expect(sinDif.arqueo?.motivoDiferencia).toBeNull();
    expect(sinDif.arqueo?.motivoCierreExcepcional).toBeNull();
  });

  it("medio desconocido se rotula como tal (nunca efectivo por defecto)", () => {
    const r = presentarCierre(
      { origen: "SNAPSHOT", filas: [{ usuarioId: "1", usuarioNombre: "Juan", tipoPago: 99, direccion: "ENTRADA", monto: "10.00" }], efectivoEsperado: "0.00" },
      {},
    );
    expect(r.porMedio?.[0].medio).toBe("Medio desconocido (99)");
  });

  it("LEGACY: importes guardados, sin arqueo ni desglose", () => {
    const caja = {
      MontoInicial: "500.00",
      MontoCierre: "800.00",
      FechaCierre: new Date(),
      TotalEntradaEfectivo: "300.00",
      TotalSalidaEfectivo: "0.00",
      Ganancia: "0.00",
    };
    const r = presentarCierre(resumenDesdeCaja(caja), caja);
    expect(r.legacy).toBe(true);
    expect(r.aviso).toMatch(/antes del resumen versionado/);
    expect(r.arqueo).toBeNull();
    expect(r.porUsuario).toBeNull();
    expect(r.totales).toBeNull();
    expect(r.legacyDatos?.montoCierre).toBe("800.00");
    expect(r.legacyDatos?.acumuladores).toEqual([
      { medio: "Efectivo", entradas: "300.00", salidas: "0.00" },
    ]);
  });

  it("caja abierta (LEDGER del DTO): esperado sin contado ni diferencia", () => {
    const r = presentarCierre(
      {
        origen: "LEDGER",
        montoInicial: "100.00",
        filas: [{ usuarioId: "1", usuarioNombre: "Juan", tipoPago: 1, direccion: "ENTRADA", monto: "50.00" }],
        efectivoEsperado: "150.00",
        cuentaCorriente: { creditoOtorgado: "70.00", creditoRecibido: "0.00", cantidad: 1 },
      },
      { MontoInicial: "100.00" },
    );
    expect(r.arqueo).toMatchObject({ esperado: "150.00", contado: null, diferencia: null, tipoCierre: null });
    expect(r.cuentaCorriente).toEqual({ creditoOtorgado: "70.00", creditoRecibido: "0.00", cantidad: 1 });
  });

  it("sin resumen: sólo acumulados de referencia", () => {
    const r = presentarCierre(null, { MontoInicial: "10", TotalEntradaTarjeta: "5.00" });
    expect(r.origen).toBe("SIN_RESUMEN");
    expect(r.arqueo).toBeNull();
    expect(r.legacyDatos?.acumuladores[0]).toMatchObject({ medio: "Tarjeta", entradas: "5.00" });
  });
});
