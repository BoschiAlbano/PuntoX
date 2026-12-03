-- CreateTable
CREATE TABLE "EnlaceComprobante" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,
    "Token" VARCHAR(32) NOT NULL,
    "UsuarioId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,
    "FechaAnulacion" TIMESTAMP(3),
    "UsuarioAnulacionId" BIGINT,
    "Accesos" INTEGER NOT NULL DEFAULT 0,
    "UltimoAcceso" TIMESTAMP(3),

    CONSTRAINT "EnlaceComprobante_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EnlaceComprobante_Token_key" ON "EnlaceComprobante"("Token");

-- CreateIndex
CREATE INDEX "EnlaceComprobante_TenantId_ComprobanteId_idx" ON "EnlaceComprobante"("TenantId", "ComprobanteId");

-- AddForeignKey
ALTER TABLE "EnlaceComprobante" ADD CONSTRAINT "EnlaceComprobante_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnlaceComprobante" ADD CONSTRAINT "EnlaceComprobante_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

