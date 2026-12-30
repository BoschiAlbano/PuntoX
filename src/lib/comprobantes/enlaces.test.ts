/**
 * Links para compartir un comprobante (SPEC-COMP-002): código aleatorio (R2),
 * reutilización del vigente (D5), regla R4 (v1.3.0), anulación, link que no anda (R3),
 * multi-tenant (R1) y aperturas (R6).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "crypto";
import prisma from "@/DB/prisma";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import {
  anularEnlace,
  buscarEnlacePorToken,
  crearOReutilizarEnlace,
  esCompartible,
  evaluarCompartible,
  obtenerEnlaceVigente,
  registrarAcceso,
} from "./enlaces";

const enlaceDb = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/DB/prisma", () => {
  const cliente = {
    comprobante: { findFirst: vi.fn() },
    enlaceComprobante: enlaceDb,
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  // La transacción usa el mismo cliente falso
  cliente.$transaction.mockImplementation(
    async (fn: (tx: typeof cliente) => unknown) => fn(cliente),
  );
  return { default: cliente };
});

// `randomBytes` real, pero espiable: permite ver cuántos bytes se piden y fijar
// el resultado para comprobar que el código sale solo de ahí (R2).
vi.mock("crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("crypto")>();
  return { ...actual, default: actual, randomBytes: vi.fn(actual.randomBytes) };
});

vi.mock("@/lib/services/facturacion.service", () => ({ isFacturacionElectronicaHabilitada: vi.fn() }));

const TENANT = 7n;
const USUARIO = 3n;
const COMPROBANTE = 100n;

const FACTURA_A = 1;
const FACTURA_B = 2;
const PRESUPUESTO = 4;
const REMITO = 5;
const NOTA_CREDITO = 6;
const CUENTA_CORRIENTE = 7;
const COMPRA = 8;
const NOTA_DEBITO = 10;

const TOKEN_OK = "abcdefghijklmnopqrstuv"; // 22 caracteres

const comprobante = (
  tipo: number,
  fe: { Estado: string; CAE: string | null } | null = null,
) => ({ TipoComprobante: tipo, FacturaElectronica: fe });

const AUTORIZADA = { Estado: "AUTORIZADO", CAE: "74123456789012" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("evaluarCompartible / esCompartible (R4)", () => {
  const PENDIENTE = { Estado: "PENDIENTE", CAE: null };
  const RECHAZADA = { Estado: "RECHAZADO", CAE: null };
  const FISCALES = [FACTURA_A, FACTURA_B, 3, NOTA_CREDITO, NOTA_DEBITO];

  it("sin registro de ARCA, facturas y notas se comparten", () => {
    for (const tipo of FISCALES) {
      expect(esCompartible({ tipoComprobante: tipo })).toBe(true);
      expect(esCompartible({ tipoComprobante: tipo, facturaElectronica: null })).toBe(true);
    }
  });

  it("con registro de ARCA pendiente o rechazado, no se comparten", () => {
    for (const tipo of FISCALES) {
      expect(esCompartible({ tipoComprobante: tipo, facturaElectronica: PENDIENTE })).toBe(false);
      expect(esCompartible({ tipoComprobante: tipo, facturaElectronica: RECHAZADA })).toBe(false);
    }
  });

  it("con registro autorizado y CAE, se comparten", () => {
    for (const tipo of FISCALES) {
      expect(esCompartible({ tipoComprobante: tipo, facturaElectronica: AUTORIZADA })).toBe(true);
    }
  });

  it("autorizada pero sin CAE no cuenta como autorizada", () => {
    expect(
      esCompartible({
        tipoComprobante: FACTURA_A,
        facturaElectronica: { Estado: "AUTORIZADO", CAE: null },
      }),
    ).toBe(false);
  });

  it("presupuestos y remitos siempre se comparten", () => {
    for (const tipo of [PRESUPUESTO, REMITO]) {
      expect(esCompartible({ tipoComprobante: tipo })).toBe(true);
      expect(esCompartible({ tipoComprobante: tipo, facturaElectronica: PENDIENTE })).toBe(true);
    }
  });

  it("no comparte cuenta corriente ni compras", () => {
    for (const tipo of [CUENTA_CORRIENTE, COMPRA, 9, 99]) {
      const r = evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: AUTORIZADA });
      expect(r.compartible).toBe(false);
      expect(r.motivo).toBeTruthy();
    }
  });

  it("el motivo distingue factura de nota", () => {
    expect(
      evaluarCompartible({ tipoComprobante: FACTURA_A, facturaElectronica: PENDIENTE }).motivo,
    ).toBe("Esta factura todavía no tiene CAE: compartila cuando ARCA la autorice.");
    expect(
      evaluarCompartible({ tipoComprobante: NOTA_CREDITO, facturaElectronica: PENDIENTE }).motivo,
    ).toContain("Esta nota todavía no tiene CAE");
  });
});

describe("obtenerEnlaceVigente", () => {
  it("filtra por comprobante, comercio y no anulado", async () => {
    enlaceDb.findFirst.mockResolvedValue({ Id: 1n, Token: TOKEN_OK });

    const r = await obtenerEnlaceVigente(COMPROBANTE, TENANT);

    expect(r).toMatchObject({ Token: TOKEN_OK });
    expect(enlaceDb.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ComprobanteId: COMPROBANTE, TenantId: TENANT, EstaEliminado: false },
      }),
    );
  });

  it("devuelve null si no hay link vigente", async () => {
    enlaceDb.findFirst.mockResolvedValue(null);
    expect(await obtenerEnlaceVigente(COMPROBANTE, TENANT)).toBeNull();
  });
});

describe("crearOReutilizarEnlace", () => {
  it("el comprobante no existe, es de otro comercio o está dado de baja: 404", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

    await expect(
      crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
    ).rejects.toMatchObject({ statusCode: 404 });

    expect(prisma.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { Id: COMPROBANTE, TenantId: TENANT, EstaEliminado: false },
      }),
    );
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("factura con registro de ARCA pendiente: 400 con mensaje claro", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      comprobante(FACTURA_A, { Estado: "PENDIENTE", CAE: null }) as never,
    );

    await expect(
      crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Esta factura todavía no tiene CAE: compartila cuando ARCA la autorice.",
    });
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("factura con registro de ARCA rechazado: 400", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      comprobante(FACTURA_B, { Estado: "RECHAZADO", CAE: null }) as never,
    );

    await expect(
      crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("factura sin registro de ARCA en un comercio que la usa: 400, no crea el link (PD7)", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(FACTURA_A, null) as never);
    enlaceDb.findFirst.mockResolvedValue(null);

    await expect(
      crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(TENANT);
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("si ese comprobante ya tenía un link vigente, lo devuelve y sigue andando (PD7)", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(FACTURA_A, null) as never);
    enlaceDb.findFirst.mockResolvedValue({ Token: TOKEN_OK });

    expect(await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO)).toEqual({
      token: TOKEN_OK,
      creado: false,
    });
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("factura de un comercio sin ARCA se comparte", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(FACTURA_A, null) as never);
    enlaceDb.findFirst.mockResolvedValue(null);
    enlaceDb.create.mockImplementation(async ({ data }: { data: { Token: string } }) => ({
      Token: data.Token,
    }));

    const r = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(r.creado).toBe(true);
  });

  it("el tipo no compartible (cuenta corriente) da 400", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(CUENTA_CORRIENTE) as never);

    await expect(
      crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("el recibo cobrado en la calle sí se comparte (SPEC-CALLE-003 D8)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...comprobante(CUENTA_CORRIENTE), Comprobante_CuentaCorriente: { RendicionCalleId: 1n },
    } as never);
    enlaceDb.findFirst.mockResolvedValue({ Id: 1n, Token: TOKEN_OK });
    expect((await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO)).token).toBe(TOKEN_OK);
  });

  it("factura autorizada con CAE: crea el link con un código de 22 caracteres base64url", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      comprobante(FACTURA_A, AUTORIZADA) as never,
    );
    enlaceDb.findFirst.mockResolvedValue(null);
    enlaceDb.create.mockImplementation(async ({ data }: { data: { Token: string } }) => ({
      Token: data.Token,
    }));

    const r = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(r.creado).toBe(true);
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(enlaceDb.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          TenantId: TENANT,
          ComprobanteId: COMPROBANTE,
          Token: r.token,
          UsuarioId: USUARIO,
        },
      }),
    );
  });

  it("un presupuesto se comparte sin mirar ARCA", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(PRESUPUESTO) as never);
    enlaceDb.findFirst.mockResolvedValue(null);
    enlaceDb.create.mockImplementation(async ({ data }: { data: { Token: string } }) => ({
      Token: data.Token,
    }));

    const r = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(r.creado).toBe(true);
  });

  it("D5: si ya hay un link vigente lo devuelve sin crear otro", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(PRESUPUESTO) as never);
    enlaceDb.findFirst.mockResolvedValue({ Token: TOKEN_OK });

    const r = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(r).toEqual({ token: TOKEN_OK, creado: false });
    expect(enlaceDb.create).not.toHaveBeenCalled();
  });

  it("busca y crea dentro de una transacción que bloquea el comprobante", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(REMITO) as never);
    enlaceDb.findFirst.mockResolvedValue({ Token: TOKEN_OK });

    await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it("los códigos creados son distintos entre sí", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(REMITO) as never);
    enlaceDb.findFirst.mockResolvedValue(null);
    enlaceDb.create.mockImplementation(async ({ data }: { data: { Token: string } }) => ({
      Token: data.Token,
    }));

    const tokens = new Set<string>();
    for (let i = 0; i < 20; i++) {
      tokens.add((await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO)).token);
    }
    expect(tokens.size).toBe(20);
  });
});

describe("anularEnlace", () => {
  it("marca el link como anulado con fecha y usuario, filtrando por comercio", async () => {
    enlaceDb.updateMany.mockResolvedValue({ count: 1 });

    await anularEnlace(COMPROBANTE, TENANT, USUARIO);

    expect(enlaceDb.updateMany).toHaveBeenCalledWith({
      where: { ComprobanteId: COMPROBANTE, TenantId: TENANT, EstaEliminado: false },
      data: {
        EstaEliminado: true,
        FechaAnulacion: expect.any(Date),
        UsuarioAnulacionId: USUARIO,
      },
    });
  });

  it("si no había link vigente: 404", async () => {
    enlaceDb.updateMany.mockResolvedValue({ count: 0 });

    await expect(anularEnlace(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("buscarEnlacePorToken (R1, R3)", () => {
  it("un código con mal formato da null sin ir a la base", async () => {
    for (const malo of ["", "corto", `${TOKEN_OK}x`, "abcdefghijklmnopqrst+/", "abcdefghijklmnopqrst  "]) {
      expect(await buscarEnlacePorToken(malo)).toBeNull();
    }
    expect(enlaceDb.findFirst).not.toHaveBeenCalled();
  });

  it("devuelve el link, el comercio y el comprobante", async () => {
    enlaceDb.findFirst.mockResolvedValue({ Id: 5n, TenantId: TENANT, ComprobanteId: COMPROBANTE });

    const r = await buscarEnlacePorToken(TOKEN_OK);

    expect(r).toEqual({ enlaceId: 5n, tenantId: TENANT, comprobanteId: COMPROBANTE });
  });

  it("pide link no anulado y comprobante no dado de baja", async () => {
    enlaceDb.findFirst.mockResolvedValue(null);

    await buscarEnlacePorToken(TOKEN_OK);

    expect(enlaceDb.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          Token: TOKEN_OK,
          EstaEliminado: false,
          Comprobante: { EstaEliminado: false },
        },
      }),
    );
  });

  it("devuelve null si no existe, está anulado o el comprobante está dado de baja", async () => {
    enlaceDb.findFirst.mockResolvedValue(null);
    expect(await buscarEnlacePorToken(TOKEN_OK)).toBeNull();
  });
});

describe("registrarAcceso (R6)", () => {
  it("suma una apertura y actualiza el último acceso", async () => {
    enlaceDb.update.mockResolvedValue({});

    await registrarAcceso(5n);

    expect(enlaceDb.update).toHaveBeenCalledWith({
      where: { Id: 5n },
      data: { Accesos: { increment: 1 }, UltimoAcceso: expect.any(Date) },
    });
  });

  it("nunca lanza: si la escritura falla, lo registra en consola", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    enlaceDb.update.mockRejectedValue(new Error("base caída"));

    await expect(registrarAcceso(5n)).resolves.toBeUndefined();
    expect(consola).toHaveBeenCalled();
    consola.mockRestore();
  });
});

describe("código del link (D1, R2)", () => {
  const crearConMocks = async (comprobanteId = COMPROBANTE) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante(REMITO) as never);
    enlaceDb.findFirst.mockResolvedValue(null);
    enlaceDb.create.mockImplementation(async ({ data }: { data: { Token: string } }) => ({
      Token: data.Token,
    }));
    return crearOReutilizarEnlace(comprobanteId, TENANT, USUARIO);
  };

  it("pide 16 bytes aleatorios y el código es su base64url, de 22 caracteres", async () => {
    // 0xfb 0xff dan '-' y '_': distingue base64url de base64 común
    const bytes = Buffer.from([0xfb, 0xff, 0xbf, 0xfe, ...Array(12).fill(0xfa)]);
    vi.mocked(randomBytes).mockReturnValueOnce(bytes as never);

    const { token } = await crearConMocks();

    expect(randomBytes).toHaveBeenCalledWith(16);
    expect(token).toBe(bytes.toString("base64url"));
    expect(token).toHaveLength(22);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(token).toMatch(/[-_]/);
  });

  it("nunca lleva '+', '/', '=' ni espacios (cientos de códigos)", async () => {
    for (let i = 0; i < 300; i++) {
      const { token } = await crearConMocks();
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    }
  });

  it("no se arma con el Id del comprobante: dos Ids distintos con los mismos bytes dan el mismo código", async () => {
    const bytes = Buffer.alloc(16, 0x11);
    vi.mocked(randomBytes).mockReturnValueOnce(bytes as never);
    const a = await crearConMocks(123456789012345678n);
    vi.mocked(randomBytes).mockReturnValueOnce(bytes as never);
    const b = await crearConMocks(42n);

    expect(a.token).toBe(b.token);
    expect(a.token).not.toContain("123456789012345678");
  });
});

describe("buscarEnlacePorToken: código con mal formato (R3)", () => {
  // Tienen caracteres válidos o largo 22, pero no cumplen el formato
  const MALOS: Array<[string, unknown]> = [
    ["vacío", ""],
    ["21 caracteres", "abcdefghijklmnopqrstu"],
    ["23 caracteres", "abcdefghijklmnopqrstuvw"],
    ["con '+'", "abcdefghijklmnopqrst+v"],
    ["con '/'", "abcdefghijklmnopqrst/v"],
    ["con '='", "abcdefghijklmnopqrstu="],
    ["con relleno '=='", "abcdefghijklmnopqrs=="],
    ["con espacios", "abcdefghij lmnopqrstuv"],
    ["con espacio al final (22)", "abcdefghijklmnopqrstu "],
    ["con salto de línea", "abcdefghijklmnopqrst\nv"],
    ["con punto", "abcdefghijklmnopqrst.v"],
    ["con tilde", "abcdefghijklmnopqrstúv"],
    ["con %", "abcdefghijklmnopqrst%2f"],
    ["con comilla", "abcdefghijklmnopqrst'v"],
    ["undefined", undefined],
    ["null", null],
    ["número", 1234567890123456789012],
    ["arreglo", [TOKEN_OK]],
  ];

  it.each(MALOS)("%s: null y no consulta la base", async (_nombre, valor) => {
    expect(await buscarEnlacePorToken(valor as string)).toBeNull();
    expect(enlaceDb.findFirst).not.toHaveBeenCalled();
  });

  it("el alfabeto base64url completo (A-Z a-z 0-9 - _) sí se consulta", async () => {
    enlaceDb.findFirst.mockResolvedValue(null);
    await buscarEnlacePorToken("AZaz09-_AZaz09-_AZaz09");
    expect(enlaceDb.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe("escenarios con un almacén en memoria (D2, D5, R1, R3, R6)", () => {
  type EnlaceFila = {
    Id: bigint;
    TenantId: bigint;
    ComprobanteId: bigint;
    Token: string;
    UsuarioId: bigint;
    FechaCreacion: Date;
    EstaEliminado: boolean;
    FechaAnulacion: Date | null;
    UsuarioAnulacionId: bigint | null;
    Accesos: number;
    UltimoAcceso: Date | null;
  };
  type ComprobanteFila = {
    TenantId: bigint;
    EstaEliminado: boolean;
    TipoComprobante: number;
    FacturaElectronica: { Estado: string; CAE: string | null } | null;
  };
  type Where = {
    Token?: string;
    ComprobanteId?: bigint;
    TenantId?: bigint;
    EstaEliminado?: boolean;
    Comprobante?: { EstaEliminado?: boolean };
  };

  const OTRO_TENANT = 8n;
  const COMPROBANTE_AJENO = 200n; // pertenece a OTRO_TENANT
  const COMPROBANTE_BAJA = 300n; // de TENANT pero dado de baja

  let enlaces: EnlaceFila[];
  let comprobantes: Map<bigint, ComprobanteFila>;
  let proximoId: bigint;

  const coincide = (e: EnlaceFila, where: Where) =>
    (where.Token === undefined || e.Token === where.Token) &&
    (where.ComprobanteId === undefined || e.ComprobanteId === where.ComprobanteId) &&
    (where.TenantId === undefined || e.TenantId === where.TenantId) &&
    (where.EstaEliminado === undefined || e.EstaEliminado === where.EstaEliminado) &&
    (where.Comprobante?.EstaEliminado === undefined ||
      comprobantes.get(e.ComprobanteId)?.EstaEliminado === where.Comprobante.EstaEliminado);

  beforeEach(() => {
    enlaces = [];
    proximoId = 1n;
    comprobantes = new Map<bigint, ComprobanteFila>([
      [COMPROBANTE, { TenantId: TENANT, EstaEliminado: false, TipoComprobante: FACTURA_B, FacturaElectronica: AUTORIZADA }],
      [COMPROBANTE_AJENO, { TenantId: OTRO_TENANT, EstaEliminado: false, TipoComprobante: FACTURA_B, FacturaElectronica: AUTORIZADA }],
      [COMPROBANTE_BAJA, { TenantId: TENANT, EstaEliminado: true, TipoComprobante: FACTURA_B, FacturaElectronica: AUTORIZADA }],
    ]);

    vi.mocked(prisma.comprobante.findFirst).mockImplementation((async ({
      where,
    }: {
      where: { Id: bigint; TenantId: bigint; EstaEliminado: boolean };
    }) => {
      const c = comprobantes.get(where.Id);
      if (!c || c.TenantId !== where.TenantId || c.EstaEliminado !== where.EstaEliminado) {
        return null;
      }
      return { TipoComprobante: c.TipoComprobante, FacturaElectronica: c.FacturaElectronica };
    }) as never);

    enlaceDb.findFirst.mockImplementation(async ({ where }: { where: Where }) => {
      return enlaces.find((e) => coincide(e, where)) ?? null;
    });
    enlaceDb.create.mockImplementation(
      async ({ data }: { data: Pick<EnlaceFila, "TenantId" | "ComprobanteId" | "Token" | "UsuarioId"> }) => {
        const fila: EnlaceFila = {
          Id: proximoId++,
          ...data,
          FechaCreacion: new Date(),
          EstaEliminado: false,
          FechaAnulacion: null,
          UsuarioAnulacionId: null,
          Accesos: 0,
          UltimoAcceso: null,
        };
        enlaces.push(fila);
        return fila;
      },
    );
    enlaceDb.updateMany.mockImplementation(
      async ({ where, data }: { where: Where; data: Partial<EnlaceFila> }) => {
        const afectados = enlaces.filter((e) => coincide(e, where));
        afectados.forEach((e) => Object.assign(e, data));
        return { count: afectados.length };
      },
    );
    enlaceDb.update.mockImplementation(
      async ({
        where,
        data,
      }: {
        where: { Id: bigint };
        data: { Accesos: { increment: number }; UltimoAcceso: Date };
      }) => {
        const fila = enlaces.find((e) => e.Id === where.Id);
        if (!fila) throw new Error("P2025: registro inexistente");
        fila.Accesos += data.Accesos.increment;
        fila.UltimoAcceso = data.UltimoAcceso;
        return fila;
      },
    );
  });

  afterEach(() => {
    enlaceDb.findFirst.mockReset();
    enlaceDb.create.mockReset();
    enlaceDb.updateMany.mockReset();
    enlaceDb.update.mockReset();
    vi.mocked(prisma.comprobante.findFirst).mockReset();
  });

  describe("Compartir dos veces (D5)", () => {
    it("la segunda vez devuelve el mismo código y no crea otro", async () => {
      const primero = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      const segundo = await crearOReutilizarEnlace(COMPROBANTE, TENANT, 99n);

      expect(primero.creado).toBe(true);
      expect(segundo).toEqual({ token: primero.token, creado: false });
      expect(enlaces).toHaveLength(1);
    });

    it("el usuario del link es el que lo creó, no el que lo volvió a pedir", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, 99n);

      expect(enlaces[0].UsuarioId).toBe(USUARIO);
    });

    it("el vigente que ve obtenerEnlaceVigente es el mismo código", async () => {
      const { token } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      const vigente = await obtenerEnlaceVigente(COMPROBANTE, TENANT);

      expect(vigente?.Token).toBe(token);
      expect(vigente?.Accesos).toBe(0);
    });

    it("sin link creado, obtenerEnlaceVigente da null", async () => {
      expect(await obtenerEnlaceVigente(COMPROBANTE, TENANT)).toBeNull();
    });
  });

  describe("Anular el link (D2, R3)", () => {
    it("después de anular, el código ya no se resuelve", async () => {
      const { token } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      expect(await buscarEnlacePorToken(token)).not.toBeNull();

      await anularEnlace(COMPROBANTE, TENANT, USUARIO);

      expect(await buscarEnlacePorToken(token)).toBeNull();
      expect(await obtenerEnlaceVigente(COMPROBANTE, TENANT)).toBeNull();
    });

    it("anular deja registrado quién y cuándo, y conserva la fila", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      await anularEnlace(COMPROBANTE, TENANT, 55n);

      expect(enlaces).toHaveLength(1);
      expect(enlaces[0]).toMatchObject({
        EstaEliminado: true,
        UsuarioAnulacionId: 55n,
        FechaAnulacion: expect.any(Date),
      });
    });

    it("D2: si vuelve a compartir se crea un link con otro código", async () => {
      const viejo = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      await anularEnlace(COMPROBANTE, TENANT, USUARIO);

      const nuevo = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      expect(nuevo.creado).toBe(true);
      expect(nuevo.token).not.toBe(viejo.token);
      expect(enlaces).toHaveLength(2);
      // El viejo sigue sin andar y el nuevo sí
      expect(await buscarEnlacePorToken(viejo.token)).toBeNull();
      expect(await buscarEnlacePorToken(nuevo.token)).toMatchObject({
        comprobanteId: COMPROBANTE,
        tenantId: TENANT,
      });
    });

    it("anular dos veces: la segunda da 404 (no hay link vigente)", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      await anularEnlace(COMPROBANTE, TENANT, USUARIO);

      await expect(anularEnlace(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it("anular un comprobante sin link: 404", async () => {
      await expect(anularEnlace(COMPROBANTE, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 404,
      });
    });
  });

  describe("Link de otro comercio o inventado (R1, R3)", () => {
    it("crear el link de un comprobante de otro comercio: 404 y no se guarda nada", async () => {
      await expect(
        crearOReutilizarEnlace(COMPROBANTE_AJENO, TENANT, USUARIO),
      ).rejects.toMatchObject({ statusCode: 404 });

      expect(enlaces).toHaveLength(0);
    });

    it("crear el link de un comprobante inexistente: 404", async () => {
      await expect(crearOReutilizarEnlace(999999n, TENANT, USUARIO)).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it("crear el link de un comprobante dado de baja: 404", async () => {
      await expect(
        crearOReutilizarEnlace(COMPROBANTE_BAJA, TENANT, USUARIO),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(enlaces).toHaveLength(0);
    });

    it("anular el link de un comprobante de otro comercio: 404 y el link sigue vigente", async () => {
      const { token } = await crearOReutilizarEnlace(COMPROBANTE_AJENO, OTRO_TENANT, USUARIO);

      await expect(
        anularEnlace(COMPROBANTE_AJENO, TENANT, USUARIO),
      ).rejects.toMatchObject({ statusCode: 404 });

      expect(enlaces[0].EstaEliminado).toBe(false);
      expect(await buscarEnlacePorToken(token)).not.toBeNull();
    });

    it("obtenerEnlaceVigente filtra por comercio: el otro comercio no ve el link", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      expect(await obtenerEnlaceVigente(COMPROBANTE, OTRO_TENANT)).toBeNull();
      expect(await obtenerEnlaceVigente(COMPROBANTE, TENANT)).not.toBeNull();
    });

    it("cada comercio recibe su propio link y el comercio sale del código (R1)", async () => {
      const a = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      const b = await crearOReutilizarEnlace(COMPROBANTE_AJENO, OTRO_TENANT, USUARIO);

      expect(a.token).not.toBe(b.token);
      expect(await buscarEnlacePorToken(a.token)).toMatchObject({ tenantId: TENANT });
      expect(await buscarEnlacePorToken(b.token)).toMatchObject({ tenantId: OTRO_TENANT });
    });

    it("un código inventado (formato válido) da null", async () => {
      expect(await buscarEnlacePorToken("AAAAAAAAAAAAAAAAAAAAAA")).toBeNull();
    });

    it("inexistente, anulado y comprobante dado de baja dan el mismo resultado: null", async () => {
      // Anulado
      const anulado = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      await anularEnlace(COMPROBANTE, TENANT, USUARIO);
      // Comprobante dado de baja después de crear el link
      const { token: deBaja } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      comprobantes.get(COMPROBANTE)!.EstaEliminado = true;

      const resultados = [
        await buscarEnlacePorToken("AAAAAAAAAAAAAAAAAAAAAA"), // inexistente
        await buscarEnlacePorToken(anulado.token), // anulado
        await buscarEnlacePorToken(deBaja), // comprobante dado de baja
        await buscarEnlacePorToken("corto"), // mal formato
      ];

      for (const r of resultados) {
        expect(r).toBeNull();
      }
    });

    it("al reactivar el comprobante, su link vigente vuelve a andar", async () => {
      const { token } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      comprobantes.get(COMPROBANTE)!.EstaEliminado = true;
      expect(await buscarEnlacePorToken(token)).toBeNull();

      comprobantes.get(COMPROBANTE)!.EstaEliminado = false;

      expect(await buscarEnlacePorToken(token)).not.toBeNull();
    });
  });

  describe("transacción (D5, carrera de dos pedidos)", () => {
    it("bloquea la fila del comprobante antes de buscar y crear", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      const [textos, ...valores] = vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(textos.join("?")).toMatch(/FOR UPDATE/);
      expect(textos.join("?")).toMatch(/"Comprobante"/);
      expect(valores).toContain(COMPROBANTE);

      const ordenBloqueo = vi.mocked(prisma.$queryRaw).mock.invocationCallOrder[0];
      const ordenBusqueda = enlaceDb.findFirst.mock.invocationCallOrder[0];
      const ordenCreacion = enlaceDb.create.mock.invocationCallOrder[0];
      expect(ordenBloqueo).toBeLessThan(ordenBusqueda);
      expect(ordenBloqueo).toBeLessThan(ordenCreacion);
    });

    it("no abre transacción si el comprobante no se puede compartir", async () => {
      comprobantes.get(COMPROBANTE)!.FacturaElectronica = { Estado: "PENDIENTE", CAE: null };

      await expect(
        crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("Aperturas (R6)", () => {
    it("cada apertura suma 1 y deja el último acceso", async () => {
      const { token } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      const resuelto = (await buscarEnlacePorToken(token))!;

      await registrarAcceso(resuelto.enlaceId);
      await registrarAcceso(resuelto.enlaceId);
      await registrarAcceso(resuelto.enlaceId);

      expect(enlaces[0].Accesos).toBe(3);
      expect(enlaces[0].UltimoAcceso).toBeInstanceOf(Date);
      expect((await obtenerEnlaceVigente(COMPROBANTE, TENANT))?.Accesos).toBe(3);
    });

    it("un link recién creado arranca sin aperturas", async () => {
      await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);

      expect(enlaces[0].Accesos).toBe(0);
      expect(enlaces[0].UltimoAcceso).toBeNull();
    });

    it("nunca lanza, ni con un link que no existe", async () => {
      const consola = vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(registrarAcceso(987654n)).resolves.toBeUndefined();

      expect(consola).toHaveBeenCalled();
      consola.mockRestore();
    });

    it("no cambia el resultado de buscarEnlacePorToken si la escritura falla", async () => {
      const consola = vi.spyOn(console, "error").mockImplementation(() => {});
      const { token } = await crearOReutilizarEnlace(COMPROBANTE, TENANT, USUARIO);
      enlaceDb.update.mockRejectedValue(new Error("base caída"));

      const resuelto = await buscarEnlacePorToken(token);
      await expect(registrarAcceso(resuelto!.enlaceId)).resolves.toBeUndefined();

      expect(await buscarEnlacePorToken(token)).not.toBeNull();
      consola.mockRestore();
    });
  });
});
