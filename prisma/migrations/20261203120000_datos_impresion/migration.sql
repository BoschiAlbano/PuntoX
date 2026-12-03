-- Foto de los datos que se imprimen en el comprobante (SPEC-COMP-001).
-- Agrega una columna nullable: no modifica ni rellena datos existentes.

-- AlterTable
ALTER TABLE "Comprobante" ADD COLUMN     "DatosImpresion" JSONB;
