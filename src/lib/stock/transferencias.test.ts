/**
 * Transferencias de stock (SPEC-STOCK-001, D1 a D8): transiciones, validaciones y qué se
 * escribe en el stock. El SQL real se prueba en `transferencias.concurrent.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  anularTransferencia,
  assertSinTransferenciasEnCamino,
  crearTransferencia,
  editarTransferencia,
  enviarTransferencia,
  recibirTransferencia,
} from "./transferencias";
import { descontarDisponible } from "./disponible";

vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("./disponible", () => ({ descontarDisponible: vi.fn() }));

const DEPOSITO = 1;
const CENTRO = 2;
const ctx = (sucursalId = DEPOSITO) => ({ tenantId: 7, usuarioId: 9, sucursalId });

type Estado = "BORRADOR" | "ENVIADA" | "RECIBIDA" | "ANULADA";

const articulo = (extra = {}) => ({
  Descripcion: "Yerba",
  EstaEliminado: false,
  DescuentaStock: true,
  EsCombo: false,
  ...extra,
});

function armar(
  opts: {
    estado?: Estado | null;
    detalles?: { ArticuloId: bigint; CantidadEnviada: string; Articulo: ReturnType<typeof articulo> }[];
    articulos?: ReturnType<typeof articulo>[];
    sucursales?: { Id: bigint; Nombre: string; EstaActiva: boolean }[];
    /** El estado que tiene de verdad al actualizar (otra operación se adelantó). */
    estadoReal?: Estado;
  } = {},
) {
  const estado = opts.estado === undefined ? "BORRADOR" : opts.estado;
  const cabecera = estado && {
    Id: 50n,
    Numero: 12,
    Estado: estado,
    ConDiferencias: false,
    SucursalOrigenId: BigInt(DEPOSITO),
    SucursalDestinoId: BigInt(CENTRO),
    UsuarioEnvioId: estado === "BORRADOR" ? null : 4n,
    SucursalOrigen: { Nombre: "Depósito" },
    SucursalDestino: { Nombre: "Local Centro" },
  };
  const real = opts.estadoReal ?? estado;
  const tx = {
    transferenciaStock: {
      findFirst: vi.fn(async ({ select }) => (Object.keys(select).length === 1 ? { Estado: real } : cabecera)),
      updateMany: vi.fn(async ({ where }) => ({ count: !where.Estado || where.Estado === real ? 1 : 0 })),
      create: vi.fn(async () => cabecera),
      count: vi.fn(async () => 0),
    },
    detalleTransferenciaStock: {
      findMany: vi.fn(async () => opts.detalles ?? [{ ArticuloId: 11n, CantidadEnviada: "12", Articulo: articulo() }]),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    sucursal: {
      findMany: vi.fn(
        async () =>
          opts.sucursales ?? [
            { Id: 1n, Nombre: "Depósito", EstaActiva: true },
            { Id: 2n, Nombre: "Local Centro", EstaActiva: true },
          ],
      ),
    },
    articulo: { findMany: vi.fn(async () => opts.articulos ?? [articulo()]) },
    $queryRaw: vi.fn(async () => [{ UltimoNumeroTransferencia: 12 }]),
    $executeRaw: vi.fn(async (..._args: unknown[]) => 1),
  };
  /** Lo sumado al stock: sucursal, ids y cantidades del INSERT ... ON CONFLICT. */
  const sumado = () =>
    tx.$executeRaw.mock.calls
      .filter(([partes]) => (partes as string[]).join("").includes('INSERT INTO "ArticuloStock"'))
      .map(([, sucursal, , ids, cantidades]) => ({ sucursal, ids, cantidades }));
  return { tx, opciones: { tx: tx as never }, sumado };
}

const datos = { sucursalDestinoId: CENTRO, observacion: null, renglones: [{ articuloId: 11, cantidad: 12 }] };
const recibir = (...cantidades: number[]) => ({
  observacion: null,
  renglones: cantidades.map((cantidadRecibida, i) => ({ articuloId: 11 + i, cantidadRecibida })),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(descontarDisponible).mockResolvedValue([]);
});

describe("crear", () => {
  it("numera, guarda los renglones y no toca el stock", async () => {
    const { tx, opciones, sumado } = armar();
    const r = await crearTransferencia(ctx(), datos, opciones);
    expect(r).toMatchObject({ id: 50, numero: 12, estado: "BORRADOR", articulos: 1 });
    expect(tx.detalleTransferenciaStock.createMany).toHaveBeenCalledWith({
      data: [{ TenantId: 7n, TransferenciaId: 50n, ArticuloId: 11n, CantidadEnviada: 12 }],
    });
    expect(descontarDisponible).not.toHaveBeenCalled();
    expect(sumado()).toEqual([]);
  });

  it("el destino tiene que ser otra sucursal, del comercio y activa", async () => {
    await expect(crearTransferencia(ctx(CENTRO), datos, armar().opciones)).rejects.toMatchObject({ statusCode: 400 });
    const ajena = armar({ sucursales: [{ Id: 1n, Nombre: "Depósito", EstaActiva: true }] });
    await expect(crearTransferencia(ctx(), datos, ajena.opciones)).rejects.toMatchObject({ statusCode: 404 });
    expect(ajena.tx.transferenciaStock.create).not.toHaveBeenCalled();
    const inactiva = armar({
      sucursales: [
        { Id: 1n, Nombre: "Depósito", EstaActiva: true },
        { Id: 2n, Nombre: "Local Centro", EstaActiva: false },
      ],
    });
    await expect(crearTransferencia(ctx(), datos, inactiva.opciones)).rejects.toThrow("Local Centro está desactivada");
  });

  it.each([
    ["de otro comercio", [], 404],
    ["combo", [articulo({ EsCombo: true })], 400],
    ["que no descuenta stock", [articulo({ DescuentaStock: false })], 400],
    ["desactivado", [articulo({ EstaEliminado: true })], 400],
  ])("un artículo %s no entra, y no se consume el número", async (_, articulos, statusCode) => {
    const { tx, opciones } = armar({ articulos });
    await expect(crearTransferencia(ctx(), datos, opciones)).rejects.toMatchObject({ statusCode });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("editar", () => {
  it("reemplaza los renglones de un borrador", async () => {
    const { tx, opciones } = armar();
    await editarTransferencia(ctx(), 50, datos, opciones);
    expect(tx.detalleTransferenciaStock.deleteMany).toHaveBeenCalledWith({ where: { TransferenciaId: 50n, TenantId: 7n } });
    expect(tx.detalleTransferenciaStock.createMany).toHaveBeenCalledTimes(1);
  });

  it("una enviada no se edita (409)", async () => {
    const { tx, opciones } = armar({ estado: "ENVIADA" });
    await expect(editarTransferencia(ctx(), 50, datos, opciones)).rejects.toMatchObject({
      statusCode: 409,
      message: "La transferencia ya fue enviada",
    });
    expect(tx.detalleTransferenciaStock.deleteMany).not.toHaveBeenCalled();
  });
});

describe("enviar", () => {
  it("descuenta del origen y no suma en el destino", async () => {
    const { opciones, sumado } = armar();
    const r = await enviarTransferencia(ctx(), 50, opciones);
    expect(r).toMatchObject({ estado: "ENVIADA", articulos: 1, repuesto: null });
    expect(descontarDisponible).toHaveBeenCalledWith(opciones.tx, {
      tenantId: 7n,
      sucursalId: 1n,
      renglones: [{ articuloId: 11n, cantidad: 12 }],
    });
    expect(sumado()).toEqual([]);
  });

  it("bloquea los artículos (FOR SHARE, ascendente) antes de controlarlos y de descontar", async () => {
    const { tx, opciones } = armar();
    await enviarTransferencia(ctx(), 50, opciones);
    const llamada = tx.$queryRaw.mock.calls[0] as unknown as [string[], ...unknown[]];
    expect(llamada[0].join("?").replace(/\s+/g, " ")).toContain('ORDER BY "Id" FOR SHARE');
    expect(llamada.slice(1)).toEqual([[11n], 7n]);
    const lock = tx.$queryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(tx.detalleTransferenciaStock.findMany.mock.invocationCallOrder[1]);
    expect(lock).toBeLessThan(vi.mocked(descontarDisponible).mock.invocationCallOrder[0]);
  });

  it("un producto dado de baja frena el envío con un mensaje claro y no toca el stock", async () => {
    const { opciones } = armar({
      detalles: [{ ArticuloId: 11n, CantidadEnviada: "1", Articulo: articulo({ EstaEliminado: true }) }],
    });
    await expect(enviarTransferencia(ctx(), 50, opciones)).rejects.toMatchObject({
      statusCode: 400,
      message: "Yerba está desactivado: reactivalo o quitalo de la transferencia",
    });
    expect(descontarDisponible).not.toHaveBeenCalled();
  });

  it("si no alcanza, 400 con todos los renglones que faltan", async () => {
    const { opciones } = armar({
      detalles: [
        { ArticuloId: 11n, CantidadEnviada: "12", Articulo: articulo() },
        { ArticuloId: 12n, CantidadEnviada: "2", Articulo: articulo({ Descripcion: "Queso" }) },
      ],
    });
    const faltantes = [
      { articuloId: 11, pedido: 12, disponible: 5 },
      { articuloId: 12, pedido: 2, disponible: 1 },
    ];
    vi.mocked(descontarDisponible).mockResolvedValue(faltantes);
    await expect(enviarTransferencia(ctx(), 50, opciones)).rejects.toMatchObject({
      statusCode: 400,
      message: "Yerba: hay 5 disponibles. Queso: hay 1 disponible",
      details: { faltantes },
    });
  });

  it("vuelve a controlar los artículos: uno que pasó a ser combo frena el envío", async () => {
    const { opciones } = armar({
      detalles: [{ ArticuloId: 11n, CantidadEnviada: "1", Articulo: articulo({ EsCombo: true }) }],
    });
    await expect(enviarTransferencia(ctx(), 50, opciones)).rejects.toMatchObject({ statusCode: 400 });
    expect(descontarDisponible).not.toHaveBeenCalled();
  });

  it("si otra operación se adelantó, 409 y no toca el stock", async () => {
    const { opciones } = armar({ estadoReal: "ENVIADA" });
    await expect(enviarTransferencia(ctx(), 50, opciones)).rejects.toMatchObject({ statusCode: 409 });
    expect(descontarDisponible).not.toHaveBeenCalled();
  });

  it("solo desde el origen (403), y una de otro comercio no existe (404)", async () => {
    await expect(enviarTransferencia(ctx(CENTRO), 50, armar().opciones)).rejects.toMatchObject({ statusCode: 403 });
    await expect(enviarTransferencia(ctx(), 50, armar({ estado: null }).opciones)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("recibir", () => {
  it("completa: suma lo enviado en el destino, sin diferencias", async () => {
    const { opciones, sumado } = armar({ estado: "ENVIADA" });
    const r = await recibirTransferencia(ctx(CENTRO), 50, recibir(12), opciones);
    expect(r).toMatchObject({ estado: "RECIBIDA", conDiferencias: false, repuesto: { sucursalId: 2, articuloIds: [11] } });
    expect(sumado()).toEqual([{ sucursal: 2n, ids: [11n], cantidades: ["12"] }]);
  });

  it("con menos: suma lo que llegó y marca la diferencia", async () => {
    const { tx, opciones, sumado } = armar({ estado: "ENVIADA" });
    const r = await recibirTransferencia(ctx(CENTRO), 50, recibir(11), opciones);
    expect(r.conDiferencias).toBe(true);
    expect(sumado()[0].cantidades).toEqual(["11"]);
    expect(tx.transferenciaStock.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { ConDiferencias: true } }),
    );
  });

  it("si no llegó nada, queda recibida con diferencias y no crea stock", async () => {
    const { opciones, sumado } = armar({ estado: "ENVIADA" });
    const r = await recibirTransferencia(ctx(CENTRO), 50, recibir(0), opciones);
    expect(r).toMatchObject({ estado: "RECIBIDA", conDiferencias: true });
    expect(sumado()).toEqual([]);
  });

  it("se puede aunque el artículo se haya desactivado en el camino", async () => {
    const { opciones } = armar({
      estado: "ENVIADA",
      detalles: [{ ArticuloId: 11n, CantidadEnviada: "12", Articulo: articulo({ EstaEliminado: true }) }],
    });
    await expect(recibirTransferencia(ctx(CENTRO), 50, recibir(12), opciones)).resolves.toBeTruthy();
  });

  it("más de lo enviado, un renglón de menos o uno ajeno: 400 y no suma", async () => {
    const { opciones, sumado } = armar({ estado: "ENVIADA" });
    await expect(recibirTransferencia(ctx(CENTRO), 50, recibir(13), opciones)).rejects.toMatchObject({
      statusCode: 400,
      message: "No podés recibir más de lo enviado",
    });
    await expect(recibirTransferencia(ctx(CENTRO), 50, recibir(12, 1), opciones)).rejects.toMatchObject({ statusCode: 400 });
    await expect(recibirTransferencia(ctx(CENTRO), 50, recibir(), opciones)).rejects.toThrow(
      "Falta la cantidad recibida de Yerba",
    );
    expect(sumado()).toEqual([]);
  });

  it("dos veces: 409 y no suma otra vez", async () => {
    const { opciones, sumado } = armar({ estado: "RECIBIDA" });
    await expect(recibirTransferencia(ctx(CENTRO), 50, recibir(12), opciones)).rejects.toMatchObject({
      statusCode: 409,
      message: "La transferencia ya fue recibida",
    });
    expect(sumado()).toEqual([]);
  });

  it("desde otra sucursal, 403", async () => {
    const { opciones } = armar({ estado: "ENVIADA" });
    await expect(recibirTransferencia(ctx(3), 50, recibir(12), opciones)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("anular", () => {
  it("un borrador no toca el stock", async () => {
    const { opciones, sumado } = armar();
    expect(await anularTransferencia(ctx(), 50, opciones)).toMatchObject({ estado: "ANULADA", usuarioEnvioId: null });
    expect(sumado()).toEqual([]);
  });

  it("una enviada devuelve todo al origen", async () => {
    const { opciones, sumado } = armar({ estado: "ENVIADA" });
    await anularTransferencia(ctx(), 50, opciones);
    expect(sumado()).toEqual([{ sucursal: 1n, ids: [11n], cantidades: ["12"] }]);
  });

  it("una recibida no se anula (409), y el destino no puede anular (403)", async () => {
    await expect(anularTransferencia(ctx(), 50, armar({ estado: "RECIBIDA" }).opciones)).rejects.toMatchObject({ statusCode: 409 });
    await expect(anularTransferencia(ctx(CENTRO), 50, armar({ estado: "ENVIADA" }).opciones)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("si la recibieron justo antes, 409 y no devuelve stock", async () => {
    const { opciones, sumado } = armar({ estado: "ENVIADA", estadoReal: "RECIBIDA" });
    await expect(anularTransferencia(ctx(), 50, opciones)).rejects.toMatchObject({ statusCode: 409 });
    expect(sumado()).toEqual([]);
  });
});

describe("assertSinTransferenciasEnCamino (D13)", () => {
  it("toma el lock antes de contar y frena si hay alguna", async () => {
    const { tx } = armar();
    await expect(assertSinTransferenciasEnCamino(tx as never, 7, 2)).resolves.toBeUndefined();
    expect(tx.$executeRaw.mock.calls[0][1]).toBe("transferencias:7:2");
    tx.transferenciaStock.count.mockResolvedValue(1);
    await expect(assertSinTransferenciasEnCamino(tx as never, 7, 2)).rejects.toMatchObject({
      statusCode: 400,
      message: "Tiene transferencias en camino: recibilas o anulalas antes",
    });
  });
});
