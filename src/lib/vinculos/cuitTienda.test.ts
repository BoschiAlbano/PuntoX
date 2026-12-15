/**
 * CUIT y nombre de la tienda para vincularse (SPEC-PROV-003, D14).
 */
import { describe, it, expect, vi } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import {
  assertTiendaConCuit,
  cuitDeComercio,
  MENSAJE_TIENDA_SIN_CUIT,
  nombreDeComercio,
} from "./cuitTienda";

type Db = Parameters<typeof assertTiendaConCuit>[0];

const dbCon = (config: object | null) => {
  const findFirst = vi.fn().mockResolvedValue(config);
  return { db: { configuracion: { findFirst } } as unknown as Db, findFirst };
};

describe("assertTiendaConCuit", () => {
  it("devuelve el CUIT normalizado de la última Configuracion del comercio", async () => {
    const { db, findFirst } = dbCon({ Cuit: "20-11111111-2" });
    expect(await assertTiendaConCuit(db, 3)).toBe("20111111112");
    expect(findFirst).toHaveBeenCalledWith({
      where: { TenantId: 3n, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { Cuit: true },
    });
  });

  it.each([
    ["el placeholder de once ceros", "00000000000"],
    ["un dígito verificador incorrecto", "20-11111111-9"],
    ["un CUIT corto", "123"],
    ["vacío", ""],
  ])("responde 400 con el texto de D14 si tiene %s", async (_caso, cuit) => {
    const { db } = dbCon({ Cuit: cuit });
    const error = await assertTiendaConCuit(db, 3).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe(MENSAJE_TIENDA_SIN_CUIT);
    expect(error.message).toBe(
      "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
    );
  });

  it("responde 400 si el comercio no tiene Configuracion", async () => {
    const { db } = dbCon(null);
    await expect(assertTiendaConCuit(db, 3)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("nombreDeComercio", () => {
  it("prefiere el nombre de fantasía y si no hay usa la razón social", async () => {
    expect(
      await nombreDeComercio(dbCon({ RazonSocial: "Pepe SRL", NombreFantasia: " Don Pepe " }).db, 3),
    ).toBe("Don Pepe");
    expect(
      await nombreDeComercio(dbCon({ RazonSocial: "Pepe SRL", NombreFantasia: null }).db, 3),
    ).toBe("Pepe SRL");
  });

  it("usa un texto genérico si no hay Configuracion", async () => {
    expect(await nombreDeComercio(dbCon(null).db, 3)).toBe("Una tienda");
  });
});

describe("cuitDeComercio", () => {
  it("devuelve el CUIT tal cual está guardado, o null", async () => {
    expect(await cuitDeComercio(dbCon({ Cuit: "30-71234567-1" }).db, 7)).toBe("30-71234567-1");
    expect(await cuitDeComercio(dbCon(null).db, 7)).toBeNull();
  });
});
