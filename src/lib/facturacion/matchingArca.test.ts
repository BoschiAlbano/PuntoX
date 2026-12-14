/**
 * Tests del matching canónico payload congelado vs `FECompConsultar` (SPEC-FISC-003 T07, §9.2).
 * Función pura: sin base, sin red.
 */
import { describe, it, expect } from "vitest";
import type { VoucherData } from "@/lib/services/arca.service";
import type { ResultGetCrudo } from "@/lib/services/wsfev1.client";
import { compararConArca, type ComparacionCampo } from "./matchingArca";

const NUMERO = 125;

/** Factura B de $1210 a Consumidor Final. */
function payload(extra: Partial<VoucherData> = {}): VoucherData {
  return {
    CantReg: 1,
    PtoVta: 4,
    CbteTipo: 6,
    Concepto: 1,
    DocTipo: 99,
    DocNro: 0,
    CbteDesde: NUMERO,
    CbteHasta: NUMERO,
    CbteFch: "20261211",
    ImpTotal: 1210,
    ImpTotConc: 0,
    ImpNeto: 1000,
    ImpOpEx: 0,
    ImpIVA: 210,
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: 5,
    Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
    ...extra,
  };
}

/** Lo que devuelve ARCA para el mismo comprobante (sin `CondicionIVAReceptorId`, que no figura en la respuesta). */
function respuesta(extra: ResultGetCrudo = {}): ResultGetCrudo {
  return {
    Concepto: 1,
    DocTipo: 99,
    DocNro: 0,
    CbteDesde: NUMERO,
    CbteHasta: NUMERO,
    CbteFch: "20261211",
    ImpTotal: 1210,
    ImpTotConc: 0,
    ImpNeto: 1000,
    ImpOpEx: 0,
    ImpTrib: 0,
    ImpIVA: 210,
    FchServDesde: "",
    FchServHasta: "",
    FchVtoPago: "",
    MonId: "PES",
    MonCotiz: 1,
    Resultado: "A",
    CodAutorizacion: "75123456789012",
    EmisionTipo: "CAE",
    FchVto: "20261221",
    FchProceso: "20261211101500",
    Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }] },
    ...extra,
  };
}

function campo(informe: ReturnType<typeof compararConArca>, nombre: string): ComparacionCampo {
  const c = informe.campos.find((x) => x.campo === nombre);
  if (!c) throw new Error(`No hay registro del campo ${nombre}`);
  return c;
}

/** `resp` sin una clave (ARCA no la devolvió). */
function sin(resp: ResultGetCrudo, ...claves: string[]): ResultGetCrudo {
  const copia: ResultGetCrudo = { ...resp };
  for (const k of claves) delete copia[k];
  return copia;
}

describe("compararConArca — coincidencia", () => {
  it("todo igual, con CAE: COINCIDE y no hay diferencias ni ambigüedad", () => {
    const r = compararConArca(payload(), NUMERO, respuesta());

    expect(r.veredicto).toBe("COINCIDE");
    expect(r.diferencias).toEqual([]);
    expect(r.motivosAmbiguedad).toEqual([]);
    expect(r.autorizacion).toEqual({
      resultado: "A",
      cae: "75123456789012",
      caeFchVto: "20261221",
      emisionTipo: "CAE",
      fchProceso: "20261211101500",
    });
  });

  it("registra por campo qué se envió, qué devolvió ARCA, si es comparable y el resultado", () => {
    const r = compararConArca(payload(), NUMERO, respuesta());

    expect(campo(r, "ImpTotal")).toEqual({
      campo: "ImpTotal",
      enviado: 121000,
      devuelto: 121000,
      comparable: true,
      resultado: "IGUAL",
      esencial: true,
    });
    expect(campo(r, "CbteDesde")).toMatchObject({ enviado: NUMERO, devuelto: NUMERO, resultado: "IGUAL" });
    expect(campo(r, "CbteHasta")).toMatchObject({ enviado: NUMERO, devuelto: NUMERO, resultado: "IGUAL" });
  });

  it("CondicionIVAReceptorId no se exige: sin ese dato en la respuesta queda NO_COMPARABLE y aun así coincide", () => {
    const r = compararConArca(payload(), NUMERO, respuesta());

    expect(campo(r, "CondicionIVAReceptorId")).toMatchObject({
      enviado: 5,
      devuelto: null,
      comparable: false,
      resultado: "NO_COMPARABLE",
      esencial: false,
    });
    expect(r.noComparables).toContain("CondicionIVAReceptorId");
    expect(r.veredicto).toBe("COINCIDE");
  });

  it("si ARCA SÍ devolviera CondicionIVAReceptorId, se compara", () => {
    expect(compararConArca(payload(), NUMERO, respuesta({ CondicionIVAReceptorId: 5 })).veredicto).toBe("COINCIDE");
    const distinto = compararConArca(payload(), NUMERO, respuesta({ CondicionIVAReceptorId: 1 }));
    expect(distinto.veredicto).toBe("DISTINTO");
    expect(distinto.diferencias).toEqual(["CondicionIVAReceptorId"]);
  });

  it("los campos opcionales ausentes se registran como AUSENTE (fechas de servicio, tributos, asociados...)", () => {
    const r = compararConArca(payload(), NUMERO, respuesta());

    for (const nombre of ["FchServDesde", "FchServHasta", "FchVtoPago", "Tributos", "CbtesAsoc", "Opcionales", "Compradores"]) {
      expect(campo(r, nombre).resultado, nombre).toBe("AUSENTE");
    }
  });

  it("canoniza la escala decimal: texto, ceros de más y coma flotante no generan diferencias", () => {
    const r = compararConArca(
      payload({ ImpTotal: 1210.1, ImpNeto: 1000.1, ImpIVA: 210, Iva: [{ Id: 5, BaseImp: 1000.1, Importe: 210 }], MonCotiz: 1 }),
      NUMERO,
      respuesta({
        ImpTotal: "1210.10",
        ImpNeto: "1000.100",
        ImpIVA: "210.00",
        MonCotiz: "1.000000",
        Iva: { AlicIva: { Id: "5", BaseImp: "1000.10", Importe: "210.00" } },
      }),
    );

    expect(r.diferencias).toEqual([]);
    expect(r.veredicto).toBe("COINCIDE");
  });

  it("0.1 + 0.2 contra 0.3 no es una diferencia (centavos enteros)", () => {
    const r = compararConArca(
      payload({ ImpTotal: 0.1 + 0.2, ImpNeto: 0.3, ImpIVA: 0, Iva: undefined }),
      NUMERO,
      sin(respuesta({ ImpTotal: 0.3, ImpNeto: 0.3, ImpIVA: 0 }), "Iva"),
    );
    expect(campo(r, "ImpTotal").resultado).toBe("IGUAL");
  });

  it("una diferencia de un centavo SÍ es una diferencia", () => {
    const r = compararConArca(payload(), NUMERO, respuesta({ ImpTotal: 1210.01 }));
    expect(r.veredicto).toBe("DISTINTO");
    expect(r.diferencias).toEqual(["ImpTotal"]);
  });

  it("fechas: YYYYMMDD y YYYY-MM-DD son lo mismo; vacías y '0' = no informadas", () => {
    const r = compararConArca(
      payload({ CbteFch: "2026-12-11", FchServDesde: undefined }),
      NUMERO,
      respuesta({ CbteFch: "20261211", FchServDesde: "0" }),
    );
    expect(campo(r, "CbteFch").resultado).toBe("IGUAL");
    expect(campo(r, "FchServDesde").resultado).toBe("AUSENTE");
    expect(r.veredicto).toBe("COINCIDE");
  });

  it("Iva, Tributos y CbtesAsoc se ordenan antes de comparar", () => {
    const r = compararConArca(
      payload({
        ImpTotal: 1331,
        ImpNeto: 1100,
        ImpIVA: 231,
        Iva: [
          { Id: 5, BaseImp: 1000, Importe: 210 },
          { Id: 4, BaseImp: 100, Importe: 21 },
        ],
        Tributos: [
          { Id: 1, BaseImp: 10, Alic: 3, Importe: 0.3 },
          { Id: 2, BaseImp: 20, Alic: 5, Importe: 1 },
        ],
        ImpTrib: 1.3,
      }),
      NUMERO,
      respuesta({
        ImpTotal: 1332.3,
        ImpNeto: 1100,
        ImpIVA: 231,
        ImpTrib: 1.3,
        Iva: {
          AlicIva: [
            { Id: 4, BaseImp: 100, Importe: 21 },
            { Id: 5, BaseImp: 1000, Importe: 210 },
          ],
        },
        Tributos: {
          Tributo: [
            { Id: 2, Desc: "IIBB", BaseImp: 20, Alic: 5, Importe: 1 },
            { Id: 1, BaseImp: 10, Alic: 3, Importe: 0.3 },
          ],
        },
      }),
    );

    // Desc no se envió: no se compara (ARCA la devuelve y no por eso difiere)
    expect(campo(r, "Iva").resultado).toBe("IGUAL");
    expect(campo(r, "Tributos").resultado).toBe("IGUAL");
  });

  it("CbtesAsoc: Tipo, PtoVta y Nro se comparan; Cuit y fecha sólo si los dos lados los traen", () => {
    const local = payload({ CbtesAsoc: [{ Tipo: 6, PtoVta: 4, Nro: 100, Cuit: "20123456786" }] });

    const sinCuit = compararConArca(
      local,
      NUMERO,
      respuesta({ CbtesAsoc: { CbteAsoc: { Tipo: 6, PtoVta: 4, Nro: 100 } } }),
    );
    expect(campo(sinCuit, "CbtesAsoc").resultado).toBe("IGUAL");

    const conCuitDistinto = compararConArca(
      local,
      NUMERO,
      respuesta({ CbtesAsoc: { CbteAsoc: { Tipo: 6, PtoVta: 4, Nro: 100, Cuit: "30712345678" } } }),
    );
    expect(campo(conCuitDistinto, "CbtesAsoc").resultado).toBe("DISTINTO");

    const otroNumero = compararConArca(
      local,
      NUMERO,
      respuesta({ CbtesAsoc: { CbteAsoc: { Tipo: 6, PtoVta: 4, Nro: 101 } } }),
    );
    expect(otroNumero.diferencias).toEqual(["CbtesAsoc"]);
  });
});

describe("compararConArca — diferencias (caso B)", () => {
  it.each<[string, ResultGetCrudo, string]>([
    ["CbteDesde fuera del número reservado", { CbteDesde: NUMERO - 1 }, "CbteDesde"],
    ["CbteHasta fuera del número reservado (rango de varios comprobantes)", { CbteHasta: NUMERO + 1 }, "CbteHasta"],
    ["concepto", { Concepto: 2 }, "Concepto"],
    ["tipo de documento", { DocTipo: 80 }, "DocTipo"],
    ["número de documento", { DocNro: 20123456786 }, "DocNro"],
    ["fecha del comprobante", { CbteFch: "20261210" }, "CbteFch"],
    ["importe total", { ImpTotal: 1211 }, "ImpTotal"],
    ["importe neto", { ImpNeto: 1001 }, "ImpNeto"],
    ["importe de IVA", { ImpIVA: 211 }, "ImpIVA"],
    ["importe exento", { ImpOpEx: 5 }, "ImpOpEx"],
    ["no gravado", { ImpTotConc: 5 }, "ImpTotConc"],
    ["tributos", { ImpTrib: 5 }, "ImpTrib"],
    ["moneda", { MonId: "DOL" }, "MonId"],
    ["cotización", { MonCotiz: 1000 }, "MonCotiz"],
    ["fecha de servicio que no enviamos", { FchServDesde: "20261201" }, "FchServDesde"],
    ["IVA con otra alícuota", { Iva: { AlicIva: [{ Id: 4, BaseImp: 1000, Importe: 210 }] } }, "Iva"],
    ["IVA con otro importe", { Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 209 }] } }, "Iva"],
    ["IVA con una alícuota de más", { Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }, { Id: 3, BaseImp: 0, Importe: 0 }] } }, "Iva"],
    ["tributo que no enviamos", { Tributos: { Tributo: { Id: 99, BaseImp: 1, Alic: 1, Importe: 0.01 } } }, "Tributos"],
    ["comprobante asociado que no enviamos", { CbtesAsoc: { CbteAsoc: { Tipo: 1, PtoVta: 4, Nro: 1 } } }, "CbtesAsoc"],
    ["opcional que no enviamos", { Opcionales: { Opcional: { Id: "2101", Valor: "x" } } }, "Opcionales"],
    ["comprador que no enviamos", { Compradores: { Comprador: { DocTipo: 80, DocNro: 1, Porcentaje: 100 } } }, "Compradores"],
    ["emitido como CAEA", { EmisionTipo: "CAEA" }, "EmisionTipo"],
  ])("%s => DISTINTO", (_n, cambio, esperado) => {
    const r = compararConArca(payload(), NUMERO, respuesta(cambio));

    expect(r.veredicto).toBe("DISTINTO");
    expect(r.diferencias).toContain(esperado);
    expect(campo(r, esperado).resultado).toBe("DISTINTO");
  });

  it("DISTINTO manda sobre cualquier otra cosa (aunque además falte el CAE)", () => {
    const r = compararConArca(payload(), NUMERO, respuesta({ ImpTotal: 5, CodAutorizacion: "" }));
    expect(r.veredicto).toBe("DISTINTO");
  });

  it("enviamos un dato y ARCA lo devuelve vacío: también es una diferencia", () => {
    const r = compararConArca(
      payload({ FchServDesde: "20261201", FchServHasta: "20261231", FchVtoPago: "20261215", Concepto: 2 }),
      NUMERO,
      respuesta({ Concepto: 2, FchServDesde: "", FchServHasta: "20261231", FchVtoPago: "20261215" }),
    );
    expect(r.diferencias).toEqual(["FchServDesde"]);
  });

  it("coincidir sólo en importe y receptor no alcanza: el resto de lo devuelto también cuenta", () => {
    const r = compararConArca(payload(), NUMERO, respuesta({ CbteFch: "20261201", ImpNeto: 900, ImpIVA: 310 }));
    expect(campo(r, "ImpTotal").resultado).toBe("IGUAL");
    expect(campo(r, "DocNro").resultado).toBe("IGUAL");
    expect(r.veredicto).toBe("DISTINTO");
  });
});

describe("compararConArca — ambigüedad (no consolida)", () => {
  it.each(["CbteDesde", "CbteHasta", "Concepto", "DocTipo", "DocNro", "CbteFch", "ImpTotal", "ImpNeto", "ImpIVA", "MonId", "MonCotiz"])(
    "ARCA no devuelve el campo esencial %s => AMBIGUO (no se fabrica la comparación)",
    (nombre) => {
      const r = compararConArca(payload(), NUMERO, sin(respuesta(), nombre));

      expect(r.veredicto).toBe("AMBIGUO");
      expect(r.diferencias).toEqual([]);
      expect(campo(r, nombre)).toMatchObject({ comparable: false, resultado: "NO_COMPARABLE", devuelto: null });
      expect(r.motivosAmbiguedad.join(" ")).toContain(nombre);
    },
  );

  it("un campo esencial que vino vacío tampoco se puede comparar", () => {
    const r = compararConArca(payload(), NUMERO, respuesta({ DocNro: "" }));
    expect(r.veredicto).toBe("AMBIGUO");
  });

  it("enviamos IVA y ARCA no devuelve el nodo Iva => AMBIGUO", () => {
    const r = compararConArca(payload(), NUMERO, sin(respuesta(), "Iva"));
    expect(campo(r, "Iva")).toMatchObject({ comparable: false, resultado: "NO_COMPARABLE" });
    expect(r.veredicto).toBe("AMBIGUO");
  });

  it("factura C sin IVA y sin nodo Iva en la respuesta: no es ambigüedad", () => {
    const r = compararConArca(
      payload({ CbteTipo: 11, ImpNeto: 1210, ImpIVA: 0, Iva: undefined }),
      NUMERO,
      sin(respuesta({ ImpNeto: 1210, ImpIVA: 0 }), "Iva"),
    );
    expect(campo(r, "Iva").resultado).toBe("AUSENTE");
    expect(r.veredicto).toBe("COINCIDE");
  });

  it("sin CAE en la respuesta => AMBIGUO", () => {
    const r = compararConArca(payload(), NUMERO, respuesta({ CodAutorizacion: "" }));
    expect(r.veredicto).toBe("AMBIGUO");
    expect(r.autorizacion.cae).toBeNull();
    expect(r.motivosAmbiguedad.join(" ")).toContain("CAE");
  });

  it("Resultado distinto de A => AMBIGUO; sin Resultado pero con CAE no se exige", () => {
    expect(compararConArca(payload(), NUMERO, respuesta({ Resultado: "R" })).veredicto).toBe("AMBIGUO");
    expect(compararConArca(payload(), NUMERO, sin(respuesta(), "Resultado")).veredicto).toBe("COINCIDE");
  });

  it("los motivos de ambigüedad sólo se informan cuando el veredicto es AMBIGUO", () => {
    expect(compararConArca(payload(), NUMERO, respuesta()).motivosAmbiguedad).toEqual([]);
    expect(compararConArca(payload(), NUMERO, respuesta({ ImpTotal: 1 })).motivosAmbiguedad).toEqual([]);
  });
});

describe("compararConArca — tolerancia con el formato real de soap", () => {
  it("colecciones de un solo ítem (objeto en vez de arreglo) y nodos vacíos como texto", () => {
    const r = compararConArca(
      payload(),
      NUMERO,
      respuesta({
        Iva: { AlicIva: { Id: 5, BaseImp: 1000, Importe: 210 } },
        Tributos: "" as unknown as ResultGetCrudo["Tributos"],
        CbtesAsoc: "" as unknown as ResultGetCrudo["CbtesAsoc"],
        Opcionales: "" as unknown as ResultGetCrudo["Opcionales"],
      }),
    );
    expect(r.veredicto).toBe("COINCIDE");
    expect(campo(r, "Tributos").resultado).toBe("AUSENTE");
  });

  it("la moneda se compara sin importar mayúsculas ni espacios", () => {
    expect(compararConArca(payload(), NUMERO, respuesta({ MonId: " pes " })).veredicto).toBe("COINCIDE");
  });

  it("el informe es JSON puro (se guarda como evidencia)", () => {
    const r = compararConArca(payload(), NUMERO, respuesta());
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});
