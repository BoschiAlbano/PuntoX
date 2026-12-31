/** Contado o cuenta corriente en la autoventa (SPEC-CALLE-004 D7, PQ1, PQ2, R3). */
import { describe, expect, it } from "vitest";
import { condicionesAutoventa, type DatosCondiciones } from "./condiciones";

const con = (extra: Partial<DatosCondiciones> = {}) =>
  condicionesAutoventa({
    suspendido: false, cuentaActiva: true, tieneLimite: true, limite: 200_000,
    estadoCta: { saldo: 0, vencido: 0, diasAtraso: 0 }, enCurso: 0, tolerancia: 0,
    altaRevisada: true, puedeCobrar: true, total: 60_000, ...extra,
  });
const texto = (extra: Partial<DatosCondiciones>) => con(extra).motivo?.replace(/\s/g, " ");
const vencido = { saldo: 85_000, vencido: 85_000, diasAtraso: 2 };

describe("condicionesAutoventa", () => {
  it("al día y con crédito: las dos", () => {
    expect(con()).toEqual({ contado: true, ctaCte: true, motivo: null, credito: 200_000 });
  });

  it.each([
    [{ estadoCta: vencido }, /^Solo al contado: tiene \$ ?85\.000(,00)? vencidos$/],
    [{ suspendido: true }, /está suspendido/],
    [{ cuentaActiva: false }, /no tiene cuenta corriente/],
    [{ altaRevisada: false }, /todavía no lo revisó/],
    [{ total: 200_001 }, /le quedan \$ ?200\.000(,00)? de crédito/],
    [{ enCurso: 200_000, total: undefined }, /no le queda crédito/],
  ] as [Partial<DatosCondiciones>, RegExp][])("solo contado, con el motivo: %j", (extra, motivo) => {
    expect(con(extra)).toMatchObject({ contado: true, ctaCte: false });
    expect(texto(extra)).toMatch(motivo);
  });

  it("respeta los días de tolerancia (PQ1)", () => {
    expect(con({ estadoCta: { ...vencido, saldo: 10_000 }, tolerancia: 2 }).ctaCte).toBe(true);
    expect(con({ estadoCta: { ...vencido, saldo: 10_000 }, tolerancia: 1 }).ctaCte).toBe(false);
  });

  it("justo el crédito alcanza, y sin límite no se controla", () => {
    expect(con({ total: 200_000 }).ctaCte).toBe(true);
    expect(con({ total: 9_000_000, tieneLimite: false })).toMatchObject({ ctaCte: true, credito: null });
  });

  it("lo cobrado y sin facturar no agranda el crédito (corrección 1)", () => {
    // Vendió $36.000 al contado: el recibo ya bajó el saldo y la venta cuenta como en curso
    const d = { estadoCta: { saldo: -36_000, vencido: 0, diasAtraso: 0 }, enCurso: 36_000 };
    expect(con(d).credito).toBe(200_000);
    expect(con({ ...d, total: 200_001 }).ctaCte).toBe(false);
  });

  it("si no puede cobrar, no hay contado", () => {
    expect(con({ puedeCobrar: false })).toMatchObject({ contado: false, ctaCte: true });
    expect(con({ puedeCobrar: false, cuentaActiva: false })).toMatchObject({ contado: false, ctaCte: false });
    expect(texto({ puedeCobrar: false, cuentaActiva: false })).toMatch(/^No le podés vender: no tiene cuenta corriente/);
  });
});
