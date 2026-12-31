/**
 * Tests del ciclo de vida del pedido B2B (SPEC-PROV-005, T04): tabla de transiciones,
 * actualización condicional, historial y resumen. Con la transacción mockeada.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  TRANSICIONES,
  ACCIONES_HECHO,
  buscarTransicion,
  buscarTransiciones,
  crearPedidoConEstadoInicial,
  esVisibleParaTienda,
  estadoInicial,
  registrarEventoPedido,
  resumenPedido,
  textoEstado,
  transicionarPedido,
  type DbPedidos,
} from "./estado";

type Estado =
  | "EN_REVISION"
  | "PENDIENTE"
  | "RECHAZADO"
  | "CANCELADO"
  | "FACTURADO"
  | "EN_REPARTO"
  | "ENTREGADO"
  | "ENTREGADO_PARCIAL"
  | "NO_ENTREGADO"
  | "ANULADO";
const ESTADOS: Estado[] = [
  "EN_REVISION",
  "PENDIENTE",
  "RECHAZADO",
  "CANCELADO",
  "FACTURADO",
  "EN_REPARTO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
  "NO_ENTREGADO",
  "ANULADO",
];

const PROVEEDOR = 10;
const TIENDA = 20;

const tx = {
  pedidoB2B: {
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  },
  pedidoB2BEvento: { create: vi.fn() },
};
const db = tx as unknown as DbPedidos;

beforeEach(() => {
  vi.resetAllMocks();
  tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  tx.pedidoB2BEvento.create.mockResolvedValue({ Id: 1n });
});

/** El pedido que devuelve la lectura. */
function pedidoEn(estado: Estado) {
  tx.pedidoB2B.findFirst.mockResolvedValueOnce({ Estado: estado, ProveedorTenantId: BigInt(PROVEEDOR) });
}

describe("TRANSICIONES (tabla de flujo-y-reglas §4.1)", () => {
  it("tiene T1 a T17", () => {
    expect([...new Set(TRANSICIONES.map((t) => t.id))].sort()).toEqual([
      "T1", "T10", "T11", "T12", "T13", "T13b", "T14", "T15", "T16", "T17", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9",
    ]);
  });

  it("T8: facturar pasa a FACTURADO desde PENDIENTE y desde EN_REVISION (D16), solo del lado proveedor", () => {
    expect(buscarTransicion("PENDIENTE", "FACTURAR")).toMatchObject({ id: "T8", hacia: "FACTURADO", lado: ["PROVEEDOR"] });
    expect(buscarTransicion("EN_REVISION", "FACTURAR")?.hacia).toBe("FACTURADO");
    for (const e of ["RECHAZADO", "CANCELADO", "FACTURADO"] as const) {
      expect(buscarTransicion(e, "FACTURAR"), e).toBeUndefined();
    }
    expect(buscarTransicion(null, "FACTURAR")).toBeUndefined();
  });

  it("T5, T6 y T7 tienen sus orígenes y destinos", () => {
    expect(buscarTransicion("EN_REVISION", "ACEPTAR")?.hacia).toBe("PENDIENTE");
    expect(buscarTransicion("EN_REVISION", "RECHAZAR")?.hacia).toBe("RECHAZADO");
    expect(buscarTransicion("PENDIENTE", "RECHAZAR")?.hacia).toBe("RECHAZADO");
    expect(buscarTransicion("EN_REVISION", "CANCELAR")?.hacia).toBe("CANCELADO");
    expect(buscarTransicion("PENDIENTE", "CANCELAR")?.hacia).toBe("CANCELADO");
  });

  it("de los estados, solo valen las filas de la tabla para aceptar, rechazar y cancelar", () => {
    const acciones = ["ACEPTAR", "RECHAZAR", "CANCELAR"] as const;
    const validas = new Set(["EN_REVISION:ACEPTAR", "EN_REVISION:RECHAZAR", "PENDIENTE:RECHAZAR", "EN_REVISION:CANCELAR", "PENDIENTE:CANCELAR"]);
    for (const e of ESTADOS) {
      for (const a of acciones) {
        expect(buscarTransicion(e, a) !== undefined, `${e}:${a}`).toBe(validas.has(`${e}:${a}`));
      }
    }
  });

  it("las acciones de alta (ENVIAR, CREAR_INTERNO) no valen sobre un pedido existente", () => {
    for (const e of ESTADOS) {
      expect(buscarTransicion(e, "ENVIAR")).toBeUndefined();
      expect(buscarTransicion(e, "CREAR_INTERNO")).toBeUndefined();
    }
  });
});

/**
 * Entregas (SPEC-PROV-008, PD2): cada fila acepta su origen y rechaza el resto.
 * Las acciones con dos destinos (T12 y T16) se piden con `hacia`.
 */
describe("lo entregado en el momento (SPEC-CALLE-002 D9, D19)", () => {
  const leer = (EntregadoEnCalle: boolean, count = 1) => ({
    pedidoB2B: {
      findFirst: vi.fn().mockResolvedValue({ Estado: "PENDIENTE", ProveedorTenantId: 7n, EntregadoEnCalle }),
      updateMany: vi.fn().mockResolvedValue({ count }),
    },
    pedidoB2BEvento: { create: vi.fn() },
  });
  const args = { pedidoId: 5, tenantId: 7, tenantLado: "PROVEEDOR", usuarioId: 1 } as const;

  it("T9: facturar lo ya entregado lo deja ENTREGADO; lo demás, FACTURADO (T8)", async () => {
    for (const [entregado, hacia, id] of [[true, "ENTREGADO", "T9"], [false, "FACTURADO", "T8"]] as const) {
      const db = leer(entregado);
      const r = await transicionarPedido(db as never, { ...args, accion: "FACTURAR" });
      expect(r).toMatchObject({ estadoNuevo: hacia, transicion: { id } });
      expect(db.pedidoB2B.updateMany.mock.calls[0][0].where.EntregadoEnCalle).toBe(entregado);
    }
  });

  it("no se cancela ni se rechaza: 400", async () => {
    for (const p of [{ ...args, accion: "RECHAZAR" }, { ...args, tenantLado: "TIENDA", accion: "CANCELAR" }] as const) {
      const db = leer(true);
      await expect(transicionarPedido(db as never, p)).rejects.toMatchObject({
        statusCode: 400, message: "Ya se entregó: se factura o se deshace la entrega",
      });
      expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    }
  });

  it("si se entrega entre la lectura y la escritura, 409", async () => {
    const db = leer(false, 0);
    db.pedidoB2B.findFirst.mockResolvedValueOnce({ Estado: "PENDIENTE", ProveedorTenantId: 7n, EntregadoEnCalle: false })
      .mockResolvedValueOnce({ Estado: "PENDIENTE", EntregadoEnCalle: true });
    await expect(transicionarPedido(db as never, { ...args, accion: "RECHAZAR" })).rejects.toMatchObject({
      statusCode: 409, message: "El pedido cambió: volvé a abrirlo",
    });
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

describe("TRANSICIONES de entregas (T11 a T17)", () => {
  const FILAS: Array<{ id: string; accion: Parameters<typeof buscarTransicion>[1]; origenes: Estado[]; destinos: Estado[] }> = [
    { id: "T11", accion: "ARMAR_CARGA", origenes: ["FACTURADO", "NO_ENTREGADO"], destinos: ["EN_REPARTO"] },
    { id: "T12", accion: "QUITAR_DE_CARGA", origenes: ["EN_REPARTO"], destinos: ["FACTURADO", "NO_ENTREGADO"] },
    { id: "T13", accion: "ENTREGAR", origenes: ["EN_REPARTO"], destinos: ["ENTREGADO"] },
    { id: "T13b", accion: "DESHACER_ENTREGA", origenes: ["ENTREGADO", "NO_ENTREGADO"], destinos: ["EN_REPARTO"] },
    { id: "T14", accion: "ENTREGAR_PARCIAL", origenes: ["EN_REPARTO"], destinos: ["ENTREGADO_PARCIAL"] },
    { id: "T15", accion: "NO_ENTREGAR", origenes: ["EN_REPARTO"], destinos: ["NO_ENTREGADO"] },
    { id: "T16", accion: "ENTREGAR_EN_LOCAL", origenes: ["FACTURADO", "NO_ENTREGADO"], destinos: ["ENTREGADO", "ENTREGADO_PARCIAL"] },
    { id: "T17", accion: "ANULAR", origenes: ["FACTURADO", "NO_ENTREGADO"], destinos: ["ANULADO"] },
  ];

  it.each(FILAS)("$id ($accion): solo desde $origenes, hacia $destinos, lado proveedor", ({ id, accion, origenes, destinos }) => {
    for (const e of ESTADOS) {
      // T10 (SPEC-CALLE-002): deshacer también vale para lo que entregó el preventista, sin facturar
      if (id === "T13b" && e === "PENDIENTE") continue;
      expect(buscarTransiciones(e, accion).length > 0, `${e}:${accion}`).toBe(origenes.includes(e));
    }
    expect(buscarTransiciones(null, accion)).toEqual([]);
    const filas = buscarTransiciones(origenes[0], accion);
    expect(filas.map((f) => f.hacia)).toEqual(destinos);
    for (const f of filas) expect(f).toMatchObject({ id, lado: ["PROVEEDOR"] });
  });

  it("buscarTransicion elige el destino con `hacia` y devuelve la primera fila sin él", () => {
    expect(buscarTransicion("EN_REPARTO", "QUITAR_DE_CARGA", "NO_ENTREGADO")?.hacia).toBe("NO_ENTREGADO");
    expect(buscarTransicion("EN_REPARTO", "QUITAR_DE_CARGA", "ENTREGADO")).toBeUndefined();
    expect(buscarTransicion("FACTURADO", "ENTREGAR_EN_LOCAL", "ENTREGADO_PARCIAL")?.hacia).toBe("ENTREGADO_PARCIAL");
    expect(buscarTransicion("FACTURADO", "ENTREGAR_EN_LOCAL")?.hacia).toBe("ENTREGADO");
  });

  it("ENVIAR sigue con sus dos destinos del alta (T1 y T2)", () => {
    expect(buscarTransiciones(null, "ENVIAR").map((f) => f.hacia)).toEqual(["EN_REVISION", "PENDIENTE"]);
  });

  const exitos = FILAS.flatMap((f) =>
    f.origenes.flatMap((desde) => f.destinos.map((hacia) => [f.accion, desde, hacia] as const)),
  );
  it.each(exitos)("%s desde %s pasa a %s, queda el evento y no escribe Estado en `datos`", async (accion, desde, hacia) => {
    pedidoEn(desde);
    const r = await transicionarPedido(db, {
      pedidoId: 5,
      tenantId: PROVEEDOR,
      tenantLado: "PROVEEDOR",
      accion,
      hacia: FILAS.find((f) => f.accion === accion)!.destinos.length > 1 ? hacia : undefined,
      usuarioId: 7,
      repartoId: 3n,
    });
    expect(r).toMatchObject({ estadoAnterior: desde, estadoNuevo: hacia });
    expect(tx.pedidoB2B.updateMany.mock.calls[0][0]).toMatchObject({
      where: { Id: 5, ProveedorTenantId: PROVEEDOR, Estado: desde },
      data: { Estado: hacia },
    });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: accion,
      EstadoAnterior: desde,
      EstadoNuevo: hacia,
      RepartoId: 3n,
    });
  });

  const rechazos = FILAS.flatMap((f) =>
    ESTADOS.filter((e) => !f.origenes.includes(e)).map((e) => [f.accion, e] as const),
  );
  it.each(rechazos)("%s desde %s: 409, sin cambios ni evento", async (accion, desde) => {
    pedidoEn(desde);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion, hacia: "FACTURADO", usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/^El pedido está [a-zéó ]+: no se puede /) });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it.each(FILAS)("$accion: la tienda no puede (403), sin escribir", async ({ accion, origenes, destinos }) => {
    pedidoEn(origenes[0]);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: TIENDA, tenantLado: "TIENDA", accion, hacia: destinos[0], usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["QUITAR_DE_CARGA", "EN_REPARTO"],
    ["ENTREGAR_EN_LOCAL", "FACTURADO"],
  ] as const)("%s sin `hacia` y con dos destinos: error de programación (500), sin escribir", async (accion, desde) => {
    pedidoEn(desde);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion, usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 500, message: expect.stringContaining("hacia") });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["QUITAR_DE_CARGA", "EN_REPARTO", "ENTREGADO"],
    ["QUITAR_DE_CARGA", "EN_REPARTO", "EN_REPARTO"],
    ["ENTREGAR_EN_LOCAL", "FACTURADO", "ANULADO"],
    ["ENTREGAR", "EN_REPARTO", "ENTREGADO_PARCIAL"],
  ] as const)("%s desde %s con `hacia` %s (no es un destino de la tabla): 500, sin escribir", async (accion, desde, hacia) => {
    pedidoEn(desde);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion, hacia, usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("dos usuarios a la vez en T13: 0 filas da 409 con el estado nuevo y sin evento", async () => {
    pedidoEn("EN_REPARTO");
    tx.pedidoB2B.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.pedidoB2B.findFirst.mockResolvedValueOnce({ Estado: "NO_ENTREGADO" });
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ENTREGAR", usuarioId: 1 }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido cambió de estado: ahora está no entregado, no se puede entregar",
    });
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("los mensajes de 409 traen el verbo de cada acción", async () => {
    pedidoEn("PENDIENTE");
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ANULAR", usuarioId: 1 }),
    ).rejects.toThrow("El pedido está pendiente: no se puede anular");
    pedidoEn("ENTREGADO");
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ARMAR_CARGA", usuarioId: 1 }),
    ).rejects.toThrow("El pedido está entregado: no se puede armar en una carga");
  });

  it("la tienda ve el armado, la entrega, la no entrega y la anulación; el resto es del proveedor (D19)", () => {
    for (const a of ["ARMAR_CARGA", "ENTREGAR", "ENTREGAR_PARCIAL", "ENTREGAR_EN_LOCAL", "NO_ENTREGAR", "ANULAR"] as const) {
      expect(esVisibleParaTienda(a), a).toBe(true);
    }
    for (const a of ["QUITAR_DE_CARGA", "DESHACER_ENTREGA"] as const) expect(esVisibleParaTienda(a), a).toBe(false);
  });
});

describe("transicionarPedido", () => {
  it.each([
    ["EN_REVISION", "ACEPTAR", "PROVEEDOR", "PENDIENTE"],
    ["EN_REVISION", "RECHAZAR", "PROVEEDOR", "RECHAZADO"],
    ["PENDIENTE", "RECHAZAR", "PROVEEDOR", "RECHAZADO"],
    ["EN_REVISION", "CANCELAR", "TIENDA", "CANCELADO"],
    ["PENDIENTE", "CANCELAR", "TIENDA", "CANCELADO"],
  ] as const)("%s + %s (%s) pasa a %s y registra el evento", async (desde, accion, lado, hacia) => {
    pedidoEn(desde);
    const r = await transicionarPedido(db, {
      pedidoId: 5,
      tenantId: lado === "PROVEEDOR" ? PROVEEDOR : TIENDA,
      tenantLado: lado,
      accion,
      usuarioId: 7,
      datos: { MotivoRechazo: "Sin stock" },
      detalle: "motivo",
    });

    expect(r.estadoAnterior).toBe(desde);
    expect(r.estadoNuevo).toBe(hacia);
    const upd = tx.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.where).toMatchObject({ Id: 5, Estado: desde });
    expect(upd.data).toEqual({ MotivoRechazo: "Sin stock", Estado: hacia });
    const ev = tx.pedidoB2BEvento.create.mock.calls[0][0].data;
    expect(ev).toMatchObject({
      TenantId: BigInt(PROVEEDOR),
      PedidoId: 5,
      Accion: accion,
      EstadoAnterior: desde,
      EstadoNuevo: hacia,
      UsuarioId: 7,
      Detalle: "motivo",
    });
  });

  it("filtra por el comercio de la sesión según el lado", async () => {
    pedidoEn("PENDIENTE");
    await transicionarPedido(db, { pedidoId: 5, tenantId: TIENDA, tenantLado: "TIENDA", accion: "CANCELAR", usuarioId: 1 });
    expect(tx.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 5, TiendaTenantId: TIENDA });
    expect(tx.pedidoB2B.updateMany.mock.calls[0][0].where).toEqual({ Id: 5, TiendaTenantId: TIENDA, Estado: "PENDIENTE" });

    pedidoEn("PENDIENTE");
    await transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "RECHAZAR", usuarioId: 1 });
    expect(tx.pedidoB2B.findFirst.mock.calls[1][0].where).toEqual({ Id: 5, ProveedorTenantId: PROVEEDOR });
  });

  it("pedido de otro comercio: 404 y no escribe nada", async () => {
    tx.pedidoB2B.findFirst.mockResolvedValueOnce(null);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: 99, tenantLado: "PROVEEDOR", accion: "ACEPTAR", usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it.each([
    ["RECHAZADO", "ACEPTAR"],
    ["CANCELADO", "CANCELAR"],
    ["PENDIENTE", "ACEPTAR"],
    ["RECHAZADO", "RECHAZAR"],
    ["CANCELADO", "RECHAZAR"],
    ["FACTURADO", "RECHAZAR"],
    ["FACTURADO", "FACTURAR"],
    ["RECHAZADO", "FACTURAR"],
  ] as const)("%s + %s: 409 con el estado actual, sin cambios ni evento", async (estado, accion) => {
    pedidoEn(estado);
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion, usuarioId: 1 }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/^El pedido está [a-zé ]+: no se puede /),
    });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it.each([
    ["PENDIENTE", "PENDIENTE"],
    ["EN_REVISION", "EN_REVISION"],
  ] as const)("T8 desde %s: pasa a FACTURADO y el evento guarda el comprobante y es visible para la tienda", async (desde) => {
    pedidoEn(desde);
    const r = await transicionarPedido(db, {
      pedidoId: 5,
      tenantId: PROVEEDOR,
      tenantLado: "PROVEEDOR",
      accion: "FACTURAR",
      usuarioId: 7,
      comprobanteId: 321n,
      datos: { ComprobanteVentaId: 321n },
    });

    expect(r.estadoNuevo).toBe("FACTURADO");
    expect(tx.pedidoB2B.updateMany.mock.calls[0][0].where).toMatchObject({ Id: 5, Estado: desde });
    expect(tx.pedidoB2B.updateMany.mock.calls[0][0].data).toEqual({ ComprobanteVentaId: 321n, Estado: "FACTURADO" });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      Accion: "FACTURAR",
      EstadoAnterior: desde,
      EstadoNuevo: "FACTURADO",
      ComprobanteId: 321n,
      VisibleTienda: true,
    });
  });

  it("T8: la tienda no puede facturar (403)", async () => {
    pedidoEn("PENDIENTE");
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: TIENDA, tenantLado: "TIENDA", accion: "FACTURAR", usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  it("el mensaje trae el verbo de la acción", async () => {
    pedidoEn("CANCELADO");
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ACEPTAR", usuarioId: 1 }),
    ).rejects.toThrow("El pedido está cancelado: no se puede aceptar");
  });

  it("acción de otro lado: 403, sin escribir", async () => {
    pedidoEn("PENDIENTE");
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: TIENDA, tenantLado: "TIENDA", accion: "RECHAZAR", usuarioId: 1 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("dos usuarios a la vez: la segunda actualización con 0 filas da 409 con el estado nuevo y sin evento", async () => {
    pedidoEn("EN_REVISION");
    tx.pedidoB2B.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.pedidoB2B.findFirst.mockResolvedValueOnce({ Estado: "CANCELADO" });

    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ACEPTAR", usuarioId: 1 }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: "El pedido cambió de estado: ahora está cancelado, no se puede aceptar",
      details: { estado: "CANCELADO", accion: "ACEPTAR" },
    });
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("si falla la escritura del evento, la transacción recibe el error (se revierte todo)", async () => {
    pedidoEn("EN_REVISION");
    tx.pedidoB2BEvento.create.mockRejectedValueOnce(new Error("boom"));
    await expect(
      transicionarPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "ACEPTAR", usuarioId: 1 }),
    ).rejects.toThrow("boom");
  });

  it("rechaza `datos` con `Estado`", async () => {
    await expect(
      transicionarPedido(db, {
        pedidoId: 5,
        tenantId: PROVEEDOR,
        tenantLado: "PROVEEDOR",
        accion: "ACEPTAR",
        usuarioId: 1,
        datos: { Estado: "CANCELADO" } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(tx.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });

  it("recorta el detalle a 300 caracteres y deja el usuario vacío en tareas automáticas", async () => {
    pedidoEn("EN_REVISION");
    await transicionarPedido(db, {
      pedidoId: 5,
      tenantId: PROVEEDOR,
      tenantLado: "PROVEEDOR",
      accion: "RECHAZAR",
      usuarioId: null,
      detalle: "x".repeat(400),
    });
    const ev = tx.pedidoB2BEvento.create.mock.calls[0][0].data;
    expect(ev.Detalle).toHaveLength(300);
    expect(ev.UsuarioId).toBeNull();
  });
});

describe("crearPedidoConEstadoInicial (T1 y T2)", () => {
  const datos = { ProveedorTenantId: 10n, NumeroPedido: 1 } as never;

  it("estadoInicial sigue la tabla", () => {
    expect(estadoInicial("ENVIAR", true)).toBe("EN_REVISION");
    expect(estadoInicial("ENVIAR", false)).toBe("PENDIENTE");
    expect(estadoInicial("ENVIAR_A_ENTREGAS", false)).toBe("FACTURADO");
    expect(() => estadoInicial("ENVIAR_A_ENTREGAS", true)).toThrow();
    expect(estadoInicial("CREAR_INTERNO", false)).toBe("PENDIENTE");
    expect(() => estadoInicial("CREAR_INTERNO", true)).toThrow();
  });

  it.each([
    ["ENVIAR", true, "EN_REVISION"],
    ["ENVIAR", false, "PENDIENTE"],
    ["CREAR_INTERNO", false, "PENDIENTE"],
    ["ENVIAR_A_ENTREGAS", false, "FACTURADO"],
  ] as const)("%s (en revisión: %s) crea el pedido en %s y su evento", async (accion, enRevision, estado) => {
    tx.pedidoB2B.create.mockResolvedValueOnce({ Id: 9n, ProveedorTenantId: 10n });
    const r = await crearPedidoConEstadoInicial(db, { accion, enRevision, datos, usuarioId: 3 });

    expect(r.estado).toBe(estado);
    expect(tx.pedidoB2B.create.mock.calls[0][0].data).toMatchObject({ Estado: estado, NumeroPedido: 1 });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 10n,
      PedidoId: 9n,
      Accion: accion,
      EstadoAnterior: null,
      EstadoNuevo: estado,
      UsuarioId: 3,
      VisibleTienda: true,
    });
  });

  it("rechaza `datos` con `Estado` y no escribe", async () => {
    await expect(
      crearPedidoConEstadoInicial(db, { accion: "ENVIAR", enRevision: false, datos: { Estado: "CANCELADO" } as never }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(tx.pedidoB2B.create).not.toHaveBeenCalled();
  });
});

describe("registrarEventoPedido", () => {
  it("registra un hecho sin cambio de estado", async () => {
    tx.pedidoB2B.count.mockResolvedValueOnce(1);
    await registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion: "FECHA_ENTREGA", usuarioId: 2, detalle: "Viernes" });

    expect(tx.pedidoB2B.count.mock.calls[0][0].where).toEqual({ Id: 5, ProveedorTenantId: PROVEEDOR });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: PROVEEDOR,
      PedidoId: 5,
      Accion: "FECHA_ENTREGA",
      EstadoAnterior: null,
      EstadoNuevo: null,
      Detalle: "Viernes",
      VisibleTienda: true,
    });
  });

  it("pedido de otro proveedor: 404 y sin evento", async () => {
    tx.pedidoB2B.count.mockResolvedValueOnce(0);
    await expect(
      registrarEventoPedido(db, { pedidoId: 5, tenantId: 99, accion: "AGREGAR" }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("no acepta acciones que cambian el estado", async () => {
    await expect(
      registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion: "ACEPTAR" }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

describe("autoventa (SPEC-CALLE-004 D6, D10)", () => {
  it("T3: nace pendiente y nunca en revisión", () => {
    expect(estadoInicial("AUTOVENTA", false)).toBe("PENDIENTE");
    expect(() => estadoInicial("AUTOVENTA", true)).toThrow();
  });

  it.each([["AUTOVENTA", "CANCELADO", true], ["PREVENTISTA", "PENDIENTE", false]] as const)(
    "T10: deshacer un %s lo deja %s", async (Origen, destino, visible) => {
      tx.pedidoB2B.findFirst.mockResolvedValueOnce({
        Estado: "PENDIENTE", ProveedorTenantId: BigInt(PROVEEDOR), EntregadoEnCalle: true, Origen,
      });
      const r = await transicionarPedido(db, {
        pedidoId: 5, tenantId: PROVEEDOR, tenantLado: "PROVEEDOR", accion: "DESHACER_ENTREGA", usuarioId: 2,
      });
      expect(r.estadoNuevo).toBe(destino);
      expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.VisibleTienda).toBe(visible);
    });
});

describe("visibilidad para la tienda (D19)", () => {
  it.each(["ENVIAR", "ACEPTAR", "RECHAZAR", "CANCELAR", "FACTURAR", "FECHA_ENTREGA", "ARMAR_CARGA", "ENTREGAR", "NO_ENTREGAR", "ANULAR", "COBRO_REGISTRADO", "RECEPCION_CONFIRMADA", "DIFERENCIA_INFORMADA", "ACEPTAR_DIFERENCIA", "RECHAZAR_DIFERENCIA"] as const)(
    "%s la ve la tienda",
    (accion) => expect(esVisibleParaTienda(accion)).toBe(true),
  );

  it.each(["ENTREGADO_EN_CALLE", "AGREGAR", "CAMBIAR_FORMA_ENTREGA", "RESERVA_VENCIDA", "VOLVER_A_RESERVAR", "AVISO_FACTURA", "NC_POR_EMITIR", "NC_EMITIDA", "PAPELES_ENTREGADOS", "DESHACER_ENTREGA", "QUITAR_DE_CARGA"] as const)(
    "%s es solo del proveedor",
    (accion) => expect(esVisibleParaTienda(accion)).toBe(false),
  );

  it("los hechos del vencimiento y de la factura (RESERVA_VENCIDA, VOLVER_A_RESERVAR, AVISO_FACTURA) se registran sin cambiar el estado", async () => {
    tx.pedidoB2B.count.mockResolvedValue(1);
    for (const accion of ["RESERVA_VENCIDA", "VOLVER_A_RESERVAR", "AVISO_FACTURA"] as const) {
      expect(ACCIONES_HECHO).toContain(accion);
      await registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion, usuarioId: 1 });
    }
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(3);
    expect(tx.pedidoB2BEvento.create.mock.calls.every((c) => c[0].data.EstadoNuevo === null)).toBe(true);
  });

  it("los hechos de la recepción (confirmada y ciclo de la diferencia) no cambian el estado y los ve la tienda", async () => {
    tx.pedidoB2B.count.mockResolvedValue(1);
    const acciones = ["RECEPCION_CONFIRMADA", "DIFERENCIA_INFORMADA", "ACEPTAR_DIFERENCIA", "RECHAZAR_DIFERENCIA"] as const;
    for (const accion of acciones) {
      expect(ACCIONES_HECHO).toContain(accion);
      await registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion, usuarioId: 1 });
    }
    const datos = tx.pedidoB2BEvento.create.mock.calls.map((c) => c[0].data);
    expect(datos).toHaveLength(4);
    expect(datos.every((d) => d.EstadoNuevo === null && d.EstadoAnterior === null && d.VisibleTienda === true)).toBe(true);
  });

  it("FACTURAR es una transición, no un hecho: no va por registrarEventoPedido", async () => {
    await expect(
      registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion: "FACTURAR" }),
    ).rejects.toMatchObject({ statusCode: 500 });
  });

  it("el evento guarda la visibilidad de su acción", async () => {
    tx.pedidoB2B.count.mockResolvedValue(1);
    await registrarEventoPedido(db, { pedidoId: 5, tenantId: PROVEEDOR, accion: "RESERVA_VENCIDA" });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.VisibleTienda).toBe(false);
  });

  it("los hechos están todos fuera de la tabla de transiciones", () => {
    for (const a of ACCIONES_HECHO) expect(TRANSICIONES.some((t) => t.accion === a)).toBe(false);
  });
});

describe("textoEstado y resumenPedido", () => {
  it("textos de los estados de las entregas", () => {
    expect(textoEstado("EN_REPARTO")).toBe("En reparto");
    expect(textoEstado("ENTREGADO")).toBe("Entregado");
    expect(textoEstado("ENTREGADO_PARCIAL")).toBe("Entregado parcial");
    expect(textoEstado("NO_ENTREGADO")).toBe("No entregado");
    expect(textoEstado("ANULADO")).toBe("Anulado");
  });

  it("todos los estados tienen texto propio (no cae al código)", () => {
    for (const e of ESTADOS) expect(textoEstado(e), e).not.toBe(e);
  });

  it("el resumen de un pedido en reparto o entregado parcial", () => {
    expect(resumenPedido({ Estado: "EN_REPARTO" }).texto).toBe("En reparto · Sin factura");
    expect(resumenPedido({ Estado: "ENTREGADO_PARCIAL" }).mercaderia).toEqual({
      estado: "ENTREGADO_PARCIAL",
      texto: "Entregado parcial",
    });
  });

  it("textos de los cinco estados originales (caracterización previa)", () => {
    expect(textoEstado("FACTURADO")).toBe("Facturado");
    expect(textoEstado("EN_REVISION")).toBe("En revisión del proveedor");
    expect(textoEstado("PENDIENTE")).toBe("Pendiente");
    expect(textoEstado("RECHAZADO")).toBe("Rechazado");
    expect(textoEstado("CANCELADO")).toBe("Cancelado");
  });

  it("el resumen arma los tres estados; pago sin factura y sin rendición hasta las specs 9 y 20", () => {
    expect(resumenPedido({ Estado: "PENDIENTE" })).toEqual({
      mercaderia: { estado: "PENDIENTE", texto: "Pendiente" },
      pago: { codigo: "SIN_FACTURA", texto: "Sin factura" },
      rendicion: null,
      texto: "Pendiente · Sin factura",
    });
    expect(resumenPedido({ Estado: "EN_REVISION" }).texto).toBe("En revisión del proveedor · Sin factura");
    expect(resumenPedido({ Estado: "FACTURADO" }).mercaderia).toEqual({ estado: "FACTURADO", texto: "Facturado" });
  });
});
