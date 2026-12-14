/**
 * Tests de la autorización fiscal efectiva (FISC-003 T02).
 * Sin base: `db` falso con datos en memoria que respeta el filtro por tenant.
 */
import { describe, it, expect } from "vitest";
import {
  exigirCapacidadFiscal,
  resolverAutorizacionFiscal,
  type AutorizacionFiscal,
  type CapacidadFiscal,
} from "./autorizacionFiscal";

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
  sucursales: { Id: bigint; TenantId: bigint; EstaEliminado: boolean }[];
  usuarioSucursal: { UsuarioId: bigint; SucursalId: bigint; TenantId: bigint }[];
}

const T = 1n;
const U = 10n;
const S = 100n; // sucursal del comprobante
const S2 = 200n; // otra sucursal del mismo comercio

function base(): Datos {
  return {
    usuarios: [{ Id: U, TenantId: T, EstaBloqueado: false, EstaEliminado: false }],
    perfiles: [],
    perfilUsuario: [],
    sucursales: [
      { Id: S, TenantId: T, EstaEliminado: false },
      { Id: S2, TenantId: T, EstaEliminado: false },
    ],
    usuarioSucursal: [{ UsuarioId: U, SucursalId: S, TenantId: T }],
  };
}

function conRol(
  d: Datos,
  id: bigint,
  claves: string[],
  extra: Partial<PerfilFalso> = {},
): Datos {
  d.perfiles.push({
    Id: id,
    TenantId: T,
    Tipo: "EMPLEADO",
    EstaEliminado: false,
    permisos: claves.map((Clave) => ({ Clave })),
    ...extra,
  });
  d.perfilUsuario.push({ Perfil_Id: id, Usuario_Id: U, TenantId: T });
  return d;
}

function crearDb(datos: Datos) {
  const eventos: string[] = [];
  const db = {
    $executeRaw: async () => {
      eventos.push("lock");
      return 1;
    },
    usuario: {
      findFirst: async ({ where }: any) => {
        const u = datos.usuarios.find(
          (x) =>
            x.Id === where.Id &&
            x.TenantId === where.TenantId &&
            x.EstaEliminado === where.EstaEliminado,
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
        const s = datos.sucursales.find(
          (x) =>
            x.Id === where.Id &&
            x.TenantId === where.TenantId &&
            x.EstaEliminado === where.EstaEliminado,
        );
        return s ? { Id: s.Id } : null;
      },
    },
    usuarioSucursal: {
      count: async ({ where }: any) =>
        datos.usuarioSucursal.filter(
          (x) =>
            x.UsuarioId === where.UsuarioId &&
            x.SucursalId === where.SucursalId &&
            x.TenantId === where.TenantId,
        ).length,
    },
  };
  return { db, eventos };
}

async function resolver(
  datos: Datos,
  params: { tenantId?: number; usuarioId?: number; sucursalId?: number } = {},
) {
  const { db, eventos } = crearDb(datos);
  const r = await resolverAutorizacionFiscal(db as any, {
    tenantId: params.tenantId ?? Number(T),
    usuarioId: params.usuarioId ?? Number(U),
    sucursalId: params.sucursalId ?? Number(S),
  });
  return { r, eventos };
}

const CAPACIDADES: CapacidadFiscal[] = [
  "consultarComprobantes",
  "verificarArca",
  "gestionarComprobantes",
  "elegirOportunidad",
  "supervisarConsulta",
  "resolverInconsistencias",
  "configurar",
];
const capacidades = (r: AutorizacionFiscal) =>
  Object.fromEntries(CAPACIDADES.map((c) => [c, r[c]]));
const todas = (valor: boolean) => Object.fromEntries(CAPACIDADES.map((c) => [c, valor]));

describe("resolverAutorizacionFiscal — matriz de §7", () => {
  it("un usuario sin roles no tiene ninguna capacidad", async () => {
    const { r } = await resolver(base());
    expect(capacidades(r)).toEqual(todas(false));
    expect(r.accesoSucursal).toBe(true);
  });

  it("es solo lectura: no toma locks", async () => {
    const { eventos } = await resolver(conRol(base(), 1n, ["comprobantes:get"]));
    expect(eventos).toEqual([]);
  });

  it("comprobantes:get consulta y verifica en ARCA, pero no gestiona", async () => {
    const { r } = await resolver(conRol(base(), 1n, ["comprobantes:get"]));
    expect(capacidades(r)).toEqual({
      ...todas(false),
      consultarComprobantes: true,
      verificarArca: true,
    });
  });

  it("comprobantes:set gestiona (reprocesar, autorizar, recuperar) y nada más", async () => {
    const { r } = await resolver(conRol(base(), 1n, ["comprobantes:set"]));
    expect(capacidades(r)).toEqual({ ...todas(false), gestionarComprobantes: true });
  });

  it("facturacion:set sólo permite elegir la oportunidad: no resuelve inconsistencias", async () => {
    const { r } = await resolver(
      conRol(base(), 1n, ["facturacion:page", "facturacion:get", "facturacion:set"]),
    );
    expect(r.elegirOportunidad).toBe(true);
    expect(r.resolverInconsistencias).toBe(false);
    expect(r.supervisarConsulta).toBe(false);
    expect(r.gestionarComprobantes).toBe(false);
  });

  it("comprobantes:set no concede resolver inconsistencias ni elegir oportunidad", async () => {
    const { r } = await resolver(
      conRol(base(), 1n, ["comprobantes:page", "comprobantes:get", "comprobantes:set"]),
    );
    expect(r.resolverInconsistencias).toBe(false);
    expect(r.elegirOportunidad).toBe(false);
  });

  it("supervisión: page+get consulta; hace falta además set para resolver", async () => {
    const consulta = await resolver(
      conRol(base(), 1n, ["facturacion_supervision:page", "facturacion_supervision:get"]),
    );
    expect(consulta.r.supervisarConsulta).toBe(true);
    expect(consulta.r.resolverInconsistencias).toBe(false);

    const resuelve = await resolver(
      conRol(base(), 1n, [
        "facturacion_supervision:page",
        "facturacion_supervision:get",
        "facturacion_supervision:set",
      ]),
    );
    expect(resuelve.r.supervisarConsulta).toBe(true);
    expect(resuelve.r.resolverInconsistencias).toBe(true);
  });

  it("supervisión: set solo (sin page+get) no alcanza", async () => {
    const { r } = await resolver(conRol(base(), 1n, ["facturacion_supervision:set"]));
    expect(r.supervisarConsulta).toBe(false);
    expect(r.resolverInconsistencias).toBe(false);
  });

  it("configurar requiere configuracion:set", async () => {
    expect((await resolver(conRol(base(), 1n, ["configuracion:get"]))).r.configurar).toBe(false);
    expect((await resolver(conRol(base(), 1n, ["configuracion:set"]))).r.configurar).toBe(true);
  });

  it("une los permisos de varios roles y normaliza claves legacy con guión", async () => {
    const d = conRol(base(), 1n, ["comprobantes-get"]);
    conRol(d, 2n, ["comprobantes:set"]);
    const { r } = await resolver(d);
    expect(r.consultarComprobantes).toBe(true);
    expect(r.gestionarComprobantes).toBe(true);
  });

  it("ignora roles y permisos eliminados", async () => {
    const d = conRol(base(), 1n, ["comprobantes:set"], { EstaEliminado: true });
    conRol(d, 2n, ["comprobantes:get"]);
    d.perfiles[1].permisos.push({ Clave: "facturacion:set", EstaEliminado: true });
    const { r } = await resolver(d);
    expect(r.gestionarComprobantes).toBe(false);
    expect(r.elegirOportunidad).toBe(false);
    expect(r.consultarComprobantes).toBe(true);
  });
});

describe("resolverAutorizacionFiscal — administradores", () => {
  it("ADMINISTRADOR del comercio tiene todo, sin permisos asignados y en cualquier sucursal", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "ADMINISTRADOR" });
    d.usuarioSucursal = [];
    const { r } = await resolver(d, { sucursalId: Number(S2) });
    expect(r.esAdministrador).toBe(true);
    expect(r.esSuperAdmin).toBe(false);
    expect(capacidades(r)).toEqual(todas(true));
  });

  it("SUPERADMIN tiene todo sin asignación de rol", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "SUPERADMIN" });
    d.usuarioSucursal = [];
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(true);
    expect(r.esAdministrador).toBe(false);
    expect(capacidades(r)).toEqual(todas(true));
  });

  it("un SUPERADMIN con perfil global (otro TenantId) también cuenta", async () => {
    const d = base();
    d.perfiles.push({
      Id: 1n,
      TenantId: 99n,
      Tipo: "SUPERADMIN",
      EstaEliminado: false,
      permisos: [],
    });
    d.perfilUsuario.push({ Perfil_Id: 1n, Usuario_Id: U, TenantId: T });
    const { r } = await resolver(d);
    expect(r.esSuperAdmin).toBe(true);
    expect(capacidades(r)).toEqual(todas(true));
  });

  it("un ADMINISTRADOR con perfil de otro comercio no cuenta", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "ADMINISTRADOR", TenantId: 99n });
    const { r } = await resolver(d);
    expect(r.esAdministrador).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("un ADMINISTRADOR con el rol eliminado pierde todo", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "ADMINISTRADOR", EstaEliminado: true });
    const { r } = await resolver(d);
    expect(capacidades(r)).toEqual(todas(false));
  });
});

describe("resolverAutorizacionFiscal — sucursal del comprobante", () => {
  it("no alcanza con tener el permiso: hace falta UsuarioSucursal sobre la sucursal del comprobante", async () => {
    const d = conRol(base(), 1n, ["comprobantes:get", "comprobantes:set", "facturacion:set"]);
    const { r } = await resolver(d, { sucursalId: Number(S2) });
    expect(r.accesoSucursal).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("con acceso a la sucursal del comprobante las capacidades se conceden", async () => {
    const d = conRol(base(), 1n, ["comprobantes:set"]);
    const { r } = await resolver(d, { sucursalId: Number(S) });
    expect(r.gestionarComprobantes).toBe(true);
  });

  it("una sucursal de otro comercio no existe para este tenant (ni siquiera el ADMINISTRADOR)", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "ADMINISTRADOR" });
    d.sucursales.push({ Id: 300n, TenantId: 2n, EstaEliminado: false });
    const { r } = await resolver(d, { sucursalId: 300 });
    expect(r.sucursalDelTenant).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("una sucursal eliminada no concede nada", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "SUPERADMIN" });
    d.sucursales[0].EstaEliminado = true;
    const { r } = await resolver(d);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("una asignación de otro comercio no cuenta", async () => {
    const d = conRol(base(), 1n, ["comprobantes:get"]);
    d.usuarioSucursal = [{ UsuarioId: U, SucursalId: S, TenantId: 2n }];
    const { r } = await resolver(d);
    expect(r.accesoSucursal).toBe(false);
    expect(r.consultarComprobantes).toBe(false);
  });
});

describe("resolverAutorizacionFiscal — usuario no vigente", () => {
  it("un usuario bloqueado no tiene nada, ni siquiera siendo ADMINISTRADOR", async () => {
    const d = conRol(base(), 1n, ["comprobantes:set"], { Tipo: "ADMINISTRADOR" });
    d.usuarios[0].EstaBloqueado = true;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(r.esAdministrador).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("un usuario eliminado no tiene nada", async () => {
    const d = conRol(base(), 1n, [], { Tipo: "SUPERADMIN" });
    d.usuarios[0].EstaEliminado = true;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });

  it("un usuario de otro comercio no se ve", async () => {
    const d = conRol(base(), 1n, ["comprobantes:set"]);
    d.usuarios[0].TenantId = 2n;
    const { r } = await resolver(d);
    expect(r.usuarioActivo).toBe(false);
    expect(capacidades(r)).toEqual(todas(false));
  });
});

describe("exigirCapacidadFiscal", () => {
  it("no lanza si la capacidad está concedida", async () => {
    const { r } = await resolver(conRol(base(), 1n, ["comprobantes:set"]));
    expect(() => exigirCapacidadFiscal(r, "gestionarComprobantes")).not.toThrow();
  });

  it("lanza 403 si no está concedida", async () => {
    const { r } = await resolver(conRol(base(), 1n, ["comprobantes:get"]));
    expect(() => exigirCapacidadFiscal(r, "gestionarComprobantes")).toThrow(
      /No tenés permiso/,
    );
  });
});
