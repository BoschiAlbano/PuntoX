import { describe, expect, it, vi } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import { fijarVencimientoPago } from "./vencimiento";

const dia = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** `tx` simulado con una tabla de comprobantes: updateMany respeta el where que usa la función. */
function txCon(comprobantes: { Id: bigint; TenantId: bigint; FechaVencimientoPago: Date | null }[]) {
  const updateMany = vi.fn(async ({ where, data }: any) => {
    let count = 0;
    for (const c of comprobantes) {
      if (c.Id !== where.Id || c.TenantId !== where.TenantId) continue;
      if (where.FechaVencimientoPago === null && c.FechaVencimientoPago !== null) continue;
      c.FechaVencimientoPago = data.FechaVencimientoPago;
      count++;
    }
    return { count };
  });
  return { tx: { comprobante: { updateMany } } as any, updateMany };
}

describe("fijarVencimientoPago (D9, R13)", () => {
  it("fija el vencimiento de un comprobante que no lo tiene", async () => {
    const tabla = [{ Id: 1n, TenantId: 1n, FechaVencimientoPago: null as Date | null }];
    const { tx, updateMany } = txCon(tabla);
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2026-12-03" });
    expect(tabla[0].FechaVencimientoPago).toEqual(dia("2026-12-03"));
    // Filtra por comercio y solo toca los que no tienen vencimiento
    expect(updateMany).toHaveBeenCalledWith({
      where: { Id: 1n, TenantId: 1n, FechaVencimientoPago: null },
      data: { FechaVencimientoPago: dia("2026-12-03") },
    });
  });

  it("no cambia un vencimiento ya puesto (idempotente)", async () => {
    const tabla = [{ Id: 1n, TenantId: 1n, FechaVencimientoPago: dia("2026-12-16") as Date | null }];
    const { tx } = txCon(tabla);
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2026-12-03" });
    expect(tabla[0].FechaVencimientoPago).toEqual(dia("2026-12-16"));
  });

  it("llamarla dos veces deja el primer vencimiento", async () => {
    const tabla = [{ Id: 1n, TenantId: 1n, FechaVencimientoPago: null as Date | null }];
    const { tx } = txCon(tabla);
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2026-12-03" });
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2026-12-20" });
    expect(tabla[0].FechaVencimientoPago).toEqual(dia("2026-12-03"));
  });

  it("no toca un comprobante de otro comercio", async () => {
    const tabla = [{ Id: 1n, TenantId: 2n, FechaVencimientoPago: null as Date | null }];
    const { tx } = txCon(tabla);
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2026-12-03" });
    expect(tabla[0].FechaVencimientoPago).toBeNull();
  });

  it("guarda el día sin correrlo (medianoche UTC, @db.Date)", async () => {
    const { tx, updateMany } = txCon([{ Id: 1n, TenantId: 1n, FechaVencimientoPago: null }]);
    await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha: "2027-01-01" });
    const guardado = updateMany.mock.calls[0][0].data.FechaVencimientoPago as Date;
    expect(guardado.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it.each(["16/12/2026", "2026-13-01", "2026-02-30", ""])("rechaza la fecha inválida %j con 400, sin escribir", async (fecha) => {
    const { tx, updateMany } = txCon([{ Id: 1n, TenantId: 1n, FechaVencimientoPago: null }]);
    const error = await fijarVencimientoPago(tx, { tenantId: 1n, comprobanteId: 1n, fecha }).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect((error as AppErrorClass).statusCode).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
