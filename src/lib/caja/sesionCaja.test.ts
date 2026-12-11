/**
 * Tests de la sesión de caja efectiva (CAJA-001 T06).
 * Sin PostgreSQL: se mockean los locks y la autorización (T04, con su propio test)
 * y se registra el orden de las llamadas. El `handleError` es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleError } from "@/lib/errors/handler";
import { AppErrorClass } from "@/lib/errors/types";
import { bloquearClave } from "@/lib/db/lock";
import {
  claveCajaConfig,
  claveCajaSucursal,
  calcularCapacidades,
  consultarSesionCaja,
  exigirCajaParaEscritura,
  nombreResponsable,
  resolverSesionCaja,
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
      findMany: vi.fn(async () => {
        orden.push("caja.findMany");
        return escenario.cajas ?? [];
      }),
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
  it("autorización (locks compartidos) → lock exclusivo caja:{t}:{s} → recién ahí lee la caja", async () => {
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

describe("capacidades — POR_USUARIO guardado (no disponible en etapa 1)", () => {
  it("solo se puede consultar: ni opera ni cierra, y queda marcada como no disponible", async () => {
    const tx = crearTx({
      usuarios: {
        [String(RESPONSABLE)]: aut(RESPONSABLE, {
          esAdministrador: true,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
      },
      cajas: [caja({ ModalidadCaja: "POR_USUARIO" })],
    });

    const sesion = await resolverSesionCaja(tx as never, params(RESPONSABLE));

    expect(sesion.modalidad).toBe("POR_USUARIO");
    expect(sesion.modalidadDisponible).toBe(false);
    expect(sesion.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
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
    // usa los locks del resolver: sucursal exclusivo
    expect(bloquearClave).toHaveBeenCalledWith(tx, "caja:1:100");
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

  it("modalidad POR_USUARIO guardada: 409 (no disponible)", async () => {
    const tx = crearTx({
      usuarios: { [String(OPERADOR)]: aut(OPERADOR) },
      cajas: [caja({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: OPERADOR })],
    });

    const e = await rechazo(exigirCajaParaEscritura(tx as never, params()));

    expect(status(e)).toBe(409);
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
