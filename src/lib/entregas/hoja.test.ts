/**
 * Tests de los datos de la hoja de carga (SPEC-PROV-008, T05, D4 y PD11): total por artículo,
 * paradas en orden, monto a cobrar y multi-tenant. Con el cliente de Prisma mockeado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MovimientoCtaCte } from "@/lib/cuentaCorriente/estado";
import { leerMovimientosCtaCte } from "@/lib/cuentaCorriente/movimientos";
import { datosHojaDeCarga, type DbHoja } from "./hoja";

vi.mock("@/lib/comprobantes/enlaces", () => ({ obtenerEnlaceVigente: vi.fn() }));
vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));

const leerMovimientos = vi.mocked(leerMovimientosCtaCte);
const TENANT = 10n;

interface Articulo {
  id: number;
  codigo: number;
  descripcion: string;
  rubro: string | null;
  ubicacion: string | null;
}

const COCA: Articulo = { id: 1, codigo: 101, descripcion: "Coca-Cola 2,25 L", rubro: "Bebidas", ubicacion: "Pasillo 2" };
const SPRITE: Articulo = { id: 2, codigo: 102, descripcion: "Sprite 2,25 L", rubro: "Bebidas", ubicacion: "Pasillo 1" };
const GALLETAS: Articulo = { id: 3, codigo: 200, descripcion: "Galletitas surtidas", rubro: "Almacén", ubicacion: null };
const SIN_RUBRO: Articulo = { id: 4, codigo: 300, descripcion: "Varios", rubro: null, ubicacion: "Pasillo 1" };

let proximoDetalleId = 1;
const renglon = (a: Articulo, cantidad: number | string) => ({
  Id: BigInt(proximoDetalleId++),
  ArticuloId: BigInt(a.id),
  DescripcionSnapshot: a.descripcion,
  CantidadFacturada: String(cantidad),
  NombreUnidadVentaSnapshot: "Caja",
  Articulo: {
    Codigo: a.codigo,
    Descripcion: a.descripcion,
    Ubicacion: a.ubicacion,
    Rubro: a.rubro ? { Descripcion: a.rubro } : null,
  },
});

interface ParadaEntrada {
  id: number;
  orden: number;
  pedidoId: number;
  clienteId: number;
  nombre?: string;
  direccion?: string;
  telefono?: string | null;
  localidad?: string;
  sucursal?: { Direccion: string | null; Telefono: string | null; LocalidadId: bigint | null; Localidad: { Descripcion: string } | null };
  comprobanteId?: number | null;
  condicionPago?: string;
  notasTienda?: string | null;
  notasProveedor?: string | null;
  resultado?: string;
  renglones: ReturnType<typeof renglon>[];
}

const parada = (p: ParadaEntrada) => ({
  Id: BigInt(p.id),
  Orden: p.orden,
  Resultado: p.resultado ?? "PENDIENTE",
  Pedido: {
    Id: BigInt(p.pedidoId),
    NumeroPedido: 100 + p.pedidoId,
    CondicionPago: p.condicionPago ?? "CONTRA_ENTREGA",
    NotasTienda: p.notasTienda ?? null,
    NotasProveedor: p.notasProveedor ?? null,
    ComprobanteVentaId: p.comprobanteId === undefined ? BigInt(500 + p.pedidoId) : p.comprobanteId === null ? null : BigInt(p.comprobanteId),
    ComprobanteVenta:
      p.comprobanteId === null
        ? null
        : {
            Id: BigInt(p.comprobanteId ?? 500 + p.pedidoId),
            Numero: 25,
            TipoComprobante: 6,
            Total: "1000",
            Fecha: new Date(),
            EstaEliminado: false,
            FacturaElectronica: { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 1, CbteNumero: 123 },
          },
    Detalles: p.renglones,
    PersonaClienteId: BigInt(p.clienteId),
    SucursalEntrega: p.sucursal ?? null,
    PersonaCliente: {
      Persona: {
        Nombre: p.nombre ?? `Cliente ${p.clienteId}`,
        Apellido: "-",
        Direccion: p.direccion ?? "Calle 1",
        Telefono: p.telefono === undefined ? "11-5555" : p.telefono,
        LocalidadId: 7n,
        Localidad: { Descripcion: p.localidad ?? "Centro" },
      },
    },
  },
});

function armarDb(
  paradas: ReturnType<typeof parada>[],
  extra: Record<string, unknown> = {},
  persona: { Nombre: string; Apellido: string } | null = null,
) {
  const repartoFindFirst = vi.fn().mockResolvedValue({
    Id: 500n,
    Numero: 15,
    Fecha: new Date("2026-12-15T00:00:00.000Z"),
    Estado: "ARMADO",
    DepositoId: 5n,
    Deposito: { Nombre: "Casa Central" },
    ZonaRepartoId: 3n,
    ZonaReparto: { Nombre: "Centro" },
    Vehiculo: " Fiorino ",
    ChoferEmpleadoId: null,
    ChoferNombre: "Juan",
    Observaciones: null,
    FechaSalida: null,
    FechaCierre: null,
    Paradas: paradas,
    ...extra,
  });
  const personaFindFirst = vi.fn().mockResolvedValue(persona);
  const db = {
    reparto: { findFirst: repartoFindFirst },
    persona: { findFirst: personaFindFirst },
  } as unknown as DbHoja;
  return { db, repartoFindFirst, personaFindFirst };
}

const debe = (comprobanteId: number, monto: number, fecha = "2026-12-01"): MovimientoCtaCte => ({
  comprobanteId,
  fecha: new Date(`${fecha}T12:00:00Z`),
  tipo: "DEBE",
  monto,
  vencimiento: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  proximoDetalleId = 1;
  leerMovimientos.mockResolvedValue(new Map());
});

describe("datosHojaDeCarga: la carga", () => {
  it("trae los datos de la carga", async () => {
    const { db } = armarDb([parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, 6)] })]);

    const { carga } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(carga).toEqual({
      id: 500,
      numero: 15,
      fecha: "2026-12-15",
      estado: "ARMADO",
      deposito: { id: 5, nombre: "Casa Central" },
      zona: { id: 3, nombre: "Centro" },
      vehiculo: "Fiorino",
      chofer: "Juan",
      observaciones: null,
      fechaSalida: null,
      fechaCierre: null,
    });
  });

  it("filtra la carga por el comercio y responde 404 si no es suyo (R8)", async () => {
    const { db, repartoFindFirst } = armarDb([]);
    repartoFindFirst.mockResolvedValue(null);

    await expect(datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(repartoFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { Id: 500n, TenantId: TENANT } }));
  });

  it("sin nombre de chofer usa el del empleado, buscado en el comercio", async () => {
    const { db, personaFindFirst } = armarDb([], { ChoferNombre: null, ChoferEmpleadoId: 44n }, { Nombre: "Pedro", Apellido: "Gómez" });

    const { carga } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(carga.chofer).toBe("Pedro Gómez");
    expect(personaFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { Id: 44n, TenantId: TENANT } }));
  });

  it("sin zona ni chofer da null", async () => {
    const { db } = armarDb([], { ZonaRepartoId: null, ZonaReparto: null, ChoferNombre: null, Vehiculo: null });

    const { carga } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(carga).toMatchObject({ zona: null, chofer: null, vehiculo: null });
  });
});

describe("datosHojaDeCarga: total por artículo", () => {
  const paradas = () => [
    parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, 24), renglon(SPRITE, 10)] }),
    parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, renglones: [renglon(COCA, 16), renglon(SPRITE, 6), renglon(GALLETAS, 3)] }),
  ];

  it("suma lo facturado de todos los pedidos: 40 de Coca-Cola y 16 de Sprite", async () => {
    const { db } = armarDb(paradas());

    const { totalPorArticulo } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    const cantidades = Object.fromEntries(totalPorArticulo.map((a) => [a.descripcion, a.cantidad]));
    expect(cantidades).toEqual({ "Coca-Cola 2,25 L": 40, "Sprite 2,25 L": 16, "Galletitas surtidas": 3 });
  });

  it("cada artículo trae código, rubro, ubicación y unidad", async () => {
    const { db } = armarDb(paradas());

    const { totalPorArticulo } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(totalPorArticulo.find((a) => a.articuloId === 1)).toEqual({
      articuloId: 1,
      codigo: 101,
      descripcion: "Coca-Cola 2,25 L",
      rubro: "Bebidas",
      ubicacion: "Pasillo 2",
      unidad: "Caja",
      cantidad: 40,
    });
  });

  it("ordena por rubro (por defecto), y dentro del rubro por descripción; sin rubro al final", async () => {
    const { db } = armarDb([
      ...paradas(),
      parada({ id: 3, orden: 3, pedidoId: 3, clienteId: 13, renglones: [renglon(SIN_RUBRO, 1)] }),
    ]);

    const { totalPorArticulo } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500, orden: "rubro" });

    expect(totalPorArticulo.map((a) => a.descripcion)).toEqual([
      "Galletitas surtidas", // Almacén
      "Coca-Cola 2,25 L", // Bebidas
      "Sprite 2,25 L",
      "Varios", // sin rubro
    ]);
  });

  it("ordena por ubicación en el depósito; sin ubicación al final", async () => {
    const { db } = armarDb([
      ...paradas(),
      parada({ id: 3, orden: 3, pedidoId: 3, clienteId: 13, renglones: [renglon(SIN_RUBRO, 1)] }),
    ]);

    const { totalPorArticulo } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500, orden: "ubicacion" });

    expect(totalPorArticulo.map((a) => [a.ubicacion, a.descripcion])).toEqual([
      ["Pasillo 1", "Sprite 2,25 L"], // Bebidas
      ["Pasillo 1", "Varios"], // sin rubro, después
      ["Pasillo 2", "Coca-Cola 2,25 L"],
      [null, "Galletitas surtidas"],
    ]);
  });

  it("suma decimales sin error de coma flotante", async () => {
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, "0.1")] }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, renglones: [renglon(COCA, "0.2")] }),
    ]);

    const { totalPorArticulo, paradas: ps } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(totalPorArticulo[0].cantidad).toBe(0.3);
    expect(ps.map((p) => p.bultos)).toEqual([0.1, 0.2]);
  });

  it("lee solo los renglones facturados (CantidadFacturada > 0)", async () => {
    const { db, repartoFindFirst } = armarDb(paradas());

    await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    const select = repartoFindFirst.mock.calls[0][0].select;
    expect(select.Paradas.select.Pedido.select.Detalles.where).toEqual({ CantidadFacturada: { gt: 0 } });
  });

  describe("lo que confirmó la tienda (SPEC-PROV-009, D22)", () => {
    /** Una parada de un pedido cuya tienda ya confirmó la recepción, con lo que contó en cada renglón. */
    const conRecepcion = (recibidas: (string | null)[], motivos: (string | null)[] = []) => {
      const p = parada({
        id: 1,
        orden: 1,
        pedidoId: 1,
        clienteId: 11,
        renglones: [renglon(COCA, 5), renglon(SPRITE, 3)],
      });
      return {
        ...p,
        Pedido: {
          ...p.Pedido,
          RecepcionConfirmada: true,
          FechaRecepcion: new Date("2026-12-05T15:00:00.000Z"),
          Detalles: p.Pedido.Detalles.map((d, i) => ({
            ...d,
            CantidadRecibida: recibidas[i] ?? null,
            MotivoDiferenciaRecepcion: motivos[i] ?? null,
          })),
        },
      };
    };

    it("pide a la base solo los campos de recepción del pedido y de sus renglones", async () => {
      const { db, repartoFindFirst } = armarDb([]);

      await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

      const pedido = repartoFindFirst.mock.calls[0][0].select.Paradas.select.Pedido.select;
      expect(pedido).toMatchObject({ RecepcionConfirmada: true, FechaRecepcion: true });
      expect(pedido.Detalles.select).toMatchObject({ CantidadRecibida: true, MotivoDiferenciaRecepcion: true });
    });

    it("devuelve lo que contó la tienda por renglón, con su motivo", async () => {
      const { db } = armarDb([conRecepcion(["4", "3"], ["ROTURA", null])]);

      const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

      const [coca, sprite] = paradas[0].renglones;
      expect(paradas[0].recepcionTienda).toEqual({
        fecha: new Date("2026-12-05T15:00:00.000Z"),
        renglones: [
          { detalleId: coca.detalleId, cantidadRecibida: 4, motivo: "ROTURA" },
          { detalleId: sprite.detalleId, cantidadRecibida: 3, motivo: null },
        ],
      });
      // Los renglones facturados no cambian
      expect(coca.cantidadFacturada).toBe(5);
    });

    it("un renglón que la tienda no contó no figura", async () => {
      const { db } = armarDb([conRecepcion(["4", null])]);

      const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

      expect(paradas[0].recepcionTienda?.renglones).toHaveLength(1);
    });

    it("sin recepción confirmada la parada no trae el campo", async () => {
      const p = conRecepcion(["4", "3"]);
      const { db } = armarDb([{ ...p, Pedido: { ...p.Pedido, RecepcionConfirmada: false } }]);

      const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

      expect(paradas[0]).not.toHaveProperty("recepcionTienda");
    });
  });

  it("cuenta también las paradas que ya tienen resultado: la hoja es para cargar el vehículo", async () => {
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, resultado: "NO_ENTREGADO", renglones: [renglon(COCA, 5)] }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, renglones: [renglon(COCA, 7)] }),
    ]);

    const { totalPorArticulo } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(totalPorArticulo[0].cantidad).toBe(12);
  });
});

describe("datosHojaDeCarga: paradas", () => {
  it("trae cliente, dirección, teléfono, comprobante, bultos, condición y resultado en orden", async () => {
    const { db } = armarDb([
      parada({
        id: 1,
        orden: 1,
        pedidoId: 1,
        clienteId: 11,
        nombre: "Almacén Don Pepe",
        direccion: "Mitre 50",
        localidad: "Centro",
        renglones: [renglon(COCA, 24), renglon(SPRITE, 10)],
      }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, resultado: "ENTREGADO", renglones: [renglon(COCA, 2)] }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0]).toEqual({
      paradaId: 1,
      orden: 1,
      pedido: { id: 1, numero: "PED-000101", numeroPedido: 101 },
      cliente: { id: 11, nombre: "Almacén Don Pepe" },
      direccion: "Mitre 50",
      localidad: "Centro",
      telefono: "11-5555",
      comprobante: { id: 501, numero: "0001-00000123", tipo: expect.any(String) },
      bultos: 34,
      renglones: [
        { detalleId: 1, articuloId: 1, descripcion: "Coca-Cola 2,25 L", unidad: "Caja", cantidadFacturada: 24 },
        { detalleId: 2, articuloId: 2, descripcion: "Sprite 2,25 L", unidad: "Caja", cantidadFacturada: 10 },
      ],
      condicionPago: "CONTRA_ENTREGA",
      montoACobrar: 0,
      notas: null,
      resultado: "PENDIENTE",
    });
    expect(paradas.map((p) => [p.orden, p.pedido.id, p.resultado])).toEqual([
      [1, 1, "PENDIENTE"],
      [2, 2, "ENTREGADO"],
    ]);
  });

  it("cada parada trae los renglones facturados, con su id, para un entregado parcial", async () => {
    const { db, repartoFindFirst } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(GALLETAS, "2.5")] }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0].renglones).toEqual([
      { detalleId: 1, articuloId: 3, descripcion: "Galletitas surtidas", unidad: "Caja", cantidadFacturada: 2.5 },
    ]);
    const detalles = repartoFindFirst.mock.calls[0][0].select.Paradas.select.Pedido.select.Detalles;
    expect(detalles.orderBy).toEqual({ Id: "asc" });
    expect(detalles.select).toMatchObject({ Id: true, DescripcionSnapshot: true });
  });

  it("pide las paradas en su orden", async () => {
    const { db, repartoFindFirst } = armarDb([]);

    await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(repartoFindFirst.mock.calls[0][0].select.Paradas.orderBy).toEqual({ Orden: "asc" });
  });

  it("la dirección y el teléfono de la sucursal de entrega van antes que los del cliente", async () => {
    const { db } = armarDb([
      parada({
        id: 1,
        orden: 1,
        pedidoId: 1,
        clienteId: 11,
        direccion: "Casa del dueño 1",
        telefono: "11-0000",
        sucursal: {
          Direccion: "Sucursal Norte 9",
          Telefono: null,
          LocalidadId: 8n,
          Localidad: { Descripcion: "Norte" },
        },
        renglones: [renglon(COCA, 1)],
      }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0]).toMatchObject({ direccion: "Sucursal Norte 9", localidad: "Norte", telefono: "11-0000" });
  });

  it("junta las notas de la tienda y del proveedor", async () => {
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, notasTienda: "Tocar timbre", notasProveedor: " Frágil ", renglones: [] }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, notasProveedor: "Cobrar en efectivo", renglones: [] }),
      parada({ id: 3, orden: 3, pedidoId: 3, clienteId: 13, notasTienda: "  ", renglones: [] }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas.map((p) => p.notas)).toEqual(["Tocar timbre · Frágil", "Cobrar en efectivo", null]);
  });

  it("un pedido sin comprobante figura sin comprobante", async () => {
    const { db } = armarDb([parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, comprobanteId: null, renglones: [] })]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0].comprobante).toBeNull();
    expect(paradas[0].montoACobrar).toBe(0);
  });
});

describe("datosHojaDeCarga: monto a cobrar", () => {
  it("es lo pendiente de la factura de cada pedido, con una sola lectura por todos los clientes", async () => {
    // Almacén Don Pepe (contra entrega, $124.630), Kiosco Sur con un cobro parcial y deuda vieja
    const cobroParcial: MovimientoCtaCte = {
      comprobanteId: 90,
      fecha: new Date("2026-12-10T12:00:00Z"),
      tipo: "HABER",
      monto: 100000,
      vencimiento: null,
      facturaImputadaId: 502,
    };
    leerMovimientos.mockResolvedValue(
      new Map([
        ["11", [debe(501, 124630)]],
        ["12", [debe(400, 20000, "2026-10-01"), debe(502, 124630), cobroParcial]],
      ]),
    );
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, 1)] }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, renglones: [renglon(COCA, 1)] }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas.map((p) => p.montoACobrar)).toEqual([124630, 24630]);
    expect(leerMovimientos).toHaveBeenCalledTimes(1);
    expect(leerMovimientos.mock.calls[0][1]).toBe(TENANT);
  });

  it("con ANTICIPADO no hay nada que cobrar", async () => {
    leerMovimientos.mockResolvedValue(new Map([["11", [debe(501, 124630)]]]));
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, condicionPago: "ANTICIPADO", renglones: [renglon(COCA, 1)] }),
    ]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0]).toMatchObject({ condicionPago: "ANTICIPADO", montoACobrar: 0 });
  });

  it("una factura ya cobrada por completo queda en 0", async () => {
    leerMovimientos.mockResolvedValue(
      new Map([
        [
          "11",
          [
            debe(501, 124630),
            { comprobanteId: 91, fecha: new Date("2026-12-11T12:00:00Z"), tipo: "HABER", monto: 124630, vencimiento: null, facturaImputadaId: 501 },
          ],
        ],
      ]),
    );
    const { db } = armarDb([parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, 1)] })]);

    const { paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(paradas[0].montoACobrar).toBe(0);
  });
});

describe("datosHojaDeCarga: cantidades con 3 decimales (SPEC-STOCK-002, A10)", () => {
  it("suma el total por artículo y los bultos a 3 decimales", async () => {
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, "0.355"), renglon(SPRITE, "0.005")] }),
      parada({ id: 2, orden: 2, pedidoId: 2, clienteId: 12, renglones: [renglon(COCA, "9.290")] }),
    ]);

    const { totalPorArticulo, paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    const cantidades = Object.fromEntries(totalPorArticulo.map((a) => [a.articuloId, a.cantidad]));
    expect(cantidades).toEqual({ 1: 9.645, 2: 0.005 });
    expect(paradas.map((p) => p.bultos)).toEqual([0.36, 9.29]);
  });
});

describe("datosHojaDeCarga: dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  it("el total del artículo suma los dos y la parada muestra cada uno", async () => {
    const { db } = armarDb([
      parada({ id: 1, orden: 1, pedidoId: 1, clienteId: 11, renglones: [renglon(COCA, 10), renglon(COCA, 2)] }),
    ]);

    const { totalPorArticulo, paradas } = await datosHojaDeCarga(db, { tenantId: TENANT, repartoId: 500 });

    expect(totalPorArticulo).toHaveLength(1);
    expect(totalPorArticulo[0]).toMatchObject({ articuloId: 1, cantidad: 12 });
    expect(paradas[0].bultos).toBe(12);
    expect(paradas[0].renglones.map((r) => r.cantidadFacturada)).toEqual([10, 2]);
  });
});
