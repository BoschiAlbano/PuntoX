import { describe, expect, it } from "vitest";
import {
  crearPedidoInternoSchema,
  enviarPedidoSchema,
  listarPedidosProveedorQuerySchema,
  listarPedidosTiendaQuerySchema,
  modificarPedidoProveedorSchema,
  modificarPedidoTiendaSchema,
  validarCarritoSchema,
  validarInternoQuerySchema,
} from "./pedido.schema";

const renglon = { articuloId: 10, cantidad: 5 };

describe("validarCarritoSchema", () => {
  it("acepta proveedor y renglones, y convierte los ids", () => {
    const r = validarCarritoSchema.parse({ proveedorId: "7", renglones: [{ articuloId: "10", cantidad: 5 }] });
    expect(r).toEqual({ proveedorId: 7, renglones: [{ articuloId: 10, cantidad: 5 }] });
  });

  it("acepta el carrito vacío", () => {
    expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [] }).success).toBe(true);
  });

  it("rechaza precios, totales o tenant del body (R2)", () => {
    expect(
      validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [{ ...renglon, precio: 1 }] }).success,
    ).toBe(false);
    expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [], total: 1 }).success).toBe(false);
    expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [], tenantId: 3 }).success).toBe(false);
  });

  it("rechaza cantidades inválidas y artículos repetidos", () => {
    const con = (cantidad: unknown) =>
      validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [{ articuloId: 1, cantidad }] });
    expect(con(0).success).toBe(false);
    expect(con(1.5).success).toBe(false);
    expect(con("3").success).toBe(false);
    expect(con(100_001).success).toBe(false);
    expect(
      validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [renglon, renglon] }).success,
    ).toBe(false);
  });
});

describe("enviarPedidoSchema", () => {
  const valido = {
    proveedorId: 7,
    renglones: [renglon],
    condicionPago: "CTA_CTE",
    sucursalEntregaId: 4,
  };

  it("la forma de entrega por defecto es REPARTO y las notas vacías se descartan", () => {
    const r = enviarPedidoSchema.parse({ ...valido, notas: "   " });
    expect(r.formaEntrega).toBe("REPARTO");
    expect(r.notas).toBeUndefined();
  });

  it("acepta retiro y notas", () => {
    const r = enviarPedidoSchema.parse({ ...valido, formaEntrega: "RETIRO", notas: " Tocar timbre " });
    expect(r.formaEntrega).toBe("RETIRO");
    expect(r.notas).toBe("Tocar timbre");
  });

  it("exige artículos, condición y sucursal", () => {
    expect(enviarPedidoSchema.safeParse({ ...valido, renglones: [] }).success).toBe(false);
    expect(enviarPedidoSchema.safeParse({ ...valido, condicionPago: "CHEQUE" }).success).toBe(false);
    expect(enviarPedidoSchema.safeParse({ ...valido, sucursalEntregaId: undefined }).success).toBe(false);
  });

  it("rechaza campos de más (estado, total, precios)", () => {
    expect(enviarPedidoSchema.safeParse({ ...valido, total: 5 }).success).toBe(false);
    expect(enviarPedidoSchema.safeParse({ ...valido, estado: "PENDIENTE" }).success).toBe(false);
  });

  it("rechaza notas de más de 500 caracteres", () => {
    expect(enviarPedidoSchema.safeParse({ ...valido, notas: "a".repeat(501) }).success).toBe(false);
  });
});

describe("modificarPedidoTiendaSchema", () => {
  it("solo acepta CANCELAR", () => {
    expect(modificarPedidoTiendaSchema.safeParse({ id: 1, accion: "CANCELAR" }).success).toBe(true);
    expect(modificarPedidoTiendaSchema.safeParse({ id: 1, accion: "ACEPTAR" }).success).toBe(false);
    expect(modificarPedidoTiendaSchema.safeParse({ id: 1 }).success).toBe(false);
  });
});

describe("modificarPedidoProveedorSchema", () => {
  it("ACEPTAR y CAMBIAR_FORMA_ENTREGA", () => {
    expect(modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "ACEPTAR" }).success).toBe(true);
    expect(
      modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: "RETIRO" })
        .success,
    ).toBe(true);
    expect(
      modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "CAMBIAR_FORMA_ENTREGA" }).success,
    ).toBe(false);
  });

  it("VOLVER_A_RESERVAR solo lleva el id (PROV-006 D13)", () => {
    expect(modificarPedidoProveedorSchema.parse({ id: "4", accion: "VOLVER_A_RESERVAR" })).toEqual({
      id: 4,
      accion: "VOLVER_A_RESERVAR",
    });
    expect(
      modificarPedidoProveedorSchema.safeParse({ id: 4, accion: "VOLVER_A_RESERVAR", motivo: "x" }).success,
    ).toBe(false);
    expect(modificarPedidoProveedorSchema.safeParse({ accion: "VOLVER_A_RESERVAR" }).success).toBe(false);
  });

  it("RECHAZAR exige el motivo", () => {
    expect(
      modificarPedidoProveedorSchema.parse({ id: "2", accion: "RECHAZAR", motivo: " Sin reparto " }),
    ).toEqual({ id: 2, accion: "RECHAZAR", motivo: "Sin reparto" });
    expect(modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "RECHAZAR" }).success).toBe(false);
    expect(
      modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "RECHAZAR", motivo: "  " }).success,
    ).toBe(false);
  });

  it("rechaza acciones que no son del proveedor y campos de más", () => {
    expect(modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "CANCELAR" }).success).toBe(false);
    expect(
      modificarPedidoProveedorSchema.safeParse({ id: 1, accion: "ACEPTAR", estado: "PENDIENTE" }).success,
    ).toBe(false);
  });
});

describe("crearPedidoInternoSchema", () => {
  it("acepta un pedido interno con retiro", () => {
    const r = crearPedidoInternoSchema.parse({
      clienteId: 9,
      renglones: [renglon],
      condicionPago: "CONTRA_ENTREGA",
      formaEntrega: "RETIRO",
    });
    expect(r.clienteId).toBe(9);
    expect(r.formaEntrega).toBe("RETIRO");
  });

  it("rechaza el tenant del body y los renglones vacíos", () => {
    const base = { clienteId: 9, renglones: [renglon], condicionPago: "CTA_CTE" };
    expect(crearPedidoInternoSchema.safeParse({ ...base, tenantId: 1 }).success).toBe(false);
    expect(crearPedidoInternoSchema.safeParse({ ...base, renglones: [] }).success).toBe(false);
  });
});

describe("queries", () => {
  it("validar=true del interno", () => {
    expect(validarInternoQuerySchema.parse({ validar: "true" }).validar).toBe(true);
    expect(validarInternoQuerySchema.parse({}).validar).toBe(false);
    expect(validarInternoQuerySchema.safeParse({ validar: "si" }).success).toBe(false);
  });

  it("listado de la tienda: estados con coma, proveedor y paginado", () => {
    const r = listarPedidosTiendaQuerySchema.parse({ estado: "pendiente,EN_REVISION", proveedorId: "7" });
    expect(r.estado).toEqual(["PENDIENTE", "EN_REVISION"]);
    expect(r.proveedorId).toBe(7);
    expect(r.page).toBe(1);
    expect(r.limit).toBe(10);
    // SPEC-PROV-006: la tienda también filtra por "Facturado"
    expect(listarPedidosTiendaQuerySchema.parse({ estado: "facturado" }).estado).toEqual(["FACTURADO"]);
    // SPEC-PROV-008: los estados de las entregas también filtran; uno inventado, no
    expect(listarPedidosTiendaQuerySchema.parse({ estado: "en_reparto,entregado_parcial,No_Entregado,anulado,ENTREGADO" }).estado).toEqual([
      "EN_REPARTO",
      "ENTREGADO_PARCIAL",
      "NO_ENTREGADO",
      "ANULADO",
      "ENTREGADO",
    ]);
    expect(listarPedidosTiendaQuerySchema.safeParse({ estado: "ENTREGADO_TOTAL" }).success).toBe(false);
    expect(listarPedidosTiendaQuerySchema.safeParse({ limit: "1000" }).success).toBe(false);
  });

  it("bandeja del proveedor: origen, búsqueda, cliente y detalle", () => {
    const r = listarPedidosProveedorQuerySchema.parse({ Id: "3", origen: "INTERNO", q: " PED-12 ", clienteId: "9" });
    expect(r).toMatchObject({ Id: 3, origen: "INTERNO", q: "PED-12", clienteId: 9 });
    expect(listarPedidosProveedorQuerySchema.safeParse({ origen: "OTRO" }).success).toBe(false);
  });

  it("bandeja del proveedor: estado FACTURADO, porVencerHoy y paraVenta (PROV-006)", () => {
    expect(listarPedidosProveedorQuerySchema.parse({ estado: "FACTURADO" }).estado).toEqual(["FACTURADO"]);

    const sin = listarPedidosProveedorQuerySchema.parse({});
    expect(sin.porVencerHoy).toBe(false);
    expect(sin.paraVenta).toBe(false);

    const con = listarPedidosProveedorQuerySchema.parse({ Id: "3", porVencerHoy: "true", paraVenta: "true" });
    expect(con).toMatchObject({ Id: 3, porVencerHoy: true, paraVenta: true });
    expect(listarPedidosProveedorQuerySchema.parse({ porVencerHoy: "false" }).porVencerHoy).toBe(false);
    expect(listarPedidosProveedorQuerySchema.safeParse({ porVencerHoy: "si" }).success).toBe(false);
    expect(listarPedidosProveedorQuerySchema.safeParse({ paraVenta: "1" }).success).toBe(false);
  });
});

describe("fecha de entrega en los esquemas (SPEC-PROV-007)", () => {
  const cuerpoEnvio = {
    proveedorId: 7,
    renglones: [renglon],
    condicionPago: "CTA_CTE",
    sucursalEntregaId: 4,
  };

  it("validarCarritoSchema: sucursal y forma de entrega opcionales", () => {
    const sin = validarCarritoSchema.parse({ proveedorId: 7, renglones: [] });
    expect(sin.sucursalEntregaId).toBeUndefined();
    expect(sin.formaEntrega).toBeUndefined();

    const con = validarCarritoSchema.parse({
      proveedorId: 7,
      renglones: [],
      sucursalEntregaId: "4",
      formaEntrega: "RETIRO",
    });
    expect(con).toMatchObject({ sucursalEntregaId: 4, formaEntrega: "RETIRO" });
    expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [], formaEntrega: "ENVIO" }).success).toBe(
      false,
    );
    expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [], sucursalEntregaId: 0 }).success).toBe(
      false,
    );
  });

  it("R3: ningún esquema de escritura acepta una fecha o una zona del body", () => {
    for (const extra of [
      { fechaEntrega: "2026-12-11" },
      { FechaEntregaEstimada: "2026-12-11" },
      { zonaRepartoId: 7 },
      { ZonaRepartoId: 7 },
    ]) {
      expect(validarCarritoSchema.safeParse({ proveedorId: 7, renglones: [], ...extra }).success).toBe(false);
      expect(enviarPedidoSchema.safeParse({ ...cuerpoEnvio, ...extra }).success).toBe(false);
      expect(
        crearPedidoInternoSchema.safeParse({
          clienteId: 9,
          renglones: [renglon],
          condicionPago: "CTA_CTE",
          ...extra,
        }).success,
      ).toBe(false);
      expect(
        modificarPedidoProveedorSchema.safeParse({ id: 3, accion: "ACEPTAR", ...extra }).success,
      ).toBe(false);
      expect(
        modificarPedidoProveedorSchema.safeParse({
          id: 3,
          accion: "CAMBIAR_FORMA_ENTREGA",
          formaEntrega: "RETIRO",
          ...extra,
        }).success,
      ).toBe(false);
    }
  });

  it("bandeja del proveedor: zonaId entero positivo y orden por fecha de entrega", () => {
    const r = listarPedidosProveedorQuerySchema.parse({ zonaId: "7", sortBy: "fechaEntrega", sortOrder: "desc" });
    expect(r).toMatchObject({ zonaId: 7, sortBy: "fechaEntrega", sortOrder: "desc" });

    const sin = listarPedidosProveedorQuerySchema.parse({});
    expect(sin.zonaId).toBeUndefined();
    expect(sin.sortBy).toBeUndefined();

    for (const zonaId of ["0", "-2", "1.5", "abc"]) {
      expect(listarPedidosProveedorQuerySchema.safeParse({ zonaId }).success).toBe(false);
    }
    expect(listarPedidosProveedorQuerySchema.safeParse({ sortBy: "total" }).success).toBe(false);
    expect(listarPedidosProveedorQuerySchema.safeParse({ sortOrder: "arriba" }).success).toBe(false);
  });
});
