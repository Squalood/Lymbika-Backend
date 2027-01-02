import type { Schema, Struct } from '@strapi/strapi';

export interface AdminApiToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_tokens';
  info: {
    description: '';
    displayName: 'Api Token';
    name: 'Api Token';
    pluralName: 'api-tokens';
    singularName: 'api-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    encryptedKey: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    expiresAt: Schema.Attribute.DateTime;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.Enumeration<['read-only', 'full-access', 'custom']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'read-only'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminApiTokenPermission extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_token_permissions';
  info: {
    description: '';
    displayName: 'API Token Permission';
    name: 'API Token Permission';
    pluralName: 'api-token-permissions';
    singularName: 'api-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminPermission extends Struct.CollectionTypeSchema {
  collectionName: 'admin_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'Permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    actionParameters: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    conditions: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<[]>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::permission'> &
      Schema.Attribute.Private;
    properties: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<'manyToOne', 'admin::role'>;
    subject: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminRole extends Struct.CollectionTypeSchema {
  collectionName: 'admin_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'Role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::role'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<'manyToMany', 'admin::user'>;
  };
}

export interface AdminSession extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_sessions';
  info: {
    description: 'Session Manager storage';
    displayName: 'Session';
    name: 'Session';
    pluralName: 'sessions';
    singularName: 'session';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
    i18n: {
      localized: false;
    };
  };
  attributes: {
    absoluteExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    childId: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deviceId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::session'> &
      Schema.Attribute.Private;
    origin: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    status: Schema.Attribute.String & Schema.Attribute.Private;
    type: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_tokens';
  info: {
    description: '';
    displayName: 'Transfer Token';
    name: 'Transfer Token';
    pluralName: 'transfer-tokens';
    singularName: 'transfer-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    expiresAt: Schema.Attribute.DateTime;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferTokenPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_token_permissions';
  info: {
    description: '';
    displayName: 'Transfer Token Permission';
    name: 'Transfer Token Permission';
    pluralName: 'transfer-token-permissions';
    singularName: 'transfer-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::transfer-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminUser extends Struct.CollectionTypeSchema {
  collectionName: 'admin_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'User';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    blocked: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    firstname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    isActive: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    lastname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::user'> &
      Schema.Attribute.Private;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    preferedLanguage: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    registrationToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    roles: Schema.Attribute.Relation<'manyToMany', 'admin::role'> &
      Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String;
  };
}

export interface ApiAboutPageAboutPage extends Struct.SingleTypeSchema {
  collectionName: 'about_pages';
  info: {
    displayName: 'about-page';
    pluralName: 'about-pages';
    singularName: 'about-page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    contact: Schema.Attribute.Component<'contact.contact', false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    hero_image: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::about-page.about-page'
    > &
      Schema.Attribute.Private;
    mission_description: Schema.Attribute.Text;
    mission_title: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    value: Schema.Attribute.Component<'item.values', true>;
    values_title: Schema.Attribute.String;
    vision_description: Schema.Attribute.Text;
    vision_title: Schema.Attribute.String;
  };
}

export interface ApiActividadActividad extends Struct.CollectionTypeSchema {
  collectionName: 'actividades';
  info: {
    description: 'Bit\u00E1cora de un caso y registros diarios del equipo: notas, cambios de etapa, capturas aprobadas, registros de actividad (tipoRegistro, datos, cantidad, dia), res\u00FAmenes y eventos del sistema. Inmutable; opKey es \u00FAnico y hace idempotentes los reintentos.';
    displayName: 'Actividad';
    pluralName: 'actividades';
    singularName: 'actividad';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    cambios: Schema.Attribute.JSON;
    cantidad: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 999;
          min: 1;
        },
        number
      >;
    caso: Schema.Attribute.Relation<'manyToOne', 'api::case.case'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    datos: Schema.Attribute.JSON;
    dia: Schema.Attribute.Date;
    fecha: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::actividad.actividad'
    > &
      Schema.Attribute.Private;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    texto: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 4000;
      }>;
    tipo: Schema.Attribute.Enumeration<
      ['nota', 'cambio_etapa', 'captura', 'resumen', 'sistema']
    > &
      Schema.Attribute.Required;
    tipoRegistro: Schema.Attribute.Enumeration<
      [
        'mensajes',
        'consulta',
        'estudio',
        'cotizacion',
        'prospecto',
        'solicitud_medico',
        'farmacia',
        'administrativa',
        'entregable',
        'compromiso',
        'decision',
        'negociacion',
        'incidencia',
        'pedido_resurtido',
        'otro',
      ]
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAgendaCitaAgendaCita extends Struct.CollectionTypeSchema {
  collectionName: 'agenda_citas';
  info: {
    description: 'Horario de consulta de un m\u00E9dico para el agendador de citas en l\u00EDnea (una por m\u00E9dico). Privada: el p\u00FAblico solo ve horas libres calculadas (GET /citas/disponibilidad). No es \u00ABAsistente: contacto de agenda\u00BB (agenda-medico), que usa el asistente de WhatsApp.';
    displayName: 'Agenda de citas';
    pluralName: 'agenda-citas';
    singularName: 'agenda-cita';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    anticipacionMin: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<120>;
    bloqueos: Schema.Attribute.Component<'agenda.bloqueo', true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    diasAdelante: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 90;
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<30>;
    doctor: Schema.Attribute.Relation<'oneToOne', 'api::doctor.doctor'>;
    duracionMin: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 180;
          min: 10;
        },
        number
      >;
    enLinea: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    enPerfil: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    horario: Schema.Attribute.Component<'agenda.bloque-horario', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::agenda-cita.agenda-cita'
    > &
      Schema.Attribute.Private;
    notas: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    zona: Schema.Attribute.Enumeration<
      ['America/Ciudad_Juarez', 'America/Chihuahua']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'America/Ciudad_Juarez'>;
  };
}

export interface ApiAgendaMedicoAgendaMedico
  extends Struct.CollectionTypeSchema {
  collectionName: 'agendas_medicos';
  info: {
    description: 'NO es la agenda para apartar citas: esa es \u00ABAgenda de citas\u00BB. Aqu\u00ED se le dice al asistente de WhatsApp d\u00F3nde vive la agenda real de cada m\u00E9dico para que el asistente ofrezca solo horarios verificados: Google Calendar (m\u00E9dicos generales), Doctoralia (especialistas) o WhatsApp (se acuerda con el m\u00E9dico). Solo la ve el equipo.';
    displayName: 'Asistente: contacto de agenda';
    pluralName: 'agendas-medicos';
    singularName: 'agenda-medico';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    calendarioId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'oneToOne', 'api::doctor.doctor'>;
    duracionMin: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 240;
          min: 10;
        },
        number
      > &
      Schema.Attribute.DefaultTo<30>;
    enlaceDoctoralia: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    horario: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::agenda-medico.agenda-medico'
    > &
      Schema.Attribute.Private;
    notas: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    tipo: Schema.Attribute.Enumeration<['google', 'doctoralia', 'whatsapp']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    whatsapp: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
  };
}

export interface ApiAprendizajeAprendizaje extends Struct.CollectionTypeSchema {
  collectionName: 'aprendizajes';
  info: {
    description: 'Regla que el asistente propone al usar (correcci\u00F3n, rechazo, sugerencia o pregunta sin respuesta). Solo cambia su comportamiento cuando direcci\u00F3n la aprueba. Sin datos de pacientes.';
    displayName: 'Aprendizaje';
    pluralName: 'aprendizajes';
    singularName: 'aprendizaje';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    alcance: Schema.Attribute.Enumeration<['equipo', 'persona', 'area']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'equipo'>;
    aprobadoEn: Schema.Attribute.DateTime;
    aprobadoPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    area: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    estado: Schema.Attribute.Enumeration<
      ['propuesta', 'aprobada', 'retirada']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'propuesta'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::aprendizaje.aprendizaje'
    > &
      Schema.Attribute.Private;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    origen: Schema.Attribute.Enumeration<
      ['correccion', 'rechazo', 'sugerencia', 'pregunta_sin_respuesta', 'wbr']
    > &
      Schema.Attribute.Required;
    persona: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    propuestoPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    publishedAt: Schema.Attribute.DateTime;
    requiereCodigo: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    tema: Schema.Attribute.Enumeration<
      [
        'casos',
        'tareas',
        'whatsapp',
        'citas',
        'cotizaciones',
        'estudios',
        'reportes',
        'equipo',
        'otro',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'otro'>;
    texto: Schema.Attribute.Text &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCajaPosCajaPos extends Struct.CollectionTypeSchema {
  collectionName: 'cajas_pos';
  info: {
    displayName: 'caja-pos';
    pluralName: 'cajas-pos';
    singularName: 'caja-pos';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    closedAt: Schema.Attribute.DateTime;
    closedBy: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    diffCard: Schema.Attribute.Decimal;
    diffMXN: Schema.Attribute.Decimal;
    diffTransfe: Schema.Attribute.Decimal;
    diffUSD: Schema.Attribute.Decimal;
    estado: Schema.Attribute.Enumeration<['Abierta', 'Cerrada']>;
    expectedCard: Schema.Attribute.Decimal;
    expectedMXN: Schema.Attribute.Decimal;
    expectedTransfe: Schema.Attribute.Decimal;
    expectedUSD: Schema.Attribute.Decimal;
    fecha: Schema.Attribute.DateTime;
    finalCard: Schema.Attribute.Decimal;
    finalCashMXN: Schema.Attribute.Decimal;
    finalCashUSD: Schema.Attribute.Decimal;
    finalTransfe: Schema.Attribute.Decimal;
    fondoInicial: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::caja-pos.caja-pos'
    > &
      Schema.Attribute.Private;
    operador: Schema.Attribute.String;
    pharmacy: Schema.Attribute.Relation<'oneToOne', 'api::pharmacy.pharmacy'>;
    publishedAt: Schema.Attribute.DateTime;
    tipoCambio: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCaseCase extends Struct.CollectionTypeSchema {
  collectionName: 'cases';
  info: {
    description: 'Casos de coordinaci\u00F3n creados desde el guided intake del paciente';
    displayName: 'Case';
    pluralName: 'cases';
    singularName: 'case';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    accessToken: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    ajustesPaquete: Schema.Attribute.JSON & Schema.Attribute.Private;
    blocker: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    caseNumber: Schema.Attribute.String & Schema.Attribute.Unique;
    channel: Schema.Attribute.Enumeration<
      ['whatsapp', 'web', 'phone', 'in_person']
    >;
    cirugiaRealizadaEn: Schema.Attribute.Date;
    citaConfirmada: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    citaConsulta: Schema.Attribute.DateTime;
    city: Schema.Attribute.String;
    closeReason: Schema.Attribute.Enumeration<
      [
        'no_contact',
        'not_candidate',
        'price',
        'chose_other',
        'not_interested',
        'postponed',
        'other',
      ]
    >;
    confirmacionesClinicas: Schema.Attribute.JSON & Schema.Attribute.Private;
    consent: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    consentAt: Schema.Attribute.DateTime;
    coordinator: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    cotizaciones: Schema.Attribute.JSON & Schema.Attribute.Private;
    cotizacionPresentadaEn: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctorReferente: Schema.Attribute.Relation<
      'manyToOne',
      'api::doctor.doctor'
    >;
    documents: Schema.Attribute.Media<'images' | 'files', true>;
    documentsStatus: Schema.Attribute.Enumeration<
      ['upload_now', 'send_later', 'none']
    >;
    email: Schema.Attribute.Email;
    emergencyFlag: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    estado: Schema.Attribute.Enumeration<
      [
        'new',
        'in_coordination',
        'in_assessment',
        'in_decision',
        'scheduled',
        'in_surgery',
        'in_follow_up',
        'closed_won',
        'closed_lost',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'new'>;
    estadoContacto: Schema.Attribute.Enumeration<
      ['agendado', 'esperando_respuesta', 'declino', 'escalado']
    >;
    fechaCobro: Schema.Attribute.Date & Schema.Attribute.Private;
    fechaNacimiento: Schema.Attribute.Date & Schema.Attribute.Private;
    followUpTasks: Schema.Attribute.Component<'case.follow-up-task', true>;
    fullName: Schema.Attribute.String & Schema.Attribute.Required;
    hospital: Schema.Attribute.Relation<'manyToOne', 'api::hospital.hospital'>;
    ingresoLymbika: Schema.Attribute.Decimal & Schema.Attribute.Private;
    intent: Schema.Attribute.Enumeration<
      ['options', 'cost', 'assessment', 'second_opinion', 'schedule', 'unsure']
    >;
    internalNotes: Schema.Attribute.Text;
    isTest: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    landingPath: Schema.Attribute.String;
    listoParaOperarEn: Schema.Attribute.DateTime;
    listoParaOperarPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::case.case'> &
      Schema.Attribute.Private;
    medical_service: Schema.Attribute.Relation<
      'manyToOne',
      'api::medical-service.medical-service'
    >;
    montoCobrado: Schema.Attribute.Decimal & Schema.Attribute.Private;
    montoTotal: Schema.Attribute.Decimal;
    narrative: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    nextAction: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    nextActionDue: Schema.Attribute.Date;
    nextActionOwner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    nextReviewDate: Schema.Attribute.Date;
    originDetail: Schema.Attribute.String;
    originType: Schema.Attribute.Enumeration<
      [
        'campaign',
        'node',
        'company',
        'community',
        'doctor',
        'referral',
        'other',
        'pending',
      ]
    >;
    pagoEstado: Schema.Attribute.Enumeration<
      ['pendiente', 'pagado', 'reembolsado']
    >;
    pagoFecha: Schema.Attribute.DateTime;
    pagoMonto: Schema.Attribute.Decimal;
    pagoSesion: Schema.Attribute.String & Schema.Attribute.Private;
    paqueteCirugia: Schema.Attribute.Relation<
      'manyToOne',
      'api::service-rate.service-rate'
    >;
    patientLink: Schema.Attribute.String;
    patientNextStep: Schema.Attribute.Text;
    phone: Schema.Attribute.String & Schema.Attribute.Required;
    priority: Schema.Attribute.Enumeration<
      ['low', 'normal', 'high', 'urgent']
    > &
      Schema.Attribute.DefaultTo<'normal'>;
    publishedAt: Schema.Attribute.DateTime;
    quoteAmount: Schema.Attribute.Decimal;
    quotePresented: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    quoteValidUntil: Schema.Attribute.Date;
    referredBy: Schema.Attribute.Enumeration<['lymbika', 'doctor']>;
    reviewedByDoctor: Schema.Attribute.Enumeration<['yes', 'no', 'unsure']>;
    selected_doctor: Schema.Attribute.Relation<
      'manyToOne',
      'api::doctor.doctor'
    >;
    solicitudCirugia: Schema.Attribute.JSON & Schema.Attribute.Private;
    source: Schema.Attribute.String;
    surgeryDate: Schema.Attribute.DateTime;
    surgeryDateConfirmed: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    surgeryIndicated: Schema.Attribute.Enumeration<['yes', 'no', 'unsure']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    utm: Schema.Attribute.JSON;
  };
}

export interface ApiCatalogoCirugiaCatalogoCirugia
  extends Struct.CollectionTypeSchema {
  collectionName: 'catalogo_cirugias';
  info: {
    description: 'Selector de cirug\u00EDas por nombre de las unidades (Star M\u00E9dica, UME\u2026). Cada registro enlaza al medical-service que ya alimenta lymbika.com; no guarda precios.';
    displayName: 'Cat\u00E1logo de cirug\u00EDas';
    pluralName: 'catalogo-cirugias';
    singularName: 'catalogo-cirugia';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    clave: Schema.Attribute.UID<'nombreMedico'> & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    destacado: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    especialidad: Schema.Attribute.Relation<
      'manyToOne',
      'api::service.service'
    >;
    fuente: Schema.Attribute.Enumeration<
      ['catalogo_web', 'selector_sede', 'master_v2', 'equipo']
    > &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<'equipo'>;
    grupo: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::catalogo-cirugia.catalogo-cirugia'
    > &
      Schema.Attribute.Private;
    medical_service: Schema.Attribute.Relation<
      'manyToOne',
      'api::medical-service.medical-service'
    >;
    nombreMedico: Schema.Attribute.String & Schema.Attribute.Required;
    nombrePaciente: Schema.Attribute.String & Schema.Attribute.Required;
    notaValidacion: Schema.Attribute.Text & Schema.Attribute.Private;
    orden: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    sedes: Schema.Attribute.Relation<'manyToMany', 'api::hospital.hospital'>;
    sedesPorConfirmar: Schema.Attribute.Relation<
      'manyToMany',
      'api::hospital.hospital'
    > &
      Schema.Attribute.Private;
    sinonimos: Schema.Attribute.Text;
    tecnica: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCategoryCategory extends Struct.CollectionTypeSchema {
  collectionName: 'categories';
  info: {
    description: '';
    displayName: 'Category';
    pluralName: 'categories';
    singularName: 'category';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    categoryName: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    icon: Schema.Attribute.Enumeration<
      ['Tablets', 'HeartPulse', 'Syringe', 'Baby', 'Pill', 'Sparkles']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::category.category'
    > &
      Schema.Attribute.Private;
    mainImage: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    publishedAt: Schema.Attribute.DateTime;
    slug: Schema.Attribute.UID<'categoryName'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCitaCita extends Struct.CollectionTypeSchema {
  collectionName: 'citas';
  info: {
    description: 'Cita directa con un m\u00E9dico (agendador en l\u00EDnea). Nace apartada; solo el equipo la confirma. No es un caso: case es coordinaci\u00F3n (el paciente cuenta su problema y se le asigna m\u00E9dico).';
    displayName: 'Cita';
    pluralName: 'citas';
    singularName: 'cita';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    atendidaPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    canceladaEn: Schema.Attribute.DateTime;
    canceladaPor: Schema.Attribute.Enumeration<['paciente', 'equipo']>;
    caso: Schema.Attribute.Relation<'manyToOne', 'api::case.case'>;
    confirmadaEn: Schema.Attribute.DateTime;
    consentimiento: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    consentimientoEn: Schema.Attribute.DateTime;
    correo: Schema.Attribute.Email;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    duracionMin: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 180;
          min: 10;
        },
        number
      >;
    estado: Schema.Attribute.Enumeration<
      ['apartada', 'confirmada', 'cancelada', 'asistio', 'no_asistio']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'apartada'>;
    folio: Schema.Attribute.String & Schema.Attribute.Unique;
    inicio: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::cita.cita'> &
      Schema.Attribute.Private;
    motivo: Schema.Attribute.Text;
    motivoCancelacion: Schema.Attribute.String;
    nombre: Schema.Attribute.String & Schema.Attribute.Required;
    notasInternas: Schema.Attribute.Text & Schema.Attribute.Private;
    origen: Schema.Attribute.Enumeration<
      ['landing_medico', 'pagina_principal', 'farmacia', 'panel']
    > &
      Schema.Attribute.DefaultTo<'panel'>;
    pagina: Schema.Attribute.String;
    paraQuien: Schema.Attribute.Enumeration<['mi', 'familiar']>;
    publishedAt: Schema.Attribute.DateTime;
    telefono: Schema.Attribute.String & Schema.Attribute.Required;
    token: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usuario: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    zona: Schema.Attribute.Enumeration<
      ['America/Ciudad_Juarez', 'America/Chihuahua']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'America/Ciudad_Juarez'>;
  };
}

export interface ApiClinicClinic extends Struct.CollectionTypeSchema {
  collectionName: 'clinics';
  info: {
    description: '';
    displayName: 'Clinic';
    pluralName: 'clinics';
    singularName: 'clinic';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    avisoLegal: Schema.Attribute.Text;
    colorPage: Schema.Attribute.Enumeration<
      ['navy', 'pink', 'green', 'blue', 'red']
    >;
    contactLocation: Schema.Attribute.Text;
    contactPhone: Schema.Attribute.String;
    contactSchedule: Schema.Attribute.String;
    contactWhatsappLink: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    disenoNuevo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    doctor: Schema.Attribute.Component<'doctor.doctor', false>;
    doctorPage: Schema.Attribute.Relation<'oneToOne', 'api::doctor.doctor'>;
    faq_group: Schema.Attribute.Relation<
      'oneToOne',
      'api::faq-group.faq-group'
    >;
    featuredClinic: Schema.Attribute.Boolean;
    features: Schema.Attribute.Component<'feature.features', true>;
    gallery: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    heroEyebrow: Schema.Attribute.String;
    heroImage: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    heroImageMobile: Schema.Attribute.Media<'images'>;
    heroPills: Schema.Attribute.Component<'item.pill', true>;
    heroSubtitle: Schema.Attribute.Text;
    heroTitle: Schema.Attribute.String;
    hospitals: Schema.Attribute.Relation<
      'manyToMany',
      'api::hospital.hospital'
    >;
    icon: Schema.Attribute.Enumeration<
      [
        'HeartPulse',
        'Stethoscope',
        'ScanHeart',
        'Brain',
        'Hospital',
        'Ribbon',
        'Venus',
        'Baby',
        'Sparkles',
        'Shell',
        'ClipboardPlus',
        'Syringe',
        'Dumbbell',
        'Laugh ',
        'BriefcaseMedical',
        'PillBottle',
        'Bone',
        'Bandage',
        'Dna',
        'Ambulance',
      ]
    > &
      Schema.Attribute.DefaultTo<'Stethoscope'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::clinic.clinic'
    > &
      Schema.Attribute.Private;
    mensajeWhatsapp: Schema.Attribute.String;
    pageTexts: Schema.Attribute.JSON;
    products: Schema.Attribute.Relation<'manyToMany', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    scheduleLink: Schema.Attribute.Text;
    service_rates: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-rate.service-rate'
    >;
    slug: Schema.Attribute.UID<'title'>;
    testimonials: Schema.Attribute.Component<'testimonial.testimonials', true>;
    textoEquipo: Schema.Attribute.Text;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    urgencia: Schema.Attribute.Component<'clinic.urgencia', false>;
    videos: Schema.Attribute.Component<'video-id.youtube-video', true>;
  };
}

export interface ApiCompraPosCompraPos extends Struct.CollectionTypeSchema {
  collectionName: 'compras_pos';
  info: {
    displayName: 'compra-pos';
    pluralName: 'compras-pos';
    singularName: 'compra-pos';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    archivo: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    destination_pharmacy: Schema.Attribute.Relation<
      'manyToOne',
      'api::pharmacy.pharmacy'
    >;
    estado: Schema.Attribute.Enumeration<['registrada', 'cancelada']>;
    fecha: Schema.Attribute.DateTime;
    inventory_lots: Schema.Attribute.Relation<
      'oneToMany',
      'api::inventory-lot.inventory-lot'
    >;
    items: Schema.Attribute.Component<'compra-item.compra-item', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::compra-pos.compra-pos'
    > &
      Schema.Attribute.Private;
    notas: Schema.Attribute.Text;
    operador: Schema.Attribute.String;
    opKey: Schema.Attribute.String & Schema.Attribute.Private;
    proveedor: Schema.Attribute.Relation<
      'manyToOne',
      'api::proveedor.proveedor'
    >;
    publishedAt: Schema.Attribute.DateTime;
    total: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiConsultaConsulta extends Struct.CollectionTypeSchema {
  collectionName: 'consultas';
  info: {
    description: 'Consulta m\u00E9dica capturada por el doctor (dic-2026): nota cl\u00EDnica, receta, documentos (certificados, constancias, referencias), pedido a la farmacia del POS y seguimientos. La ve su doctor y direcci\u00F3n m\u00E9dica.';
    displayName: 'Consulta';
    pluralName: 'consultas';
    singularName: 'consulta';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    alergias: Schema.Attribute.Text;
    antecedentes: Schema.Attribute.Text;
    apartadaPor: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    archivos: Schema.Attribute.Media<'images' | 'files', true>;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    caso: Schema.Attribute.Relation<'manyToOne', 'api::case.case'>;
    cobroConsulta: Schema.Attribute.Relation<
      'manyToOne',
      'api::service-rate.service-rate'
    >;
    confirmaciones: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    diagnostico: Schema.Attribute.Text;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    documentos: Schema.Attribute.JSON;
    esEjemplo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    estado: Schema.Attribute.Enumeration<['borrador', 'cerrada']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'borrador'>;
    exploracion: Schema.Attribute.Text;
    faltantes: Schema.Attribute.JSON;
    farmacia: Schema.Attribute.Relation<'manyToOne', 'api::pharmacy.pharmacy'>;
    fecha: Schema.Attribute.DateTime;
    folio: Schema.Attribute.String &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    indicaciones: Schema.Attribute.Text;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::consulta.consulta'
    > &
      Schema.Attribute.Private;
    membrete: Schema.Attribute.JSON;
    motivo: Schema.Attribute.Text;
    pacienteEdad: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    pacienteNombre: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    pacienteSexo: Schema.Attribute.Enumeration<['F', 'M', 'otro']>;
    pacienteTelefono: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 30;
      }>;
    pedidoEn: Schema.Attribute.DateTime;
    pedidoEstado: Schema.Attribute.Enumeration<
      ['sin_pedido', 'pendiente', 'surtido', 'cancelado']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'sin_pedido'>;
    plan: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    receta: Schema.Attribute.JSON;
    seguimientos: Schema.Attribute.JSON;
    signos: Schema.Attribute.JSON;
    surtidoEn: Schema.Attribute.DateTime;
    surtidoPor: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiConteoConteo extends Struct.CollectionTypeSchema {
  collectionName: 'conteos';
  info: {
    description: 'Visitas y toques por bot\u00F3n de las p\u00E1ginas p\u00FAblicas de farmacia (dic-2026), sumados por p\u00E1gina, d\u00EDa (hora de Ju\u00E1rez) y evento. Sin IP, sin cookies y sin datos del visitante: solo el total.';
    displayName: 'Conteo de p\u00E1gina';
    pluralName: 'conteos';
    singularName: 'conteo';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dia: Schema.Attribute.Date & Schema.Attribute.Required;
    evento: Schema.Attribute.String & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::conteo.conteo'
    > &
      Schema.Attribute.Private;
    pagina: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    total: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<0>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiContextoEmpresaContextoEmpresa
  extends Struct.CollectionTypeSchema {
  collectionName: 'contextos_empresa';
  info: {
    description: 'Rumbo, compromisos, qui\u00E9n hace qu\u00E9 y reglas de la casa. Una fila por versi\u00F3n: la vigente es la que lee el asistente y el planeador. Solo direcci\u00F3n la edita (Configuraci\u00F3n). Su contenido no va al repositorio.';
    displayName: 'Contexto de empresa';
    pluralName: 'contextos-empresa';
    singularName: 'contexto-empresa';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    aprobadoEn: Schema.Attribute.DateTime;
    aprobadoPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    estado: Schema.Attribute.Enumeration<
      ['vigente', 'reemplazada', 'propuesta', 'aceptada', 'rechazada']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'vigente'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::contexto-empresa.contexto-empresa'
    > &
      Schema.Attribute.Private;
    nota: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    secciones: Schema.Attribute.JSON & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
  };
}

export interface ApiCuentaMedicoLugarMedico
  extends Struct.CollectionTypeSchema {
  collectionName: 'lugares_medico';
  info: {
    description: 'D\u00F3nde consulta un m\u00E9dico general y sus condiciones en lugares ajenos a Lymbika (dic-2026). Solo lo ve su due\u00F1o por /cuenta-medico; no se usa en reportes ni en el asistente.';
    displayName: 'Lugar del m\u00E9dico (privado)';
    pluralName: 'lugares-medico';
    singularName: 'lugar-medico';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    activo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    clave: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    comisionTipo: Schema.Attribute.Enumeration<['porcentaje', 'fijo']> &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<'porcentaje'>;
    comisionValor: Schema.Attribute.Decimal & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    horario: Schema.Attribute.JSON & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::cuenta-medico.lugar-medico'
    > &
      Schema.Attribute.Private;
    nombre: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    precio: Schema.Attribute.Decimal & Schema.Attribute.Private;
    procedimientos: Schema.Attribute.JSON & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    tipo: Schema.Attribute.Enumeration<['ajeno', 'privada', 'lymbika']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCuentaMedicoMovimientoMedico
  extends Struct.CollectionTypeSchema {
  collectionName: 'movimientos_medico';
  info: {
    description: 'Conteo personal del m\u00E9dico general: consultas en lugares ajenos y procedimientos en cualquiera (dic-2026). Sin datos de pacientes. No es una venta ni un cobro del POS. Solo lo ve su due\u00F1o por /cuenta-medico.';
    displayName: 'Conteo del m\u00E9dico (privado)';
    pluralName: 'movimientos-medico';
    singularName: 'movimiento-medico';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    anulado: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    comision: Schema.Attribute.Decimal & Schema.Attribute.Private;
    consulta: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 32;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dia: Schema.Attribute.Date & Schema.Attribute.Required;
    fecha: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::cuenta-medico.movimiento-medico'
    > &
      Schema.Attribute.Private;
    lugar: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    lugarNombre: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    metodo: Schema.Attribute.Enumeration<['efectivo', 'tarjeta']> &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<'efectivo'>;
    minutos: Schema.Attribute.Integer & Schema.Attribute.Private;
    nombre: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    precio: Schema.Attribute.Decimal & Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    tipo: Schema.Attribute.Enumeration<['consulta', 'procedimiento']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiDevolucionPosDevolucionPos
  extends Struct.CollectionTypeSchema {
  collectionName: 'devoluciones_pos';
  info: {
    displayName: 'devolucion-pos';
    pluralName: 'devoluciones-pos';
    singularName: 'devolucion-pos';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    estado: Schema.Attribute.Enumeration<['Completada', 'Cancelada']>;
    fecha: Schema.Attribute.DateTime;
    items: Schema.Attribute.Component<'venta-item.venta-item', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::devolucion-pos.devolucion-pos'
    > &
      Schema.Attribute.Private;
    metodo: Schema.Attribute.Enumeration<['Efectivo', 'Tarjeta']>;
    montoReembolso: Schema.Attribute.Decimal;
    motivo: Schema.Attribute.String;
    operador: Schema.Attribute.String;
    pharmacies: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy.pharmacy'
    >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    venta: Schema.Attribute.Relation<'manyToOne', 'api::venta-pos.venta-pos'>;
  };
}

export interface ApiDoctorDoctor extends Struct.CollectionTypeSchema {
  collectionName: 'doctors';
  info: {
    description: '';
    displayName: 'Doctor';
    pluralName: 'doctors';
    singularName: 'doctor';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    about: Schema.Attribute.Text;
    bannerImage: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios'
    >;
    calendarLink: Schema.Attribute.String;
    clinic: Schema.Attribute.Relation<'oneToOne', 'api::clinic.clinic'>;
    closedAvailability: Schema.Attribute.Time;
    contactButton: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'526561100446'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    credentials: Schema.Attribute.String;
    dayAvailable: Schema.Attribute.Text;
    doctorName: Schema.Attribute.String;
    experience: Schema.Attribute.Blocks;
    facebook: Schema.Attribute.String;
    gallery: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    image: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    instagram: Schema.Attribute.String;
    landing: Schema.Attribute.Component<'doctor.landing', false>;
    landingCasos: Schema.Attribute.Component<'doctor.caso-landing', true>;
    landingFaq: Schema.Attribute.Relation<
      'oneToOne',
      'api::faq-group.faq-group'
    >;
    landingHistorias: Schema.Attribute.Component<'doctor.historia', true>;
    languagesSpoken: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::doctor.doctor'
    > &
      Schema.Attribute.Private;
    location: Schema.Attribute.String;
    mainImage: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    priceCon: Schema.Attribute.Decimal;
    publishedAt: Schema.Attribute.DateTime;
    review: Schema.Attribute.Integer;
    reviews: Schema.Attribute.Relation<'oneToMany', 'api::review.review'>;
    service_rates: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-rate.service-rate'
    >;
    services: Schema.Attribute.Relation<'oneToMany', 'api::service.service'>;
    slug: Schema.Attribute.UID<'doctorName'>;
    startAvailability: Schema.Attribute.Time;
    tiktok: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    videos: Schema.Attribute.Component<'video-id.youtube-video', true>;
    web: Schema.Attribute.String;
  };
}

export interface ApiEntregaEntrega extends Struct.CollectionTypeSchema {
  collectionName: 'entregas';
  info: {
    description: 'Lo que el agente entreg\u00F3 a una persona (brief, excepciones, reporte, pregunta de seguimiento, supervisi\u00F3n, planeaci\u00F3n, WBR o alerta). opKey \u00FAnico: cada rutina sale una sola vez por persona y d\u00EDa, aunque el servidor se reinicie.';
    displayName: 'Entrega';
    pluralName: 'entregas';
    singularName: 'entrega';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    contenido: Schema.Attribute.JSON;
    correo: Schema.Attribute.Enumeration<
      ['enviado', 'sin_smtp', 'sin_correo', 'fallido', 'apagado', 'solo_panel']
    > &
      Schema.Attribute.DefaultTo<'sin_smtp'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    destinatario: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    estadoAviso: Schema.Attribute.Enumeration<
      ['propuesto', 'aceptado', 'cambiado', 'ahora_no', 'en_curso', 'terminado']
    >;
    fecha: Schema.Attribute.Date & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::entrega.entrega'
    > &
      Schema.Attribute.Private;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    pospuestoHasta: Schema.Attribute.Date;
    publishedAt: Schema.Attribute.DateTime;
    respondidaEn: Schema.Attribute.DateTime;
    respuesta: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 4000;
      }>;
    tarea: Schema.Attribute.Relation<'manyToOne', 'api::tarea.tarea'>;
    texto: Schema.Attribute.Text;
    tipo: Schema.Attribute.Enumeration<
      [
        'brief',
        'excepciones',
        'reporte_dia',
        'pregunta',
        'supervision',
        'planeacion',
        'wbr',
        'alerta',
        'cierre',
        'recordatorio',
        'vencidos',
        'manana',
        'mejoras',
        'plan',
        'reparto',
        'propuestas',
        'resumen_dia',
        'vigia',
        'grupo',
        'tablero',
        'semana',
        'aviso_medico',
      ]
    > &
      Schema.Attribute.Required;
    titulo: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiEstudioEstudio extends Struct.CollectionTypeSchema {
  collectionName: 'estudios';
  info: {
    description: 'Estudio solicitado para un caso: solo su estado y log\u00EDstica. Nunca guarda ni resume el contenido cl\u00EDnico del resultado.';
    displayName: 'Estudio';
    pluralName: 'estudios';
    singularName: 'estudio';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    caso: Schema.Attribute.Relation<'manyToOne', 'api::case.case'>;
    costo: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    documentoId: Schema.Attribute.Integer;
    estado: Schema.Attribute.Enumeration<
      [
        'solicitado',
        'agendado',
        'realizado',
        'resultado_recibido',
        'cancelado',
        'falta',
        'no_aplica',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'solicitado'>;
    fechaPrometida: Schema.Attribute.Date;
    fechaResultado: Schema.Attribute.DateTime;
    laboratorio: Schema.Attribute.Relation<
      'manyToOne',
      'api::laboratorio.laboratorio'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::estudio.estudio'
    > &
      Schema.Attribute.Private;
    motivoRevision: Schema.Attribute.Text;
    noAplicaMotivo: Schema.Attribute.Text;
    noAplicaPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    nota: Schema.Attribute.Text;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    proveedor: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    requeridoParaCirugia: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
    requisito: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    responsable: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    revisadoEn: Schema.Attribute.DateTime;
    tipo: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiFacturaFactura extends Struct.CollectionTypeSchema {
  collectionName: 'facturas';
  info: {
    displayName: 'factura';
    pluralName: 'facturas';
    singularName: 'factura';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    cfdiAlPublico: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    cfdiOrigen: Schema.Attribute.Text;
    cliente: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    diario: Schema.Attribute.Text;
    estado: Schema.Attribute.Enumeration<['emitida', 'cancelada', 'borrador']>;
    estadoPago: Schema.Attribute.Enumeration<
      ['pendiente', 'pagada', 'pagada_parcial']
    > &
      Schema.Attribute.DefaultTo<'pendiente'>;
    fecha: Schema.Attribute.DateTime & Schema.Attribute.Required;
    fechaPago: Schema.Attribute.DateTime;
    fechaVencimiento: Schema.Attribute.Date;
    folio: Schema.Attribute.String & Schema.Attribute.Required;
    formaDePago: Schema.Attribute.String;
    items: Schema.Attribute.Component<'factura-item.items', true>;
    iva16: Schema.Attribute.Decimal;
    iva8: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::factura.factura'
    > &
      Schema.Attribute.Private;
    montoPagado: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    pharmacy: Schema.Attribute.Relation<'manyToOne', 'api::pharmacy.pharmacy'>;
    politicaDePago: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    rfc: Schema.Attribute.String;
    subtotal: Schema.Attribute.Decimal;
    tipoCliente: Schema.Attribute.Enumeration<['empresa', 'particular']>;
    total: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usoCfdi: Schema.Attribute.Text;
    venta_pos: Schema.Attribute.Relation<
      'manyToOne',
      'api::venta-pos.venta-pos'
    >;
  };
}

export interface ApiFaqGroupFaqGroup extends Struct.CollectionTypeSchema {
  collectionName: 'faq_groups';
  info: {
    description: '';
    displayName: 'faq-group';
    pluralName: 'faq-groups';
    singularName: 'faq-group';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    clinic: Schema.Attribute.Relation<'oneToOne', 'api::clinic.clinic'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    descripction: Schema.Attribute.Text;
    faq: Schema.Attribute.Component<'item.faq-item', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::faq-group.faq-group'
    > &
      Schema.Attribute.Private;
    medical_service: Schema.Attribute.Relation<
      'oneToOne',
      'api::medical-service.medical-service'
    >;
    nameFaq: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    slug: Schema.Attribute.UID<'title'>;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiHomePageHomePage extends Struct.SingleTypeSchema {
  collectionName: 'home_pages';
  info: {
    displayName: 'Home Page';
    pluralName: 'home-pages';
    singularName: 'home-page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::home-page.home-page'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sections: Schema.Attribute.DynamicZone<
      [
        'hero.hero',
        'gallery.gallery',
        'home.turist-section',
        'home.videos-section',
        'home.promo-carousel',
        'home.alyus-section',
        'home.are-doctors-section',
        'home.clinics',
        'home.carousel-services',
        'home.hospital-section',
        'home.choose-category',
        'home.surgery-faq',
        'home.text-banner',
      ]
    >;
    seoDescription: Schema.Attribute.Text;
    seoTitle: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiHospitalHospital extends Struct.CollectionTypeSchema {
  collectionName: 'hospitals';
  info: {
    description: '';
    displayName: 'Hospital';
    pluralName: 'hospitals';
    singularName: 'hospital';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    clinics: Schema.Attribute.Relation<'manyToMany', 'api::clinic.clinic'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    descripcion: Schema.Attribute.Text;
    direccion: Schema.Attribute.String;
    formatos: Schema.Attribute.JSON;
    hospitalName: Schema.Attribute.String;
    imagen: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    infraestructura: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::hospital.hospital'
    > &
      Schema.Attribute.Private;
    precio: Schema.Attribute.Enumeration<['economico', 'estandar', 'premium']> &
      Schema.Attribute.DefaultTo<'estandar'>;
    publishedAt: Schema.Attribute.DateTime;
    review: Schema.Attribute.Decimal;
    servicio: Schema.Attribute.Integer;
    slug: Schema.Attribute.UID<'hospitalName'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiIndicacionIndicacion extends Struct.CollectionTypeSchema {
  collectionName: 'indicaciones';
  info: {
    description: 'Padecimiento o s\u00EDntoma que trata un producto; base de la b\u00FAsqueda por s\u00EDntoma del bot';
    displayName: 'Indicaci\u00F3n';
    pluralName: 'indicaciones';
    singularName: 'indicacion';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    descripcion: Schema.Attribute.Text;
    especialidades: Schema.Attribute.Relation<
      'manyToMany',
      'api::service.service'
    >;
    estadoFicha: Schema.Attribute.Enumeration<['pendiente', 'revisada']> &
      Schema.Attribute.DefaultTo<'pendiente'>;
    fuenteInfo: Schema.Attribute.Enumeration<['ia', 'manual']>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::indicacion.indicacion'
    > &
      Schema.Attribute.Private;
    nombre: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    products: Schema.Attribute.Relation<'manyToMany', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    senalesAlarma: Schema.Attribute.Text;
    sinonimos: Schema.Attribute.Text;
    slug: Schema.Attribute.UID<'nombre'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiInventoryLotInventoryLot
  extends Struct.CollectionTypeSchema {
  collectionName: 'inventory_lots';
  info: {
    displayName: 'inventoryLot';
    pluralName: 'inventory-lots';
    singularName: 'inventory-lot';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    compra: Schema.Attribute.Relation<
      'manyToOne',
      'api::compra-pos.compra-pos'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    currentAmount: Schema.Attribute.Integer;
    discardedAt: Schema.Attribute.DateTime;
    discardedBy: Schema.Attribute.String;
    discardedQuantity: Schema.Attribute.Integer;
    discardReason: Schema.Attribute.Enumeration<
      ['expired', 'damaged', 'theft', 'other']
    >;
    expirationDate: Schema.Attribute.Date;
    initialQuantity: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::inventory-lot.inventory-lot'
    > &
      Schema.Attribute.Private;
    lotNumber: Schema.Attribute.String;
    pharmacy: Schema.Attribute.Relation<'manyToOne', 'api::pharmacy.pharmacy'>;
    product: Schema.Attribute.Relation<'manyToOne', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    source_lot: Schema.Attribute.Relation<
      'manyToOne',
      'api::inventory-lot.inventory-lot'
    >;
    state: Schema.Attribute.Enumeration<['activo', 'agotado', 'vencido']>;
    unitCost: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiLaboratorioLaboratorio extends Struct.CollectionTypeSchema {
  collectionName: 'laboratorios';
  info: {
    displayName: 'laboratorio';
    pluralName: 'laboratorios';
    singularName: 'laboratorio';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::laboratorio.laboratorio'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    products: Schema.Attribute.Relation<'oneToMany', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMedicalServiceMedicalService
  extends Struct.CollectionTypeSchema {
  collectionName: 'medical_services';
  info: {
    displayName: 'Medical Service';
    pluralName: 'medical-services';
    singularName: 'medical-service';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    faq_group: Schema.Attribute.Relation<
      'oneToOne',
      'api::faq-group.faq-group'
    >;
    has_landing_page: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    hospitals: Schema.Attribute.Relation<'oneToMany', 'api::hospital.hospital'>;
    image: Schema.Attribute.Media<'images'>;
    landing_gallery: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    landing_video_url: Schema.Attribute.Component<
      'video-id.youtube-video',
      false
    >;
    landingBenefit: Schema.Attribute.Component<'feature.features', true>;
    landingHero: Schema.Attribute.Component<'hero.hero-alt', false>;
    landingStat: Schema.Attribute.Component<'item.values', true>;
    landingTexts: Schema.Attribute.Component<
      'landing-texts.landing-texts-medical-service',
      false
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::medical-service.medical-service'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    paraQuien: Schema.Attribute.Component<'plus.plus', true>;
    pasos: Schema.Attribute.Component<'item.paso', true>;
    publishedAt: Schema.Attribute.DateTime;
    service_rates: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-rate.service-rate'
    >;
    slug: Schema.Attribute.UID<'name'>;
    specialty: Schema.Attribute.Relation<'manyToOne', 'api::service.service'>;
    type: Schema.Attribute.Enumeration<['consultation', 'procedure', 'study']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMembershipPageMembershipPage
  extends Struct.SingleTypeSchema {
  collectionName: 'membership_pages';
  info: {
    displayName: 'Membership Page';
    pluralName: 'membership-pages';
    singularName: 'membership-page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    badge: Schema.Attribute.Component<'badge.badge', false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    faq_group: Schema.Attribute.Relation<
      'oneToOne',
      'api::faq-group.faq-group'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::membership-page.membership-page'
    > &
      Schema.Attribute.Private;
    memberships: Schema.Attribute.Relation<
      'oneToMany',
      'api::membership.membership'
    >;
    publishedAt: Schema.Attribute.DateTime;
    seoDescription: Schema.Attribute.Text;
    seoTitle: Schema.Attribute.String;
    texts: Schema.Attribute.Component<'landing-texts.membership-texts', false>;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMembershipMembership extends Struct.CollectionTypeSchema {
  collectionName: 'memberships';
  info: {
    displayName: 'Membership';
    pluralName: 'memberships';
    singularName: 'membership';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    button: Schema.Attribute.Component<'button.button', false> &
      Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    featured: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    features: Schema.Attribute.Component<'feature.features', true>;
    icon: Schema.Attribute.Enumeration<['Stethoscope', 'Pill', 'Building2']>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::membership.membership'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    order: Schema.Attribute.Integer;
    priceF: Schema.Attribute.Decimal & Schema.Attribute.Required;
    priceP: Schema.Attribute.Decimal & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    stripePriceIdF: Schema.Attribute.String & Schema.Attribute.Private;
    stripePriceIdP: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiNavbarSectionNavbarSection extends Struct.SingleTypeSchema {
  collectionName: 'navbar_sections';
  info: {
    displayName: 'navbar-section';
    pluralName: 'navbar-sections';
    singularName: 'navbar-section';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    about_brand: Schema.Attribute.String;
    about_brand_description: Schema.Attribute.Text;
    about_brand_image: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios'
    >;
    about_trigger: Schema.Attribute.String;
    clinics_featured_title: Schema.Attribute.String;
    clinics_others_title: Schema.Attribute.String;
    clinics_trigger: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctors_item_description: Schema.Attribute.Text;
    doctors_item_title: Schema.Attribute.String;
    doctors_link: Schema.Attribute.String;
    h1_brand_name: Schema.Attribute.String;
    h1_brand_suffix: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::navbar-section.navbar-section'
    > &
      Schema.Attribute.Private;
    membership_item_description: Schema.Attribute.Text;
    membership_item_title: Schema.Attribute.String;
    mobile_account_section: Schema.Attribute.String;
    mobile_cart_link: Schema.Attribute.String;
    mobile_menu_title: Schema.Attribute.String;
    mobile_user_link: Schema.Attribute.String;
    mobile_wishlist_link: Schema.Attribute.String;
    pharmacy_item_description: Schema.Attribute.Text;
    pharmacy_item_title: Schema.Attribute.String;
    pharmacy_trigger: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    services_item_description: Schema.Attribute.Text;
    services_item_title: Schema.Attribute.String;
    surgeries_trigger: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiOperacionAjusteOperacion extends Struct.SingleTypeSchema {
  collectionName: 'ajustes_operacion';
  info: {
    description: 'Interruptores de las rutinas del asistente que direcci\u00F3n cambia desde /dashboard/configuracion: env\u00EDo por correo, la \u00FAltima vez que corri\u00F3 cada rutina y las funciones y horarios de cada integrante (documento de rutinas individuales). OPERACION_CORREO=false en el servidor apaga el correo aunque aqu\u00ED est\u00E9 encendido. `proyectos`: proyectos sin caso que se siguen hasta cerrarse (p. ej. Regulatorio Farma RC); sus requisitos son tareas con `proyecto`.';
    displayName: 'Ajustes de operaci\u00F3n';
    pluralName: 'ajustes-operacion';
    singularName: 'ajuste-operacion';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    acuerdos: Schema.Attribute.JSON;
    correoRutinas: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::operacion.ajuste-operacion'
    > &
      Schema.Attribute.Private;
    perfilesMedicos: Schema.Attribute.JSON;
    proyectos: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    puntos: Schema.Attribute.JSON;
    rutinas: Schema.Attribute.JSON;
    ultimasCorridas: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiOrderOrder extends Struct.CollectionTypeSchema {
  collectionName: 'orders';
  info: {
    description: '';
    displayName: 'Order';
    pluralName: 'orders';
    singularName: 'order';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    estado: Schema.Attribute.Enumeration<['pending', 'paid', 'failed']> &
      Schema.Attribute.DefaultTo<'pending'>;
    isDelivery: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::order.order'> &
      Schema.Attribute.Private;
    products: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    stripeid: Schema.Attribute.String;
    total: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    userEmail: Schema.Attribute.String;
  };
}

export interface ApiPagePage extends Struct.CollectionTypeSchema {
  collectionName: 'pages';
  info: {
    description: '';
    displayName: 'page';
    pluralName: 'pages';
    singularName: 'page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    badge: Schema.Attribute.Component<'badge.badge', true>;
    Contact: Schema.Attribute.Component<'contact.contact', false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    features: Schema.Attribute.Component<'feature.features', true>;
    gallery: Schema.Attribute.Component<'gallery.gallery', false>;
    hero: Schema.Attribute.Component<'hero.hero', false>;
    imagenRe1: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    landingPageJson: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::page.page'> &
      Schema.Attribute.Private;
    ModalPlan: Schema.Attribute.Component<'modal.trust-modal', true>;
    namePage: Schema.Attribute.String;
    plan: Schema.Attribute.Component<'pricing.plan', true>;
    promo: Schema.Attribute.Component<'promo.promo', true>;
    publishedAt: Schema.Attribute.DateTime;
    slug: Schema.Attribute.UID<'namePage'>;
    steps: Schema.Attribute.Component<'feature.features', true>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    values: Schema.Attribute.Component<'feature.features', true>;
    videos: Schema.Attribute.Component<'video-id.youtube-video', true>;
  };
}

export interface ApiPaqueteCirugiaPaqueteCirugia
  extends Struct.CollectionTypeSchema {
  collectionName: 'paquetes_cirugia';
  info: {
    description: 'Ficha interna de un paquete (service-rate) de cirug\u00EDa: requisitos, documentos, hospitales, equipo e insumos, equipo quir\u00FArgico, honorarios, costos y seguimiento. La relaci\u00F3n va de aqu\u00ED hacia service-rate (un solo sentido): la p\u00E1gina p\u00FAblica nunca ve esta ficha. Plantilla = una por procedimiento (sin service-rate ni m\u00E9dico); la ficha de un paquete solo guarda sus diferencias. Un paquete nuevo guarda sus datos en `nuevo` hasta aprobarse y entonces crea su service-rate. Sin permisos para Public ni Authenticated: solo rutas propias.';
    displayName: 'Paquete de cirug\u00EDa (ficha interna)';
    pluralName: 'paquetes-cirugia';
    singularName: 'paquete-cirugia';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    aprobadoEn: Schema.Attribute.DateTime;
    aprobadoPor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    costosLymbika: Schema.Attribute.JSON & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    documentos: Schema.Attribute.JSON;
    enviadoEn: Schema.Attribute.DateTime;
    equipoInsumos: Schema.Attribute.JSON;
    equipoQuirurgico: Schema.Attribute.JSON;
    esPlantilla: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    estado: Schema.Attribute.Enumeration<
      ['borrador', 'en_revision', 'aprobado', 'rechazado']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'borrador'>;
    honorarios: Schema.Attribute.Decimal & Schema.Attribute.Private;
    hospitales: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::paquete-cirugia.paquete-cirugia'
    > &
      Schema.Attribute.Private;
    medicalService: Schema.Attribute.Relation<
      'manyToOne',
      'api::medical-service.medical-service'
    >;
    motivoRechazo: Schema.Attribute.Text;
    nombre: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    nuevo: Schema.Attribute.JSON;
    plantilla: Schema.Attribute.Relation<
      'manyToOne',
      'api::paquete-cirugia.paquete-cirugia'
    >;
    publishedAt: Schema.Attribute.DateTime;
    requisitos: Schema.Attribute.JSON;
    seguimiento: Schema.Attribute.JSON;
    serviceRate: Schema.Attribute.Relation<
      'manyToOne',
      'api::service-rate.service-rate'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPharmacyStockPharmacyStock
  extends Struct.CollectionTypeSchema {
  collectionName: 'pharmacy_stocks';
  info: {
    description: 'Stock de un producto en una farmacia espec\u00EDfica';
    displayName: 'Pharmacy Stock';
    pluralName: 'pharmacy-stocks';
    singularName: 'pharmacy-stock';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy-stock.pharmacy-stock'
    > &
      Schema.Attribute.Private;
    min_stock: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    pairKey: Schema.Attribute.String;
    pharmacy: Schema.Attribute.Relation<'manyToOne', 'api::pharmacy.pharmacy'>;
    product: Schema.Attribute.Relation<'manyToOne', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    stock: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<0>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPharmacyPharmacy extends Struct.CollectionTypeSchema {
  collectionName: 'pharmacies';
  info: {
    description: 'Farmacias registradas en el sistema';
    displayName: 'Pharmacy';
    pluralName: 'pharmacies';
    singularName: 'pharmacy';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    clave: Schema.Attribute.UID<'nombre'> & Schema.Attribute.Required;
    consultas: Schema.Attribute.Relation<
      'manyToMany',
      'api::service-rate.service-rate'
    >;
    contacto_email: Schema.Attribute.Email;
    contacto_tel: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    direccion: Schema.Attribute.Text;
    estado: Schema.Attribute.Enumeration<['activo', 'inactivo']> &
      Schema.Attribute.DefaultTo<'activo'>;
    facturas: Schema.Attribute.Relation<'oneToMany', 'api::factura.factura'>;
    inventory_lots: Schema.Attribute.Relation<
      'oneToMany',
      'api::inventory-lot.inventory-lot'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy.pharmacy'
    > &
      Schema.Attribute.Private;
    marca: Schema.Attribute.Component<'pharmacy.marca', false>;
    min_stock_default: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<5>;
    nombre: Schema.Attribute.String & Schema.Attribute.Required;
    pharmacy_stocks: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy-stock.pharmacy-stock'
    >;
    posConfig: Schema.Attribute.Component<'pharmacy.pos-config', false>;
    publishedAt: Schema.Attribute.DateTime;
    razonSocial: Schema.Attribute.String;
    rfc: Schema.Attribute.String;
    soloProveeduria: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    tarifas: Schema.Attribute.Component<'pharmacy.tarifa', true>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPracticaPractica extends Struct.CollectionTypeSchema {
  collectionName: 'practicas';
  info: {
    description: 'Cada vez que un doctor abre su pr\u00E1ctica desde el consultorio (dic-2026): en camino (con hora estimada de llegada), activa (consultorio o videollamada) y cerrada. Registro de horas para el equipo; la p\u00E1gina p\u00FAblica solo ve el estado y la hora estimada.';
    displayName: 'Pr\u00E1ctica';
    pluralName: 'practicas';
    singularName: 'practica';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    abiertaEn: Schema.Attribute.DateTime & Schema.Attribute.Required;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    cerradaEn: Schema.Attribute.DateTime;
    cierreAutomatico: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    estado: Schema.Attribute.Enumeration<['en_camino', 'activa', 'cerrada']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'activa'>;
    eventos: Schema.Attribute.JSON;
    llegadaEstimada: Schema.Attribute.DateTime;
    llegoEn: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::practica.practica'
    > &
      Schema.Attribute.Private;
    modalidad: Schema.Attribute.Enumeration<['consultorio', 'videollamada']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'consultorio'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPrincipioActivoPrincipioActivo
  extends Struct.CollectionTypeSchema {
  collectionName: 'principios_activos';
  info: {
    description: 'Informaci\u00F3n cl\u00EDnica por sustancia; la comparten todos los productos que la contienen';
    displayName: 'Principio activo';
    pluralName: 'principios-activos';
    singularName: 'principio-activo';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    advertencias: Schema.Attribute.Text;
    causaSomnolencia: Schema.Attribute.Boolean;
    codigoAtc: Schema.Attribute.String;
    contraindicaciones: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    efectosAdversos: Schema.Attribute.Text;
    embarazo: Schema.Attribute.Enumeration<
      ['compatible', 'precaucion', 'contraindicado', 'sinDatos']
    >;
    esAntibiotico: Schema.Attribute.Boolean;
    estadoFicha: Schema.Attribute.Enumeration<['pendiente', 'revisada']> &
      Schema.Attribute.DefaultTo<'pendiente'>;
    fuenteInfo: Schema.Attribute.Enumeration<['ipp', 'plm', 'ia', 'otra']>;
    interacciones: Schema.Attribute.Text;
    lactancia: Schema.Attribute.Enumeration<
      ['compatible', 'precaucion', 'contraindicado', 'sinDatos']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::principio-activo.principio-activo'
    > &
      Schema.Attribute.Private;
    nombre: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    sinonimos: Schema.Attribute.Text;
    slug: Schema.Attribute.UID<'nombre'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiProcedimientoProcedimiento
  extends Struct.CollectionTypeSchema {
  collectionName: 'procedimientos';
  info: {
    description: 'Gu\u00EDa operativa: cu\u00E1ndo aplica, c\u00F3mo resolverlo, d\u00F3nde est\u00E1 la informaci\u00F3n (con enlace a Drive o al dashboard), qui\u00E9n lo hace, a qui\u00E9n acudir y c\u00F3mo escalar. La consulta el asistente.';
    displayName: 'Procedimiento';
    pluralName: 'procedimientos';
    singularName: 'procedimiento';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    area: Schema.Attribute.Enumeration<
      [
        'seguimiento',
        'cotizaciones',
        'agenda',
        'administracion',
        'control',
        'datos',
        'direccion_medica',
        'direccion',
      ]
    > &
      Schema.Attribute.Required;
    clave: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    confidencial: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    cuando: Schema.Attribute.Text;
    enlace: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    escalamiento: Schema.Attribute.Enumeration<
      ['operativo', 'clinico', 'direccion', 'urgencia']
    >;
    fuente: Schema.Attribute.Text;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::procedimiento.procedimiento'
    > &
      Schema.Attribute.Private;
    pasos: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    respaldo: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    responsable: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    titulo: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiProductProduct extends Struct.CollectionTypeSchema {
  collectionName: 'products';
  info: {
    description: '';
    displayName: 'Product';
    pluralName: 'products';
    singularName: 'product';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    advertenciasAdicionales: Schema.Attribute.Text;
    barCode: Schema.Attribute.String;
    category: Schema.Attribute.Relation<'oneToOne', 'api::category.category'>;
    clinics: Schema.Attribute.Relation<'manyToMany', 'api::clinic.clinic'>;
    composicion: Schema.Attribute.Component<'producto.composicion', true>;
    conReceta: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    contenidoCantidad: Schema.Attribute.Decimal;
    contenidoUnidad: Schema.Attribute.Enumeration<
      [
        'tabletas',
        'capsulas',
        'ml',
        'g',
        'sobres',
        'piezas',
        'ampolletas',
        'ovulos',
        'supositorios',
        'parches',
        'dosis',
      ]
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    descriptionPro: Schema.Attribute.Blocks;
    drug_type: Schema.Attribute.Enumeration<['generic', 'branded']>;
    edadMinimaMeses: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    estadoFicha: Schema.Attribute.Enumeration<['pendiente', 'revisada']> &
      Schema.Attribute.DefaultTo<'pendiente'>;
    fechaRevision: Schema.Attribute.Date;
    formaFarmaceutica: Schema.Attribute.Enumeration<
      [
        'tableta',
        'tabletaMasticable',
        'tabletaEfervescente',
        'tabletaSublingual',
        'capsula',
        'jarabe',
        'suspension',
        'solucionOral',
        'gotasOrales',
        'polvo',
        'crema',
        'gel',
        'unguento',
        'locion',
        'solucionTopica',
        'spray',
        'inhalador',
        'solucionNebulizar',
        'solucionNasal',
        'gotasOftalmicas',
        'gotasOticas',
        'ovulo',
        'supositorio',
        'inyectable',
        'parche',
        'otro',
      ]
    >;
    fraccion: Schema.Attribute.Enumeration<['I', 'II', 'III', 'IV', 'V', 'VI']>;
    fuenteInfo: Schema.Attribute.Enumeration<
      ['empaque', 'ipp', 'plm', 'ia', 'otra']
    >;
    images: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    impuesto: Schema.Attribute.Enumeration<['iva0', 'iva8', 'iva16']> &
      Schema.Attribute.DefaultTo<'iva0'>;
    indicaciones: Schema.Attribute.Relation<
      'manyToMany',
      'api::indicacion.indicacion'
    >;
    inventory_lots: Schema.Attribute.Relation<
      'oneToMany',
      'api::inventory-lot.inventory-lot'
    >;
    isFeatured: Schema.Attribute.Boolean;
    laboratorio: Schema.Attribute.Relation<
      'manyToOne',
      'api::laboratorio.laboratorio'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::product.product'
    > &
      Schema.Attribute.Private;
    pharmacy_stocks: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy-stock.pharmacy-stock'
    >;
    posologia: Schema.Attribute.Text;
    price: Schema.Attribute.Decimal;
    priceInpatient: Schema.Attribute.Decimal;
    priceMember: Schema.Attribute.Decimal;
    productName: Schema.Attribute.String;
    prospecto: Schema.Attribute.Media<'files'>;
    publishedAt: Schema.Attribute.DateTime;
    registroSanitario: Schema.Attribute.String;
    requiereRefrigeracion: Schema.Attribute.Boolean;
    reviews: Schema.Attribute.Relation<'oneToMany', 'api::review.review'>;
    revisadoPor: Schema.Attribute.String;
    sal: Schema.Attribute.Text;
    sinAzucar: Schema.Attribute.Boolean;
    sku: Schema.Attribute.String;
    slug: Schema.Attribute.UID<'productName'>;
    stock_central: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    tipo: Schema.Attribute.Enumeration<
      [
        'Pildora',
        'Antigripal',
        'Dolor y Fiebre',
        'Gripe y Tos',
        'Alergias y Respiratorios',
        'Salud Digestiva',
        'Vitaminas y Suplementos',
        'Salud de la Piel',
        'Cuidado Femenino',
        'Salud Sexual y Reproductiva',
        ' Salud Mental y Sue\u00F1o',
        ' Diabetes y Control de Glucosa',
        ' Hipertensi\u00F3n y Salud del Coraz\u00F3n',
        ' Enfermedades Cr\u00F3nicas',
        ' Medicamentos Especializados',
        ' Antibi\u00F3ticos y Antivirales',
        ' Cuidado Infantil y Pedi\u00E1trico',
      ]
    >;
    tipoProducto: Schema.Attribute.Enumeration<
      [
        'medicamento',
        'suplemento',
        'dermocosmetico',
        'dispositivoMedico',
        'higienePersonal',
        'otro',
      ]
    >;
    ultimoCosto: Schema.Attribute.Decimal & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    viaAdministracion: Schema.Attribute.Enumeration<
      [
        'oral',
        'sublingual',
        'topica',
        'oftalmica',
        'otica',
        'nasal',
        'inhalada',
        'vaginal',
        'rectal',
        'intramuscular',
        'intravenosa',
        'subcutanea',
        'otra',
      ]
    >;
    videos: Schema.Attribute.Component<'video-id.youtube-video', true>;
  };
}

export interface ApiProveedorProveedor extends Struct.CollectionTypeSchema {
  collectionName: 'proveedores';
  info: {
    displayName: 'proveedor';
    pluralName: 'proveedores';
    singularName: 'proveedor';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    compra_pos: Schema.Attribute.Relation<
      'oneToMany',
      'api::compra-pos.compra-pos'
    >;
    contactoEmail: Schema.Attribute.String;
    contactoTelefono: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::proveedor.proveedor'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    notas: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiReviewReview extends Struct.CollectionTypeSchema {
  collectionName: 'reviews';
  info: {
    description: '';
    displayName: 'Review';
    pluralName: 'reviews';
    singularName: 'review';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    bedsideManner: Schema.Attribute.Integer;
    comment: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::review.review'
    > &
      Schema.Attribute.Private;
    product: Schema.Attribute.Relation<'manyToOne', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    recommend: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    visitAgain: Schema.Attribute.Integer;
    waitingTime: Schema.Attribute.Integer;
  };
}

export interface ApiSchedulesPageSchedulesPage extends Struct.SingleTypeSchema {
  collectionName: 'schedules_pages';
  info: {
    description: 'Landing de consulta de Farmacia+ (/schedules)';
    displayName: 'Schedules Page';
    pluralName: 'schedules-pages';
    singularName: 'schedules-page';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    benefits: Schema.Attribute.Component<'item.pill', true>;
    branchName: Schema.Attribute.String;
    city: Schema.Attribute.String;
    contact: Schema.Attribute.Component<'contact.contact', false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    doctors: Schema.Attribute.Relation<'oneToMany', 'api::doctor.doctor'>;
    includes: Schema.Attribute.Component<'plus.plus', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::schedules-page.schedules-page'
    > &
      Schema.Attribute.Private;
    logo: Schema.Attribute.Media<'images'>;
    price: Schema.Attribute.Decimal;
    priceLabel: Schema.Attribute.String;
    prices: Schema.Attribute.Component<'pricing.plan', true>;
    pricesNote: Schema.Attribute.Text;
    promise: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    reasons: Schema.Attribute.Component<'item.pill', true>;
    sanitaryLicense: Schema.Attribute.String;
    seoDescription: Schema.Attribute.Text;
    seoTitle: Schema.Attribute.String;
    steps: Schema.Attribute.Component<'feature.features', true>;
    tip: Schema.Attribute.Component<'badge.badge', false>;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiServiceRateServiceRate extends Struct.CollectionTypeSchema {
  collectionName: 'service_rates';
  info: {
    displayName: 'Service Rate';
    pluralName: 'service-rates';
    singularName: 'service-rate';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    badgePrestigio: Schema.Attribute.String;
    clinic: Schema.Attribute.Relation<'manyToOne', 'api::clinic.clinic'>;
    comercialidad: Schema.Attribute.Integer;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    descripcion: Schema.Attribute.Text;
    destacado: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    detallePrecio: Schema.Attribute.String;
    doctor: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    duration_min: Schema.Attribute.Integer;
    enCatalogo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    estiloTarjeta: Schema.Attribute.Enumeration<['claro', 'tinte', 'oscuro']> &
      Schema.Attribute.DefaultTo<'claro'>;
    icono: Schema.Attribute.Enumeration<
      [
        'Stethoscope',
        'UserRound',
        'Droplet',
        'Activity',
        'Heart',
        'HeartPulse',
        'HeartHandshake',
        'Route',
        'Syringe',
        'Microscope',
        'ClipboardCheck',
        'Pill',
        'Ambulance',
        'Hospital',
        'Scissors',
        'Bandage',
        'Baby',
        'Brain',
        'Bone',
        'ScanHeart',
        'Venus',
        'Ribbon',
        'Sparkles',
      ]
    > &
      Schema.Attribute.DefaultTo<'Stethoscope'>;
    items: Schema.Attribute.Component<'plus.plus', true>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::service-rate.service-rate'
    > &
      Schema.Attribute.Private;
    medical_service: Schema.Attribute.Relation<
      'manyToOne',
      'api::medical-service.medical-service'
    >;
    noIncluye: Schema.Attribute.Component<'plus.plus', true>;
    notes: Schema.Attribute.Text;
    package_items: Schema.Attribute.JSON;
    package_label: Schema.Attribute.String;
    package_note: Schema.Attribute.Text;
    periodo: Schema.Attribute.String;
    pharmacies: Schema.Attribute.Relation<
      'manyToMany',
      'api::pharmacy.pharmacy'
    >;
    price: Schema.Attribute.Decimal & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    requiereCirugia: Schema.Attribute.Boolean;
    textoSinPrecio: Schema.Attribute.String;
    tituloTarjeta: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiServiceService extends Struct.CollectionTypeSchema {
  collectionName: 'services';
  info: {
    description: '';
    displayName: 'Specialty';
    pluralName: 'services';
    singularName: 'service';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    atePrimary: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text;
    icon: Schema.Attribute.Enumeration<
      [
        'Home',
        'Smile',
        'Droplets',
        'HeartPulse',
        'Scale',
        'Atom',
        'Baby',
        'Brain',
        'BrainCircuit',
        'ScanFace',
        'Flower2',
        'Scissors',
        'BrainCog',
        'Stethoscope',
        'Apple',
        'Sparkles',
        'Ear',
        'Bone',
        'Droplet',
        'Wind',
      ]
    > &
      Schema.Attribute.DefaultTo<'Stethoscope'>;
    image: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    indicaciones: Schema.Attribute.Relation<
      'manyToMany',
      'api::indicacion.indicacion'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::service.service'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    serviceName: Schema.Attribute.String;
    slug: Schema.Attribute.UID<'serviceName'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSiteConfigSiteConfig extends Struct.SingleTypeSchema {
  collectionName: 'site_configs';
  info: {
    description: 'Constantes globales del frontend: contacto, redes, nombre de la membresia, tipo de cambio y avisos legales (COFEPRIS, privacidad)';
    displayName: 'Site Config';
    pluralName: 'site-configs';
    singularName: 'site-config';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    address: Schema.Attribute.Text;
    avisoCofepris: Schema.Attribute.String;
    avisoPrivacidadUrl: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    exchangeRateUsd: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    facebookUrl: Schema.Attribute.String;
    instagramUrl: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::site-config.site-config'
    > &
      Schema.Attribute.Private;
    mapsUrl: Schema.Attribute.String;
    membershipName: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    tiktokUrl: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    whatsappNumber: Schema.Attribute.String;
  };
}

export interface ApiStockOperationStockOperation
  extends Struct.CollectionTypeSchema {
  collectionName: 'stock_operations';
  info: {
    description: 'Bit\u00E1cora de cada movimiento de stock hecho por /pos-stock. opKey es \u00FAnico y hace idempotentes los reintentos.';
    displayName: 'Stock Operation';
    pluralName: 'stock-operations';
    singularName: 'stock-operation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    kind: Schema.Attribute.Enumeration<
      [
        'sale',
        'return',
        'purchase',
        'transfer',
        'adjust',
        'discard',
        'migration',
      ]
    > &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stock-operation.stock-operation'
    > &
      Schema.Attribute.Private;
    location: Schema.Attribute.String;
    movements: Schema.Attribute.JSON;
    notes: Schema.Attribute.Text;
    opKey: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    refDocumentId: Schema.Attribute.String;
    refType: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    warnings: Schema.Attribute.JSON;
  };
}

export interface ApiStockTransferStockTransfer
  extends Struct.CollectionTypeSchema {
  collectionName: 'stock_transfers';
  info: {
    description: 'Registro de transferencias de stock entre farmacias';
    displayName: 'Stock Transfer';
    pluralName: 'stock-transfers';
    singularName: 'stock-transfer';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    batchId: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    from_lot: Schema.Attribute.Relation<
      'manyToOne',
      'api::inventory-lot.inventory-lot'
    >;
    from_pharmacy: Schema.Attribute.Relation<
      'manyToOne',
      'api::pharmacy.pharmacy'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stock-transfer.stock-transfer'
    > &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    product: Schema.Attribute.Relation<'manyToOne', 'api::product.product'>;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Integer & Schema.Attribute.Required;
    to_lot: Schema.Attribute.Relation<
      'manyToOne',
      'api::inventory-lot.inventory-lot'
    >;
    to_pharmacy: Schema.Attribute.Relation<
      'manyToOne',
      'api::pharmacy.pharmacy'
    >;
    transferred_at: Schema.Attribute.DateTime & Schema.Attribute.Required;
    transferred_by: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiStripeEventStripeEvent extends Struct.CollectionTypeSchema {
  collectionName: 'stripe_events';
  info: {
    displayName: 'Stripe Event';
    pluralName: 'stripe-events';
    singularName: 'stripe-event';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    detalle: Schema.Attribute.Text;
    estado: Schema.Attribute.Enumeration<
      ['recibido', 'procesado', 'ignorado', 'fallido']
    > &
      Schema.Attribute.DefaultTo<'recibido'>;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::stripe-event.stripe-event'
    > &
      Schema.Attribute.Private;
    objetoId: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    tipo: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSugerenciaSugerencia extends Struct.CollectionTypeSchema {
  collectionName: 'sugerencias';
  info: {
    description: 'Mejora o falla que alguien del equipo reporta desde el asistente (bot\u00F3n "Sugerir mejora"). El autor es siempre el usuario del JWT.';
    displayName: 'Sugerencia';
    pluralName: 'sugerencias';
    singularName: 'sugerencia';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    estado: Schema.Attribute.Enumeration<['nueva', 'revisada', 'hecha']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'nueva'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::sugerencia.sugerencia'
    > &
      Schema.Attribute.Private;
    pagina: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    texto: Schema.Attribute.Text &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    tipo: Schema.Attribute.Enumeration<['idea', 'error', 'otro']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'idea'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiTareaTarea extends Struct.CollectionTypeSchema {
  collectionName: 'tareas';
  info: {
    description: 'Tarea de seguimiento (ligada a un caso o administrativa), con responsable, vencimiento, estado, tipo de trabajo y confidencialidad. opKey es \u00FAnico y hace idempotente el alta.';
    displayName: 'Tarea';
    pluralName: 'tareas';
    singularName: 'tarea';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    aceptacion: Schema.Attribute.Enumeration<
      ['aceptada', 'pendiente_aceptacion']
    > &
      Schema.Attribute.DefaultTo<'aceptada'>;
    autor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    avisoVencido: Schema.Attribute.Enumeration<
      ['recordatorio', 'compromiso', 'compromiso_vencido']
    >;
    bloqueadaDesde: Schema.Attribute.DateTime;
    borrador: Schema.Attribute.JSON;
    caso: Schema.Attribute.Relation<'manyToOne', 'api::case.case'>;
    completadaEn: Schema.Attribute.DateTime;
    confidencial: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    criterio: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    estado: Schema.Attribute.Enumeration<
      ['pendiente', 'en_curso', 'bloqueada', 'hecha', 'cancelada']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pendiente'>;
    estudio: Schema.Attribute.Relation<'manyToOne', 'api::estudio.estudio'>;
    evidencia: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    fechaCompromiso: Schema.Attribute.Date;
    iniciadaEn: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::tarea.tarea'> &
      Schema.Attribute.Private;
    minutosEstimados: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 480;
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<30>;
    motivo: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    objetivo: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    opKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    origen: Schema.Attribute.Enumeration<
      [
        'manual',
        'agente',
        'deteccion',
        'seguimiento_paciente',
        'estudio',
        'whatsapp',
        'escalamiento',
        'medico',
        'planeador',
        'compromiso',
      ]
    > &
      Schema.Attribute.DefaultTo<'manual'>;
    prioridad: Schema.Attribute.Enumeration<['normal', 'alta', 'urgente']> &
      Schema.Attribute.DefaultTo<'normal'>;
    proyecto: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    responsable: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    responsableAnterior: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    responsableSugerido: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    revisionMedico: Schema.Attribute.Enumeration<
      ['pendiente', 'aprobada', 'devuelta']
    >;
    tipoTrabajo: Schema.Attribute.Enumeration<
      [
        'seguimiento',
        'cotizacion',
        'estudio',
        'logistica_quirurgica',
        'agenda',
        'cita_especialidad',
        'farmacia',
        'comunidades',
        'facturacion',
        'pagos',
        'depositos',
        'conciliacion',
        'honorarios',
        'nomina',
        'contratos',
        'administracion',
        'administracion_apoyo',
        'control',
        'datos',
        'incidencia',
        'decision_clinica',
        'decision_direccion',
        'comercial',
        'regulatorio',
        'revision_estudio',
      ]
    > &
      Schema.Attribute.DefaultTo<'seguimiento'>;
    titulo: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    vencimiento: Schema.Attribute.Date;
  };
}

export interface ApiVentaPosVentaPos extends Struct.CollectionTypeSchema {
  collectionName: 'ventas_pos';
  info: {
    description: '';
    displayName: 'venta-pos';
    pluralName: 'ventas-pos';
    singularName: 'venta-pos';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    aumentoPorTipo: Schema.Attribute.Decimal;
    aumentoTarifa: Schema.Attribute.Decimal;
    autorizacionCosto: Schema.Attribute.JSON;
    cambio: Schema.Attribute.Decimal;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    devolucion_pos: Schema.Attribute.Relation<
      'oneToMany',
      'api::devolucion-pos.devolucion-pos'
    >;
    esMembresia: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    esPrecioPorTipo: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    esProveedor: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    estado: Schema.Attribute.Enumeration<['completada', 'cancelada']>;
    facturas: Schema.Attribute.Relation<'oneToMany', 'api::factura.factura'>;
    fecha: Schema.Attribute.DateTime;
    iva: Schema.Attribute.Decimal;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::venta-pos.venta-pos'
    > &
      Schema.Attribute.Private;
    managementFee: Schema.Attribute.Decimal;
    metodoPago: Schema.Attribute.Enumeration<
      ['efectivo', 'tarjeta', 'mixto', 'transfe']
    >;
    montoTarjeta: Schema.Attribute.Decimal;
    montoTransferencia: Schema.Attribute.Decimal;
    nota: Schema.Attribute.Text;
    operador: Schema.Attribute.String;
    pharmacies: Schema.Attribute.Relation<
      'oneToMany',
      'api::pharmacy.pharmacy'
    >;
    publishedAt: Schema.Attribute.DateTime;
    recargoTarjeta: Schema.Attribute.Decimal;
    recibido: Schema.Attribute.Decimal;
    recibidoUSD: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
    subtotal: Schema.Attribute.Decimal;
    tarifaNombre: Schema.Attribute.String;
    tipoCambioUsado: Schema.Attribute.Decimal;
    total: Schema.Attribute.Decimal;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    venta: Schema.Attribute.Component<'venta-item.venta-item', true>;
  };
}

export interface PluginContentReleasesRelease
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_releases';
  info: {
    displayName: 'Release';
    pluralName: 'releases';
    singularName: 'release';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    releasedAt: Schema.Attribute.DateTime;
    scheduledAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['ready', 'blocked', 'failed', 'done', 'empty']
    > &
      Schema.Attribute.Required;
    timezone: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginContentReleasesReleaseAction
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_release_actions';
  info: {
    displayName: 'Release Action';
    pluralName: 'release-actions';
    singularName: 'release-action';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentType: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    entryDocumentId: Schema.Attribute.String;
    isEntryValid: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    release: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::content-releases.release'
    >;
    type: Schema.Attribute.Enumeration<['publish', 'unpublish']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginI18NLocale extends Struct.CollectionTypeSchema {
  collectionName: 'i18n_locale';
  info: {
    collectionName: 'locales';
    description: '';
    displayName: 'Locale';
    pluralName: 'locales';
    singularName: 'locale';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String & Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::i18n.locale'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.SetMinMax<
        {
          max: 50;
          min: 1;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflow
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows';
  info: {
    description: '';
    displayName: 'Workflow';
    name: 'Workflow';
    pluralName: 'workflows';
    singularName: 'workflow';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentTypes: Schema.Attribute.JSON &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'[]'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    stageRequiredToPublish: Schema.Attribute.Relation<
      'oneToOne',
      'plugin::review-workflows.workflow-stage'
    >;
    stages: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflowStage
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows_stages';
  info: {
    description: '';
    displayName: 'Stages';
    name: 'Workflow Stage';
    pluralName: 'workflow-stages';
    singularName: 'workflow-stage';
  };
  options: {
    draftAndPublish: false;
    version: '1.1.0';
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    color: Schema.Attribute.String & Schema.Attribute.DefaultTo<'#4945FF'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    permissions: Schema.Attribute.Relation<'manyToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    workflow: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::review-workflows.workflow'
    >;
  };
}

export interface PluginUploadFile extends Struct.CollectionTypeSchema {
  collectionName: 'files';
  info: {
    description: '';
    displayName: 'File';
    pluralName: 'files';
    singularName: 'file';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    alternativeText: Schema.Attribute.Text;
    caption: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    ext: Schema.Attribute.String;
    focalPoint: Schema.Attribute.JSON;
    folder: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'> &
      Schema.Attribute.Private;
    folderPath: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    formats: Schema.Attribute.JSON;
    hash: Schema.Attribute.String & Schema.Attribute.Required;
    height: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.file'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String & Schema.Attribute.Required;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    previewUrl: Schema.Attribute.Text;
    provider: Schema.Attribute.String & Schema.Attribute.Required;
    provider_metadata: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    related: Schema.Attribute.Relation<'morphToMany'>;
    size: Schema.Attribute.Decimal & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    url: Schema.Attribute.Text & Schema.Attribute.Required;
    width: Schema.Attribute.Integer;
  };
}

export interface PluginUploadFolder extends Struct.CollectionTypeSchema {
  collectionName: 'upload_folders';
  info: {
    displayName: 'Folder';
    pluralName: 'folders';
    singularName: 'folder';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    children: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.folder'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    files: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.file'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.folder'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    parent: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'>;
    path: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    pathId: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsRole
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.role'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.String & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    >;
  };
}

export interface PluginUsersPermissionsUser
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'user';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    areasTrabajo: Schema.Attribute.JSON;
    asisteA: Schema.Attribute.Relation<'manyToOne', 'api::doctor.doctor'>;
    bio: Schema.Attribute.Text;
    blocked: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    bloqueFin: Schema.Attribute.String;
    bloqueInicio: Schema.Attribute.String;
    confirmationToken: Schema.Attribute.String & Schema.Attribute.Private;
    confirmed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    doctor: Schema.Attribute.Relation<'oneToOne', 'api::doctor.doctor'>;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    firstName: Schema.Attribute.String;
    horasJornada: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 24;
          min: 0;
        },
        number
      >;
    lastName: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    membershipActive: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    membershipManual: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    membreteMedico: Schema.Attribute.JSON & Schema.Attribute.Private;
    nivelEquipo: Schema.Attribute.Enumeration<
      ['operativo', 'control', 'tecnico', 'direccion_medica', 'direccion']
    >;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    primeraVezMedico: Schema.Attribute.JSON & Schema.Attribute.Private;
    provider: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    reviews: Schema.Attribute.Relation<'oneToMany', 'api::review.review'>;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    stripeCustomerId: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    stripeSubscriptionId: Schema.Attribute.String & Schema.Attribute.Private;
    subscriptionCancelAtPeriodEnd: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    subscriptionCurrentPeriodEnd: Schema.Attribute.DateTime;
    subscriptionStatus: Schema.Attribute.Enumeration<
      [
        'none',
        'incomplete',
        'trialing',
        'active',
        'past_due',
        'unpaid',
        'canceled',
        'paused',
      ]
    > &
      Schema.Attribute.DefaultTo<'none'>;
    subscriptionTier: Schema.Attribute.Enumeration<['personal', 'familiar']>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
    veConfidencial: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    verCostosPaquetes: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    vistaMedico: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    whatsapp: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
  };
}

declare module '@strapi/strapi' {
  export module Public {
    export interface ContentTypeSchemas {
      'admin::api-token': AdminApiToken;
      'admin::api-token-permission': AdminApiTokenPermission;
      'admin::permission': AdminPermission;
      'admin::role': AdminRole;
      'admin::session': AdminSession;
      'admin::transfer-token': AdminTransferToken;
      'admin::transfer-token-permission': AdminTransferTokenPermission;
      'admin::user': AdminUser;
      'api::about-page.about-page': ApiAboutPageAboutPage;
      'api::actividad.actividad': ApiActividadActividad;
      'api::agenda-cita.agenda-cita': ApiAgendaCitaAgendaCita;
      'api::agenda-medico.agenda-medico': ApiAgendaMedicoAgendaMedico;
      'api::aprendizaje.aprendizaje': ApiAprendizajeAprendizaje;
      'api::caja-pos.caja-pos': ApiCajaPosCajaPos;
      'api::case.case': ApiCaseCase;
      'api::catalogo-cirugia.catalogo-cirugia': ApiCatalogoCirugiaCatalogoCirugia;
      'api::category.category': ApiCategoryCategory;
      'api::cita.cita': ApiCitaCita;
      'api::clinic.clinic': ApiClinicClinic;
      'api::compra-pos.compra-pos': ApiCompraPosCompraPos;
      'api::consulta.consulta': ApiConsultaConsulta;
      'api::conteo.conteo': ApiConteoConteo;
      'api::contexto-empresa.contexto-empresa': ApiContextoEmpresaContextoEmpresa;
      'api::cuenta-medico.lugar-medico': ApiCuentaMedicoLugarMedico;
      'api::cuenta-medico.movimiento-medico': ApiCuentaMedicoMovimientoMedico;
      'api::devolucion-pos.devolucion-pos': ApiDevolucionPosDevolucionPos;
      'api::doctor.doctor': ApiDoctorDoctor;
      'api::entrega.entrega': ApiEntregaEntrega;
      'api::estudio.estudio': ApiEstudioEstudio;
      'api::factura.factura': ApiFacturaFactura;
      'api::faq-group.faq-group': ApiFaqGroupFaqGroup;
      'api::home-page.home-page': ApiHomePageHomePage;
      'api::hospital.hospital': ApiHospitalHospital;
      'api::indicacion.indicacion': ApiIndicacionIndicacion;
      'api::inventory-lot.inventory-lot': ApiInventoryLotInventoryLot;
      'api::laboratorio.laboratorio': ApiLaboratorioLaboratorio;
      'api::medical-service.medical-service': ApiMedicalServiceMedicalService;
      'api::membership-page.membership-page': ApiMembershipPageMembershipPage;
      'api::membership.membership': ApiMembershipMembership;
      'api::navbar-section.navbar-section': ApiNavbarSectionNavbarSection;
      'api::operacion.ajuste-operacion': ApiOperacionAjusteOperacion;
      'api::order.order': ApiOrderOrder;
      'api::page.page': ApiPagePage;
      'api::paquete-cirugia.paquete-cirugia': ApiPaqueteCirugiaPaqueteCirugia;
      'api::pharmacy-stock.pharmacy-stock': ApiPharmacyStockPharmacyStock;
      'api::pharmacy.pharmacy': ApiPharmacyPharmacy;
      'api::practica.practica': ApiPracticaPractica;
      'api::principio-activo.principio-activo': ApiPrincipioActivoPrincipioActivo;
      'api::procedimiento.procedimiento': ApiProcedimientoProcedimiento;
      'api::product.product': ApiProductProduct;
      'api::proveedor.proveedor': ApiProveedorProveedor;
      'api::review.review': ApiReviewReview;
      'api::schedules-page.schedules-page': ApiSchedulesPageSchedulesPage;
      'api::service-rate.service-rate': ApiServiceRateServiceRate;
      'api::service.service': ApiServiceService;
      'api::site-config.site-config': ApiSiteConfigSiteConfig;
      'api::stock-operation.stock-operation': ApiStockOperationStockOperation;
      'api::stock-transfer.stock-transfer': ApiStockTransferStockTransfer;
      'api::stripe-event.stripe-event': ApiStripeEventStripeEvent;
      'api::sugerencia.sugerencia': ApiSugerenciaSugerencia;
      'api::tarea.tarea': ApiTareaTarea;
      'api::venta-pos.venta-pos': ApiVentaPosVentaPos;
      'plugin::content-releases.release': PluginContentReleasesRelease;
      'plugin::content-releases.release-action': PluginContentReleasesReleaseAction;
      'plugin::i18n.locale': PluginI18NLocale;
      'plugin::review-workflows.workflow': PluginReviewWorkflowsWorkflow;
      'plugin::review-workflows.workflow-stage': PluginReviewWorkflowsWorkflowStage;
      'plugin::upload.file': PluginUploadFile;
      'plugin::upload.folder': PluginUploadFolder;
      'plugin::users-permissions.permission': PluginUsersPermissionsPermission;
      'plugin::users-permissions.role': PluginUsersPermissionsRole;
      'plugin::users-permissions.user': PluginUsersPermissionsUser;
    }
  }
}
