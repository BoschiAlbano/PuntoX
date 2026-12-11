/**
 * Tests de la autorización efectiva de caja (CAJA-001 T04).
 * No hay PostgreSQL: se usa un `tx` falso con datos en memoria que respeta el
 * filtro por tenant, y se registra el orden de locks y lecturas.
 */
import { describe, it, expect } from "vitest";
import {
  claveAuthRol,
  claveAuthUsuario,
  exigirCapacidad,
  permisoDeDominio,
  resolverAutorizacionCaja,
  type AutorizacionCaja,
} from "./autorizacionCaja";

type Tipo = "SUPERADMIN" | "ADMINISTRADOR" | "EMPLEADO";

interface PerfilFalso {
  Id: bigint;
  TenantId: bigint;
  Tipo: Tipo;
  EstaEliminado: boolean;
  permisos: { Clave: string; EstaEliminado?: boolean }[];
}

interface Datos {
  usuarios: { Id: bigint; TenantId: bigint; EstaBloqueado: boolean; EstaEliminado: boolean }[];
  perfiles: PerfilFalso[];
  perfilUsuario: { Perfil_Id: bigint; Usuario_Id: bigint; TenantId: bigint }[];
  sucursales: { Id: bigint; TenantId: bigint; EstaActiva: boolean; EstaEliminado: boolean }[];
  usuarioSucursal: { UsuarioId: bigint; SucursalId: bigint; TenantId: bigint }[];
}

const T = 1n; // comercio
const U = 10n; // usuario
const S = 100n; // sucursal

/** Escenario base: usuario activo del comercio con acceso a una sucursal activa. */
function base(): Datos {
  return {
    usuarios: [{ Id: U, TenantId: T, EstaBloqueado: false, EstaEliminado: false }],
    perfiles: [],
    perfilUsuario: [],
    sucursales: [{ Id: S, TenantId: T, EstaActiva: true, EstaEliminado: false }],
    usuarioSucursal: [{ UsuarioId: U, SucursalId: S, TenantId: T }],
  };
}

/** Agrega un rol al usuario con las claves indicadas. */
function conRol(
  d: Datos,
  id: bigint,
  claves: string[],
  extra: Partial<PerfilFalso> = {},
  usuarioId: bigint = U,
) {
  d.perfiles.push({
    Id: id,
    TenantId: T,
    Tipo: "EMPLEADO",
    EstaEliminado: false,
    permisos: claves.map((Clave) => ({ Clave })),
    ...extra,
  });
  d.perfilUsuario.push({ Perfil_Id: id, Usuario_Id: usuarioId, TenantId: T });
  return d;
}

/**
 * `tx` falso. `eventos` guarda, en orden, cada lock ("lock:<modo>:<clave>") y cada
 * lectura ("leer:<tabla>"). `alBloquear(n)` corre después del n-ésimo lock para
 * simular un cambio confirmado mientras se esperaba el lock.
 */
function crearTx(datos: Datos, alBloquear?: (n: number, d: Datos) => void) {
  const eventos: string[] = [];
  let locks = 0;
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray, clave: string) => {
      const sql = strings.join("?");
      const modo = sql.includes("pg_advisory_xact_lock_shared") ? "compartido" : "exclusivo";
      eventos.push(`lock:${modo}:${clave}`);
      locks += 1;
      alBloquear?.(locks, datos);
      return 1;
    },
    perfilUsuario: {
      findMany: async ({ where }: any) => {
        eventos.push("leer:perfilUsuario");
        return datos.perfilUsuario
          .filter((pu) => pu.Usuario_Id === where.Usuario_Id && pu.TenantId === where.TenantId)
          .map((pu) => ({ Perfil_Id: pu.Perfil_Id }));
      },
    },
    usuario: {
      findFirst: async ({ where }: any) => {
        eventos.push("leer:usuario");
        const u = datos.usuarios.find(
          (x) =>
            x.Id === where.Id && x.TenantId === where.TenantId && x.EstaEliminado === where.EstaEliminado,
        );
        if (!u) return null;
        return {
          Id: u.Id,
          EstaBloqueado: u.EstaBloqueado,
          PerfilUsuario: datos.perfilUsuario
            .filter((pu) => pu.Usuario_Id === u.Id && pu.TenantId === where.TenantId)
            .map((pu) => {
              const p = datos.perfiles.find((x) => x.Id === pu.Perfil_Id)!;
              return {
                Perfiles: {
                  Id: p.Id,
                  Tipo: p.Tipo,
                  TenantId: p.TenantId,
                  EstaEliminado: p.EstaEliminado,
                  PerfilPermiso: p.permisos.map((pe) => ({
                    Permiso: { Clave: pe.Clave, EstaEliminado: pe.EstaEliminado ?? false },
                  })),
                },
              };
            }),
        };
      },
    },
    sucursal: {
      findFirst: async ({ where }: any) => {
        eventos.push("leer:sucursal");
        const s = datos.sucursales.find(
          (x) =>
            x.Id === where.Id && x.TenantId === where.TenantId && x.EstaEliminado === where.EstaEliminado,
        );
        return s ? { Id: s.Id, EstaActiva: s.EstaActiva } : null;
      },
    },
    usuarioSucursal: {
      count: async ({ where }: any) => {
        eventos.push("leer:usuarioSucursal");
        return datos.usuarioSucursal.filter(
          (x) =>
            x.UsuarioId === where.UsuarioId &&
            x.SucursalId === where.SucursalId &&
            x.TenantId === where.TenantId,
        ).length;
      },
    },
  };
  return { tx, eventos };
}

async function resolver(
  datos: Datos,
  params: { tenantId?: number; usuarioId?: number; sucursalId?: number } = {},
) {
  const { tx, eventos } = crearTx(datos);
  const r = await resolverAutorizacionCaja(tx as any, {
    tenantId: params.tenantId ?? Number(T),
    usuarioId: params.usuarioId ?? Number(U),
    sucursalId: params.sucursalId ?? Number(S),
  });
  return { r, eventos };
}

const sinCapacidades = (r: AutorizacionCaja) => ({
  consultarCaja: r.consultarCaja,
  operarCaja: r.operarCaja,
  supervisarConsulta: r.supervisarConsulta,
  cierreExcepcional: r.cierreExcepcional,
});
const TODO_FALSE = {
  consultarCaja: false,
  operarCaja: false,
  supervisarConsulta: false,
  cierreExcepcional: false,
};

describe("claves de lock", () => {
  it("usan el formato del plan", () => {
    expect(claveAuthUsuario(1n, 10)).toBe("auth-usuario:1:10");
    expect(claveAuthRol(1, 3n)).toBe("auth-rol:1:3");
  });
});

describe("resolverAutorizacionCaja — orden y modo de los locks", () => {
  it("toma auth-usuario antes que los roles, roles ascendentes, todo en modo COMPARTIDO", async () => {
    const d = base();
    conRol(d, 9n, ["caja:set"]);
    conRol(d, 3n, ["caja:get"]);
    conRol(d, 5n, []);
    const { r, eventos } = await resolver(d);

    const locks = eventos.filter((e) => e.startsWith("lock:"));
    expect(locks).toEqual([
      "lock:compartido:auth-usuario:1:10",
      "lock:compartido:auth-rol:1:3",
      "lock:compartido:auth-rol:1:5",
      "lock:compartido:auth-rol:1:9",
    ]);
    expect(r.rolesIds).toEqual([3n, 5n, 9n]);
  });

  it("un rol repetido se bloquea una sola vez", async () => {
    const d = base();
    conRol(d, 4n, []);
    d.perfilUsuario.push({ Perfil_Id: 4n, Usuario_Id: U, TenantId: T });
    const { eventos } = await resolver(d);
    expect(eventos.filter((e) => e.startsWith("lock:compartido:auth-rol"))).toHaveLength(1);
  });

  it("sin roles solo bloquea al usuario", async () => {
    const { eventos } = await resolver(base());
    expect(eventos.filter((e) => e.startsWith("lock:"))).toEqual([
      "lock:compartido:auth-usuario:1:10",
    ]);
  });

  it("no toma el lock de sucursal ni ningún lock exclusivo", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    const { eventos } = await resolver(d);
    expect(eventos.some((e) => e.startsWith("lock:exclusivo"))).toBe(false);
    expect(eventos.some((e) => e.includes("lock:") && e.includes(":caja:"))).toBe(false);
  });

  it("lee los roles para saber qué bloquear DESPUÉS del lock de usuario", async () => {
    const d = base();
    conRol(d, 3n, []);
    const { eventos } = await resolver(d);
    expect(eventos[0]).toBe("lock:compartido:auth-usuario:1:10");
    expect(eventos[1]).toBe("leer:perfilUsuario");
  });

  it("la relectura de usuario, permisos y sucursal ocurre DESPUÉS de todos los locks", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    conRol(d, 5n, []);
    const { eventos } = await resolver(d);

    const ultimoLock = eventos.map((e) => e.startsWith("lock:")).lastIndexOf(true);
    for (const lectura of ["leer:usuario", "leer:sucursal", "leer:usuarioSucursal"]) {
      expect(eventos.indexOf(lectura)).toBeGreaterThan(ultimoLock);
    }
  });

  it("decide con lo que hay después de bloquear: una revocación confirmada durante la espera se respeta", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    // Al obtener el lock del rol, la revocación (que lo tenía exclusivo) ya confirmó.
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.perfiles[0].permisos = [];
    });
    const r = await resolverAutorizacionCaja(tx as any, {
      tenantId: T,
      usuarioId: U,
      sucursalId: S,
    });
    expect(r.operarCaja).toBe(false);
    expect(r.permisos).toEqual([]);
  });

  it("lo mismo con un usuario bloqueado mientras se esperaba su lock", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 1) datos.usuarios[0].EstaBloqueado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("si aparece un rol que no se bloqueó, corta con 409 en vez de decidir sin protección", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) conRol(datos, 7n, ["caja:set"]);
    });
    await expect(
      resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("acepta ids como number o bigint", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    const { tx } = crearTx(d);
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: 1, usuarioId: 10n, sucursalId: 100 });
    expect(r.operarCaja).toBe(true);
    expect(r.tenantId).toBe(1n);
  });
});

describe("resolverAutorizacionCaja — consulta y operación", () => {
  it("caja:get permite consultar pero no operar", async () => {
    const d = conRol(base(), 3n, ["caja:get"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual({ ...TODO_FALSE, consultarCaja: true });
  });

  it("caja:set permite operar pero no consultar (no hay consulta implícita)", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual({ ...TODO_FALSE, operarCaja: true });
  });

  it("caja:page sola no da ninguna capacidad", async () => {
    const d = conRol(base(), 3n, ["caja:page"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("junta los permisos de varios roles, sin duplicados, ignorando los eliminados", async () => {
    const d = base();
    conRol(d, 3n, ["caja:get", "ventas:set"]);
    conRol(d, 4n, ["caja:get"]);
    d.perfiles[1].permisos.push({ Clave: "caja:set", EstaEliminado: true });
    const { r } = await resolver(d);
    expect(r.permisos.sort()).toEqual(["caja:get", "ventas:set"]);
    expect(r.operarCaja).toBe(false);
  });

  it("normaliza las claves legacy con guión (caja-set → caja:set)", async () => {
    const d = conRol(base(), 3n, ["caja-set"]);
    const { r } = await resolver(d);
    expect(r.operarCaja).toBe(true);
  });

  it("un rol eliminado no aporta permisos", async () => {
    const d = conRol(base(), 3n, ["caja:set"], { EstaEliminado: true });
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("un rol de otro comercio no aporta permisos", async () => {
    const d = conRol(base(), 3n, ["caja:set"], { TenantId: 2n });
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });
});

describe("resolverAutorizacionCaja — supervisión (caja_supervision)", () => {
  it("solo page: navegación, sin consulta ni cierre", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:page"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("page + get: consulta, sin cierre excepcional", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:page", "caja_supervision:get"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual({ ...TODO_FALSE, supervisarConsulta: true });
  });

  it("get sin page no alcanza para consultar", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:get"]);
    const { r } = await resolver(d);
    expect(r.supervisarConsulta).toBe(false);
  });

  it("page + get + set: consulta y cierre excepcional, pero no opera ni consulta caja", async () => {
    const d = conRol(base(), 3n, [
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
    ]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual({
      ...TODO_FALSE,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("page + set sin get: no hay cierre excepcional", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:page", "caja_supervision:set"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("solo caja_supervision:set no da consulta ni operación ni cierre", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:set"]);
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
    expect(permisoDeDominio(r, "caja_supervision:set")).toBe(false);
  });

  it("la supervisión también exige acceso a la sucursal", async () => {
    const d = conRol(base(), 3n, [
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
    ]);
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });
});

describe("resolverAutorizacionCaja — ADMINISTRADOR y SUPERADMIN", () => {
  it("ADMINISTRADOR del comercio supervisa y cierra sin ningún permiso asignado ni UsuarioSucursal", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(r.esAdministrador).toBe(true);
    expect(r.esSuperAdmin).toBe(false);
    expect(r.accesoSucursal).toBe(true);
    expect(sinCapacidades(r)).toEqual({
      consultarCaja: true,
      operarCaja: true,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("SUPERADMIN tiene las mismas capacidades que ADMINISTRADOR en el comercio", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "SUPERADMIN" });
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(true);
    expect(r.esAdministrador).toBe(false);
    expect(sinCapacidades(r)).toEqual({
      consultarCaja: true,
      operarCaja: true,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("un SUPERADMIN con perfil global (de otro tenant) sigue siéndolo en su comercio", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "SUPERADMIN", TenantId: 99n });
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(true);
  });

  it("administrador de OTRO comercio: el usuario no existe en el tenant pedido, sin capacidades", async () => {
    const d = base();
    d.usuarios = [{ Id: 20n, TenantId: 2n, EstaBloqueado: false, EstaEliminado: false }];
    d.perfiles.push({
      Id: 8n,
      TenantId: 2n,
      Tipo: "ADMINISTRADOR",
      EstaEliminado: false,
      permisos: [],
    });
    d.perfilUsuario.push({ Perfil_Id: 8n, Usuario_Id: 20n, TenantId: 2n });
    const { r } = await resolver(d, { usuarioId: 20 }); // tenant 1
    expect(r.usuarioActivo).toBe(false);
    expect(r.esAdministrador).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("un perfil ADMINISTRADOR de otro comercio asignado al usuario no lo vuelve administrador", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR", TenantId: 2n });
    const { r } = await resolver(d);
    expect(r.esAdministrador).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("un perfil ADMINISTRADOR eliminado no cuenta", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR", EstaEliminado: true });
    const { r } = await resolver(d);
    expect(r.esAdministrador).toBe(false);
  });

  it("administrador bloqueado no tiene capacidades", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.usuarios[0].EstaBloqueado = true;
    const { r } = await resolver(d);
    expect(r.esAdministrador).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("administrador sobre una sucursal de otro comercio: sin capacidades", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.sucursales.push({ Id: 200n, TenantId: 2n, EstaActiva: true, EstaEliminado: false });
    const { r } = await resolver(d, { sucursalId: 200 });
    expect(r.sucursalDelTenant).toBe(false);
    expect(r.accesoSucursal).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });
});

describe("resolverAutorizacionCaja — usuario y sucursal", () => {
  const cajero = () => conRol(base(), 3n, ["caja:get", "caja:set"]);

  it("caso permitido: cajero con caja:get y caja:set, con acceso a la sucursal", async () => {
    const { r } = await resolver(cajero());
    expect(r.usuarioActivo).toBe(true);
    expect(r.accesoSucursal).toBe(true);
    expect(sinCapacidades(r)).toEqual({ ...TODO_FALSE, consultarCaja: true, operarCaja: true });
  });

  it("usuario bloqueado: sin capacidades", async () => {
    const d = cajero();
    d.usuarios[0].EstaBloqueado = true;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("usuario eliminado: sin capacidades", async () => {
    const d = cajero();
    d.usuarios[0].EstaEliminado = true;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("usuario de otro comercio: sin capacidades", async () => {
    const d = cajero();
    d.usuarios[0].TenantId = 2n;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("usuario inexistente: sin capacidades y sin permisos", async () => {
    const { r } = await resolver(cajero(), { usuarioId: 999 });
    expect(r.usuarioActivo).toBe(false);
    expect(r.permisos).toEqual([]);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("sin acceso a la sucursal (UsuarioSucursal revocado): sin capacidades", async () => {
    const d = cajero();
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(r.accesoSucursal).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("acceso a OTRA sucursal no habilita ésta", async () => {
    const d = cajero();
    d.sucursales.push({ Id: 101n, TenantId: T, EstaActiva: true, EstaEliminado: false });
    d.usuarioSucursal = [{ UsuarioId: U, SucursalId: 101n, TenantId: T }];
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("sucursal de otro comercio: sin capacidades aunque exista un UsuarioSucursal", async () => {
    const d = cajero();
    d.sucursales = [{ Id: S, TenantId: 2n, EstaActiva: true, EstaEliminado: false }];
    const { r } = await resolver(d);
    expect(r.sucursalDelTenant).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("sucursal inexistente: sin capacidades", async () => {
    const { r } = await resolver(cajero(), { sucursalId: 555 });
    expect(r.sucursalDelTenant).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("sucursal eliminada: sin capacidades", async () => {
    const d = cajero();
    d.sucursales[0].EstaEliminado = true;
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("sucursal inactiva: no se opera, pero se puede consultar y supervisar (cierre excepcional queda disponible)", async () => {
    const d = conRol(base(), 4n, [
      "caja:get",
      "caja:set",
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
    ]);
    d.sucursales[0].EstaActiva = false;
    const { r } = await resolver(d);
    expect(r.sucursalActiva).toBe(false);
    expect(sinCapacidades(r)).toEqual({
      consultarCaja: true,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("no lee UsuarioSucursal para ADMINISTRADOR (todas las sucursales del comercio)", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    const { eventos } = await resolver(d);
    expect(eventos).not.toContain("leer:usuarioSucursal");
  });
});

describe("permisoDeDominio y exigirCapacidad", () => {
  it("exige operarCaja Y el permiso funcional", async () => {
    const d = conRol(base(), 3n, ["caja:set", "ventas:set"]);
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "ventas:set")).toBe(true);
    expect(permisoDeDominio(r, "compras:set")).toBe(false);
  });

  it("el permiso de dominio solo no alcanza sin caja:set", async () => {
    const d = conRol(base(), 3n, ["ventas:set"]);
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "ventas:set")).toBe(false);
  });

  it("sin acceso a la sucursal se deniega aunque tenga ambos permisos", async () => {
    const d = conRol(base(), 3n, ["caja:set", "ventas:set"]);
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "ventas:set")).toBe(false);
  });

  it("ADMINISTRADOR y SUPERADMIN pasan cualquier permiso de dominio", async () => {
    for (const Tipo of ["ADMINISTRADOR", "SUPERADMIN"] as const) {
      const { r } = await resolver(conRol(base(), 3n, [], { Tipo }));
      expect(permisoDeDominio(r, "compras:set")).toBe(true);
    }
  });

  it("exigirCapacidad lanza 403 si falta y no hace nada si está", async () => {
    const d = conRol(base(), 3n, ["caja:get"]);
    const { r } = await resolver(d);
    expect(() => exigirCapacidad(r, "consultarCaja")).not.toThrow();
    expect(() => exigirCapacidad(r, "operarCaja")).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
    expect(() => exigirCapacidad(r, "cierreExcepcional", "No podés cerrar")).toThrowError(
      "No podés cerrar",
    );
  });
});

// ---------------------------------------------------------------------------
// Revisión desde la aceptación de T04 (spec §13.3 V4/R5, plan "Permisos efectivos"
// y "Locks, transacciones y conflictos"): lo que sigue completa los casos de
// revocación durante la espera, la combinación de roles y los límites de la
// supervisión, sin repetir los de arriba.
// ---------------------------------------------------------------------------

const SUPERVISION_COMPLETA = [
  "caja_supervision:page",
  "caja_supervision:get",
  "caja_supervision:set",
];

describe("orden de locks — casos borde", () => {
  it("los roles se ordenan numéricamente, no como texto (9 < 10 < 100)", async () => {
    const d = base();
    conRol(d, 100n, []);
    conRol(d, 9n, []);
    conRol(d, 10n, []);
    const { r, eventos } = await resolver(d);
    expect(r.rolesIds).toEqual([9n, 10n, 100n]);
    expect(eventos.filter((e) => e.startsWith("lock:"))).toEqual([
      "lock:compartido:auth-usuario:1:10",
      "lock:compartido:auth-rol:1:9",
      "lock:compartido:auth-rol:1:10",
      "lock:compartido:auth-rol:1:100",
    ]);
  });

  it("las claves de lock llevan el comercio: el mismo usuario/rol en otro tenant es otra clave", () => {
    expect(claveAuthUsuario(1n, 10n)).not.toBe(claveAuthUsuario(2n, 10n));
    expect(claveAuthRol(1n, 3n)).not.toBe(claveAuthRol(2n, 3n));
  });

  it("si el lock falla (timeout/deadlock) el error sube tal cual y no se decide nada", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx, eventos } = crearTx(d);
    const error = Object.assign(new Error("lock timeout"), { code: "55P03" });
    tx.$executeRaw = async () => {
      throw error;
    };
    await expect(
      resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S }),
    ).rejects.toBe(error);
    expect(eventos).toEqual([]); // ni siquiera se leyó el usuario
  });
});

describe("revocación confirmada mientras se espera el lock", () => {
  it("el rol se eliminó: deja de aportar permisos", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.perfiles[0].EstaEliminado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.permisos).toEqual([]);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("el permiso se dio de baja en el catálogo: deja de valer", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.perfiles[0].permisos[0].EstaEliminado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.operarCaja).toBe(false);
  });

  it("se le revocó el acceso a la sucursal: sin capacidades aunque conserve permisos", async () => {
    const d = conRol(base(), 3n, ["caja:get", "caja:set", ...SUPERVISION_COMPLETA]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.usuarioSucursal = [];
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.permisos).toContain("caja:set");
    expect(r.accesoSucursal).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("la sucursal se desactivó: no se opera más, pero se consulta y se supervisa", async () => {
    const d = conRol(base(), 3n, ["caja:get", "caja:set", ...SUPERVISION_COMPLETA]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.sucursales[0].EstaActiva = false;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(sinCapacidades(r)).toEqual({
      consultarCaja: true,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("la sucursal se dio de baja: sin capacidades", async () => {
    const d = conRol(base(), 3n, ["caja:get", "caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.sucursales[0].EstaEliminado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("le quitaron la asignación del rol (queda sin permisos pero el lock ya estaba tomado)", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.perfilUsuario = [];
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.permisos).toEqual([]);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("el rol ADMINISTRADOR pasó a ser común: pierde supervisión y acceso implícito a las sucursales", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.usuarioSucursal = [];
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 2) datos.perfiles[0].Tipo = "EMPLEADO";
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.esAdministrador).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("SUPERADMIN bloqueado durante la espera: sin capacidades", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "SUPERADMIN" });
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 1) datos.usuarios[0].EstaBloqueado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.esSuperAdmin).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("el usuario se eliminó durante la espera: sin capacidades", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx } = crearTx(d, (n, datos) => {
      if (n === 1) datos.usuarios[0].EstaEliminado = true;
    });
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });
});

describe("supervisión — límites con el resto de los permisos", () => {
  it("la supervisión completa no habilita operar ni consultar la caja propia", async () => {
    const d = conRol(base(), 3n, SUPERVISION_COMPLETA);
    const { r } = await resolver(d);
    expect(r.operarCaja).toBe(false);
    expect(r.consultarCaja).toBe(false);
    expect(r.cierreExcepcional).toBe(true);
  });

  it("supervisión completa + permiso de dominio SIN caja:set no alcanza para operar", async () => {
    const d = conRol(base(), 3n, [...SUPERVISION_COMPLETA, "ventas:set"]);
    const { r } = await resolver(d);
    expect(r.operarCaja).toBe(false);
    expect(permisoDeDominio(r, "ventas:set")).toBe(false);
  });

  it("supervisión completa + caja:set pero sin el permiso funcional: tampoco opera ese dominio", async () => {
    const d = conRol(base(), 3n, [...SUPERVISION_COMPLETA, "caja:set"]);
    const { r } = await resolver(d);
    expect(r.operarCaja).toBe(true);
    expect(permisoDeDominio(r, "ventas:set")).toBe(false);
    expect(permisoDeDominio(r, "compras:set")).toBe(false);
  });

  it("caja_supervision:set no sirve como permiso de dominio de nadie", async () => {
    const d = conRol(base(), 3n, ["caja:set", "caja_supervision:set"]);
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "gastos:set")).toBe(false);
  });

  it("los tres niveles pueden venir repartidos en roles distintos y se combinan", async () => {
    const d = base();
    conRol(d, 3n, ["caja_supervision:page"]);
    conRol(d, 4n, ["caja_supervision:get"]);
    conRol(d, 5n, ["caja_supervision:set"]);
    const { r } = await resolver(d);
    expect(r.supervisarConsulta).toBe(true);
    expect(r.cierreExcepcional).toBe(true);
    expect(r.operarCaja).toBe(false);
  });

  it("caja:set de un rol y permiso de dominio de otro se combinan para operar", async () => {
    const d = base();
    conRol(d, 3n, ["caja:set"]);
    conRol(d, 4n, ["ventas:set"]);
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "ventas:set")).toBe(true);
  });

  it("si el rol que daba page+get+set de supervisión está eliminado, no hay supervisión", async () => {
    const d = conRol(base(), 3n, SUPERVISION_COMPLETA, { EstaEliminado: true });
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("un rol de OTRO comercio con supervisión completa no concede nada", async () => {
    const d = conRol(base(), 3n, SUPERVISION_COMPLETA, { TenantId: 2n });
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("claves legacy con guión de supervisión también se normalizan", async () => {
    const d = conRol(base(), 3n, [
      "caja_supervision-page",
      "caja_supervision-get",
      "caja_supervision-set",
    ]);
    const { r } = await resolver(d);
    expect(r.cierreExcepcional).toBe(true);
  });

  it("un permiso nulo (relación rota) se ignora sin romper la resolución", async () => {
    const d = conRol(base(), 3n, ["caja:get"]);
    const { tx } = crearTx(d);
    const original = tx.usuario.findFirst;
    tx.usuario.findFirst = async (args: any) => {
      const u: any = await original(args);
      u.PerfilUsuario[0].Perfiles.PerfilPermiso.push({ Permiso: null });
      return u;
    };
    const r = await resolverAutorizacionCaja(tx as any, { tenantId: T, usuarioId: U, sucursalId: S });
    expect(r.permisos).toEqual(["caja:get"]);
    expect(r.consultarCaja).toBe(true);
  });
});

describe("ADMINISTRADOR y SUPERADMIN — alcance", () => {
  it("ADMINISTRADOR con sucursal inactiva: consulta y cierre excepcional sí, operar no", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.sucursales[0].EstaActiva = false;
    const { r } = await resolver(d);
    expect(sinCapacidades(r)).toEqual({
      consultarCaja: true,
      operarCaja: false,
      supervisarConsulta: true,
      cierreExcepcional: true,
    });
  });

  it("ADMINISTRADOR accede a cualquier sucursal activa de SU comercio, no a las de otro", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.usuarioSucursal = [];
    d.sucursales.push({ Id: 101n, TenantId: T, EstaActiva: true, EstaEliminado: false });
    d.sucursales.push({ Id: 300n, TenantId: 2n, EstaActiva: true, EstaEliminado: false });
    const propia = await resolver(d, { sucursalId: 101 });
    const ajena = await resolver(d, { sucursalId: 300 });
    expect(propia.r.cierreExcepcional).toBe(true);
    expect(ajena.r.cierreExcepcional).toBe(false);
    expect(ajena.r.accesoSucursal).toBe(false);
  });

  it("SUPERADMIN consultando un comercio donde el usuario no existe: sin capacidades", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "SUPERADMIN" });
    const { r } = await resolver(d, { tenantId: 2 });
    expect(r.usuarioActivo).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("SUPERADMIN con rol eliminado deja de ser SUPERADMIN", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "SUPERADMIN", EstaEliminado: true });
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("un usuario que es SUPERADMIN y ADMINISTRADOR se cuenta una sola vez como SUPERADMIN", async () => {
    const d = base();
    conRol(d, 3n, [], { Tipo: "SUPERADMIN" });
    conRol(d, 4n, [], { Tipo: "ADMINISTRADOR" });
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(true);
    expect(r.esAdministrador).toBe(false);
  });

  it("no depende de claves sueltas: un ADMINISTRADOR sin ningún permiso asignado pasa cualquier permiso de dominio", async () => {
    const { r } = await resolver(conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" }));
    expect(r.permisos).toEqual([]);
    expect(permisoDeDominio(r, "gastos:set")).toBe(true);
  });

  it("ADMINISTRADOR en sucursal inactiva no pasa permisoDeDominio (no se opera)", async () => {
    const d = conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" });
    d.sucursales[0].EstaActiva = false;
    const { r } = await resolver(d);
    expect(permisoDeDominio(r, "ventas:set")).toBe(false);
  });
});

describe("aislamiento tenant y origen de los datos", () => {
  it("un UsuarioSucursal de otro comercio para la misma sucursal no da acceso", async () => {
    const d = conRol(base(), 3n, ["caja:get", "caja:set"]);
    d.usuarioSucursal = [{ UsuarioId: U, SucursalId: S, TenantId: 2n }];
    const { r } = await resolver(d);
    expect(r.accesoSucursal).toBe(false);
    expect(sinCapacidades(r)).toEqual(TODO_FALSE);
  });

  it("una asignación PerfilUsuario de otro comercio no aporta roles ni locks", async () => {
    const d = base();
    d.perfiles.push({
      Id: 8n,
      TenantId: 2n,
      Tipo: "ADMINISTRADOR",
      EstaEliminado: false,
      permisos: [],
    });
    d.perfilUsuario.push({ Perfil_Id: 8n, Usuario_Id: U, TenantId: 2n });
    const { r, eventos } = await resolver(d);
    expect(r.rolesIds).toEqual([]);
    expect(r.esAdministrador).toBe(false);
    expect(eventos.filter((e) => e.startsWith("lock:"))).toHaveLength(1);
  });

  it("las consultas llevan el tenant recibido (nunca uno implícito)", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const { tx } = crearTx(d);
    const llamadas: any[] = [];
    const envolver = (obj: any, metodo: string) => {
      const original = obj[metodo];
      obj[metodo] = async (args: any) => {
        llamadas.push(args.where);
        return original(args);
      };
    };
    envolver(tx.perfilUsuario, "findMany");
    envolver(tx.usuario, "findFirst");
    envolver(tx.sucursal, "findFirst");
    envolver(tx.usuarioSucursal, "count");
    await resolverAutorizacionCaja(tx as any, { tenantId: 1, usuarioId: 10, sucursalId: 100 });
    expect(llamadas).toHaveLength(4);
    for (const where of llamadas) expect(where.TenantId).toBe(1n);
    // El usuario se filtra además por no eliminado y la sucursal por no eliminada.
    expect(llamadas[1]).toMatchObject({ Id: 10n, EstaEliminado: false });
    expect(llamadas[2]).toMatchObject({ Id: 100n, EstaEliminado: false });
  });

  it("campos de autorización extra en los parámetros (como si vinieran de un body) se ignoran", async () => {
    const d = conRol(base(), 3n, ["caja:get"]);
    const { tx } = crearTx(d);
    const r = await resolverAutorizacionCaja(tx as any, {
      tenantId: T,
      usuarioId: U,
      sucursalId: S,
      esAdministrador: true,
      esSuperAdmin: true,
      permisos: ["caja:set"],
      operarCaja: true,
    } as any);
    expect(r.esAdministrador).toBe(false);
    expect(r.esSuperAdmin).toBe(false);
    expect(r.permisos).toEqual(["caja:get"]);
    expect(r.operarCaja).toBe(false);
  });

  it("la decisión sale de la base: dos resoluciones seguidas ven el cambio entre una y otra", async () => {
    const d = conRol(base(), 3n, ["caja:set"]);
    const antes = await resolver(d);
    d.perfiles[0].permisos = [];
    const despues = await resolver(d);
    expect(antes.r.operarCaja).toBe(true);
    expect(despues.r.operarCaja).toBe(false);
  });
});

describe("exigirCapacidad", () => {
  it("lanza 403 FORBIDDEN para cada capacidad que falta, con el mensaje por defecto", async () => {
    const { r } = await resolver(base());
    for (const capacidad of [
      "consultarCaja",
      "operarCaja",
      "supervisarConsulta",
      "cierreExcepcional",
    ] as const) {
      expect(() => exigirCapacidad(r, capacidad)).toThrowError(
        expect.objectContaining({
          statusCode: 403,
          code: "FORBIDDEN",
          message: "No tenés permiso para realizar esta operación de caja",
        }),
      );
    }
  });

  it("no lanza para ninguna capacidad si es ADMINISTRADOR", async () => {
    const { r } = await resolver(conRol(base(), 3n, [], { Tipo: "ADMINISTRADOR" }));
    for (const capacidad of [
      "consultarCaja",
      "operarCaja",
      "supervisarConsulta",
      "cierreExcepcional",
    ] as const) {
      expect(() => exigirCapacidad(r, capacidad)).not.toThrow();
    }
  });

  it("cierre excepcional con solo consulta de supervisión: 403", async () => {
    const d = conRol(base(), 3n, ["caja_supervision:page", "caja_supervision:get"]);
    const { r } = await resolver(d);
    expect(() => exigirCapacidad(r, "supervisarConsulta")).not.toThrow();
    expect(() => exigirCapacidad(r, "cierreExcepcional")).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});
