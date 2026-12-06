# Emisor local de identidad para soporte SIAC

Ejecutar desde la raíz con Node 22.13 o posterior:

```sh
node --test tools/qa/support-identity/issuer.test.mjs
```

El arnés representa al aprovisionador de confianza. Durante el alta compara el propietario esperado con el registro de instalación del esquema existente y comprueba el marcador de almacenamiento. Solo entrega a la instalación un objeto con `getIdToken()`. La audiencia, la capacidad, la clínica y el SHA de versión quedan fijados por el emisor. La prueba emplea SQLite en memoria, un doble local de la consulta de marcador y claves aleatorias generadas para la ejecución.

El receptor llama a `authorize(token, target)` para cada operación, indicando el destino y la capacidad que exige la ruta. El token opaco dura 60 segundos. El registro guarda huellas de los secretos y comprueba el estado y la generación vigentes. Rotar reemplaza la credencial de emisión e invalida los tokens anteriores de esa instalación. Suspender invalida la credencial y todos sus tokens, incluso antes de su vencimiento. El proceso de prueba posee los controles de administración. El cliente solo recibe su enlace de emisión.

## Límite del piloto

El receptor local comprueba tokens opacos. Firestore requiere su propio mecanismo de autenticación y el reportero existente conserva su configuración. Para QA remoto falta elegir quién opera el receptor o el intercambio de identidad, autenticar el enlace de aprovisionamiento y mantener un registro compartido que refleje suspensión, rotación y cambios de versión. La revocación del piloto se comprueba en cada uso contra un único registro en memoria. Un token canjeado por otra credencial necesitaría garantías equivalentes en el destino.
