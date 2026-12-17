/**
 * Tipos de trabajo, áreas y confidencialidad (encargo LOS, puntos 6, 7 y 18).
 *
 * Las personas no están en el código: cada usuario del equipo declara en su
 * perfil (users-permissions) sus `areasTrabajo`, su jornada y si ve lo
 * confidencial. Aquí solo vive qué área atiende cada tipo de trabajo.
 */

export const AREAS = [
  "seguimiento", // seguimiento no clínico de casos; apoyo administrativo no confidencial
  "cotizaciones", // cotizaciones, estudios y logística quirúrgica
  "agenda", // agenda y comunidades (y farmacia si nadie tiene el área farmacia)
  "farmacia", // farmacias: inventario, caducidades, cortes de caja, surtido
  "administracion", // facturación, pagos, depósitos, conciliación, administración general
  "control", // control de pendientes
  "datos", // datos e incidencias técnicas
  "comercial", // médicos y clientes prospecto, visitas a médicos
  "regulatorio", // regulación sanitaria (COFEPRIS, avisos, licencias)
  "direccion_medica", // urgencias clínicas (aviso) y respaldo si nadie coordina
  "coordinacion_medica", // delega y da seguimiento a todos los casos; decisiones clínicas y escalamiento clínico
  "direccion", // precio, contrato, gasto extraordinario
] as const;
export type Area = (typeof AREAS)[number];

export const TIPOS_TRABAJO = [
  "seguimiento",
  "cotizacion",
  "estudio",
  "logistica_quirurgica",
  "agenda",
  "cita_especialidad",
  "farmacia",
  "comunidades",
  "facturacion",
  "pagos",
  "depositos",
  "conciliacion",
  "honorarios",
  "nomina",
  "contratos",
  "administracion",
  "administracion_apoyo",
  "control",
  "datos",
  "incidencia",
  "decision_clinica",
  "decision_direccion",
  "comercial",
  "regulatorio",
  "revision_estudio", // el especialista revisa un estudio que incorporó el equipo (responsable: el médico del caso)
] as const;
export type TipoTrabajo = (typeof TIPOS_TRABAJO)[number];

export const AREA_POR_TIPO: Record<TipoTrabajo, Area> = {
  seguimiento: "seguimiento",
  administracion_apoyo: "seguimiento",
  cotizacion: "cotizaciones",
  estudio: "cotizaciones",
  logistica_quirurgica: "cotizaciones",
  agenda: "agenda",
  // Con dueño fijo (utils/citas.ts); sin configurar, se reparte como agenda.
  cita_especialidad: "agenda",
  farmacia: "farmacia", // sin nadie con el área, cae en agenda (equipo.ts)
  comunidades: "agenda",
  facturacion: "administracion",
  pagos: "administracion",
  depositos: "administracion",
  conciliacion: "administracion",
  honorarios: "administracion",
  nomina: "administracion",
  contratos: "administracion",
  administracion: "administracion",
  control: "control",
  datos: "datos",
  incidencia: "datos",
  decision_clinica: "coordinacion_medica",
  decision_direccion: "direccion",
  comercial: "comercial",
  regulatorio: "regulatorio",
  // Va al usuario del médico del caso (responsableFijoId); si el médico no tiene cuenta, a coordinación médica.
  revision_estudio: "coordinacion_medica",
};

/** Punto 18: solo las ven quienes tienen `veConfidencial` en su perfil. */
export const TIPOS_CONFIDENCIALES: readonly TipoTrabajo[] = [
  "facturacion",
  "pagos",
  "depositos",
  "conciliacion",
  "honorarios",
  "nomina",
  "contratos",
];

export const esConfidencial = (tipo: string | null | undefined) =>
  (TIPOS_CONFIDENCIALES as readonly string[]).includes(tipo ?? "");

/** Tipos que no necesitan un caso (trabajo administrativo o técnico). */
export const TIPOS_SIN_CASO: readonly TipoTrabajo[] = [
  ...TIPOS_CONFIDENCIALES,
  "comercial",
  "regulatorio",
  "administracion",
  "administracion_apoyo",
  "control",
  "datos",
  "incidencia",
  "decision_direccion",
  "cita_especialidad", // un contacto puede pedir consulta antes de tener caso
];

/** Minutos estimados por defecto, para medir carga contra la jornada. */
export const MINUTOS_POR_TIPO: Partial<Record<TipoTrabajo, number>> = {
  seguimiento: 15,
  cotizacion: 45,
  estudio: 20,
  logistica_quirurgica: 30,
  agenda: 15,
  cita_especialidad: 15,
  farmacia: 20,
  facturacion: 30,
  conciliacion: 60,
  datos: 30,
  incidencia: 45,
  decision_clinica: 15,
  decision_direccion: 15,
  comercial: 60,
  regulatorio: 45,
  revision_estudio: 10,
};

export const ESTADOS_ABIERTOS = ["pendiente", "en_curso", "bloqueada"] as const;
