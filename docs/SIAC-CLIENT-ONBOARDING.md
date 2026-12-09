# Alta de cliente SIAC — Nexora Control

Flujo preparado: Clientes > Agregar cliente > SIAC > datos de empresa y administrador > servidor existente > guardar. Una transacción reserva la D1 con la ficha y su revisión, rechazando duplicados. El inventario de esta etapa solo admite el servidor exclusivo CMSM. No se cambian bindings ni se leen expedientes.

Configurar el contrato, plan y complementos, prueba o licencia mediante los módulos comerciales existentes. Las fichas no almacenan contraseñas ni códigos de activación.

Pendiente de publicación: reglas Firestore validadas, emisor privado autorizado por instalación, registro de licencia operativa en SIAC, cambio obligatorio de credencial temporal, aislamiento y pruebas de usuarios por rol en dos servidores. No relajar autenticación en producción mientras no esté verificado el reemplazo. Mantener Cloudflare Access desactivado para CMSM.
