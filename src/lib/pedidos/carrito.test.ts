import { beforeEach, describe, expect, it, vi } from "vitest";

const { disponibleParaVenta, estadoDeClientes, perfilPublicoProveedor } = vi.hoisted(() => ({
  disponibleParaVenta: vi.fn(),
  estadoDeClientes: vi.fn(),
  perfilPublicoProveedor: vi.fn(),
}));
vi.mock("@/lib/stock/disponible", () => ({ disponibleParaVenta }));
vi.mock("@/lib/cuentaCorriente/movimientos", () => ({
  estadoDeClientes,
  hoyArgentina: () => "2026-12-16",
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ perfilPublicoProveedor }));

import {
  articulo,
  CLIENTE_BASE,
  crearDbFalsa,
  PERFIL_BASE,
  VINCULO_APROBADO,
} from "@/test/pedidosDb";
import {
  armarRenglones,
  contextoInterno,
  contextoTienda,
  evaluarPedido,
  evaluarRenglon,
  lanzarErrorDePedido,
  textoStockInsuficiente,
  validarCarrito,
  type EntradaRenglon,
} from "./carrito";

/** `disponible` por artículo; los que no están, no descuentan stock. */
function stock(disponibles: Record<number, number | null>) {
  disponibleParaVenta.mockImplementation(async () => {
    const mapa = new Map();
    for (const [id, disponible] of Object.entries(disponibles)) {
      mapa.set(Number(id), {
        articuloId: Number(id),
        stock: disponible ?? 0,
        reservado: 0,
        disponible,
        controlaStock: disponible !== null,
        permiteStockNegativo: false,
      });
    }
    return mapa;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  stock({ 10: 20 });
  estadoDeClientes.mockResolvedValue(new Map());
  perfilPublicoProveedor.mockResolvedValue({ nombreFantasia: "Distribuidora Norte", razonSocial: "DN SA" });
});

const entrada = (cambios: Partial<EntradaRenglon> = {}): EntradaRenglon => ({
  cantidad: 5,
  descripcion: "Coca-Cola",
  unidad: { nombre: "Caja", unidades: 6 },
  cantidadMinima: 1,
  multiploVenta: 1,
  mostrarStock: "EXACTO",
  permitePedirSinStock: false,
  disponible: 20,
  ...cambios,
});

describe("textoStockInsuficiente (D23)", () => {
  it("con stock exacto dice cuánto queda", () => {
    const base = { mostrarStock: "EXACTO" as const, descripcion: "Coca-Cola", nombreUnidad: "Caja" };
    expect(textoStockInsuficiente({ ...base, disponible: 0 })).toBe("Quedan 0 cajas de Coca-Cola");
    expect(textoStockInsuficiente({ ...base, disponible: 3.7 })).toBe("Quedan 3 cajas de Coca-Cola");
    expect(textoStockInsuficiente({ ...base, disponible: 1 })).toBe("Queda 1 caja de Coca-Cola");
    expect(textoStockInsuficiente({ ...base, disponible: -4 })).toBe("Quedan 0 cajas de Coca-Cola");
  });

  it("con rango no revela el número", () => {
    const texto = textoStockInsuficiente({
      mostrarStock: "RANGO",
      disponible: 3,
      descripcion: "Coca-Cola",
      nombreUnidad: "Caja",
    });
    expect(texto).toBe("No hay stock suficiente de Coca-Cola para esa cantidad");
    expect(texto).not.toMatch(/\d/);
  });
});

describe("evaluarRenglon", () => {
  it("un renglón que cumple todo se puede reservar completo", () => {
    expect(evaluarRenglon(entrada())).toEqual({ error: null, reservable: 5, aReponer: 0 });
  });

  it("mínimo: pide menos de lo que se vende", () => {
    const r = evaluarRenglon(entrada({ cantidad: 1, cantidadMinima: 2, multiploVenta: 2 }));
    expect(r.error).toEqual({ codigo: "MINIMO", texto: "El mínimo es de 2 cajas" });
  });

  it("múltiplo: mínimo 2 y múltiplo 2, pide 3 → 'Se vende de a 2 cajas'", () => {
    const r = evaluarRenglon(entrada({ cantidad: 3, cantidadMinima: 2, multiploVenta: 2 }));
    expect(r.error).toEqual({ codigo: "MULTIPLO", texto: "Se vende de a 2 cajas" });
    expect(evaluarRenglon(entrada({ cantidad: 4, cantidadMinima: 2, multiploVenta: 2 })).error).toBeNull();
  });

  it("cantidad no entera o menor a 1", () => {
    expect(evaluarRenglon(entrada({ cantidad: 0 })).error?.codigo).toBe("CANTIDAD_INVALIDA");
    expect(evaluarRenglon(entrada({ cantidad: 1.5 })).error?.codigo).toBe("CANTIDAD_INVALIDA");
  });

  it("sin stock suficiente es error con el texto de D23", () => {
    const r = evaluarRenglon(entrada({ cantidad: 5, disponible: 0 }));
    expect(r.error).toEqual({ codigo: "SIN_STOCK", texto: "Quedan 0 cajas de Coca-Cola" });
    expect(r.reservable).toBe(0);
  });

  it("pedir sin stock: reserva lo disponible y el resto queda a reponer", () => {
    const r = evaluarRenglon(entrada({ cantidad: 5, disponible: 3, permitePedirSinStock: true }));
    expect(r).toEqual({ error: null, reservable: 3, aReponer: 2 });
  });

  it("pedir sin stock con el disponible en negativo reserva 0", () => {
    const r = evaluarRenglon(entrada({ cantidad: 5, disponible: -2, permitePedirSinStock: true }));
    expect(r).toEqual({ error: null, reservable: 0, aReponer: 5 });
  });

  it("STOCK-11: artículo que no descuenta stock no reserva ni queda a reponer", () => {
    const r = evaluarRenglon(entrada({ cantidad: 50, disponible: null }));
    expect(r).toEqual({ error: null, reservable: 0, aReponer: 0 });
  });
});

describe("contextoTienda", () => {
  it("sin vínculo responde 404 y filtra por las dos puntas del vínculo", async () => {
    const db = crearDbFalsa({ vinculo: null });
    await expect(contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      TiendaTenantId: 3n,
    });
  });

  it.each(["PENDIENTE", "RECHAZADO", "BLOQUEADO", "CANCELADO"])(
    "con el vínculo %s no se puede pedir (409)",
    async (Estado) => {
      const db = crearDbFalsa({ vinculo: { ...VINCULO_APROBADO, Estado } });
      await expect(contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 })).rejects.toMatchObject({
        statusCode: 409,
      });
    },
  );

  it("un vínculo SUSPENDIDO deja pedir (va a revisión)", async () => {
    const db = crearDbFalsa({ vinculo: { ...VINCULO_APROBADO, Estado: "SUSPENDIDO" } });
    const c = await contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 });
    expect(c.vinculo?.estado).toBe("SUSPENDIDO");
  });

  it("un proveedor con la suscripción vencida o dado de baja no recibe pedidos", async () => {
    const vencido = crearDbFalsa({
      vinculo: {
        ...VINCULO_APROBADO,
        ProveedorTenant: { ...VINCULO_APROBADO.ProveedorTenant, EstaEliminado: true },
      },
    });
    await expect(contextoTienda(vencido, { tiendaTenantId: 3, proveedorId: 7 })).rejects.toMatchObject({
      statusCode: 409,
    });
    const bloqueado = crearDbFalsa({
      vinculo: {
        ...VINCULO_APROBADO,
        ProveedorTenant: { ...VINCULO_APROBADO.ProveedorTenant, FechaVencimiento: new Date("2020-01-01") },
      },
    });
    await expect(contextoTienda(bloqueado, { tiendaTenantId: 3, proveedorId: 7 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it("arma perfil, cliente, lista y nombre con el cliente y el perfil del proveedor de la sesión", async () => {
    const db = crearDbFalsa({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000.00", PermiteRetiro: true },
    });
    const c = await contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 });
    expect(c.proveedorNombre).toBe("Distribuidora Norte");
    expect(c.personaClienteId).toBe(9);
    expect(c.perfil).toMatchObject({ depositoId: 2, montoMinimo: 100000, permiteRetiro: true });
    expect(c.lista).toEqual({ Id: 1, Nombre: "General" });
    expect(db.perfilProveedor.findFirst.mock.calls[0][0].where).toEqual({ TenantId: 7n });
    expect(db.persona_Cliente.findFirst.mock.calls[0][0].where).toEqual({
      Id: 9n,
      Persona: { TenantId: 7n, EstaEliminado: false },
    });
  });

  it("sin lista de precios del proveedor responde 409", async () => {
    const db = crearDbFalsa({ listas: [], cliente: { ...CLIENTE_BASE, ListaPrecio: null } });
    await expect(contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe("contextoInterno", () => {
  it("el cliente sin vínculo queda sin tienda", async () => {
    const db = crearDbFalsa({ vinculo: null });
    const c = await contextoInterno(db, { proveedorTenantId: 7, clienteId: 9 });
    expect(c.vinculo).toBeNull();
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      PersonaClienteId: 9n,
      Estado: { in: ["APROBADO", "SUSPENDIDO"] },
    });
  });

  it("un cliente de otro proveedor responde 404", async () => {
    const db = crearDbFalsa({ vinculo: null, cliente: null });
    await expect(contextoInterno(db, { proveedorTenantId: 7, clienteId: 99 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("armarRenglones", () => {
  async function armar(
    escenario: Parameters<typeof crearDbFalsa>[0],
    renglones: Array<{ articuloId: number; cantidad: number }>,
    modo: "TIENDA" | "INTERNO" = "TIENDA",
  ) {
    const db = crearDbFalsa(escenario);
    const contexto = await contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 });
    const armados = await armarRenglones(db, { contexto, renglones, modo });
    return { db, armados };
  }

  it("el precio sale de la lista del cliente y el artículo se lee solo del proveedor", async () => {
    const { db, armados } = await armar({ precios: { 10: 10_500 } }, [{ articuloId: 10, cantidad: 5 }]);
    expect(armados[0]).toMatchObject({ precioUnitario: 10_500, subtotal: 52_500, error: null, reservable: 5 });
    expect(db.articulo.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, EstaEliminado: false });
    expect(db.precioLista.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, ListaPrecioId: 1n });
    expect(disponibleParaVenta.mock.calls[0][1]).toMatchObject({ tenantId: 7n, sucursalId: 2 });
  });

  it("la tienda y el pedido interno nunca miran la carga de un preventista (SPEC-CALLE-002 PQ1)", async () => {
    for (const modo of ["TIENDA", "INTERNO"] as const) {
      const findMany = vi.fn();
      const db = Object.assign(crearDbFalsa({}), { cargaPreventistaRenglon: { findMany } });
      const contexto = await contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 });
      const [r] = await armarRenglones(db, {
        contexto, modo, preventistaUsuarioId: 40, renglones: [{ articuloId: 10, cantidad: 5 }],
      });
      expect(r.enCarga).toBe(0);
      expect(findMany).not.toHaveBeenCalled();
    }
  });

  it("junta los renglones repetidos del mismo artículo", async () => {
    const { armados } = await armar({}, [
      { articuloId: 10, cantidad: 2 },
      { articuloId: 10, cantidad: 3 },
    ]);
    expect(armados).toHaveLength(1);
    expect(armados[0].cantidad).toBe(5);
  });

  it("un artículo que no existe, de otro comercio o no publicado ya no está disponible", async () => {
    const { armados } = await armar({ articulos: [articulo(10), articulo(11, { Publicacion: null })] }, [
      { articuloId: 10, cantidad: 1 },
      { articuloId: 11, cantidad: 1 },
      { articuloId: 99, cantidad: 1 },
    ]);
    expect(armados[0].error).toBeNull();
    expect(armados[1].error).toEqual({ codigo: "NO_DISPONIBLE", texto: "Artículo 11 ya no está disponible" });
    expect(armados[2].error?.codigo).toBe("NO_DISPONIBLE");
  });

  it("una publicación pausada o quitada no se pide desde la tienda", async () => {
    const { armados } = await armar(
      {
        articulos: [
          articulo(10, { Publicacion: { Visibilidad: "PAUSADA" } }),
          articulo(11, { Publicacion: { EstaEliminado: true } }),
        ],
      },
      [
        { articuloId: 10, cantidad: 1 },
        { articuloId: 11, cantidad: 1 },
      ],
    );
    expect(armados.map((r) => r.error?.codigo)).toEqual(["NO_DISPONIBLE", "NO_DISPONIBLE"]);
  });

  it("una publicación PUBLICA se pide igual que una SOLO_CLIENTES (SPEC-PROV-011 R4)", async () => {
    stock({ 10: 8, 11: 8 });
    const { armados } = await armar(
      { articulos: [articulo(10, { Publicacion: { Visibilidad: "PUBLICA" } }), articulo(11, { Publicacion: { Visibilidad: "SOLO_CLIENTES" } })] },
      [
        { articuloId: 10, cantidad: 1 },
        { articuloId: 11, cantidad: 1 },
      ],
    );
    expect(armados.map((r) => r.error)).toEqual([null, null]);
    expect(armados[0].publicado).toBe(true);
    expect(armados[0].precioUnitario).toBe(armados[1].precioUnitario);
  });

  it("sin precio en la lista no se puede pedir", async () => {
    const { armados } = await armar({ precios: {} }, [{ articuloId: 10, cantidad: 1 }]);
    expect(armados[0].error?.codigo).toBe("NO_DISPONIBLE");
  });

  it("el pedido interno usa artículos no publicados, con unidad 'Unidad' y sin mínimo", async () => {
    stock({ 12: 8 });
    const { armados } = await armar({ articulos: [articulo(12, { Publicacion: null })], precios: { 12: 500 } }, [
      { articuloId: 12, cantidad: 3 },
    ], "INTERNO");
    expect(armados[0]).toMatchObject({
      error: null,
      publicado: false,
      unidad: { nombre: "Unidad", unidades: 1 },
      precioUnitario: 500,
    });
  });

  it("el interno sin precio en la lista lo dice con el nombre de la lista", async () => {
    stock({ 12: 8 });
    const { armados } = await armar({ articulos: [articulo(12, { Publicacion: null })], precios: {} }, [
      { articuloId: 12, cantidad: 3 },
    ], "INTERNO");
    expect(armados[0].error).toEqual({
      codigo: "SIN_PRECIO",
      texto: "Artículo 12 no tiene precio en la lista General",
    });
  });

  it("el interno respeta el mínimo y múltiplo de los publicados y ve el stock exacto", async () => {
    stock({ 10: 3 });
    const { armados } = await armar(
      {
        articulos: [
          articulo(10, { Publicacion: { CantidadMinima: 2, MultiploVenta: 2, MostrarStock: "RANGO" } }),
        ],
      },
      [{ articuloId: 10, cantidad: 3 }],
      "INTERNO",
    );
    expect(armados[0].error?.texto).toBe("Se vende de a 2 cajas");
    const stockCorto = await armar(
      { articulos: [articulo(10, { Publicacion: { MostrarStock: "RANGO" } })] },
      [{ articuloId: 10, cantidad: 5 }],
      "INTERNO",
    );
    expect(stockCorto.armados[0].error?.texto).toBe("Quedan 3 cajas de Coca-Cola");
  });
});

describe("validarCarrito", () => {
  const params = { tiendaTenantId: 3, proveedorId: 7 };

  it("total con IVA, sin percepciones, y percepcionEstimada null (D22)", async () => {
    const db = crearDbFalsa({ precios: { 10: 10_500 } });
    const r = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 5 }] });
    expect(r.total).toBe(52_500);
    expect(r.percepcionEstimada).toBeNull();
    expect(r.renglones[0]).toMatchObject({
      articuloId: 10,
      precioUnitario: 10_500,
      subtotal: 52_500,
      disponible: 20,
      error: null,
    });
  });

  it("monto mínimo: faltan $12.400 de $100.000 y no se puede enviar", async () => {
    const db = crearDbFalsa({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" },
      precios: { 10: 8_760 },
    });
    const r = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 10 }] });
    expect(r.total).toBe(87_600);
    expect(r.montoMinimo).toBe(100_000);
    expect(r.faltante).toBe(12_400);
    expect(r.puedeEnviar).toBe(false);
    expect(r.motivoNoEnviar).toBe("Te faltan $12.400 para el mínimo de $100.000");
  });

  it("si llega al mínimo se puede enviar", async () => {
    const db = crearDbFalsa({
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" },
      precios: { 10: 10_000 },
    });
    const r = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 10 }] });
    expect(r).toMatchObject({ faltante: 0, puedeEnviar: true, motivoNoEnviar: null });
  });

  it("carrito vacío o con errores no se puede enviar", async () => {
    const db = crearDbFalsa();
    const vacio = await validarCarrito(db, { ...params, renglones: [] });
    expect(vacio.puedeEnviar).toBe(false);
    expect(vacio.motivoNoEnviar).toBe("Agregá artículos al carrito");

    stock({ 10: 2 });
    const conError = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 5 }] });
    expect(conError.renglones[0].error?.texto).toBe("Quedan 2 cajas de Coca-Cola");
    expect(conError.puedeEnviar).toBe(false);
    expect(conError.motivoNoEnviar).toBe("Revisá los artículos marcados");
    // el renglón con error no suma al total
    expect(conError.total).toBe(0);
  });

  it("con rango no devuelve el número del disponible (TIENDA-1)", async () => {
    const db = crearDbFalsa({ articulos: [articulo(10, { Publicacion: { MostrarStock: "RANGO" } })] });
    stock({ 10: 3 });
    const r = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 5 }] });
    expect(r.renglones[0].error?.texto).toBe("No hay stock suficiente de Coca-Cola para esa cantidad");
    expect(r.renglones[0].disponible).toBeNull();
    expect(JSON.stringify(r)).not.toContain('"disponible":3');
  });

  it("pide sin stock: marca lo que queda a reponer", async () => {
    const db = crearDbFalsa({ articulos: [articulo(10, { Publicacion: { PermitePedirSinStock: true } })] });
    stock({ 10: 3 });
    const r = await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 5 }] });
    expect(r.renglones[0]).toMatchObject({ error: null, aReponer: true, cantidadAReponer: 2 });
    expect(r.puedeEnviar).toBe(true);
  });

  it("lo que debe la tienda, rotulado 'Según {proveedor}' (D13)", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 2_000 }]]),
    );
    const r = await validarCarrito(crearDbFalsa(), { ...params, renglones: [{ articuloId: 10, cantidad: 1 }] });
    expect(r.deuda).toEqual({
      etiqueta: "Según Distribuidora Norte",
      saldo: 85_000,
      vencido: 85_000,
      diasAtraso: 12,
      aCuentaDePedidos: 2_000,
    });
    expect(estadoDeClientes.mock.calls[0].slice(1)).toEqual([7n, [9n], "2026-12-16"]);
  });

  it("condiciones de pago: cuenta corriente solo si está activa; contra entrega y anticipado según el proveedor", async () => {
    const base = await validarCarrito(crearDbFalsa(), { ...params, renglones: [] });
    expect(base.condicionesPago).toEqual(["CTA_CTE", "CONTRA_ENTREGA"]);

    const sinCtaCte = await validarCarrito(
      crearDbFalsa({
        cliente: { ...CLIENTE_BASE, ActivarCtaCte: false },
        perfil: { ...PERFIL_BASE, AceptaAnticipado: true, AceptaContraEntrega: false },
      }),
      { ...params, renglones: [] },
    );
    expect(sinCtaCte.condicionesPago).toEqual(["ANTICIPADO"]);

    const soloContraEntrega = await validarCarrito(
      crearDbFalsa({ cliente: { ...CLIENTE_BASE, ActivarCtaCte: false } }),
      { ...params, renglones: [] },
    );
    expect(soloContraEntrega.condicionesPago).toEqual(["CONTRA_ENTREGA"]);
  });

  it("retiro: solo se ofrece si el proveedor lo permite, con la dirección del depósito (D17)", async () => {
    const sin = await validarCarrito(crearDbFalsa(), { ...params, renglones: [] });
    expect(sin.ofreceRetiro).toBe(false);
    expect(sin.deposito).toBeNull();

    const db = crearDbFalsa({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } });
    const con = await validarCarrito(db, { ...params, renglones: [] });
    expect(con.ofreceRetiro).toBe(true);
    expect(con.deposito).toEqual({ id: 4, nombre: "Casa Central", direccion: "Calle 1" });
    expect(db.sucursal.findFirst.mock.calls[0][0].where).toEqual({ Id: 2n, TenantId: 7n });
  });

  it("con el vínculo bloqueado no valida (409) y sin vínculo, 404", async () => {
    const bloqueado = crearDbFalsa({ vinculo: { ...VINCULO_APROBADO, Estado: "BLOQUEADO" } });
    await expect(validarCarrito(bloqueado, { ...params, renglones: [] })).rejects.toMatchObject({
      statusCode: 409,
    });
    await expect(
      validarCarrito(crearDbFalsa({ vinculo: null }), { ...params, renglones: [] }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  describe("cambio de precio programado (SPEC-PREC-001 D11)", () => {
    const renglones = [{ articuloId: 10, cantidad: 1 }, { articuloId: 11, cantidad: 1 }];
    const conCambio = () => {
      const db = crearDbFalsa({ articulos: [articulo(10), articulo(11)], promociones: [{ Id: 5 }] });
      db.cambioPrecioDetalle.findMany.mockResolvedValue([
        { ArticuloId: 10n, PrecioNuevo: "10800.00", Cambio: { VigenteDesde: new Date("2027-01-04T00:00:00Z") } },
      ]);
      return db;
    };

    it("el renglón dice a cuánto pasa el precio de lista, aun con promoción (C11), en una consulta", async () => {
      const db = conCambio();
      const r = await validarCarrito(db, { ...params, renglones });
      expect(r.renglones.map((x) => x.cambioPrecio)).toEqual([
        { fecha: "2027-01-04", precio: 10_800, sube: true },
        null,
      ]);
      expect(r.renglones[0]).toMatchObject({ precioLista: 10_000, precioUnitario: 8_000 });
      expect(db.cambioPrecioDetalle.findMany).toHaveBeenCalledTimes(1);
      expect(db.cambioPrecioDetalle.findMany.mock.calls[0][0].where.OR).toEqual([
        {
          TenantId: 7n,
          ListaPrecioId: 1n,
          ArticuloId: { in: [10n, 11n] },
          Cambio: { TenantId: 7n, Estado: "PROGRAMADO" },
        },
      ]);
    });

    it("un artículo que ya no está disponible no lo muestra", async () => {
      const db = conCambio();
      db.articulo.findMany.mockResolvedValue([]);
      const r = await validarCarrito(db, { ...params, renglones });
      expect(r.renglones[0].cambioPrecio).toBeNull();
    });
  });

  it("no escribe nada", async () => {
    const db = crearDbFalsa();
    await validarCarrito(db, { ...params, renglones: [{ articuloId: 10, cantidad: 1 }] });
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.$executeRaw).not.toHaveBeenCalled();
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("validarCarrito: fecha de entrega (SPEC-PROV-007 D7, R6)", () => {
  const params = { tiendaTenantId: 3, proveedorId: 7, renglones: [{ articuloId: 10, cantidad: 5 }] };
  /** jueves 10/12/2026, 11 h y 19 h en Argentina. */
  const JUEVES_11H = new Date("2026-12-10T14:00:00.000Z");
  const JUEVES_19H = new Date("2026-12-10T22:00:00.000Z");
  const CENTRO = { Id: 7n, Nombre: "Centro", DiasReparto: [2, 5], LocalidadIds: [100n] };
  const SUR = { Id: 8n, Nombre: "Sur", DiasReparto: [1, 3], LocalidadIds: [200n] };
  const corte18 = { HorarioCorte: "18:00", DiasPreparacion: 1 };

  it("R6: un proveedor sin zonas no muestra fecha ni texto y el resto del carrito queda igual", async () => {
    const r = await validarCarrito(crearDbFalsa(), { ...params, ahora: JUEVES_11H });

    expect(r.entrega).toEqual({ fecha: null, tipo: "SIN_ZONAS", texto: null, zonaNombre: null });
    expect(r).toMatchObject({ total: 50_000, puedeEnviar: true, ofreceRetiro: false, sucursalEntregaId: 4 });
  });

  it("antes del corte: 'Si pedís antes de las 18 h, te llega el viernes 11/12'", async () => {
    const db = crearDbFalsa({ zonas: [CENTRO], reparto: corte18 });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(r.entrega).toEqual({
      fecha: "2026-12-11",
      tipo: "ZONA",
      texto: "Si pedís antes de las 18 h, te llega el viernes 11/12",
      zonaNombre: "Centro",
    });
  });

  it("después del corte: 'Te llega el martes 15/12'", async () => {
    const db = crearDbFalsa({ zonas: [CENTRO], reparto: corte18 });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_19H });

    expect(r.entrega).toMatchObject({ fecha: "2026-12-15", texto: "Te llega el martes 15/12" });
  });

  it("una fecha sin reparto corre el día", async () => {
    const db = crearDbFalsa({
      zonas: [CENTRO],
      reparto: corte18,
      fechasSinReparto: [new Date("2026-12-11T00:00:00.000Z")],
    });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(r.entrega.fecha).toBe("2026-12-15");
  });

  it("la localidad sale de la sucursal elegida si la tiene (D3)", async () => {
    const db = crearDbFalsa({
      zonas: [CENTRO, SUR],
      reparto: corte18,
      sucursal: { Id: 5n, Nombre: "Depósito", Direccion: null, LocalidadId: 200n },
    });

    const r = await validarCarrito(db, { ...params, sucursalEntregaId: 5, ahora: JUEVES_11H });

    // el cliente está en el Centro (100) pero la sucursal en el Sur (lunes y miércoles)
    expect(r.entrega).toMatchObject({ zonaNombre: "Sur", fecha: "2026-12-14" });
    // la sucursal se valida contra la tienda de la sesión
    expect(db.sucursal.findFirst.mock.calls[0][0].where).toEqual({
      Id: 5n,
      TenantId: 3n,
      EstaEliminado: false,
      EstaActiva: true,
    });
  });

  it("una sucursal sin localidad usa la del cliente en el proveedor (D3)", async () => {
    const db = crearDbFalsa({
      zonas: [CENTRO, SUR],
      reparto: corte18,
      sucursal: { Id: 5n, Nombre: "Depósito", Direccion: null, LocalidadId: null },
    });

    const r = await validarCarrito(db, { ...params, sucursalEntregaId: 5, ahora: JUEVES_11H });

    expect(r.entrega.zonaNombre).toBe("Centro");
  });

  it("una sucursal que no es de la tienda se rechaza (400)", async () => {
    const db = crearDbFalsa({ sucursal: null });

    await expect(validarCarrito(db, { ...params, sucursalEntregaId: 99 })).rejects.toMatchObject({
      statusCode: 400,
      message: "La sucursal de entrega no es válida",
    });
  });

  it("fuera de zona con días estimados: fecha aproximada", async () => {
    const db = crearDbFalsa({
      zonas: [CENTRO],
      reparto: { ...corte18, DiasEntregaFueraZona: 5 },
      localidadCliente: 300n,
    });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(r.entrega).toEqual({
      fecha: "2026-12-15",
      tipo: "FUERA_DE_ZONA",
      texto: "Fuera de las zonas de reparto: fecha aproximada, martes 15/12",
      zonaNombre: null,
    });
    // se puede enviar igual (Q3)
    expect(r.puedeEnviar).toBe(true);
  });

  it("fuera de zona sin días estimados: 'consultá con el proveedor'", async () => {
    const db = crearDbFalsa({ zonas: [CENTRO], reparto: corte18, localidadCliente: 300n });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(r.entrega).toMatchObject({
      fecha: null,
      tipo: "SIN_FECHA",
      texto: "Fuera de las zonas de reparto: consultá con el proveedor",
    });
    expect(r.puedeEnviar).toBe(true);
  });

  it("retiro: fecha de retiro con el nombre del depósito, aunque no haya zonas (D11)", async () => {
    const db = crearDbFalsa({
      perfil: { ...PERFIL_BASE, PermiteRetiro: true },
      reparto: corte18,
      sucursal: { Id: 2n, Nombre: "Casa Central", Direccion: "Calle 1" },
    });
    // lunes 14/12 a las 10 h
    const r = await validarCarrito(db, {
      ...params,
      formaEntrega: "RETIRO",
      ahora: new Date("2026-12-14T13:00:00.000Z"),
    });

    expect(r.entrega).toEqual({
      fecha: "2026-12-15",
      tipo: "RETIRO",
      texto: "Listo para retirar en Casa Central desde el martes 15/12",
      zonaNombre: null,
    });
  });

  it("sin forma de entrega se calcula como reparto", async () => {
    const db = crearDbFalsa({ zonas: [CENTRO], reparto: corte18, perfil: { ...PERFIL_BASE, PermiteRetiro: true } });

    const r = await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(r.entrega.tipo).toBe("ZONA");
  });

  it("solo lee: no escribe nada", async () => {
    const db = crearDbFalsa({ zonas: [CENTRO], reparto: corte18 });

    await validarCarrito(db, { ...params, ahora: JUEVES_11H });

    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

describe("evaluarPedido", () => {
  async function evaluar(
    escenario: Parameters<typeof crearDbFalsa>[0],
    datos: Partial<Parameters<typeof evaluarPedido>[1]> & {
      renglones?: Array<{ articuloId: number; cantidad: number }>;
      modo?: "TIENDA" | "INTERNO";
    } = {},
  ) {
    const db = crearDbFalsa(escenario);
    const contexto =
      datos.modo === "INTERNO"
        ? await contextoInterno(db, { proveedorTenantId: 7, clienteId: 9 })
        : await contextoTienda(db, { tiendaTenantId: 3, proveedorId: 7 });
    return evaluarPedido(db, {
      contexto,
      renglones: datos.renglones ?? [{ articuloId: 10, cantidad: 5 }],
      condicionPago: datos.condicionPago ?? "CTA_CTE",
      formaEntrega: datos.formaEntrega ?? "REPARTO",
      modo: datos.modo ?? "TIENDA",
    });
  }

  it("un pedido sano no tiene errores ni revisión", async () => {
    const e = await evaluar({});
    expect(e.errores).toEqual([]);
    expect(e.revision.motivo).toBeNull();
    expect(e.total).toBe(50_000);
  });

  it("R11: retiro sin PermiteRetiro", async () => {
    const e = await evaluar({}, { formaEntrega: "RETIRO" });
    expect(e.errores[0]).toMatchObject({
      codigo: "RETIRO_NO_DISPONIBLE",
      texto: "Este proveedor no ofrece retiro en el local",
    });
  });

  it("retiro con PermiteRetiro no tiene errores", async () => {
    const e = await evaluar({ perfil: { ...PERFIL_BASE, PermiteRetiro: true } }, { formaEntrega: "RETIRO" });
    expect(e.errores).toEqual([]);
  });

  it("cuenta corriente con la cuenta del cliente desactivada, y contra entrega sí", async () => {
    const escenario = { cliente: { ...CLIENTE_BASE, ActivarCtaCte: false } };
    const cta = await evaluar(escenario, { condicionPago: "CTA_CTE" });
    expect(cta.errores[0].codigo).toBe("CTA_CTE_NO_ACTIVA");
    const contraEntrega = await evaluar(escenario, { condicionPago: "CONTRA_ENTREGA" });
    expect(contraEntrega.errores).toEqual([]);
  });

  it("condición que el proveedor no acepta", async () => {
    const anticipado = await evaluar({}, { condicionPago: "ANTICIPADO" });
    expect(anticipado.errores[0].texto).toBe("Este proveedor no acepta pago anticipado");
    const contra = await evaluar(
      { perfil: { ...PERFIL_BASE, AceptaContraEntrega: false } },
      { condicionPago: "CONTRA_ENTREGA" },
    );
    expect(contra.errores[0].texto).toBe("Este proveedor no acepta pago contra entrega");
  });

  it("el interno no exige que el proveedor acepte la condición", async () => {
    const e = await evaluar({ vinculo: null }, { condicionPago: "ANTICIPADO", modo: "INTERNO" });
    expect(e.errores).toEqual([]);
  });

  it("monto mínimo: error con el mínimo y lo que falta", async () => {
    const e = await evaluar(
      { perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" }, precios: { 10: 8_760 } },
      { renglones: [{ articuloId: 10, cantidad: 10 }] },
    );
    expect(e.faltante).toBe(12_400);
    expect(e.errores).toEqual([
      {
        codigo: "MONTO_MINIMO_NO_ALCANZADO",
        texto: "Te faltan $12.400 para el mínimo de $100.000",
        detalles: { minimo: 100_000, faltante: 12_400, total: 87_600 },
      },
    ]);
  });

  it("el mínimo no cuenta percepciones: $99.000 no llega a $100.000 aunque se sumen $3.000", async () => {
    const e = await evaluar(
      { perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" }, precios: { 10: 9_900 } },
      { renglones: [{ articuloId: 10, cantidad: 10 }] },
    );
    expect(e.total).toBe(99_000);
    expect(e.errores[0].codigo).toBe("MONTO_MINIMO_NO_ALCANZADO");
  });

  it("con un renglón con error no suma el error del mínimo", async () => {
    stock({ 10: 0 });
    const e = await evaluar({ perfil: { ...PERFIL_BASE, MontoMinimoPedido: "100000" } });
    expect(e.errores.map((x) => x.codigo)).toEqual(["SIN_STOCK"]);
  });

  it("sin renglones: el pedido no tiene artículos", async () => {
    const e = await evaluar({}, { renglones: [] });
    expect(e.errores[0].codigo).toBe("SIN_RENGLONES");
  });

  it("precios del momento: el total sale del precio vigente, no de uno anterior", async () => {
    const antes = await evaluar({ precios: { 10: 10_000 } });
    const despues = await evaluar({ precios: { 10: 10_500 } });
    expect(antes.total).toBe(50_000);
    expect(despues.total).toBe(52_500);
  });

  it("calcula la revisión con la cuenta del cliente: deuda vencida", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 85_000, vencido: 85_000, diasAtraso: 12, enEspera: 0 }]]),
    );
    const e = await evaluar({});
    expect(e.revision.motivo).toBe("DEUDA_VENCIDA");
    expect(e.revision.detalle).toBe("Debe $85.000 vencidos hace 12 días");
  });

  it("supera el crédito con un pedido en curso a cuenta corriente", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 420_000, vencido: 0, diasAtraso: 0, enEspera: 0 }]]),
    );
    const escenario = {
      cliente: { ...CLIENTE_BASE, TieneLimiteCompra: true, MontoMaximoCtaCte: "500000" },
      enCurso: 50_000,
      precios: { 10: 12_000 },
    };
    const aCuenta = await evaluar(escenario);
    expect(aCuenta.revision.motivo).toBe("SUPERA_CREDITO");
    const contraEntrega = await evaluar(escenario, { condicionPago: "CONTRA_ENTREGA" });
    expect(contraEntrega.revision.motivo).toBeNull();
  });

  it("vínculo suspendido y 'revisar todos'", async () => {
    const e = await evaluar({
      vinculo: { ...VINCULO_APROBADO, Estado: "SUSPENDIDO" },
      perfil: { ...PERFIL_BASE, RevisarTodosLosPedidos: true },
    });
    expect(e.revision.todos.map((t) => t.motivo)).toEqual(["VINCULO_SUSPENDIDO", "REVISION_MANUAL"]);
  });
});

describe("lanzarErrorDePedido", () => {
  it("el del monto mínimo sale 400 con su código, el mínimo y lo que falta", () => {
    try {
      lanzarErrorDePedido([
        {
          codigo: "MONTO_MINIMO_NO_ALCANZADO",
          texto: "Te faltan $12.400 para el mínimo de $100.000",
          detalles: { minimo: 100_000, faltante: 12_400, total: 87_600 },
        },
      ]);
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({
        code: "MONTO_MINIMO_NO_ALCANZADO",
        statusCode: 400,
        details: { minimo: 100_000, faltante: 12_400 },
      });
    }
  });

  it("otros errores salen 400 de validación con el primer texto", () => {
    try {
      lanzarErrorDePedido([{ codigo: "SIN_STOCK", texto: "Quedan 0 cajas de Coca-Cola", articuloId: 10 }]);
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
        message: "Quedan 0 cajas de Coca-Cola",
      });
    }
  });
});

describe("evaluarRenglon con stock a 3 decimales (SPEC-STOCK-002)", () => {
  it("lo que no hay queda a reponer con sus 3 decimales", () => {
    const r = evaluarRenglon(entrada({ cantidad: 1, disponible: 0.645, permitePedirSinStock: true }));
    expect(r).toEqual({ error: null, reservable: 0.645, aReponer: 0.355 });
  });
});
