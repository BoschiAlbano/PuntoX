/** Invitar a ser cliente (SPEC-PROV-012 T07: D14, PD10). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { MENSAJE_SIN_AVISO,
  invitarASerCliente,
  limiteReinvitacion,
  listarSeguidores,
  MENSAJE_NO_SE_PUEDE_INVITAR,
  MENSAJE_NO_VISIBLE,
  MENSAJE_SOLICITUD_PENDIENTE,
  MENSAJE_YA_ES_CLIENTE,
} from "./seguidores";

vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));

const PROVEEDOR = 7n;
const TIENDA = 40n;
const AHORA = new Date("2026-12-26T15:00:00Z");

const PROVEEDOR_VISIBLE = {
  Nombre: "norte",
  Tipo: "PROVEEDOR",
  EstaActivo: true,
  EstaEliminado: false,
  FechaVencimiento: null as Date | null,
  PerfilProveedor: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true },
  Configuraciones: [{ NombreFantasia: "Distribuidora Norte", RazonSocial: "Norte SA" }],
};

/** Base en memoria de un seguimiento; `updateMany` aplica la condición de la fecha, como SQL. */
function base(opciones: { invitada?: Date | null; vinculo?: string; proveedor?: object } = {}) {
  const fila = { invitada: opciones.invitada ?? null };
  const seguimientoProveedor = {
    count: vi.fn(async () => 1),
    findMany: vi.fn(async () => [
      {
        Id: 11n,
        TiendaTenantId: TIENDA,
        FechaSeguimiento: AHORA,
        FechaSugerenciaCliente: fila.invitada,
        TiendaTenant: { Nombre: "x", Configuraciones: [] },
      },
    ]),
    findFirst: vi.fn(async (): Promise<unknown> => ({
      TiendaTenantId: TIENDA,
      FechaSugerenciaCliente: fila.invitada,
    })),
    updateMany: vi.fn(async (args: { where: { OR?: unknown[] }; data: { FechaSugerenciaCliente: Date | null } }) => {
      if (!args.where.OR) {
        fila.invitada = args.data.FechaSugerenciaCliente;
        return { count: 1 };
      }
      const { lt } = (args.where.OR[1] as { FechaSugerenciaCliente: { lt: Date } }).FechaSugerenciaCliente;
      if (fila.invitada && fila.invitada >= lt) return { count: 0 };
      fila.invitada = args.data.FechaSugerenciaCliente;
      return { count: 1 };
    }),
  };
  const estado = opciones.vinculo;
  const db = {
    seguimientoProveedor,
    tenant: { findUnique: vi.fn(async () => ({ ...PROVEEDOR_VISIBLE, ...opciones.proveedor })) },
    vinculoComercial: {
      findUnique: vi.fn(async () => (estado ? { Estado: estado } : null)),
      findMany: vi.fn(async () => (estado ? [{ TiendaTenantId: TIENDA, Estado: estado }] : [])),
    },
  };
  return db;
}

type Base = ReturnType<typeof base>;
const invitar = (db: Base, ahora = AHORA) =>
  invitarASerCliente(db as never, { proveedorTenantId: PROVEEDOR, seguimientoId: 11, ahora });
const puedeInvitar = async (db: Base, ahora = AHORA) =>
  (await listarSeguidores(db as never, { proveedorTenantId: PROVEEDOR, page: 1, limit: 10, ahora })).data[0]
    .puedeInvitar;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 1, omitidas: 0, fallidas: 0 });
});

describe("invitarASerCliente", () => {
  it("marca la fecha y recién después avisa a la tienda", async () => {
    const db = base();
    expect(await invitar(db)).toEqual({ invitadoEl: AHORA });
    expect(db.seguimientoProveedor.updateMany.mock.calls[0][0].where).toMatchObject({
      Id: 11n,
      ProveedorTenantId: PROVEEDOR,
    });
    expect(notificarAdministradores).toHaveBeenCalledExactlyOnceWith(TIENDA, {
      tipo: "INFO",
      titulo: "Te invitan a ser cliente",
      mensaje: "Distribuidora Norte te invita a ser su cliente: pedí ser cliente",
      accionUrl: "/compras/marketplace/proveedores/7?solicitar=1",
      entidadTipo: "SUGERENCIA_CLIENTE",
      entidadId: "7",
    });
    expect(db.seguimientoProveedor.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(notificarAdministradores).mock.invocationCallOrder[0],
    );
  });

  it("dos clics a la vez mandan una sola invitación", async () => {
    const db = base();
    const res = await Promise.allSettled([invitar(db), invitar(db)]);
    expect(res.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rechazo = res.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rechazo.reason).toMatchObject({ statusCode: 409, message: expect.stringContaining("26/12") });
    expect(db.seguimientoProveedor.updateMany).toHaveBeenCalledTimes(2);
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
  });

  it("si el aviso no le llega a nadie, la invitación no se gasta", async () => {
    vi.mocked(notificarAdministradores).mockResolvedValueOnce({ creadas: 0, omitidas: 0, fallidas: 1 });
    const db = base();
    await expect(invitar(db)).rejects.toMatchObject({ statusCode: 409, message: MENSAJE_SIN_AVISO });
    expect(await puedeInvitar(db)).toBe(true);
    await expect(invitar(db)).resolves.toEqual({ invitadoEl: AHORA });
  });

  it("404 si el seguimiento no es de este proveedor", async () => {
    const db = base();
    db.seguimientoProveedor.findFirst.mockResolvedValue(null);
    await expect(invitar(db)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.seguimientoProveedor.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ Id: 11n, ProveedorTenantId: PROVEEDOR }) }),
    );
    expect(db.seguimientoProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("404 si la tienda deja de seguirlo en el medio", async () => {
    const db = base();
    db.seguimientoProveedor.updateMany.mockResolvedValue({ count: 0 });
    db.seguimientoProveedor.findFirst
      .mockResolvedValueOnce({ TiendaTenantId: TIENDA, FechaSugerenciaCliente: null })
      .mockResolvedValueOnce(null);
    await expect(invitar(db)).rejects.toMatchObject({ statusCode: 404 });
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });
});

describe("cuándo no se puede invitar: misma regla en el GET y en el POST", () => {
  const casos: [string, Parameters<typeof base>[0], string][] = [
    ["cliente aprobado", { vinculo: "APROBADO" }, MENSAJE_YA_ES_CLIENTE],
    ["cliente suspendido", { vinculo: "SUSPENDIDO" }, MENSAJE_YA_ES_CLIENTE],
    ["solicitud pendiente", { vinculo: "PENDIENTE" }, MENSAJE_SOLICITUD_PENDIENTE],
    ["bloqueado", { vinculo: "BLOQUEADO" }, MENSAJE_NO_SE_PUEDE_INVITAR],
    [
      "sin verificar",
      { proveedor: { PerfilProveedor: { EstadoVerificacion: "PENDIENTE", MostrarEnDirectorio: true } } },
      MENSAJE_NO_VISIBLE,
    ],
    [
      "oculto del directorio",
      { proveedor: { PerfilProveedor: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: false } } },
      MENSAJE_NO_VISIBLE,
    ],
    ["sin perfil", { proveedor: { PerfilProveedor: null } }, MENSAJE_NO_VISIBLE],
    [
      "suscripción vencida",
      { proveedor: { FechaVencimiento: new Date("2026-10-01T12:00:00Z") } },
      MENSAJE_NO_VISIBLE,
    ],
    [
      "ya invitada",
      { invitada: new Date("2026-12-05T15:00:00Z") },
      "Ya la invitaste el 05/12. Podés volver a invitarla desde el 04/01",
    ],
  ];

  it.each(casos)("%s", async (_n, opciones, message) => {
    const db = base(opciones);
    expect(await puedeInvitar(db)).toBe(false);
    await expect(invitar(db)).rejects.toMatchObject({ statusCode: 409, message });
    expect(db.seguimientoProveedor.updateMany).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it.each([undefined, "RECHAZADO", "CANCELADO"])("vínculo %s: se puede", async (vinculo) => {
    const db = base({ vinculo });
    expect(await puedeInvitar(db)).toBe(true);
    await expect(invitar(db)).resolves.toBeDefined();
  });
});

describe("30 días en hora Argentina", () => {
  // 05/12 a las 23:30 de Argentina: en UTC ya es 06/12
  const invitada = new Date("2026-12-06T02:30:00Z");

  it("el 03/01 a última hora todavía no; el 04/01 a las 00:00, sí", async () => {
    const antes = new Date("2027-01-04T02:59:59Z");
    const desde = new Date("2027-01-04T03:00:00Z");
    expect(await puedeInvitar(base({ invitada }), antes)).toBe(false);
    await expect(invitar(base({ invitada }), antes)).rejects.toMatchObject({
      message: "Ya la invitaste el 05/12. Podés volver a invitarla desde el 04/01",
    });
    expect(await puedeInvitar(base({ invitada }), desde)).toBe(true);
    await expect(invitar(base({ invitada }), desde)).resolves.toEqual({ invitadoEl: desde });
  });

  it("el límite es el comienzo de un día argentino", () => {
    expect(limiteReinvitacion(AHORA).toISOString()).toBe("2026-11-27T03:00:00.000Z");
  });
});
