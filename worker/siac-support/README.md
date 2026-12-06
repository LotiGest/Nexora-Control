# Piloto local: incidentes automáticos de una instalación SIAC

Este adaptador envuelve el Worker de acceso inicial de QA de Nexora; no modifica las rutas del SIAC clínico ni se despliega. Un resultado 5xx dispara un incidente estructurado sin copiar rutas, mensajes, tokens ni cuerpos HTTP. El emisor toma identidad y versión de su configuración y verifica el registro D1 y marcador R2. Firestore limita la identidad emisora a crear en su clínica y leer un incidente propio por ID. La misma clave de reintento no crea un segundo incidente; cambiar de categoría con esa clave se rechaza.

Los fallos automáticos de la misma clínica, categoría y versión comparten un código durante ventanas fijas de 15 minutos UTC. El emisor usa la hora que capturó al detectar el fallo también para el reintento. La escritura condicional conserva el estado y la auditoría del primer incidente. Un cambio de ventana, categoría o versión abre otro incidente. Cada instancia comparte hasta 64 envíos automáticos en curso. Antes de sumarse al envío, cada aviso verifica su instalación en D1 y R2. Se agrupa únicamente bajo el mismo proveedor de identidad y código de incidente. El índice usa una referencia débil al proveedor y guarda el código y la promesa pendiente. Tanto el éxito como el fallo liberan la entrada. Al llenarse el índice, los avisos para otros códigos siguen por la escritura condicional normal.

En la prueba local, doce avisos solapados requieren una solicitud a Firestore cuando comparten instancia. Doce instancias independientes envían doce escrituras condicionales y once lecturas de comprobación para obtener un único incidente. El ensayo retrasa las respuestas 150 ms para reproducir el solapamiento. También descarta una respuesta después de confirmar la escritura en el emulador y verifica que el reintento recupera el mismo código. Los avisos sucesivos, los reinicios y la distribución entre instancias siguen generando tráfico. Estas cifras describen solicitudes y no constituyen una medición de rendimiento remoto.

La prueba usa dos clínicas ficticias creadas desde el directorio, D1 y R2 desechables, Firestore Emulator y Chromium. Verifica aislamiento, estado y auditoría, así como la captura automática de un error del Worker alternativo. La identidad de Firestore es simulada: no acredita un emisor autenticado de producción.

Con las dependencias de QA instaladas (`firebase-tools`, `@firebase/rules-unit-testing`, `firebase`, `esbuild`, `playwright`, `wrangler`):

```sh
node tools/qa/prepare-firestore-emulator.mjs
CI=true SIAC_SUPPORT_INTEGRATION=1 npx --no-install firebase emulators:exec \
  --only firestore --project demo-nexora-control --config .firebase-qa/firebase.json \
  'node tools/qa/clinic-support-browser.mjs'
```

Antes de conectarlo a una clínica real: aprobar un emisor privado y la identidad de corta vida por instalación, probar la rotación y revocación, medir el tráfico durante ráfagas y fijar un límite operativo de solicitudes, planear retención de auditoría y usar un entorno remoto de QA aislado. Si el propio Worker está completamente caído, no puede emitir su reporte: eso requiere un monitor externo separado, sin datos clínicos.
