import { describe, expect, it, vi } from "vitest";
import {
  depositoEnUso,
  ESTADOS_PEDIDO_CERRADOS,
  MENSAJE_DEPOSITO_NO_SE_DESACTIVA,
  mensajeDepositoEnUso,
  type DbDepositoEnUso,
} from "./depositoEnUso";

function armarDb(abiertos: number, nombre: string | null = "Casa Central") {
  const count = vi.fn().mockResolvedValue(abiertos);
  const findFirst = vi.fn().mockResolvedValue(nombre === null ? null : { Nombre: nombre });
  const db = {
    pedidoB2B: { count },
    sucursal: { findFirst },
  } as unknown as DbDepositoEnUso;
  return { db, count, findFirst };
}

describe("depositoEnUso", () => {
  it("sin pedidos abiertos no está en uso", async () => {
    const { db, findFirst } = armarDb(0);
    expect(await depositoEnUso(db, 7, 3)).toEqual({ enUso: false, pedidosAbiertos: 0 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("con pedidos abiertos está en uso y trae el texto de D16", async () => {
    const { db } = armarDb(3);
    expect(await depositoEnUso(db, 7, 3)).toEqual({
      enUso: true,
      pedidosAbiertos: 3,
      mensaje: "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito",
    });
  });

  it("filtra por proveedor (multi-tenant) y por depósito, y cuenta todo lo que no es final", async () => {
    const { db, count, findFirst } = armarDb(1);
    await depositoEnUso(db, 7, 3);

    expect(count.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      DepositoId: 3n,
      Estado: { notIn: ["CANCELADO", "RECHAZADO", "ENTREGADO", "ENTREGADO_PARCIAL", "ANULADO"] },
    });
    // EN_REVISION, PENDIENTE, FACTURADO, EN_REPARTO y NO_ENTREGADO quedan abiertos; los finales, cerrados.
    expect(ESTADOS_PEDIDO_CERRADOS).toEqual(["CANCELADO", "RECHAZADO", "ENTREGADO", "ENTREGADO_PARCIAL", "ANULADO"]);
    expect(ESTADOS_PEDIDO_CERRADOS).not.toContain("EN_REPARTO");
    expect(ESTADOS_PEDIDO_CERRADOS).not.toContain("NO_ENTREGADO");
    expect(ESTADOS_PEDIDO_CERRADOS).not.toContain("EN_REVISION");
    expect(ESTADOS_PEDIDO_CERRADOS).not.toContain("PENDIENTE");
    expect(findFirst.mock.calls[0][0].where).toEqual({ Id: 3n, TenantId: 7n });
  });

  it("si no encuentra la sucursal igual arma el texto", async () => {
    const { db } = armarDb(2, null);
    const r = await depositoEnUso(db, 7, 3);
    expect(r.enUso).toBe(true);
    expect(r.mensaje).toContain("2 pedidos sin entregar");
  });
});

describe("textos de D16", () => {
  it("usa el singular con un solo pedido", () => {
    expect(mensajeDepositoEnUso(1, "Depósito Norte")).toBe(
      "Hay 1 pedido sin entregar en Depósito Norte: terminalos antes de cambiar el depósito",
    );
  });

  it("el texto de la baja de la sucursal", () => {
    expect(MENSAJE_DEPOSITO_NO_SE_DESACTIVA).toBe(
      "Es el depósito de pedidos: cambialo antes en el perfil",
    );
  });
});
