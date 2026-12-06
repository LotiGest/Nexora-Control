# Piloto local: incidentes automáticos de una instalación SIAC

Este adaptador envuelve el Worker de acceso inicial de QA de Nexora; no modifica las rutas del SIAC clínico ni se despliega. Un resultado 5xx dispara un incidente estructurado sin copiar rutas, mensajes, tokens ni cuerpos HTTP. El emisor toma identidad y versión de su configuración y verifica el registro D1 y marcador R2. Firestore limita la identidad emisora a crear en su clínica y leer un incidente propio por ID. La misma clave de reintento no crea un segundo incidente; cambiar de categoría con esa clave se rechaza.

La prueba usa dos clínicas ficticias creadas desde el directorio, D1 y R2 desechables, Firestore Emulator y Chromium. Verifica aislamiento, estado y auditoría, así como la captura automática de un error del Worker alternativo. La identidad de Firestore es simulada: no acredita un emisor autenticado de producción.

Con las dependencias de QA instaladas (`firebase-tools`, `@firebase/rules-unit-testing`, `firebase`, `esbuild`, `playwright`, `wrangler`):

```sh
node tools/qa/prepare-firestore-emulator.mjs
CI=true SIAC_SUPPORT_INTEGRATION=1 npx --no-install firebase emulators:exec \
  --only firestore --project demo-nexora-control --config .firebase-qa/firebase.json \
  'node tools/qa/clinic-support-browser.mjs'
```

Antes de conectarlo a una clínica real: aprobar un emisor privado y la identidad de corta vida por instalación, probar la rotación y revocación, evitar tormentas de incidentes mediante agrupación y límites, planear retención de auditoría y usar un entorno remoto de QA aislado. Si el propio Worker está completamente caído, no puede emitir su reporte: eso requiere un monitor externo separado, sin datos clínicos.
