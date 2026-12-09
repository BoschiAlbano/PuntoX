/**
 * Tests de bloquearClave (SPEC-COR-001, D5 y R4): lock advisory de Postgres
 * a nivel transacción, tomado con $executeRaw y con la clave como parámetro.
 */
import { describe, it, expect, vi } from "vitest";
import { bloquearClave } from "./lock";

function crearTx() {
  return { $executeRaw: vi.fn().mockResolvedValue(1) };
}

describe("bloquearClave", () => {
  it("ejecuta $executeRaw una sola vez (no $queryRaw)", async () => {
    const tx = { ...crearTx(), $queryRaw: vi.fn() };
    await bloquearClave(tx as any, "caja:1:0");
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it("usa pg_advisory_xact_lock(hashtextextended(<clave>, 0)) en el SQL", async () => {
    const tx = crearTx();
    await bloquearClave(tx as any, "contador:1:FACTURA_A");

    const [strings] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray];
    const sql = strings.join("?");
    expect(sql).toContain("pg_advisory_xact_lock(hashtextextended(");
    expect(sql).toMatch(/hashtextextended\(\?\s*,\s*0\)/);
  });

  it("pasa la clave como parámetro del template, no interpolada en el texto", async () => {
    const tx = crearTx();
    const clave = "caja:7:3";
    await bloquearClave(tx as any, clave);

    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual([clave]);
    expect(strings.join("")).not.toContain(clave);
  });

  it("una clave con comillas o SQL no se concatena al texto (queda como parámetro)", async () => {
    const tx = crearTx();
    const clave = "caja:1:0'); DROP TABLE \"Caja\"; --";
    await bloquearClave(tx as any, clave);

    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual([clave]);
    expect(strings.join("")).not.toContain("DROP TABLE");
  });

  it("propaga el error si la consulta falla", async () => {
    const tx = { $executeRaw: vi.fn().mockRejectedValue(new Error("boom")) };
    await expect(bloquearClave(tx as any, "caja:1:0")).rejects.toThrow("boom");
  });
});
