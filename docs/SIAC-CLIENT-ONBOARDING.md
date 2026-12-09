# Alta de cliente SIAC — Nexora Control

## Candidato de integración
1. Clientes > Agregar cliente > SIAC > datos de empresa y administrador > servidor existente > guardar. La transacción de Firestore reserva la D1 de forma exclusiva con la ficha y su revisión.
2. Configurar acuerdo, plan y complementos, y una prueba vigente o licencia comercial activa. El servidor CMSM admite Laboratorio Básico en esta versión; rechaza Integral, Lab Plus, Lab Connect y módulos no validados.
3. En la ficha, Verificar para activar. El gateway verifica registros actuales, identidad y reserva; devuelve una revisión con huella.
4. Emitir código de activación: usuario confirma condiciones y el gateway vuelve a validar registros y exige autenticación reciente y segundo factor de los administradores de Nexora. El emisor privado vinculado a la D1 exclusiva guarda únicamente el hash de un código de un solo uso. El código vence en una hora; se muestra una sola vez en memoria de la página. La transacción aplica la licencia Básica fechada y audita el cambio, solo antes de que existan usuarios/pacientes y sin sustituir una licencia fechada distinta. El usuario establece su contraseña definitiva directamente en SIAC.
5. La cuenta CMSM conserva la autenticación del servidor SIAC actualmente desplegado. La activación inicial no equivale a una sesión autenticada. No se elimina el segundo factor existente del sistema clínico con este PR.

## Publicación pendiente
El frontend publicado está en GitHub Pages y el servidor clínico y el servicio Nexora residen en cuentas diferentes de Cloudflare. Los bindings RPC son privados y el gateway debe residir en la misma cuenta que el emisor y la D1 de CMSM; no se conceden permisos generales de Cloudflare al navegador ni a Nexora.

- Validar y aplicar las reglas comerciales de Firestore como extensión de las reglas de producción existentes, nunca reemplazándolas.
- Verificar los dos UID administrativos autorizados y la inscripción MFA en Firebase Auth. Configurar NEXORA_ADMIN_UIDS como secreto del gateway mediante operador autorizado; nunca guardar el valor en GitHub.
- Preparar un Worker privado con entrypoint CmsmInviteIssuer y D1 exclusiva del servidor CMSM; sin URL pública, previews, rutas ni triggers. Mantener el emisor deshabilitado hasta completar comprobaciones.
- Preparar gateway separado con NEXORA_ENVIRONMENT=production, NEXORA_CONTROL_ORIGIN=https://lotigest.github.io, binding SIAC_CMSM_ISSUER al entrypoint privado y configuración de autenticación. Habilitar solo las dos rutas declaradas por el gateway.
- Comprobar en un entorno aislado CORS, revisión vigente, rechazo de origen/UID/MFA inválidos y consumo único. Verificar compatibilidad con la versión de SIAC efectivamente desplegada y su autenticación nativa. Registrar versión y respaldo. No emitir credenciales reales desde CI ni logs.
- Configurar CMSM_ACTIVATION_API_ORIGIN con la URL HTTPS confirmada del gateway, publicar frontend y verificar mediante una acción deliberada del operador. No modificar otras instalaciones.

Los tests de SQLite usan únicamente fixtures ficticias; no se ejecutan contra D1 real. El código no se considera publicado ni operativo hasta completar estas comprobaciones.
