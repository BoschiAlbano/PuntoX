/**
 * Foto de los datos de impresión (SPEC-COMP-001): armado (§5.2, §5.3), notas
 * (R4), Consumidor Final (R5), multi-tenant (R7), guardado y lectura con
 * fallback.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  armarDatosImpresion,
  cargarFacturaYCliente,
  datosImpresionDeComprobante,
  datosImpresionDeComprobanteONulo,
  datosImpresionSchema,
  leyendaDesdeFactura,
  tomarFotoComprobante,
  type DatosImpresion,
} from "./datosImpresion";
import { LEYENDA_FACTURA_A_MONOTRIBUTO } from "@/lib/constants/afip";
import type { TransactionClient } from "@/lib/services/comprobantes";

vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findFirst: vi.fn(), update: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    sucursal: { findFirst: vi.fn() },
  },
}));

const TENANT = 7n;
const COMPROBANTE = 100n;

// Tipos locales de comprobante
const FACTURA_A = 1;
const FACTURA_B = 2;
const NOTA_CREDITO = 6;
const NOTA_DEBITO = 10;

interface ClienteFalso {
  condicion?: string | null;
  nombre?: string;
  apellido?: string;
  dni?: string | null;
  direccion?: string;
}

/** Ficha de cliente como la devuelve Prisma (`Persona_Cliente`). */
const cliente = ({
  condicion = "Responsable Inscripto",
  nombre = "Juan",
  apellido = "Pérez",
  dni = "20123456786",
  direccion = "Calle 123",
}: ClienteFalso = {}) => ({
  Persona_Cliente: {
    CondicionIva: condicion ? { Descripcion: condicion } : null,
    Persona: {
      Nombre: nombre,
      Apellido: apellido,
      Dni: dni,
      Direccion: direccion,
    },
  },
});

/** Un comprobante sin notas y sin ficha de cliente, para ir completando. */
const baseComprobante = (extra: Record<string, unknown> = {}) => ({
  SucursalId: null,
  TipoComprobante: FACTURA_B,
  Comprobante_Factura: null,
  Comprobante_Presupuesto: null,
  Comprobante_Remito: null,
  Comprobante_CuentaCorriente: null,
  Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
  Comprobante_NotaDebito: null,
  ...extra,
});

const configuracionBase = (extra: Record<string, unknown> = {}) => ({
  RazonSocial: "Kiosco SRL",
  NombreFantasia: "El Kiosco",
  Cuit: "30712345678",
  Direccion: "Av. Siempre Viva 742",
  Telefono: "1155550000",
  IngresosBrutos: "901-123456-7",
  InicioActividades: new Date("2020-03-15T00:00:00.000Z"),
  ObservacionEnPieFactura: "Gracias por su compra",
  CondicionIva: { Descripcion: "IVA Responsable Inscripto" },
  ...extra,
});

/** Cliente de base de datos falso con las tres tablas que lee el módulo. */
function dbFalso({
  comprobante = baseComprobante() as unknown,
  configuracion = configuracionBase() as unknown,
  sucursal = null as unknown,
} = {}) {
  const db = {
    comprobante: {
      findFirst: vi.fn().mockResolvedValue(comprobante),
      update: vi.fn().mockResolvedValue({}),
    },
    configuracion: { findFirst: vi.fn().mockResolvedValue(configuracion) },
    sucursal: { findFirst: vi.fn().mockResolvedValue(sucursal) },
  };
  return { db, tx: db as unknown as TransactionClient };
}

describe("armarDatosImpresion", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("emisor y pie (§5.2)", () => {
    it("arma el emisor completo desde la Configuración", async () => {
      const { tx } = dbFalso();
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.version).toBe(1);
      expect(datos.emisor).toEqual({
        razonSocial: "Kiosco SRL",
        nombreFantasia: "El Kiosco",
        cuit: "30712345678",
        condicionIva: "IVA Responsable Inscripto",
        ingresosBrutos: "901-123456-7",
        inicioActividades: "2020-03-15",
        domicilio: "Av. Siempre Viva 742",
        telefono: "1155550000",
      });
      expect(Number.isNaN(Date.parse(datos.tomadaEn))).toBe(false);
    });

    it("el pie sale de ObservacionEnPieFactura", async () => {
      const { tx } = dbFalso();
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.pie).toBe("Gracias por su compra");
    });

    it("los textos vacíos o en blanco quedan en null", async () => {
      const { tx } = dbFalso({
        configuracion: configuracionBase({
          NombreFantasia: "",
          IngresosBrutos: "   ",
          Telefono: "",
          ObservacionEnPieFactura: "  ",
          InicioActividades: null,
          CondicionIva: null,
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.emisor.nombreFantasia).toBeNull();
      expect(datos.emisor.ingresosBrutos).toBeNull();
      expect(datos.emisor.telefono).toBeNull();
      expect(datos.emisor.inicioActividades).toBeNull();
      expect(datos.emisor.condicionIva).toBeNull();
      expect(datos.pie).toBeNull();
    });

    it("un campo nulo en la base también queda en null", async () => {
      const { tx } = dbFalso({
        configuracion: configuracionBase({
          NombreFantasia: null,
          IngresosBrutos: null,
          Telefono: null,
          ObservacionEnPieFactura: null,
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.emisor.nombreFantasia).toBeNull();
      expect(datos.emisor.ingresosBrutos).toBeNull();
      expect(datos.emisor.telefono).toBeNull();
      expect(datos.pie).toBeNull();
    });

    it("sin configuración del comercio lanza un error", async () => {
      const { tx } = dbFalso({ configuracion: null });
      await expect(armarDatosImpresion(tx, COMPROBANTE, TENANT)).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it("la foto que arma cumple el esquema de validación", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          SucursalId: 3n,
          Comprobante_Factura: cliente(),
        }),
        sucursal: { Nombre: "Centro", Direccion: "San Martín 1", DomicilioFiscal: null },
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datosImpresionSchema.safeParse(datos).success).toBe(true);
    });
  });

  describe("sucursal (§5.2)", () => {
    it("con SucursalId trae nombre, dirección y domicilio fiscal", async () => {
      const { tx, db } = dbFalso({
        comprobante: baseComprobante({ SucursalId: 3n }),
        sucursal: {
          Nombre: "Centro",
          Direccion: "San Martín 1",
          DomicilioFiscal: "Rivadavia 500",
        },
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.sucursal).toEqual({
        nombre: "Centro",
        direccion: "San Martín 1",
        domicilioFiscal: "Rivadavia 500",
      });
      expect(db.sucursal.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { Id: 3n, TenantId: TENANT } }),
      );
    });

    it("los textos vacíos de la sucursal quedan en null", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({ SucursalId: 3n }),
        sucursal: { Nombre: "Centro", Direccion: "", DomicilioFiscal: " " },
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.sucursal).toEqual({
        nombre: "Centro",
        direccion: null,
        domicilioFiscal: null,
      });
    });

    it("sin SucursalId la sucursal es null y no se consulta", async () => {
      const { tx, db } = dbFalso({ comprobante: baseComprobante({ SucursalId: null }) });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.sucursal).toBeNull();
      expect(db.sucursal.findFirst).not.toHaveBeenCalled();
    });

    it("si la sucursal no existe para el comercio queda en null", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({ SucursalId: 3n }),
        sucursal: null,
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.sucursal).toBeNull();
    });
  });

  describe("receptor (§5.2, §5.3)", () => {
    const receptorDe = async (c: ClienteFalso) => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({ Comprobante_Factura: cliente(c) }),
      });
      return (await armarDatosImpresion(tx, COMPROBANTE, TENANT)).receptor;
    };

    it("cliente con CUIT: documento normalizado (sin guiones) y tipo CUIT", async () => {
      const receptor = await receptorDe({ dni: "20-12345678-6" });
      expect(receptor).toEqual({
        nombre: "Juan",
        apellido: "Pérez",
        documento: "20123456786",
        tipoDocumento: "CUIT",
        condicionIva: "Responsable Inscripto",
        domicilio: "Calle 123",
      });
    });

    it("cliente con DNI de 8 dígitos: tipo DNI", async () => {
      const receptor = await receptorDe({ dni: "12.345.678" });
      expect(receptor?.documento).toBe("12345678");
      expect(receptor?.tipoDocumento).toBe("DNI");
    });

    it("cliente con DNI de 7 dígitos: tipo DNI", async () => {
      const receptor = await receptorDe({ dni: "1234567" });
      expect(receptor?.documento).toBe("1234567");
      expect(receptor?.tipoDocumento).toBe("DNI");
    });

    it("documento de otro largo: se guarda pero sin tipo", async () => {
      const receptor = await receptorDe({ dni: "123456789" });
      expect(receptor?.documento).toBe("123456789");
      expect(receptor?.tipoDocumento).toBeNull();
    });

    it("cliente sin documento: documento y tipo en null", async () => {
      const receptor = await receptorDe({ nombre: "Ana", apellido: "Gómez", dni: null });
      expect(receptor).toMatchObject({
        nombre: "Ana",
        apellido: "Gómez",
        documento: null,
        tipoDocumento: null,
      });
    });

    it("domicilio 'Sin dirección' (en cualquier capitalización) queda en null", async () => {
      expect((await receptorDe({ direccion: "Sin dirección" }))?.domicilio).toBeNull();
      expect((await receptorDe({ direccion: "SIN DIRECCIÓN" }))?.domicilio).toBeNull();
    });

    it("domicilio vacío queda en null", async () => {
      expect((await receptorDe({ direccion: "  " }))?.domicilio).toBeNull();
    });

    it("cliente sin condición IVA cargada: condicionIva en null", async () => {
      const receptor = await receptorDe({ condicion: null });
      expect(receptor?.condicionIva).toBeNull();
    });

    it("comprobante sin ficha de cliente: receptor null", async () => {
      const { tx } = dbFalso({ comprobante: baseComprobante() });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.receptor).toBeNull();
    });
  });

  describe("R5 — Consumidor Final", () => {
    const receptorDe = async (c: ClienteFalso) => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({ Comprobante_Factura: cliente(c) }),
      });
      return (await armarDatosImpresion(tx, COMPROBANTE, TENANT)).receptor;
    };

    it("genérico sin documento: receptor null", async () => {
      const receptor = await receptorDe({
        nombre: "Consumidor",
        apellido: "Final",
        dni: null,
        condicion: "Consumidor Final",
        direccion: "Sin dirección",
      });
      expect(receptor).toBeNull();
    });

    it("genérico con documento en blanco: receptor null", async () => {
      const receptor = await receptorDe({
        nombre: "Consumidor",
        apellido: "Final",
        dni: " ",
      });
      expect(receptor).toBeNull();
    });

    it("genérico con documento: va como receptor normal", async () => {
      const receptor = await receptorDe({
        nombre: "Consumidor",
        apellido: "Final",
        dni: "30111222",
        condicion: "Consumidor Final",
      });
      expect(receptor).toMatchObject({
        nombre: "Consumidor",
        apellido: "Final",
        documento: "30111222",
        tipoDocumento: "DNI",
        condicionIva: "Consumidor Final",
      });
    });

    it("un cliente real sin documento NO se trata como Consumidor Final", async () => {
      const receptor = await receptorDe({ nombre: "María", apellido: "Final", dni: null });
      expect(receptor).not.toBeNull();
    });
  });

  describe("cliente de cada tipo de comprobante (P5)", () => {
    const casos: Array<[string, string]> = [
      ["presupuesto", "Comprobante_Presupuesto"],
      ["remito", "Comprobante_Remito"],
      ["cuenta corriente", "Comprobante_CuentaCorriente"],
      ["factura", "Comprobante_Factura"],
    ];

    it.each(casos)("el cliente de un %s aparece como receptor", async (_nombre, relacion) => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          [relacion]: cliente({ nombre: "Lucía", apellido: "Torres", dni: "27111222" }),
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.receptor).toMatchObject({
        nombre: "Lucía",
        apellido: "Torres",
        documento: "27111222",
      });
    });
  });

  describe("R4 — notas de crédito y débito", () => {
    const facturaA = (condicion: string) => ({
      TipoComprobante: FACTURA_A,
      Comprobante_Factura: cliente({ condicion, nombre: "Pedro", apellido: "Ruiz" }),
      Comprobante_Presupuesto: null,
      Comprobante_Remito: null,
      Comprobante_CuentaCorriente: null,
    });

    it("NC: receptor y leyenda salen de la Factura A que corrige", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: NOTA_CREDITO,
          Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
            Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante:
              facturaA("Monotributista"),
          },
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.leyendaFiscal).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
      expect(datos.receptor).toMatchObject({ nombre: "Pedro", apellido: "Ruiz" });
    });

    it("ND: receptor y leyenda salen de la Factura A asociada", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: NOTA_DEBITO,
          Comprobante_NotaDebito: { FacturaAsociada: facturaA("Monotributista") },
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.leyendaFiscal).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
      expect(datos.receptor).toMatchObject({ nombre: "Pedro", apellido: "Ruiz" });
    });

    it("NC de una Factura B: sin leyenda", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: NOTA_CREDITO,
          Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
            Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
              ...facturaA("Monotributista"),
              TipoComprobante: FACTURA_B,
            },
          },
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.leyendaFiscal).toBeNull();
      expect(datos.receptor).not.toBeNull();
    });

    it("ND de una Factura B: sin leyenda", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: NOTA_DEBITO,
          Comprobante_NotaDebito: {
            FacturaAsociada: { ...facturaA("Monotributista"), TipoComprobante: FACTURA_B },
          },
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.leyendaFiscal).toBeNull();
    });

    it("Devolución: el receptor sale del presupuesto o remito que corrige, sin leyenda fiscal", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: 11,
          Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
            Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
              TipoComprobante: 4,
              Comprobante_Factura: null,
              Comprobante_Presupuesto: cliente({ nombre: "Marta", apellido: "Gómez" }),
              Comprobante_Remito: null,
              Comprobante_CuentaCorriente: null,
            },
          },
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(datos.receptor).toMatchObject({ nombre: "Marta", apellido: "Gómez" });
      expect(datos.leyendaFiscal).toBeNull();
    });

    it("una nota sin factura asociada cargada queda sin receptor", async () => {
      // La nota no tiene ficha de cliente propia
      const sinFactura = dbFalso({
        comprobante: baseComprobante({ TipoComprobante: NOTA_CREDITO }),
      });
      expect((await armarDatosImpresion(sinFactura.tx, COMPROBANTE, TENANT)).receptor).toBeNull();
    });
  });

  describe("leyenda fiscal", () => {
    it("Factura A a un monotributista lleva la leyenda de la Ley 27.618", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: FACTURA_A,
          Comprobante_Factura: cliente({ condicion: "Monotributista" }),
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.leyendaFiscal).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
    });

    it("Factura A a un Responsable Inscripto no lleva leyenda", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: FACTURA_A,
          Comprobante_Factura: cliente({ condicion: "Responsable Inscripto" }),
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.leyendaFiscal).toBeNull();
    });

    it("Factura B a un monotributista no lleva leyenda", async () => {
      const { tx } = dbFalso({
        comprobante: baseComprobante({
          TipoComprobante: FACTURA_B,
          Comprobante_Factura: cliente({ condicion: "Monotributista" }),
        }),
      });
      const datos = await armarDatosImpresion(tx, COMPROBANTE, TENANT);
      expect(datos.leyendaFiscal).toBeNull();
    });

    it("leyendaDesdeFactura sin cliente no lleva leyenda", () => {
      expect(leyendaDesdeFactura({ tipoComprobante: FACTURA_A, cliente: null })).toBeNull();
    });
  });

  describe("R7 — multi-tenant", () => {
    it("todas las consultas filtran por el TenantId recibido", async () => {
      const { tx, db } = dbFalso({
        comprobante: baseComprobante({ SucursalId: 3n }),
        sucursal: { Nombre: "Centro", Direccion: null, DomicilioFiscal: null },
      });
      await armarDatosImpresion(tx, COMPROBANTE, TENANT);

      expect(db.comprobante.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { Id: COMPROBANTE, TenantId: TENANT } }),
      );
      expect(db.configuracion.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { TenantId: TENANT, EstaEliminado: false } }),
      );
      expect(db.sucursal.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { Id: 3n, TenantId: TENANT } }),
      );
    });

    it("comprobante de otro comercio o inexistente: error 'no encontrado'", async () => {
      const { tx, db } = dbFalso({ comprobante: null });

      await expect(armarDatosImpresion(tx, COMPROBANTE, TENANT)).rejects.toMatchObject({
        statusCode: 404,
        message: expect.stringMatching(/no encontrado/i),
      });
      // No sigue leyendo datos si el comprobante no es del comercio
      expect(db.configuracion.findFirst).not.toHaveBeenCalled();
      expect(db.sucursal.findFirst).not.toHaveBeenCalled();
    });
  });
});

describe("cargarFacturaYCliente", () => {
  it("devuelve null si el comprobante no existe para ese comercio", async () => {
    const { tx, db } = dbFalso({ comprobante: null });
    expect(await cargarFacturaYCliente(tx, COMPROBANTE, TENANT)).toBeNull();
    expect(db.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: COMPROBANTE, TenantId: TENANT } }),
    );
  });

  it("devuelve sucursal, tipo y cliente del comprobante", async () => {
    const { tx } = dbFalso({
      comprobante: baseComprobante({
        SucursalId: 5n,
        TipoComprobante: FACTURA_A,
        Comprobante_Factura: cliente({ condicion: "Monotributista" }),
      }),
    });
    const resultado = await cargarFacturaYCliente(tx, COMPROBANTE, TENANT);
    expect(resultado?.sucursalId).toBe(5n);
    expect(resultado?.tipoComprobante).toBe(FACTURA_A);
    expect(resultado?.cliente?.CondicionIva?.Descripcion).toBe("Monotributista");
  });

  it("una NC devuelve el tipo de la factura, no el propio de la nota", async () => {
    const { tx } = dbFalso({
      comprobante: baseComprobante({
        TipoComprobante: NOTA_CREDITO,
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            TipoComprobante: FACTURA_A,
            Comprobante_Factura: cliente(),
          },
        },
      }),
    });
    const resultado = await cargarFacturaYCliente(tx, COMPROBANTE, TENANT);
    expect(resultado?.tipoComprobante).toBe(FACTURA_A);
  });
});

describe("tomarFotoComprobante", () => {
  beforeEach(() => vi.clearAllMocks());

  it("guarda en DatosImpresion lo que arma y lo devuelve", async () => {
    const { tx, db } = dbFalso({
      comprobante: baseComprobante({ Comprobante_Factura: cliente() }),
    });
    const datos = await tomarFotoComprobante(tx, COMPROBANTE, TENANT);

    expect(datos.version).toBe(1);
    expect(datos.emisor.razonSocial).toBe("Kiosco SRL");
    expect(db.comprobante.update).toHaveBeenCalledTimes(1);
    expect(db.comprobante.update).toHaveBeenCalledWith({
      where: { Id: COMPROBANTE, TenantId: TENANT },
      data: { DatosImpresion: datos },
    });
  });

  it("si el comprobante no es del comercio lanza y no guarda nada", async () => {
    const { tx, db } = dbFalso({ comprobante: null });
    await expect(tomarFotoComprobante(tx, COMPROBANTE, TENANT)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(db.comprobante.update).not.toHaveBeenCalled();
  });
});

describe("datosImpresionDeComprobante", () => {
  const foto: DatosImpresion = {
    version: 1,
    tomadaEn: "2026-01-10T12:00:00.000Z",
    emisor: {
      razonSocial: "Comercio de la foto",
      nombreFantasia: null,
      cuit: "30712345678",
      condicionIva: "IVA Responsable Inscripto",
      ingresosBrutos: null,
      inicioActividades: "2020-03-15",
      domicilio: "Calle Vieja 1",
      telefono: null,
    },
    sucursal: null,
    receptor: null,
    leyendaFiscal: null,
    pie: "Pie de la emisión",
  };

  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  it("foto válida: origen EMISION, sin volver a armar los datos", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      DatosImpresion: foto,
    } as never);

    const datos = await datosImpresionDeComprobante(COMPROBANTE, TENANT);

    expect(datos).toEqual({ ...foto, origen: "EMISION" });
    expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
    expect(prisma.comprobante.findFirst).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("filtra por el TenantId recibido", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      DatosImpresion: foto,
    } as never);
    await datosImpresionDeComprobante(COMPROBANTE, TENANT);
    expect(prisma.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: COMPROBANTE, TenantId: TENANT } }),
    );
  });

  it("comprobante inexistente o de otro comercio: error 'no encontrado'", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    await expect(datosImpresionDeComprobante(COMPROBANTE, TENANT)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  describe("sin foto o con foto rota: usa los datos actuales", () => {
    /** La primera consulta lee la foto; la segunda arma los datos actuales. */
    const sinFotoValida = (guardada: unknown) => {
      vi.mocked(prisma.comprobante.findFirst)
        .mockResolvedValueOnce({ DatosImpresion: guardada } as never)
        .mockResolvedValueOnce(baseComprobante({ Comprobante_Factura: cliente() }) as never);
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
        configuracionBase({ RazonSocial: "Comercio actual" }) as never,
      );
    };

    it("foto null: origen ACTUAL sin registrar error", async () => {
      sinFotoValida(null);
      const datos = await datosImpresionDeComprobante(COMPROBANTE, TENANT);

      expect(datos.origen).toBe("ACTUAL");
      expect(datos.emisor.razonSocial).toBe("Comercio actual");
      expect(datos.receptor).toMatchObject({ nombre: "Juan" });
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("foto inválida: origen ACTUAL, console.error y no lanza", async () => {
      sinFotoValida({ cualquier: "cosa" });
      const datos = await datosImpresionDeComprobante(COMPROBANTE, TENANT);

      expect(datos.origen).toBe("ACTUAL");
      expect(datos.emisor.razonSocial).toBe("Comercio actual");
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("foto con campos de tipo incorrecto: origen ACTUAL y console.error", async () => {
      sinFotoValida({ ...foto, emisor: { ...foto.emisor, cuit: 30712345678 } });
      const datos = await datosImpresionDeComprobante(COMPROBANTE, TENANT);

      expect(datos.origen).toBe("ACTUAL");
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("foto con version 2: origen ACTUAL, console.error y no lanza", async () => {
      sinFotoValida({ ...foto, version: 2 });
      const datos = await datosImpresionDeComprobante(COMPROBANTE, TENANT);

      expect(datos.origen).toBe("ACTUAL");
      expect(datos.version).toBe(1);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe("datosImpresionDeComprobanteONulo (Tarea 5: la API nunca se rompe por esto)", () => {
  const fotoGuardada: DatosImpresion = {
    version: 1,
    tomadaEn: "2026-01-10T12:00:00.000Z",
    emisor: {
      razonSocial: "Comercio de la foto",
      nombreFantasia: null,
      cuit: "30712345678",
      condicionIva: "IVA Responsable Inscripto",
      ingresosBrutos: null,
      inicioActividades: "2020-03-15",
      domicilio: "Calle Vieja 1",
      telefono: null,
    },
    sucursal: null,
    receptor: null,
    leyendaFiscal: null,
    pie: "Pie de la emisión",
  };

  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  it("con foto guardada devuelve lo mismo que datosImpresionDeComprobante", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      DatosImpresion: fotoGuardada,
    } as never);

    const normal = await datosImpresionDeComprobante(COMPROBANTE, TENANT);
    const onulo = await datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT);

    expect(onulo).toEqual(normal);
    expect(onulo).toEqual({ ...fotoGuardada, origen: "EMISION" });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("sin foto devuelve los datos actuales (origen ACTUAL), igual que la función normal", async () => {
    vi.mocked(prisma.comprobante.findFirst)
      .mockResolvedValueOnce({ DatosImpresion: null } as never)
      .mockResolvedValueOnce(baseComprobante({ Comprobante_Factura: cliente() }) as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configuracionBase({ RazonSocial: "Comercio actual" }) as never,
    );

    const datos = await datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT);

    expect(datos).toMatchObject({
      origen: "ACTUAL",
      emisor: { razonSocial: "Comercio actual" },
      receptor: { nombre: "Juan" },
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("pasa el TenantId recibido a la consulta (R7)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      DatosImpresion: fotoGuardada,
    } as never);

    await datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT);

    expect(prisma.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: COMPROBANTE, TenantId: TENANT } }),
    );
  });

  it("comprobante inexistente o de otro comercio: null, no lanza y registra el Id", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

    await expect(datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT)).resolves.toBeNull();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain(String(COMPROBANTE));
  });

  it("comercio sin Configuración: null, no lanza y registra el Id", async () => {
    vi.mocked(prisma.comprobante.findFirst)
      .mockResolvedValueOnce({ DatosImpresion: null } as never)
      .mockResolvedValueOnce(baseComprobante({ Comprobante_Factura: cliente() }) as never);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);

    await expect(datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT)).resolves.toBeNull();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain(String(COMPROBANTE));
  });

  it("una falla inesperada de la base también da null y se registra", async () => {
    const falla = new Error("conexión perdida");
    vi.mocked(prisma.comprobante.findFirst).mockRejectedValue(falla);

    await expect(datosImpresionDeComprobanteONulo(COMPROBANTE, TENANT)).resolves.toBeNull();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain(String(COMPROBANTE));
    expect(errorSpy.mock.calls[0]).toContain(falla);
  });
});

describe("datosImpresionSchema", () => {
  it("rechaza una foto de otra versión", () => {
    expect(datosImpresionSchema.safeParse({ version: 2 }).success).toBe(false);
  });
});
