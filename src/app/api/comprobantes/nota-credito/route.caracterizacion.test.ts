/**
 * Caracterización de POST /api/comprobantes/nota-credito (SPEC-COMP-003, T02).
 *
 * Fija el comportamiento de la NC de hoy (commit ba6a2a3) para que la T03 (núcleo
 * `crearNotaCredito()` y ruta fina) no cambie nada por accidente. La T03 actualizó a la
 * regla nueva los casos que la spec cambia (marcados `// T03 (...)`):
 *
 *   - STOCK-5: `descuentaStock` = `Comprobante.DescontoStock` de la factura; si es null,
 *     la configuración de hoy (`FacturaDescuentaStock`).
 *   - CTA-2: la cuenta corriente se permite sin `ActivarCtaCte` y no al Consumidor Final.
 *   - sucursal explícita: la ruta resuelve la sucursal y se la pasa al núcleo.
 *
 * Lo que ya fijan `route.test.ts` y `route.porUsuario.test.ts` NO se repite acá; se cita:
 *   - factura pendiente (1) y anulada (3) → 400 sin transacción: `route.test.ts`
 *     "400 si la factura está pendiente de cobro o anulada…".
 *   - ARCA habilitada y factura sin FE → 400: "400 con ARCA habilitado y factura sin autorizar".
 *   - NC ya agotada → 400 "como máximo 0": "400 si pide más de lo que queda por acreditar".
 *   - orden timeout → caja → FOR UPDATE → anteriores → contador → crear:
 *     "orden: timeout de locks → auth/caja → FOR UPDATE…".
 *   - `FOR UPDATE` con el Id de la factura: "conserva el FOR UPDATE de la factura…".
 *   - caja y sucursal que recibe el creador (args[10], args[11]): "la caja que recibe el creador…".
 *   - fallback a la sucursal EsDefault sin header: "sin header usa la sucursal EsDefault…".
 *   - cuenta corriente: forma de pago con `clienteId` (tipo 4):
 *     "devolución a cuenta corriente: la forma es crédito…"; CTA-2 (sin ActivarCtaCte y Consumidor Final): `route.test.ts`.
 *   - 409 sin caja / caja cerrada / 403, timeout de 30 s, ARCA post-commit y sus estados fiscales.
 *   - salida de caja y DetalleCaja por medio de pago: `route.test.ts` (efectivo, tarjeta) y
 *     `route.porUsuario.test.ts` (escenarios 15 y 16).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { createNotaCredito } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  comprobante_NotaCredito: { findMany: vi.fn() },
  configuracion: { findFirst: vi.fn() },
}));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/comprobantes", () => ({ createNotaCredito: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));

const pedido = (body: Record<string, unknown> = {}) =>
  new NextRequest("http://localhost:3000/api/comprobantes/nota-credito", {
    method: "POST",
    body: JSON.stringify({
      facturaId: 3,
      items: [{ detalleId: 1, cantidad: 1 }],
      tipoPago: TIPO_PAGO.EFECTIVO,
      ...body,
    }),
  });

/** Factura B cobrada: 2 unidades de $1.500 = $3.000 con $300 de descuento. */
const factura = (over: Record<string, unknown> = {}) => ({
  Id: 3n,
  TipoComprobante: 2,
  DescontoStock: true,
  SubTotal: 3000,
  Descuento: 300,
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2,
    Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
  },
  FacturaElectronica: null,
  DetalleComprobante: [
    { Id: 1n, ArticuloId: 10n, Codigo: "1", Descripcion: "Yerba", Cantidad: 2, Precio: 1500, SubTotal: 3000, Iva: 21, Costo: 1000 },
  ],
  ...over,
});

const mensaje = async (res: Response) => {
  const data = await res.json();
  return data.error?.message ?? data.error;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2, sucursalId: 4 } as never);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: 2n,
    EmpleadoId: 3n,
    Sucursales: [{ SucursalId: 9n }],
  } as never);
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) =>
    fn(tx)) as never);
  vi.mocked(exigirCajaParaEscritura).mockReset();
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as never);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
  tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  tx.configuracion.findFirst.mockResolvedValue({ FacturaDescuentaStock: true });
  vi.mocked(createNotaCredito).mockReset();
  vi.mocked(createNotaCredito).mockResolvedValue({
    Id: 9n,
    Numero: 4,
    Total: 1350,
    Fecha: new Date("2026-11-30T12:00:00Z"),
  } as never);
});

describe("NC de hoy: qué comprobantes se pueden acreditar", () => {
  it("busca la factura por Id, de este comercio, no eliminada y solo de tipo 1, 2 o 3", async () => {
    await POST(pedido());

    const { where } = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toEqual({
      Id: 3n,
      TenantId: 1n,
      EstaEliminado: false,
      TipoComprobante: {
        in: [
          TIPO_COMPROBANTE_VENTA.FACTURA_A,
          TIPO_COMPROBANTE_VENTA.FACTURA_B,
          TIPO_COMPROBANTE_VENTA.FACTURA_C,
        ],
      },
    });
    expect(TIPO_COMPROBANTE_VENTA.FACTURA_A).toBe(1);
    expect(TIPO_COMPROBANTE_VENTA.FACTURA_B).toBe(2);
    expect(TIPO_COMPROBANTE_VENTA.FACTURA_C).toBe(3);
  });

  it.each([
    ["factura A", 1],
    ["factura B", 2],
    ["factura C", 3],
  ])("acepta la %s: 201 y crea la nota", async (_n, tipo) => {
    // Base simulada que respeta el filtro de tipos de la consulta
    vi.mocked(prisma.comprobante.findFirst).mockImplementation((async (args: {
      where: { TipoComprobante: { in: number[] } };
    }) => (args.where.TipoComprobante.in.includes(tipo) ? factura() : null)) as never);

    const res = await POST(pedido());

    expect(res.status).toBe(201);
    expect(createNotaCredito).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["presupuesto", TIPO_COMPROBANTE_VENTA.PRESUPUESTO],
    ["remito", TIPO_COMPROBANTE_VENTA.REMITO],
    ["nota de crédito", TIPO_COMPROBANTE_VENTA.NOTA_CREDITO],
    ["cobro de cuenta corriente", TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE],
    ["nota de débito", TIPO_COMPROBANTE_VENTA.NOTA_DEBITO],
  ])("hoy un %s no se puede acreditar: 404 'Factura no encontrada', sin transacción", async (_n, tipo) => {
    vi.mocked(prisma.comprobante.findFirst).mockImplementation((async (args: {
      where: { TipoComprobante: { in: number[] } };
    }) => (args.where.TipoComprobante.in.includes(tipo) ? factura() : null)) as never);

    const res = await POST(pedido());

    expect(res.status).toBe(404);
    expect(await mensaje(res)).toBe("Factura no encontrada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("404 si la factura es de otro comercio, está eliminada o no existe (la consulta no la devuelve)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

    const res = await POST(pedido());

    expect(res.status).toBe(404);
    expect(await mensaje(res)).toBe("Factura no encontrada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("404 si el registro existe pero no es una factura (sin Comprobante_Factura)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ Comprobante_Factura: null }) as never,
    );

    const res = await POST(pedido());

    expect(res.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("NC de hoy: estado de la factura y de ARCA", () => {
  // Pendiente (1) y anulada (3) → 400: ver route.test.ts "400 si la factura está pendiente de cobro o anulada".
  it("con la factura en cualquier otro estado (cobrada = 2) la emite", async () => {
    const res = await POST(pedido());

    expect(res.status).toBe(201);
  });

  it.each(["PENDIENTE", "RECHAZADO", "PROCESANDO"])(
    "con ARCA habilitada y la factura electrónica en %s: 400 sin abrir la transacción",
    async (estado) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({ FacturaElectronica: { Estado: estado } }) as never,
      );

      const res = await POST(pedido());

      expect(res.status).toBe(400);
      expect(await mensaje(res)).toBe(
        "La factura no está autorizada por ARCA: no se le puede hacer una Nota de Crédito.",
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it("con ARCA deshabilitada no importa el estado de la factura electrónica: la emite", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "RECHAZADO" } }) as never,
    );

    const res = await POST(pedido());

    expect(res.status).toBe(201);
  });
});

describe("NC de hoy: límite por lo ya acreditado", () => {
  // Con todo acreditado ("como máximo 0"): route.test.ts "400 si pide más de lo que queda por acreditar".
  const yaAcreditado = (cantidad: number) => [
    {
      Comprobante_Comprobante_NotaCredito_IdToComprobante: {
        DetalleComprobante: [{ ArticuloId: 10n, Cantidad: cantidad }],
      },
    },
  ];

  it("la consulta de notas anteriores es de la factura y solo toma las no eliminadas", async () => {
    await POST(pedido());

    const args = tx.comprobante_NotaCredito.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      ComprobanteId: 3n,
      Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
    });
  });

  it("con 1 de 2 unidades ya acreditadas pide 2: 400 'como máximo 1', sin número ni escrituras", async () => {
    tx.comprobante_NotaCredito.findMany.mockResolvedValue(yaAcreditado(1));

    const res = await POST(pedido({ items: [{ detalleId: 1, cantidad: 2 }] }));

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("como máximo 1");
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("con 1 de 2 unidades ya acreditadas pide la que queda: 201", async () => {
    tx.comprobante_NotaCredito.findMany.mockResolvedValue(yaAcreditado(1));

    const res = await POST(pedido({ items: [{ detalleId: 1, cantidad: 1 }] }));

    expect(res.status).toBe(201);
    expect(createNotaCredito).toHaveBeenCalledTimes(1);
  });

  it("sin notas anteriores no se puede pedir más de lo facturado: 400 'como máximo 2'", async () => {
    const res = await POST(pedido({ items: [{ detalleId: 1, cantidad: 3 }] }));

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("como máximo 2");
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("devolución total: acredita las 2 unidades con el descuento completo de la factura", async () => {
    await POST(pedido({ items: [{ detalleId: 1, cantidad: 2 }] }));

    expect(vi.mocked(createNotaCredito).mock.calls[0][1]).toMatchObject({
      descuento: 300,
      detalles: [expect.objectContaining({ articuloId: 10, cantidad: 2, precio: 1500, subtotal: 3000 })],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 2700 }],
    });
  });

  it("devolución parcial: el descuento va proporcional a lo acreditado", async () => {
    await POST(pedido({ items: [{ detalleId: 1, cantidad: 1 }] }));

    expect(vi.mocked(createNotaCredito).mock.calls[0][1]).toMatchObject({
      descuento: 150,
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1350 }],
    });
  });
});

describe("NC: stock (STOCK-5)", () => {
  // T03: el stock vuelve según `Comprobante.DescontoStock` de la factura (argumento 9 de
  // createNotaCredito); solo si es null (comprobante anterior) manda la configuración de hoy.
  it.each([
    ["true", true, { FacturaDescuentaStock: false }],
    ["false", false, { FacturaDescuentaStock: true }],
  ])(
    "T03 (STOCK-5): DescontoStock = %s de la factura manda, aunque la configuración de hoy diga lo contrario",
    async (_n, descontoStock, configuracion) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({ DescontoStock: descontoStock }) as never,
      );
      tx.configuracion.findFirst.mockResolvedValue(configuracion);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(vi.mocked(createNotaCredito).mock.calls[0][9]).toBe(descontoStock);
      expect(tx.configuracion.findFirst).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["true", { FacturaDescuentaStock: true }, true],
    ["false", { FacturaDescuentaStock: false }, false],
    ["sin configuración (null)", null, false],
  ])(
    "T03 (STOCK-5): factura anterior sin DescontoStock → configuración de hoy %s → descuentaStock %s",
    async (_n, configuracion, esperado) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({ DescontoStock: null }) as never,
      );
      tx.configuracion.findFirst.mockResolvedValue(configuracion);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(vi.mocked(createNotaCredito).mock.calls[0][9]).toBe(esperado);
    },
  );

  it("T03 (STOCK-5): la configuración se lee dentro de la transacción, del comercio y no eliminada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ DescontoStock: null }) as never,
    );

    await POST(pedido());

    expect(tx.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 1n, EstaEliminado: false },
      select: {
        FacturaDescuentaStock: true,
        PresupuestoDescuentaStock: true,
        RemitoDescuentaStock: true,
      },
    });
  });

  it("T03 (STOCK-5): la factura se consulta con su DescontoStock y su tipo", async () => {
    await POST(pedido());

    const { select } = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(Object.keys(select)).toEqual(
      expect.arrayContaining(["DescontoStock", "TipoComprobante"]),
    );
  });
});

describe("NC: cuenta corriente (CTA-2)", () => {
  // Con cliente identificado → 201 con la forma de pago a cuenta corriente y clienteId: ver
  // route.test.ts "devolución a cuenta corriente: la forma es crédito…" y route.porUsuario.test.ts (escenario 16).
  // T03 (CTA-2): la cuenta corriente se permite sin `ActivarCtaCte`, y nunca al Consumidor Final.
  it("T03 (CTA-2): un cliente identificado sin cuenta corriente activa puede recibir la NC a cuenta corriente", async () => {
    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(201);
    expect(vi.mocked(createNotaCredito).mock.calls[0][1].formasPago).toEqual([
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1350, clienteId: 55 },
    ]);
  });

  it("T03 (CTA-2): al Consumidor Final no: 400 y no se escribe nada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 1n,
          Estado: 2,
          Persona_Cliente: { Persona: { Nombre: "Consumidor", Apellido: "Final" } },
        },
      }) as never,
    );

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe(
      "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución.",
    );
    expect(tx.comprobante_NotaCredito.findMany).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("al Consumidor Final las demás formas de devolución siguen andando (efectivo, transferencia y tarjeta)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 1n,
          Estado: 2,
          Persona_Cliente: { Persona: { Nombre: "Consumidor", Apellido: "Final" } },
        },
      }) as never,
    );
    for (const tipoPago of [TIPO_PAGO.EFECTIVO, TIPO_PAGO.TRANSFERENCIA, TIPO_PAGO.TARJETA]) {
      const res = await POST(
        pedido({ tipoPago, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }),
      );
      expect(res.status, String(tipoPago)).toBe(201);
    }
    // sin cuenta corriente, la forma de pago no lleva clienteId
    for (const [, datos] of vi.mocked(createNotaCredito).mock.calls) {
      expect((datos as { formasPago: object[] }).formasPago[0]).not.toHaveProperty("clienteId");
    }
  });

  it("la forma de pago a cuenta corriente lleva el clienteId de la factura (como número)", async () => {
    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(201);
    const args = vi.mocked(createNotaCredito).mock.calls[0];
    expect(args[1].formasPago).toEqual([
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1350, clienteId: 55 },
    ]);
    expect(args[6]).toBe(55); // clienteId del creador
    expect(args[1].clienteId).toBe(55);
  });
});

describe("NC de hoy: sucursal", () => {
  // T03 (sucursal explícita): la ruta resuelve la sucursal (`ctx.sucursalId` del encabezado
  // `x-sucursal-id` o, si falta, la por defecto del usuario) y se la pasa al núcleo. El fallback
  // con EsDefault está en route.test.ts "sin header usa la sucursal EsDefault del usuario…".
  it("T03 (sucursal explícita): el encabezado gana sobre la sucursal por defecto del usuario", async () => {
    // contexto: sucursal 4; la del usuario por defecto: 9
    const res = await POST(pedido());

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: 1n,
      usuarioId: 2n,
      sucursalId: 4n,
    });
    expect(vi.mocked(createNotaCredito).mock.calls[0][10]).toBe(4n);
  });

  it("T03 (sucursal explícita): sin encabezado y sin sucursal por defecto → 400 'No tenés una sucursal asignada'", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: undefined,
    } as never);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 2n,
      EmpleadoId: 3n,
      Sucursales: [],
    } as never);

    const res = await POST(pedido());

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe("No tenés una sucursal asignada");
    expect(prisma.comprobante.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("busca la sucursal por defecto solo entre las del usuario marcadas EsDefault (una)", async () => {
    await POST(pedido());

    expect(prisma.usuario.findFirst).toHaveBeenCalledWith({
      where: { Id: 2n, TenantId: 1n, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
      },
    });
  });

  it("401 si el usuario de la sesión no existe en el comercio: sin buscar la factura", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await POST(pedido());

    expect(res.status).toBe(401);
    expect(prisma.comprobante.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("NC de hoy: caja y creador de la nota", () => {
  // Orden timeout → caja → FOR UPDATE → contador, 409/403 y timeout de 30 s: ver route.test.ts
  // (describe "caja en la transacción (CAJA-001 T10)").
  it("el contador de la nota se pide dentro de la transacción: tipo 6 (NC), sin punto de venta y con la tx", async () => {
    await POST(pedido());

    expect(getNextNumeroComprobante).toHaveBeenCalledTimes(1);
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(1n, TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, null, tx);
  });

  it("createNotaCredito recibe, en orden: tx, datos, tenant, usuario, empleado, número, cliente, IVA, stock, sucursal, caja y factura", async () => {
    await POST(pedido());

    const a = vi.mocked(createNotaCredito).mock.calls[0];
    expect(a[0]).toBe(tx);
    expect(a[1]).toMatchObject({ tipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, clienteId: 55 });
    expect(a[2]).toBe(1n);
    expect(a[3]).toBe(2n);
    expect(a[4]).toBe(3n);
    expect(a[5]).toBe(4);
    expect(a[6]).toBe(55);
    expect(a[7]).toBeCloseTo(1350 - 1350 / 1.21, 2); // iva21 de lo acreditado (ya con descuento)
    expect(a[8]).toBe(0); // iva105
    expect(a[9]).toBe(true);
    expect(a[10]).toBe(4n);
    expect(a[11]).toBe(40n);
    expect(a[12]).toBe(3n);
  });

  it("una sola forma de pago, por el total de la nota y con el medio elegido", async () => {
    await POST(pedido({ tipoPago: TIPO_PAGO.TRANSFERENCIA }));

    expect(vi.mocked(createNotaCredito).mock.calls[0][1].formasPago).toEqual([
      { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 1350 },
    ]);
  });

  it("si el creador falla, la ruta no responde 201 ni toma otro camino", async () => {
    vi.mocked(createNotaCredito).mockRejectedValue(new Error("falló la escritura"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await POST(pedido());

    expect(res.status).toBe(500);
    log.mockRestore();
  });
});

describe("NC de hoy: respuesta", () => {
  it("201 con comprobante.{id, numero, total, fecha, fiscal} y los campos de compatibilidad de ARCA", async () => {
    const res = await POST(pedido());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante).toMatchObject({
      id: 9,
      numero: 4,
      total: 1350,
      fecha: "2026-11-30T12:00:00.000Z",
      arcaStatus: null,
    });
    expect(Object.keys(data)).toEqual(["comprobante"]);
    expect(data.comprobante.fiscal).toEqual({
      estadoVisible: "No aplica",
      mensaje: "La nota de crédito quedó registrada. El comercio no tiene ARCA habilitada.",
    });
  });

  it("id y total salen como número (el BigInt y el Decimal no se filtran como texto)", async () => {
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 123456789n,
      Numero: 12,
      Total: "2700.5",
      Fecha: new Date("2026-12-01T03:00:00Z"),
    } as never);

    const data = await (await POST(pedido())).json();

    expect(data.comprobante.id).toBe(123456789);
    expect(data.comprobante.total).toBe(2700.5);
    expect(typeof data.comprobante.numero).toBe("number");
  });
});

describe("NC de hoy: validación del cuerpo", () => {
  it.each([
    ["sin items", { items: [] }],
    ["cantidad cero", { items: [{ detalleId: 1, cantidad: 0 }] }],
    ["cantidad negativa", { items: [{ detalleId: 1, cantidad: -1 }] }],
    ["facturaId inválido", { facturaId: 0 }],
    ["forma de devolución fuera de las permitidas (cheque)", { tipoPago: TIPO_PAGO.CHEQUE }],
  ])("400 %s: no se consulta nada", async (_n, cuerpo) => {
    const res = await POST(pedido(cuerpo));

    expect(res.status).toBe(400);
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("un detalleId que no es de la factura: 400 y no se crea la nota", async () => {
    const res = await POST(pedido({ items: [{ detalleId: 999, cantidad: 1 }] }));

    expect(res.status).toBe(400);
    expect(createNotaCredito).not.toHaveBeenCalled();
  });
});
