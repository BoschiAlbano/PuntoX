/**
 * Tests de la sesión de caja efectiva (CAJA-001 T06).
 * Sin PostgreSQL: se mockean los locks y la autorización (T04, con su propio test)
 * y se registra el orden de las llamadas. El `handleError` es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleError } from "@/lib/errors/handler";
import { AppErrorClass } from "@/lib/errors/types";
import { bloquearClave, bloquearClaveCompartida } from "@/lib/db/lock";
import {
  claveCajaConfig,
  claveCajaSucursal,
  calcularCapacidades,
  consultarCajaPorId,
  consultarSesionCaja,
  exigirCajaParaEscritura,
  nombreResponsable,
  resolverSesionCaja,
  claveTitular,
  sinLocks,
  titularesHabilitados,
  type CajaAbierta,
} from "./sesionCaja";
import { resolverAutorizacionCaja, type AutorizacionCaja } from "./autorizacionCaja";

vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
}));
vi.mock("./autorizacionCaja", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./autorizacionCaja")>()),
  resolverAutorizacionCaja: vi.fn(),
}));

const T = 1n;
const S = 100n;
const OPERADOR = 10n;
const RESPONSABLE = 20n;
const SUPERVISOR = 30n;

const params = (usuarioId: bigint = OPERADOR) => ({
  tenantId: 1,
  usuarioId,
  sucursalId: S,
});

/** Autorización base: usuario común con caja:get/set y acceso a la sucursal. */
function aut(usuarioId: bigint, over: Partial<AutorizacionCaja> = {}): AutorizacionCaja {
  return {
    tenantId: T,
    usuarioId,
    sucursalId: S,
    usuarioActivo: true,
    esSuperAdmin: false,
    esAdministrador: false,
    rolesIds: [],
    permisos: [],
    sucursalDelTenant: true,
    sucursalActiva: true,
    accesoSucursal: true,
    consultarCaja: true,
    operarCaja: true,
    supervisarConsulta: false,
    cierreExcepcional: false,
    ...over,
  };
}

/** Sin acceso de ningún tipo (revocado). */
const REVOCADA = {
  accesoSucursal: false,
  consultarCaja: false,
  operarCaja: false,
  supervisarConsulta: false,
  cierreExcepcional: false,
};

function caja(over: Record<string, unknown> = {}): CajaAbierta {
  return {
    Id: 7n,
    TenantId: T,
    SucursalId: S,
    UsuarioAperturaId: RESPONSABLE,
    ModalidadCaja: "TURNO_UNICO",
    FechaCierre: null,
    UsuarioCierreId: null,
    EstaEliminado: false,
    Usuario_Caja_UsuarioAperturaIdToUsuario: {
      Id: RESPONSABLE,
      Nombre: "rosa",
      Persona_Empleado: { Persona: { Nombre: "Rosa", Apellido: "Díaz" } },
    },
    ...over,
  } as unknown as CajaAbierta;
}

interface Escenario {
  /** Autorización de cada usuario (por id) tal como la releería la base. */
  usuarios: Record<string, AutorizacionCaja>;
  cajas?: CajaAbierta[];
  /** `Sucursal.ModalidadCaja` (override propio); por defecto hereda. */
  modalidadSucursal?: string | null;
  /** `Configuracion.ModalidadCajaPredeterminada`; por defecto no hay configuración. */
  modalidadComercio?: string | null;
}

const orden: string[] = [];

/** `tx` falso: registra lecturas y locks (los locks entran por el resolver mockeado). */
function crearTx(escenario: Escenario) {
  const tx = {
    $executeRaw: vi.fn(async () => {
      orden.push("$executeRaw");
      return 0;
    }),
    caja: {
      // Respeta el filtro por titular y el `take`, como la base.
      findMany: vi.fn(async (args: { where?: Record<string, unknown>; take?: number }) => {
        orden.push("caja.findMany");
        const titular = args?.where?.UsuarioAperturaId;
        const filas = (escenario.cajas ?? []).filter(
          (c) => titular === undefined || c.UsuarioAperturaId === titular,
        );
        return args?.take ? filas.slice(0, args.take) : filas;
      }),
      // Por id y tenant, como `consultarCajaPorId`.
      findFirst: vi.fn(async (args: { where: Record<string, unknown> }) => {
        orden.push("caja.findFirst");
        return (
          (escenario.cajas ?? []).find(
            (c) => c.Id === args.where.Id && c.TenantId === args.where.TenantId,
          ) ?? null
        );
      }),
    },
    // Modalidad efectiva de la sucursal (solo se lee si no hay cajas abiertas y falla una escritura).
    sucursal: {
      findFirst: vi.fn(async () => ({ ModalidadCaja: escenario.modalidadSucursal ?? null })),
    },
    configuracion: {
      findFirst: vi.fn(async () =>
        escenario.modalidadComercio
          ? { Id: 1n, ModalidadCajaPredeterminada: escenario.modalidadComercio }
          : null,
      ),
    },
  };
  vi.mocked(resolverAutorizacionCaja).mockImplementation((async (
    txRecibido: { $executeRaw: (...a: unknown[]) => Promise<unknown> },
    p: { usuarioId: bigint },
  ) => {
    orden.push(`autorizacion:${p.usuarioId}`);
    // El resolver real toma sus locks compartidos con $executeRaw sobre el tx recibido.
    await txRecibido.$executeRaw(["lock"] as never);
    return escenario.usuarios[String(p.usuarioId)];
  }) as never);
  vi.mocked(bloquearClave).mockImplementation((async (_tx: unknown, clave: string) => {
    orden.push(`bloquearClave:${clave}`);
  }) as never);
  return tx;
}

async function rechazo(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("debía rechazar y resolvió");
}

beforeEach(() => {
  vi.resetAllMocks();
  orden.length = 0;
});

describe("claves de lock", () => {
  it("caja y caja-config usan el formato del plan", () => {
    expect(claveCajaSucursal(1, 5n)).toBe("caja:1:5");
    expect(claveCajaConfig(1n)).toBe("caja-config:1");
  });
});

describe("resolverSesionCaja — orden de locks y lectura", () => {
  it("por defecto (exclusivo): autorización (locks compartidos) → lock exclusivo caja:{t}:{s} → recién ahí lee la caja", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    await resolverSesionCaja(tx as never, params());

    expect(orden).toEqual([
      `autorizacion:${OPERADOR}`,
      "$executeRaw",
      "bloquearClave:caja:1:100",
      "caja.findMany",
    ]);
    // el lock de sucursal es exclusivo y va con el mismo tx
    expect(bloquearClave).toHaveBeenCalledTimes(1);
    expect(bloquearClave).toHaveBeenCalledWith(tx, "caja:1:100");
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
  });

  it('modo "exclusivo" explícito toma el mismo lock exclusivo que el valor por defecto (apertura y cierre)', async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    await resolverSesionCaja(tx as never, params(), "exclusivo");

    expect(bloquearClave).toHaveBeenCalledTimes(1);
    expect(bloquearClave).toHaveBeenCalledWith(tx, "caja:1:100");
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
  });

  it('modo "escritura": autorización → lock COMPARTIDO caja:{t}:{s} → recién ahí lee la caja, sin lock exclusivo', async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });
    vi.mocked(bloquearClaveCompartida).mockImplementation((async (_tx: unknown, clave: string) => {
      orden.push(`bloquearClaveCompartida:${clave}`);
    }) as never);

    await resolverSesionCaja(tx as never, params(), "escritura");

    expect(orden).toEqual([
      `autorizacion:${OPERADOR}`,
      "$executeRaw",
      "bloquearClaveCompartida:caja:1:100",
      "caja.findMany",
    ]);
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(tx, "caja:1:100");
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("lee SOLO la caja abierta de esa sucursal: tenant, sucursal, sin cierre, no eliminada", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    await resolverSesionCaja(tx as never, params());

    const arg = tx.caja.findMany.mock.calls[0] as unknown as [
      { where: Record<string, unknown>; take: number },
    ];
    expect(arg[0].where).toEqual({
      TenantId: T,
      SucursalId: S,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    });
    // dos filas alcanzan para detectar el duplicado
    expect(arg[0].take).toBe(2);
  });

  it("no filtra por quién abrió: ve la caja de otro usuario de la sucursal", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja()],
    });

    const sesion = await resolverSesionCaja(tx as never, params());

    expect(sesion.caja?.Id).toBe(7n);
    expect(sesion.responsableId).toBe(RESPONSABLE);
    expect(sesion.esResponsable).toBe(false);
  });

  it("más de una caja abierta en la sucursal: 409 sin autocorregir", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja({ Id: 7n }), caja({ Id: 8n })],
    });

    const e = await rechazo(resolverSesionCaja(tx as never, params()));

    expect(e).toBeInstanceOf(AppErrorClass);
    expect(handleError(e).status).toBe(409);
  });

  it("sin caja abierta: caja null, modalidad null, solo consulta", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    const sesion = await resolverSesionCaja(tx as never, params());

    expect(sesion.caja).toBeNull();
    expect(sesion.modalidad).toBeNull();
    expect(sesion.responsableId).toBeNull();
    expect(sesion.suspendida).toBe(false);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("devuelve la modalidad guardada en la caja (Caja.ModalidadCaja)", async () => {
    const tx = crearTx({
      usuarios: {
        [String(OPERADOR)]: aut(OPERADOR),
        [String(RESPONSABLE)]: aut(RESPONSABLE),
      },
      cajas: [caja({ ModalidadCaja: "COMPARTIDA" })],
    });

    const sesion = await resolverSesionCaja(tx as never, params());

    expect(sesion.modalidad).toBe("COMPARTIDA");
  });
});

describe("capacidades — TURNO_UNICO", () => {
  const cajaTurno = () => caja({ ModalidadCaja: "TURNO_UNICO" });

  it("el responsable con caja:set opera y cierra ordinariamente", async () => {
    const tx = crearTx({
      usuarios: { [String(RESPONSABLE)]: aut(RESPONSABLE) },
      cajas: [cajaTurno()],
    });

    const sesion = await resolverSesionCaja(tx as never, params(RESPONSABLE));

    expect(sesion.esResponsable).toBe(true);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: true,
      cerrarOrdinariamente: true,
      cerrarExcepcionalmente: false,
    });
  });

  it("otro usuario con caja:set NO opera ni cierra (no es el responsable)", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [cajaTurno()],
    });

    const sesion = await resolverSesionCaja(tx as never, params());

    expect(sesion.esResponsable).toBe(false);
    expect(sesion.capacidades.operar).toBe(false);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(false);
    expect(sesion.capacidades.consultar).toBe(true);
  });

  it("no lee al responsable aparte: en TURNO_UNICO no hace falta", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [cajaTurno()],
    });

    await resolverSesionCaja(tx as never, params());

    expect(vi.mocked(resolverAutorizacionCaja)).toHaveBeenCalledTimes(1);
  });

  it("el responsable que perdió caja:set no opera ni cierra ordinariamente", async () => {
    const tx = crearTx({
      usuarios: { [String(RESPONSABLE)]: aut(RESPONSABLE, { operarCaja: false }) },
      cajas: [cajaTurno()],
    });

    const sesion = await resolverSesionCaja(tx as never, params(RESPONSABLE));

    expect(sesion.capacidades.operar).toBe(false);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(false);
  });

  it("supervisor (page+get+set): consulta y cierra excepcionalmente, pero no opera ni cierra ordinariamente", async () => {
    const tx = crearTx({
      usuarios: {
        [String(SUPERVISOR)]: aut(SUPERVISOR, {
          consultarCaja: false,
          operarCaja: false,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
      },
      cajas: [cajaTurno()],
    });

    const sesion = await resolverSesionCaja(tx as never, params(SUPERVISOR));

    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
  });

  it("supervisor solo de consulta (page+get): consulta y nada más", async () => {
    const tx = crearTx({
      usuarios: {
        [String(SUPERVISOR)]: aut(SUPERVISOR, {
          consultarCaja: false,
          operarCaja: false,
          supervisarConsulta: true,
        }),
      },
      cajas: [cajaTurno()],
    });

    const { capacidades } = await resolverSesionCaja(tx as never, params(SUPERVISOR));

    expect(capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("ADMINISTRADOR que no es el responsable: consulta y cierre excepcional, no opera", async () => {
    const tx = crearTx({
      usuarios: {
        [String(SUPERVISOR)]: aut(SUPERVISOR, {
          esAdministrador: true,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
      },
      cajas: [cajaTurno()],
    });

    const { capacidades } = await resolverSesionCaja(tx as never, params(SUPERVISOR));

    expect(capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
  });

  it("ADMINISTRADOR responsable: opera y cierra ordinariamente además de supervisar", async () => {
    const tx = crearTx({
      usuarios: {
        [String(RESPONSABLE)]: aut(RESPONSABLE, {
          esAdministrador: true,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
      },
      cajas: [cajaTurno()],
    });

    const { capacidades } = await resolverSesionCaja(tx as never, params(RESPONSABLE));

    expect(capacidades).toEqual({
      consultar: true,
      operar: true,
      cerrarOrdinariamente: true,
      cerrarExcepcionalmente: true,
    });
  });

  it("usuario sin acceso a la sucursal: ninguna capacidad", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR, REVOCADA) },
      cajas: [cajaTurno()],
    });

    const { capacidades } = await resolverSesionCaja(tx as never, params());

    expect(capacidades).toEqual({
      consultar: false,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });
});

describe("capacidades — COMPARTIDA", () => {
  const cajaCompartida = () => caja({ ModalidadCaja: "COMPARTIDA" });

  function escenario(operador: AutorizacionCaja, responsable: AutorizacionCaja) {
    return crearTx({
      usuarios: {
        [String(operador.usuarioId)]: operador,
        [String(responsable.usuarioId)]: responsable,
      },
      cajas: [cajaCompartida()],
    });
  }

  it("un operador distinto del responsable opera, pero no cierra ordinariamente", async () => {
    const tx = escenario(aut(OPERADOR), aut(RESPONSABLE));

    const sesion = await resolverSesionCaja(tx as never, params(OPERADOR));

    expect(sesion.esResponsable).toBe(false);
    expect(sesion.suspendida).toBe(false);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: true,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("el responsable opera y cierra ordinariamente (y no hace falta releerlo aparte)", async () => {
    const tx = escenario(aut(RESPONSABLE), aut(RESPONSABLE));

    const sesion = await resolverSesionCaja(tx as never, params(RESPONSABLE));

    expect(sesion.capacidades.operar).toBe(true);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(true);
    expect(vi.mocked(resolverAutorizacionCaja)).toHaveBeenCalledTimes(1);
  });

  it("el responsable pierde caja:set: nadie opera, el responsable no cierra ordinariamente", async () => {
    const responsableSinSet = aut(RESPONSABLE, { operarCaja: false });

    const txOperador = escenario(aut(OPERADOR), responsableSinSet);
    const operador = await resolverSesionCaja(txOperador as never, params(OPERADOR));
    expect(operador.suspendida).toBe(true);
    expect(operador.capacidades.operar).toBe(false);
    expect(operador.capacidades.cerrarOrdinariamente).toBe(false);

    orden.length = 0;
    const txResp = escenario(aut(OPERADOR), responsableSinSet);
    const resp = await resolverSesionCaja(txResp as never, params(RESPONSABLE));
    expect(resp.capacidades.operar).toBe(false);
    expect(resp.capacidades.cerrarOrdinariamente).toBe(false);
  });

  it.each([
    ["bloqueado o dado de baja", { ...REVOCADA, usuarioActivo: false }],
    ["sin acceso a la sucursal", REVOCADA],
    ["sucursal desactivada (operarCaja en false)", { operarCaja: false }],
  ])("responsable %s: suspende la sesión compartida completa", async (_n, cambio) => {
    const tx = escenario(aut(OPERADOR), aut(RESPONSABLE, cambio));

    const sesion = await resolverSesionCaja(tx as never, params(OPERADOR));

    expect(sesion.suspendida).toBe(true);
    expect(sesion.capacidades.operar).toBe(false);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(false);
  });

  it("con la sesión suspendida el supervisor igual puede cerrar excepcionalmente", async () => {
    const supervisor = aut(SUPERVISOR, {
      consultarCaja: false,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
    const tx = crearTx({
      usuarios: {
        [String(SUPERVISOR)]: supervisor,
        [String(RESPONSABLE)]: aut(RESPONSABLE, REVOCADA),
      },
      cajas: [cajaCompartida()],
    });

    const { capacidades, suspendida } = await resolverSesionCaja(
      tx as never,
      params(SUPERVISOR),
    );

    // el supervisor no opera de por sí: no es "suspendida" para él
    expect(suspendida).toBe(false);
    expect(capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
  });

  it("si se restituye el acceso del responsable la sesión vuelve a operar (se resuelve de la base cada vez)", async () => {
    const txRevocado = escenario(aut(OPERADOR), aut(RESPONSABLE, REVOCADA));
    expect((await resolverSesionCaja(txRevocado as never, params(OPERADOR))).capacidades.operar).toBe(false);

    orden.length = 0;
    const txRestituido = escenario(aut(OPERADOR), aut(RESPONSABLE));
    expect((await resolverSesionCaja(txRestituido as never, params(OPERADOR))).capacidades.operar).toBe(true);
  });

  it("el operador sin caja:set no opera aunque el responsable esté bien, y no se lee al responsable", async () => {
    const tx = escenario(aut(OPERADOR, { operarCaja: false }), aut(RESPONSABLE));

    const sesion = await resolverSesionCaja(tx as never, params(OPERADOR));

    expect(sesion.capacidades.operar).toBe(false);
    expect(sesion.suspendida).toBe(false);
    expect(vi.mocked(resolverAutorizacionCaja)).toHaveBeenCalledTimes(1);
  });

  it("el estado del responsable se lee DESPUÉS del lock de sucursal y SIN tomar sus locks de usuario", async () => {
    const tx = escenario(aut(OPERADOR), aut(RESPONSABLE));

    await resolverSesionCaja(tx as never, params(OPERADOR));

    expect(orden).toEqual([
      `autorizacion:${OPERADOR}`,
      "$executeRaw", // auth-usuario/auth-rol del operador (compartidos), en el tx real
      "bloquearClave:caja:1:100",
      "caja.findMany",
      `autorizacion:${RESPONSABLE}`, // el responsable se lee con un cliente sin locks
    ]);
    // un único lock advisory salió por el tx real: el del operador
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    // y la lectura del responsable no usó el tx real
    const [txDelOperador, txDelResponsable] = vi
      .mocked(resolverAutorizacionCaja)
      .mock.calls.map((c) => c[0]);
    expect(txDelOperador).toBe(tx);
    expect(txDelResponsable).not.toBe(tx);
  });

  it("la lectura del responsable usa el mismo tenant y sucursal y el id del responsable", async () => {
    const tx = escenario(aut(OPERADOR), aut(RESPONSABLE));

    await resolverSesionCaja(tx as never, params(OPERADOR));

    expect(vi.mocked(resolverAutorizacionCaja).mock.calls[1][1]).toEqual({
      tenantId: 1,
      usuarioId: RESPONSABLE,
      sucursalId: S,
    });
  });
});

describe("resolver y capacidades — POR_USUARIO (CAJA-002 T04)", () => {
  const LAURA = RESPONSABLE;
  const SOFIA = OPERADOR;
  const cajaDe = (titular: bigint, id: bigint) =>
    caja({
      Id: id,
      ModalidadCaja: "POR_USUARIO",
      UsuarioAperturaId: titular,
      Usuario_Caja_UsuarioAperturaIdToUsuario: {
        Id: titular,
        Nombre: titular === LAURA ? "laura" : "sofia",
        Persona_Empleado: null,
      },
    });
  const supervisorConSet = (over: Partial<AutorizacionCaja> = {}) =>
    aut(SUPERVISOR, {
      consultarCaja: false,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
      ...over,
    });

  it("escenario 7: con las cajas de Laura y Sofía abiertas, Sofía resuelve SOLO la suya", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA) },
      cajas: [cajaDe(LAURA, 7n), cajaDe(SOFIA, 8n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(SOFIA));

    expect(sesion.caja?.Id).toBe(8n);
    expect(sesion.responsableId).toBe(SOFIA);
    expect(sesion.esResponsable).toBe(true);
    expect(sesion.modalidad).toBe("POR_USUARIO");
    expect(sesion.modalidadCajasAbiertas).toBe("POR_USUARIO");
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: true,
      cerrarOrdinariamente: true,
      cerrarExcepcionalmente: false,
    });
  });

  it("escenario 7/41: la lectura de la caja del usuario SIEMPRE filtra por UsuarioAperturaId (nunca sin titular) y no usa findFirst", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA) },
      cajas: [cajaDe(LAURA, 7n), cajaDe(SOFIA, 8n)],
    });

    await resolverSesionCaja(tx as never, params(SOFIA));

    const lecturas = tx.caja.findMany.mock.calls as unknown as [
      { where: Record<string, unknown> },
    ][];
    // 1) sondeo de la sucursal (solo para conocer la modalidad), 2) la del titular
    expect(lecturas).toHaveLength(2);
    expect(lecturas[1][0].where).toEqual({
      TenantId: T,
      SucursalId: S,
      UsuarioAperturaId: SOFIA,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    });
    expect(tx.caja.findFirst).not.toHaveBeenCalled();
  });

  it("escenario 9: sin caja propia (otros sí tienen): caja null, no toma la de Laura y no puede operar", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA) },
      cajas: [cajaDe(LAURA, 7n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(SOFIA));

    expect(sesion.caja).toBeNull();
    expect(sesion.responsableId).toBeNull();
    expect(sesion.modalidad).toBeNull();
    expect(sesion.modalidadCajasAbiertas).toBe("POR_USUARIO");
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("dos cajas abiertas del MISMO usuario: 409 sin autocorregir (resolver y lectura de pantalla)", async () => {
    const mk = () =>
      crearTx({
        usuarios: { [String(SOFIA)]: aut(SOFIA) },
        cajas: [cajaDe(SOFIA, 7n), cajaDe(SOFIA, 8n)],
      });

    const e1 = await rechazo(resolverSesionCaja(mk() as never, params(SOFIA)));
    const e2 = await rechazo(consultarSesionCaja(mk() as never, params(SOFIA)));

    expect(handleError(e1).status).toBe(409);
    expect(handleError(e2).status).toBe(409);
    expect(e1.message).toContain("más de una caja abierta");
  });

  it("consultarSesionCaja (sin locks) también devuelve solo la caja propia", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA) },
      cajas: [cajaDe(LAURA, 7n), cajaDe(SOFIA, 8n)],
    });

    const sesion = await consultarSesionCaja(tx as never, params(SOFIA));

    expect(sesion.caja?.Id).toBe(8n);
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("TURNO_UNICO y COMPARTIDA siguen con una sola lectura, sin filtrar por titular (escenarios 1, 2)", async () => {
    for (const modalidad of ["TURNO_UNICO", "COMPARTIDA"]) {
      const tx = crearTx({
        usuarios: {
          [String(SOFIA)]: aut(SOFIA),
          [String(LAURA)]: aut(LAURA),
        },
        cajas: [caja({ ModalidadCaja: modalidad })],
      });

      const sesion = await resolverSesionCaja(tx as never, params(SOFIA));

      expect(tx.caja.findMany).toHaveBeenCalledTimes(1);
      expect(tx.caja.findMany.mock.calls[0][0].where).not.toHaveProperty("UsuarioAperturaId");
      expect(sesion.caja?.Id).toBe(7n);
      expect(sesion.modalidadCajasAbiertas).toBe(modalidad);
    }
  });

  it("la capacidad de un titular revocado se resuelve de SU autorización (escenario 23): sin escrituras ni cierre ordinario, caja suspendida", async () => {
    const tx = crearTx({
      usuarios: { [String(LAURA)]: aut(LAURA, REVOCADA) },
      cajas: [cajaDe(LAURA, 7n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(LAURA));

    expect(sesion.suspendida).toBe(true);
    expect(sesion.capacidades).toEqual({
      consultar: false,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("titular sin caja:set pero con caja:get: consulta, no opera ni cierra, suspendida", async () => {
    const tx = crearTx({
      usuarios: { [String(LAURA)]: aut(LAURA, { operarCaja: false }) },
      cajas: [cajaDe(LAURA, 7n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(LAURA));

    expect(sesion.suspendida).toBe(true);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("escenario 24: con la caja de Laura suspendida, Sofía sigue operando y cerrando la suya sin leer a Laura", async () => {
    const tx = crearTx({
      usuarios: {
        [String(SOFIA)]: aut(SOFIA),
        [String(LAURA)]: aut(LAURA, REVOCADA),
      },
      cajas: [cajaDe(LAURA, 7n), cajaDe(SOFIA, 8n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(SOFIA));

    expect(sesion.caja?.Id).toBe(8n);
    expect(sesion.suspendida).toBe(false);
    expect(sesion.capacidades.operar).toBe(true);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(true);
    expect(vi.mocked(resolverAutorizacionCaja)).toHaveBeenCalledTimes(1);
  });

  it("supervisor sin caja propia en POR_USUARIO: ve que no tiene caja, no opera ni cierra ordinariamente", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisorConSet() },
      cajas: [cajaDe(LAURA, 7n)],
    });

    const sesion = await resolverSesionCaja(tx as never, params(SUPERVISOR));

    expect(sesion.caja).toBeNull();
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  describe("calcularCapacidades (pura) en POR_USUARIO", () => {
    const cap = (a: AutorizacionCaja, c: CajaAbierta) =>
      calcularCapacidades({ autorizacion: a, caja: c, responsableHabilitado: true });

    it("el titular con caja:set opera y cierra ordinariamente", () => {
      expect(cap(aut(LAURA), cajaDe(LAURA, 7n))).toEqual({
        consultar: true,
        operar: true,
        cerrarOrdinariamente: true,
        cerrarExcepcionalmente: false,
      });
    });

    it("escenarios 8 y 20: otro cajero con caja:set/caja:get no consulta, no opera ni cierra la caja ajena", () => {
      expect(cap(aut(SOFIA), cajaDe(LAURA, 7n))).toEqual({
        consultar: false,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: false,
      });
    });

    it("CAJA2-RN-04: supervisión (aunque tenga caja:set) consulta y cierra excepcionalmente, nunca opera ni cierra ordinariamente", () => {
      expect(cap(supervisorConSet({ operarCaja: true }), cajaDe(LAURA, 7n))).toEqual({
        consultar: true,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: true,
      });
    });

    it("supervisión solo de consulta: consulta y nada más", () => {
      expect(
        cap(supervisorConSet({ cierreExcepcional: false }), cajaDe(LAURA, 7n)),
      ).toEqual({
        consultar: true,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: false,
      });
    });

    it("ADMINISTRADOR titular opera y cierra ordinariamente además de supervisar; sobre la de otro solo supervisa", () => {
      const admin = aut(LAURA, {
        esAdministrador: true,
        supervisarConsulta: true,
        cierreExcepcional: true,
      });
      expect(cap(admin, cajaDe(LAURA, 7n))).toEqual({
        consultar: true,
        operar: true,
        cerrarOrdinariamente: true,
        cerrarExcepcionalmente: true,
      });
      expect(cap(admin, cajaDe(SOFIA, 8n))).toEqual({
        consultar: true,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: true,
      });
    });

    it("CAJA2-RN-05: una caja ya cerrada solo se puede consultar", () => {
      const cerrada = cajaDe(LAURA, 7n) as unknown as Record<string, unknown>;
      expect(
        cap(
          aut(LAURA, { cierreExcepcional: true }),
          { ...cerrada, FechaCierre: new Date(), UsuarioCierreId: LAURA } as unknown as CajaAbierta,
        ),
      ).toEqual({
        consultar: true,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: false,
      });
    });
  });
});

describe("consultarCajaPorId — lectura de una caja puntual sin locks (CAJA-002 T04)", () => {
  const LAURA = RESPONSABLE;
  const SOFIA = OPERADOR;
  const cajaLaura = (over: Record<string, unknown> = {}) =>
    caja({ Id: 7n, ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: LAURA, ...over });
  const supervisor = (over: Partial<AutorizacionCaja> = {}) =>
    aut(SUPERVISOR, {
      consultarCaja: false,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
      ...over,
    });
  const pedir = (tx: unknown, usuarioId: bigint, cajaId: bigint = 7n) =>
    consultarCajaPorId(tx as never, { tenantId: 1, usuarioId, cajaId });

  it("supervisor ve la caja de Laura: ABIERTA, consulta y cierre excepcional, sin operar", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisor(), [String(LAURA)]: aut(LAURA) },
      cajas: [cajaLaura()],
    });

    const sesion = await pedir(tx, SUPERVISOR);

    expect(sesion.estado).toBe("ABIERTA");
    expect(sesion.caja?.Id).toBe(7n);
    expect(sesion.esResponsable).toBe(false);
    expect(sesion.suspendida).toBe(false);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
  });

  it("filtra por comercio y por id, y autoriza contra la sucursal DE LA CAJA, sin tomar ningún lock", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisor(), [String(LAURA)]: aut(LAURA) },
      cajas: [cajaLaura({ SucursalId: 555n })],
    });

    await pedir(tx, SUPERVISOR);

    const where = (tx.caja.findFirst.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0]
      .where;
    expect(where).toMatchObject({ Id: 7n, TenantId: 1n, EstaEliminado: false });
    expect(vi.mocked(resolverAutorizacionCaja).mock.calls[0][1]).toEqual({
      tenantId: 1,
      usuarioId: SUPERVISOR,
      sucursalId: 555n,
    });
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("caja inexistente o de otro comercio: 404", async () => {
    const tx = crearTx({ usuarios: { [String(SUPERVISOR)]: supervisor() }, cajas: [] });

    const e = await rechazo(pedir(tx, SUPERVISOR, 999n));

    expect(handleError(e).status).toBe(404);
    expect(vi.mocked(resolverAutorizacionCaja)).not.toHaveBeenCalled();
  });

  it("escenario 26: sucursal no autorizada para el usuario: 403 'No tenés acceso habilitado a esta sucursal.'", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisor(REVOCADA) },
      cajas: [cajaLaura()],
    });

    const e = await rechazo(pedir(tx, SUPERVISOR));

    expect(handleError(e).status).toBe(403);
    expect(e.message).toBe("No tenés acceso habilitado a esta sucursal.");
  });

  it("escenarios 8 y 20: otro cajero (caja:get/set, sin supervisión) pidiendo la caja de Laura: 403 sin permiso", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA), [String(LAURA)]: aut(LAURA) },
      cajas: [cajaLaura()],
    });

    const e = await rechazo(pedir(tx, SOFIA));

    expect(handleError(e).status).toBe(403);
    expect(e.message).toBe("Permiso insuficiente para ejecutar esta acción.");
  });

  it("el titular consulta su propia caja y puede operarla y cerrarla ordinariamente", async () => {
    const tx = crearTx({
      usuarios: { [String(LAURA)]: aut(LAURA) },
      cajas: [cajaLaura()],
    });

    const sesion = await pedir(tx, LAURA);

    expect(sesion.esResponsable).toBe(true);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: true,
      cerrarOrdinariamente: true,
      cerrarExcepcionalmente: false,
    });
  });

  it("escenario 23: titular revocado visto por el supervisor: SUSPENDIDA, y el supervisor igual cierra excepcionalmente", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisor(), [String(LAURA)]: aut(LAURA, REVOCADA) },
      cajas: [cajaLaura()],
    });

    const sesion = await pedir(tx, SUPERVISOR);

    expect(sesion.suspendida).toBe(true);
    expect(sesion.capacidades.operar).toBe(false);
    expect(sesion.capacidades.cerrarExcepcionalmente).toBe(true);
    // el titular se lee sin tomar sus locks
    const [, txTitular] = vi.mocked(resolverAutorizacionCaja).mock.calls.map((c) => c[0]);
    expect(txTitular).not.toBe(tx);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("caja cerrada: estado CERRADA y solo consulta (no se reabre ni recibe escrituras)", async () => {
    const tx = crearTx({
      usuarios: { [String(SUPERVISOR)]: supervisor() },
      cajas: [cajaLaura({ FechaCierre: new Date("2026-12-01T12:00:00Z"), UsuarioCierreId: LAURA })],
    });

    const sesion = await pedir(tx, SUPERVISOR);

    expect(sesion.estado).toBe("CERRADA");
    expect(sesion.suspendida).toBe(false);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("funciona igual con cajas de TURNO_UNICO y COMPARTIDA (capacidades de esas modalidades)", async () => {
    const tx = crearTx({
      usuarios: { [String(SOFIA)]: aut(SOFIA), [String(LAURA)]: aut(LAURA) },
      cajas: [caja({ Id: 7n, ModalidadCaja: "COMPARTIDA" })],
    });

    const sesion = await pedir(tx, SOFIA);

    expect(sesion.estado).toBe("ABIERTA");
    expect(sesion.capacidades.operar).toBe(true);
    expect(sesion.capacidades.cerrarOrdinariamente).toBe(false);
  });
});

describe("calcularCapacidades (pura)", () => {
  it("sin caja solo consulta", () => {
    expect(
      calcularCapacidades({
        autorizacion: aut(OPERADOR),
        caja: null,
        responsableHabilitado: true,
      }),
    ).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("COMPARTIDA con responsable no habilitado: operar false", () => {
    expect(
      calcularCapacidades({
        autorizacion: aut(OPERADOR),
        caja: caja({ ModalidadCaja: "COMPARTIDA" }),
        responsableHabilitado: false,
      }).operar,
    ).toBe(false);
  });
});

describe("consultarSesionCaja — lectura sin locks", () => {
  it("no toma ningún lock (ni el exclusivo de sucursal ni los de autorización) y no usa transacción", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja({ ModalidadCaja: "TURNO_UNICO" })],
    });

    const sesion = await consultarSesionCaja(tx as never, params());

    expect(bloquearClave).not.toHaveBeenCalled();
    // el cliente que recibe la autorización no puede tomar locks: $executeRaw es un no-op
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(vi.mocked(resolverAutorizacionCaja).mock.calls[0][0]).not.toBe(tx);
    expect(sesion.caja?.Id).toBe(7n);
    expect(sesion.capacidades.consultar).toBe(true);
  });

  it("calcula las mismas capacidades que la variante con locks (COMPARTIDA suspendida)", async () => {
    const tx = crearTx({
      usuarios: {
        [String(OPERADOR)]: aut(OPERADOR),
        [String(RESPONSABLE)]: aut(RESPONSABLE, REVOCADA),
      },
      cajas: [caja({ ModalidadCaja: "COMPARTIDA" })],
    });

    const sesion = await consultarSesionCaja(tx as never, params());

    expect(sesion.suspendida).toBe(true);
    expect(sesion.capacidades.operar).toBe(false);
    expect(bloquearClave).not.toHaveBeenCalled();
  });
});

describe("exigirCajaParaEscritura", () => {
  const status = (e: unknown) => handleError(e).status;

  it("TURNO_UNICO, responsable: devuelve la sesión con la caja", async () => {
    const tx = crearTx({
      usuarios: { [String(RESPONSABLE)]: aut(RESPONSABLE) },
      cajas: [caja({ ModalidadCaja: "TURNO_UNICO" })],
    });

    const sesion = await exigirCajaParaEscritura(tx as never, params(RESPONSABLE));

    expect(sesion.caja.Id).toBe(7n);
    expect(sesion.modalidad).toBe("TURNO_UNICO");
    // usa los locks del resolver: sucursal COMPARTIDO (D1, modo "escritura")
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(tx, "caja:1:100");
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("sin permiso para operar la sucursal: 403, aun sin caja (no revela su estado)", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR, { operarCaja: false }) } });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(403);
  });

  it("sin caja abierta en la sucursal: 409", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(409);
    expect(e.message).toContain("No hay una caja abierta");
  });

  it("POR_USUARIO con caja propia: devuelve la sesión con SU caja (aunque otro tenga la suya abierta)", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [
        caja({ Id: 7n, ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: RESPONSABLE }),
        caja({ Id: 8n, ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: OPERADOR }),
      ],
    });

    const sesion = await exigirCajaParaEscritura(tx as never, params(OPERADOR));

    expect(sesion.caja.Id).toBe(8n);
    expect(sesion.modalidad).toBe("POR_USUARIO");
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(tx, "caja:1:100");
  });

  it("escenario 9: POR_USUARIO sin caja propia pero con la de otro abierta: 409 'Abrí tu caja', sin imputar a la ajena", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: RESPONSABLE })],
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params(OPERADOR)));

    expect(status(e)).toBe(409);
    expect(e.message).toBe("No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.");
    // ya sabe la modalidad por las cajas abiertas: no lee la configuración
    expect(tx.sucursal.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["la sucursal tiene override POR_USUARIO", { modalidadSucursal: "POR_USUARIO" }],
    ["la sucursal hereda POR_USUARIO del comercio", { modalidadComercio: "POR_USUARIO" }],
  ])("POR_USUARIO sin ninguna caja abierta (%s): 409 'Abrí tu caja'", async (_n, cfg) => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) }, ...cfg });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(409);
    expect(e.message).toBe("No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.");
  });

  it("COMPARTIDA / TURNO_UNICO sin ninguna caja abierta: sigue el mensaje de la sucursal", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      modalidadComercio: "COMPARTIDA",
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(e.message).toBe("No hay una caja abierta en esta sucursal");
  });

  it("escenario 23: titular POR_USUARIO sin caja:set: 403 por permiso (aunque su caja siga abierta)", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR, { operarCaja: false }) },
      cajas: [caja({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: OPERADOR })],
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(403);
  });

  it("POR_USUARIO: el permiso de dominio también se exige", async () => {
    const mk = () =>
      crearTx({
        usuarios: { [String(OPERADOR)]: aut(OPERADOR, { permisos: [] }) },
        cajas: [caja({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: OPERADOR })],
      });

    const e = await rechazo(
      exigirCajaParaEscritura(mk() as never, params(), { permisoDominio: "ventas:set" }),
    );

    expect(status(e)).toBe(403);
  });

  it("TURNO_UNICO y no es el responsable: 403 con el nombre del responsable", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja({ ModalidadCaja: "TURNO_UNICO" })],
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(403);
    expect(e.message).toContain("Rosa Díaz");
    expect(e.details).toEqual({ motivo: "NO_ES_RESPONSABLE" });
  });

  it("COMPARTIDA: otro operador puede escribir", async () => {
    const tx = crearTx({
      usuarios: {
        [String(OPERADOR)]: aut(OPERADOR),
        [String(RESPONSABLE)]: aut(RESPONSABLE),
      },
      cajas: [caja({ ModalidadCaja: "COMPARTIDA" })],
    });

    const sesion = await exigirCajaParaEscritura(tx as never, params());

    expect(sesion.esResponsable).toBe(false);
    expect(sesion.capacidades.operar).toBe(true);
  });

  it("COMPARTIDA con el responsable revocado: 403 de sesión suspendida para quien opere", async () => {
    const tx = crearTx({
      usuarios: {
        [String(OPERADOR)]: aut(OPERADOR),
        [String(RESPONSABLE)]: aut(RESPONSABLE, REVOCADA),
      },
      cajas: [caja({ ModalidadCaja: "COMPARTIDA" })],
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(403);
    expect(e.details).toEqual({ motivo: "SESION_SUSPENDIDA" });
  });

  it("permiso de dominio: sin él 403; con él pasa; ADMINISTRADOR lo tiene siempre", async () => {
    const mk = (a: AutorizacionCaja) =>
      crearTx({
        usuarios: { [String(RESPONSABLE)]: a },
        cajas: [caja({ ModalidadCaja: "TURNO_UNICO" })],
      });

    const sin = mk(aut(RESPONSABLE, { permisos: [] }));
    expect(
      status(await rechazo(exigirCajaParaEscritura(sin as never, params(RESPONSABLE), { permisoDominio: "ventas:set" }))),
    ).toBe(403);

    const con = mk(aut(RESPONSABLE, { permisos: ["ventas:set"] }));
    await expect(
      exigirCajaParaEscritura(con as never, params(RESPONSABLE), { permisoDominio: "ventas:set" }),
    ).resolves.toBeDefined();

    const admin = mk(aut(RESPONSABLE, { esAdministrador: true }));
    await expect(
      exigirCajaParaEscritura(admin as never, params(RESPONSABLE), { permisoDominio: "ventas:set" }),
    ).resolves.toBeDefined();
  });
});

describe("nombreResponsable", () => {
  it("usa nombre y apellido de la persona (objeto o arreglo) y si no el usuario", () => {
    expect(nombreResponsable(caja())).toBe("Rosa Díaz");
    expect(
      nombreResponsable(
        caja({
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
            Id: 1n,
            Nombre: "rosa",
            Persona_Empleado: [{ Persona: { Nombre: "Rosa", Apellido: "Díaz" } }],
          },
        }),
      ),
    ).toBe("Rosa Díaz");
    expect(
      nombreResponsable(
        caja({
          Usuario_Caja_UsuarioAperturaIdToUsuario: { Id: 1n, Nombre: "rosa", Persona_Empleado: null },
        }),
      ),
    ).toBe("rosa");
    expect(nombreResponsable(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Locks D1 (SPEC-CAJA-002 T03): escrituras con el lock de sucursal compartido; apertura
// y cierre (modo por defecto) exclusivos.
// ---------------------------------------------------------------------------
describe("Locks D1 (CAJA-002 T03)", () => {
  it("D1 (T03): exigirCajaParaEscritura toma caja:{t}:{s} COMPARTIDO: ni un solo lock exclusivo sobre caja:", async () => {
    const tx = crearTx({
      usuarios: { [String(RESPONSABLE)]: aut(RESPONSABLE) },
      cajas: [caja({ ModalidadCaja: "TURNO_UNICO" })],
    });

    await exigirCajaParaEscritura(tx as never, params(RESPONSABLE));

    expect(bloquearClaveCompartida).toHaveBeenCalledTimes(1);
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(tx, "caja:1:100");
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("D1 (T03): el tercer parámetro (modo) es opcional: el resolver sigue declarando 2 obligatorios y por defecto es exclusivo", () => {
    // length no cuenta los parámetros con valor por defecto
    expect(resolverSesionCaja.length).toBe(2);
    expect(exigirCajaParaEscritura.length).toBe(2);
  });

  it("D1 (T03): dos escrituras de operadores distintos de COMPARTIDA toman el MISMO lock de sucursal en modo compartido (no se esperan entre sí)", async () => {
    const mk = () =>
      crearTx({
        usuarios: {
          [String(OPERADOR)]: aut(OPERADOR),
          [String(RESPONSABLE)]: aut(RESPONSABLE),
        },
        cajas: [caja({ ModalidadCaja: "COMPARTIDA" })],
      });

    await exigirCajaParaEscritura(mk() as never, params(OPERADOR));
    await exigirCajaParaEscritura(mk() as never, params(RESPONSABLE));

    expect(vi.mocked(bloquearClaveCompartida).mock.calls.map((c) => c[1])).toEqual([
      "caja:1:100",
      "caja:1:100",
    ]);
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("D1 (T03): una escritura rechazada por falta de permiso igual tomó el lock compartido antes de decidir (orden global intacto)", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR, { operarCaja: false }) } });

    await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(orden.indexOf(`autorizacion:${OPERADOR}`)).toBeLessThan(
      orden.indexOf("caja.findMany"),
    );
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(tx, "caja:1:100");
  });
});

describe("titularesHabilitados (SPEC-CAJA-002 T08)", () => {
  it("devuelve sólo los titulares que siguen pudiendo operar, sin tomar sus locks", async () => {
    const tx = crearTx({
      usuarios: {
        [String(OPERADOR)]: aut(OPERADOR),
        [String(RESPONSABLE)]: aut(RESPONSABLE, REVOCADA),
      },
    });

    const habilitados = await titularesHabilitados(tx as never, {
      tenantId: 1,
      titulares: [
        { usuarioId: OPERADOR, sucursalId: S },
        { usuarioId: RESPONSABLE, sucursalId: S },
      ],
    });

    expect(Array.from(habilitados)).toEqual([claveTitular(OPERADOR, S)]);
    // lectura informativa: los locks de autorización son no-op y no hay locks de sucursal
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
  });

  it("lee cada par (titular, sucursal) una sola vez aunque tenga varias cajas", async () => {
    const tx = crearTx({ usuarios: { [String(OPERADOR)]: aut(OPERADOR) } });

    await titularesHabilitados(tx as never, {
      tenantId: 1,
      titulares: [
        { usuarioId: OPERADOR, sucursalId: S },
        { usuarioId: OPERADOR, sucursalId: S },
        { usuarioId: OPERADOR, sucursalId: 200n },
      ],
    });

    expect(vi.mocked(resolverAutorizacionCaja)).toHaveBeenCalledTimes(2);
  });

  it("sin titulares no consulta nada", async () => {
    const tx = crearTx({ usuarios: {} });

    const habilitados = await titularesHabilitados(tx as never, { tenantId: 1, titulares: [] });

    expect(habilitados.size).toBe(0);
    expect(resolverAutorizacionCaja).not.toHaveBeenCalled();
  });

  it("sinLocks deja pasar las lecturas y anula $executeRaw", async () => {
    const tx = crearTx({ usuarios: {} });
    const lectura = sinLocks(tx as never) as unknown as typeof tx;

    expect(lectura.caja).toBe(tx.caja);
    expect(await lectura.$executeRaw(["lock"] as never)).toBe(0);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
