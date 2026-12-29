import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/**
 * Orden fijo por nombre (28-dic-2026). Vitest, por omisión, corre primero los archivos que fallaron la
 * vez anterior y luego los más lentos (o más grandes): el orden cambiaba de una corrida a otra. Como
 * las pruebas de integración escriben en el mismo Strapi, la 52 a veces corría después de la 54, que
 * deja casos del doctor A con cirugía pasada (aviso urgente) y más de 10 casos con paquete: la 52
 * veía 4 avisos y perdía sus casos de la lista (límite de 10). Con orden fijo eso no pasa.
 */
class PorNombre extends BaseSequencer {
  async sort(files: TestSpecification[]) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : a.moduleId > b.moduleId ? 1 : 0));
  }
}

// Las pruebas de integración comparten un Strapi local con datos sintéticos:
// se corren en serie y en orden fijo para que el orden de escrituras sea reproducible.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    sequence: { sequencer: PorNombre },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
