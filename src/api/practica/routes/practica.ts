/**
 * Modo práctica (dic-2026). Sin core router. El doctor entra con los permisos de `case`
 * (find para leer, update para abrir/cerrar), como el consultorio; el controller exige que su
 * usuario esté ligado a un `doctor`. El panel del equipo exige ser del equipo.
 *
 * `/practicas/publico` usa el permiso público de `doctor.find` (las fichas de doctor ya son
 * públicas): sin JWT entra con el rol Public, sin tocar el admin. Solo devuelve estado y hora
 * estimada (`estadoPublico`).
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };
const publico = { auth: { scope: ['api::doctor.doctor.find'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/practicas/publico', handler: 'practica.publico', config: publico },
    { method: 'GET', path: '/practicas/mia', handler: 'practica.mia', config: leer },
    { method: 'GET', path: '/practicas/equipo', handler: 'practica.equipo', config: leer },
    { method: 'POST', path: '/practicas/abrir', handler: 'practica.abrir', config: escribir },
    { method: 'POST', path: '/practicas/llegue', handler: 'practica.llegue', config: escribir },
    { method: 'POST', path: '/practicas/cerrar', handler: 'practica.cerrar', config: escribir },
  ],
};
