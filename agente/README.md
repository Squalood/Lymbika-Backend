# Lymbika Assistant — AI Development Playbook V1

**Para el Dr. Parra y Claude Code.** Complementa la especificación V4. No es software instalado; son instrucciones listas para comenzar el desarrollo.

## Cómo empezar (sin programar)
1. Descargue y descomprima este paquete. Abra Claude Code en su equipo (o una sesión de Claude Code con acceso al repositorio autorizado). Si el repositorio está en GitHub, utilice una copia de desarrollo, no producción.
2. Abra la carpeta raíz del repositorio existente. No cree una aplicación paralela hasta que Claude inspeccione la arquitectura. Si no hay acceso al código, permita solamente un prototipo local aislado con datos ficticios.
3. Copie los documentos de este paquete dentro del repositorio sin sobrescribir archivos existentes: si ya hay un CLAUDE.md, pida integrar las instrucciones de manera explícita y conservar las reglas vigentes. Mantenga los documentos bajo control de versiones.
4. Abra Claude Code en modo Plan. Copie el contenido de PROMPT_INICIAL.md. No autorice todavía cambios, instalaciones, migraciones o conexiones a producción.
5. Revise el diagnóstico y el plan. Si son correctos, autorice únicamente la fase indicada. Claude Code debe programar, ejecutar pruebas y presentar evidencia al terminar cada entrega.
6. Use el prompt de continuación de este README para avanzar. Puede compartir el resumen técnico y el diff sin información sensible con ChatGPT para una revisión adicional.

## Lo que debe tener a mano
- Acceso autorizado al repositorio de Lymbika y a su entorno local/de pruebas.
- Información sobre Strapi, la autenticación y el dashboard existentes. No necesita conocer los esquemas: Claude debe inspeccionarlos.
- Acceso a Railway únicamente para staging cuando corresponda; la producción queda fuera de alcance inicial.
- Cuenta de Anthropic para desarrollar con Claude Code y una credencial de API independiente para el producto, cuando se requiera. No pegar claves en conversaciones ni archivos versionados. Configurar secretos mediante entorno seguro.

## Cómo continuar después del diagnóstico
Copie este mensaje ajustando la fase aprobada:

> Autorizo únicamente la fase [número] del ROADMAP.md en una rama de desarrollo. Implementa el alcance aprobado respetando CLAUDE.md, ARCHITECTURE.md, MCP_TOOLS.md y TESTING.md. Usa datos sintéticos. Ejecuta las pruebas disponibles y las nuevas pruebas requeridas, corrige los fallos y entrega evidencia reproducible. No pases a la siguiente fase, no hagas push, no despliegues y no toques producción sin mi aprobación. Actualiza agente/docs/PROGRESS.md con hechos verificados y bloqueos.

## Qué revisar al terminar cada entrega
- ¿Puedo probarlo en el entorno local mediante una URL o instrucciones concretas?
- ¿Qué cambió y qué pruebas pasaron realmente? ¿Qué no se probó?
- ¿El dashboard sigue funcionando sin IA? ¿Puede deshacerse el cambio?
- ¿Se utilizaron exclusivamente datos ficticios y permisos limitados?

Referencias oficiales para validar herramientas y sintaxis vigentes:
- Claude Code: https://code.claude.com/docs/en/
- Configuración: https://code.claude.com/docs/en/settings
- Claude Platform / documentación de SDK: https://platform.claude.com/docs/en/
- MCP: https://modelcontextprotocol.io/

Las versiones de dependencias, la tecnología de cola y el esquema definitivo se deciden después del diagnóstico. No se han auditado repositorios ni se han ejecutado pruebas de software en este paquete.
