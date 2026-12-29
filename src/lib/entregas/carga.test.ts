/**
 * Tests de la carga (SPEC-PROV-008, T05): armar, agregar, quitar, ordenar, salir, cerrar,
 * monto a cobrar y la lista de "Para entregar". Con una base falsa en memoria: el estado del
 * pedido lo cambia el `transicionarPedido()` real, así se ven las transiciones de verdad.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TIPO_COMPROBANTE_VENTA, TIPO_COMPROBANTE_VENTA_LABELS } from "@/lib/constants/comprobantes";
import type { MovimientoCtaCte } from "@/lib/cuentaCorriente/estado";
import { leerMovimientosCtaCte } from "@/lib/cuentaCorriente/movimientos";
import {
  agregarACarga,
  armarCarga,
  cambiarChofer,
  cerrarCargaSiCorresponde,
  listarParaEntregar,
  montosACobrar,
  ordenarParadas,
  quitarDeCarga,
  salioCarga,
  tomarNumeroCarga,
  type DbCarga,
  type DbListaEntregas,
} from "./carga";

vi.mock("@/lib/comprobantes/enlaces", () => ({ obtenerEnlaceVigente: vi.fn() }));
vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));

const leerMovimientos = vi.mocked(leerMovimientosCtaCte);
const TENANT = 10n;
const USUARIO = 99n;

// ─── Base falsa ──────────────────────────────────────────────────────────────

interface PedidoFalso {
  Id: bigint;
  NumeroPedido: number;
  Estado: string;
  FormaEntrega: "REPARTO" | "RETIRO";
  DepositoId: bigint;
  FechaEntregaEstimada: Date | null;
  RepartoId: bigint | null;
  ProveedorTenantId: bigint;
  PersonaClienteId: bigint;
  SucursalEntrega: {
    Direccion: string | null;
    Telefono: string | null;
    LocalidadId: bigint | null;
    Localidad: { Descripcion: string } | null;
  } | null;
  PersonaCliente: {
    Persona: {
      Nombre: string;
      Apellido: string;
      Direccion: string;
      Telefono: string | null;
      LocalidadId: bigint;
      Localidad: { Descripcion: string };
    };
  };
}

interface ParadaFalsa {
  Id: bigint;
  TenantId: bigint;
  RepartoId: bigint;
  PedidoId: bigint;
  Orden: number;
  Resultado: string;
}

interface RepartoFalso {
  Id: bigint;
  TenantId: bigint;
  Numero: number;
  Fecha: Date;
  Estado: string;
  DepositoId: bigint;
  FechaSalida?: Date | null;
  FechaCierre?: Date | null;
  [campo: string]: unknown;
}

const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Un pedido facturado de Centro, de "Calle X 100", por defecto. */
function pedido(id: number, extra: Partial<PedidoFalso> & { localidad?: string; direccion?: string } = {}): PedidoFalso {
  const { localidad = "Centro", direccion = `Calle ${id}`, ...resto } = extra;
  return {
    Id: BigInt(id),
    NumeroPedido: 100 + id,
    Estado: "FACTURADO",
    FormaEntrega: "REPARTO",
    DepositoId: 5n,
    FechaEntregaEstimada: dia("2026-12-15"),
    RepartoId: null,
    ProveedorTenantId: TENANT,
    PersonaClienteId: BigInt(1000 + id),
    SucursalEntrega: null,
    PersonaCliente: {
      Persona: {
        Nombre: `Cliente ${id}`,
        Apellido: "-",
        Direccion: direccion,
        Telefono: "11-5555",
        LocalidadId: 7n,
        Localidad: { Descripcion: localidad },
      },
    },
    ...resto,
  };
}

function crearBase(opciones: { pedidos?: PedidoFalso[]; repartos?: RepartoFalso[]; paradas?: ParadaFalsa[] } = {}) {
  const pedidos = new Map((opciones.pedidos ?? []).map((p) => [p.Id.toString(), p]));
  const repartos = new Map((opciones.repartos ?? []).map((r) => [r.Id.toString(), r]));
  const paradas: ParadaFalsa[] = [...(opciones.paradas ?? [])];
  const eventos: Record<string, unknown>[] = [];
  const contadores = new Map<string, number>();
  let proximoReparto = 500n;
  let proximaParada = 800n;
  const tenantsConPerfil = new Set<string>([TENANT.toString()]);

  const enIds = (valor: { in: bigint[] }, id: bigint) => valor.in.some((i) => i === id);
  const ordenar = <T extends { Orden: number }>(lista: T[], orderBy?: { Orden: "asc" | "desc" }) =>
    orderBy ? [...lista].sort((a, b) => (orderBy.Orden === "asc" ? a.Orden - b.Orden : b.Orden - a.Orden)) : lista;

  const tx = {
    pedidoB2B: {
      findMany: vi.fn(async ({ where }: { where: { Id: { in: bigint[] }; ProveedorTenantId: bigint } }) =>
        [...pedidos.values()].filter((p) => enIds(where.Id, p.Id) && p.ProveedorTenantId === where.ProveedorTenantId),
      ),
      findFirst: vi.fn(
        async ({ where }: { where: { Id: bigint; ProveedorTenantId?: bigint; TiendaTenantId?: bigint } }) => {
          const p = pedidos.get(where.Id.toString());
          if (!p) return null;
          if (where.ProveedorTenantId !== undefined && p.ProveedorTenantId !== where.ProveedorTenantId) return null;
          return { ...p }; // copia: lo que se lee no cambia con lo que se escribe después
        },
      ),
      updateMany: vi.fn(async ({ where, data }: { where: { Id: bigint; Estado: string }; data: Record<string, unknown> }) => {
        const p = pedidos.get(where.Id.toString());
        if (!p || p.Estado !== where.Estado) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      }),
      count: vi.fn(async () => 1),
    },
    pedidoB2BEvento: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        eventos.push(data);
        return data;
      }),
      findFirst: vi.fn(async ({ where }: { where: { PedidoId: bigint; Accion: string; RepartoId: bigint } }) => {
        const coincide = eventos.filter(
          (e) => e.PedidoId === where.PedidoId && e.Accion === where.Accion && e.RepartoId === where.RepartoId,
        );
        return coincide.at(-1) ?? null;
      }),
    },
    paradaReparto: {
      createMany: vi.fn(async ({ data }: { data: Omit<ParadaFalsa, "Id" | "Resultado">[] }) => {
        for (const d of data) paradas.push({ ...d, Id: proximaParada++, Resultado: "PENDIENTE" });
        return { count: data.length };
      }),
      findMany: vi.fn(
        async ({
          where,
          orderBy,
        }: {
          where: { RepartoId?: bigint; PedidoId?: { in: bigint[] }; Resultado?: string; Reparto?: { Estado: { in: string[] } } };
          orderBy?: { Orden: "asc" | "desc" };
        }) => {
          const lista = paradas
            .filter((p) => where.RepartoId === undefined || p.RepartoId === where.RepartoId)
            .filter((p) => !where.PedidoId || enIds(where.PedidoId, p.PedidoId))
            .filter((p) => where.Resultado === undefined || p.Resultado === where.Resultado)
            .filter((p) => !where.Reparto || where.Reparto.Estado.in.includes(repartos.get(p.RepartoId.toString())!.Estado))
            .map((p) => ({ ...p, Reparto: { Numero: repartos.get(p.RepartoId.toString())!.Numero } }));
          return ordenar(lista, orderBy);
        },
      ),
      findFirst: vi.fn(
        async ({
          where,
          orderBy,
        }: {
          where: { RepartoId: bigint; PedidoId?: bigint };
          orderBy?: { Orden: "asc" | "desc" };
        }) => {
          const lista = paradas.filter(
            (p) => p.RepartoId === where.RepartoId && (where.PedidoId === undefined || p.PedidoId === where.PedidoId),
          );
          return ordenar(lista, orderBy)[0] ?? null;
        },
      ),
      count: vi.fn(async ({ where }: { where: { RepartoId: bigint; Resultado?: string } }) =>
        paradas.filter(
          (p) => p.RepartoId === where.RepartoId && (where.Resultado === undefined || p.Resultado === where.Resultado),
        ).length,
      ),
      deleteMany: vi.fn(async ({ where }: { where: { Id: bigint; Resultado: string } }) => {
        const i = paradas.findIndex((p) => p.Id === where.Id && p.Resultado === where.Resultado);
        if (i >= 0) paradas.splice(i, 1);
        return { count: i >= 0 ? 1 : 0 };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { Id: bigint }; data: Partial<ParadaFalsa> }) => {
        const p = paradas.find((x) => x.Id === where.Id);
        if (p) Object.assign(p, data);
        return { count: p ? 1 : 0 };
      }),
    },
    reparto: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const r = { Id: proximoReparto++, Estado: "ARMADO", FechaSalida: null, FechaCierre: null, ...data } as RepartoFalso;
        repartos.set(r.Id.toString(), r);
        return r;
      }),
      findFirst: vi.fn(async ({ where }: { where: { Id: bigint; TenantId?: bigint } }) => {
        const r = repartos.get(where.Id.toString());
        if (!r || (where.TenantId !== undefined && r.TenantId !== where.TenantId)) return null;
        return r;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { Id: bigint; Estado: string }; data: Record<string, unknown> }) => {
        const r = repartos.get(where.Id.toString());
        if (!r || r.Estado !== where.Estado) return { count: 0 };
        Object.assign(r, data);
        return { count: 1 };
      }),
    },
    zonaReparto: { count: vi.fn(async () => 1) },
    persona: { count: vi.fn(async () => 1) },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...valores: bigint[]) => {
      const sql = strings.join("?");
      if (sql.includes('UPDATE "PerfilProveedor"')) {
        if (!tenantsConPerfil.has(valores[0].toString())) return [];
        const n = (contadores.get(valores[0].toString()) ?? 0) + 1;
        contadores.set(valores[0].toString(), n);
        return [{ UltimoNumeroCarga: n }];
      }
      if (sql.includes("FOR UPDATE")) {
        const r = repartos.get(valores[0].toString());
        const tenantOk = valores.length < 2 || r?.TenantId === valores[1];
        return r && tenantOk ? [{ Id: r.Id }] : [];
      }
      throw new Error(`SQL inesperado: ${sql}`);
    }),
  };
  return {
    tx: tx as unknown as DbCarga,
    mocks: tx,
    pedidos,
    repartos,
    paradas,
    eventos,
    sinPerfil: () => tenantsConPerfil.clear(),
  };
}

const reparto = (extra: Partial<RepartoFalso> = {}): RepartoFalso => ({
  Id: 500n,
  TenantId: TENANT,
  Numero: 12,
  Fecha: dia("2026-12-15"),
  Estado: "ARMADO",
  DepositoId: 5n,
  ...extra,
});

const parada = (extra: Partial<ParadaFalsa>): ParadaFalsa => ({
  Id: 800n,
  TenantId: TENANT,
  RepartoId: 500n,
  PedidoId: 1n,
  Orden: 1,
  Resultado: "PENDIENTE",
  ...extra,
});

const base = { tenantId: TENANT, usuarioId: USUARIO, fecha: "2026-12-15" };

beforeEach(() => {
  vi.clearAllMocks();
  leerMovimientos.mockResolvedValue(new Map());
});

// ─── armarCarga ──────────────────────────────────────────────────────────────

describe("armarCarga", () => {
  it("numera las cargas del proveedor de a una, con un UPDATE atómico", async () => {
    const { tx, mocks } = crearBase({ pedidos: [pedido(1), pedido(2)] });

    const a = await armarCarga(tx, { ...base, pedidoIds: [1] });
    const b = await armarCarga(tx, { ...base, pedidoIds: [2] });

    expect(a.reparto.Numero).toBe(1);
    expect(b.reparto.Numero).toBe(2);
    const [sql] = mocks.$queryRaw.mock.calls[0] as [TemplateStringsArray];
    expect(sql.join("?")).toContain('"UltimoNumeroCarga" = "UltimoNumeroCarga" + 1');
    expect(sql.join("?")).toContain("RETURNING");
  });

  it("sin perfil de proveedor responde 409", async () => {
    const { tx, sinPerfil } = crearBase({ pedidos: [pedido(1)] });
    sinPerfil();
    await expect(armarCarga(tx, { ...base, pedidoIds: [1] })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("tomarNumeroCarga devuelve el número que da la base", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ UltimoNumeroCarga: 15 }]) };
    expect(await tomarNumeroCarga(tx as never, 10)).toBe(15);
  });

  it("crea la carga ARMADO en el depósito de los pedidos, con sus datos", async () => {
    const { tx, mocks } = crearBase({ pedidos: [pedido(1, { DepositoId: 6n })] });

    const r = await armarCarga(tx, {
      ...base,
      pedidoIds: [1],
      vehiculo: " Fiorino ",
      choferNombre: "Juan",
      observaciones: "",
      zonaRepartoId: 3,
      choferEmpleadoId: 4,
    });

    expect(mocks.reparto.create).toHaveBeenCalledWith({
      data: {
        TenantId: TENANT,
        Numero: 1,
        Fecha: dia("2026-12-15"),
        DepositoId: 6n,
        ZonaRepartoId: 3n,
        Vehiculo: "Fiorino",
        ChoferEmpleadoId: 4n,
        ChoferNombre: "Juan",
        Observaciones: null,
        UsuarioCreadorId: USUARIO,
      },
    });
    expect(r.reparto.Estado).toBe("ARMADO");
  });

  it("ordena las paradas por localidad y dirección de la entrega", async () => {
    const { tx, paradas } = crearBase({
      pedidos: [
        pedido(1, { localidad: "Norte", direccion: "Zeta 5" }),
        pedido(2, { localidad: "Centro", direccion: "San Martín 20" }),
        pedido(3, { localidad: "Centro", direccion: "Alvear 3" }),
        pedido(4, { localidad: "Norte", direccion: "Belgrano 1" }),
      ],
    });

    const r = await armarCarga(tx, { ...base, pedidoIds: [1, 2, 3, 4] });

    expect(r.paradas).toEqual([
      { pedidoId: 3n, orden: 1 },
      { pedidoId: 2n, orden: 2 },
      { pedidoId: 4n, orden: 3 },
      { pedidoId: 1n, orden: 4 },
    ]);
    expect(paradas.map((p) => [p.PedidoId, p.Orden])).toEqual([
      [3n, 1],
      [2n, 2],
      [4n, 3],
      [1n, 4],
    ]);
  });

  it("la dirección y la localidad de la sucursal de entrega mandan sobre las del cliente", async () => {
    const conSucursal = pedido(1, {
      localidad: "Centro",
      direccion: "Cliente 1",
      SucursalEntrega: {
        Direccion: "Depósito 9",
        Telefono: null,
        LocalidadId: 8n,
        Localidad: { Descripcion: "Aeropuerto" },
      },
    });
    const { tx } = crearBase({ pedidos: [pedido(2, { localidad: "Centro" }), conSucursal] });

    const r = await armarCarga(tx, { ...base, pedidoIds: [2, 1] });

    expect(r.paradas.map((p) => p.pedidoId)).toEqual([1n, 2n]);
  });

  it("pasa cada pedido a EN_REPARTO con su carga (T11) y deja el evento", async () => {
    const { tx, pedidos, eventos } = crearBase({ pedidos: [pedido(1), pedido(2, { Estado: "NO_ENTREGADO" })] });

    const r = await armarCarga(tx, { ...base, pedidoIds: [1, 2] });

    for (const id of [1n, 2n]) {
      expect(pedidos.get(id.toString())).toMatchObject({ Estado: "EN_REPARTO", RepartoId: r.reparto.Id });
    }
    const armados = eventos.filter((e) => e.Accion === "ARMAR_CARGA");
    expect(armados).toHaveLength(2);
    expect(armados).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ PedidoId: 1n, EstadoAnterior: "FACTURADO", EstadoNuevo: "EN_REPARTO", RepartoId: r.reparto.Id, UsuarioId: USUARIO }),
        expect.objectContaining({ PedidoId: 2n, EstadoAnterior: "NO_ENTREGADO", EstadoNuevo: "EN_REPARTO" }),
      ]),
    );
  });

  it("R7: un pedido que ya está en una carga abierta responde 409 con el número de la carga", async () => {
    const { tx } = crearBase({
      pedidos: [pedido(1, { Estado: "EN_REPARTO", RepartoId: 500n })],
      repartos: [reparto({ Numero: 12, Estado: "EN_CURSO" })],
      paradas: [parada({ PedidoId: 1n })],
    });

    const error = await armarCarga(tx, { ...base, pedidoIds: [1] }).catch((e) => e);

    expect(error).toMatchObject({ statusCode: 409 });
    expect(error.message).toBe("El pedido PED-000101 ya está en la carga N.º 12");
  });

  it("R7: una parada ya resuelta o de una carga cerrada no impide armar otra carga", async () => {
    const { tx } = crearBase({
      pedidos: [pedido(1, { Estado: "NO_ENTREGADO" })],
      repartos: [reparto({ Numero: 12, Estado: "EN_CURSO" }), reparto({ Id: 501n, Numero: 13, Estado: "CERRADO" })],
      paradas: [parada({ PedidoId: 1n, Resultado: "NO_ENTREGADO" }), parada({ Id: 801n, RepartoId: 501n, PedidoId: 1n })],
    });

    await expect(armarCarga(tx, { ...base, pedidoIds: [1] })).resolves.toBeDefined();
  });

  it("R13: un pedido para retirar responde 409 y no deja nada armado", async () => {
    const { tx, mocks, pedidos } = crearBase({ pedidos: [pedido(1), pedido(2, { FormaEntrega: "RETIRO" })] });

    const error = await armarCarga(tx, { ...base, pedidoIds: [1, 2] }).catch((e) => e);

    expect(error).toMatchObject({ statusCode: 409 });
    expect(error.message).toBe("Este pedido es para retirar en el local");
    expect(mocks.reparto.create).not.toHaveBeenCalled();
    expect(pedidos.get("1")?.Estado).toBe("FACTURADO");
  });

  it("pedidos de depósitos distintos responde 400", async () => {
    const { tx, mocks } = crearBase({ pedidos: [pedido(1), pedido(2, { DepositoId: 6n })] });

    await expect(armarCarga(tx, { ...base, pedidoIds: [1, 2] })).rejects.toMatchObject({
      statusCode: 400,
      message: "Los pedidos de una carga tienen que ser del mismo depósito",
    });
    expect(mocks.reparto.create).not.toHaveBeenCalled();
  });

  it("un pedido de otro comercio responde 404 (R8)", async () => {
    const { tx } = crearBase({ pedidos: [pedido(1), pedido(2, { ProveedorTenantId: 77n })] });

    await expect(armarCarga(tx, { ...base, pedidoIds: [1, 2] })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("filtra los pedidos, la zona y el chofer por el comercio", async () => {
    const { tx, mocks } = crearBase({ pedidos: [pedido(1)] });

    await armarCarga(tx, { ...base, pedidoIds: [1], zonaRepartoId: 3, choferEmpleadoId: 4 });

    expect(mocks.pedidoB2B.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: { in: [1n] }, ProveedorTenantId: TENANT } }),
    );
    expect(mocks.zonaReparto.count).toHaveBeenCalledWith({
      where: { Id: 3n, TenantId: TENANT, EstaEliminado: false },
    });
    expect(mocks.persona.count).toHaveBeenCalledWith({
      where: { Id: 4n, TenantId: TENANT, EstaEliminado: false, Persona_Empleado: { isNot: null } },
    });
  });

  it("una zona o un chofer que no son del comercio responden 400", async () => {
    const a = crearBase({ pedidos: [pedido(1)] });
    a.mocks.zonaReparto.count.mockResolvedValue(0);
    await expect(armarCarga(a.tx, { ...base, pedidoIds: [1], zonaRepartoId: 3 })).rejects.toMatchObject({ statusCode: 400 });

    const b = crearBase({ pedidos: [pedido(1)] });
    b.mocks.persona.count.mockResolvedValue(0);
    await expect(armarCarga(b.tx, { ...base, pedidoIds: [1], choferEmpleadoId: 4 })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("sin pedidos o con una fecha inválida responde 400", async () => {
    const { tx } = crearBase({ pedidos: [pedido(1)] });
    await expect(armarCarga(tx, { ...base, pedidoIds: [] })).rejects.toMatchObject({ statusCode: 400 });
    await expect(armarCarga(tx, { ...base, pedidoIds: [1], fecha: "2026-02-30" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un pedido que no está facturado ni no entregado responde 409 (T11)", async () => {
    const { tx } = crearBase({ pedidos: [pedido(1, { Estado: "ENTREGADO" })] });

    await expect(armarCarga(tx, { ...base, pedidoIds: [1] })).rejects.toMatchObject({ statusCode: 409 });
  });

  describe("D14: la fecha de la carga", () => {
    it("si es distinta de la del pedido, el pedido toma la de la carga y queda el aviso", async () => {
      const { tx, pedidos, eventos } = crearBase({
        pedidos: [pedido(23, { FechaEntregaEstimada: dia("2026-12-15"), NumeroPedido: 123 })],
      });

      const r = await armarCarga(tx, { ...base, pedidoIds: [23], fecha: "2026-12-16" });

      expect(pedidos.get("23")?.FechaEntregaEstimada).toEqual(dia("2026-12-16"));
      expect(r.pedidosConFechaNueva).toEqual([23n]);
      const aviso = eventos.find((e) => e.Accion === "FECHA_ENTREGA");
      expect(aviso).toMatchObject({
        PedidoId: 23n,
        Detalle: "Tu pedido PED-000123 llega el miércoles 16/12",
        VisibleTienda: true,
        EstadoAnterior: null,
        RepartoId: r.reparto.Id,
      });
    });

    it("un pedido sin fecha estimada también toma la de la carga", async () => {
      const { tx, pedidos, eventos } = crearBase({ pedidos: [pedido(1, { FechaEntregaEstimada: null })] });

      await armarCarga(tx, { ...base, pedidoIds: [1], fecha: "2026-12-16" });

      expect(pedidos.get("1")?.FechaEntregaEstimada).toEqual(dia("2026-12-16"));
      expect(eventos.filter((e) => e.Accion === "FECHA_ENTREGA")).toHaveLength(1);
    });

    it("con la misma fecha no cambia nada ni avisa", async () => {
      const { tx, pedidos, eventos } = crearBase({ pedidos: [pedido(1, { FechaEntregaEstimada: dia("2026-12-15") })] });

      const r = await armarCarga(tx, { ...base, pedidoIds: [1], fecha: "2026-12-15" });

      expect(r.pedidosConFechaNueva).toEqual([]);
      expect(pedidos.get("1")?.FechaEntregaEstimada).toEqual(dia("2026-12-15"));
      expect(eventos.some((e) => e.Accion === "FECHA_ENTREGA")).toBe(false);
    });

    it("avisa solo a los pedidos que cambian de fecha", async () => {
      const { tx, eventos } = crearBase({
        pedidos: [
          pedido(1, { FechaEntregaEstimada: dia("2026-12-15") }),
          pedido(2, { FechaEntregaEstimada: dia("2026-12-16") }),
        ],
      });

      const r = await armarCarga(tx, { ...base, pedidoIds: [1, 2], fecha: "2026-12-16" });

      expect(r.pedidosConFechaNueva).toEqual([1n]);
      expect(eventos.filter((e) => e.Accion === "FECHA_ENTREGA").map((e) => e.PedidoId)).toEqual([1n]);
    });
  });
});

// ─── agregarACarga ───────────────────────────────────────────────────────────

describe("agregarACarga", () => {
  const conCarga = (extra: Partial<RepartoFalso> = {}) =>
    crearBase({
      pedidos: [
        pedido(1, { Estado: "EN_REPARTO", RepartoId: 500n }),
        pedido(2, { localidad: "Norte", direccion: "B 2" }),
        pedido(3, { localidad: "Centro", direccion: "A 1" }),
      ],
      repartos: [reparto(extra)],
      paradas: [parada({ PedidoId: 1n, Orden: 1 })],
    });

  it("suma los pedidos al final, en orden de localidad y dirección, y los pasa a EN_REPARTO", async () => {
    const { tx, pedidos, paradas } = conCarga();

    const r = await agregarACarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2, 3] });

    expect(r.paradas).toEqual([
      { pedidoId: 3n, orden: 2 },
      { pedidoId: 2n, orden: 3 },
    ]);
    expect(paradas.map((p) => p.PedidoId)).toEqual([1n, 3n, 2n]);
    expect(pedidos.get("2")).toMatchObject({ Estado: "EN_REPARTO", RepartoId: 500n });
  });

  it("toma el depósito de la carga: un pedido de otro depósito responde 400", async () => {
    const { tx, pedidos } = conCarga();
    pedidos.get("2")!.DepositoId = 6n;

    await expect(
      agregarACarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2] }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("aplica R7 y R13", async () => {
    const a = conCarga();
    await expect(
      agregarACarga(a.tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [1] }),
    ).rejects.toMatchObject({ statusCode: 409, message: "El pedido PED-000101 ya está en la carga N.º 12" });

    const b = conCarga();
    b.pedidos.get("2")!.FormaEntrega = "RETIRO";
    await expect(
      agregarACarga(b.tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2] }),
    ).rejects.toMatchObject({ statusCode: 409, message: "Este pedido es para retirar en el local" });
  });

  it("la fecha de la carga manda sobre la del pedido (D14)", async () => {
    const { tx, pedidos, eventos } = conCarga({ Fecha: dia("2026-12-16") });

    await agregarACarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2] });

    expect(pedidos.get("2")?.FechaEntregaEstimada).toEqual(dia("2026-12-16"));
    expect(eventos.filter((e) => e.Accion === "FECHA_ENTREGA")).toHaveLength(1);
  });

  it.each(["EN_CURSO", "CERRADO"])("con la carga %s responde 409", async (estado) => {
    const { tx, paradas } = conCarga({ Estado: estado });

    await expect(
      agregarACarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2] }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(paradas).toHaveLength(1);
  });

  it("una carga de otro comercio responde 404 (R8)", async () => {
    const { tx } = conCarga({ TenantId: 77n });

    await expect(
      agregarACarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId: 500, pedidoIds: [2] }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

// ─── quitarDeCarga ───────────────────────────────────────────────────────────

describe("quitarDeCarga", () => {
  /** Una carga armada de verdad con `armarCarga`, para que el estado anterior quede en el evento. */
  async function cargaArmada(estados: [string, string, string] = ["FACTURADO", "NO_ENTREGADO", "FACTURADO"]) {
    const base_ = crearBase({
      pedidos: [
        pedido(1, { Estado: estados[0], direccion: "A 1" }),
        pedido(2, { Estado: estados[1], direccion: "B 2" }),
        pedido(3, { Estado: estados[2], direccion: "C 3" }),
      ],
    });
    const armada = await armarCarga(base_.tx, { ...base, pedidoIds: [1, 2, 3] });
    return { ...base_, repartoId: armada.reparto.Id };
  }

  it("devuelve el pedido a FACTURADO, limpia la carga y borra la parada", async () => {
    const { tx, pedidos, paradas, eventos, repartoId } = await cargaArmada();

    const r = await quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 1 });

    expect(r.estadoDevuelto).toBe("FACTURADO");
    expect(pedidos.get("1")).toMatchObject({ Estado: "FACTURADO", RepartoId: null });
    expect(paradas.some((p) => p.PedidoId === 1n)).toBe(false);
    expect(eventos.at(-1)).toMatchObject({
      Accion: "QUITAR_DE_CARGA",
      EstadoAnterior: "EN_REPARTO",
      EstadoNuevo: "FACTURADO",
      PedidoId: 1,
    });
  });

  it("devuelve un pedido que venía de un no entregado a NO_ENTREGADO", async () => {
    const { tx, pedidos, repartoId } = await cargaArmada();

    const r = await quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 2 });

    expect(r.estadoDevuelto).toBe("NO_ENTREGADO");
    expect(pedidos.get("2")).toMatchObject({ Estado: "NO_ENTREGADO", RepartoId: null });
  });

  it("deja las paradas que quedan con el orden 1, 2, 3…", async () => {
    const { tx, paradas, repartoId } = await cargaArmada();

    await quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 1 });

    expect(paradas.map((p) => [p.PedidoId, p.Orden])).toEqual([
      [2n, 1],
      [3n, 2],
    ]);
  });

  it("después de quitarlo, el pedido puede entrar en otra carga", async () => {
    const { tx, repartoId } = await cargaArmada();
    await quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 3 });

    const otra = await armarCarga(tx, { ...base, pedidoIds: [3] });

    expect(otra.reparto.Numero).toBe(2);
  });

  it("con la carga en curso responde 409 y no toca nada", async () => {
    const { tx, pedidos, repartos, paradas, repartoId } = await cargaArmada();
    repartos.get(repartoId.toString())!.Estado = "EN_CURSO";

    await expect(
      quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 1 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(pedidos.get("1")?.Estado).toBe("EN_REPARTO");
    expect(paradas).toHaveLength(3);
  });

  it("un pedido que no está en la carga responde 404", async () => {
    const { tx, repartoId } = await cargaArmada();

    await expect(
      quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 99 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("una carga de otro comercio responde 404 (R8)", async () => {
    const { tx, repartoId } = await cargaArmada();

    await expect(
      quitarDeCarga(tx, { tenantId: 77n, usuarioId: USUARIO, repartoId, pedidoId: 1 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("sin el evento de armado no adivina el estado: error interno", async () => {
    const { tx, eventos, repartoId } = await cargaArmada();
    eventos.length = 0;

    await expect(
      quitarDeCarga(tx, { tenantId: TENANT, usuarioId: USUARIO, repartoId, pedidoId: 1 }),
    ).rejects.toMatchObject({ statusCode: 500 });
  });
});

// ─── ordenarParadas ──────────────────────────────────────────────────────────

describe("ordenarParadas", () => {
  const armada = () =>
    crearBase({
      pedidos: [pedido(1), pedido(2), pedido(3)],
      repartos: [reparto()],
      paradas: [
        parada({ Id: 800n, PedidoId: 1n, Orden: 1 }),
        parada({ Id: 801n, PedidoId: 2n, Orden: 2 }),
        parada({ Id: 802n, PedidoId: 3n, Orden: 3 }),
      ],
    });

  it("guarda el orden nuevo", async () => {
    const { tx, paradas } = armada();

    const r = await ordenarParadas(tx, { tenantId: TENANT, repartoId: 500, ordenIds: [3, 1, 2] });

    expect(r.paradas).toEqual([
      { pedidoId: 3n, orden: 1 },
      { pedidoId: 1n, orden: 2 },
      { pedidoId: 2n, orden: 3 },
    ]);
    expect(paradas.map((p) => [p.PedidoId, p.Orden])).toEqual([
      [1n, 2],
      [2n, 3],
      [3n, 1],
    ]);
  });

  it("solo actualiza las paradas que cambiaron de lugar", async () => {
    const { tx, mocks } = armada();

    await ordenarParadas(tx, { tenantId: TENANT, repartoId: 500, ordenIds: [1, 3, 2] });

    expect(mocks.paradaReparto.updateMany).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["falta uno", [1, 2]],
    ["sobra uno", [1, 2, 3, 4]],
    ["uno repetido", [1, 2, 2]],
    ["uno de otra carga", [1, 2, 9]],
  ])("responde 400 si %s", async (_nombre, ordenIds) => {
    const { tx, mocks } = armada();

    await expect(ordenarParadas(tx, { tenantId: TENANT, repartoId: 500, ordenIds })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mocks.paradaReparto.updateMany).not.toHaveBeenCalled();
  });

  it.each(["EN_CURSO", "CERRADO"])("con la carga %s responde 409", async (estado) => {
    const { tx, repartos } = armada();
    repartos.get("500")!.Estado = estado;

    await expect(
      ordenarParadas(tx, { tenantId: TENANT, repartoId: 500, ordenIds: [3, 1, 2] }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("una carga de otro comercio responde 404 (R8)", async () => {
    const { tx } = armada();

    await expect(ordenarParadas(tx, { tenantId: 77n, repartoId: 500, ordenIds: [1, 2, 3] })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

// ─── salioCarga ──────────────────────────────────────────────────────────────

describe("salioCarga", () => {
  it("pasa la carga a EN_CURSO con la fecha de salida", async () => {
    const { tx, repartos } = crearBase({ repartos: [reparto()], paradas: [parada({})] });

    const r = await salioCarga(tx, { tenantId: TENANT, repartoId: 500 });

    expect(repartos.get("500")?.Estado).toBe("EN_CURSO");
    expect(repartos.get("500")?.FechaSalida).toBeInstanceOf(Date);
    expect(r).toMatchObject({ repartoId: 500n, numero: 12 });
  });

  it("sin paradas responde 400", async () => {
    const { tx, repartos } = crearBase({ repartos: [reparto()] });

    await expect(salioCarga(tx, { tenantId: TENANT, repartoId: 500 })).rejects.toMatchObject({ statusCode: 400 });
    expect(repartos.get("500")?.Estado).toBe("ARMADO");
  });

  it.each(["EN_CURSO", "CERRADO"])("con la carga %s responde 409", async (estado) => {
    const { tx } = crearBase({ repartos: [reparto({ Estado: estado })], paradas: [parada({})] });

    await expect(salioCarga(tx, { tenantId: TENANT, repartoId: 500 })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("si otro la hizo salir entre la lectura y la escritura responde 409", async () => {
    const { tx, mocks } = crearBase({ repartos: [reparto()], paradas: [parada({})] });
    mocks.reparto.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(salioCarga(tx, { tenantId: TENANT, repartoId: 500 })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("una carga de otro comercio responde 404 (R8)", async () => {
    const { tx } = crearBase({ repartos: [reparto({ TenantId: 77n })], paradas: [parada({})] });

    await expect(salioCarga(tx, { tenantId: TENANT, repartoId: 500 })).rejects.toMatchObject({ statusCode: 404 });
  });
});

// ─── cerrarCargaSiCorresponde ────────────────────────────────────────────────

describe("cambiarChofer (SPEC-CALLE-003 PQ6)", () => {
  const cambiar = (b: ReturnType<typeof crearBase>, extra: object, tenantId = TENANT) =>
    cambiarChofer(b.tx, { tenantId, repartoId: 500n, ...extra });
  const armar = (extra: Partial<RepartoFalso> = {}) => {
    const b = crearBase({ repartos: [reparto(extra)] });
    b.mocks.reparto.updateMany.mockImplementation(async ({ data }) => {
      Object.assign(b.repartos.get("500")!, data);
      return { count: 1 };
    });
    return b;
  };

  it("un repartidor reemplaza al nombre escrito, y al revés, aunque ya haya salido", async () => {
    const b = armar({ Estado: "EN_CURSO", ChoferNombre: "Flete Díaz" });
    await cambiar(b, { choferEmpleadoId: 44 });
    expect(b.repartos.get("500")).toMatchObject({ ChoferEmpleadoId: 44n, ChoferNombre: null });
    await cambiar(b, { choferNombre: " Flete Díaz " });
    expect(b.repartos.get("500")).toMatchObject({ ChoferEmpleadoId: null, ChoferNombre: "Flete Díaz" });
  });

  it("cerrada, 409; de otro comercio, 404; un empleado ajeno, 400", async () => {
    await expect(cambiar(armar({ Estado: "CERRADO" }), { choferEmpleadoId: 44 })).rejects.toMatchObject({ statusCode: 409 });
    await expect(cambiar(armar(), { choferEmpleadoId: 44 }, 11n)).rejects.toMatchObject({ statusCode: 404 });
    const b = armar();
    b.mocks.persona.count.mockResolvedValue(0);
    await expect(cambiar(b, { choferEmpleadoId: 44 })).rejects.toMatchObject({ statusCode: 400 });
    expect(b.mocks.reparto.updateMany).not.toHaveBeenCalled();
  });
});

describe("cerrarCargaSiCorresponde", () => {
  it("cierra la carga en curso cuando ninguna parada está pendiente", async () => {
    const { tx, repartos } = crearBase({
      repartos: [reparto({ Estado: "EN_CURSO" })],
      paradas: [parada({ Resultado: "ENTREGADO" }), parada({ Id: 801n, PedidoId: 2n, Resultado: "NO_ENTREGADO" })],
    });

    expect(await cerrarCargaSiCorresponde(tx, 500)).toBe(true);

    expect(repartos.get("500")?.Estado).toBe("CERRADO");
    expect(repartos.get("500")?.FechaCierre).toBeInstanceOf(Date);
  });

  it("no la cierra si queda una parada pendiente", async () => {
    const { tx, repartos } = crearBase({
      repartos: [reparto({ Estado: "EN_CURSO" })],
      paradas: [parada({ Resultado: "ENTREGADO" }), parada({ Id: 801n, PedidoId: 2n })],
    });

    expect(await cerrarCargaSiCorresponde(tx, 500)).toBe(false);

    expect(repartos.get("500")?.Estado).toBe("EN_CURSO");
  });

  it.each(["ARMADO", "CERRADO"])("no toca una carga %s", async (estado) => {
    const { tx, mocks } = crearBase({
      repartos: [reparto({ Estado: estado })],
      paradas: [parada({ Resultado: "ENTREGADO" })],
    });

    expect(await cerrarCargaSiCorresponde(tx, 500)).toBe(false);
    expect(mocks.reparto.updateMany).not.toHaveBeenCalled();
  });

  it("bloquea la carga antes de contar, para que dos paradas a la vez no se tapen", async () => {
    const { tx, mocks } = crearBase({
      repartos: [reparto({ Estado: "EN_CURSO" })],
      paradas: [parada({ Resultado: "ENTREGADO" })],
    });

    await cerrarCargaSiCorresponde(tx, 500);

    const orden = [mocks.$queryRaw.mock.invocationCallOrder[0], mocks.paradaReparto.count.mock.invocationCallOrder[0]];
    expect(orden[0]).toBeLessThan(orden[1]);
    const [sql] = mocks.$queryRaw.mock.calls[0] as [TemplateStringsArray];
    expect(sql.join("?")).toContain("FOR UPDATE");
  });

  it("con el comercio, no cierra la carga de otro (R8)", async () => {
    const { tx, repartos } = crearBase({
      repartos: [reparto({ Estado: "EN_CURSO", TenantId: 77n })],
      paradas: [parada({ TenantId: 77n, Resultado: "ENTREGADO" })],
    });

    expect(await cerrarCargaSiCorresponde(tx, 500, TENANT)).toBe(false);
    expect(repartos.get("500")?.Estado).toBe("EN_CURSO");
  });

  it("una carga que no existe devuelve false", async () => {
    const { tx } = crearBase();
    expect(await cerrarCargaSiCorresponde(tx, 500)).toBe(false);
  });
});

// ─── montosACobrar ───────────────────────────────────────────────────────────

describe("montosACobrar", () => {
  const db = {} as never;
  const debe = (comprobanteId: number, monto: number, fecha = "2026-12-01"): MovimientoCtaCte => ({
    comprobanteId,
    fecha: new Date(`${fecha}T12:00:00Z`),
    tipo: "DEBE",
    monto,
    vencimiento: null,
  });
  const cobro = (comprobanteId: number, monto: number, facturaImputadaId: number | null): MovimientoCtaCte => ({
    comprobanteId,
    fecha: new Date("2026-12-10T12:00:00Z"),
    tipo: "HABER",
    monto,
    vencimiento: null,
    facturaImputadaId,
  });
  const ped = (pedidoId: number, clienteId: number, comprobanteId: number | null, condicionPago = "CONTRA_ENTREGA" as const) => ({
    pedidoId,
    clienteId,
    comprobanteId,
    condicionPago,
  });

  it("es lo pendiente de la factura del pedido", async () => {
    leerMovimientos.mockResolvedValue(new Map([["1001", [debe(50, 124630)]]]));

    const montos = await montosACobrar(db, TENANT, [ped(1, 1001, 50)], "2026-12-15");

    expect(montos.get("1")).toBe(124630);
  });

  it("descuenta lo ya cobrado a esa factura (pago parcial)", async () => {
    leerMovimientos.mockResolvedValue(new Map([["1001", [debe(50, 124630), cobro(60, 100000, 50)]]]));

    const montos = await montosACobrar(db, TENANT, [ped(1, 1001, 50)], "2026-12-15");

    expect(montos.get("1")).toBe(24630);
  });

  it("una factura pagada no tiene nada que cobrar, aunque haya deuda más vieja", async () => {
    leerMovimientos.mockResolvedValue(
      new Map([["1001", [debe(40, 20000, "2026-10-01"), debe(50, 124630), cobro(60, 124630, 50)]]]),
    );

    const montos = await montosACobrar(db, TENANT, [ped(1, 1001, 50)], "2026-12-15");

    expect(montos.get("1")).toBe(0);
  });

  it("con ANTICIPADO no se cobra (0) y no lee movimientos", async () => {
    const montos = await montosACobrar(db, TENANT, [ped(1, 1001, 50, "ANTICIPADO")], "2026-12-15");

    expect(montos.get("1")).toBe(0);
    expect(leerMovimientos).not.toHaveBeenCalled();
  });

  it("un pedido sin comprobante, o sin parte en cuenta corriente, da 0", async () => {
    leerMovimientos.mockResolvedValue(new Map([["1001", [debe(50, 1000)]]]));

    const montos = await montosACobrar(db, TENANT, [ped(1, 1001, null), ped(2, 1001, 77)], "2026-12-15");

    expect(montos.get("1")).toBe(0);
    expect(montos.get("2")).toBe(0);
  });

  it("hace una sola lectura para todos los clientes", async () => {
    leerMovimientos.mockResolvedValue(
      new Map([
        ["1001", [debe(50, 1000), debe(51, 500)]],
        ["1002", [debe(52, 700)]],
      ]),
    );

    const montos = await montosACobrar(
      db,
      TENANT,
      [ped(1, 1001, 50), ped(2, 1001, 51), ped(3, 1002, 52)],
      "2026-12-15",
    );

    expect(leerMovimientos).toHaveBeenCalledTimes(1);
    expect(leerMovimientos).toHaveBeenCalledWith(db, TENANT, [1001n, 1001n, 1002n]);
    expect([montos.get("1"), montos.get("2"), montos.get("3")]).toEqual([1000, 500, 700]);
  });
});

// ─── listarParaEntregar ──────────────────────────────────────────────────────

describe("listarParaEntregar", () => {
  const fila = (id: number, extra: Record<string, unknown> = {}) => ({
    ...pedido(id),
    CondicionPago: "CONTRA_ENTREGA",
    ZonaRepartoId: 3n,
    ZonaReparto: { Nombre: "Centro" },
    ComprobanteVentaId: BigInt(50 + id),
    ComprobanteVenta: {
      Id: BigInt(50 + id),
      Numero: 25,
      TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
      Total: "1000",
      Fecha: new Date(),
      EstaEliminado: false,
      FacturaElectronica: null,
    },
    Detalles: [
      { Id: BigInt(1), ArticuloId: BigInt(7), DescripcionSnapshot: "Coca-Cola", NombreUnidadVentaSnapshot: "Caja", CantidadFacturada: "6" },
      { Id: BigInt(2), ArticuloId: BigInt(8), DescripcionSnapshot: "Agua", NombreUnidadVentaSnapshot: "Unidad", CantidadFacturada: "2.5" },
    ],
    ...extra,
  });

  function listado(filas: ReturnType<typeof fila>[], total = filas.length) {
    const findMany = vi.fn().mockResolvedValue(filas);
    const count = vi.fn().mockResolvedValue(total);
    return { db: { pedidoB2B: { findMany, count } } as unknown as DbListaEntregas, findMany, count };
  }

  it("trae FACTURADO y NO_ENTREGADO de reparto del comercio, fuera de cargas abiertas", async () => {
    const { db, findMany, count } = listado([]);

    await listarParaEntregar(db, { tenantId: TENANT });

    const { where } = findMany.mock.calls[0][0];
    expect(where).toEqual({
      ProveedorTenantId: TENANT,
      Estado: { in: ["FACTURADO", "NO_ENTREGADO"] },
      FormaEntrega: "REPARTO",
      Paradas: { none: { Resultado: "PENDIENTE", Reparto: { Estado: { in: ["ARMADO", "EN_CURSO"] } } } },
    });
    expect(count).toHaveBeenCalledWith({ where });
  });

  it("la pestaña 'Para retirar' filtra por RETIRO", async () => {
    const { db, findMany } = listado([]);

    await listarParaEntregar(db, { tenantId: TENANT, filtros: { formaEntrega: "RETIRO" } });

    expect(findMany.mock.calls[0][0].where.FormaEntrega).toBe("RETIRO");
  });

  it("aplica los filtros de fecha, zona, cliente y localidad", async () => {
    const { db, findMany } = listado([]);

    await listarParaEntregar(db, {
      tenantId: TENANT,
      filtros: { fecha: "2026-12-15", zonaId: 3, clienteId: 1001, localidadId: 7 },
    });

    const { where } = findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      FechaEntregaEstimada: dia("2026-12-15"),
      ZonaRepartoId: 3n,
      PersonaClienteId: 1001n,
    });
    // La localidad de entrega es la de la sucursal o, si no la tiene, la del cliente
    expect(where.AND).toEqual([
      {
        OR: [
          { SucursalEntrega: { is: { LocalidadId: 7n } } },
          {
            AND: [
              { OR: [{ SucursalEntregaId: null }, { SucursalEntrega: { is: { LocalidadId: null } } }] },
              { PersonaCliente: { is: { Persona: { is: { LocalidadId: 7n } } } } },
            ],
          },
        ],
      },
    ]);
  });

  it("pagina y devuelve el total", async () => {
    const { db, findMany } = listado([fila(1)], 45);

    const r = await listarParaEntregar(db, { tenantId: TENANT, page: 3, limit: 10 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 20, take: 10 }));
    expect(r.pagination).toMatchObject({ page: 3, limit: 10, total: 45, totalPages: 5 });
  });

  it("arma cada fila: cliente, zona, localidad, bultos, factura y monto a cobrar", async () => {
    const { db } = listado([fila(1), fila(2, { CondicionPago: "ANTICIPADO" })]);
    leerMovimientos.mockResolvedValue(
      new Map([
        ["1001", [{ comprobanteId: 51, fecha: new Date("2026-12-01T12:00:00Z"), tipo: "DEBE", monto: 124630, vencimiento: null }]],
        ["1002", [{ comprobanteId: 52, fecha: new Date("2026-12-01T12:00:00Z"), tipo: "DEBE", monto: 900, vencimiento: null }]],
      ]),
    );

    const r = await listarParaEntregar(db, { tenantId: TENANT });

    expect(r.data[0]).toEqual({
      pedidoId: 1,
      numero: "PED-000101",
      numeroPedido: 101,
      estado: "FACTURADO",
      formaEntrega: "REPARTO",
      fechaEstimada: "2026-12-15",
      zona: { id: 3, nombre: "Centro" },
      localidad: { id: 7, nombre: "Centro" },
      cliente: { id: 1001, nombre: "Cliente 1" },
      direccion: "Calle 1",
      bultos: 8.5,
      renglones: [
        { detalleId: 1, articuloId: 7, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 6 },
        { detalleId: 2, articuloId: 8, descripcion: "Agua", unidad: "Unidad", cantidadFacturada: 2.5 },
      ],
      condicionPago: "CONTRA_ENTREGA",
      montoACobrar: 124630,
      comprobante: {
        id: 51,
        numero: "00000025",
        tipo: TIPO_COMPROBANTE_VENTA_LABELS[TIPO_COMPROBANTE_VENTA.FACTURA_B],
      },
    });
    // Con ANTICIPADO no se cobra, aunque haya movimientos
    expect(r.data[1].montoACobrar).toBe(0);
  });

  it("los bultos se suman a 3 decimales (SPEC-STOCK-002)", async () => {
    const pedido = fila(1);
    const [detalle] = pedido.Detalles;
    const { db } = listado([
      {
        ...pedido,
        Detalles: ["0.355", "0.1", "0.2"].map((CantidadFacturada) => ({ ...detalle, CantidadFacturada })),
      },
    ] as never);

    const r = await listarParaEntregar(db, { tenantId: TENANT });

    expect(r.data[0].bultos).toBe(0.655);
  });

  it("un pedido sin zona ni fecha figura con null", async () => {
    const { db } = listado([fila(1, { ZonaRepartoId: null, ZonaReparto: null, FechaEntregaEstimada: null, ComprobanteVenta: null, ComprobanteVentaId: null })]);

    const r = await listarParaEntregar(db, { tenantId: TENANT });

    expect(r.data[0]).toMatchObject({ zona: null, fechaEstimada: null, comprobante: null, montoACobrar: 0 });
  });
});
