import { describe, expect, it, vi } from "vitest";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { cupoDelDia, mensajeSinCupo, type DbLimite } from "./limite";

interface Fila {
  Id: bigint;
  TenantId: bigint;
  Automatico: boolean;
  Estado: string;
  FechaEnvio: Date | null;
  FechaProgramada: Date | null;
}
interface Where {
  TenantId: bigint;
  Automatico: boolean;
  Id?: { not: bigint };
  OR: [{ FechaEnvio: { gte: Date; lt: Date } }, { Estado: string; FechaProgramada: Date }];
}

let id = 0n;
const fila = (o: Partial<Fila>): Fila => ({
  Id: ++id, TenantId: 1n, Automatico: false, Estado: "ENVIADO", FechaEnvio: null, FechaProgramada: null, ...o,
});
const enviado = (iso: string, o: Partial<Fila> = {}) => fila({ FechaEnvio: new Date(iso), ...o });

/** Base falsa que aplica el `where` de verdad sobre las filas. */
function armar(filas: Fila[], limite = 3) {
  return {
    tenant: { findUnique: vi.fn().mockResolvedValue({ Plan: { LimiteComunicadosDiarios: limite } }) },
    comunicadoProveedor: {
      count: vi.fn(async ({ where: w }: { where: Where }) => {
        const [envio, prog] = w.OR;
        return filas.filter(
          (f) =>
            f.TenantId === w.TenantId &&
            f.Automatico === w.Automatico &&
            f.Id !== w.Id?.not &&
            ((f.FechaEnvio !== null && f.FechaEnvio >= envio.FechaEnvio.gte && f.FechaEnvio < envio.FechaEnvio.lt) ||
              (f.Estado === prog.Estado && f.FechaProgramada?.getTime() === prog.FechaProgramada.getTime()))
        ).length;
      }),
    },
  } as unknown as DbLimite;
}
const cupo = (db: DbLimite, dia = "2026-12-26", excluirId?: bigint) =>
  cupoDelDia(db, { proveedorTenantId: 1n, dia, excluirId });

describe("cupoDelDia (D8, R4)", () => {
  it("cambia a la medianoche de Argentina, no a la de UTC", async () => {
    const db = armar([
      enviado("2026-12-26T02:59:59.999Z"), // 25/12 23:59 en Argentina
      enviado("2026-12-26T03:00:00.000Z"), // 26/12 00:00
      enviado("2026-12-27T02:59:59.999Z"), // 26/12 23:59, ya 27 en UTC
      enviado("2026-12-27T03:00:00.000Z"), // 27/12 00:00
    ]);
    expect((await cupo(db, "2026-12-25")).usados).toBe(1);
    expect(await cupo(db, "2026-12-26")).toEqual({ limite: 3, usados: 2, quedan: 1 });
    expect((await cupo(db, "2026-12-27")).usados).toBe(1);
    expect(fechaArgentina(new Date("2026-12-27T02:59:59.999Z"))).toBe("2026-12-26");
  });

  it("cuenta enviados, retirados y programados del día; no automáticos, borradores ni otros", async () => {
    const dia = new Date("2026-12-26T00:00:00Z");
    const hora = "2026-12-26T15:00:00Z";
    const db = armar([
      enviado(hora),
      enviado(hora, { Estado: "RETIRADO" }),
      fila({ Estado: "PROGRAMADO", FechaProgramada: dia }),
      enviado(hora, { FechaProgramada: dia }), // programado que ya salió: una sola vez
      enviado(hora, { Automatico: true }),
      enviado(hora, { TenantId: 2n }),
      fila({ Estado: "BORRADOR", FechaProgramada: dia }),
      fila({ Estado: "PROGRAMADO", FechaProgramada: new Date("2026-12-27T00:00:00Z") }),
    ], 10);
    expect(await cupo(db)).toEqual({ limite: 10, usados: 4, quedan: 6 });
  });

  it("no cuenta el comunicado excluido", async () => {
    const f = enviado("2026-12-26T15:00:00Z");
    expect((await cupo(armar([f]), "2026-12-26", f.Id)).usados).toBe(0);
  });

  it("quedan nunca es negativo", async () => {
    const db = armar([enviado("2026-12-26T15:00:00Z"), enviado("2026-12-26T16:00:00Z")], 1);
    expect(await cupo(db)).toEqual({ limite: 1, usados: 2, quedan: 0 });
  });

  it("rechaza un día inválido", async () => {
    await expect(cupo(armar([]), "2026-02-30")).rejects.toThrow("Fecha inválida");
  });
});

it.each([
  [3, "HOY", "Ya enviaste 3 comunicados hoy. Podés programarlo para mañana"],
  [1, "HOY", "Ya enviaste 1 comunicado hoy. Podés programarlo para mañana"],
  [3, "OTRO", "Ya tenés 3 comunicados para ese día. Elegí otro"],
  [1, "OTRO", "Ya tenés 1 comunicado para ese día. Elegí otro"],
  [0, "HOY", "Tu plan no incluye comunicados manuales"],
  [0, "OTRO", "Tu plan no incluye comunicados manuales"],
] as const)("mensajeSinCupo(%i, %s)", (limite, dia, texto) => {
  expect(mensajeSinCupo(limite, dia)).toBe(texto);
});
