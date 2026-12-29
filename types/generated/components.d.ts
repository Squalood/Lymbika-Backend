import type { Schema, Struct } from '@strapi/strapi';

export interface AgendaBloqueHorario extends Struct.ComponentSchema {
  collectionName: 'components_agenda_bloque_horarios';
  info: {
    description: 'Bloque de consulta de un d\u00EDa de la semana (p. ej. martes de 15:00 a 20:00). Un d\u00EDa con dos turnos lleva dos bloques.';
    displayName: 'bloque-horario';
    icon: 'clock';
  };
  attributes: {
    dia: Schema.Attribute.Enumeration<
      ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
    > &
      Schema.Attribute.Required;
    fin: Schema.Attribute.Time & Schema.Attribute.Required;
    inicio: Schema.Attribute.Time & Schema.Attribute.Required;
  };
}

export interface AgendaBloqueo extends Struct.ComponentSchema {
  collectionName: 'components_agenda_bloqueos';
  info: {
    description: 'Rango en que el m\u00E9dico no recibe citas en l\u00EDnea: vacaciones, un d\u00EDa sin consulta o una hora que ya ocup\u00F3 por fuera.';
    displayName: 'bloqueo';
    icon: 'lock';
  };
  attributes: {
    fin: Schema.Attribute.DateTime & Schema.Attribute.Required;
    inicio: Schema.Attribute.DateTime & Schema.Attribute.Required;
    motivo: Schema.Attribute.String;
  };
}

export interface BadgeBadge extends Struct.ComponentSchema {
  collectionName: 'components_badge_badges';
  info: {
    displayName: 'badge';
    icon: 'priceTag';
  };
  attributes: {
    boldText: Schema.Attribute.String;
    tag: Schema.Attribute.String;
    text: Schema.Attribute.String;
  };
}

export interface ButtonButton extends Struct.ComponentSchema {
  collectionName: 'components_button_buttons';
  info: {
    description: '';
    displayName: 'button';
    icon: 'book';
  };
  attributes: {
    icon: Schema.Attribute.Enumeration<['MoveRight', 'PhoneCall']>;
    label: Schema.Attribute.String;
    link: Schema.Attribute.String;
    linkF: Schema.Attribute.String;
    linkP: Schema.Attribute.String;
    variant: Schema.Attribute.Enumeration<['default', 'outline']>;
  };
}

export interface CaseFollowUpTask extends Struct.ComponentSchema {
  collectionName: 'components_case_follow_up_tasks';
  info: {
    description: 'Tarea de seguimiento visible para el paciente';
    displayName: 'follow-up-task';
    icon: 'check';
  };
  attributes: {
    done: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    title: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface ClinicUrgencia extends Struct.ComponentSchema {
  collectionName: 'components_clinic_urgencias';
  info: {
    description: 'Banda de urgencias de la ficha de cl\u00EDnica (dise\u00F1o nuevo)';
    displayName: 'urgencia';
    icon: 'alert';
  };
  attributes: {
    etiqueta: Schema.Attribute.String;
    imagen: Schema.Attribute.Media<'images'>;
    mensajeWhatsapp: Schema.Attribute.String;
    nota: Schema.Attribute.String;
    pieImagen: Schema.Attribute.String;
    texto: Schema.Attribute.Text;
    titulo: Schema.Attribute.String;
  };
}

export interface CompraItemCompraItem extends Struct.ComponentSchema {
  collectionName: 'components_compra_item_compra_items';
  info: {
    displayName: 'compra-item';
    icon: 'arrowDown';
  };
  attributes: {
    costoUnitario: Schema.Attribute.Decimal;
    fechaCaducidad: Schema.Attribute.Date;
    iva: Schema.Attribute.Enumeration<['iva8', 'iva16', 'exento']> &
      Schema.Attribute.DefaultTo<'exento'>;
    motivoPrecioBajoCosto: Schema.Attribute.Text;
    numeroLote: Schema.Attribute.String;
    product: Schema.Attribute.Relation<'oneToOne', 'api::product.product'>;
    productName: Schema.Attribute.String;
    quantity: Schema.Attribute.Integer;
    totalLine: Schema.Attribute.Decimal;
  };
}

export interface ContactContact extends Struct.ComponentSchema {
  collectionName: 'components_contact_contacts';
  info: {
    description: '';
    displayName: 'Contact';
    icon: 'phone';
  };
  attributes: {
    contactLocation: Schema.Attribute.Text;
    contactPhone: Schema.Attribute.String;
    contactScheduleLink: Schema.Attribute.String;
    contactWhatsappLink: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    direccionText: Schema.Attribute.Text;
    image: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    timeText: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface DoctorCasoLanding extends Struct.ComponentSchema {
  collectionName: 'components_doctor_caso_landings';
  info: {
    description: 'Caso de paciente en la landing del m\u00E9dico ("Me sali\u00F3 la creatinina alta"): qu\u00E9 ofrece, qu\u00E9 incluye y a d\u00F3nde llevan los botones.';
    displayName: 'caso-landing';
    icon: 'user';
  };
  attributes: {
    boton: Schema.Attribute.String;
    botonSecundario: Schema.Attribute.String;
    chip: Schema.Attribute.String & Schema.Attribute.Required;
    destino: Schema.Attribute.Enumeration<
      ['agenda', 'mensajes', 'creatinina', 'cateter']
    > &
      Schema.Attribute.DefaultTo<'agenda'>;
    destinoSecundario: Schema.Attribute.Enumeration<
      ['agenda', 'mensajes', 'creatinina', 'cateter', 'estudios']
    >;
    frase: Schema.Attribute.Text;
    incluye: Schema.Attribute.Component<'plus.plus', true>;
    motivo: Schema.Attribute.Text;
    nota: Schema.Attribute.String;
    oferta: Schema.Attribute.String;
    precioTexto: Schema.Attribute.String;
    titulo: Schema.Attribute.String;
  };
}

export interface DoctorDoctor extends Struct.ComponentSchema {
  collectionName: 'components_doctor_doctors';
  info: {
    description: '';
    displayName: 'doctor';
    icon: 'briefcase';
  };
  attributes: {
    description: Schema.Attribute.Text;
    image: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    mapsEmbedUrl: Schema.Attribute.Text;
    name: Schema.Attribute.String;
    points: Schema.Attribute.Blocks;
  };
}

export interface DoctorHistoria extends Struct.ComponentSchema {
  collectionName: 'components_doctor_historias';
  info: {
    description: 'Historia de la landing del m\u00E9dico (c\u00EDrculo con miniatura que se abre en cuadros).';
    displayName: 'historia';
    icon: 'play';
  };
  attributes: {
    agregarResenas: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    boton: Schema.Attribute.String;
    caso: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    cuadros: Schema.Attribute.Component<'doctor.historia-cuadro', true>;
    miniatura: Schema.Attribute.Media<'images'>;
    titulo: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface DoctorHistoriaCuadro extends Struct.ComponentSchema {
  collectionName: 'components_doctor_historia_cuadros';
  info: {
    description: 'Cuadro de una historia: imagen o video con texto encima, o solo texto.';
    displayName: 'historia-cuadro';
    icon: 'picture';
  };
  attributes: {
    archivo: Schema.Attribute.Media<'images' | 'videos'>;
    texto: Schema.Attribute.Text;
  };
}

export interface DoctorLanding extends Struct.ComponentSchema {
  collectionName: 'components_doctor_landings';
  info: {
    description: 'Datos propios de la landing del m\u00E9dico (p. ej. drakareniracheta.com): consultorio, calificaci\u00F3n de Google y aviso de urgencias. Lo general de Lymbika (COFEPRIS, aviso de privacidad) vive en site-config.';
    displayName: 'landing';
    icon: 'layout';
  };
  attributes: {
    beneficios: Schema.Attribute.Component<'feature.features', true>;
    beneficiosPortada: Schema.Attribute.Component<'plus.plus', true>;
    consultorio: Schema.Attribute.String;
    credenciales: Schema.Attribute.Component<'plus.plus', true>;
    especialidad: Schema.Attribute.String;
    etiqueta: Schema.Attribute.String;
    googleCalificacion: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 5;
          min: 0;
        },
        number
      >;
    googleOpiniones: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    googleResenasUrl: Schema.Attribute.String;
    hospital: Schema.Attribute.Relation<'oneToOne', 'api::hospital.hospital'>;
    mapsUrl: Schema.Attribute.String;
    nombreCorto: Schema.Attribute.String;
    resenaDestacada: Schema.Attribute.Text;
    textoUrgencias: Schema.Attribute.Text;
  };
}

export interface FacturaItemItems extends Struct.ComponentSchema {
  collectionName: 'components_factura_item_items';
  info: {
    displayName: 'items';
    icon: 'envelop';
  };
  attributes: {
    cantidad: Schema.Attribute.Decimal;
    descripcion: Schema.Attribute.Text & Schema.Attribute.Required;
    fechaPago: Schema.Attribute.Date;
    impuesto: Schema.Attribute.Enumeration<['iva16', 'iva8', 'exento']> &
      Schema.Attribute.Required;
    pagado: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    precioUnitario: Schema.Attribute.Decimal;
    product: Schema.Attribute.Relation<'oneToOne', 'api::product.product'>;
  };
}

export interface FeatureFeatures extends Struct.ComponentSchema {
  collectionName: 'components_feature_features';
  info: {
    description: '';
    displayName: 'features';
    icon: 'bulletList';
  };
  attributes: {
    description: Schema.Attribute.Text;
    icon: Schema.Attribute.Enumeration<
      [
        'Stethoscope',
        'Activity',
        'Heart',
        'HeartPulse,',
        'Brain',
        'ScanHeart',
        'Hospital',
        'Ribbon',
        'Venus',
        'Baby',
        'Sparkles',
        'Shell',
        'ClipboardPlus',
        'Syringe',
        'Dumbbell',
        'BriefcaseMedical',
        'Ambulance',
        'Bandage',
        'Pill',
        'Percent',
        'CalendarPlus',
        'UserRoundPlus',
        'Waypoints',
        'Presentation',
        'ChartNoAxesCombined',
        'Handshake',
        'Globe',
        'HeartHandshake',
        'Home',
        'Leaf',
        'ShieldCheck',
        'UserCheck',
        'PillBottle',
        'ClipboardCheck',
      ]
    >;
    title: Schema.Attribute.String;
  };
}

export interface GalleryGallery extends Struct.ComponentSchema {
  collectionName: 'components_gallery_galleries';
  info: {
    displayName: 'gallery';
    icon: 'landscape';
  };
  attributes: {
    images: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios',
      true
    >;
    title: Schema.Attribute.String;
  };
}

export interface HeroHero extends Struct.ComponentSchema {
  collectionName: 'components_hero_heroes';
  info: {
    displayName: 'hero';
    icon: 'picture';
  };
  attributes: {
    buttonText: Schema.Attribute.String;
    buttonUrl: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    image: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    searchButtonText: Schema.Attribute.String;
    searchPlaceholder: Schema.Attribute.String;
    searchSuggestions: Schema.Attribute.JSON;
    title: Schema.Attribute.String;
  };
}

export interface HeroHeroAlt extends Struct.ComponentSchema {
  collectionName: 'components_hero_hero_alts';
  info: {
    displayName: 'heroAlt';
    icon: 'alien';
  };
  attributes: {
    eyebrow: Schema.Attribute.String;
    hero_image: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios'
    >;
    hero_video: Schema.Attribute.Media<
      'images' | 'files' | 'videos' | 'audios'
    >;
    price_display: Schema.Attribute.Text;
    subtitle: Schema.Attribute.Text;
    trust_pills: Schema.Attribute.Component<'item.pill', true>;
  };
}

export interface HomeAlyusFeature extends Struct.ComponentSchema {
  collectionName: 'components_home_alyus_features';
  info: {
    displayName: 'alyus-feature';
    icon: 'bulletList';
  };
  attributes: {
    description: Schema.Attribute.Text;
    icon: Schema.Attribute.Enumeration<
      [
        'Zap',
        'Shield',
        'Brain',
        'Heart',
        'Clock',
        'Star',
        'Globe',
        'Phone',
        'Lock',
        'Activity',
        'Stethoscope',
        'Users',
        'Bot',
        'Sparkles',
        'Check',
        'Cpu',
        'Smile',
        'Medal',
        'Leaf',
        'FlaskConical',
        'MonitorSmartphone',
        'MessageSquare',
        'Calendar',
        'CreditCard',
        'Video',
      ]
    >;
    title: Schema.Attribute.String;
  };
}

export interface HomeAlyusSection extends Struct.ComponentSchema {
  collectionName: 'components_home_alyus_sections';
  info: {
    displayName: 'alyus-section';
    icon: 'command';
  };
  attributes: {
    badge: Schema.Attribute.String;
    chatFooter: Schema.Attribute.String;
    ctaHref: Schema.Attribute.String;
    ctaText: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    features: Schema.Attribute.Component<'home.alyus-feature', true>;
    label: Schema.Attribute.String;
    messages: Schema.Attribute.Component<'home.chat-message', true>;
    title: Schema.Attribute.String;
  };
}

export interface HomeAreDoctorsSection extends Struct.ComponentSchema {
  collectionName: 'components_home_are_doctors_sections';
  info: {
    displayName: 'are-doctors-section';
    icon: 'doctor';
  };
  attributes: {
    badge: Schema.Attribute.String;
    ctaHref: Schema.Attribute.String;
    ctaText: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    perks: Schema.Attribute.Component<'item.pill', true>;
    testimonial: Schema.Attribute.Component<'testimonial.testimonials', false>;
    title: Schema.Attribute.String;
  };
}

export interface HomeBannerItem extends Struct.ComponentSchema {
  collectionName: 'components_home_banner_items';
  info: {
    displayName: 'banner-item';
    icon: 'hashtag';
  };
  attributes: {
    icon: Schema.Attribute.Enumeration<
      [
        'BadgeCheck',
        'ShoppingBag',
        'Clock',
        'GraduationCap',
        'Shield',
        'CreditCard',
        'Stethoscope',
        'Hospital',
        'MessageCircleHeart',
        'BookUser',
        'ShieldCheck',
        'Plane',
      ]
    >;
    text: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface HomeCarouselServices extends Struct.ComponentSchema {
  collectionName: 'components_home_carousel_services';
  info: {
    displayName: 'carousel-services';
    icon: 'stack';
  };
  attributes: {
    allLabel: Schema.Attribute.String;
    ctaLabel: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    emptyLabel: Schema.Attribute.String;
    hideDetailsLabel: Schema.Attribute.String;
    priceLabel: Schema.Attribute.String;
    showDetailsLabel: Schema.Attribute.String;
    subTitle: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface HomeChatMessage extends Struct.ComponentSchema {
  collectionName: 'components_home_chat_messages';
  info: {
    displayName: 'chat-message';
    icon: 'discuss';
  };
  attributes: {
    from: Schema.Attribute.Enumeration<['ai', 'user']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ai'>;
    text: Schema.Attribute.Text & Schema.Attribute.Required;
  };
}

export interface HomeChooseCategory extends Struct.ComponentSchema {
  collectionName: 'components_home_choose_categories';
  info: {
    displayName: 'choose-category';
    icon: 'apps';
  };
  attributes: {
    title: Schema.Attribute.String;
  };
}

export interface HomeClinics extends Struct.ComponentSchema {
  collectionName: 'components_home_clinics';
  info: {
    displayName: 'clinics';
    icon: 'manyToMany';
  };
  attributes: {
    title: Schema.Attribute.String;
  };
}

export interface HomeHospitalSection extends Struct.ComponentSchema {
  collectionName: 'components_home_hospital_sections';
  info: {
    displayName: 'hospital-section';
    icon: 'house';
  };
  attributes: {
    title: Schema.Attribute.String;
  };
}

export interface HomePromoCarousel extends Struct.ComponentSchema {
  collectionName: 'components_home_promo_carousels';
  info: {
    displayName: 'promo-carousel';
    icon: 'crown';
  };
  attributes: {
    aspectRatio: Schema.Attribute.Enumeration<['square', 'video', 'portrait']> &
      Schema.Attribute.DefaultTo<'video'>;
    promos: Schema.Attribute.Component<'promo.promo', true>;
  };
}

export interface HomeSurgeryFaq extends Struct.ComponentSchema {
  collectionName: 'components_home_surgery_faqs';
  info: {
    displayName: 'surgery-faq';
    icon: 'quote';
  };
  attributes: {
    faq_group: Schema.Attribute.Relation<
      'oneToOne',
      'api::faq-group.faq-group'
    >;
    title: Schema.Attribute.String;
  };
}

export interface HomeTextBanner extends Struct.ComponentSchema {
  collectionName: 'components_home_text_banners';
  info: {
    displayName: 'text-banner';
    icon: 'layer';
  };
  attributes: {
    item: Schema.Attribute.Component<'home.banner-item', true>;
  };
}

export interface HomeTuristSection extends Struct.ComponentSchema {
  collectionName: 'components_home_turist_sections';
  info: {
    displayName: 'turist-section';
    icon: 'envelop';
  };
  attributes: {
    ctaHref: Schema.Attribute.String;
    ctaText: Schema.Attribute.String;
    description: Schema.Attribute.Text;
    label: Schema.Attribute.String;
    testimonial: Schema.Attribute.Component<'testimonial.testimonials', false>;
    title: Schema.Attribute.String;
    videoId: Schema.Attribute.String;
    videoLabel: Schema.Attribute.String;
  };
}

export interface HomeVideosSection extends Struct.ComponentSchema {
  collectionName: 'components_home_videos_sections';
  info: {
    displayName: 'videos-section';
    icon: 'play';
  };
  attributes: {
    title: Schema.Attribute.String;
    videos: Schema.Attribute.Component<'video-id.youtube-video', true>;
  };
}

export interface ItemFaqItem extends Struct.ComponentSchema {
  collectionName: 'components_item_faq_items';
  info: {
    displayName: 'faq-item';
    icon: 'bulletList';
  };
  attributes: {
    answer: Schema.Attribute.Text;
    question: Schema.Attribute.String;
  };
}

export interface ItemPaso extends Struct.ComponentSchema {
  collectionName: 'components_item_pasos';
  info: {
    description: 'Paso de "C\u00F3mo funciona"';
    displayName: 'paso';
    icon: 'arrowRight';
  };
  attributes: {
    descripcion: Schema.Attribute.Text;
    titulo: Schema.Attribute.String;
  };
}

export interface ItemPill extends Struct.ComponentSchema {
  collectionName: 'components_item_pills';
  info: {
    displayName: 'pill';
    icon: 'quote';
  };
  attributes: {
    text: Schema.Attribute.String;
  };
}

export interface ItemValues extends Struct.ComponentSchema {
  collectionName: 'components_item_values';
  info: {
    displayName: 'values';
    icon: 'apps';
  };
  attributes: {
    label: Schema.Attribute.String;
    number: Schema.Attribute.String;
  };
}

export interface LandingTextsLandingTextsMedicalService
  extends Struct.ComponentSchema {
  collectionName: 'components_landing_texts_landing_texts_medical_services';
  info: {
    displayName: 'landing.texts.Medical-Service';
    icon: 'bulletList';
  };
  attributes: {
    benefits_label: Schema.Attribute.String;
    benefits_title: Schema.Attribute.String;
    cta_button: Schema.Attribute.String;
    cta_subtitle: Schema.Attribute.Text;
    cta_title: Schema.Attribute.String;
    doctors_label: Schema.Attribute.String;
    doctors_label_plural: Schema.Attribute.String;
    doctors_profile_button: Schema.Attribute.String;
    doctors_title: Schema.Attribute.String;
    doctors_title_plural: Schema.Attribute.String;
    faq_header_subtitle: Schema.Attribute.String;
    faq_header_title: Schema.Attribute.String;
    faq_label: Schema.Attribute.String;
    gallery_label: Schema.Attribute.String;
    gallery_title: Schema.Attribute.String;
    hero_price_label: Schema.Attribute.String;
    hero_primary_button: Schema.Attribute.String;
    hero_secondary_button: Schema.Attribute.String;
    package_cta_button: Schema.Attribute.String;
    package_label_section: Schema.Attribute.String;
    package_title: Schema.Attribute.String;
    video_label: Schema.Attribute.String;
  };
}

export interface LandingTextsMembershipTexts extends Struct.ComponentSchema {
  collectionName: 'components_landing_texts_membership_texts';
  info: {
    displayName: 'membership-texts';
    icon: 'bulletList';
  };
  attributes: {
    featured_label: Schema.Attribute.String;
    price_period: Schema.Attribute.String;
    toggle_family: Schema.Attribute.String;
    toggle_personal: Schema.Attribute.String;
  };
}

export interface ModalSteps extends Struct.ComponentSchema {
  collectionName: 'components_modal_steps';
  info: {
    displayName: 'steps';
    icon: 'plus';
  };
  attributes: {
    description: Schema.Attribute.Text;
    icon: Schema.Attribute.Enumeration<['Mail', 'Phone', 'Rocket']>;
    title: Schema.Attribute.String;
  };
}

export interface ModalTrustModal extends Struct.ComponentSchema {
  collectionName: 'components_modal_trust_modals';
  info: {
    displayName: 'TrustModal';
    icon: 'handHeart';
  };
  attributes: {
    ctaLabel: Schema.Attribute.String;
    subtitle: Schema.Attribute.String;
    title: Schema.Attribute.String;
    TrustStep: Schema.Attribute.Component<'modal.steps', true>;
  };
}

export interface PharmacyMarca extends Struct.ComponentSchema {
  collectionName: 'components_pharmacy_marcas';
  info: {
    description: 'Apariencia del POS en esta farmacia. Sin capturar = la de Lymbika. colorPrincipal en hexadecimal (#1E88E5); logo = pantalla (navbar); logoTicket = tickets y corte de caja (blanco y negro, para la impresora t\u00E9rmica).';
    displayName: 'marca';
    icon: 'brush';
  };
  attributes: {
    colorPrincipal: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    logo: Schema.Attribute.Media<'images'>;
    logoTicket: Schema.Attribute.Media<'images'>;
  };
}

export interface PharmacyPosConfig extends Struct.ComponentSchema {
  collectionName: 'components_pharmacy_pos_configs';
  info: {
    description: 'Qu\u00E9 tarifas y formas de pago ofrece el POS en esta farmacia. Sin capturar = todo encendido, salvo Precio por tipo: aumentoPatente y aumentoGenerico (% sobre priceMember) solo ofrecen la tarifa si los dos est\u00E1n capturados. ivaFronterizo (s\u00ED por defecto): con no, el POS cobra al 16 % lo que tendr\u00EDa IVA 8 % (productos y consultas); el cat\u00E1logo no cambia.';
    displayName: 'pos-config';
    icon: 'cog';
  };
  attributes: {
    aumentoGenerico: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    aumentoPatente: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    ivaFronterizo: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    pagoTarjeta: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    pagoTransferencia: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
    pagoUSD: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    precioMiembro: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    precioProveedor: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
  };
}

export interface PharmacyTarifa extends Struct.ComponentSchema {
  collectionName: 'components_pharmacy_tarifas';
  info: {
    description: 'Tarifa extra del POS en esta farmacia: precioBase + el % de la regla que le aplica a cada producto. Lo que no cae en ninguna regla, sin precio base o las consultas van a precio de mostrador. Una tarifa por carrito; activaPorDefecto = el carrito arranca con ella (si hay varias, la primera).';
    displayName: 'tarifa';
    icon: 'priceTag';
  };
  attributes: {
    activaPorDefecto: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    mostrarEnTicket: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    mostrarPorcentaje: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
    nombre: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    precioBase: Schema.Attribute.Enumeration<['priceMember', 'price']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'priceMember'>;
    recargoTarjeta: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    reglas: Schema.Attribute.Component<'pharmacy.tarifa-regla', true>;
  };
}

export interface PharmacyTarifaRegla extends Struct.ComponentSchema {
  collectionName: 'components_pharmacy_tarifa_reglas';
  info: {
    description: 'A qu\u00E9 productos sube la tarifa y cu\u00E1nto. grupo patente/generico usa drug_type; categoria usa la categor\u00EDa elegida. Si un producto cae en dos reglas, gana la de categor\u00EDa.';
    displayName: 'tarifa-regla';
    icon: 'filter';
  };
  attributes: {
    categoria: Schema.Attribute.Relation<'oneToOne', 'api::category.category'>;
    grupo: Schema.Attribute.Enumeration<['patente', 'generico', 'categoria']> &
      Schema.Attribute.Required;
    porcentaje: Schema.Attribute.Decimal &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
  };
}

export interface PlusPlus extends Struct.ComponentSchema {
  collectionName: 'components_plus_pluses';
  info: {
    description: '';
    displayName: 'plus';
    icon: 'check';
  };
  attributes: {
    text: Schema.Attribute.String;
  };
}

export interface PricingPlan extends Struct.ComponentSchema {
  collectionName: 'components_pricing_plans';
  info: {
    displayName: 'plan';
    icon: 'store';
  };
  attributes: {
    description: Schema.Attribute.Text;
    link: Schema.Attribute.String;
    name: Schema.Attribute.String;
    plus: Schema.Attribute.Component<'plus.plus', true>;
    price: Schema.Attribute.Decimal;
    prominent: Schema.Attribute.Boolean;
  };
}

export interface ProductoComposicion extends Struct.ComponentSchema {
  collectionName: 'components_producto_composicions';
  info: {
    description: 'Un principio activo del producto con su concentraci\u00F3n';
    displayName: 'composicion';
    icon: 'puzzle';
  };
  attributes: {
    cantidad: Schema.Attribute.Decimal;
    porCantidad: Schema.Attribute.Decimal;
    porUnidad: Schema.Attribute.Enumeration<['ml', 'g', 'dosis', 'gota']>;
    principioActivo: Schema.Attribute.Relation<
      'oneToOne',
      'api::principio-activo.principio-activo'
    >;
    unidad: Schema.Attribute.Enumeration<
      ['mg', 'g', 'mcg', 'UI', 'mEq', 'UFC', 'ml', 'porcentaje']
    >;
  };
}

export interface PromoPromo extends Struct.ComponentSchema {
  collectionName: 'components_promo_promos';
  info: {
    description: '';
    displayName: 'promo';
    icon: 'crown';
  };
  attributes: {
    image: Schema.Attribute.Media<'images' | 'files' | 'videos' | 'audios'>;
    link: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface TestimonialTestimonials extends Struct.ComponentSchema {
  collectionName: 'components_testimonial_testimonials';
  info: {
    displayName: 'testimonials';
    icon: 'emotionHappy';
  };
  attributes: {
    name: Schema.Attribute.String;
    rating: Schema.Attribute.Decimal;
    role: Schema.Attribute.String;
    text: Schema.Attribute.Text;
  };
}

export interface VentaItemVentaItem extends Struct.ComponentSchema {
  collectionName: 'components_venta_item_venta_items';
  info: {
    displayName: 'venta-item';
    icon: 'shoppingCart';
  };
  attributes: {
    alertaCosto: Schema.Attribute.Enumeration<
      [
        'bajo-costo-autorizado',
        'bajo-costo-sin-autorizar',
        'sin-costo',
        'costo-dudoso',
      ]
    >;
    dispensedLots: Schema.Attribute.JSON;
    expirationDate: Schema.Attribute.Date;
    lotDocumentId: Schema.Attribute.String;
    lotNumber: Schema.Attribute.String;
    precioLista: Schema.Attribute.Decimal;
    precioManual: Schema.Attribute.Boolean;
    product: Schema.Attribute.Relation<'oneToOne', 'api::product.product'>;
    productName: Schema.Attribute.String;
    quantity: Schema.Attribute.Integer;
    service_rate: Schema.Attribute.Relation<
      'oneToOne',
      'api::service-rate.service-rate'
    >;
    tax: Schema.Attribute.String;
    totalLine: Schema.Attribute.Decimal;
    type: Schema.Attribute.Enumeration<['product', 'service']>;
    unitCost: Schema.Attribute.Decimal;
    unitPrice: Schema.Attribute.Decimal;
  };
}

export interface VideoIdYoutubeVideo extends Struct.ComponentSchema {
  collectionName: 'components_video_id_youtube_videos';
  info: {
    description: '';
    displayName: 'youtube-video';
    icon: 'play';
  };
  attributes: {
    title: Schema.Attribute.String;
    videoID: Schema.Attribute.String;
  };
}

declare module '@strapi/strapi' {
  export module Public {
    export interface ComponentSchemas {
      'agenda.bloque-horario': AgendaBloqueHorario;
      'agenda.bloqueo': AgendaBloqueo;
      'badge.badge': BadgeBadge;
      'button.button': ButtonButton;
      'case.follow-up-task': CaseFollowUpTask;
      'clinic.urgencia': ClinicUrgencia;
      'compra-item.compra-item': CompraItemCompraItem;
      'contact.contact': ContactContact;
      'doctor.caso-landing': DoctorCasoLanding;
      'doctor.doctor': DoctorDoctor;
      'doctor.historia': DoctorHistoria;
      'doctor.historia-cuadro': DoctorHistoriaCuadro;
      'doctor.landing': DoctorLanding;
      'factura-item.items': FacturaItemItems;
      'feature.features': FeatureFeatures;
      'gallery.gallery': GalleryGallery;
      'hero.hero': HeroHero;
      'hero.hero-alt': HeroHeroAlt;
      'home.alyus-feature': HomeAlyusFeature;
      'home.alyus-section': HomeAlyusSection;
      'home.are-doctors-section': HomeAreDoctorsSection;
      'home.banner-item': HomeBannerItem;
      'home.carousel-services': HomeCarouselServices;
      'home.chat-message': HomeChatMessage;
      'home.choose-category': HomeChooseCategory;
      'home.clinics': HomeClinics;
      'home.hospital-section': HomeHospitalSection;
      'home.promo-carousel': HomePromoCarousel;
      'home.surgery-faq': HomeSurgeryFaq;
      'home.text-banner': HomeTextBanner;
      'home.turist-section': HomeTuristSection;
      'home.videos-section': HomeVideosSection;
      'item.faq-item': ItemFaqItem;
      'item.paso': ItemPaso;
      'item.pill': ItemPill;
      'item.values': ItemValues;
      'landing-texts.landing-texts-medical-service': LandingTextsLandingTextsMedicalService;
      'landing-texts.membership-texts': LandingTextsMembershipTexts;
      'modal.steps': ModalSteps;
      'modal.trust-modal': ModalTrustModal;
      'pharmacy.marca': PharmacyMarca;
      'pharmacy.pos-config': PharmacyPosConfig;
      'pharmacy.tarifa': PharmacyTarifa;
      'pharmacy.tarifa-regla': PharmacyTarifaRegla;
      'plus.plus': PlusPlus;
      'pricing.plan': PricingPlan;
      'producto.composicion': ProductoComposicion;
      'promo.promo': PromoPromo;
      'testimonial.testimonials': TestimonialTestimonials;
      'venta-item.venta-item': VentaItemVentaItem;
      'video-id.youtube-video': VideoIdYoutubeVideo;
    }
  }
}
