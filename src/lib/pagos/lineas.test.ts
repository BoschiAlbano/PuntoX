/** Validación y guardado de las líneas de pago (SPEC-PAGO-001, T4). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DETALLE_TARJETA, guardarLineaDePago, validarLineasDePago } from "./lineas";
import type { LineaPago, OperacionPago } from "./medios";

const TENANT = 7n;

const db = {
  configuracion: { findFirst: vi.fn() },
  tarjeta: { count: vi.fn() },
  plataformaPago: { findMany: vi.fn() },
  cheque: { count: vi.fn() },
};
const tx = {
  formaPago: { create: vi.fn() },
  formaPago_Tarjeta: { create: vi.fn() },
};

const validar = (
  lineas: LineaPago[],
  operacion: OperacionPago = "VENTA",
  opciones: Partial<Parameters<typeof validarLineasDePago>[2]> = {},
) => validarLineasDePago(db as never, lineas, { tenantId: TENANT, operacion, ...opciones });

const habilitar = (...medios: number[]) =>
  db.configuracion.findFirst.mockResolvedValue({ MediosPagoHabilitados: medios });

const EFECTIVO: LineaPago = { tipoPago: 1, monto: 100 };
const CREDITO: LineaPago = { tipoPago: 2, monto: 100, tipoTarjeta: "CREDITO" };
const CHEQUE: LineaPago = { tipoPago: 3, monto: 100 };
const TRANSFERENCIA: LineaPago = { tipoPago: 5, monto: 100 };

beforeEach(() => {
  vi.resetAllMocks();
  db.configuracion.findFirst.mockResolvedValue(null);
  db.tarjeta.count.mockResolvedValue(1);
  db.cheque.count.mockResolvedValue(1);
  db.plataformaPago.findMany.mockResolvedValue([{ Id: 4n, Nombre: "Payway" }]);
  tx.formaPago.create.mockResolvedValue({ Id: 900n });
});

describe("validarLineasDePago: medios habilitados", () => {
  it("rechaza con 400 un medio deshabilitado, aunque las demás líneas estén bien", async () => {
    habilitar(1, 2);
    await expect(validar([EFECTIVO, CHEQUE])).rejects.toMatchObject({
      statusCode: 400,
      message: "Cheque no está habilitado en este comercio",
    });
  });

  it("lee la configuración del comercio de la sesión", async () => {
    await validar([EFECTIVO]);
    expect(db.configuracion.findFirst.mock.calls[0][0].where).toEqual({
      TenantId: TENANT,
      EstaEliminado: false,
    });
  });

  it("sin configuración, valen los cinco medios", async () => {
    await expect(
      validar([EFECTIVO, CREDITO, CHEQUE, { tipoPago: 4, monto: 1 }, TRANSFERENCIA]),
    ).resolves.toHaveLength(5);
  });

  it("una nota de crédito acepta el medio deshabilitado y una de débito no", async () => {
    habilitar(1);
    await expect(validar([TRANSFERENCIA], "NOTA_CREDITO")).resolves.toEqual([TRANSFERENCIA]);
    await expect(validar([TRANSFERENCIA], "NOTA_DEBITO")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("los medios permitidos valen aunque estén deshabilitados, pero no los demás", async () => {
    habilitar(1);
    await expect(validar([TRANSFERENCIA], "ENTREGA", { mediosPermitidos: [5] })).resolves.toHaveLength(1);
    await expect(validar([CHEQUE], "ENTREGA", { mediosPermitidos: [5] })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("aplica las reglas de la operación aunque el esquema no haya corrido", async () => {
    await expect(validar([{ tipoPago: 2, monto: 1 }])).rejects.toMatchObject({ statusCode: 400 });
    await expect(validar([{ tipoPago: 4, monto: 1 }], "GASTO")).rejects.toMatchObject({ statusCode: 400 });
    expect(db.configuracion.findFirst).not.toHaveBeenCalled();
  });

  it("sin líneas no consulta nada", async () => {
    await expect(validar([])).resolves.toEqual([]);
    expect(db.configuracion.findFirst).not.toHaveBeenCalled();
  });
});

describe("validarLineasDePago: tarjeta, plataforma y cheque", () => {
  it("una tarjeta ajena o desactivada da el mismo 400", async () => {
    db.tarjeta.count.mockResolvedValue(0);
    await expect(validar([{ ...CREDITO, tarjetaId: 9 }])).rejects.toMatchObject({
      statusCode: 400,
      message: "Tarjeta no válida para este comercio",
    });
    expect(db.tarjeta.count).toHaveBeenCalledWith({
      where: { TenantId: TENANT, EstaEliminado: false, Id: { in: [9n] } },
    });
  });

  it("la misma tarjeta en dos líneas se cuenta una vez", async () => {
    await expect(
      validar([{ ...CREDITO, tarjetaId: 9 }, { ...CREDITO, tarjetaId: 9 }]),
    ).resolves.toHaveLength(2);
  });

  it("una plataforma ajena o desactivada da 400", async () => {
    db.plataformaPago.findMany.mockResolvedValue([]);
    await expect(validar([{ ...TRANSFERENCIA, plataformaPagoId: 4 }])).rejects.toMatchObject({
      statusCode: 400,
      message: "Plataforma no válida para este comercio",
    });
    expect(db.plataformaPago.findMany.mock.calls[0][0].where).toEqual({
      TenantId: TENANT,
      EstaEliminado: false,
      Id: { in: [4n] },
    });
  });

  it("copia el nombre de la plataforma solo en la línea que la usa", async () => {
    await expect(
      validar([TRANSFERENCIA, { ...TRANSFERENCIA, plataformaPagoId: 4 }]),
    ).resolves.toEqual([
      TRANSFERENCIA,
      { ...TRANSFERENCIA, plataformaPagoId: 4, plataformaNombre: "Payway" },
    ]);
  });

  it("un cheque de otro comercio da 400", async () => {
    db.cheque.count.mockResolvedValue(0);
    await expect(validar([{ ...CHEQUE, chequeId: 3 }])).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("validarLineasDePago: editar un gasto", () => {
  const editar = (lineas: LineaPago[], anteriores: LineaPago[]) =>
    validar(lineas, "GASTO", { anteriores });

  it("conserva una tarjeta sin crédito o débito, pero no admite otra nueva así", async () => {
    const vieja: LineaPago = { tipoPago: 2, monto: 100 };
    await expect(editar([vieja], [vieja])).resolves.toEqual([vieja]);
    await expect(editar([vieja, vieja], [vieja])).rejects.toMatchObject({
      message: "Indicá si la tarjeta es de crédito o de débito",
    });
  });

  it("conserva el medio que hoy está deshabilitado", async () => {
    habilitar(1);
    await expect(editar([CHEQUE], [CHEQUE])).resolves.toEqual([CHEQUE]);
    await expect(editar([TRANSFERENCIA], [CHEQUE])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("conserva la tarjeta desactivada y el nombre que tenía la plataforma", async () => {
    db.tarjeta.count.mockResolvedValue(0);
    db.plataformaPago.findMany.mockResolvedValue([{ Id: 4n, Nombre: "Nombre nuevo" }]);
    const linea = { ...CREDITO, tarjetaId: 9, plataformaPagoId: 4 };
    const [r] = await editar([linea], [{ ...linea, plataformaNombre: "Payway" } as LineaPago]);
    expect(r).toEqual({ ...linea, plataformaNombre: "Payway" });
  });
});

describe("guardarLineaDePago", () => {
  const destino = { tenantId: TENANT, comprobanteId: 50n };

  it("dos transferencias quedan como dos FormaPago", async () => {
    for (const monto of [20000, 20000]) {
      await guardarLineaDePago(tx as never, { tipoPago: 5, monto }, destino);
    }
    expect(tx.formaPago.create.mock.calls.map((c) => c[0].data)).toEqual([
      { TenantId: TENANT, ComprobanteId: 50n, TipoPago: 5, Monto: 20000, EstaEliminado: false },
      { TenantId: TENANT, ComprobanteId: 50n, TipoPago: 5, Monto: 20000, EstaEliminado: false },
    ]);
    expect(tx.formaPago_Tarjeta.create).not.toHaveBeenCalled();
  });

  it("guarda crédito o débito y la plataforma con su nombre", async () => {
    await guardarLineaDePago(
      tx as never,
      { ...CREDITO, plataformaPagoId: 4, plataformaNombre: "Payway" },
      { tenantId: TENANT, gastoId: 8n },
    );
    expect(tx.formaPago.create.mock.calls[0][0].data).toMatchObject({
      GastoId: 8n,
      TipoTarjeta: "CREDITO",
      PlataformaPagoId: 4n,
      PlataformaNombre: "Payway",
    });
    expect(tx.formaPago_Tarjeta.create).not.toHaveBeenCalled();
  });

  it("guarda el detalle si lo hay, con null en lo que falta y nunca el número", async () => {
    await guardarLineaDePago(tx as never, { ...CREDITO, cantidadCuotas: 3 }, destino);
    expect(tx.formaPago_Tarjeta.create).toHaveBeenCalledWith({
      data: { Id: 900n, TarjetaId: null, CuponPago: null, CantidadCuotas: 3 },
    });
  });
});

describe("el número de tarjeta guardado nunca sale (SPEC-PAGO-001, SEC-TARJETA-01)", () => {
  it("ninguna consulta lo pide ni trae la fila entera de FormaPago_Tarjeta", () => {
    const archivos = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    );
    expect(archivos.length).toBeGreaterThan(500);
    const culpables = archivos.filter((f) =>
      /NumeroTarjeta|FormaPago_Tarjeta:\s*true/.test(readFileSync(join("src", f), "utf8")),
    );
    expect(culpables).toEqual([]);
    expect(JSON.stringify(DETALLE_TARJETA)).not.toContain("Numero");
  });
});
