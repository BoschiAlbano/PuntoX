import { describe, expect, it, vi } from "vitest";
import { asegurarPerfilesPreventa, nombreLibre } from "./perfiles";

type Fila = { Id: bigint; Descripcion: string; Clave: string | null };

/** Base mínima en memoria: perfiles, catálogo de permisos y sus uniones. */
function base(iniciales: Fila[] = []) {
  const perfiles = [...iniciales];
  const permisos: { Id: bigint; Clave: string }[] = [];
  const uniones: { PerfilId: bigint; PermisoId: bigint; TenantId: bigint }[] = [];
  const tx = {
    perfiles: {
      findMany: vi.fn(async () => perfiles),
      create: vi.fn(async ({ data }: { data: Omit<Fila, "Id"> }) => {
        const fila = { ...data, Id: BigInt(100 + perfiles.length) };
        perfiles.push(fila);
        return fila;
      }),
    },
    permiso: {
      createMany: vi.fn(async ({ data }: { data: { Clave: string }[] }) => {
        for (const { Clave } of data)
          if (!permisos.some((p) => p.Clave === Clave))
            permisos.push({ Id: BigInt(permisos.length + 1), Clave });
      }),
      findMany: vi.fn(async ({ where }: { where: { Clave: { in: string[] } } }) =>
        permisos.filter((p) => where.Clave.in.includes(p.Clave)),
      ),
    },
    perfilPermiso: {
      createMany: vi.fn(async ({ data }: { data: typeof uniones }) => void uniones.push(...data)),
    },
  };
  const clavesDe = (clave: string) => {
    const id = perfiles.find((p) => p.Clave === clave)!.Id;
    return uniones
      .filter((u) => u.PerfilId === id)
      .map((u) => permisos.find((p) => p.Id === u.PermisoId)!.Clave);
  };
  return { tx: tx as never, perfiles, clavesDe, crear: tx.perfiles.create };
}

describe("asegurarPerfilesPreventa (D3, R2)", () => {
  it("crea los dos, cada uno solo con los permisos de su módulo (sin productos: muestra el costo)", async () => {
    const db = base();
    await asegurarPerfilesPreventa(db.tx, 3n);
    expect(db.perfiles.map((p) => [p.Descripcion, p.Clave])).toEqual([
      ["Preventista", "PREVENTISTA"],
      ["Repartidor", "REPARTIDOR"],
    ]);
    expect(db.clavesDe("PREVENTISTA")).toEqual([
      "calle_preventa:page", "calle_preventa:get", "calle_preventa:set",
    ]);
    expect(db.clavesDe("REPARTIDOR")).toEqual([
      "calle_reparto:page", "calle_reparto:get", "calle_reparto:set",
    ]);
  });

  it("repetirlo no duplica ni toca uno renombrado por el comercio", async () => {
    const db = base([{ Id: 1n, Descripcion: "Vendedor de calle", Clave: "PREVENTISTA" }]);
    await asegurarPerfilesPreventa(db.tx, 3n);
    await asegurarPerfilesPreventa(db.tx, 3n);
    expect(db.crear).toHaveBeenCalledTimes(1);
    expect(db.perfiles.map((p) => p.Descripcion)).toEqual(["Vendedor de calle", "Repartidor"]);
  });

  it("C5: si el comercio ya tiene un rol 'preventista', el predefinido lleva otro nombre", async () => {
    const db = base([{ Id: 1n, Descripcion: "PREVENTISTA", Clave: null }]);
    await asegurarPerfilesPreventa(db.tx, 3n);
    expect(db.perfiles.map((p) => p.Descripcion)).toEqual([
      "PREVENTISTA", "Preventista (PuntoX)", "Repartidor",
    ]);
  });
});

describe("nombreLibre", () => {
  it("busca el siguiente libre", () => {
    expect(nombreLibre("Preventista", ["preventista", "Preventista (PuntoX)"])).toBe(
      "Preventista (PuntoX 2)",
    );
  });
});
