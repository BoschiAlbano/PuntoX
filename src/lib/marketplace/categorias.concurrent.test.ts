/**
 * SPEC-PROV-011 T06: concurrencia REAL de los locks de categorías (Postgres, advisory locks).
 *
 * SE SALTEA salvo que exista `CATMKT_DB_TESTS=1`, para que `pnpm test` nunca toque la base.
 * Solo toma locks advisory: no lee ni escribe ninguna tabla. Se corre en T19, serial y con el
 * destino de la base verificado y avisado a Albano:
 *
 *   CATMKT_DB_TESTS=1 npx vitest run src/lib/marketplace/categorias.concurrent.test.ts
 *
 * La tabla de escenarios del plan ("Escenarios de concurrencia") que dependen de filas
 * (deshabilitar vs publicar) se completan en T19 con los datos del comercio de prueba.
 */
import { describe, it, expect } from "vitest";
import { conLocksDeCategorias } from "./categoriasLocks";
import { MENSAJE_CAMBIO_EN_CURSO } from "./categorias";

const ACTIVO = process.env.CATMKT_DB_TESTS === "1";
const TIMEOUT = 60_000;
/** Comercio inexistente: solo da nombre a la clave del lock. */
const TENANT = 990_000_001;

/** Toma los locks y los retiene hasta llamar a `soltar`. */
function retener(opciones: Parameters<typeof conLocksDeCategorias>[0]) {
  let soltar!: () => void;
  let tomado!: () => void;
  const listo = new Promise<void>((r) => (tomado = r));
  const fin = new Promise<void>((r) => (soltar = r));
  const corrida = conLocksDeCategorias(opciones, async () => {
    tomado();
    await fin;
  });
  return { listo, soltar, corrida };
}

describe.skipIf(!ACTIVO)("locks de categorías (Postgres real)", () => {
  it(
    "dos publicaciones a la vez (G y T compartidos) no se esperan",
    async () => {
      const a = retener({ global: "compartido", tenant: "compartido", tenantId: TENANT });
      await a.listo;
      const b = retener({ global: "compartido", tenant: "compartido", tenantId: TENANT });
      await b.listo;
      a.soltar();
      b.soltar();
      await Promise.all([a.corrida, b.corrida]);
    },
    TIMEOUT,
  );

  it(
    "PUT categorias (T exclusivo) frena a una publicación del mismo comercio: 409 claro",
    async () => {
      const put = retener({ global: "compartido", tenant: "exclusivo", tenantId: TENANT });
      await put.listo;
      await expect(
        conLocksDeCategorias({ global: "compartido", tenant: "compartido", tenantId: TENANT }, async () => 1),
      ).rejects.toMatchObject({ statusCode: 409, message: MENSAJE_CAMBIO_EN_CURSO });
      put.soltar();
      await put.corrida;
    },
    TIMEOUT,
  );

  it(
    "PUT categorias no frena a otro comercio",
    async () => {
      const put = retener({ global: "compartido", tenant: "exclusivo", tenantId: TENANT });
      await put.listo;
      await expect(
        conLocksDeCategorias({ global: "compartido", tenant: "exclusivo", tenantId: TENANT + 1 }, async () => 1),
      ).resolves.toBe(1);
      put.soltar();
      await put.corrida;
    },
    TIMEOUT,
  );

  it(
    "deshabilitar una categoría (G exclusivo) frena a una publicación (G compartido): 409",
    async () => {
      const admin = retener({ global: "exclusivo" });
      await admin.listo;
      await expect(
        conLocksDeCategorias({ global: "compartido", tenant: "compartido", tenantId: TENANT }, async () => 1),
      ).rejects.toMatchObject({ statusCode: 409 });
      admin.soltar();
      await admin.corrida;
    },
    TIMEOUT,
  );
});
