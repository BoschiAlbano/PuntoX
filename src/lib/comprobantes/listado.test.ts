import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { listadoComprobantesSchema } from "@/lib/validations/listadoComprobantes.schema";
import {
  alcanceComprobantes,
  filaDeListado,
  ordenListado,
  pagoDeFila,
  whereAlcance,
  whereBusqueda,
  whereListado,
} from "./listado";

vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({ resolverAutorizacionFiscal: vi.fn() }));

const ctx = { arcaActiva: true, ahora: new Date("2026-12-24T15:00:00.000Z") };
const alcance = { tenantId: 1n, sucursales: [5n, 6n], incluyeSinSucursal: false };
const filtros = (f: Record<string, string> = {}) => listadoComprobantesSchema.parse(f);
const extras = (f: Record<string, string>) =>
  (whereListado(alcance, filtros(f), ctx).AND as unknown[]).slice(1);

describe("alcanceComprobantes", () => {
  const db = { sucursal: { findMany: vi.fn() } } as any;
  const sesion = { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false };

  beforeEach(() => {
    vi.resetAllMocks();
    db.sucursal.findMany.mockResolvedValue([{ Id: 5n }]);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ consultarComprobantes: true } as any);
  });

  it("un usuario común ve solo sus sucursales asignadas y nada sin sucursal", async () => {
    const r = await alcanceComprobantes(db, sesion);
    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 1n,
      EstaEliminado: false,
      UsuariosSucursales: { some: { UsuarioId: 7n, TenantId: 1n } },
    });
    expect(r).toEqual({ tenantId: 1n, sucursales: [5n], incluyeSinSucursal: false });
  });

  it("el administrador ve todas las de su comercio", async () => {
    const r = await alcanceComprobantes(db, { ...sesion, isAdministrador: true });
    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({ TenantId: 1n, EstaEliminado: false });
    expect(r.incluyeSinSucursal).toBe(true);
  });

  it("403 si el permiso se quitó, aunque el JWT todavía lo tenga", async () => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ consultarComprobantes: false } as any);
    await expect(alcanceComprobantes(db, sesion)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("whereAlcance", () => {
  it("filtra por comercio, sucursales, vigentes y tipos de venta", () => {
    expect(whereAlcance(alcance)).toEqual({
      TenantId: 1n,
      EstaEliminado: false,
      TipoComprobante: { in: [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] },
      AND: [{ SucursalId: { in: [5n, 6n] } }],
    });
  });

  it("sin sucursales no devuelve nada", () => {
    expect(whereAlcance({ ...alcance, sucursales: [] }).AND).toEqual([{ SucursalId: { in: [] } }]);
  });

  it("403 al pedir una sucursal ajena", () => {
    expect(() => whereAlcance(alcance, 9n)).toThrow(/sucursal/i);
  });
});

describe("whereListado", () => {
  it("los días se cuentan en hora Argentina", () => {
    expect(extras({ fechaDesde: "2026-12-10", fechaHasta: "2026-12-10" })).toEqual([
      { Fecha: { gte: new Date("2026-12-10T03:00:00.000Z"), lte: new Date("2026-12-11T02:59:59.999Z") } },
    ]);
  });

  it("la fecha fiscal es un día, sin zona horaria", () => {
    expect(extras({ fiscalDesde: "2026-12-10" })).toEqual([
      { FacturaElectronica: { is: { CbteFch: { gte: new Date("2026-12-10T00:00:00.000Z") } } } },
    ]);
  });

  it("la caja y el cobro salen de los movimientos vigentes", () => {
    expect(extras({ cajaId: "3" })).toEqual([{ Movimiento: { some: { CajaId: 3n, EstaEliminado: false } } }]);
    expect(extras({ cobroHasta: "2026-12-10" })).toEqual([
      { Movimiento: { some: { EstaEliminado: false, Fecha: { lte: new Date("2026-12-11T02:59:59.999Z") } } } },
    ]);
  });

  it("los contadores ignoran el estado y respetan el resto", () => {
    const f = filtros({ estado: "no", tipo: "2" });
    expect((whereListado(alcance, f, ctx).AND as unknown[]).length).toBe(3);
    expect((whereListado(alcance, f, ctx, { sinEstado: true }).AND as unknown[]).slice(1)).toEqual([
      { TipoComprobante: 2 },
    ]);
  });

  it("el orden desempata por Id", () => {
    expect(ordenListado(filtros({ sortBy: "total", sortOrder: "asc" }))).toEqual([{ Total: "asc" }, { Id: "asc" }]);
  });
});

describe("whereBusqueda", () => {
  it("punto de venta y número fiscal", () => {
    expect(whereBusqueda("0004-00000101")).toEqual({
      FacturaElectronica: { is: { PuntoVenta: 4, CbteNumero: 101 } },
    });
  });

  it("un CUIT con guiones busca por documento y no por número, que no entra en un entero", () => {
    const or = whereBusqueda("30-71234567-8").OR as any[];
    expect(or.some((w) => "Numero" in w)).toBe(false);
    expect(JSON.stringify(or)).toContain('"Dni":{"startsWith":"30712345678"}');
  });

  it("un número corto busca por número interno, fiscal, CAE y documento", () => {
    const or = whereBusqueda("8812").OR as any[];
    expect(or[0]).toEqual({ Numero: 8812 });
    expect(or[1]).toEqual({ FacturaElectronica: { is: { CbteNumero: 8812 } } });
  });

  it("cada palabra puede estar en el nombre o en el apellido", () => {
    const persona = (whereBusqueda("perez juan").OR as any[])[0].Comprobante_Factura.is.Persona_Cliente.is.Persona.is;
    expect(persona.AND).toHaveLength(2);
    expect(persona.AND[0].OR).toHaveLength(2);
  });
});

describe("pagoDeFila", () => {
  const fila = (TipoComprobante: number, Estado: number | null, ...tipos: number[]) => ({
    TipoComprobante,
    Comprobante_Factura: Estado == null ? null : { Estado },
    FormaPago: tipos.map((TipoPago) => ({ TipoPago })),
  });
  it.each([
    ["factura en efectivo", fila(2, 2, 1), "cobrado"],
    ["mitad efectivo, mitad cuenta corriente", fila(2, 2, 1, 4), "cuenta-corriente"],
    ["venta diferida", fila(2, 1), "pendiente"],
    ["presupuesto sin pago", fila(4, null), null],
    ["nota de crédito", fila(6, null, 1), null],
    ["devolución", fila(11, null, 4), null],
    ["remito de entrega", fila(12, null), null],
  ])("%s", (_n, f, esperado) => expect(pagoDeFila(f)).toBe(esperado));
});

describe("filaDeListado", () => {
  const base = {
    Id: 10n, Fecha: new Date("2026-12-10T15:00:00Z"), Numero: 8812, Total: "84000.50", TipoComprobante: 6,
    SucursalId: 5n, Sucursal: { Nombre: "Central" }, Usuario: { Nombre: "caja1" }, FormaPago: [],
    FacturaElectronica: {
      Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CAE: null, CbteNumero: null,
      PuntoVenta: 4, CbteFch: new Date("2026-12-10T00:00:00Z"), Observaciones: "10016: fecha", IntentoVigente: null,
    },
    Comprobante_Factura: null, Comprobante_CuentaCorriente: null, Comprobante_Presupuesto: null, Comprobante_Remito: null,
    Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
      Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
        Comprobante_Factura: { Persona_Cliente: { Persona: { Id: 3n, Nombre: "Juan", Apellido: "Perez" } } },
      },
    },
    Comprobante_NotaDebito: null, Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: null,
  };

  it("una nota muestra el cliente de su factura, el importe como número y el motivo del rechazo", () => {
    const f = filaDeListado(base as any, ctx);
    expect(f).toMatchObject({
      Id: 10, total: 84000.5, cliente: { id: 3, nombre: "Juan Perez" }, estadoVisible: "Rechazada",
      motivoRechazo: "10016: fecha", fechaFiscal: "2026-12-10", pago: null,
    });
    expect(() => JSON.stringify(f)).not.toThrow();
  });
});
