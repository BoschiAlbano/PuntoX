/** Ficha del cliente (SPEC-CALLE-002 D4, R1). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "@/lib/errors/types";

const { db, situacion, contexto, promos, listarCartera } = vi.hoisted(() => ({
  db: {
    carteraCliente: { findFirst: vi.fn() },
    persona_Cliente: { findUniqueOrThrow: vi.fn() },
    pedidoB2B: { findFirst: vi.fn(), findMany: vi.fn() },
    visita: { findMany: vi.fn(), groupBy: vi.fn() },
    articulo: { findMany: vi.fn() },
    perfilProveedor: { findUnique: vi.fn() },
  },
  situacion: vi.fn(),
  contexto: vi.fn(),
  promos: vi.fn(),
  listarCartera: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/cuentaCorriente", () => ({ hoyArgentina: () => "2026-12-28", estadoDeClientes: vi.fn() }));
vi.mock("@/lib/preventa/cartera", () => ({ clientesDeCartera: () => ({}), listarCartera, leerRuta: vi.fn() }));
vi.mock("@/lib/marketplace/promocionesVigentes", () => ({ promocionesPorProveedor: promos }));
vi.mock("@/lib/pedidos/revision", async (original) => ({
  ...(await original<typeof import("@/lib/pedidos/revision")>()),
  leerSituacionCliente: situacion,
}));
vi.mock("@/lib/pedidos/carrito", async (original) => ({
  ...(await original<typeof import("@/lib/pedidos/carrito")>()),
  contextoInterno: contexto,
}));

import { motivosRevision } from "@/lib/pedidos/revision";
import type { ContextoCalle } from "./contexto";
import { leerFicha } from "./ficha";

const ctx: ContextoCalle = {
  tenantId: 5n, usuarioId: 9n, deposito: { id: 3n, nombre: "Casa Central" }, isAdministrador: false, permissions: [],
};
const persona = { Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } } };

beforeEach(() => {
  vi.clearAllMocks();
  db.carteraCliente.findFirst.mockResolvedValue({ PersonaClienteId: 20n });
  db.persona_Cliente.findUniqueOrThrow.mockResolvedValue({ ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: "10000" });
  db.pedidoB2B.findFirst.mockResolvedValue({ Id: 70n, NumeroPedido: 12, Estado: "PENDIENTE", Total: "3000", FechaCreacion: new Date() });
  db.pedidoB2B.findMany.mockResolvedValue([]);
  db.perfilProveedor.findUnique.mockResolvedValue({ PreventistaCobra: true });
  db.visita.groupBy.mockResolvedValue([]);
  db.visita.findMany.mockResolvedValue([
    { Id: 2n, Fecha: new Date("2026-12-28T00:00:00Z"), FechaHora: new Date("2026-12-28T14:00:00Z"), Resultado: "SIN_PEDIDO",
      MotivoSinPedido: "PRECIO", Notas: "caro", PreventistaUsuarioId: 9n, FotoPath: "x.webp", Preventista: persona },
  ]);
  db.articulo.findMany.mockResolvedValue([{ Id: 1n, Descripcion: "Yerba" }]);
  situacion.mockResolvedValue({ estadoCta: { saldo: 4000, vencido: 500, diasAtraso: 3, enEspera: 0 }, enCursoCtaCte: 2500 });
  contexto.mockResolvedValue({
    personaClienteId: 20, lista: { Id: 1n }, vinculo: null,
    cliente: { activarCtaCte: true }, perfil: { aceptaContraEntrega: true, aceptaAnticipado: false },
  });
  promos.mockResolvedValue(new Map([[5, new Map([[1, { promosCantidad: [], promociones: [
    { id: 3, nombre: "Verano", fechaHasta: "2026-12-31", porcentaje: 10, precioEspecial: null },
  ] }]])]]));
  listarCartera.mockResolvedValue({ total: 1, filas: [{
    id: 20, nombre: "Don Pepe", documento: null, direccion: "San Martín 1", localidad: { id: 1, nombre: "Tucumán" }, telefono: "381",
    linkMaps: "x", latitud: -26, longitud: -65, horarioAtencion: null, observaciones: null, vinculo: null,
  }] });
});

describe("leerFicha", () => {
  it("dice qué hay que llevar en papel: el remito, y la factura cuando está lista (D15)", async () => {
    const papel = (Id: bigint, AvisoFacturaPendiente: boolean, ComprobanteVenta: object | null) => ({
      Id, NumeroPedido: Number(Id), RemitoEntrega: { Numero: 3 }, AvisoFacturaPendiente, ComprobanteVenta,
    });
    const factura = { TipoComprobante: 4, Numero: 25, FacturaElectronica: null };
    db.pedidoB2B.findMany.mockResolvedValue([papel(1n, false, null), papel(2n, true, factura), papel(3n, false, factura)]);
    const { papeles } = await leerFicha(ctx, 20);
    expect(papeles.map((p) => p.factura)).toEqual([null, null, "Presupuesto 00000025"]);
    expect(papeles[0]).toMatchObject({ pedidoId: 1, numeroTexto: "PED-000001", remitoNumero: 3 });
    expect(db.pedidoB2B.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ProveedorTenantId: 5n, PersonaClienteId: 20n, PapelesPendientes: true }),
    }));
  });

  it("el cliente de otro preventista responde 404 sin leer nada más", async () => {
    db.carteraCliente.findFirst.mockResolvedValue(null);
    await expect(leerFicha(ctx, 20)).rejects.toMatchObject({ statusCode: 404 });
    expect(situacion).not.toHaveBeenCalled();
    expect(listarCartera).not.toHaveBeenCalled();
  });

  it("dice si el comercio deja cobrar a los preventistas (SPEC-CALLE-003 D7)", async () => {
    expect((await leerFicha(ctx, 20)).puedeCobrar).toBe(true);
    db.perfilProveedor.findUnique.mockResolvedValue({ PreventistaCobra: false });
    expect((await leerFicha(ctx, 20)).puedeCobrar).toBe(false);
  });

  it("trae cuenta, historial, visita de hoy y promociones", async () => {
    const f = await leerFicha(ctx, 20);
    expect(f.cuenta).toEqual({
      activa: true, saldo: 4000, vencido: 500, diasAtraso: 3, creditoDisponible: 3500,
      condicionesPago: ["CTA_CTE", "CONTRA_ENTREGA"],
    });
    expect(f.ultimoPedido).toMatchObject({ id: 70, total: 3000 });
    expect(f.visitas[0]).toMatchObject({ resultado: "SIN_PEDIDO", motivo: "PRECIO", preventista: "Juan Pérez" });
    expect(f.visitaDeHoy).toEqual({ resultado: "SIN_PEDIDO", motivo: "PRECIO", notas: "caro", tieneFoto: true });
    expect(f.promociones).toEqual([
      { id: 3, nombre: "Verano", hasta: "2026-12-31", porcentaje: 10, otrosArticulos: 0,
        articulos: [{ id: 1, precioEspecial: null, descripcion: "Yerba" }] },
    ]);
    expect(db.visita.findMany.mock.calls[0][0].take).toBe(5);
  });

  it("el crédito disponible es justo el límite a partir del que el pedido va a revisión", async () => {
    const { cuenta } = await leerFicha(ctx, 20);
    const revisar = (total: number) =>
      motivosRevision({
        vinculo: null, cliente: { TieneLimiteCompra: true, MontoMaximoCtaCte: "10000" },
        estadoCta: { saldo: 4000, vencido: 0, diasAtraso: 0 }, condicionPago: "CTA_CTE", total, enCursoCtaCte: 2500,
        perfil: { DiasToleranciaDeudaVencida: 0, RevisarTodosLosPedidos: false },
      }).motivo;
    expect(revisar(cuenta.creditoDisponible!)).toBeNull();
    expect(revisar(cuenta.creditoDisponible! + 0.01)).toBe("SUPERA_CREDITO");
  });

  it("la visita de hoy de otro preventista no se edita", async () => {
    const [v] = await db.visita.findMany();
    db.visita.findMany.mockResolvedValue([{ ...v, PreventistaUsuarioId: 8n }]);
    expect((await leerFicha(ctx, 20)).visitaDeHoy).toBeNull();
  });

  it("sin límite no hay crédito que mostrar", async () => {
    db.persona_Cliente.findUniqueOrThrow.mockResolvedValue({ ActivarCtaCte: true, TieneLimiteCompra: false, MontoMaximoCtaCte: "0" });
    expect((await leerFicha(ctx, 20)).cuenta.creditoDisponible).toBeNull();
  });

  it("si no se le puede vender, la ficha abre igual y dice por qué; otro error no se tapa", async () => {
    contexto.mockRejectedValue(createError.conflict("Este proveedor todavía no tiene lista de precios"));
    expect(await leerFicha(ctx, 20)).toMatchObject({
      motivoSinPedido: "Este proveedor todavía no tiene lista de precios", promociones: [],
    });
    contexto.mockRejectedValue(new Error("se cayó la base"));
    await expect(leerFicha(ctx, 20)).rejects.toThrow("se cayó la base");
  });
});
