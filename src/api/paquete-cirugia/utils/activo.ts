/**
 * Desactivación controlada (26-dic-2026): `PAQUETES_CIRUGIA=0` (o «apagado», «off», «no»,
 * «false») apaga las rutas de paquetes (404) y el intake ignora `paquete`, sin borrar esquema ni
 * datos: fichas, cotizaciones, ajustes, requisitos y precios publicados se quedan como están y
 * vuelven a verse al encenderlo. Sin la variable, encendido. Es la primera vía de reversión:
 * antes que revertir código (ver `docs/paquetes-reversion.md`).
 */
export const paquetesActivos = () => !/^(0|no|apagado|off|false)$/i.test(String(process.env.PAQUETES_CIRUGIA ?? "").trim());
