/**
 * Tests del coordinador de series fiscales (SPEC-FISC-003 T05).
 *
 * Sin base: un `db` falso en memoria que respeta lo que el código le pide. Las
 * sentencias crudas se interpretan por su texto y SÓLO aplican las condiciones que el
 * SQL trae (owner, fence, vencimiento, reserva): si el código dejara de pedirlas, estos
 * tests lo detectan. Las transacciones se serializan (como el `FOR UPDATE` de la fila) y
 * se revierten completas si la función falla.
 */
import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { handleError } from "@/lib/errors/handler";
import type { VoucherData } from "@/lib/services/arca.service";
import {
  ComprobanteConIntentoVivoError,
  ESTADOS_INTENTO_DUENO_VIVO,
  IntentoConcurrenteError,
  LeasePerdidoError,
  NumeroOcupadoError,
  SerieConReservaActivaError,
  SerieFiscalError,
  SerieOcupadaError,
  TTL_LEASE_MS,
  adquirirLease,
  claveSerie,
  consolidar,
  generarOwnerLease,
  liberarLease,
  liberarReservaConEvidencia,
  marcarInconsistente,
  renovarLease,
  reservarNumero,
  sanitizarJson,
  type ConsolidacionAplicada,
  type ConsolidacionTardia,
  type DbCoordinador,
  type ResultadoConsolidacion,
} from "./serieFiscal";

// ---------------------------------------------------------------------------
// db falso
// ---------------------------------------------------------------------------

type Fila = Record<string, any>;

interface Datos {
  series: Fila[];
  intentos: Fila[];
  fes: Fila[];
  ivas: Fila[];
  eventos: Fila[];
  seq: Record<string, number>;
}

interface Consulta {
  text: string;
  params: { col: string; value: unknown }[];
}

const ESTADOS_VIVOS: readonly string[] = ESTADOS_INTENTO_DUENO_VIVO;

function errorP2002(target: unknown): Error {
  return Object.assign(new Error("Unique constraint failed"), {
    code: "P2002",
    meta: { target },
  });
}

function igual(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null;
  if (a instanceof Date || b instanceof Date) {
    return new Date(a as Date).getTime() === new Date(b as Date).getTime();
  }
  return String(a) === String(b);
}

function coincide(fila: Fila, where: Fila = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (k === "OR") {
      if (!(v as Fila[]).some((w) => coincide(fila, w))) return false;
      continue;
    }
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) {
        if (!(v.in as unknown[]).some((x) => igual(fila[k], x))) return false;
        continue;
      }
      if ("not" in v) {
        if (igual(fila[k], v.not)) return false;
        continue;
      }
      throw new Error(`Operador no soportado por el db falso: ${k}`);
    }
    if (!igual(fila[k], v)) return false;
  }
  return true;
}

function crearDbFalso() {
  const datos: Datos = {
    series: [],
    intentos: [],
    fes: [],
    ivas: [],
    eventos: [],
    seq: { series: 0, intentos: 0, fes: 0, eventos: 0, ivas: 0 },
  };
  const reloj = { ahora: Date.UTC(2026, 11, 11, 12, 0, 0) };
  const consultas: Consulta[] = [];
  const transacciones = { abiertas: 0, total: 0 };
  const hooks: {
    alInsertarSerie?: () => void;
    antesDeCrearIntento?: (data: Fila) => void;
  } = {};
  let cola: Promise<void> = Promise.resolve();

  const ahora = () => new Date(reloj.ahora);

  function parsear(strings: TemplateStringsArray, values: unknown[]): Consulta {
    let text = "";
    const params: Consulta["params"] = [];
    strings.forEach((s, i) => {
      text += s;
      if (i < values.length) {
        text += `$${i + 1}`;
        const m = /"(\w+)"[\s=,(]*$/.exec(s);
        params.push({ col: m ? m[1] : "ttl", value: values[i] });
      }
    });
    return { text: text.replace(/\s+/g, " ").trim(), params };
  }

  function raw(
    strings: TemplateStringsArray,
    values: unknown[],
  ): { filas: Fila[]; cuenta: number } {
    const q = parsear(strings, values);
    consultas.push(q);
    const { text } = q;
    const p = (col: string) => q.params.find((x) => x.col === col)?.value;

    if (/^SET LOCAL lock_timeout/.test(text)) return { filas: [], cuenta: 0 };

    if (/^SELECT .* FROM "SerieFiscal" .* FOR UPDATE$/.test(text)) {
      const [cuit, entorno, pv, tipo] = values;
      const s = datos.series.find(
        (x) =>
          x.CuitEmisor === cuit &&
          x.EntornoProduccion === entorno &&
          x.PuntoVenta === pv &&
          x.CbteTipo === tipo,
      );
      if (!s) return { filas: [], cuenta: 0 };
      return {
        filas: [
          {
            Id: s.Id,
            LeaseOwner: s.LeaseOwner,
            FenceToken: s.FenceToken,
            ReservaActivaIntentoId: s.ReservaActivaIntentoId,
            LeaseVigente: s.LeaseExpiraEn != null && s.LeaseExpiraEn.getTime() > reloj.ahora,
          },
        ],
        cuenta: 1,
      };
    }

    if (/^INSERT INTO "SerieFiscal"/.test(text)) {
      hooks.alInsertarSerie?.();
      const [cuit, entorno, pv, tipo] = values;
      const existe = datos.series.some(
        (x) =>
          x.CuitEmisor === cuit &&
          x.EntornoProduccion === entorno &&
          x.PuntoVenta === pv &&
          x.CbteTipo === tipo,
      );
      if (existe) return { filas: [], cuenta: 0 }; // ON CONFLICT DO NOTHING
      datos.series.push({
        Id: BigInt(++datos.seq.series),
        CuitEmisor: cuit,
        EntornoProduccion: entorno,
        PuntoVenta: pv,
        CbteTipo: tipo,
        LeaseOwner: null,
        FenceToken: 0n,
        LeaseExpiraEn: null,
        ReservaActivaIntentoId: null,
        UltimoCbteAutorizado: null,
        UltimaFechaCbte: null,
      });
      return { filas: [], cuenta: 1 };
    }

    if (/^UPDATE "SerieFiscal"/.test(text)) {
      const iSet = text.indexOf(" SET ");
      const iWhere = text.indexOf(" WHERE ");
      const set = text.slice(iSet, iWhere);
      const where = text.slice(iWhere);
      const porId = datos.series.filter((s) => igual(s.Id, p("Id")));

      // Reclamo condicional (adquirirLease)
      if (set.includes('"FenceToken" = "FenceToken" + 1')) {
        const reclamadas = porId.filter((s) => {
          const libre =
            s.LeaseOwner == null ||
            s.LeaseExpiraEn == null ||
            s.LeaseExpiraEn.getTime() <= reloj.ahora;
          const reservaOk =
            s.ReservaActivaIntentoId == null ||
            igual(s.ReservaActivaIntentoId, p("ReservaActivaIntentoId"));
          return libre && reservaOk;
        });
        reclamadas.forEach((s) => {
          s.LeaseOwner = p("LeaseOwner");
          s.FenceToken = s.FenceToken + 1n;
          s.LeaseExpiraEn = new Date(reloj.ahora + Number(p("ttl")));
        });
        return {
          filas: reclamadas.map((s) => ({ FenceToken: s.FenceToken })),
          cuenta: reclamadas.length,
        };
      }

      // Escrituras fenced: sólo se aplican las condiciones que el SQL trae.
      const candidatas = porId.filter((s) => {
        if (/"LeaseOwner" = \$\d/.test(where) && s.LeaseOwner !== p("LeaseOwner")) return false;
        if (/"FenceToken" = \$\d/.test(where) && !igual(s.FenceToken, p("FenceToken"))) return false;
        if (
          where.includes('"LeaseExpiraEn" > (now()') &&
          !(s.LeaseExpiraEn != null && s.LeaseExpiraEn.getTime() > reloj.ahora)
        ) {
          return false;
        }
        if (
          /"ReservaActivaIntentoId" = \$\d/.test(where) &&
          !igual(s.ReservaActivaIntentoId, p("ReservaActivaIntentoId"))
        ) {
          return false;
        }
        return true;
      });
      candidatas.forEach((s) => {
        if (/"LeaseExpiraEn" = \(now\(\)/.test(set)) {
          s.LeaseExpiraEn = new Date(reloj.ahora + Number(p("ttl")));
        }
        if (set.includes('"LeaseOwner" = NULL')) {
          s.LeaseOwner = null;
          s.LeaseExpiraEn = null;
        }
        if (set.includes('"ReservaActivaIntentoId" = NULL')) s.ReservaActivaIntentoId = null;
        if (set.includes("GREATEST")) {
          const n = p("UltimoCbteAutorizado");
          if (n != null) {
            s.UltimoCbteAutorizado = Math.max(s.UltimoCbteAutorizado ?? 0, Number(n));
          }
          const f = p("UltimaFechaCbte");
          if (typeof f === "string") {
            const d = new Date(`${f}T00:00:00.000Z`);
            if (!s.UltimaFechaCbte || d.getTime() > s.UltimaFechaCbte.getTime()) {
              s.UltimaFechaCbte = d;
            }
          }
        }
      });
      return { filas: [], cuenta: candidatas.length };
    }

    throw new Error(`Sentencia cruda no soportada por el db falso: ${text}`);
  }

  function tabla(nombre: keyof Omit<Datos, "seq">, alCrear?: (fila: Fila, data: Fila) => void) {
    const filas = () => datos[nombre];
    return {
      findUnique: async ({ where }: { where: Fila }) => {
        const f = filas().find((x) => coincide(x, where));
        return f ? { ...f } : null;
      },
      findFirst: async ({ where }: { where?: Fila } = {}) => {
        const f = filas().find((x) => coincide(x, where));
        return f ? { ...f } : null;
      },
      aggregate: async ({ where }: { where?: Fila }) => {
        const nums = filas()
          .filter((x) => coincide(x, where))
          .map((x) => x.IntentoNumero as number);
        return { _max: { IntentoNumero: nums.length ? Math.max(...nums) : null } };
      },
      create: async ({ data }: { data: Fila }) => {
        const fila: Fila = { Id: BigInt(++datos.seq[nombre]), ...data };
        alCrear?.(fila, data);
        filas().push(fila);
        return { ...fila };
      },
      update: async ({ where, data }: { where: Fila; data: Fila }) => {
        const f = filas().find((x) => coincide(x, where));
        if (!f) throw Object.assign(new Error("No existe"), { code: "P2025" });
        for (const [k, v] of Object.entries(data)) if (v !== undefined) f[k] = v;
        return { ...f };
      },
      updateMany: async ({ where, data }: { where: Fila; data: Fila }) => {
        const objetivo = filas().filter((x) => coincide(x, where));
        objetivo.forEach((f) => {
          for (const [k, v] of Object.entries(data)) if (v !== undefined) f[k] = v;
        });
        return { count: objetivo.length };
      },
    };
  }

  const tx = {
    $queryRaw: async (s: TemplateStringsArray, ...v: unknown[]) => raw(s, v).filas,
    $executeRaw: async (s: TemplateStringsArray, ...v: unknown[]) => raw(s, v).cuenta,
    serieFiscal: tabla("series"),
    facturaElectronica: tabla("fes", (fila, data) => {
      const detalles = (data.Detalles as { create?: Fila[] } | undefined)?.create ?? [];
      delete fila.Detalles;
      fila.IntentoVigenteId ??= null;
      fila.Reprocesado ??= false;
      detalles.forEach((d) =>
        datos.ivas.push({ Id: BigInt(++datos.seq.ivas), FacturaElectronicaId: fila.Id, ...d }),
      );
    }),
    intentoFacturaElectronica: tabla("intentos", (fila, data) => {
      hooks.antesDeCrearIntento?.(data);
      fila.IntentoId = randomUUID();
      fila.CreatedAt = ahora();
      if (
        ESTADOS_VIVOS.includes(data.EstadoIntento) &&
        datos.intentos.some(
          (i) =>
            ESTADOS_VIVOS.includes(i.EstadoIntento) &&
            i.CuitEmisor === data.CuitEmisor &&
            i.EntornoProduccion === data.EntornoProduccion &&
            i.PuntoVenta === data.PuntoVenta &&
            i.CbteTipo === data.CbteTipo &&
            i.CbteNumero === data.CbteNumero,
        )
      ) {
        throw errorP2002("IntentoFacturaElectronica_dueno_vivo_key");
      }
      if (
        datos.intentos.some(
          (i) =>
            igual(i.ComprobanteId, data.ComprobanteId) &&
            i.IntentoNumero === data.IntentoNumero,
        )
      ) {
        throw errorP2002(["ComprobanteId", "IntentoNumero"]);
      }
    }),
    eventoIntentoFiscal: tabla("eventos", (fila) => {
      fila.CreatedAt = ahora();
    }),
    facturaElectronicaIva: {
      deleteMany: async ({ where }: { where: Fila }) => {
        const antes = datos.ivas.length;
        datos.ivas = datos.ivas.filter((x) => !coincide(x, where));
        return { count: antes - datos.ivas.length };
      },
      createMany: async ({ data }: { data: Fila[] }) => {
        data.forEach((d) => datos.ivas.push({ Id: BigInt(++datos.seq.ivas), ...d }));
        return { count: data.length };
      },
    },
  };

  // Sólo se puede abrir una transacción: el resto del código no tiene otra vía de acceso.
  const db = {
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => {
      const anterior = cola;
      let liberar!: () => void;
      cola = new Promise<void>((r) => (liberar = r));
      await anterior;
      const copia = structuredClone(datos);
      transacciones.abiertas++;
      transacciones.total++;
      try {
        return await fn(tx);
      } catch (e) {
        Object.assign(datos, copia); // rollback completo
        throw e;
      } finally {
        transacciones.abiertas--;
        liberar();
      }
    },
  };

  return {
    db: db as unknown as DbCoordinador,
    datos,
    reloj,
    consultas,
    transacciones,
    hooks,
    avanzar: (ms: number) => {
      reloj.ahora += ms;
    },
  };
}

type Env = ReturnType<typeof crearDbFalso>;

// ---------------------------------------------------------------------------
// Datos de prueba
// ---------------------------------------------------------------------------

const T1 = 1n;
const T2 = 2n;
const SERIE = claveSerie({
  cuitEmisor: "20-12345678-6",
  entornoProduccion: true,
  puntoVenta: 4,
  cbteTipo: 6,
});

function payload(extra: Partial<VoucherData> = {}): VoucherData {
  return {
    CantReg: 1,
    PtoVta: 4,
    CbteTipo: 6,
    Concepto: 1,
    DocTipo: 99,
    DocNro: 0,
    CbteDesde: 120,
    CbteHasta: 120,
    CbteFch: "20261211",
    ImpTotal: 121,
    ImpTotConc: 0,
    ImpNeto: 100,
    ImpOpEx: 0,
    ImpIVA: 21,
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: 5,
    Iva: [{ Id: 5, BaseImp: 100, Importe: 21 }],
    ...extra,
  };
}

function paramsReserva(
  lease: { serieId: bigint; fence: bigint },
  owner: string,
  extra: Partial<Parameters<typeof reservarNumero>[1]> = {},
): Parameters<typeof reservarNumero>[1] {
  return {
    serieId: lease.serieId,
    owner,
    fence: lease.fence,
    comprobanteId: 1000n,
    tenantId: T1,
    sucursalId: 7n,
    numero: 120,
    identidad: { ...SERIE, cbteFch: "20261211" },
    payloadNormalizado: payload(),
    tipoAccion: "SOLICITUD_INICIAL",
    usuarioId: 55n,
    procesoOrigen: "VENTA",
    ...extra,
  };
}

/** Toma el lease y reserva el número 120 para el comprobante 1000. */
async function reservado(
  env: Env,
  owner = "owner-A",
  extra: Partial<Parameters<typeof reservarNumero>[1]> = {},
) {
  const lease = await adquirirLease(env.db, SERIE, owner);
  const reserva = await reservarNumero(env.db, paramsReserva(lease, owner, extra));
  return { lease, reserva, owner };
}

const AUTORIZADO: ResultadoConsolidacion = {
  tipo: "AUTORIZADO",
  cae: "70123456789012",
  caeFchVto: "20261221",
  fechaAutorizacionArca: new Date("2026-12-11T15:00:00.000Z"),
  respuesta: { Resultado: "A", CAE: "70123456789012" },
};
const RECHAZO: ResultadoConsolidacion = {
  tipo: "RECHAZO_CONFIRMADO",
  errores: "10016: número inválido",
  observaciones: null,
  respuesta: { Resultado: "R" },
};
const INCIERTO: ResultadoConsolidacion = {
  tipo: "INCIERTO",
  motivo: "Timeout esperando a ARCA",
  codigo: "TIMEOUT",
};

function aplicada(r: ConsolidacionAplicada | ConsolidacionTardia): ConsolidacionAplicada {
  expect(r.tardia).toBe(false);
  return r as ConsolidacionAplicada;
}

function tardia(r: ConsolidacionAplicada | ConsolidacionTardia): ConsolidacionTardia {
  expect(r.tardia).toBe(true);
  return r as ConsolidacionTardia;
}

async function rechazaCon<T extends Error>(
  promesa: Promise<unknown>,
  clase: new (...a: any[]) => T,
): Promise<T> {
  try {
    await promesa;
  } catch (e) {
    expect(e).toBeInstanceOf(clase);
    return e as T;
  }
  throw new Error(`Se esperaba ${clase.name} y no hubo error`);
}

// ---------------------------------------------------------------------------
// claveSerie
// ---------------------------------------------------------------------------

describe("claveSerie", () => {
  it("normaliza el CUIT a 11 dígitos y no lleva TenantId", () => {
    const k = claveSerie({
      cuitEmisor: "20-12345678-6",
      entornoProduccion: false,
      puntoVenta: 4,
      cbteTipo: 6,
    });
    expect(k).toEqual({
      cuitEmisor: "20123456786",
      entornoProduccion: false,
      puntoVenta: 4,
      cbteTipo: 6,
    });
    expect(Object.keys(k)).not.toContain("tenantId");
  });

  it("acepta el CUIT como número", () => {
    expect(
      claveSerie({ cuitEmisor: 20123456786, entornoProduccion: true, puntoVenta: 1, cbteTipo: 1 })
        .cuitEmisor,
    ).toBe("20123456786");
  });

  it("es idempotente", () => {
    expect(claveSerie(SERIE)).toEqual(SERIE);
  });

  it.each([
    ["CUIT corto", { cuitEmisor: "2012345678" }],
    ["CUIT largo", { cuitEmisor: "201234567890" }],
    ["CUIT vacío", { cuitEmisor: "" }],
    ["punto de venta 0", { puntoVenta: 0 }],
    ["punto de venta decimal", { puntoVenta: 1.5 }],
    ["tipo negativo", { cbteTipo: -1 }],
    ["entorno no booleano", { entornoProduccion: "si" as unknown as boolean }],
  ])("rechaza %s", (_n, cambio) => {
    expect(() =>
      claveSerie({
        cuitEmisor: "20123456786",
        entornoProduccion: true,
        puntoVenta: 4,
        cbteTipo: 6,
        ...cambio,
      }),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// adquirirLease
// ---------------------------------------------------------------------------

describe("adquirirLease", () => {
  it("crea la serie si falta (sin TenantId) y devuelve el fence 1", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");

    expect(lease.fence).toBe(1n);
    expect(env.datos.series).toHaveLength(1);
    const s = env.datos.series[0];
    expect(s).toMatchObject({
      CuitEmisor: "20123456786",
      EntornoProduccion: true,
      PuntoVenta: 4,
      CbteTipo: 6,
      LeaseOwner: "A",
      FenceToken: 1n,
      ReservaActivaIntentoId: null,
    });
    expect(Object.keys(s)).not.toContain("TenantId");
    expect(lease.serieId).toBe(s.Id);
  });

  it("el vencimiento sale de la hora de la base (now() + ttl), no del servidor", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A", { ttlMs: 30_000 });

    expect(env.datos.series[0].LeaseExpiraEn.getTime()).toBe(env.reloj.ahora + 30_000);
    const claim = env.consultas.find((c) => c.text.startsWith('UPDATE "SerieFiscal"'))!;
    expect(claim.text).toContain("now() AT TIME ZONE 'UTC'");
    // Ningún parámetro es una fecha del servidor.
    expect(claim.params.some((p) => p.value instanceof Date)).toBe(false);
  });

  it("usa el TTL por defecto de 60 s", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A");
    expect(TTL_LEASE_MS).toBe(60_000);
    expect(env.datos.series[0].LeaseExpiraEn.getTime()).toBe(env.reloj.ahora + 60_000);
  });

  it("en una serie existente libre sube el fence en 1", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A");
    env.avanzar(61_000);
    const lease = await adquirirLease(env.db, SERIE, "B");
    expect(lease.fence).toBe(2n);
    expect(env.datos.series[0].LeaseOwner).toBe("B");
  });

  it("abre una TX corta con lock_timeout, hace SELECT … FOR UPDATE y el reclamo suma 1 al fence", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A");

    expect(env.transacciones.total).toBe(1);
    expect(env.transacciones.abiertas).toBe(0);
    const textos = env.consultas.map((c) => c.text);
    expect(textos[0]).toMatch(/^SET LOCAL lock_timeout/);
    expect(textos.some((t) => /^SELECT .* FOR UPDATE$/.test(t))).toBe(true);
    expect(textos.some((t) => t.includes('"FenceToken" = "FenceToken" + 1'))).toBe(true);
    // Nunca locks de sesión.
    expect(textos.some((t) => /pg_advisory_lock\b/.test(t))).toBe(false);
  });

  it("dos reclamos concurrentes: gana uno solo, el otro recibe 409 reintentable", async () => {
    const env = crearDbFalso();
    const resultados = await Promise.allSettled([
      adquirirLease(env.db, SERIE, "A"),
      adquirirLease(env.db, SERIE, "B"),
    ]);

    const ok = resultados.filter((r) => r.status === "fulfilled");
    const error = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(error).toHaveLength(1);
    expect(error[0].reason).toBeInstanceOf(SerieOcupadaError);
    expect(error[0].reason.statusCode).toBe(409);
    expect(error[0].reason.details).toMatchObject({ motivo: "SERIE_OCUPADA", reintentable: true });
    expect(env.datos.series).toHaveLength(1);
    expect(env.datos.series[0].FenceToken).toBe(1n);
  });

  it("lease vigente de otro owner: SerieOcupadaError (409)", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A");
    env.avanzar(10_000);

    const e = await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieOcupadaError);
    expect(e.statusCode).toBe(409);
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "A", FenceToken: 1n });
  });

  it("lease vencido y sin reserva: se reclama con otro owner y fence + 1", async () => {
    const env = crearDbFalso();
    await adquirirLease(env.db, SERIE, "A");
    env.avanzar(60_001);
    const lease = await adquirirLease(env.db, SERIE, "B");
    expect(lease.fence).toBe(2n);
    expect(env.datos.series[0].LeaseOwner).toBe("B");
  });

  it("reserva activa: 409 aunque el lease haya vencido, con el intento bloqueante", async () => {
    const env = crearDbFalso();
    const { reserva } = await reservado(env);
    env.avanzar(3_600_000); // el lease de A venció hace rato

    const e = await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieConReservaActivaError);
    expect(e.statusCode).toBe(409);
    expect(e.intentoBloqueanteId).toBe(reserva.intentoId);
    expect(e.details).toMatchObject({
      motivo: "SERIE_CON_RESERVA_ACTIVA",
      intentoBloqueanteId: Number(reserva.intentoId),
    });
    // No se tocó el fence ni el owner.
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "owner-A", FenceToken: 1n });
  });

  it("reserva activa con lease vigente (emisión en vuelo): SerieOcupadaError reintentable, no 'aguardando verificación'", async () => {
    const env = crearDbFalso();
    await reservado(env);
    const e = await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieOcupadaError);
    expect(e.details).toMatchObject({ motivo: "SERIE_OCUPADA", reintentable: true });
    // No se tocó el fence ni el owner.
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "owner-A", FenceToken: 1n });
  });

  it("reserva activa: justo al vencer el lease pasa de SerieOcupada a SerieConReservaActiva", async () => {
    const env = crearDbFalso();
    await reservado(env);
    env.avanzar(30_000);
    await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieOcupadaError);
    env.avanzar(30_001);
    await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieConReservaActivaError);
  });

  describe("recuperarIntentoId (Recuperar / Resolver de T07)", () => {
    it("deja pasar la barrera sólo si la reserva es de ese intento", async () => {
      const env = crearDbFalso();
      const { reserva } = await reservado(env);
      env.avanzar(61_000);

      const lease = await adquirirLease(env.db, SERIE, "B", {
        recuperarIntentoId: reserva.intentoId,
      });
      expect(lease.fence).toBe(2n);
      // La reserva sigue en pie: el lease no la libera.
      expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
      expect(env.datos.series[0].LeaseOwner).toBe("B");
    });

    it("una reserva de OTRO intento sigue bloqueando", async () => {
      const env = crearDbFalso();
      const { reserva } = await reservado(env);
      env.avanzar(61_000);

      await rechazaCon(
        adquirirLease(env.db, SERIE, "B", { recuperarIntentoId: reserva.intentoId + 99n }),
        SerieConReservaActivaError,
      );
    });

    it("con el lease del dueño original todavía vigente da SerieOcupada", async () => {
      const env = crearDbFalso();
      const { reserva } = await reservado(env);
      await rechazaCon(
        adquirirLease(env.db, SERIE, "B", { recuperarIntentoId: reserva.intentoId }),
        SerieOcupadaError,
      );
    });
  });

  it("dos creadores simultáneos de la misma serie: la fila queda única y nadie falla al crearla", async () => {
    const env = crearDbFalso();
    // Antes del INSERT del primero, otro proceso ya creó la fila (ON CONFLICT DO NOTHING).
    env.hooks.alInsertarSerie = () => {
      env.hooks.alInsertarSerie = undefined;
      env.datos.series.push({
        Id: 1n,
        CuitEmisor: SERIE.cuitEmisor,
        EntornoProduccion: SERIE.entornoProduccion,
        PuntoVenta: SERIE.puntoVenta,
        CbteTipo: SERIE.cbteTipo,
        LeaseOwner: null,
        FenceToken: 0n,
        LeaseExpiraEn: null,
        ReservaActivaIntentoId: null,
        UltimoCbteAutorizado: null,
        UltimaFechaCbte: null,
      });
      env.datos.seq.series = 1;
    };

    const lease = await adquirirLease(env.db, SERIE, "A");
    expect(env.datos.series).toHaveLength(1);
    expect(lease.serieId).toBe(1n);
    expect(lease.fence).toBe(1n);
  });

  it("series distintas no se bloquean entre sí; el comercio no es parte de la clave", async () => {
    const env = crearDbFalso();
    const otra = claveSerie({ ...SERIE, puntoVenta: 5 });
    await adquirirLease(env.db, SERIE, "A");
    await adquirirLease(env.db, otra, "B");
    expect(env.datos.series).toHaveLength(2);
  });

  it("valida owner y TTL", async () => {
    const env = crearDbFalso();
    await expect(adquirirLease(env.db, SERIE, "")).rejects.toThrow();
    await expect(adquirirLease(env.db, SERIE, "x".repeat(65))).rejects.toThrow();
    await expect(adquirirLease(env.db, SERIE, "A", { ttlMs: 0 })).rejects.toThrow();
    expect(env.transacciones.total).toBe(0);
  });

  it("generarOwnerLease devuelve un uuid que entra en LeaseOwner", () => {
    const a = generarOwnerLease();
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.length).toBeLessThanOrEqual(64);
    expect(generarOwnerLease()).not.toBe(a);
  });
});

// ---------------------------------------------------------------------------
// renovarLease
// ---------------------------------------------------------------------------

describe("renovarLease", () => {
  it("extiende el vencimiento del dueño vigente", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(40_000);
    await renovarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence, ttlMs: 60_000 });
    expect(env.datos.series[0].LeaseExpiraEn.getTime()).toBe(env.reloj.ahora + 60_000);
    expect(env.datos.series[0].FenceToken).toBe(1n); // no cambia el fence
  });

  it("lease vencido: LeasePerdidoError", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(60_001);
    await rechazaCon(
      renovarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence }),
      LeasePerdidoError,
    );
  });

  it("fence distinto: LeasePerdidoError y el lease del otro no se toca", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(61_000);
    const b = await adquirirLease(env.db, SERIE, "B");
    const expira = env.datos.series[0].LeaseExpiraEn.getTime();

    await rechazaCon(
      renovarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence }),
      LeasePerdidoError,
    );
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "B", FenceToken: b.fence });
    expect(env.datos.series[0].LeaseExpiraEn.getTime()).toBe(expira);
  });

  it("owner distinto con el fence correcto: LeasePerdidoError", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    await rechazaCon(
      renovarLease(env.db, { serieId: lease.serieId, owner: "otro", fence: lease.fence }),
      LeasePerdidoError,
    );
  });

  it("el SQL pide owner, fence y vigencia", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.consultas.length = 0;
    await renovarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence });
    const sql = env.consultas.find((c) => c.text.startsWith("UPDATE"))!.text;
    expect(sql).toMatch(/"LeaseOwner" = \$\d/);
    expect(sql).toMatch(/"FenceToken" = \$\d/);
    expect(sql).toContain('"LeaseExpiraEn" > (now()');
  });
});

// ---------------------------------------------------------------------------
// liberarLease
// ---------------------------------------------------------------------------

describe("liberarLease", () => {
  it("el dueño vigente suelta el lease sin esperar al TTL y el siguiente lo toma con fence + 1", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");

    const liberado = await liberarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence });

    expect(liberado).toBe(true);
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: null, LeaseExpiraEn: null });
    const b = await adquirirLease(env.db, SERIE, "B"); // sin avanzar el reloj
    expect(b.fence).toBe(lease.fence + 1n);
  });

  it("NO toca la reserva activa: soltar el lease no libera un número", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);

    await liberarLease(env.db, { serieId: lease.serieId, owner: "owner-A", fence: lease.fence });

    expect(env.datos.series[0].LeaseOwner).toBeNull();
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
    await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieConReservaActivaError);
  });

  it("si el lease ya es de otro (fence distinto) no hace nada y devuelve false", async () => {
    const env = crearDbFalso();
    const a = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(61_000);
    const b = await adquirirLease(env.db, SERIE, "B");

    const liberado = await liberarLease(env.db, { serieId: a.serieId, owner: "A", fence: a.fence });

    expect(liberado).toBe(false);
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "B", FenceToken: b.fence });
    expect(env.datos.series[0].LeaseExpiraEn).not.toBeNull();
  });

  it("owner distinto con el fence correcto no libera; liberar dos veces es inofensivo", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");

    expect(await liberarLease(env.db, { serieId: lease.serieId, owner: "otro", fence: lease.fence })).toBe(false);
    expect(env.datos.series[0].LeaseOwner).toBe("A");
    expect(await liberarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence })).toBe(true);
    expect(await liberarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence })).toBe(false);
  });

  it("el SQL pide serie, owner y fence (nunca la vigencia ni toca la reserva)", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.consultas.length = 0;
    await liberarLease(env.db, { serieId: lease.serieId, owner: "A", fence: lease.fence });
    const sql = env.consultas.find((c) => c.text.startsWith("UPDATE"))!.text;
    expect(sql).toMatch(/"LeaseOwner" = \$\d/);
    expect(sql).toMatch(/"FenceToken" = \$\d/);
    expect(sql).not.toContain("ReservaActivaIntentoId");
    expect(env.transacciones.abiertas).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// reservarNumero (TX 3B)
// ---------------------------------------------------------------------------

describe("reservarNumero", () => {
  it("camino feliz: crea la FE, el intento SOLICITANDO congelado y la reserva durable", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);

    expect(reserva).toMatchObject({ intentoNumero: 1, cbteNumero: 120 });
    expect(reserva.intentoUuid).toMatch(/^[0-9a-f-]{36}$/);

    const intento = env.datos.intentos[0];
    expect(intento).toMatchObject({
      TenantId: T1,
      ComprobanteId: 1000n,
      FacturaElectronicaId: reserva.facturaElectronicaId,
      SerieFiscalId: lease.serieId,
      IntentoNumero: 1,
      TipoAccion: "SOLICITUD_INICIAL",
      EstadoIntento: "SOLICITANDO",
      FenceTokenUsado: lease.fence,
      CuitEmisor: "20123456786",
      EntornoProduccion: true,
      PuntoVenta: 4,
      CbteTipo: 6,
      CbteNumero: 120,
      UsuarioId: 55n,
      ProcesoOrigen: "VENTA",
    });
    expect(intento.CbteFch.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(intento.PayloadNormalizado).toMatchObject({ CbteTipo: 6, ImpTotal: 121, DocTipo: 99 });

    // Reserva durable en la serie.
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(intento.Id);

    // FE creada con identidad congelada y apuntando al intento vigente.
    const fe = env.datos.fes[0];
    expect(fe).toMatchObject({
      TenantId: T1,
      ComprobanteId: 1000n,
      SucursalId: 7n,
      IntentoVigenteId: intento.Id,
      CbteNumero: 120,
      CuitEmisor: "20123456786",
      EntornoProduccion: true,
      PuntoVenta: 4,
      CbteTipo: 6,
      EstadoTecnico: "SOLICITANDO",
      Estado: "PENDIENTE",
      DocTipo: 99,
      DocNro: "0",
      ImpTotal: 121,
      ImpIva: 21,
    });
    expect(fe.CbteFch.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(env.datos.ivas).toEqual([
      expect.objectContaining({ FacturaElectronicaId: fe.Id, IvaAfipId: 5, BaseImponible: 100, Importe: 21 }),
    ]);
  });

  it("todo cuelga de un UPDATE fenced (owner, fence y lease vigente) en una TX corta", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.consultas.length = 0;
    await reservarNumero(env.db, paramsReserva(lease, "A"));

    const textos = env.consultas.map((c) => c.text);
    expect(textos[0]).toMatch(/^SET LOCAL lock_timeout/);
    const fenced = textos.find((t) => t.startsWith('UPDATE "SerieFiscal"'))!;
    expect(fenced).toMatch(/"LeaseOwner" = \$\d/);
    expect(fenced).toMatch(/"FenceToken" = \$\d/);
    expect(fenced).toContain('"LeaseExpiraEn" > (now()');
    expect(env.transacciones.abiertas).toBe(0);
  });

  it("FE existente rechazada: se reutiliza (sin borrar), IntentoNumero siguiente y número nuevo", async () => {
    const env = crearDbFalso();
    // Intento 1 rechazado por ARCA: la FE quedó sin número y el número 120 quedó libre.
    const primero = await reservado(env, "A", { numero: 120 });
    await consolidar(env.db, {
      serieId: primero.lease.serieId,
      owner: "A",
      fence: primero.lease.fence,
      intentoId: primero.reserva.intentoId,
      resultado: RECHAZO,
    });
    const feId = env.datos.fes[0].Id;
    expect(env.datos.fes[0].CbteNumero).toBeNull();

    const lease2 = await adquirirLease(env.db, SERIE, "B");
    const r2 = await reservarNumero(
      env.db,
      paramsReserva(lease2, "B", { numero: 121, tipoAccion: "REPROCESO" }),
    );

    expect(r2.intentoNumero).toBe(2);
    expect(r2.facturaElectronicaId).toBe(feId);
    expect(env.datos.fes).toHaveLength(1); // no se borró ni se duplicó
    expect(env.datos.intentos).toHaveLength(2); // el intento rechazado sigue
    expect(env.datos.fes[0]).toMatchObject({
      CbteNumero: 121,
      EstadoTecnico: "SOLICITANDO",
      Estado: "PENDIENTE",
      Reprocesado: true,
      Resultado: null,
      ResponseXml: null,
      IntentoVigenteId: r2.intentoId,
    });
    expect(env.datos.intentos[0]).toMatchObject({
      EstadoIntento: "RECHAZO_ARCA_CONFIRMADO",
      CbteNumero: 120,
    });
  });

  it("FE reutilizada: el IVA se reemplaza por el del payload nuevo dentro de la misma TX (no queda el del intento anterior)", async () => {
    const env = crearDbFalso();
    // Intento 1 (IVA 21%) rechazado por ARCA; la FE y su IVA quedan.
    const primero = await reservado(env, "A", { numero: 120 });
    await consolidar(env.db, {
      serieId: primero.lease.serieId,
      owner: "A",
      fence: primero.lease.fence,
      intentoId: primero.reserva.intentoId,
      resultado: RECHAZO,
    });
    expect(env.datos.ivas).toHaveLength(1);
    expect(env.datos.ivas[0]).toMatchObject({ IvaAfipId: 5, BaseImponible: 100, Importe: 21 });
    const feId = env.datos.fes[0].Id;

    // Reproceso con otro desglose (dos alícuotas): el comprobante cambió entre intentos.
    const lease2 = await adquirirLease(env.db, SERIE, "B");
    env.consultas.length = 0;
    await reservarNumero(
      env.db,
      paramsReserva(lease2, "B", {
        numero: 121,
        tipoAccion: "REPROCESO",
        payloadNormalizado: payload({
          CbteDesde: 121,
          CbteHasta: 121,
          ImpTotal: 231,
          ImpNeto: 200,
          ImpIVA: 31,
          Iva: [
            { Id: 4, BaseImp: 100, Importe: 10.5 },
            { Id: 5, BaseImp: 100, Importe: 20.5 },
          ],
        }),
      }),
    );

    expect(env.datos.fes).toHaveLength(1);
    expect(env.datos.ivas.map((i) => [i.FacturaElectronicaId, i.IvaAfipId, i.Importe])).toEqual([
      [feId, 4, 10.5],
      [feId, 5, 20.5],
    ]);
    // El payload completo del intento anterior sigue en su intento (no es evidencia perdida)
    expect(env.datos.intentos[0].PayloadNormalizado.Iva).toEqual([{ Id: 5, BaseImp: 100, Importe: 21 }]);
  });

  it("FE reutilizada con un payload sin IVA (factura C): los renglones de IVA viejos se van", async () => {
    const env = crearDbFalso();
    const primero = await reservado(env, "A", { numero: 120 });
    await consolidar(env.db, {
      serieId: primero.lease.serieId,
      owner: "A",
      fence: primero.lease.fence,
      intentoId: primero.reserva.intentoId,
      resultado: RECHAZO,
    });
    const lease2 = await adquirirLease(env.db, SERIE, "B");
    await reservarNumero(
      env.db,
      paramsReserva(lease2, "B", {
        numero: 121,
        payloadNormalizado: payload({ CbteDesde: 121, CbteHasta: 121, ImpNeto: 121, ImpIVA: 0, Iva: undefined }),
      }),
    );
    expect(env.datos.ivas).toHaveLength(0);
  });

  it("si la reserva aborta (lease perdido) el IVA de la FE reutilizada no se toca", async () => {
    const env = crearDbFalso();
    const primero = await reservado(env, "A", { numero: 120 });
    await consolidar(env.db, {
      serieId: primero.lease.serieId,
      owner: "A",
      fence: primero.lease.fence,
      intentoId: primero.reserva.intentoId,
      resultado: RECHAZO,
    });
    const lease2 = await adquirirLease(env.db, SERIE, "B");
    env.avanzar(61_000);
    await adquirirLease(env.db, SERIE, "C");

    await rechazaCon(
      reservarNumero(
        env.db,
        paramsReserva(lease2, "B", {
          numero: 121,
          payloadNormalizado: payload({ Iva: [{ Id: 4, BaseImp: 100, Importe: 10.5 }] }),
        }),
      ),
      LeasePerdidoError,
    );
    expect(env.datos.ivas).toHaveLength(1);
    expect(env.datos.ivas[0]).toMatchObject({ IvaAfipId: 5 });
  });

  it("el IntentoNumero es el siguiente del comprobante (no del tenant)", async () => {
    const env = crearDbFalso();
    env.datos.intentos.push(
      { Id: 90n, TenantId: T1, ComprobanteId: 1000n, IntentoNumero: 1, EstadoIntento: "RECHAZO_ARCA_CONFIRMADO", CbteNumero: 50 },
      { Id: 91n, TenantId: T1, ComprobanteId: 1000n, IntentoNumero: 2, EstadoIntento: "ERROR_PREVALIDACION", CbteNumero: null },
      { Id: 92n, TenantId: T1, ComprobanteId: 2000n, IntentoNumero: 9, EstadoIntento: "RECHAZO_ARCA_CONFIRMADO", CbteNumero: 60 },
    );
    env.datos.seq.intentos = 92;
    const { reserva } = await reservado(env);
    expect(reserva.intentoNumero).toBe(3);
  });

  it("fence vencido (otro tomó el lease): LeasePerdidoError y no se crea nada", async () => {
    const env = crearDbFalso();
    const a = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(61_000);
    await adquirirLease(env.db, SERIE, "B"); // fence 2
    const antes = structuredClone(env.datos);

    await rechazaCon(reservarNumero(env.db, paramsReserva(a, "A")), LeasePerdidoError);

    expect(env.datos.intentos).toHaveLength(0);
    expect(env.datos.fes).toHaveLength(0);
    expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "B", FenceToken: 2n });
    expect(env.datos).toEqual(antes);
  });

  it("lease vencido por reloj (aunque nadie lo haya tomado): no reserva", async () => {
    const env = crearDbFalso();
    const a = await adquirirLease(env.db, SERIE, "A");
    env.avanzar(60_001);
    await rechazaCon(reservarNumero(env.db, paramsReserva(a, "A")), LeasePerdidoError);
    expect(env.datos.intentos).toHaveLength(0);
  });

  it("owner distinto con el fence correcto: LeasePerdidoError", async () => {
    const env = crearDbFalso();
    const a = await adquirirLease(env.db, SERIE, "A");
    await rechazaCon(reservarNumero(env.db, paramsReserva(a, "impostor")), LeasePerdidoError);
    expect(env.datos.intentos).toHaveLength(0);
  });

  it("barrera: con una reserva activa otro comprobante no puede reservar ni tomar el lease", async () => {
    const env = crearDbFalso();
    await reservado(env, "A", { comprobanteId: 1000n });
    env.avanzar(61_000);
    await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieConReservaActivaError);
    expect(env.datos.intentos).toHaveLength(1);
  });

  it("defensa: si la serie ya trae una reserva no pisa nada y lo informa", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    env.datos.series[0].ReservaActivaIntentoId = 555n;
    await rechazaCon(reservarNumero(env.db, paramsReserva(lease, "A")), SerieConReservaActivaError);
    expect(env.datos.intentos).toHaveLength(0);
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(555n);
  });

  describe("número con dueño vivo en la serie", () => {
    it.each(["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"])(
      "un intento %s de otro comprobante ocupa el número",
      async (estado) => {
        const env = crearDbFalso();
        env.datos.intentos.push({
          Id: 90n,
          TenantId: T2, // otro comercio con el mismo CUIT: misma serie (FIS-D08)
          ComprobanteId: 5n,
          IntentoNumero: 1,
          EstadoIntento: estado,
          CuitEmisor: SERIE.cuitEmisor,
          EntornoProduccion: true,
          PuntoVenta: 4,
          CbteTipo: 6,
          CbteNumero: 120,
        });
        const lease = await adquirirLease(env.db, SERIE, "A");

        const e = await rechazaCon(
          reservarNumero(env.db, paramsReserva(lease, "A")),
          NumeroOcupadoError,
        );
        expect(e.statusCode).toBe(409);
        expect(e.details).toMatchObject({ motivo: "NUMERO_OCUPADO", cbteNumero: 120, causa: "INTENTO_VIVO" });
        expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
        expect(env.datos.fes).toHaveLength(0);
      },
    );

    it.each(["RECHAZO_ARCA_CONFIRMADO", "ERROR_PREVALIDACION"])(
      "un intento %s libera el número",
      async (estado) => {
        const env = crearDbFalso();
        env.datos.intentos.push({
          Id: 90n,
          TenantId: T1,
          ComprobanteId: 5n,
          IntentoNumero: 1,
          EstadoIntento: estado,
          CuitEmisor: SERIE.cuitEmisor,
          EntornoProduccion: true,
          PuntoVenta: 4,
          CbteTipo: 6,
          CbteNumero: 120,
        });
        env.datos.seq.intentos = 90;
        const { reserva } = await reservado(env);
        expect(reserva.cbteNumero).toBe(120);
      },
    );

    it("el mismo número en otra serie (otro PV) no choca", async () => {
      const env = crearDbFalso();
      env.datos.intentos.push({
        Id: 90n,
        TenantId: T1,
        ComprobanteId: 5n,
        IntentoNumero: 1,
        EstadoIntento: "AUTORIZADO",
        CuitEmisor: SERIE.cuitEmisor,
        EntornoProduccion: true,
        PuntoVenta: 9,
        CbteTipo: 6,
        CbteNumero: 120,
      });
      env.datos.seq.intentos = 90;
      const { reserva } = await reservado(env);
      expect(reserva.cbteNumero).toBe(120);
    });
  });

  describe("facturas electrónicas históricas", () => {
    function feHistorica(extra: Fila): Fila {
      return {
        Id: 70n,
        TenantId: T1,
        ComprobanteId: 5n,
        PuntoVenta: 4,
        CbteTipo: 6,
        CbteNumero: 120,
        CuitEmisor: null,
        EntornoProduccion: null,
        Estado: "AUTORIZADO",
        ...extra,
      };
    }

    it("FE autorizada histórica (sin identidad) del mismo comercio bloquea ese número", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({}));
      const lease = await adquirirLease(env.db, SERIE, "A");
      const e = await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        NumeroOcupadoError,
      );
      expect(e.causa).toBe("FE_AUTORIZADA");
      expect(env.datos.intentos).toHaveLength(0);
    });

    it("FE PENDIENTE histórica con ese número del mismo comercio bloquea ese número", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({ Estado: "PENDIENTE" }));
      const lease = await adquirirLease(env.db, SERIE, "A");
      const e = await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        NumeroOcupadoError,
      );
      expect(e.causa).toBe("FE_PENDIENTE_HISTORICA");
      expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
    });

    it("sólo bloquea ese número: otro número de la misma serie se reserva", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({ Estado: "PENDIENTE" }));
      const lease = await adquirirLease(env.db, SERIE, "A");
      const r = await reservarNumero(env.db, paramsReserva(lease, "A", { numero: 121 }));
      expect(r.cbteNumero).toBe(121);
    });

    it("una histórica de OTRO comercio sin identidad no bloquea", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({ TenantId: T2, Estado: "PENDIENTE" }));
      const { reserva } = await reservado(env);
      expect(reserva.cbteNumero).toBe(120);
    });

    it("una histórica RECHAZADA con ese número no bloquea", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({ Estado: "RECHAZADO" }));
      const { reserva } = await reservado(env);
      expect(reserva.cbteNumero).toBe(120);
    });

    it("una histórica de otro punto de venta o tipo no bloquea", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(feHistorica({ PuntoVenta: 5 }), feHistorica({ Id: 71n, CbteTipo: 1 }));
      const { reserva } = await reservado(env);
      expect(reserva.cbteNumero).toBe(120);
    });

    it("FE autorizada con identidad real (otro comercio, mismo CUIT) bloquea ese número", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(
        feHistorica({
          TenantId: T2,
          CuitEmisor: SERIE.cuitEmisor,
          EntornoProduccion: true,
        }),
      );
      const lease = await adquirirLease(env.db, SERIE, "A");
      const e = await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        NumeroOcupadoError,
      );
      expect(e.causa).toBe("FE_AUTORIZADA");
    });

    it("FE autorizada de otro CUIT con el mismo número no bloquea", async () => {
      const env = crearDbFalso();
      env.datos.fes.push(
        feHistorica({ TenantId: T2, CuitEmisor: "30111111119", EntornoProduccion: true }),
      );
      const { reserva } = await reservado(env);
      expect(reserva.cbteNumero).toBe(120);
    });
  });

  describe("el comprobante nunca pide un segundo número vivo", () => {
    it.each(["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"])(
      "con un intento %s propio",
      async (estado) => {
        const env = crearDbFalso();
        env.datos.intentos.push({
          Id: 90n,
          TenantId: T1,
          ComprobanteId: 1000n,
          IntentoNumero: 1,
          EstadoIntento: estado,
          CuitEmisor: SERIE.cuitEmisor,
          EntornoProduccion: true,
          PuntoVenta: 4,
          CbteTipo: 6,
          CbteNumero: 119,
        });
        const lease = await adquirirLease(env.db, SERIE, "A");
        const e = await rechazaCon(
          reservarNumero(env.db, paramsReserva(lease, "A", { numero: 121 })),
          ComprobanteConIntentoVivoError,
        );
        expect(e.details).toMatchObject({ motivo: "COMPROBANTE_CON_INTENTO_VIVO" });
        expect(env.datos.intentos).toHaveLength(1);
      },
    );

    it("con la FE ya autorizada", async () => {
      const env = crearDbFalso();
      env.datos.fes.push({ Id: 70n, TenantId: T1, ComprobanteId: 1000n, Estado: "AUTORIZADO", CbteNumero: 90 });
      const lease = await adquirirLease(env.db, SERIE, "A");
      await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        ComprobanteConIntentoVivoError,
      );
    });

    it("con una FE PENDIENTE histórica con número (incierta)", async () => {
      const env = crearDbFalso();
      env.datos.fes.push({ Id: 70n, TenantId: T1, ComprobanteId: 1000n, Estado: "PENDIENTE", CbteNumero: 90 });
      const lease = await adquirirLease(env.db, SERIE, "A");
      await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A", { numero: 121 })),
        ComprobanteConIntentoVivoError,
      );
      expect(env.datos.fes).toHaveLength(1);
    });

    it("una FE PENDIENTE sin número (prevalidación o no solicitada) sí puede pedir número", async () => {
      const env = crearDbFalso();
      env.datos.fes.push({ Id: 70n, TenantId: T1, ComprobanteId: 1000n, Estado: "PENDIENTE", CbteNumero: null });
      env.datos.seq.fes = 70;
      const { reserva } = await reservado(env);
      expect(reserva.facturaElectronicaId).toBe(70n);
      expect(env.datos.fes).toHaveLength(1);
    });
  });

  describe("violación del índice único parcial (P2002)", () => {
    it("otro proceso se quedó con el número entre el chequeo y el insert: NumeroOcupadoError y rollback", async () => {
      const env = crearDbFalso();
      const lease = await adquirirLease(env.db, SERIE, "A");
      env.hooks.antesDeCrearIntento = () => {
        env.hooks.antesDeCrearIntento = undefined;
        env.datos.intentos.push({
          Id: 800n,
          TenantId: T2,
          ComprobanteId: 8n,
          IntentoNumero: 1,
          EstadoIntento: "SOLICITANDO",
          CuitEmisor: SERIE.cuitEmisor,
          EntornoProduccion: true,
          PuntoVenta: 4,
          CbteTipo: 6,
          CbteNumero: 120,
        });
      };

      const e = await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        NumeroOcupadoError,
      );
      expect(e.causa).toBe("INDICE_UNICO");
      expect(e.statusCode).toBe(409);
      // Todo lo de la TX se revirtió: ni FE, ni segundo intento, ni reserva.
      expect(env.datos.fes).toHaveLength(0);
      expect(env.datos.intentos.filter((i) => i.Id !== 800n)).toHaveLength(0);
      expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
    });

    it("dos intentos simultáneos del mismo comprobante: IntentoConcurrenteError", async () => {
      const env = crearDbFalso();
      const lease = await adquirirLease(env.db, SERIE, "A");
      env.hooks.antesDeCrearIntento = () => {
        env.hooks.antesDeCrearIntento = undefined;
        env.datos.intentos.push({
          Id: 800n,
          TenantId: T1,
          ComprobanteId: 1000n,
          IntentoNumero: 1,
          EstadoIntento: "ERROR_PREVALIDACION",
          CbteNumero: null,
        });
      };
      await rechazaCon(
        reservarNumero(env.db, paramsReserva(lease, "A")),
        IntentoConcurrenteError,
      );
    });
  });

  it("la identidad pedida tiene que ser la de la serie del lease", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    await expect(
      reservarNumero(
        env.db,
        paramsReserva(lease, "A", { identidad: { ...SERIE, puntoVenta: 5, cbteFch: "20261211" } }),
      ),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(env.datos.intentos).toHaveLength(0);
    expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
  });

  it("el payload se guarda sin secretos", async () => {
    const env = crearDbFalso();
    const sucio = {
      ...payload(),
      Token: "TOKEN-SECRETO",
      Sign: "SIGN-SECRETO",
      certificado: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----",
      Opcionales: [{ Id: "2101", Valor: "-----BEGIN PRIVATE KEY-----\nxyz\n-----END PRIVATE KEY-----" }],
    } as VoucherData;
    await reservado(env, "A", { payloadNormalizado: sucio });

    const guardado = JSON.stringify([env.datos.intentos[0].PayloadNormalizado, env.datos.fes[0].RequestXml]);
    expect(guardado).not.toMatch(/TOKEN-SECRETO|SIGN-SECRETO|BEGIN CERTIFICATE|BEGIN PRIVATE KEY|abc|xyz/);
    expect(env.datos.intentos[0].PayloadNormalizado).toMatchObject({ ImpTotal: 121 });
  });

  it("acepta la fecha como YYYY-MM-DD o Date", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    await reservarNumero(
      env.db,
      paramsReserva(lease, "A", { identidad: { ...SERIE, cbteFch: new Date("2026-12-09T03:00:00Z") } }),
    );
    expect(env.datos.intentos[0].CbteFch.toISOString()).toBe("2026-12-09T00:00:00.000Z");
  });

  it("valida el número y la fecha antes de abrir la transacción", async () => {
    const env = crearDbFalso();
    const lease = await adquirirLease(env.db, SERIE, "A");
    const antes = env.transacciones.total;
    await expect(reservarNumero(env.db, paramsReserva(lease, "A", { numero: 0 }))).rejects.toThrow();
    await expect(
      reservarNumero(env.db, paramsReserva(lease, "A", { identidad: { ...SERIE, cbteFch: "2026-13-45" } })),
    ).rejects.toThrow();
    expect(env.transacciones.total).toBe(antes);
  });

  it("nunca se llama a la base por fuera de una transacción (el db falso sólo abre TX)", async () => {
    const env = crearDbFalso();
    await reservado(env);
    expect(Object.keys(env.db)).toEqual(["$transaction"]);
    expect(env.transacciones.abiertas).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// consolidar (TX 4)
// ---------------------------------------------------------------------------

describe("consolidar", () => {
  it("AUTORIZADO: intento y FE autorizados, UltimoCbteAutorizado, libera lease y reserva", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);

    const r = aplicada(
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      }),
    );

    expect(r).toMatchObject({
      tardia: false,
      tipo: "AUTORIZADO",
      intentoId: reserva.intentoId,
      tenantId: T1,
      comprobanteId: 1000n,
      facturaElectronicaId: reserva.facturaElectronicaId,
      cbteNumero: 120,
      estadoIntento: "AUTORIZADO",
    });
    expect(env.datos.intentos[0]).toMatchObject({ EstadoIntento: "AUTORIZADO", Resultado: "A" });
    expect(env.datos.fes[0]).toMatchObject({
      Estado: "AUTORIZADO",
      EstadoTecnico: "AUTORIZADO",
      Resultado: "A",
      CAE: "70123456789012",
      CbteNumero: 120,
    });
    expect(env.datos.fes[0].CAEFchVto.toISOString()).toBe("2026-12-21T00:00:00.000Z");
    expect(env.datos.fes[0].FechaAutorizacionArca.toISOString()).toBe("2026-12-11T15:00:00.000Z");
    expect(env.datos.series[0]).toMatchObject({
      LeaseOwner: null,
      LeaseExpiraEn: null,
      ReservaActivaIntentoId: null,
      UltimoCbteAutorizado: 120,
    });
    expect(env.datos.series[0].UltimaFechaCbte.toISOString()).toBe("2026-12-11T00:00:00.000Z");
  });

  it("AUTORIZADO: UltimoCbteAutorizado nunca retrocede", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    env.datos.series[0].UltimoCbteAutorizado = 500;
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: AUTORIZADO,
    });
    expect(env.datos.series[0].UltimoCbteAutorizado).toBe(500);
  });

  it("AUTORIZADO libera la serie: el siguiente toma el lease y el número 121", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: AUTORIZADO,
    });
    const l2 = await adquirirLease(env.db, SERIE, "owner-B");
    const r2 = await reservarNumero(
      env.db,
      paramsReserva(l2, "owner-B", { comprobanteId: 2000n, numero: 121 }),
    );
    expect(l2.fence).toBe(2n);
    expect(r2.cbteNumero).toBe(121);
  });

  it("AUTORIZADO sin pasar por el SQL con vencimiento: el dueño que no fue reemplazado consolida aunque haya pasado el TTL", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    env.avanzar(10 * 60_000); // el lease venció, pero nadie lo reclamó (la reserva lo impide)

    const r = aplicada(
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      }),
    );
    expect(r.estadoIntento).toBe("AUTORIZADO");
    expect(env.datos.series[0].ReservaActivaIntentoId).toBeNull();
  });

  it("RECHAZO_CONFIRMADO: intento rechazado, FE RECHAZADO sin CbteNumero, libera lease y reserva", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);

    const r = aplicada(
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: RECHAZO,
      }),
    );

    expect(r.estadoIntento).toBe("RECHAZO_ARCA_CONFIRMADO");
    expect(r.cbteNumero).toBe(120); // el número queda en el intento
    expect(env.datos.intentos[0]).toMatchObject({
      EstadoIntento: "RECHAZO_ARCA_CONFIRMADO",
      Resultado: "R",
      CodigosError: "10016: número inválido",
      CbteNumero: 120,
    });
    expect(env.datos.fes[0]).toMatchObject({
      Estado: "RECHAZADO",
      EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
      Resultado: "R",
      CbteNumero: null,
      CAE: null,
    });
    expect(env.datos.series[0]).toMatchObject({
      LeaseOwner: null,
      LeaseExpiraEn: null,
      ReservaActivaIntentoId: null,
    });
    expect(env.datos.series[0].UltimoCbteAutorizado).toBeNull();
  });

  it("RECHAZO_CONFIRMADO libera el número: otro comprobante puede reservar el 120", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: RECHAZO,
    });
    const l2 = await adquirirLease(env.db, SERIE, "owner-B");
    const r2 = await reservarNumero(
      env.db,
      paramsReserva(l2, "owner-B", { comprobanteId: 2000n, numero: 120 }),
    );
    expect(r2.cbteNumero).toBe(120);
  });

  it("INCIERTO: intento y FE RESULTADO_INCIERTO, libera el lease y CONSERVA la reserva", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);

    const r = aplicada(
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: INCIERTO,
      }),
    );

    expect(r.estadoIntento).toBe("RESULTADO_INCIERTO");
    expect(env.datos.intentos[0]).toMatchObject({
      EstadoIntento: "RESULTADO_INCIERTO",
      CodigosError: "TIMEOUT",
      Mensaje: "Timeout esperando a ARCA",
      CbteNumero: 120,
    });
    expect(env.datos.fes[0]).toMatchObject({
      Estado: "PENDIENTE",
      EstadoTecnico: "RESULTADO_INCIERTO",
      CbteNumero: 120,
    });
    expect(env.datos.series[0]).toMatchObject({
      LeaseOwner: null,
      LeaseExpiraEn: null,
      ReservaActivaIntentoId: reserva.intentoId,
    });
  });

  it("INCIERTO sigue bloqueando la serie: 409 por reserva, salvo para recuperar ese mismo intento", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: INCIERTO,
    });

    await rechazaCon(adquirirLease(env.db, SERIE, "B"), SerieConReservaActivaError);
    const l2 = await adquirirLease(env.db, SERIE, "B", { recuperarIntentoId: reserva.intentoId });
    expect(l2.fence).toBe(2n);
  });

  it("recuperación: el nuevo dueño consolida el intento incierto como AUTORIZADO", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: INCIERTO,
    });
    const l2 = await adquirirLease(env.db, SERIE, "B", { recuperarIntentoId: reserva.intentoId });

    const r = aplicada(
      await consolidar(env.db, {
        serieId: l2.serieId,
        owner: "B",
        fence: l2.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      }),
    );
    expect(r.estadoIntento).toBe("AUTORIZADO");
    expect(env.datos.series[0]).toMatchObject({ ReservaActivaIntentoId: null, LeaseOwner: null });
    expect(env.datos.fes[0]).toMatchObject({ Estado: "AUTORIZADO", CbteNumero: 120 });
  });

  describe("fence vencido: respuesta tardía", () => {
    /** A reserva con fence 1, vence, B toma el lease (fence 2) para recuperar. */
    async function conLeaseRobado() {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      env.avanzar(61_000);
      const b = await adquirirLease(env.db, SERIE, "owner-B", {
        recuperarIntentoId: reserva.intentoId,
      });
      return { env, lease, reserva, b };
    }

    it.each([
      ["AUTORIZADO", AUTORIZADO],
      ["RECHAZO_CONFIRMADO", RECHAZO],
      ["INCIERTO", INCIERTO],
    ] as const)("%s tardío: no toca serie, FE ni intento y registra el evento", async (_n, resultado) => {
      const { env, lease, reserva, b } = await conLeaseRobado();
      const serieAntes = structuredClone(env.datos.series);
      const feAntes = structuredClone(env.datos.fes);
      const intentoAntes = structuredClone(env.datos.intentos);

      const r = tardia(
        await consolidar(env.db, {
          serieId: lease.serieId,
          owner: "owner-A",
          fence: lease.fence,
          intentoId: reserva.intentoId,
          resultado,
        }),
      );

      expect(r).toMatchObject({
        tardia: true,
        intentoId: reserva.intentoId,
        tenantId: T1,
        comprobanteId: 1000n,
      });
      expect(env.datos.series).toEqual(serieAntes);
      expect(env.datos.series[0]).toMatchObject({ LeaseOwner: "owner-B", FenceToken: b.fence });
      expect(env.datos.fes).toEqual(feAntes);
      expect(env.datos.intentos).toEqual(intentoAntes);

      expect(env.datos.eventos).toHaveLength(1);
      expect(env.datos.eventos[0]).toMatchObject({
        TenantId: T1,
        IntentoId: reserva.intentoId,
        Tipo: "RESPUESTA_TARDIA",
        FenceTokenUsado: lease.fence,
        Resultado: resultado.tipo,
      });
      expect(env.datos.eventos[0].Evidencia).toMatchObject({
        fenceTokenUsado: "1",
        owner: "owner-A",
        tipoResultado: resultado.tipo,
      });
    });

    it("AUTORIZADO tardío guarda el CAE y una huella sha256 de la respuesta sanitizada", async () => {
      const { env, lease, reserva } = await conLeaseRobado();
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      });
      const ev = env.datos.eventos[0].Evidencia;
      expect(ev.cae).toBe("70123456789012");
      expect(ev.huella).toMatch(/^[0-9a-f]{64}$/);
      expect(ev.respuesta).toEqual({ Resultado: "A", CAE: "70123456789012" });
    });

    it("no libera la reserva ni el lease del nuevo dueño", async () => {
      const { env, lease, reserva } = await conLeaseRobado();
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: RECHAZO,
      });
      expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
      expect(env.datos.series[0].LeaseOwner).toBe("owner-B");
      expect(env.datos.series[0].LeaseExpiraEn).not.toBeNull();
    });

    it("owner distinto con el fence correcto también es tardío", async () => {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      const r = await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "impostor",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      });
      expect(r.tardia).toBe(true);
      expect(env.datos.fes[0].EstadoTecnico).toBe("SOLICITANDO");
    });

    it("consolidar dos veces el mismo intento: el segundo es tardío y no pisa nada", async () => {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      const base = {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
      };
      aplicada(await consolidar(env.db, { ...base, resultado: AUTORIZADO }));
      tardia(await consolidar(env.db, { ...base, resultado: RECHAZO }));
      expect(env.datos.intentos[0].EstadoIntento).toBe("AUTORIZADO");
      expect(env.datos.fes[0].Estado).toBe("AUTORIZADO");
      expect(env.datos.eventos).toHaveLength(1);
    });

    it("omitirEventoSiYaAutorizado: si el intento ya está AUTORIZADO devuelve yaAutorizado y NO registra evento", async () => {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      const base = {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
      };
      aplicada(await consolidar(env.db, { ...base, resultado: AUTORIZADO }));

      const r = tardia(await consolidar(env.db, { ...base, resultado: AUTORIZADO, omitirEventoSiYaAutorizado: true }));

      expect(r).toMatchObject({ yaAutorizado: true, eventoId: null, intentoId: reserva.intentoId });
      expect(r.facturaElectronicaId).toBe(reserva.facturaElectronicaId);
      expect(env.datos.eventos).toHaveLength(0);
    });

    it("omitirEventoSiYaAutorizado: si el intento NO está autorizado igual se registra la respuesta tardía", async () => {
      const { env, lease, reserva } = await conLeaseRobado();
      const r = tardia(
        await consolidar(env.db, {
          serieId: lease.serieId,
          owner: "owner-A",
          fence: lease.fence,
          intentoId: reserva.intentoId,
          resultado: AUTORIZADO,
          omitirEventoSiYaAutorizado: true,
        }),
      );
      expect(r.yaAutorizado).toBeUndefined();
      expect(r.eventoId).not.toBeNull();
      expect(env.datos.eventos).toHaveLength(1);
      expect(env.datos.eventos[0].Tipo).toBe("RESPUESTA_TARDIA");
    });

    it("una serie reservada por otro intento tampoco se libera", async () => {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      // El mismo owner y fence, pero el intento que consolida no es el reservado.
      env.datos.intentos.push({
        Id: 900n,
        TenantId: T1,
        ComprobanteId: 3n,
        SerieFiscalId: lease.serieId,
        FacturaElectronicaId: 99n,
        IntentoNumero: 1,
        EstadoIntento: "RESULTADO_INCIERTO",
        CbteNumero: 77,
      });
      const r = await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: 900n,
        resultado: AUTORIZADO,
      });
      expect(r.tardia).toBe(true);
      expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
    });
  });

  it("el SQL de cada resultado pide serie, owner, fence y la reserva del intento", async () => {
    for (const resultado of [AUTORIZADO, RECHAZO, INCIERTO]) {
      const env = crearDbFalso();
      const { lease, reserva } = await reservado(env);
      env.consultas.length = 0;
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado,
      });
      const sql = env.consultas.find((c) => c.text.startsWith('UPDATE "SerieFiscal"'))!.text;
      expect(sql).toMatch(/WHERE "Id" = \$\d/);
      expect(sql).toMatch(/"LeaseOwner" = \$\d/);
      expect(sql).toMatch(/"FenceToken" = \$\d/);
      expect(sql).toMatch(/"ReservaActivaIntentoId" = \$\d/);
    }
  });

  it("las respuestas se guardan sin secretos (intento, FE y evento tardío)", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    const respuesta = {
      Resultado: "A",
      CAE: "70123456789012",
      Token: "TOKEN-SECRETO",
      Sign: "SIGN-SECRETO",
      raw: "<token>TOKEN-SECRETO</token><sign>SIGN-SECRETO</sign>",
    };
    const resultado: ResultadoConsolidacion = { ...AUTORIZADO, respuesta } as ResultadoConsolidacion;
    // Primero tardío (otro owner), después el real.
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "impostor",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado,
    });
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado,
    });
    const todo = JSON.stringify([env.datos.intentos, env.datos.fes, env.datos.eventos]);
    expect(todo).not.toContain("TOKEN-SECRETO");
    expect(todo).not.toContain("SIGN-SECRETO");
    expect(todo).toContain("70123456789012");
  });

  it("AUTORIZADO sin CAE es un error de programación: no escribe nada", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    const antes = structuredClone(env.datos);
    await expect(
      consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: { ...AUTORIZADO, cae: "" } as ResultadoConsolidacion,
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(env.datos).toEqual(antes);
  });

  it("un intento inexistente da 404 y uno de otra serie 500, sin escribir", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    const antes = structuredClone(env.datos);
    await expect(
      consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: 9999n,
        resultado: AUTORIZADO,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      consolidar(env.db, {
        serieId: lease.serieId + 1n,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(env.datos).toEqual(antes);
  });

  it("nunca recalcula DatosImpresion ni toca caja/stock: sólo devuelve lo necesario", async () => {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    const r = aplicada(
      await consolidar(env.db, {
        serieId: lease.serieId,
        owner: "owner-A",
        fence: lease.fence,
        intentoId: reserva.intentoId,
        resultado: AUTORIZADO,
      }),
    );
    expect(Object.keys(r)).toEqual(
      expect.arrayContaining(["comprobanteId", "tenantId", "facturaElectronicaId", "cbteNumero"]),
    );
  });
});

// ---------------------------------------------------------------------------
// liberarReservaConEvidencia
// ---------------------------------------------------------------------------

describe("liberarReservaConEvidencia", () => {
  const evidencia = {
    tipo: "NO_ENVIO_DEMOSTRADO" as const,
    motivo: "El proceso murió antes de abrir el socket (log de despliegue)",
    detalle: { fuente: "log", token: "TOKEN-SECRETO" },
  };

  async function incierto() {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: INCIERTO,
    });
    const l2 = await adquirirLease(env.db, SERIE, "sup", { recuperarIntentoId: reserva.intentoId });
    return { env, reserva, l2 };
  }

  it("libera lease y reserva con evidencia; el intento no se marca como rechazo de ARCA", async () => {
    const { env, reserva, l2 } = await incierto();
    const r = await liberarReservaConEvidencia(env.db, {
      serieId: l2.serieId,
      owner: "sup",
      fence: l2.fence,
      intentoId: reserva.intentoId,
      evidencia,
      usuarioId: 77n,
    });

    expect(r).toEqual({ intentoId: reserva.intentoId, comprobanteId: 1000n });
    expect(env.datos.series[0]).toMatchObject({ LeaseOwner: null, ReservaActivaIntentoId: null });
    expect(env.datos.intentos[0].EstadoIntento).toBe("ERROR_PREVALIDACION");
    expect(env.datos.intentos[0].EstadoIntento).not.toBe("RECHAZO_ARCA_CONFIRMADO");
    expect(env.datos.intentos[0].Motivo).toBe(evidencia.motivo);
    expect(env.datos.fes[0]).toMatchObject({ EstadoTecnico: "NO_SOLICITADA", CbteNumero: null, Estado: "PENDIENTE" });
    expect(env.datos.eventos[0]).toMatchObject({
      Tipo: "OBSERVACION",
      IntentoId: reserva.intentoId,
      UsuarioId: 77n,
      Mensaje: evidencia.motivo,
    });
    expect(JSON.stringify(env.datos)).not.toContain("TOKEN-SECRETO");
  });

  it("sin motivo suficiente o sin evidencia no hace nada", async () => {
    const { env, reserva, l2 } = await incierto();
    const antes = structuredClone(env.datos);
    const base = { serieId: l2.serieId, owner: "sup", fence: l2.fence, intentoId: reserva.intentoId };
    await expect(
      liberarReservaConEvidencia(env.db, { ...base, evidencia: { ...evidencia, motivo: "corto" } }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      liberarReservaConEvidencia(env.db, {
        ...base,
        evidencia: { ...evidencia, detalle: undefined as unknown },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      liberarReservaConEvidencia(env.db, {
        ...base,
        evidencia: { ...evidencia, tipo: "A_OJO" as never },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(env.datos).toEqual(antes);
  });

  it("con un fence vencido: LeasePerdidoError y la reserva queda", async () => {
    const { env, reserva, l2 } = await incierto();
    env.avanzar(61_000);
    await adquirirLease(env.db, SERIE, "otro", { recuperarIntentoId: reserva.intentoId });

    await rechazaCon(
      liberarReservaConEvidencia(env.db, {
        serieId: l2.serieId,
        owner: "sup",
        fence: l2.fence,
        intentoId: reserva.intentoId,
        evidencia,
      }),
      LeasePerdidoError,
    );
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
    expect(env.datos.intentos[0].EstadoIntento).toBe("RESULTADO_INCIERTO");
    expect(env.datos.eventos).toHaveLength(0);
  });

  it("no libera una reserva que es de otro intento", async () => {
    const { env, reserva, l2 } = await incierto();
    env.datos.intentos.push({
      Id: 900n,
      TenantId: T1,
      ComprobanteId: 3n,
      SerieFiscalId: l2.serieId,
      FacturaElectronicaId: null,
      IntentoNumero: 1,
      EstadoIntento: "RESULTADO_INCIERTO",
      CbteNumero: 77,
    });
    await rechazaCon(
      liberarReservaConEvidencia(env.db, {
        serieId: l2.serieId,
        owner: "sup",
        fence: l2.fence,
        intentoId: 900n,
        evidencia,
      }),
      LeasePerdidoError,
    );
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
  });
});

// ---------------------------------------------------------------------------
// marcarInconsistente
// ---------------------------------------------------------------------------

describe("marcarInconsistente", () => {
  const evidencia = { veredicto: "DISTINTO", diferencias: ["DocNro"], token: "TOKEN-SECRETO" };

  async function incierto() {
    const env = crearDbFalso();
    const { lease, reserva } = await reservado(env);
    await consolidar(env.db, {
      serieId: lease.serieId,
      owner: "owner-A",
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: INCIERTO,
    });
    const l2 = await adquirirLease(env.db, SERIE, "rec", { recuperarIntentoId: reserva.intentoId });
    return { env, reserva, l2 };
  }

  it("intento y FE pasan a INCONSISTENTE, se libera el lease y la reserva SE CONSERVA", async () => {
    const { env, reserva, l2 } = await incierto();

    const r = await marcarInconsistente(env.db, {
      serieId: l2.serieId,
      owner: "rec",
      fence: l2.fence,
      intentoId: reserva.intentoId,
      motivo: "ARCA tiene otro comprobante en ese número",
      evidencia,
    });

    expect(r).toEqual({
      intentoId: reserva.intentoId,
      comprobanteId: 1000n,
      facturaElectronicaId: env.datos.fes[0].Id,
    });
    expect(env.datos.series[0]).toMatchObject({
      LeaseOwner: null,
      LeaseExpiraEn: null,
      ReservaActivaIntentoId: reserva.intentoId,
    });
    expect(env.datos.intentos[0]).toMatchObject({
      EstadoIntento: "INCONSISTENTE",
      Mensaje: "ARCA tiene otro comprobante en ese número",
      CbteNumero: 120,
    });
    expect(env.datos.fes[0]).toMatchObject({
      EstadoTecnico: "INCONSISTENTE",
      Estado: "PENDIENTE",
      CbteNumero: 120,
    });
    expect(env.datos.fes[0].CAE ?? null).toBeNull(); // nunca se asigna un CAE
    expect(JSON.stringify(env.datos)).not.toContain("TOKEN-SECRETO");
  });

  it("la serie sigue bloqueada para cualquier otro número hasta una resolución supervisada", async () => {
    const { env, reserva, l2 } = await incierto();
    await marcarInconsistente(env.db, {
      serieId: l2.serieId,
      owner: "rec",
      fence: l2.fence,
      intentoId: reserva.intentoId,
      motivo: "Distinto en ARCA",
      evidencia,
    });
    env.avanzar(120_000);
    await rechazaCon(adquirirLease(env.db, SERIE, "otro"), SerieConReservaActivaError);
  });

  it("un fence vencido: LeasePerdidoError y no escribe nada", async () => {
    const { env, reserva, l2 } = await incierto();
    env.avanzar(61_000);
    await adquirirLease(env.db, SERIE, "otro", { recuperarIntentoId: reserva.intentoId });
    const antes = structuredClone(env.datos);

    await rechazaCon(
      marcarInconsistente(env.db, {
        serieId: l2.serieId,
        owner: "rec",
        fence: l2.fence,
        intentoId: reserva.intentoId,
        motivo: "Distinto en ARCA",
        evidencia,
      }),
      LeasePerdidoError,
    );
    expect(env.datos).toEqual(antes);
  });

  it("no actúa sobre la reserva de otro intento ni sobre un intento de otra serie, y exige motivo", async () => {
    const { env, reserva, l2 } = await incierto();
    env.datos.intentos.push({
      Id: 900n,
      TenantId: T1,
      ComprobanteId: 3n,
      SerieFiscalId: l2.serieId,
      FacturaElectronicaId: null,
      IntentoNumero: 1,
      EstadoIntento: "RESULTADO_INCIERTO",
      CbteNumero: 77,
    });
    const base = { serieId: l2.serieId, owner: "rec", fence: l2.fence, motivo: "Distinto en ARCA", evidencia };
    await rechazaCon(marcarInconsistente(env.db, { ...base, intentoId: 900n }), LeasePerdidoError);
    await expect(
      marcarInconsistente(env.db, { ...base, intentoId: reserva.intentoId, motivo: "   " }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(marcarInconsistente(env.db, { ...base, intentoId: 12345n })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(env.datos.intentos[0].EstadoIntento).toBe("RESULTADO_INCIERTO");
    expect(env.datos.series[0].ReservaActivaIntentoId).toBe(reserva.intentoId);
  });

  it("el SQL pide serie, owner, fence y la reserva de ese intento, y no libera la reserva", async () => {
    const { env, reserva, l2 } = await incierto();
    env.consultas.length = 0;
    await marcarInconsistente(env.db, {
      serieId: l2.serieId,
      owner: "rec",
      fence: l2.fence,
      intentoId: reserva.intentoId,
      motivo: "Distinto en ARCA",
      evidencia,
    });
    const sql = env.consultas.find((c) => c.text.startsWith("UPDATE"))!.text;
    expect(sql).toMatch(/"LeaseOwner" = \$\d/);
    expect(sql).toMatch(/"FenceToken" = \$\d/);
    expect(sql).toMatch(/"ReservaActivaIntentoId" = \$\d/);
    expect(sql).not.toContain('"ReservaActivaIntentoId" = NULL');
  });
});

// ---------------------------------------------------------------------------
// sanitizarJson y errores
// ---------------------------------------------------------------------------

describe("sanitizarJson", () => {
  it("quita claves de certificado, token, sign y PEM, y serializa BigInt (como número, por el toJSON global de prisma) y fechas", () => {
    const limpio = sanitizarJson({
      CAE: "1",
      Token: "t",
      sign: "s",
      Certificado: "c",
      privateKey: "k",
      key: "k",
      password: "p",
      anidado: { Authorization: "Bearer x", ok: 1, lista: [{ Sign: "s", Id: 2n }] },
      texto: "a -----BEGIN RSA PRIVATE KEY-----\nzzz\n-----END RSA PRIVATE KEY----- b",
      fecha: new Date("2026-12-11T00:00:00Z"),
    });
    expect(limpio).toEqual({
      CAE: "1",
      anidado: { ok: 1, lista: [{ Id: 2 }] },
      texto: "a [pem oculto] b",
      fecha: "2026-12-11T00:00:00.000Z",
    });
  });

  it("no pierde campos de ARCA que se parecen a las claves secretas (CbteFch, Desc, Observaciones)", () => {
    const v = { CbteFch: "20261211", Desc: "x", Observaciones: [{ Code: 1 }], DocNro: 1 };
    expect(sanitizarJson(v)).toEqual(v);
  });

  it("undefined da un objeto vacío", () => {
    expect(sanitizarJson(undefined)).toEqual({});
  });
});

describe("errores tipados", () => {
  it("todos son 409 con details.motivo y los responde handleError", async () => {
    const casos: [SerieFiscalError, string][] = [
      [new SerieOcupadaError(), "SERIE_OCUPADA"],
      [new SerieConReservaActivaError(5n), "SERIE_CON_RESERVA_ACTIVA"],
      [new LeasePerdidoError(), "LEASE_PERDIDO"],
      [new NumeroOcupadoError(10, "INTENTO_VIVO"), "NUMERO_OCUPADO"],
      [new ComprobanteConIntentoVivoError("FE_AUTORIZADA"), "COMPROBANTE_CON_INTENTO_VIVO"],
      [new IntentoConcurrenteError(), "INTENTO_CONCURRENTE"],
    ];
    for (const [error, motivo] of casos) {
      expect(error).toBeInstanceOf(SerieFiscalError);
      expect(error.motivo).toBe(motivo);
      const res = handleError(error);
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error.code).toBe("CONFLICT");
      expect(body.error.details.motivo).toBe(motivo);
    }
  });

  it("SerieOcupada y LeasePerdido son reintentables; la reserva activa trae el intento bloqueante", async () => {
    expect(new SerieOcupadaError().details).toMatchObject({ reintentable: true });
    expect(new LeasePerdidoError().details).toMatchObject({ reintentable: true });
    const body = await handleError(new SerieConReservaActivaError(42n)).json();
    expect(body.error.details.intentoBloqueanteId).toBe(42);
    expect(body.error.message).toMatch(/aguardando verificación/);
  });
});
