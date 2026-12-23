/**
 * Alta de cliente extraída de POST /api/clientes (SPEC-PROV-003, PD6, R10).
 * El comportamiento de la ruta ya lo cubre src/app/api/clientes/route.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import type { CreateClienteInput } from "@/lib/validations/cliente.schema";
import {
  ClienteInvalidoError,
  MENSAJE_PLAZO_CONSUMIDOR_FINAL,
  MENSAJE_PLAZO_SIN_CTA_CTE,
  crearCliente,
  type DbCliente,
} from "./crearCliente";

vi.mock("@/DB/prisma", () => ({ default: {} }));

function crearDb() {
  const personaCreada = {
    Id: 50n,
    Nombre: "Ana",
    Apellido: "Paz",
    Dni: null,
    Direccion: "Calle 1",
    Telefono: null,
    Mail: "ana@test.com",
    LocalidadId: 1n,
    Localidad: {
      Id: 1n,
      Descripcion: "Capital",
      Departamento: { Id: 2n, Descripcion: "Depto", Provincia: { Id: 3n, Descripcion: "Prov" } },
    },
    Persona_Cliente: {
      CondicionIvaId: 4n,
      ActivarCtaCte: true,
      TieneLimiteCompra: true,
      MontoMaximoCtaCte: "500000.00",
      ListaPrecioId: 9n,
      DiasPlazoPago: 30,
      CondicionIva: { Descripcion: "Responsable Inscripto" },
    },
  };
  return {
    persona: {
      create: vi.fn().mockResolvedValue({ Id: 50n }),
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(personaCreada),
    },
    persona_Cliente: { create: vi.fn().mockResolvedValue({}) },
    localidad: { findFirst: vi.fn().mockResolvedValue({ Id: 1n }) },
    condicionIva: { findFirst: vi.fn().mockResolvedValue({ Id: 4n }) },
    listaPrecio: { count: vi.fn().mockResolvedValue(1) },
    marca: { count: vi.fn() },
    rubro: { count: vi.fn() },
    unidadMedida: { count: vi.fn() },
    articulo: { count: vi.fn() },
  };
}

const datos = (extra: Partial<CreateClienteInput> = {}): CreateClienteInput => ({
  Nombre: " Ana ",
  Apellido: "Paz",
  Direccion: "Calle 1",
  Mail: " ANA@Test.com ",
  LocalidadId: 1,
  CondicionIvaId: "4",
  ActivarCtaCte: false,
  TieneLimiteCompra: false,
  MontoMaximoCtaCte: 0,
  ...extra,
});

describe("crearCliente", () => {
  let db: ReturnType<typeof crearDb>;
  beforeEach(() => {
    db = crearDb();
  });
  const como = () => db as unknown as DbCliente;

  it("crea Persona y Persona_Cliente en el comercio y devuelve las claves de POST /api/clientes", async () => {
    const r = await crearCliente(
      como(),
      7,
      datos({ ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: 500000, ListaPrecioId: 9, DiasPlazoPago: 30 }),
    );

    expect(db.persona.create).toHaveBeenCalledWith({
      data: {
        TenantId: 7,
        Nombre: "Ana",
        Apellido: "Paz",
        Dni: null,
        Direccion: "Calle 1",
        Telefono: null,
        Mail: "ana@test.com",
        LocalidadId: 1,
        EstaEliminado: false,
      },
    });
    const clienteData = db.persona_Cliente.create.mock.calls[0][0].data;
    expect(clienteData).toMatchObject({
      Id: 50n,
      CondicionIvaId: 4n,
      ActivarCtaCte: true,
      TieneLimiteCompra: true,
      ListaPrecioId: 9n,
      DiasPlazoPago: 30,
    });
    expect(Number(clienteData.MontoMaximoCtaCte)).toBe(500000);

    expect(Object.keys(r).sort()).toEqual(
      [
        "id", "nombre", "apellido", "nombreCompleto", "dni", "direccion", "telefono", "mail",
        "localidadId", "localidad", "departamentoId", "departamento", "provinciaId", "provincia",
        "condicionIvaId", "condicionIva", "activarCtaCte", "tieneLimiteCompra", "montoMaximoCtaCte",
        "listaPrecioId", "diasPlazoPago",
      ].sort(),
    );
    expect(r).toMatchObject({
      id: 50,
      nombreCompleto: "Ana Paz",
      localidad: "Capital",
      provincia: "Prov",
      condicionIva: "Responsable Inscripto",
      montoMaximoCtaCte: 500000,
      listaPrecioId: 9,
      diasPlazoPago: 30,
    });
  });

  it("sin cuenta corriente guarda el plazo como null aunque llegue", async () => {
    await crearCliente(como(), 7, datos({ ActivarCtaCte: false }));
    expect(db.persona_Cliente.create.mock.calls[0][0].data.DiasPlazoPago).toBeNull();
  });

  it("valida la lista de precios con el mismo db y el tenant", async () => {
    await crearCliente(como(), 7, datos({ ListaPrecioId: 9 }));
    expect(db.listaPrecio.count).toHaveBeenCalledWith({
      where: { Id: { in: [9n] }, TenantId: 7n },
    });
  });

  it("lista de precios de otro comercio: 400 de pertenencia y no escribe", async () => {
    db.listaPrecio.count.mockResolvedValue(0);
    const error = await crearCliente(como(), 7, datos({ ListaPrecioId: 9 })).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(db.persona.create).not.toHaveBeenCalled();
  });

  it.each([
    ["plazo sin cuenta corriente", { ActivarCtaCte: false, DiasPlazoPago: 30 }, "PLAZO_SIN_CTA_CTE", MENSAJE_PLAZO_SIN_CTA_CTE],
    ["plazo en el Consumidor Final", { Nombre: "Consumidor", Apellido: "Final", ActivarCtaCte: true, DiasPlazoPago: 30 }, "PLAZO_CONSUMIDOR_FINAL", MENSAJE_PLAZO_CONSUMIDOR_FINAL],
    ["localidad no numérica", { LocalidadId: "abc" }, "LOCALIDAD_INVALIDA", "Localidad inválida"],
    ["condición IVA no numérica", { CondicionIvaId: "x" }, "CONDICION_IVA_INVALIDA", "Condición IVA inválida"],
  ] as const)("rechaza %s", async (_n, extra, codigo, mensaje) => {
    const error = await crearCliente(como(), 7, datos(extra as Partial<CreateClienteInput>)).catch((e) => e);
    expect(error).toBeInstanceOf(ClienteInvalidoError);
    expect(error.codigo).toBe(codigo);
    expect(error.message).toBe(mensaje);
    expect(error.status).toBe(400);
    expect(db.persona.create).not.toHaveBeenCalled();
  });

  it("rechaza una localidad inexistente o eliminada", async () => {
    db.localidad.findFirst.mockResolvedValue(null);
    await expect(crearCliente(como(), 7, datos())).rejects.toMatchObject({
      codigo: "LOCALIDAD_NO_VALIDA",
      message: "Localidad no válida",
    });
  });

  it("rechaza una condición IVA inexistente o eliminada", async () => {
    db.condicionIva.findFirst.mockResolvedValue(null);
    await expect(crearCliente(como(), 7, datos())).rejects.toMatchObject({
      codigo: "CONDICION_IVA_NO_VALIDA",
      message: "Condición IVA no válida",
    });
  });

  it("rechaza un mail ya usado por otro cliente del mismo comercio (normalizado)", async () => {
    db.persona.findFirst.mockResolvedValue({ Id: 1n });
    await expect(crearCliente(como(), 7, datos())).rejects.toMatchObject({
      codigo: "MAIL_DUPLICADO",
      message: "El correo ya está registrado",
    });
    expect(db.persona.findFirst).toHaveBeenCalledWith({
      where: { Mail: "ana@test.com", TenantId: 7, EstaEliminado: false },
    });
    expect(db.persona.create).not.toHaveBeenCalled();
  });

  it("con el cliente de Prisma valida afuera y escribe dentro de su transacción", async () => {
    const tx = crearDb();
    const prismaSim = Object.assign(crearDb(), {
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    });
    await crearCliente(prismaSim as unknown as DbCliente, 7, datos());
    expect(prismaSim.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaSim.persona.create).not.toHaveBeenCalled();
    expect(tx.persona.create).toHaveBeenCalledTimes(1);
    expect(tx.persona_Cliente.create).toHaveBeenCalledTimes(1);
  });

  it("con una transacción escribe directo, sin abrir otra", async () => {
    await crearCliente(como(), 7, datos());
    expect(db.persona.create).toHaveBeenCalledTimes(1);
  });
});
