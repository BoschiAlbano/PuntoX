/**
 * SPEC-ART-001 T3: concurrencia del aporte a la base común, en una base PostgreSQL de PRUEBA.
 *
 * Usa Prisma REAL y la función real `aportar`. Solo se mockea el almacenamiento de fotos.
 *
 * SE SALTEA salvo que exista `ARTICULOS_BASE_DB_TESTS=1`, para que `pnpm test` nunca toque la base.
 * NO LA CORRAS sin coordinar el destino (nunca producción). Con el `.env` de la base de prueba:
 *
 *   ARTICULOS_BASE_DB_TESTS=1 npx vitest run src/lib/articulosBase/aporte.concurrent.test.ts
 *
 * Datos: dos comercios nuevos ("ART-001 concurrencia …") con diez artículos del mismo código, que
 * se borran al terminar, igual que las entradas de esos códigos. Si algún código ya existiera en
 * la base común, no corre: nunca modifica una entrada ajena.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ACTIVO = process.env.ARTICULOS_BASE_DB_TESTS === "1";
const TIMEOUT = 60_000;

vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.ARTICULOS_BASE_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=12&pool_timeout=30`;
  }
});

const fotos = vi.hoisted(() => ({ guardadas: new Set<string>() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({
    storage: {
      from: () => ({
        upload: async (n: string) => (fotos.guardadas.add(n), { error: null }),
        remove: async (ns: string[]) => (ns.forEach((n) => fotos.guardadas.delete(n)), { error: null }),
        getPublicUrl: (n: string) => ({ data: { publicUrl: `https://prueba/${n}` } }),
      }),
    },
  }),
}));

import prisma from "@/DB/prisma";
import { aportar } from "./aporte";
import { codigoCompartible, tieneVerificadorCorrecto, variantesCodigo } from "./codigo";

/** UPC de prueba: se cargan artículos con 12 y con 13 dígitos. */
const UPC = [..."0123456789"].map((d) => "09990000991" + d).find(tieneVerificadorCorrecto)!;
const CODIGO = codigoCompartible(UPC)!;
const FORMAS = variantesCodigo(CODIGO);

const comercios: bigint[] = [];
const articulos: { id: bigint; tenantId: bigint }[] = [];

const borrarEntradas = () =>
  prisma.articuloBase.deleteMany({
    where: {
      CodigoBarra: { in: FORMAS },
      OR: [{ CreadoPorTenantId: { in: comercios } }, { Descripcion: { startsWith: "ART-001 " } }],
    },
  });
const leer = () => prisma.articuloBase.findMany({ where: { CodigoBarra: { in: FORMAS } } });
const aportarUno = (i: number, foto?: Buffer) =>
  aportar({ tenantId: articulos[i].tenantId, usuarioId: 0, articuloId: articulos[i].id, foto });

describe.skipIf(!ACTIVO)("aporte a la base común en PostgreSQL (SPEC-ART-001 R3)", () => {
  beforeAll(async () => {
    expect(await leer(), "el código de prueba ya existe en la base común").toHaveLength(0);
    const [plan, iva] = await Promise.all([
      prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } }),
      prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    ]);
    for (const letra of ["A", "B"]) {
      const { Id: TenantId } = await prisma.tenant.create({
        data: { Nombre: `ART-001 concurrencia ${letra}`, PlanId: plan.Id },
      });
      comercios.push(TenantId);
      const catalogo = { Descripcion: `ART-001 ${letra}`, EstaEliminado: false, TenantId };
      const [marca, rubro, unidad] = await Promise.all([
        prisma.marca.create({ data: catalogo }),
        prisma.rubro.create({ data: catalogo }),
        prisma.unidadMedida.create({ data: catalogo }),
      ]);
      const hora = new Date(0);
      await prisma.articulo.createMany({
        data: Array.from({ length: 5 }, (_, i) => ({
          TenantId,
          MarcaId: marca.Id,
          RubroId: rubro.Id,
          UnidadMedidaId: unidad.Id,
          IvaId: iva.Id,
          Codigo: i + 1,
          CodigoBarra: i % 2 ? UPC : CODIGO,
          Descripcion: `ART-001 ${letra}${i}`,
          ActivarLimiteVenta: false,
          LimiteVenta: 0,
          ActivarHoraVenta: false,
          HoraLimiteVentaDesde: hora,
          HoraLimiteVentaHasta: hora,
          PermiteStockNegativo: false,
          DescuentaStock: false,
          StockMinimo: 0,
          VencimientoDias: 0,
          EstaEliminado: false,
        })),
      });
    }
    const filas = await prisma.articulo.findMany({
      where: { TenantId: { in: comercios } },
      select: { Id: true, TenantId: true },
      orderBy: { Codigo: "asc" },
    });
    articulos.push(...filas.map((f) => ({ id: f.Id, tenantId: f.TenantId })));
    expect(articulos).toHaveLength(10);
  }, TIMEOUT);

  beforeEach(() => fotos.guardadas.clear());
  afterEach(async () => void (await borrarEntradas()), TIMEOUT);

  afterAll(async () => {
    const where = { TenantId: { in: comercios } };
    await prisma.articulo.deleteMany({ where });
    await Promise.all([
      prisma.marca.deleteMany({ where }),
      prisma.rubro.deleteMany({ where }),
      prisma.unidadMedida.deleteMany({ where }),
    ]);
    await prisma.tenant.deleteMany({ where: { Id: { in: comercios }, Nombre: { startsWith: "ART-001 " } } });
    await prisma.$disconnect();
  }, TIMEOUT);

  it("10 altas a la vez del mismo código, con foto, dejan una entrada y una sola foto", async () => {
    const r = await Promise.allSettled(articulos.map((_, i) => aportarUno(i, Buffer.from(`foto ${i}`))));
    expect(r.filter((x) => x.status === "rejected")).toEqual([]);

    const entradas = await leer();
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({ CodigoBarra: CODIGO, Estado: "SIN_REVISAR", TipoVenta: "UNIDAD" });
    expect(entradas[0].Descripcion).toMatch(/^ART-001 [AB]\d$/);
    // Queda solo la foto de la entrada: las demás se borraron
    expect([...fotos.guardadas].map((n) => `https://prueba/${n}`)).toEqual([entradas[0].ImageUrl]);
  }, TIMEOUT);

  it("completa lo vacío de una entrada vieja de 12 dígitos y conserva lo que ya tenía", async () => {
    await prisma.articuloBase.create({
      data: { CodigoBarra: UPC, Descripcion: "ART-001 original", Marca: "Propia", Fuente: "USUARIO" },
    });
    await Promise.all([aportarUno(0), aportarUno(1)]);

    const entradas = await leer();
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({ CodigoBarra: UPC, Descripcion: "ART-001 original", Marca: "Propia" });
    expect(entradas[0].UnidadMedida).toMatch(/^ART-001 [AB]$/);
    expect(entradas[0].IvaPorcentaje).not.toBeNull();
    expect(entradas[0].CategoriaId).toBeNull();
    // La hora se guarda en UTC, como la escribe Prisma
    expect(Math.abs(Date.now() - entradas[0].ModificadoEn.getTime())).toBeLessThan(10 * 60_000);
  }, TIMEOUT);

  it("si el superadmin la oculta mientras otro aporta, no cambia después", async () => {
    const { Id } = await prisma.articuloBase.create({
      data: { CodigoBarra: CODIGO, Descripcion: "ART-001 oculta", Fuente: "USUARIO" },
    });
    let aporte!: Promise<void>;
    let termino = false;
    await prisma.$transaction(
      async (tx) => {
        await tx.articuloBase.update({ where: { Id }, data: { Estado: "OCULTO" } });
        // Todavía no se confirmó: el aporte la ve "Sin revisar" y queda esperando la fila
        aporte = aportarUno(0, Buffer.from("foto")).finally(() => (termino = true));
        await new Promise((r) => setTimeout(r, 3_000));
        expect(termino).toBe(false);
      },
      { timeout: 15_000, maxWait: 10_000 },
    );
    await aporte;

    const [entrada] = await leer();
    expect(entrada).toMatchObject({ Estado: "OCULTO", Marca: null, IvaPorcentaje: null, ImageUrl: null });
    expect(fotos.guardadas.size).toBe(0);
  }, TIMEOUT);
});
