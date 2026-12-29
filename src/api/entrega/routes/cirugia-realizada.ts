/**
 * «¿Ya se realizó?» de una cirugía cuya fecha pasó. Mismos permisos que editar el caso
 * (`case.find` para leer, `case.update` para responder); el controller decide el resto:
 * el cirujano del caso con su interruptor, o el equipo de Operación.
 */
const leer = { auth: { scope: ["api::case.case.find"] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ["api::case.case.update"] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: "GET", path: "/cirugia-realizada/:caso", handler: "cirugia-realizada.ver", config: leer },
    { method: "POST", path: "/cirugia-realizada/:caso", handler: "cirugia-realizada.responder", config: escribir },
    { method: "POST", path: "/cirugia-realizada/:caso/cerrar-tareas", handler: "cirugia-realizada.cerrarTareas", config: escribir },
  ],
};
