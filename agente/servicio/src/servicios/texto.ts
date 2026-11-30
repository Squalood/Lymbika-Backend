/** Minúsculas y sin acentos, para comparar lo que escribe el equipo con nombres del catálogo. */
export const sinAcentos = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
