import { describe, expect, it, vi } from "vitest";
import {
  formatearNumeroPedido,
  formatearPesos,
  leerNumeroPedido,
  tomarNumeroPedido,
  type TxNumero,
} from "./numero";

describe("formatearNumeroPedido", () => {
  it("usa PED- y 6 dígitos", () => {
    expect(formatearNumeroPedido(123)).toBe("PED-000123");
    expect(formatearNumeroPedido(1)).toBe("PED-000001");
    expect(formatearNumeroPedido(1234567)).toBe("PED-1234567");
  });
});

describe("leerNumeroPedido", () => {
  it("lee el formato visible y el número solo", () => {
    expect(leerNumeroPedido("PED-000123")).toBe(123);
    expect(leerNumeroPedido("ped-45")).toBe(45);
    expect(leerNumeroPedido(" 7 ")).toBe(7);
  });
  it("devuelve null si no es un número", () => {
    expect(leerNumeroPedido("")).toBeNull();
    expect(leerNumeroPedido("coca")).toBeNull();
    expect(leerNumeroPedido("0")).toBeNull();
  });
});

describe("tomarNumeroPedido", () => {
  it("incrementa el contador del proveedor con un UPDATE ... RETURNING", async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ UltimoNumeroPedido: 124 }]);
    const tx = { $queryRaw: queryRaw } as unknown as TxNumero;

    expect(await tomarNumeroPedido(tx, 7)).toBe(124);

    const [strings, ...valores] = queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join("?");
    expect(sql).toContain('UPDATE "PerfilProveedor"');
    expect(sql).toContain('"UltimoNumeroPedido" = "UltimoNumeroPedido" + 1');
    expect(sql).toContain("RETURNING");
    expect(valores).toEqual([7n]);
  });

  it("sin perfil del proveedor responde 409", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]) } as unknown as TxNumero;
    await expect(tomarNumeroPedido(tx, 7)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("formatearPesos", () => {
  it("separa los miles con punto y omite los decimales enteros", () => {
    expect(formatearPesos(12400)).toBe("$12.400");
    expect(formatearPesos(100000)).toBe("$100.000");
    expect(formatearPesos(0)).toBe("$0");
  });
  it("muestra centavos con coma", () => {
    expect(formatearPesos(1234.5)).toBe("$1.234,50");
    expect(formatearPesos(0.05)).toBe("$0,05");
  });
});
