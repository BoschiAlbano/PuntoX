import { NextRequest, NextResponse } from "next/server";
import { documentoParaBuscar } from "@/lib/validations/documento";
import { assertReferenciasDelTenant } from "@/lib/tenant/pertenencia";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  GET_PERMISSIONS,
  SET_PERMISSIONS,
} from "@/lib/constants/comprobantes";
import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";
import { handleError } from "@/lib/errors/handler";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import {
  createClienteSchema,
  updateClienteSchema,
} from "@/lib/validations/cliente.schema";
import { consumidorFinalSchema } from "@/lib/validations/consumidorFinal.schema";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente";
import { Prisma } from "../../../../prisma/generated/prisma";

const MENSAJE_PLAZO_SIN_CTA_CTE =
  "El plazo de pago requiere la cuenta corriente activada";
const MENSAJE_PLAZO_CONSUMIDOR_FINAL =
  "El Consumidor Final no puede tener plazo de pago";

// GET: Listar clientes
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CLIENTES,
    });

    const pagination = parsePaginationParams(req);
    const searchParams = req.nextUrl.searchParams;
    const busqueda = searchParams.get("q")?.trim() || "";
    const incluirInactivos = searchParams.get("incluirInactivos") === "true";
    // Pantalla de edición: un registro puntual (activo o no). Antes se
    // ignoraba y la pantalla mostraba el primero de la lista.
    const idParam = searchParams.get("Id");
    const porId =
      idParam === null
        ? null
        : BigInt(/^\d+$/.test(idParam) ? idParam : 0);

    const where: Prisma.PersonaWhereInput = {
      TenantId: BigInt(tenantId),
      ...(incluirInactivos || porId !== null ? {} : { EstaEliminado: false }),
      ...(porId !== null && { Id: porId }),
      Persona_Cliente: { isNot: null },
      NOT: {
        AND: [
          { Nombre: consumidorFinalSchema.Nombre },
          { Apellido: consumidorFinalSchema.Apellido },
        ],
      },
    };

    // Si hay búsqueda, filtrar por nombre, apellido, email o DNI
    if (busqueda) {
      where.OR = [
        { Nombre: { contains: busqueda, mode: "insensitive" } },
        { Apellido: { contains: busqueda, mode: "insensitive" } },
        { Mail: { contains: busqueda, mode: "insensitive" } },
        { Dni: { contains: busqueda, mode: "insensitive" } },
        // Guardado solo con números: también encuentra si se escribe con guiones
        ...(documentoParaBuscar(busqueda)
          ? [{ Dni: { contains: documentoParaBuscar(busqueda)! } }]
          : []),
      ];
    }

    // 🔥 OPTIMIZATION: Run count and findMany concurrently
    const [total, clientes] = await Promise.all([
      prisma.persona.count({ where }),
      prisma.persona.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        select: {
          Id: true,
          Nombre: true,
          Apellido: true,
          Dni: true,
          Direccion: true,
          Telefono: true,
          Mail: true,
          LocalidadId: true,
          EstaEliminado: true,
          Localidad: {
            select: {
              Id: true,
              Descripcion: true,
              Departamento: {
                select: {
                  Id: true,
                  Descripcion: true,
                  Provincia: { select: { Id: true, Descripcion: true } },
                },
              },
            },
          },
          Persona_Cliente: {
            select: {
              CondicionIvaId: true,
              ActivarCtaCte: true,
              TieneLimiteCompra: true,
              MontoMaximoCtaCte: true,
              ListaPrecioId: true,
              DiasPlazoPago: true,
              CondicionIva: {
                select: {
                  Id: true,
                  Descripcion: true,
                },
              },
            },
          },
        },
        orderBy: {
          Apellido: "asc",
        },
      }),
    ]);

    const clienteIds = clientes.map((c) => c.Id);

    // Saldo, vencido y días de atraso: un solo cálculo (SPEC-CTA-001, R1)
    const estados = await estadoDeClientes(
      prisma,
      BigInt(tenantId),
      clienteIds,
      hoyArgentina(),
    );

    const formattedClientes = clientes.map((c) => ({
      Id: Number(c.Id),
      Nombre: c.Nombre,
      Apellido: c.Apellido,
      Dni: c.Dni,
      Direccion: c.Direccion,
      Telefono: c.Telefono,
      Mail: c.Mail,
      LocalidadId: Number(c.LocalidadId),
      EstaEliminado: c.EstaEliminado,
      Localidad: c.Localidad,
      Persona_Cliente: c.Persona_Cliente,
      SaldoCtaCte: estados.get(c.Id.toString())?.saldo ?? 0,
      VencidoCtaCte: estados.get(c.Id.toString())?.vencido ?? 0,
      DiasAtrasoCtaCte: estados.get(c.Id.toString())?.diasAtraso ?? 0,
    }));

    const paginatedResponse = createPaginationResponse(
      formattedClientes,
      total,
      pagination,
    );

    return NextResponse.json(paginatedResponse, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}

// POST: Crear cliente
export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CLIENTES,
    });

    const json = await req.json().catch(() => null);
    const parsed = createClienteSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Datos inválidos",
          details: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const data = parsed.data;

    // D1 / PD7: el plazo requiere cuenta corriente y no va en el Consumidor Final
    if (data.DiasPlazoPago != null) {
      if (esConsumidorFinal(data)) {
        return NextResponse.json(
          { error: MENSAJE_PLAZO_CONSUMIDOR_FINAL },
          { status: 400 },
        );
      }
      if (!data.ActivarCtaCte) {
        return NextResponse.json(
          { error: MENSAJE_PLAZO_SIN_CTA_CTE },
          { status: 400 },
        );
      }
    }

    // La lista de precios tiene que ser de este comercio
    await assertReferenciasDelTenant(tenantId, {
      listaPrecioIds: data.ListaPrecioId ? [data.ListaPrecioId] : [],
    });

    // Validar localidad
    const localidadIdNumber = Number(data.LocalidadId);
    if (!Number.isInteger(localidadIdNumber)) {
      return NextResponse.json(
        { error: "Localidad inválida" },
        { status: 400 },
      );
    }

    const localidadValida = await prisma.localidad.findFirst({
      where: {
        Id: BigInt(localidadIdNumber),
        EstaEliminado: false,
      },
    });

    if (!localidadValida) {
      return NextResponse.json(
        { error: "Localidad no válida" },
        { status: 400 },
      );
    }

    // Validar condición IVA
    const condicionIvaIdNumber = Number(data.CondicionIvaId);
    if (!Number.isInteger(condicionIvaIdNumber)) {
      return NextResponse.json(
        { error: "Condición IVA inválida" },
        { status: 400 },
      );
    }

    const condicionIvaValida = await prisma.condicionIva.findFirst({
      where: {
        Id: BigInt(condicionIvaIdNumber),
        EstaEliminado: false,
      },
    });

    if (!condicionIvaValida) {
      return NextResponse.json(
        { error: "Condición IVA no válida" },
        { status: 400 },
      );
    }

    // Validar email único
    const mailNormalized = data.Mail.trim().toLowerCase();
    const existingPersona = await prisma.persona.findFirst({
      where: {
        Mail: mailNormalized,
        TenantId: tenantId,
        EstaEliminado: false,
      },
    });

    if (existingPersona) {
      return NextResponse.json(
        { error: "El correo ya está registrado" },
        { status: 400 },
      );
    }

    const dataPersona = {
      TenantId: tenantId,
      Nombre: data.Nombre.trim(),
      Apellido: data.Apellido.trim(),
      Dni: data.Dni?.trim() || null,
      Direccion: data.Direccion.trim(),
      Telefono: data.Telefono?.trim() || null,
      Mail: mailNormalized,
      LocalidadId: localidadIdNumber,
      EstaEliminado: false,
    };

    // Crear Persona + Persona_Cliente en transacción y retornar datos completos
    const clienteCompleto = await prisma.$transaction(async (tx) => {
      // Crear Persona
      const persona = await tx.persona.create({
        data: {
          TenantId: tenantId,
          Nombre: data.Nombre.trim(),
          Apellido: data.Apellido.trim(),
          Dni: data.Dni?.trim() || null,
          Direccion: data.Direccion.trim(),
          Telefono: data.Telefono?.trim() || null,
          Mail: mailNormalized,
          LocalidadId: localidadIdNumber,
          EstaEliminado: false,
        },
      });

      // Crear Persona_Cliente
      await tx.persona_Cliente.create({
        data: {
          Id: persona.Id,
          CondicionIvaId: BigInt(condicionIvaIdNumber),
          ActivarCtaCte: data.ActivarCtaCte ?? false,
          TieneLimiteCompra: data.TieneLimiteCompra ?? false,
          MontoMaximoCtaCte: data.MontoMaximoCtaCte
            ? new Prisma.Decimal(data.MontoMaximoCtaCte)
            : new Prisma.Decimal(0),
          ListaPrecioId: data.ListaPrecioId ? BigInt(data.ListaPrecioId) : null,
          DiasPlazoPago: data.ActivarCtaCte ? (data.DiasPlazoPago ?? null) : null,
        },
      });

      // Retornar datos completos directamente de la transacción
      return await tx.persona.findUnique({
        where: { Id: persona.Id },
        select: {
          Id: true,
          Nombre: true,
          Apellido: true,
          Dni: true,
          Direccion: true,
          Telefono: true,
          Mail: true,
          LocalidadId: true,
          Localidad: {
            select: {
              Id: true,
              Descripcion: true,
              Departamento: {
                select: {
                  Id: true,
                  Descripcion: true,
                  Provincia: { select: { Id: true, Descripcion: true } },
                },
              },
            },
          },
          Persona_Cliente: {
            select: {
              CondicionIvaId: true,
              ActivarCtaCte: true,
              TieneLimiteCompra: true,
              MontoMaximoCtaCte: true,
              ListaPrecioId: true,
              DiasPlazoPago: true,
              CondicionIva: {
                select: {
                  Descripcion: true,
                },
              },
            },
          },
        },
      });
    });

    const clienteResponse = {
      id: Number(clienteCompleto!.Id),
      nombre: clienteCompleto!.Nombre,
      apellido: clienteCompleto!.Apellido,
      nombreCompleto: `${clienteCompleto!.Nombre} ${clienteCompleto!.Apellido}`,
      dni: clienteCompleto!.Dni,
      direccion: clienteCompleto!.Direccion,
      telefono: clienteCompleto!.Telefono,
      mail: clienteCompleto!.Mail,
      localidadId: Number(clienteCompleto!.LocalidadId),
      localidad: clienteCompleto!.Localidad?.Descripcion ?? null,
      departamentoId: Number(clienteCompleto!.Localidad?.Departamento?.Id ?? 0),
      departamento:
        clienteCompleto!.Localidad?.Departamento?.Descripcion ?? null,
      provinciaId: Number(
        clienteCompleto!.Localidad?.Departamento?.Provincia?.Id ?? 0,
      ),
      provincia:
        clienteCompleto!.Localidad?.Departamento?.Provincia?.Descripcion ??
        null,
      condicionIvaId: Number(
        clienteCompleto!.Persona_Cliente?.CondicionIvaId ?? 0,
      ),
      condicionIva:
        clienteCompleto!.Persona_Cliente?.CondicionIva?.Descripcion ?? null,
      activarCtaCte: clienteCompleto!.Persona_Cliente?.ActivarCtaCte ?? false,
      tieneLimiteCompra:
        clienteCompleto!.Persona_Cliente?.TieneLimiteCompra ?? false,
      montoMaximoCtaCte: clienteCompleto!.Persona_Cliente?.MontoMaximoCtaCte
        ? Number(clienteCompleto!.Persona_Cliente.MontoMaximoCtaCte)
        : 0,
      listaPrecioId: clienteCompleto!.Persona_Cliente?.ListaPrecioId
        ? Number(clienteCompleto!.Persona_Cliente.ListaPrecioId)
        : null,
      diasPlazoPago: clienteCompleto!.Persona_Cliente?.DiasPlazoPago ?? null,
    };

    return NextResponse.json({ cliente: clienteResponse }, { status: 201 });
  } catch (error: unknown) {
    return handleError(error);
  }
}

// PATCH: Actualizar cliente
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CLIENTES,
    });

    const body = await req.json();

    const validarCliente = updateClienteSchema.parse(body);

    const tenantIdBigInt = BigInt(tenantId);

    // La lista de precios tiene que ser de este comercio
    await assertReferenciasDelTenant(tenantId, {
      listaPrecioIds: validarCliente.ListaPrecioId ? [validarCliente.ListaPrecioId] : [],
    });

    // Verificar que el cliente existe y pertenece al tenant
    // (sin filtrar por EstaEliminado: también se puede editar/reactivar un cliente inactivo)
    const clienteExistente = await prisma.persona.findFirst({
      where: {
        Id: BigInt(validarCliente.Id),
        TenantId: tenantIdBigInt,
        Persona_Cliente: { isNot: null },
      },
      select: {
        Id: true,
        Nombre: true,
        Apellido: true,
        Persona_Cliente: {
          select: {
            Id: true,
            ActivarCtaCte: true,
          },
        },
      },
    });

    if (!clienteExistente) {
      return NextResponse.json(
        { error: "Cliente no encontrado" },
        { status: 404 },
      );
    }

    // D1 / PD7: el plazo requiere cuenta corriente (la del body o, si no
    // viene, la guardada) y no va en el Consumidor Final
    const ctaCteQuedaActiva =
      validarCliente.ActivarCtaCte ??
      clienteExistente.Persona_Cliente?.ActivarCtaCte ??
      false;
    if (validarCliente.DiasPlazoPago != null) {
      const personaFinal = {
        Nombre: validarCliente.Nombre ?? clienteExistente.Nombre,
        Apellido: validarCliente.Apellido ?? clienteExistente.Apellido,
      };
      if (esConsumidorFinal(personaFinal)) {
        return NextResponse.json(
          { error: MENSAJE_PLAZO_CONSUMIDOR_FINAL },
          { status: 400 },
        );
      }
      if (!ctaCteQuedaActiva) {
        return NextResponse.json(
          { error: MENSAJE_PLAZO_SIN_CTA_CTE },
          { status: 400 },
        );
      }
    }

    // Validar localidad si se proporciona
    let localidadIdNumber: number | null = null;
    if (validarCliente.LocalidadId !== undefined) {
      localidadIdNumber = Number(validarCliente.LocalidadId);
      if (!Number.isInteger(localidadIdNumber)) {
        return NextResponse.json(
          { error: "Localidad inválida" },
          { status: 400 },
        );
      }

      const localidadValida = await prisma.localidad.findFirst({
        where: {
          Id: BigInt(localidadIdNumber),
          EstaEliminado: false,
        },
      });

      if (!localidadValida) {
        return NextResponse.json(
          { error: "Localidad no válida" },
          { status: 400 },
        );
      }
    }

    // Validar condición IVA si se proporciona
    let condicionIvaIdNumber: number | null = null;
    if (validarCliente.CondicionIvaId !== undefined) {
      condicionIvaIdNumber = Number(validarCliente.CondicionIvaId);
      if (!Number.isInteger(condicionIvaIdNumber)) {
        return NextResponse.json(
          { error: "Condición IVA inválida" },
          { status: 400 },
        );
      }

      const condicionIvaValida = await prisma.condicionIva.findFirst({
        where: {
          Id: BigInt(condicionIvaIdNumber),
          EstaEliminado: false,
        },
      });

      if (!condicionIvaValida) {
        return NextResponse.json(
          { error: "Condición IVA no válida" },
          { status: 400 },
        );
      }
    }

    // Validar email único si se proporciona
    if (validarCliente.Mail !== undefined) {
      const mailNormalized = validarCliente.Mail.trim().toLowerCase();
      const existingPersona = await prisma.persona.findFirst({
        where: {
          Mail: mailNormalized,
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          Id: { not: BigInt(validarCliente.Id) },
        },
      });

      if (existingPersona) {
        return NextResponse.json(
          { error: "El correo ya está registrado" },
          { status: 400 },
        );
      }
    }

    // Actualizar Persona y Persona_Cliente en transacción y retornar datos completos
    const clienteCompleto = await prisma.$transaction(async (tx) => {
      // Actualizar Persona
      const updatePersonaData: Prisma.PersonaUpdateInput = {};
      if (validarCliente.Nombre !== undefined)
        updatePersonaData.Nombre = validarCliente.Nombre.trim();
      if (validarCliente.Apellido !== undefined)
        updatePersonaData.Apellido = validarCliente.Apellido.trim();
      if (validarCliente.Dni !== undefined)
        updatePersonaData.Dni = validarCliente.Dni?.trim() || null;
      if (validarCliente.Direccion !== undefined)
        updatePersonaData.Direccion = validarCliente.Direccion.trim();
      if (validarCliente.Telefono !== undefined)
        updatePersonaData.Telefono = validarCliente.Telefono?.trim() || null;
      if (validarCliente.Mail !== undefined)
        updatePersonaData.Mail = validarCliente.Mail.trim().toLowerCase();
      if (validarCliente.EstaEliminado !== undefined)
        updatePersonaData.EstaEliminado = validarCliente.EstaEliminado;
      if (localidadIdNumber !== null)
        updatePersonaData.Localidad = {
          connect: { Id: BigInt(localidadIdNumber) },
        }; // Uso más limpio de connect

      if (Object.keys(updatePersonaData).length > 0) {
        await tx.persona.update({
          where: { Id: BigInt(validarCliente.Id), TenantId: tenantIdBigInt },
          data: updatePersonaData,
        });
      }

      // Actualizar Persona_Cliente
      const updateClienteData: Prisma.Persona_ClienteUpdateInput = {};
      if (condicionIvaIdNumber !== null)
        updateClienteData.CondicionIva = {
          connect: { Id: BigInt(condicionIvaIdNumber) },
        };
      if (validarCliente.ActivarCtaCte !== undefined)
        updateClienteData.ActivarCtaCte = validarCliente.ActivarCtaCte;
      // Plazo: se guarda lo que llega; al apagar la cuenta corriente se borra
      if (validarCliente.ActivarCtaCte === false)
        updateClienteData.DiasPlazoPago = null;
      else if (validarCliente.DiasPlazoPago !== undefined)
        updateClienteData.DiasPlazoPago = validarCliente.DiasPlazoPago;
      if (validarCliente.TieneLimiteCompra !== undefined)
        updateClienteData.TieneLimiteCompra = validarCliente.TieneLimiteCompra;
      if (validarCliente.MontoMaximoCtaCte !== undefined)
        updateClienteData.MontoMaximoCtaCte = new Prisma.Decimal(
          validarCliente.MontoMaximoCtaCte,
        );
      if (validarCliente.ListaPrecioId !== undefined) {
        if (validarCliente.ListaPrecioId) {
          updateClienteData.ListaPrecio = {
            connect: { Id: BigInt(validarCliente.ListaPrecioId) },
          };
        } else {
          updateClienteData.ListaPrecio = { disconnect: true };
        }
      }

      if (Object.keys(updateClienteData).length > 0) {
        await tx.persona_Cliente.update({
          where: { Id: BigInt(validarCliente.Id) },
          data: updateClienteData,
        });
      }

      // Retornar datos completos directamente de la transacción
      return await tx.persona.findUnique({
        where: { Id: BigInt(validarCliente.Id) },
        select: {
          Id: true,
          Nombre: true,
          Apellido: true,
          Dni: true,
          Direccion: true,
          Telefono: true,
          Mail: true,
          LocalidadId: true,
          Localidad: {
            select: {
              Descripcion: true,
              Departamento: {
                select: {
                  Descripcion: true,
                  Provincia: {
                    select: {
                      Descripcion: true,
                    },
                  },
                },
              },
            },
          },
          Persona_Cliente: {
            select: {
              CondicionIvaId: true,
              ActivarCtaCte: true,
              TieneLimiteCompra: true,
              MontoMaximoCtaCte: true,
              ListaPrecioId: true,
              DiasPlazoPago: true,
              CondicionIva: {
                select: {
                  Descripcion: true,
                },
              },
            },
          },
        },
      });
    });

    const clienteResponse = {
      id: Number(clienteCompleto!.Id),
      nombre: clienteCompleto!.Nombre,
      apellido: clienteCompleto!.Apellido,
      nombreCompleto: `${clienteCompleto!.Nombre} ${clienteCompleto!.Apellido}`,
      dni: clienteCompleto!.Dni,
      direccion: clienteCompleto!.Direccion,
      telefono: clienteCompleto!.Telefono,
      mail: clienteCompleto!.Mail,
      localidadId: Number(clienteCompleto!.LocalidadId),
      localidad: clienteCompleto!.Localidad?.Descripcion ?? null,
      departamento:
        clienteCompleto!.Localidad?.Departamento?.Descripcion ?? null,
      provincia:
        clienteCompleto!.Localidad?.Departamento?.Provincia?.Descripcion ??
        null,
      condicionIvaId: Number(
        clienteCompleto!.Persona_Cliente?.CondicionIvaId ?? 0,
      ),
      condicionIva:
        clienteCompleto!.Persona_Cliente?.CondicionIva?.Descripcion ?? null,
      activarCtaCte: clienteCompleto!.Persona_Cliente?.ActivarCtaCte ?? false,
      tieneLimiteCompra:
        clienteCompleto!.Persona_Cliente?.TieneLimiteCompra ?? false,
      montoMaximoCtaCte: clienteCompleto!.Persona_Cliente?.MontoMaximoCtaCte
        ? Number(clienteCompleto!.Persona_Cliente.MontoMaximoCtaCte)
        : 0,
      listaPrecioId: clienteCompleto!.Persona_Cliente?.ListaPrecioId
        ? Number(clienteCompleto!.Persona_Cliente.ListaPrecioId)
        : null,
      diasPlazoPago: clienteCompleto!.Persona_Cliente?.DiasPlazoPago ?? null,
    };

    return NextResponse.json({ cliente: clienteResponse }, { status: 200 });
  } catch (error: unknown) {
    return handleError(error);
  }
}

// DELETE: Eliminar cliente (soft delete)
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CLIENTES,
    });

    const searchParams = req.nextUrl.searchParams;
    const clienteId = searchParams.get("Id");
    const permanente = searchParams.get("permanente") === "true";

    if (!clienteId) {
      return NextResponse.json(
        { error: "ID de cliente requerido" },
        { status: 400 },
      );
    }

    const clienteIdNumber = Number(clienteId);
    if (!Number.isInteger(clienteIdNumber)) {
      return NextResponse.json(
        { error: "ID de cliente inválido" },
        { status: 400 },
      );
    }

    const tenantIdBigInt = BigInt(tenantId);
    const personaId = BigInt(clienteIdNumber);

    // Verificar que el cliente existe y pertenece al tenant
    const clienteExistente = await prisma.persona.findFirst({
      where: {
        Id: personaId,
        TenantId: tenantIdBigInt,
        Persona_Cliente: { isNot: null },
      },
      select: {
        Id: true,
        EstaEliminado: true,
      },
    });

    if (!clienteExistente) {
      return NextResponse.json(
        { error: "Cliente no encontrado" },
        { status: 404 },
      );
    }

    if (permanente) {
      if (!clienteExistente.EstaEliminado) {
        return NextResponse.json(
          {
            error:
              "Primero tenés que desactivar el cliente antes de eliminarlo definitivamente",
          },
          { status: 400 },
        );
      }

      await ejecutarBorradoFisico(async () => {
        await prisma.$transaction(async (tx) => {
          await tx.persona_Cliente.delete({ where: { Id: personaId } });
          await tx.persona.delete({
            where: { Id: personaId, TenantId: tenantIdBigInt },
          });
        });
      }, "No se puede eliminar definitivamente: el cliente tiene comprobantes o movimientos de cuenta corriente asociados.");

      return NextResponse.json(
        { ok: true, clienteId: clienteIdNumber },
        { status: 200 },
      );
    }

    // Toggle: invertir el estado
    await prisma.$transaction(async (tx) => {
      await tx.persona.update({
        where: { Id: personaId, TenantId: tenantIdBigInt },
        data: { EstaEliminado: !clienteExistente.EstaEliminado },
      });
    });

    return NextResponse.json(
      { ok: true, clienteId: clienteIdNumber },
      { status: 200 },
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}
