/**
 * Cliente del proveedor a partir de los datos de la tienda (SPEC-PROV-003, D8, D13, PD6, R2).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MENSAJE_PLAZO_SIN_CTA_CTE,
  type DbCliente,
} from "@/lib/clientes/crearCliente";
import {
  MENSAJE_MAIL_CLIENTE_REPETIDO,
  armarClienteDesdeTienda,
  crearClienteDesdeTienda,
  type ConfiguracionTienda,
} from "./clienteDesdeTienda";

vi.mock("@/DB/prisma", () => ({ default: {} }));

const configTienda = (extra: Partial<ConfiguracionTienda> = {}): ConfiguracionTienda => ({
  RazonSocial: " Almacén Don Pepe SRL ",
  Cuit: "30-71234567-1",
  Direccion: " San Martín 100 ",
  Telefono: "341555",
  Celular: null,
  Email: "Pepe@Almacen.com",
  LocalidadId: 11n,
  CondicionIvaId: 2n,
  ...extra,
});

describe("armarClienteDesdeTienda", () => {
  it("mapea la configuración de la tienda al cliente (razón social como Nombre, Apellido "-")", () => {
    expect(armarClienteDesdeTienda(configTienda())).toEqual({
      Nombre: "Almacén Don Pepe SRL",
      Apellido: "-",
      Dni: "30712345671",
      Direccion: "San Martín 100",
      Telefono: "341555",
      Mail: "pepe@almacen.com",
      LocalidadId: 11,
      CondicionIvaId: 2,
      ActivarCtaCte: false,
      TieneLimiteCompra: false,
      ListaPrecioId: null,
      MontoMaximoCtaCte: 0,
      DiasPlazoPago: null,
    });
  });

  it("corta la razón social a los 200 caracteres de Persona.Nombre", () => {
    const r = armarClienteDesdeTienda(configTienda({ RazonSocial: "x".repeat(250) }));
    expect(r.Nombre).toHaveLength(200);
  });

  it("el CUIT inválido o el placeholder no se guarda como documento", () => {
    expect(armarClienteDesdeTienda(configTienda({ Cuit: "00000000000" })).Dni).toBeNull();
    expect(armarClienteDesdeTienda(configTienda({ Cuit: "12" })).Dni).toBeNull();
  });

  it("usa el celular si no hay teléfono, y null si no hay ninguno", () => {
    expect(armarClienteDesdeTienda(configTienda({ Telefono: null, Celular: "11999" })).Telefono).toBe("11999");
    expect(armarClienteDesdeTienda(configTienda({ Telefono: null })).Telefono).toBeNull();
  });

  it("lo que completa el proveedor pisa lo faltante (D13)", () => {
    const r = armarClienteDesdeTienda(
      configTienda({ Email: null, LocalidadId: null, CondicionIvaId: null }),
      { mail: " Compras@Pepe.com ", localidadId: "21", condicionIvaId: 3 },
    );
    expect(r).toMatchObject({ Mail: "compras@pepe.com", LocalidadId: 21, CondicionIvaId: 3 });
  });

  it("aplica las condiciones: lista, cuenta corriente, límite y plazo", () => {
    const r = armarClienteDesdeTienda(configTienda(), {}, {
      listaPrecioId: 5,
      activarCtaCte: true,
      tieneLimiteCompra: true,
      montoMaximoCtaCte: 500000,
      diasPlazoPago: 30,
    });
    expect(r).toMatchObject({
      ListaPrecioId: "5",
      ActivarCtaCte: true,
      TieneLimiteCompra: true,
      MontoMaximoCtaCte: 500000,
      DiasPlazoPago: 30,
    });
  });

  it("400 con el detalle de lo que falta", () => {
    expect.assertions(3);
    try {
      armarClienteDesdeTienda(configTienda({ Email: null, LocalidadId: null, CondicionIvaId: null }));
    } catch (e) {
      const error = e as { statusCode: number; details: unknown; message: string };
      expect(error.statusCode).toBe(400);
      expect(error.details).toEqual({ faltan: ["mail", "localidadId", "condicionIvaId"] });
      expect(error.message).toMatch(/Completá el mail, la localidad y la condición IVA/);
    }
  });

  it("400 si el mail no es un mail", () => {
    expect(() => armarClienteDesdeTienda(configTienda({ Email: "nada" }))).toThrow("Email inválido");
  });
});

describe("crearClienteDesdeTienda", () => {
  function crearTx() {
    return {
      configuracion: { findFirst: vi.fn().mockResolvedValue(configTienda()) },
      persona: {
        create: vi.fn().mockResolvedValue({ Id: 50n }),
        findFirst: vi.fn().mockResolvedValue(null),
        findUnique: vi.fn().mockResolvedValue({
          Id: 50n,
          Nombre: "Almacén Don Pepe SRL",
          Apellido: "-",
          Persona_Cliente: { CondicionIvaId: 2n },
        }),
      },
      persona_Cliente: { create: vi.fn().mockResolvedValue({}) },
      localidad: { findFirst: vi.fn().mockResolvedValue({ Id: 11n }) },
      condicionIva: { findFirst: vi.fn().mockResolvedValue({ Id: 2n }) },
      listaPrecio: { count: vi.fn().mockResolvedValue(1) },
      marca: { count: vi.fn() },
      rubro: { count: vi.fn() },
      unidadMedida: { count: vi.fn() },
      articulo: { count: vi.fn() },
    };
  }
  let tx: ReturnType<typeof crearTx>;
  beforeEach(() => {
    tx = crearTx();
  });
  const crear = (extra: object = {}) =>
    crearClienteDesdeTienda(tx as unknown as DbCliente & { configuracion: never }, {
      proveedorTenantId: 7,
      tiendaTenantId: 3,
      ...extra,
    });

  it("lee la configuración de la tienda y crea el cliente en el tenant del PROVEEDOR (R2)", async () => {
    const r = await crear({ condiciones: { activarCtaCte: true, diasPlazoPago: 15, listaPrecioId: 4 } });
    expect(r.id).toBe(50);
    expect(tx.configuracion.findFirst.mock.calls[0][0].where).toEqual({
      TenantId: 3n,
      EstaEliminado: false,
      Tenant: { Tipo: "TIENDA", EstaEliminado: false },
    });
    expect(tx.configuracion.findFirst.mock.calls[0][0].orderBy).toEqual({ Id: "desc" });
    expect(tx.persona.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7,
      Nombre: "Almacén Don Pepe SRL",
      Dni: "30712345671",
      Mail: "pepe@almacen.com",
    });
    // La lista de precios se valida contra el proveedor
    expect(tx.listaPrecio.count).toHaveBeenCalledWith({ where: { Id: { in: [4n] }, TenantId: 7n } });
    expect(tx.persona_Cliente.create.mock.calls[0][0].data).toMatchObject({
      ActivarCtaCte: true,
      DiasPlazoPago: 15,
      ListaPrecioId: 4n,
    });
  });

  it("mail ya usado por otro cliente del proveedor: 409 con el texto de D13", async () => {
    tx.persona.findFirst.mockResolvedValue({ Id: 1n });
    const error = await crear().catch((e) => e);
    expect(error.statusCode).toBe(409);
    expect(error.message).toBe(MENSAJE_MAIL_CLIENTE_REPETIDO);
    expect(error.message).toBe("Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente");
    expect(tx.persona.create).not.toHaveBeenCalled();
  });

  it("plazo sin cuenta corriente: 400 con el texto de CTA-001", async () => {
    const error = await crear({ condiciones: { activarCtaCte: false, diasPlazoPago: 30 } }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe(MENSAJE_PLAZO_SIN_CTA_CTE);
  });

  it("lista de precios de otro comercio: 400", async () => {
    tx.listaPrecio.count.mockResolvedValue(0);
    const error = await crear({ condiciones: { listaPrecioId: 4 } }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(tx.persona.create).not.toHaveBeenCalled();
  });

  it("falta el mail y el proveedor no lo completó: 400 y no escribe", async () => {
    tx.configuracion.findFirst.mockResolvedValue(configTienda({ Email: null }));
    const error = await crear().catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.details).toEqual({ faltan: ["mail"] });
    expect(tx.persona.create).not.toHaveBeenCalled();
  });

  it("tienda inexistente o que no es tienda: 404", async () => {
    tx.configuracion.findFirst.mockResolvedValue(null);
    const error = await crear().catch((e) => e);
    expect(error.statusCode).toBe(404);
  });
});
