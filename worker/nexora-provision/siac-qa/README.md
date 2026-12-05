# Primer acceso de una clínica SIAC ficticia

En Registro empresarial, abrí la ficha QA, validá la vista previa y elegí **Emitir invitación de administrador**. El panel muestra el código una vez y abre el formulario de la clínica en otra pestaña. La clínica introduce el código y elige su contraseña. El código vence en 24 horas. Si se pierde la respuesta de emisión, una nueva solicitud podrá emitir otro código después del vencimiento si todavía no existe el administrador.

El Worker comercial vuelve a verificar al administrador Firebase y los cuatro registros comerciales en cada emisión. Requiere la revisión vigente de la vista previa. La clínica tiene un servicio privado con el entrypoint RPC `SiacInviteIssuer` y el binding de Nexora tiene el nombre `SIAC_ISSUER_` seguido del identificador QA en mayúsculas con los guiones sustituidos por guiones bajos. El único formulario público del adaptador es `/acceso-inicial`. La integración debe montar esa ruta junto a la aplicación SIAC.

La D1 aislada debe tener el esquema SIAC, la tabla de invitación y la fila de identidad de despliegue de `deployment.sql`. El ejecutor de instalaciones debe confirmar los recursos y la licencia antes de escribir esa fila y el objeto marcador correspondiente en el bucket exclusivo. La emisión comprueba las versiones, el SHA, la identidad, el origen y el marcador mediante los bindings de la instalación. El panel carece de acceso directo a D1 y R2. Este cambio no instala esos bindings ni crea los marcadores. Un servicio entre cuentas distintas requiere transporte privado autorizado compatible con ambas cuentas.

## Prueba local

Desde la raíz del repositorio, con Node 22.13 o posterior y Playwright disponible en Node:

    node --test tests/*.mjs worker/*/tests/*.mjs
    node tools/qa/siac-invite-browser.cjs

Si Chromium está instalado fuera de Playwright, indicá su ejecutable con la variable CHROMIUM_PATH. El navegador intercepta las solicitudes en memoria. Monta el componente real del panel y ejecuta los dos handlers contra SQLite temporal. Firebase, el transporte RPC, los registros comerciales y la consulta de marcador R2 se sustituyen por datos locales. La prueba comprueba rechazo de rol, licencia suspendida, revisión obsoleta, marcador ausente, segunda emisión y segundo canje. No hace conexiones a las URLs de clínicas.

Para compilar los entrypoints QA con esbuild desde la raíz:

    npx esbuild worker/nexora-provision/siac-qa/service.js worker/nexora-provision/src/commercial-api.js --bundle --format=esm --platform=node --external:cloudflare:workers --outdir=/tmp/nexora-siac-build

### Enlace privado con el runtime local de Workers

Con Wrangler 4 y Node instalados, ejecutá `node --test tools/qa/siac-invite-workers.cjs`.
Si Wrangler está instalado en un workspace distinto, indicá la ruta absoluta de su
módulo con `NEXORA_QA_WRANGLER` (por ejemplo la que devuelve
`node -p "require.resolve('wrangler')"` desde ese workspace).

El simulador levanta un consumidor de prueba y dos Workers de clínicas. Usa el
entrypoint RPC real, D1/R2 locales separados y la ruta real de canje; comprueba que no
se emite con el marcador en otro bucket, que una licencia de versión incorrecta o
una instalación distinta no autorizan la emisión, y que un código válido se consume
una sola vez aun bajo solicitudes simultáneas. Además ejecuta el handler comercial real con JWT firmados localmente y datos ficticios
de Firestore, y guarda la revisión en un diario D1 separado. Verifica rechazo de otro
proyecto, operador no admitido, falta de segundo factor y revisión de otra clínica.
No se conecta a Firebase ni a Cloudflare, no crea recursos en nube y no valida el
inicio de sesión interactivo del panel ni el transporte privado entre cuentas reales.
