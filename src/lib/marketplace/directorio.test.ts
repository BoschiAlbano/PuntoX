import { describe, expect, it } from "vitest";
import {
  condicionesDelProveedor,
  esVisibleEnDirectorio,
  faltaParaVerificar,
  ordenarProveedores,
  publicacionCuenta,
  resolverTransicion,
  TRANSICIONES_VERIFICACION,
  whereProveedoresDelDirectorio,
  zonaDeLaTienda,
  zonaQueCubre,
  type AccionVerificacion,
  type DatosParaVerificar,
  type DatosVisibilidad,
  type EstadoVerif,
} from "./directorio";

// 22/12/2026 12:00 hora Argentina
const AHORA = new Date("2026-12-22T15:00:00.000Z");

const visible = (o: Partial<DatosVisibilidad> = {}): DatosVisibilidad => ({
  proveedorTenantId: 10,
  tipo: "PROVEEDOR",
  estaActivo: true,
  estaEliminado: false,
  fechaVencimiento: null,
  estadoVerificacion: "VERIFICADO",
  mostrarEnDirectorio: true,
  tiendaTenantId: 20,
  bloqueoALaTienda: false,
  ...o,
});

describe("esVisibleEnDirectorio (R1, F2)", () => {
  it("caso feliz: proveedor verificado, con la opción, sin vencimiento", () => {
    expect(esVisibleEnDirectorio(visible(), AHORA)).toBe(true);
  });

  it.each(["SIN_SOLICITAR", "PENDIENTE", "RECHAZADO"])("no es visible si está %s", (estado) => {
    expect(esVisibleEnDirectorio(visible({ estadoVerificacion: estado }), AHORA)).toBe(false);
  });

  it("no es visible sin la opción mostrarEnDirectorio", () => {
    expect(esVisibleEnDirectorio(visible({ mostrarEnDirectorio: false }), AHORA)).toBe(false);
  });

  it("no es visible con la suscripción vencida más allá de la gracia", () => {
    // venció el 14/12: hoy es el día 8 después, la gracia es de 7
    const d = visible({ fechaVencimiento: new Date("2026-12-14T15:00:00.000Z") });
    expect(esVisibleEnDirectorio(d, AHORA)).toBe(false);
  });

  it("es visible dentro de la gracia (último día de gracia y vencido hoy)", () => {
    expect(esVisibleEnDirectorio(visible({ fechaVencimiento: new Date("2026-12-15T15:00:00.000Z") }), AHORA)).toBe(true);
    expect(esVisibleEnDirectorio(visible({ fechaVencimiento: new Date("2026-12-22T15:00:00.000Z") }), AHORA)).toBe(true);
  });

  it("es visible con vencimiento futuro", () => {
    expect(esVisibleEnDirectorio(visible({ fechaVencimiento: new Date("2027-03-01T15:00:00.000Z") }), AHORA)).toBe(true);
  });

  it("no es visible si el comercio está desactivado", () => {
    expect(esVisibleEnDirectorio(visible({ estaActivo: false }), AHORA)).toBe(false);
  });

  it("no es visible si el proveedor bloqueó a la tienda", () => {
    expect(esVisibleEnDirectorio(visible({ bloqueoALaTienda: true }), AHORA)).toBe(false);
  });

  it("la propia tienda no se ve a sí misma (number y bigint)", () => {
    expect(esVisibleEnDirectorio(visible({ proveedorTenantId: 20, tiendaTenantId: 20 }), AHORA)).toBe(false);
    expect(esVisibleEnDirectorio(visible({ proveedorTenantId: 20n, tiendaTenantId: 20 }), AHORA)).toBe(false);
  });

  it("acepta ids bigint distintos", () => {
    expect(esVisibleEnDirectorio(visible({ proveedorTenantId: 10n, tiendaTenantId: 20n }), AHORA)).toBe(true);
  });

  it.each(["COMERCIO", "SUPERADMIN", ""])("no es visible si el tipo es %j (no PROVEEDOR)", (tipo) => {
    expect(esVisibleEnDirectorio(visible({ tipo }), AHORA)).toBe(false);
  });

  it("no es visible si está eliminado", () => {
    expect(esVisibleEnDirectorio(visible({ estaEliminado: true }), AHORA)).toBe(false);
  });
});

describe("whereProveedoresDelDirectorio", () => {
  it("arma la forma del where con la gracia y sin la propia tienda", () => {
    const w = whereProveedoresDelDirectorio({ tiendaTenantId: 20, ahora: AHORA });
    expect(w).toEqual({
      Id: { not: 20n },
      Tipo: "PROVEEDOR",
      EstaActivo: true,
      EstaEliminado: false,
      // 22/12 menos 7 días = 15/12, inicio del día argentino = 03:00 UTC
      OR: [{ FechaVencimiento: null }, { FechaVencimiento: { gte: new Date("2026-12-15T03:00:00.000Z") } }],
      PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
      VinculosComoProveedor: { none: { TiendaTenantId: 20n, Estado: "BLOQUEADO" } },
    });
  });

  it("acepta tiendaTenantId bigint", () => {
    const w = whereProveedoresDelDirectorio({ tiendaTenantId: 7n, ahora: AHORA });
    expect(w.Id).toEqual({ not: 7n });
  });

  it("usa el día argentino: a las 01:00 UTC todavía es el día anterior", () => {
    const w = whereProveedoresDelDirectorio({ tiendaTenantId: 1, ahora: new Date("2026-12-23T01:00:00.000Z") });
    expect(w.OR).toEqual([{ FechaVencimiento: null }, { FechaVencimiento: { gte: new Date("2026-12-15T03:00:00.000Z") } }]);
  });

  it("sin `ahora` usa la fecha actual", () => {
    const w = whereProveedoresDelDirectorio({ tiendaTenantId: 1 });
    expect(w.OR).toHaveLength(2);
  });

  it("es coherente con esVisibleEnDirectorio en el borde de la gracia", () => {
    const w = whereProveedoresDelDirectorio({ tiendaTenantId: 20, ahora: AHORA });
    const desde = (w.OR as { FechaVencimiento?: { gte: Date } }[])[1].FechaVencimiento!.gte;
    const dentro = new Date("2026-12-15T03:00:00.000Z");
    const fuera = new Date("2026-12-15T02:59:59.000Z"); // 14/12 23:59 AR
    expect(dentro >= desde).toBe(true);
    expect(fuera >= desde).toBe(false);
    expect(esVisibleEnDirectorio(visible({ fechaVencimiento: dentro }), AHORA)).toBe(true);
    expect(esVisibleEnDirectorio(visible({ fechaVencimiento: fuera }), AHORA)).toBe(false);
  });
});

const completo = (o: Partial<DatosParaVerificar> = {}): DatosParaVerificar => ({
  perfilGuardado: true,
  razonSocial: "Distribuidora Sur SA",
  cuit: "30-71234567-1",
  direccion: "Calle 1",
  telefono: "1122334455",
  celular: null,
  logo: "https://x/logo.png",
  descripcion: "Distribuimos",
  cantidadZonas: 1,
  diasEntregaFueraZona: null,
  publicaciones: [{ quitada: false, articuloDadoDeBaja: false, visibilidad: "PUBLICA" }],
  ...o,
});

const codigos = (d: DatosParaVerificar) => faltaParaVerificar(d).map((f) => f.codigo);

describe("faltaParaVerificar (D2)", () => {
  it("el CUIT de prueba es válido (caso feliz sin faltantes)", () => {
    expect(faltaParaVerificar(completo())).toEqual([]);
  });

  it("sin fila de perfil solo informa guardar el perfil", () => {
    expect(faltaParaVerificar({ perfilGuardado: false, cantidadZonas: 0, publicaciones: [] })).toEqual([
      { codigo: "PERFIL", texto: "Falta: guardar el perfil" },
    ]);
  });

  it.each([null, undefined, "", "   "])("falta la razón social con %j", (v) => {
    expect(codigos(completo({ razonSocial: v }))).toEqual(["RAZON_SOCIAL"]);
  });

  it.each([null, undefined, "", "30-71234567-9", "123", "00000000000"])("falta CUIT válido con %j", (v) => {
    expect(codigos(completo({ cuit: v }))).toEqual(["CUIT"]);
  });

  it.each([null, "", "  "])("falta la dirección con %j", (v) => {
    expect(codigos(completo({ direccion: v }))).toEqual(["DIRECCION"]);
  });

  it("falta teléfono solo si no hay teléfono ni celular", () => {
    expect(codigos(completo({ telefono: null, celular: null }))).toEqual(["TELEFONO"]);
    expect(codigos(completo({ telefono: " ", celular: " " }))).toEqual(["TELEFONO"]);
    expect(codigos(completo({ telefono: null, celular: "1155" }))).toEqual([]);
    expect(codigos(completo({ telefono: "1155", celular: null }))).toEqual([]);
  });

  it.each([null, "", "  "])("falta el logo con %j", (v) => {
    expect(codigos(completo({ logo: v }))).toEqual(["LOGO"]);
  });

  it.each([null, "", "  "])("falta la descripción con %j", (v) => {
    expect(codigos(completo({ descripcion: v }))).toEqual(["DESCRIPCION"]);
  });

  it("falta zona o fuera de zona si no hay ninguna", () => {
    expect(codigos(completo({ cantidadZonas: 0, diasEntregaFueraZona: null }))).toEqual(["ZONA_O_FUERA_DE_ZONA"]);
    expect(codigos(completo({ cantidadZonas: 0, diasEntregaFueraZona: undefined }))).toEqual(["ZONA_O_FUERA_DE_ZONA"]);
    expect(faltaParaVerificar(completo({ cantidadZonas: 0, diasEntregaFueraZona: null }))[0].texto).toBe(
      "Falta: indicar la entrega fuera de zona (en el día o un plazo) o cargar una zona de reparto",
    );
  });

  it("alcanza con una zona, o con días fuera de zona (incluso 0)", () => {
    expect(codigos(completo({ cantidadZonas: 2 }))).toEqual([]);
    expect(codigos(completo({ cantidadZonas: 0, diasEntregaFueraZona: 3 }))).toEqual([]);
    expect(codigos(completo({ cantidadZonas: 0, diasEntregaFueraZona: 0 }))).toEqual([]);
  });

  it("falta publicación si no hay ninguna que cuente", () => {
    expect(codigos(completo({ publicaciones: [] }))).toEqual(["PUBLICACION"]);
    expect(
      codigos(
        completo({
          publicaciones: [
            { quitada: true, articuloDadoDeBaja: false, visibilidad: "PUBLICA" },
            { quitada: false, articuloDadoDeBaja: true, visibilidad: "SOLO_CLIENTES" },
            { quitada: false, articuloDadoDeBaja: false, visibilidad: "PAUSADA" },
          ],
        }),
      ),
    ).toEqual(["PUBLICACION"]);
  });

  it("alcanza con una publicación que cuente entre varias que no", () => {
    expect(
      codigos(
        completo({
          publicaciones: [
            { quitada: true, articuloDadoDeBaja: false, visibilidad: "PUBLICA" },
            { quitada: false, articuloDadoDeBaja: false, visibilidad: "SOLO_CLIENTES" },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("acumula todos los faltantes en orden, con texto 'Falta: …'", () => {
    const f = faltaParaVerificar({ perfilGuardado: true, cantidadZonas: 0, publicaciones: [] });
    expect(f.map((x) => x.codigo)).toEqual([
      "RAZON_SOCIAL",
      "CUIT",
      "DIRECCION",
      "TELEFONO",
      "LOGO",
      "DESCRIPCION",
      "ZONA_O_FUERA_DE_ZONA",
      "PUBLICACION",
    ]);
    for (const x of f) expect(x.texto.startsWith("Falta: ")).toBe(true);
  });
});

describe("publicacionCuenta (A3)", () => {
  it.each([
    [{ quitada: false, articuloDadoDeBaja: false, visibilidad: "PUBLICA" }, true],
    [{ quitada: false, articuloDadoDeBaja: false, visibilidad: "SOLO_CLIENTES" }, true],
    [{ quitada: true, articuloDadoDeBaja: false, visibilidad: "PUBLICA" }, false],
    [{ quitada: false, articuloDadoDeBaja: true, visibilidad: "PUBLICA" }, false],
    [{ quitada: false, articuloDadoDeBaja: false, visibilidad: "PAUSADA" }, false],
  ])("%j -> %s", (p, esperado) => {
    expect(publicacionCuenta(p)).toBe(esperado);
  });
});

describe("resolverTransicion", () => {
  const estados: EstadoVerif[] = ["SIN_SOLICITAR", "PENDIENTE", "VERIFICADO", "RECHAZADO"];
  const validas: Record<AccionVerificacion, EstadoVerif[]> = {
    PEDIR: ["SIN_SOLICITAR", "RECHAZADO"],
    VERIFICAR: ["PENDIENTE"],
    RECHAZAR: ["PENDIENTE"],
    QUITAR: ["VERIFICADO"],
  };
  const destino: Record<AccionVerificacion, EstadoVerif> = {
    PEDIR: "PENDIENTE",
    VERIFICAR: "VERIFICADO",
    RECHAZAR: "RECHAZADO",
    QUITAR: "SIN_SOLICITAR",
  };

  for (const accion of Object.keys(validas) as AccionVerificacion[]) {
    for (const estado of estados) {
      const ok = validas[accion].includes(estado);
      it(`${accion} desde ${estado}: ${ok ? "válida" : "TRANSICION_INVALIDA"}`, () => {
        const r = resolverTransicion(accion, estado, "motivo");
        if (ok) {
          expect(r).toEqual({ ok: true, hasta: destino[accion], desde: validas[accion] });
        } else {
          expect(r).toEqual({ ok: false, error: "TRANSICION_INVALIDA" });
        }
      });
    }
  }

  it.each([undefined, null, "", "   "])("RECHAZAR y QUITAR exigen motivo (%j)", (motivo) => {
    expect(resolverTransicion("RECHAZAR", "PENDIENTE", motivo)).toEqual({ ok: false, error: "MOTIVO_OBLIGATORIO" });
    expect(resolverTransicion("QUITAR", "VERIFICADO", motivo)).toEqual({ ok: false, error: "MOTIVO_OBLIGATORIO" });
  });

  it("PEDIR y VERIFICAR no exigen motivo", () => {
    expect(resolverTransicion("PEDIR", "SIN_SOLICITAR").ok).toBe(true);
    expect(resolverTransicion("PEDIR", "RECHAZADO", null).ok).toBe(true);
    expect(resolverTransicion("VERIFICAR", "PENDIENTE", "").ok).toBe(true);
  });

  it("la transición inválida gana sobre el motivo faltante", () => {
    expect(resolverTransicion("RECHAZAR", "VERIFICADO", "")).toEqual({ ok: false, error: "TRANSICION_INVALIDA" });
  });

  it("la tabla marca exigeMotivo solo en RECHAZAR y QUITAR", () => {
    expect(Object.entries(TRANSICIONES_VERIFICACION).filter(([, t]) => t.exigeMotivo).map(([a]) => a).sort()).toEqual([
      "QUITAR",
      "RECHAZAR",
    ]);
  });
});

describe("zonaDeLaTienda (D10, F4)", () => {
  it("usa la localidad de la sucursal activa si la tiene", () => {
    expect(zonaDeLaTienda({ sucursalId: 3, localidadSucursal: 100, localidadComercio: 200 })).toEqual({
      localidadId: 100,
      origen: "SUCURSAL",
    });
  });

  it("sucursal sin localidad: cae a la del comercio", () => {
    expect(zonaDeLaTienda({ sucursalId: 3, localidadSucursal: null, localidadComercio: 200 })).toEqual({
      localidadId: 200,
      origen: "COMERCIO",
    });
    expect(zonaDeLaTienda({ sucursalId: 3, localidadComercio: 200 })).toEqual({ localidadId: 200, origen: "COMERCIO" });
  });

  it("sin sucursal (id 0, también bigint): usa la del comercio aunque venga localidad de sucursal", () => {
    expect(zonaDeLaTienda({ sucursalId: 0, localidadSucursal: 100, localidadComercio: 200 })).toEqual({
      localidadId: 200,
      origen: "COMERCIO",
    });
    expect(zonaDeLaTienda({ sucursalId: 0n, localidadSucursal: 100n, localidadComercio: 200n })).toEqual({
      localidadId: 200,
      origen: "COMERCIO",
    });
  });

  it("ninguna localidad: null", () => {
    expect(zonaDeLaTienda({ sucursalId: 3 })).toBeNull();
    expect(zonaDeLaTienda({ sucursalId: 0, localidadSucursal: null, localidadComercio: null })).toBeNull();
  });

  it("convierte bigint a number", () => {
    expect(zonaDeLaTienda({ sucursalId: 3n, localidadSucursal: 100n })).toEqual({ localidadId: 100, origen: "SUCURSAL" });
  });
});

describe("zonaQueCubre", () => {
  const zonas = [
    { id: 1, nombre: "Norte", diasReparto: [1], localidadIds: [10, 11] },
    { id: 2, nombre: "Sur", diasReparto: [2], localidadIds: [20] },
  ];
  it("devuelve la zona que incluye la localidad", () => {
    expect(zonaQueCubre(zonas, 20)?.id).toBe(2);
  });
  it("null si ninguna cubre o no hay localidad", () => {
    expect(zonaQueCubre(zonas, 99)).toBeNull();
    expect(zonaQueCubre(zonas, null)).toBeNull();
    expect(zonaQueCubre([], 10)).toBeNull();
  });
});

describe("ordenarProveedores (D9)", () => {
  it("primero los que reparten en la zona, después por nombre", () => {
    const items = [
      { nombre: "Zeta", repartoEnTuZona: true },
      { nombre: "Alfa", repartoEnTuZona: false },
      { nombre: "Beta", repartoEnTuZona: true },
      { nombre: "Alba", repartoEnTuZona: false },
    ];
    expect(ordenarProveedores(items).map((i) => i.nombre)).toEqual(["Beta", "Zeta", "Alba", "Alfa"]);
  });

  it("orden en español e insensible a mayúsculas y acentos (sensibilidad base)", () => {
    const items = ["zeta", "Ñandú", "nube", "Álamo", "alma", "Éxito", "exito2"].map((nombre) => ({
      nombre,
      repartoEnTuZona: false,
    }));
    expect(ordenarProveedores(items).map((i) => i.nombre)).toEqual(["Álamo", "alma", "Éxito", "exito2", "nube", "Ñandú", "zeta"]);
  });

  it("no muta la entrada y es estable con nombres equivalentes", () => {
    const items = [
      { nombre: "b", repartoEnTuZona: false, id: 1 },
      { nombre: "B", repartoEnTuZona: false, id: 2 },
      { nombre: "a", repartoEnTuZona: false, id: 3 },
    ];
    const copia = structuredClone(items);
    const r = ordenarProveedores(items);
    expect(items).toEqual(copia);
    expect(r.map((i) => i.id)).toEqual([3, 1, 2]);
  });

  it("lista vacía", () => {
    expect(ordenarProveedores([])).toEqual([]);
  });
});

describe("condicionesDelProveedor (D11, R3)", () => {
  const perfil = {
    montoMinimoPedido: "15000.50" as number | string | { toString(): string },
    aceptaContraEntrega: true,
    aceptaAnticipado: false,
    diasEntregaFueraZona: 4 as number | null,
    preciosPublicos: "OCULTOS" as "OCULTOS" | "LISTA_POR_DEFECTO",
  };
  const zonas = [{ id: 1, nombre: "Norte", diasReparto: [3, 1, 5], localidadIds: [10] }];

  it("tienda con reparto en su zona: arma todos los campos", () => {
    expect(condicionesDelProveedor({ perfil, zonas, zonaTienda: { localidadId: 10, origen: "SUCURSAL" } })).toEqual({
      montoMinimo: 15000.5,
      aceptaContraEntrega: true,
      aceptaAnticipado: false,
      diasEntregaFueraZona: 4,
      zonaDisponible: true,
      repartoEnTuZona: true,
      diasReparto: "lunes, miércoles y viernes",
      preciosPublicos: "OCULTOS",
    });
  });

  it("tienda con localidad que no cubre ninguna zona", () => {
    const r = condicionesDelProveedor({ perfil, zonas, zonaTienda: { localidadId: 99, origen: "COMERCIO" } });
    expect(r.zonaDisponible).toBe(true);
    expect(r.repartoEnTuZona).toBe(false);
    expect(r.diasReparto).toBeNull();
  });

  it("tienda sin localidad (F4): zona no disponible", () => {
    const r = condicionesDelProveedor({ perfil, zonas, zonaTienda: null });
    expect(r.zonaDisponible).toBe(false);
    expect(r.repartoEnTuZona).toBeNull();
    expect(r.diasReparto).toBeNull();
  });

  it("convierte el monto mínimo (number, string, Decimal-like)", () => {
    const z = null;
    expect(condicionesDelProveedor({ perfil: { ...perfil, montoMinimoPedido: 100 }, zonas, zonaTienda: z }).montoMinimo).toBe(100);
    expect(
      condicionesDelProveedor({ perfil: { ...perfil, montoMinimoPedido: { toString: () => "250.25" } }, zonas, zonaTienda: z })
        .montoMinimo,
    ).toBe(250.25);
  });

  it("diasEntregaFueraZona null y preciosPublicos LISTA_POR_DEFECTO pasan tal cual", () => {
    const r = condicionesDelProveedor({
      perfil: { ...perfil, diasEntregaFueraZona: null, preciosPublicos: "LISTA_POR_DEFECTO" },
      zonas,
      zonaTienda: null,
    });
    expect(r.diasEntregaFueraZona).toBeNull();
    expect(r.preciosPublicos).toBe("LISTA_POR_DEFECTO");
  });

  it("lista cerrada de claves: no filtra campos internos del perfil ni de la zona", () => {
    const perfilConExtras = {
      ...perfil,
      cuit: "30-71234567-1",
      telefono: "1122334455",
      email: "interno@x.com",
      tenantId: 10n,
      listaPrecioId: 5,
      horarioCorte: "18:00",
      razonSocial: "Secreta SA",
    };
    const zonasConExtras = [{ ...zonas[0], costoEnvio: 999, interno: "x" }];
    const r = condicionesDelProveedor({
      perfil: perfilConExtras,
      zonas: zonasConExtras,
      zonaTienda: { localidadId: 10, origen: "SUCURSAL" },
    });
    expect(Object.keys(r).sort()).toEqual(
      [
        "aceptaAnticipado",
        "aceptaContraEntrega",
        "diasEntregaFueraZona",
        "diasReparto",
        "montoMinimo",
        "preciosPublicos",
        "repartoEnTuZona",
        "zonaDisponible",
      ].sort(),
    );
    const json = JSON.stringify(r);
    for (const secreto of ["30-71234567-1", "1122334455", "interno@x.com", "Secreta", "999", "18:00"]) {
      expect(json).not.toContain(secreto);
    }
  });
});
