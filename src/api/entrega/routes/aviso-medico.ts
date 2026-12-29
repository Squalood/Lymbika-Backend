/**
 * Avisos del agente proactivo del médico. Sin core router: cada médico solo ve y responde los
 * suyos (destinatario = JWT). Mismos permisos que la consulta del doctor: `case.find` para leer y
 * `case.update` para responder; el controller decide el resto y el interruptor por médico.
 */
const leer = { auth: { scope: ["api::case.case.find"] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ["api::case.case.update"] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: "GET", path: "/avisos-medico", handler: "aviso-medico.listar", config: leer },
    // Solo pruebas locales: corre la tarea programada (404 fuera de AGENTE_PROACTIVO_PRUEBAS=true).
    { method: "POST", path: "/avisos-medico/programado", handler: "aviso-medico.programado", config: escribir },
    { method: "POST", path: "/avisos-medico/:id/responder", handler: "aviso-medico.responder", config: escribir },
    { method: "POST", path: "/avisos-medico/:id/revisado", handler: "aviso-medico.revisado", config: escribir },
    { method: "POST", path: "/avisos-medico/:id/enterado", handler: "aviso-medico.enterado", config: escribir },
    // Datos clínicos de la cirugía que confirma el cirujano (entrada única: escribir o dictar).
    { method: "GET", path: "/avisos-medico/clinico/:caso", handler: "clinico-medico.ver", config: leer },
    { method: "POST", path: "/avisos-medico/clinico/:caso", handler: "clinico-medico.guardar", config: escribir },
  ],
};
