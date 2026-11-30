-- El documento admite CUIT (11 dígitos), necesario para Factura A. Solo
-- amplía el tamaño de la columna: no modifica datos.

-- AlterTable
ALTER TABLE "Persona" ALTER COLUMN "Dni" SET DATA TYPE VARCHAR(11);

