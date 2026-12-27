/** "Consultorio 631 · Hospital Star Médica · Av. Paseo de la Victoria 4370" (si el médico tiene landing). */
export function lugarDe(doctor: any): string | null {
  const l = doctor?.landing;
  const h = l?.hospital?.hospitalName;
  const partes = [l?.consultorio, h ? (/^hospital\b/i.test(h) ? h : `Hospital ${h}`) : null, l?.hospital?.direccion].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}
