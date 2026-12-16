-- CreateEnum
CREATE TYPE "EstadoPedidoB2B" AS ENUM ('EN_REVISION', 'PENDIENTE', 'CANCELADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "AccionPedidoB2B" AS ENUM ('ENVIAR', 'CREAR_INTERNO', 'AUTOVENTA', 'ENVIAR_A_ENTREGAS', 'ACEPTAR', 'RECHAZAR', 'CANCELAR', 'FACTURAR', 'DESHACER_ENTREGA', 'ARMAR_CARGA', 'QUITAR_DE_CARGA', 'ENTREGAR', 'ENTREGAR_PARCIAL', 'NO_ENTREGAR', 'ENTREGAR_EN_LOCAL', 'ANULAR', 'ENTREGAR_SIN_SENAL', 'ENTREGADO_EN_CALLE', 'AGREGAR', 'CAMBIAR_FORMA_ENTREGA', 'FECHA_ENTREGA', 'RESERVA_VENCIDA', 'VOLVER_A_RESERVAR', 'AVISO_FACTURA', 'COBRO_REGISTRADO', 'NC_POR_EMITIR', 'NC_EMITIDA', 'PAPELES_ENTREGADOS', 'RECEPCION_CONFIRMADA');

-- CreateEnum
CREATE TYPE "OrigenPedidoB2B" AS ENUM ('MARKETPLACE', 'INTERNO', 'PREVENTISTA', 'AUTOVENTA');

-- CreateEnum
CREATE TYPE "FormaEntregaPedido" AS ENUM ('REPARTO', 'RETIRO');

-- CreateEnum
CREATE TYPE "CondicionPagoPedido" AS ENUM ('CTA_CTE', 'CONTRA_ENTREGA', 'ANTICIPADO');

-- CreateEnum
CREATE TYPE "MotivoRevisionPedido" AS ENUM ('VINCULO_SUSPENDIDO', 'DEUDA_VENCIDA', 'SUPERA_CREDITO', 'REVISION_MANUAL');

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "AceptaAnticipado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "AceptaContraEntrega" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "DiasToleranciaDeudaVencida" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "MontoMinimoPedido" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "PermiteRetiro" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "RevisarTodosLosPedidos" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "UltimoNumeroPedido" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ArticuloStock" ADD COLUMN     "CantidadReservada" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PedidoB2B" (
    "Id" BIGSERIAL NOT NULL,
    "ProveedorTenantId" BIGINT NOT NULL,
    "PersonaClienteId" BIGINT NOT NULL,
    "TiendaTenantId" BIGINT,
    "SucursalEntregaId" BIGINT,
    "NumeroPedido" INTEGER NOT NULL,
    "Origen" "OrigenPedidoB2B" NOT NULL,
    "Estado" "EstadoPedidoB2B" NOT NULL,
    "DepositoId" BIGINT NOT NULL,
    "CondicionPago" "CondicionPagoPedido" NOT NULL,
    "FormaEntrega" "FormaEntregaPedido" NOT NULL DEFAULT 'REPARTO',
    "Total" DECIMAL(18,2) NOT NULL,
    "MontoMinimoAplicado" DECIMAL(18,2) NOT NULL,
    "NotasTienda" VARCHAR(500),
    "NotasProveedor" VARCHAR(500),
    "MotivoRevision" "MotivoRevisionPedido",
    "DetalleRevision" VARCHAR(500),
    "MotivoRechazo" VARCHAR(500),
    "FechaReserva" TIMESTAMP(3),
    "FechaAceptacion" TIMESTAMP(3),
    "UsuarioAceptacionId" BIGINT,
    "UsuarioCreadorId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PedidoB2B_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "DetallePedidoB2B" (
    "Id" BIGSERIAL NOT NULL,
    "PedidoId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "CodigoSnapshot" INTEGER NOT NULL,
    "DescripcionSnapshot" VARCHAR(250) NOT NULL,
    "CodigoBarraSnapshot" VARCHAR(100) NOT NULL,
    "NombreUnidadVentaSnapshot" VARCHAR(30) NOT NULL,
    "UnidadesPorBultoSnapshot" INTEGER NOT NULL,
    "CantidadPedida" DECIMAL(18,2) NOT NULL,
    "CantidadReservada" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "PrecioUnitario" DECIMAL(18,2) NOT NULL,
    "Subtotal" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "DetallePedidoB2B_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "PedidoB2BEvento" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "PedidoId" BIGINT NOT NULL,
    "Fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "Accion" "AccionPedidoB2B" NOT NULL,
    "EstadoAnterior" "EstadoPedidoB2B",
    "EstadoNuevo" "EstadoPedidoB2B",
    "UsuarioId" BIGINT,
    "ComprobanteId" BIGINT,
    "RepartoId" BIGINT,
    "Detalle" VARCHAR(300),
    "VisibleTienda" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PedidoB2BEvento_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "PedidoB2B_ProveedorTenantId_Estado_idx" ON "PedidoB2B"("ProveedorTenantId", "Estado");

-- CreateIndex
CREATE INDEX "PedidoB2B_TiendaTenantId_Estado_idx" ON "PedidoB2B"("TiendaTenantId", "Estado");

-- CreateIndex
CREATE INDEX "PedidoB2B_PersonaClienteId_idx" ON "PedidoB2B"("PersonaClienteId");

-- CreateIndex
CREATE UNIQUE INDEX "PedidoB2B_ProveedorTenantId_NumeroPedido_key" ON "PedidoB2B"("ProveedorTenantId", "NumeroPedido");

-- CreateIndex
CREATE INDEX "DetallePedidoB2B_PedidoId_idx" ON "DetallePedidoB2B"("PedidoId");

-- CreateIndex
CREATE INDEX "PedidoB2BEvento_TenantId_PedidoId_Fecha_idx" ON "PedidoB2BEvento"("TenantId", "PedidoId", "Fecha");

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_ProveedorTenantId_fkey" FOREIGN KEY ("ProveedorTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_TiendaTenantId_fkey" FOREIGN KEY ("TiendaTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_PersonaClienteId_fkey" FOREIGN KEY ("PersonaClienteId") REFERENCES "Persona_Cliente"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_SucursalEntregaId_fkey" FOREIGN KEY ("SucursalEntregaId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_DepositoId_fkey" FOREIGN KEY ("DepositoId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetallePedidoB2B" ADD CONSTRAINT "DetallePedidoB2B_PedidoId_fkey" FOREIGN KEY ("PedidoId") REFERENCES "PedidoB2B"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetallePedidoB2B" ADD CONSTRAINT "DetallePedidoB2B_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PedidoB2BEvento" ADD CONSTRAINT "PedidoB2BEvento_PedidoId_fkey" FOREIGN KEY ("PedidoId") REFERENCES "PedidoB2B"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

