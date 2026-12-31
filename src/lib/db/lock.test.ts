/**
 * Tests de bloquearClave (SPEC-COR-001, D5 y R4): lock advisory de Postgres
 * a nivel transacción, tomado con $executeRaw y con la clave como parámetro.
 */
import { describe, it, expect, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "./lock";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import prisma from "@/DB/prisma";

// contadores.ts importa el cliente de Prisma: se mockea para no abrir conexiones.
vi.mock("@/DB/prisma", () => ({
  default: { $transaction: vi.fn() },
}));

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

// ---------------------------------------------------------------------------
// CAJA-001 T01: caracterización del lock advisory y de las claves que se usan HOY.
// No hay PostgreSQL: se verifica el SQL, el orden y qué escritores lo toman.
// ---------------------------------------------------------------------------

function sqlDe(tx: { $executeRaw: ReturnType<typeof vi.fn> }, n = 0) {
  const [strings] = tx.$executeRaw.mock.calls[n] as [TemplateStringsArray];
  return strings.join("?");
}

describe("bloquearClaveCompartida (CAJA-001 T04)", () => {
  it("usa pg_advisory_xact_lock_shared(hashtextextended(<clave>, 0)) con $executeRaw", async () => {
    const tx = { ...crearTx(), $queryRaw: vi.fn() };
    await bloquearClaveCompartida(tx as any, "auth-usuario:1:3");

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    const sql = sqlDe(tx);
    expect(sql).toContain("pg_advisory_xact_lock_shared(hashtextextended(");
    expect(sql).toMatch(/hashtextextended\(\?\s*,\s*0\)/);
    // no es la variante de sesión ni la que no espera
    expect(sql).not.toContain("pg_try_advisory");
    expect(sql).not.toMatch(/pg_advisory_lock/);
  });

  it("pasa la clave como parámetro y no la concatena al texto SQL", async () => {
    const tx = crearTx();
    const clave = "auth-rol:1:2'); DROP TABLE \"Perfiles\"; --";
    await bloquearClaveCompartida(tx as any, clave);

    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual([clave]);
    expect(strings.join("")).not.toContain("DROP TABLE");
  });

  it("devuelve void y propaga el error si la consulta falla", async () => {
    await expect(bloquearClaveCompartida(crearTx() as any, "auth-rol:1:2")).resolves.toBeUndefined();
    const tx = { $executeRaw: vi.fn().mockRejectedValue(new Error("boom")) };
    await expect(bloquearClaveCompartida(tx as any, "auth-rol:1:2")).rejects.toThrow("boom");
  });

  it("no cambia el modo exclusivo de bloquearClave", async () => {
    const tx = crearTx();
    await bloquearClave(tx as any, "caja:1:5");
    expect(sqlDe(tx)).toContain("pg_advisory_xact_lock(");
    expect(sqlDe(tx)).not.toContain("_shared");
  });
});

describe("configurarTimeoutLocks (CAJA-001 T06)", () => {
  it("ejecuta SET LOCAL lock_timeout = '5s' con $executeRaw, sin parámetros", async () => {
    const tx = { ...crearTx(), $queryRaw: vi.fn(), $executeRawUnsafe: vi.fn() };
    await configurarTimeoutLocks(tx as any);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual([]);
    expect(strings.join("")).toBe("SET LOCAL lock_timeout = '5s'");
  });

  it("es LOCAL (dura la transacción) y no SET de sesión", async () => {
    const tx = crearTx();
    await configurarTimeoutLocks(tx as any);
    expect(sqlDe(tx)).toMatch(/^SET LOCAL /);
  });

  it("devuelve void y propaga el error si la consulta falla", async () => {
    await expect(configurarTimeoutLocks(crearTx() as any)).resolves.toBeUndefined();
    const tx = { $executeRaw: vi.fn().mockRejectedValue(new Error("boom")) };
    await expect(configurarTimeoutLocks(tx as any)).rejects.toThrow("boom");
  });
});

describe("bloquearClave — lock transaccional (CAJA-001 T01)", () => {
  it("es un lock de transacción bloqueante: no usa el lock de sesión ni la variante try", async () => {
    const tx = crearTx();
    await bloquearClave(tx as any, "caja:1:5");

    const sql = sqlDe(tx);
    expect(sql).toContain("pg_advisory_xact_lock(");
    // pg_advisory_lock (sesión) no se libera solo al terminar la transacción
    expect(sql).not.toMatch(/pg_advisory_lock\(/);
    // pg_try_advisory_* no espera: devolvería false en lugar de serializar
    expect(sql).not.toContain("pg_try_advisory");
    // no hay desbloqueo explícito: lo libera el commit o el rollback
    expect(sql).not.toContain("unlock");
  });

  it("devuelve void aunque $executeRaw devuelva un número, y toma un único lock por llamada", async () => {
    const tx = crearTx();
    await expect(bloquearClave(tx as any, "caja:1:5")).resolves.toBeUndefined();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("solo usa el cliente tx recibido (exige una transacción, no el cliente global)", async () => {
    const tx = crearTx();
    await bloquearClave(tx as any, "caja:1:5");
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("dos claves distintas son dos locks distintos y la misma clave se pasa igual cada vez", async () => {
    const tx = crearTx();
    await bloquearClave(tx as any, "caja:1:5");
    await bloquearClave(tx as any, "caja:1:6");
    await bloquearClave(tx as any, "caja:1:5");

    const valores = tx.$executeRaw.mock.calls.map(([, ...v]) => v[0]);
    expect(valores).toEqual(["caja:1:5", "caja:1:6", "caja:1:5"]);
  });
});

describe("clave contador:{tenant}:{tipo} (getNextNumeroComprobante)", () => {
  function txContador(valorActual: number | null = 7) {
    const orden: string[] = [];
    const t = {
      $executeRaw: vi.fn(async () => {
        orden.push("lock");
        return 1;
      }),
      contador: {
        findFirst: vi.fn(async () => {
          orden.push("findFirst");
          return valorActual === null ? null : { Id: 11n, Valor: valorActual };
        }),
        create: vi.fn(async () => {
          orden.push("create");
          return { Id: 12n, Valor: 0 };
        }),
        update: vi.fn(async () => {
          orden.push("update");
          return { Id: 11n, Valor: (valorActual ?? 0) + 1 };
        }),
      },
    };
    return { t, orden };
  }

  it("con tx: toma el lock con la clave contador:{tenant}:{tipo} ANTES de buscar, crear o actualizar", async () => {
    const { t, orden } = txContador(7);
    const numero = await getNextNumeroComprobante(1n, 6, null, t as any);

    expect(numero).toBe(8);
    expect(orden).toEqual(["lock", "findFirst", "update"]);
    const [, ...valores] = t.$executeRaw.mock.calls[0] as unknown as [unknown, ...unknown[]];
    expect(valores).toEqual(["contador:1:6"]);
    expect(sqlDe(t as any)).toContain("pg_advisory_xact_lock(");
  });

  it("la clave no incluye la sucursal, aunque se pase (todas las sucursales compiten por el mismo lock)", async () => {
    const { t } = txContador(7);
    await getNextNumeroComprobante(3n, 2, 99n, t as any);

    const [, ...valores] = t.$executeRaw.mock.calls[0] as unknown as [unknown, ...unknown[]];
    expect(valores).toEqual(["contador:3:2"]);
  });

  it("sin contador existente lo crea con Valor 0 (después del lock) y lo incrementa en 1", async () => {
    const { t, orden } = txContador(null);
    const numero = await getNextNumeroComprobante(1n, 6, null, t as any);

    expect(orden).toEqual(["lock", "findFirst", "create", "update"]);
    expect(t.contador.create).toHaveBeenCalledWith({
      data: {
        TenantId: 1n,
        TipoComprobante: 6,
        SucursalId: null,
        Valor: 0,
        EstaEliminado: false,
      },
    });
    expect(t.contador.update).toHaveBeenCalledWith({
      where: { Id: 12n },
      data: { Valor: { increment: 1 } },
    });
    expect(numero).toBe(1);
  });

  it("sin tx abre su propia $transaction y toma el lock con ese tx", async () => {
    const { t } = txContador(7);
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
      cb(t)) as never);

    const numero = await getNextNumeroComprobante(1n, 4);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(t.$executeRaw).toHaveBeenCalledTimes(1);
    expect(numero).toBe(8);
  });
});

describe("quién toma locks advisory hoy (CAJA-001 T01)", () => {
  const SRC = fileURLToPath(new URL("../../", import.meta.url));

  function archivosFuente(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) return archivosFuente(ruta);
      return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [ruta] : [];
    });
  }

  it("// Caracterización CAJA-001 T01: comportamiento actual — solo la apertura de caja y los contadores llaman a bloquearClave", () => {
    const llamadores = archivosFuente(SRC)
      .filter((f) => /\bbloquearClave\(/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f).split("\\").join("/"))
      .filter((f) => f !== "lib/db/lock.ts")
      .sort();

    // Ni la venta, la compra, los cobros, los gastos, las notas ni el cierre de caja
    // toman hoy un lock de caja: esta lista debe crecer cuando lo hagan las tareas siguientes.
    // T04: PATCH/DELETE de roles toman `auth-rol` exclusivo (cambio de permisos/baja de rol).
    // T05: la modalidad de caja toma `caja-config` (lo agrega la tarea T05).
    // T05B: alta/edición/baja de sucursal toman `caja-config` y `caja:` (override y estado).
    // T06: la apertura de caja ya no llama a bloquearClave() directo (toma `caja-config`
    // compartido y delega el lock exclusivo de la sucursal en `sesionCaja.ts`).
    // T14: los revocadores de usuario toman `auth-usuario` exclusivo (bloqueo/desbloqueo,
    // alta/baja, cambio de rol y de acceso a sucursales, bloqueo por intentos fallidos).
    // PROV-011 T06: `categoriasLocks.ts` toma `catmkt:categorias` y `catmkt:tenant:<id>` (G→T).
    // SPEC-STOCK-001 (PD5): desactivar una sucursal toma `transferencias:` exclusivo (no es de caja).
    // SPEC-ART-001 T5: el alta de un artículo con marca, rubro o unidad nuevos toma `catalogos:<tenant>`
    // como primer lock de su transacción, y no toma ningún otro advisory.
    // SPEC-PROV-012: los cambios de comunicados de un proveedor toman `comunicados:<tenant>` como primer
    // lock de su transacción, y no toman ningún otro advisory.
    // SPEC-CALLE-001: guardar una zona de venta toma `zona-venta:<tenant>`, y guardar el orden de una
    // ruta, `ruta-preventa:<tenant>:<preventista>`; cada transacción toma solo el suyo.
    // SPEC-CALLE-002: un envío del preventista toma `calle:<tenant>:<usuario>:<clave>` como primer lock y,
    // al final, `visita:…`; registrar una visita toma solo `visita:…`. Siempre en ese orden.
    // SPEC-CALLE-003: `rendicion:<tenant>:<usuario>` va después de la clave del envío y de la caja, y antes
    // del contador de recibos.
    // SPEC-CALLE-004: el alta rápida de un cliente toma `alta-cliente:<tenant>` después de la clave del envío,
    // y ningún otro.
    expect(llamadores).toEqual([
      "app/api/admin/tenants/[id]/usuarios/route.ts",
      "app/api/empleados/route.ts",
      "app/api/roles/route.ts",
      "app/api/sucursales/[id]/route.ts",
      "app/api/sucursales/route.ts",
      "lib/auth/intentosFallidos.ts",
      "lib/caja/configuracionModalidad.ts",
      "lib/caja/sesionCaja.ts",
      "lib/calle/operacion.ts",
      "lib/calle/rendicion.ts",
      "lib/calle/visita.ts",
      "lib/catalogos/descripcionRepetida.ts",
      "lib/clientes/altaRapida.ts",
      "lib/comunicados/envio.ts",
      "lib/marketplace/categoriasLocks.ts",
      "lib/preventa/cartera.ts",
      "lib/preventa/zonas.ts",
      "lib/services/contadores.ts",
      "lib/stock/transferencias.ts",
    ]);
  });
});
