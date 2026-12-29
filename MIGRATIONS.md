# Migraciones de SanSoul

Este archivo registra únicamente cambios del tema que requieren revisar o modificar un proyecto consumidor. No sustituye al historial de Git ni pretende enumerar correcciones internas.

La versión publicada del tema vive en `package.json` y sigue [Semantic Versioning](https://semver.org/):

- **major**: incompatibilidad deliberada o migración obligatoria;
- **minor**: funcionalidad compatible; puede incluir una adaptación opcional;
- **patch**: corrección compatible sin cambios esperados en el proyecto.

El `package.json` del tema declara la versión instalada y el `package.json` de la raíz declara la última versión con la que el proyecto es compatible. `sh do migrations` compara ambos valores y muestra las secciones pendientes; `sh do update` coordina el avance del submódulo con sus scripts automáticos, README/AGENTS raíz y validación.

## Flujo de actualización

```sh
# Desde la raíz del proyecto consumidor; primero solo inspecciona
sh do update --check

# Ejecuta la actualización tras pasar las comprobaciones previas
sh do update
```

El actualizador exige árboles Git limpios, salvo que la única diferencia de la raíz sea un gitlink de SanSoul ya avanzado de forma limpia y directa durante el arranque inicial. Descarga la rama declarada en `.gitmodules`, acepta solo avances directos, comprueba las migraciones conocidas y sus conflictos, y nunca fuerza la sustitución de README/AGENTS raíz no generados. `--check` descarga referencias Git, pero no cambia archivos ni el commit de SanSoul seleccionado.

Después del preflight, `sh do update` avanza el submódulo, ejecuta los scripts de migración registrados, mueve el motor a `core/` si aún está en `themes/sansoul` (`git mv` hace staging solo de ese movimiento), sincroniza siempre README y AGENTS desde las plantillas de SanSoul, convierte o verifica pnpm (obligatorio) y compila el proyecto. Si quedan validaciones específicas de una migración, las muestra y solicita confirmación antes de sincronizar la versión raíz. En una ejecución no interactiva deja la versión sin cambiar; tras completar las comprobaciones, ejecuta `sh do migrations mark --yes`.

Para añadir una versión a `MIGRATIONS.md`, registra también su política en `scripts/migration-policy.json` (`scripts` si tiene migración automática, `reviewed` si no, y `manual` si deja revisiones al proyecto). El actualizador lee esa política del commit de destino, así que un motor instalado más antiguo puede aplicar migraciones posteriores. Si el actualizador no reconoce una migración pendiente, se detiene antes de cambiar archivos. Las acciones destructivas como `sh do root-docs --force` nunca se ejecutan automáticamente.

El comando no confirma ni publica cambios. Revisa el diff de la raíz y del submódulo y confirma cada repositorio según el flujo del proyecto.

## Cómo añadir una migración

Añade una sección `## x.y.z — fecha` por cada versión que requiera intervención. Indica:

- **Impacto**: qué proyectos están afectados;
- **Acciones obligatorias**: pasos concretos, comprobables y en orden;
- **Automatización**: script idempotente disponible, si existe;
- **Validación**: resultado que demuestra compatibilidad.

Si una transformación puede automatizarse con seguridad, colócala en `scripts/migrations/` y enlázala desde la sección. No ejecutes migraciones automáticamente durante `hugo`, `server`, `local` ni al actualizar el submódulo.

Desde `5.1.0`, README y AGENTS de la raíz son genéricos y se generan íntegramente desde `templates/root/`. Las particularidades pertenecen exclusivamente a `dna/`.


## 14.54.0 — 2026-12-29 — Un fallo de Google Drive ya no retiene el aviso de un formulario

- **Corrección:** el aviso sale aunque Drive falle. Dice que la copia está pendiente y enlaza el panel, donde están los archivos. La copia se reintenta sola y, si no se resuelve, sale en Atención y se avisa por correo 14 y 3 días antes de que caduquen. Ver «Si Drive falla» en `core/forms/README.md`.
- La migración D1 `0013_drive_copies.sql` crea `forms_drive_copies`; el CI la aplica al desplegar. Sin cambios en los archivos del proyecto.
- **Avisos anteriores:** los que ya estuvieran retenidos por Drive no salen solos: Formularios → Atención → Enviar.

## 14.52.3 — 2026-12-28 — Los pedidos de Irlanda se registran al pagarse

- **Corrección:** D1 rechaza los patrones de más de 50 caracteres y el del código postal irlandés tenía 97. Al pagar un pedido con envío a Irlanda, el aviso de Stripe fallaba y el pedido seguía pendiente aunque estuviera cobrado. Ahora el patrón se compara por trozos.
- Los demás países no estaban afectados. Sin migración D1 ni cambios en los archivos del proyecto.


## 14.53.0 — 2026-12-28 — Control de hasMap derivado

- **Adaptación opcional:** en cada objeto `address`, `has_map: false` impide generar automáticamente `hasMap` a partir de la dirección o las coordenadas. Se conservan `PostalAddress` y `geo`. Una `url` explícita sigue teniendo prioridad y se emite como `hasMap`.
- **Validación:** compilar el proyecto y comprobar que el JSON-LD conserva dirección y coordenadas, sin `hasMap` derivado.

## 14.52.1 — 2026-12-27 — Una proforma se cobra una sola vez

- **Corrección:** dos clics de pago a la vez en una proforma creaban dos pedidos con dos pagos abiertos. Ahora comparten el mismo pedido y la misma sesión de Stripe. Tras una tarjeta rechazada, el pago anterior se cierra antes de abrir otro.
- **Corrección:** editar, reenviar, cancelar una proforma o marcarla como transferencia cierran antes el pago abierto y lo confirman en Stripe. Si ya está pagado, se está procesando o Stripe no responde, no se cambia nada y el panel lo avisa.
- **Corrección:** el enlace de la proforma se guarda antes de enviar el correo. Si el envío falla, el enlace anterior sigue valiendo. Guardar una proforma enviada sin cambiar nada ya no invalida su enlace.
- **Corrección:** al conciliar un aviso de Stripe que llegó antes que su pedido (o un pedido pagado sin aviso), se recupera también la dirección, y el pedido no se queda en `awaiting_payment`.
- Los prefijos postales van en un solo parámetro por consulta: D1 admite 100.
- Migración D1 `0015_quote_single_payment.sql` (la aplica el CI). Sin cambios en los archivos del proyecto.
- **Al publicar en una tienda con proformas:** un pago doble abierto con la versión anterior sigue vivo en Stripe hasta 24 horas y esta versión solo conoce el último. Antes de publicar, comprueba que esta consulta no devuelve filas; si las devuelve, espera a que caduquen o ciérralos en Stripe: `SELECT json_extract(snapshot_json, '$.quote.id') AS quote_id, COUNT(*) AS n FROM orders WHERE json_extract(snapshot_json, '$.quote.id') IS NOT NULL AND payment_status IN ('pending', 'failed') AND created_at > unixepoch() - 86400 GROUP BY quote_id HAVING n > 1`.

## 14.52.0 — 2026-12-24 — Sveltia CMS siempre en su última versión

- `/admin/` carga la última versión de Sveltia CMS, sin fijarla y sin `integrity` (una huella bloquearía el CMS en cada publicación). Sustituye a la 0.245.1 fijada en 14.48.1. Puede fallar algún rato si una versión nueva cambia algo.
- Las variables de color y tamaño de Sveltia solo se leen en `assets/css/cms/_tokens.scss`, con un valor de reserva (`widgets/_select.scss` escribe una, para el color de Sí/No); los paneles «Formularios», «Correo» y «Pedidos» usan colores propios y solo siguen el tema claro u oscuro del CMS. Si no se pueden añadir los paneles al menú, el CMS abre igualmente.
- Al marcar texto y pulsar «Marcador», «Insertado», etc., el diálogo vuelve a salir con ese texto escrito.
- Con `cms_editorial: true`, Sveltia ya no publica un SVG subido a un campo de solo imagen (podría llevar código): pide otro formato o fusionar la petición en GitHub. Los cambios de la biblioteca de archivos también pasan por revisión.
- Al guardar una entrada sin orden desaparece el `weight: null` que añadía la versión anterior.
- Sin acciones en el proyecto, salvo que tenga un `config` del CMS propio con [opciones retiradas en la 5.0](https://sveltiacms.app/en/docs/migration/earlier-versions).

## 14.51.0 — 2026-12-23 — Factura completa para quien da el NIF después

- Nuevo `POST /api/commerce/admin/orders/<id>/replacement-invoice`: emite la factura completa que sustituye a una simplificada, con serie propia (`invoice.series.full_prefix`, por defecto `F` + `prefix`) y referencia a la original, que se conserva. Sin `issue: true` devuelve un borrador y no escribe nada. Detalle en README, «Avisos completos y factura PDF».
- `invoice.pdf` de un pedido con factura completa de sustitución descarga esa; la simplificada, con `?document=original`.
- Sin migración D1 y sin acciones en el proyecto. Las demás facturas no cambian.

## 14.50.4 — 2026-12-23 — Copia en GitLab de los repos de `seacomoseo`

- **Corrección:** la copia de `github.com/seacomoseo/<repo>` va a `gitlab.com/seacomoseo/<repo>`; antes iba a `seacomoseo/seacomoseo-<repo>`. El resto no cambia: `<owner>` si el repo es `site`, `<owner>-<repo>` en otro caso.
- **Corrección:** el enlace «Copia de seguridad en GitLab» de `/admin` sigue la misma regla; en los repos de otras orgs llevaba a una página inexistente.
- **Solo repos de `seacomoseo`:** la copia es un espejo y borra en GitLab las ramas que no estén en GitHub. Si `seacomoseo/<repo>` ya existe en GitLab, comprueba antes que no guarda nada único. Si la copia buena es `seacomoseo-<repo>`, renómbrala. Sin `GL_DEPLOY_KEY`, créala con `sh do new --only gitlab --apply`.

## 14.50.3 — 2026-12-22 — Formularios en navegadores antiguos y apóstrofos

- **Corrección:** en navegadores sin `:has()` (Safari anterior a 15.4, Chrome anterior a 105, Firefox anterior a 121) el botón «Enviar» no hacía nada ni mostraba ningún error. El JavaScript de los formularios y el de la cabecera ya no usan `:has()` ni `:is()`.
- **Corrección:** en navegadores sin `<dialog>` (Safari anterior a 15.4) los modales se abren como elemento normal; antes no se abrían y se perdía, por ejemplo, el mensaje de bienvenida tras enviar un formulario.
- **Corrección:** los formularios del Worker aceptan comillas simples y apóstrofos. Solo los de Apps Script (`data-prov=gas`) los siguen rechazando.
- **Corrección:** el icono de los marcadores queda centrado también en un mapa dentro de un bloque de texto (`.md`).
- **Revisar:** un `assets/custom.js` que pinte iconos con el marcado antiguo `<i class="icon">nombre</i>` los muestra como texto. Usa `<i class="icon icon--mat" part="nombre"></i>` y declara los glifos en `data/resources.yml`.
- El JavaScript público se compila y minifica a ES2019 (`js.Build`, `js.Batch` y `minify.tdewolff.js`), así que funciona en navegadores sin `?.` ni `??` (iOS anterior a 13.4, Chrome anterior a 80).
- Sin acciones en el proyecto.

## 14.50.2 — 2026-12-21 — Una regla del proyecto sustituye a la reserva del motor

- **Corrección:** si `data/redirects.yml` define `/index.php/*`, `/media/*` o `/m/*`, el motor ya no añade su regla de reserva para esa ruta. Cloudflare rechaza el despliegue cuando dos reglas tienen la misma ruta («Duplicate rule for path», código 100324).
- Sin acciones en el proyecto.

## 14.50.1 — 2026-12-21 — Las URL antiguas `/media/…` llevan a `/u/…`

- **Corrección:** la regla de reserva `/media/* /m/:splat 301` apuntaba a `/m/`, que ningún proyecto sirve, así que toda URL antigua `/media/…` (anterior a la 6) acababa en 404. Ahora es `/media/* /u/:splat 301`, la ruta de `uploads/`, y `/m/* /u/:splat 301` recoge a quien tenga el 301 anterior en la caché del navegador.
- Sin acciones en el proyecto. Si los archivos antiguos tenían nombre plano (`carpeta-archivo.pdf`) y ahora viven en `uploads/carpeta/archivo.pdf`, la reserva no los encuentra: añade reglas exactas en `data/redirects.yml` para los que tengan tráfico o enlaces (p. ej. el dosier de De Tierra y Paja).

## 14.50.0 — 2026-12-17 — Archivos públicos en la exportación a Google Sheets

- Nuevo `form.sheet.files: public`: los archivos del envío se comparten como «cualquiera con el enlace, lector» y la fila lleva `https://lh3.googleusercontent.com/d/<id>` (como el Apps Script antiguo), separados por `, `. Sin la opción, o con `private`, todo sigue privado como en 14.49.0.
- Sin acciones en el proyecto. Para un directorio público alimentado desde la hoja (p. ej. Logo e Imágenes), añadir `files: public` al `sheet` del formulario.

## 14.49.0 — 2026-12-17 — Exportación opcional de formularios a Google Sheets

- Nuevo `form.sheet: { id, tab, account, tz }` en formularios del Worker: además de guardarse en D1 y avisar, cada envío se añade como fila de una pestaña existente de Google Sheets. Columnas por nombre de cabecera (campos del formulario, `_submission_id` obligatoria y, si existen, `Timestamp`, `URL` y `CC`), solo las celdas gestionadas, fila reservada en D1 antes de escribir y reconciliación leyendo las mismas celdas. Es un trabajo más del envío (canal `sheet`) con reintentos y estado en el panel «Formularios». Detalle en `forms/README.md`.
- La migración D1 `0012_forms_sheets.sql` reconstruye `forms_jobs` (admite el canal `sheet`, conserva filas, índices y disparadores) y crea `forms_sheet_rows`; el CI la aplica al desplegar.
- Sin acciones en proyectos que no usen `sheet`. Para usarlo: añadir `sheet` al formulario y la cuenta que escribe a `FORMS_GMAIL_CREDENTIALS` (grant con `drive.file` y acceso a la hoja con el Picker del mismo cliente OAuth, con la API de Sheets activada en su proyecto de Google Cloud). Un formulario con `sheet` guarda siempre sus archivos en Drive para enlazarlos en la fila.

## 14.48.1 — 2026-12-16 — Obligatorios comprobados en el servidor, copias locales que caducan y SRI de Sveltia

- El Worker comprueba los campos obligatorios: el manifiesto de cada formulario lleva las reglas `req`, `req_if` y `show_if` de sus campos (las mismas que aplica el navegador) y un envío al que le falta un obligatorio visible (un POST directo que se salta el navegador) queda en revisión con el motivo «faltan campos obligatorios»; no se rechaza ni se pierde. Un grupo `checks` obligatorio se cumple con cualquiera de sus casillas. Los envíos normales no cambian: el servidor nunca es más estricto que el navegador. Para eso, en el navegador un adjunto obligatorio de 0 bytes ya no cuenta (viajaba como «sin archivo») y un `req_if` con comillas en un `select`, mapa o grupo se lee entero (el atributo se cortaba en la primera comilla). Una copia local guardada antes de un despliegue que añada un obligatorio puede quedar en revisión al reintentarse.
- Las copias locales de envíos pendientes se descartan ante un rechazo definitivo del servidor (4xx salvo 408 y 429) y a los 7 días; antes, un envío rechazado se reintentaba en cada visita para siempre.
- `/admin/` carga Sveltia CMS 0.245.1 con `integrity` (SHA-384) y `crossorigin`.
- Sin acciones en el proyecto; se aplica al actualizar y desplegar.

## 14.48.0 — 2026-12-15 — Campos personalizados en la página de la colección

- Con `index_tpl: true` en `data/types/<type>.yml`, el editor del `_index` en el CMS recibe los campos personalizados del tipo: los que no tienen `pages` y los que incluyen `_index` en `pages`. `pages: [_index]` deja un campo solo en el índice. Sin `index_tpl`, el índice sigue sin campos personalizados.
- Sin acciones en el proyecto. Si un tipo con `index_tpl: true` tiene campos sin `pages` que no deban verse en su índice, limítalos listando sus fichas en `pages`.

## 14.47.4 — 2026-12-15 — Cuentas de Resend en el panel «Correo» y correcciones del backend

- El panel «Correo» ofrecía Resend, pero la tabla `mail_accounts` (migración D1 0006) solo admitía Brevo, SMTP2GO y SMTP: guardar una cuenta de Resend fallaba como `mail_tables_missing`. La migración D1 `0011_mail_providers.sql` rehace la tabla admitiendo también Resend y Cloudflare y conserva las cuentas guardadas; la CI la aplica al desplegar. Sin acciones en el proyecto.
- Otras correcciones internas: el correo de prueba de una cuenta decía «undefined» en lugar de su identificador; una vista desconocida del panel «Formularios» ya no provoca un error de SQL; descartar el aviso de un envío borrado entretanto ya no falla; el importador de hojas avisa de una hoja vacía y acepta una con solo cabecera, y `gmail-credentials` rechaza con claridad un archivo que no es un objeto JSON.

## 14.47.3 — 2026-12-12 — Estrellas de reseñas rellenas en producción con `icons.fill: false`

- Con `icons.fill: false`, el subconjunto de Material Symbols que se pide a Google Fonts en producción fijaba `FILL` en 0, y las estrellas de las reseñas (que siempre van rellenas) salían en contorno; en `sh do dev` se veían bien porque se usa la fuente completa. Ahora, si el glifo de `review_star` está en el subconjunto, se pide el eje como rango (`FILL@0..1`): unos 1-2 KB más de fuente. Sin acciones en el proyecto; se corrige al actualizar y desplegar.

## 14.47.2 — 2026-12-10 — Icono de ubicación para los enlaces de Google Maps

- En los puntos de contacto (`dots`), los enlaces `g.page` muestran el icono de ubicación (`location_on`) en lugar del logotipo de Google: se entiende mejor que llevan al mapa. Sin acciones en el proyecto.

## 14.47.1 — 2026-12-08 — Nombre del agente en tokens de CI y claves de GitLab

- `sh do new`: el token de CI de Cloudflare se llama `CI <owner>/<repo> (Inti)` y la clave de despliegue de GitLab, `backup-deploy <owner>/<repo>`. Los nombres anteriores (`(Achu)`, `achu-backup-deploy`) se siguen reconociendo, así que rotar o repetir el paso no deja duplicados. Si no hay identidad global de Git, el autor por defecto usa el correo noreply con ID de GitHub. Sin acciones en el proyecto.

## 14.47.0 — 2026-12-08 — Enlaces que repiten el id: con `set`

- `sh do content-check` avisa (orientativo, sin fallar) de los elementos de una lista en el contenido cuya `url` o `href` solo repite su `id` con `#` delante (`id: proyecto-1`, `url: '#proyecto-1'`).
- Opcional: construye ese enlace en la sección con `box.url: '#{{ set hash }}'` y un `remap` de `boxes.*.id` a `boxes.*.hash`, y quita `url` del contenido y de `data/customs.yml`. Ejemplo completo en `README-ROOT.md`, «Valores hermanos con set». Compila antes y después y compara el HTML.

## 14.46.1 — 2026-12-07 — Color del botón de WhatsApp con el icono en línea

- **Cambio visible:** un botón `whatsapp` con el icono `brand:whatsapp-o` vuelve a salir verde oscuro (`#128c7e`, hover `#25d366`) también cuando el icono va en línea en la página (`href="#brand-whatsapp-o"`); antes solo pasaba con el sprite externo y en línea salía `#25d366`. Sin acciones en el proyecto.

## 14.46.0 — 2026-12-07 — Verificación de destinatarios en la CI, marca legacy y cadena real en «Correo»

- La CI pide a Cloudflare, tras cada despliegue, la verificación de los destinatarios nuevos de los avisos (formularios y `COMMERCE_NOTIFY_TO`) cuando el proyecto tiene `MAIL_CLOUDFLARE`. Una sola vez por dirección; nunca falla el build.
- El token de CI necesita Email Routing Addresses: `sh do new --only ci-token --apply` (desde el VPS) rota los tokens antiguos. Sin rotar, la CI solo deja un aviso y los correos siguen por la cuenta compartida.
- `params.legacy: true` en `hugo.yml` marca un proyecto histórico: ni la CI ni `sh do new --only mail` tocan su correo.
- El panel «Correo» muestra la cadena que envía de verdad (Cloudflare → cuenta compartida → `FORMS_GMAIL_DEFAULT`) y la cuenta real de Drive.

## 14.45.1 — 2026-12-06 — `steps` también con `var`

- `steps` se suma a las listas del motor que se declaran en `data/customs.yml` solo con `var: steps`.

## 14.45.0 — 2026-12-06 — Más convenciones de autoría para el contenido editable

- Documentadas en `README-ROOT.md` y `AGENTS.md`: listas como arrays (nunca `box1`, `box2`), sin niveles intermedios salvo el grupo de cada sección, un grupo por tipo de sección compartido entre páginas (`hero`, `contact`, `form`…), textos comunes de un tipo en un objeto global con su nombre, `var: <clave>` para las listas e imágenes del motor y `boxes` declarado a mano, hero sin `id` y `footer` al final.
- `{{ get x }}` no se resuelve dentro de un valor que `get` trae del contenido; la documentación lo aclara.
- Aplicarlas a un proyecto existente es opcional. Si lo haces, compila antes y después y compara el HTML.

## 14.44.1 — 2026-12-05 — Redirecciones sin doble espacio

- El formato en línea es `- { from: /a, to: /b }`. `sh do content-format --write` lo aplica.

## 14.44.0 — 2026-12-05 — Fechas de página, redirecciones en línea y divisores ondulados

- `sh do content-format` escribe `date`, `mod` y `end` como `YYYY-MM-DD HH:mm:ss` sin comillas y las reglas de `data/redirects.yml` como un objeto en línea por regla. Aplicarlo es opcional.
- **Cambio visible:** los divisores `wavy-alt` y `wavy-op` dejan de repetirse (`repeat: false`). Revisar las secciones que los usen.

## 14.43.0 — 2026-12-05 — Convenciones de autoría, `sh do content-format` y `fade: hide`

- `fade: hide` anula el degradado igual que `fade: null` en secciones, cajas, reseñas y menú (antes secciones y menú generaban la clase `bg-fade-hide`).
- La animación de dibujo admite `--stroke-width` y `--stroke-offset`.
- Nuevo `sh do content-format [--write]`: ordena los grupos de campos como las secciones de la página y escribe el YAML como el CMS, sin cambiar datos ni HTML.
- Convenciones de autoría documentadas en `README-ROOT.md` y `AGENTS.md`. Aplicarlas a un proyecto existente es opcional.

## 14.42.1 — 2026-12-04 — Todo archivo de `content/` lleva su idioma

**Impacto:** proyectos con algún archivo de `content/` sin idioma antes de la extensión (`pagina.md`, `global.yml`). No cambia nada de lo que se pinta.

- **Norma:** todo archivo de `content/` (`.md`, `.yml`) lleva el idioma justo antes de la extensión, también el del idioma principal y en las webs de un solo idioma (`pagina.es.md`, `global.es.yml`). Sin él, Hugo y las herramientas lo toman como del idioma principal, pero solo como reserva.
- **Nuevo:** `sh do content-check` lista esos archivos (`--strict` los cuenta como fallo).
- **Acción:** renombrarlos con `git mv pagina.md pagina.<idioma>.md`, compilar antes y después y comparar el HTML: debe salir idéntico.

## 14.42.0 — 2026-12-04 — «Ver más» de los listados desde las traducciones del motor

**Impacto:** proyectos con un texto escrito en `tpl.list` (o `tpl.rel`) de `data/types/*.yml`, como `label: Ver más`. No cambia nada de lo que se pinta.

- **Nuevo:** las plantillas de tipo resuelven `{{ i18n clave }}` y `{{ get x }}` dentro de sus textos, como ya hacían las secciones. Nueva traducción `see_more` («Ver más», «See more»…) junto a `more`.
- **Acción:** sustituir `label: Ver más` por `label: '{{ i18n see_more }}'`. Sale igual en el idioma principal y traducido en los demás.

## 14.41.3 — 2026-12-04 — Los números de las secciones no cambian al usar `{{ get x }}`

**Impacto:** páginas en las que alguna sección lleva `{{ … }}` o `%%{{ … }}%%` dentro de un texto (por ejemplo `label: '{{ get org.mail }}'`). Puede cambiar el HTML de esas páginas: en 12 proyectos comprobados, 11 salen idénticos y en uno solo desaparece `--cols-vl:1`, que ya era el valor por defecto.

- **Causa.** Para resolver esas plantillas, el motor pasaba todas las secciones de la página por JSON y, al volver, los números enteros eran decimales (`fit: 1` → `1.0`). Las comparaciones del tipo `eq .fit 1` dejaban de cumplirse: aparecían `box--fit`, `--cols-vs:1` o envoltorios `box__block` que la misma sección no tenía sin plantillas. Por eso mover un texto a `{{ get x }}` podía cambiar el diseño.
- **Ahora** se recorren las secciones y solo se sustituyen los textos con plantillas; el resto de valores conserva su tipo.
- **Acción:** ninguna. Si una página con plantillas se ve distinta tras actualizar, era el efecto anterior: compara el HTML y ajusta la sección si el diseño dependía de él.

## 14.41.2 — 2026-12-04 — Claves de formulario por idioma, `remap` con `*` alineado y norma de `get` + `remap`

**Impacto:** proyectos con varios idiomas y formularios con opciones traducidas (cambia lo que se envía, no lo que se ve), y proyectos con un `remap` de lista a lista (`boxes.*.a` → `boxes.*.b`) en el que alguna caja no tiene la clave de origen. No se conoce ningún proyecto afectado por esto último.

- **Formularios.** Un formulario debe enviar las mismas claves en todos los idiomas. Son claves del envío `name`, la `key` de cada opción (una opción de radio o desplegable sin `key` envía su `label`; una de `checks` sin `key` envía `<etiqueta del campo> ➡️ <etiqueta de la opción>`), `show_if`, `req_if` y el `label` de un campo `hidden`. Van en un solo idioma, el que quiera recibir el cliente (normalmente el principal), y solo se traduce el `label` visible. `sh do content-check` avisa, en proyectos con varios idiomas, de un `name` escrito con `{{ get }}` y de opciones cuya etiqueta traducida acabaría en el envío. **Acción:** dar a esas opciones una `key` con el texto del idioma de envío (para `checks`, `Campo ➡️ Opción` si se quiere conservar la columna que ya se recibe).
- **`remap` con `*`.** `from: boxes.*.a` + `to: boxes.*.b` se aplica ahora caja a caja. Antes los valores se juntaban en una lista sin huecos: si una caja no tenía `a`, los valores siguientes caían en la caja anterior, y un valor que fuera una lista (`links`) se aplanaba.
- **Norma.** `AGENTS.md` y `README-ROOT.md` explican cómo combinar `get` con `remap` (copiar, mover, borrar, rutas anidadas, `*`; sin índices numéricos) y las claves de formulario. Ejemplo: `_examples/data/section/editable-team.yml`.

## 14.41.1 — 2026-12-04 — Anclas de sección con `get` y precisiones de la norma

**Impacto:** proyectos cuya primera caja de una sección lee `title` o `hanchor` con `get` y que no fijan `id` (cambio visible en los anclas).

- **Anclas.** El id automático de una sección (`#servicios`) se calculaba con el título de la primera caja antes de aplicar su `get`. Si el título venía del contenido, el id caía en el nombre del archivo (`#galeria-videos`), y en las páginas traducidas el ancla salía en el idioma por defecto. Ahora se aplica el `get` de la primera caja antes, igual que con un título escrito: el ancla sigue al texto de cada idioma (`#features` en inglés, `#caracteristicas` en español). **Acción:** si un ancla de una sección así debe conservarse (enlaces externos a `#…`), fija `id` en la sección. Los enlaces del menú se generan solos.
- **Norma.** `get` solo se aplica en secciones y cajas. Dentro de enlaces, campos de formulario, opciones, reseñas o FAQ se mueve la lista entera desde la caja o se escribe `{{ get x }}` en el texto (funciona en cualquier campo; `{{< get x >}}` solo en `md`). `name`, `show_if` y `req_if` de los formularios no se traducen; se traduce `label`. `sh do content-check` cuenta también `hanchor`.

## 14.41.0 — 2026-12-03 — El texto va en el contenido: norma y aviso `sh do content-check`

**Impacto:** todos los proyectos que tengan texto escrito en `data/section/`, en el `tpl` de `data/types/`/`data/defaults.yml` o en `tpl.sections` de las páginas. No cambia nada de lo que se pinta.

- **Norma** (`AGENTS.md` raíz, «Authored content placement»; `README-ROOT.md`, «Dónde va el texto»): las secciones y plantillas solo llevan diseño. Todo texto visible va en el front matter de su página `.<idioma>.md` o, si es común, en `content/global.<idioma>.yml`; la sección lo lee con `get` o `{{ get x }}`, y cada campo se declara en `data/customs.yml` (claves en inglés agrupadas por sección, etiquetas en el idioma del CMS, `var` siempre que sirva). Los datos de contacto salen de `org`. Ejemplo copiable: `_examples/data/section/editable-content.yml` + `_examples/content/single/contenido-editable.es.md`.
- **Aviso:** `sh do content-check` (`--all` para verlos todos, `--strict` para salir con error) lista esos textos. También se muestra en `sh do check`, al final de `sh do update` y, resumido, antes de `sh do up`. Por ahora solo avisa.
- **Acción:** mover cada texto que liste a su página o al global, leerlo con `get` y declararlo en `data/customs.yml`. Compilar antes y después y comparar el HTML de `public/`: debe salir igual. Con varios idiomas, no dejar textos de reserva en la sección (`get` solo sustituye si encuentra valor) ni traducir copiando secciones en `tpl.sections` de la página traducida.

## 14.40.0 — 2026-12-03 — Hero sin margen negativo, menú outline, estrellas, figuras flotantes y avisos de restos antiguos

**Impacto:** todos los proyectos (cambio visual en el hero). El resto son correcciones que permiten quitar CSS propio.

- **Hero.** El hero ya no sube con un margen negativo. Antes, sin menú o con menú transparente sin logo, el relleno
  extra (`--pt-extra`, 2em ≈ 36 px) se anulaba con un margen igual y el contenido quedaba 2em más arriba que en el
  tema anterior. Ahora el hero baja esos 2em (el contenido centrado, la mitad). **Acción:** quitar del
  `assets/_custom.scss` el parche `.section--hero { margin-top: 0 }` si existe y revisar la cabecera de la home.
- **Menú con botones outline** (`styles.btns.outline: true`): el elemento activo del menú usaba el color del fondo
  (blanco sobre menú blanco). Ahora usa el de contraste. **Acción:** quitar parches como
  `.menu.bg-white .menu__btn { --active: … }`.
- **Estrellas de reseñas** siempre rellenas, aunque `icons.fill` sea `false`. **Acción:** quitar parches de
  `.review__star { font-variation-settings: "FILL" 1 … }`.
- **Figuras flotantes** (`![float]`, `![float-right]` en Markdown): el texto ya rodea la foto en escritorio (el
  envoltorio `.img` era un contexto de formato y contenía el flotante). **Acción:** quitar parches con
  `.md__fig--float .img { display: contents }`.
- **SVG servidos como `<img>`** (los del mapa de SVG, `svg-src`): ya no colapsan a 0 px dentro de cajas que se ajustan
  al contenido (pie, columnas). **Acción:** quitar parches como `.img:has(> img) { width: 100% }`.
- **`dots`** acepta `il` además de `icon` (el ejemplo y los datos antiguos usaban `il`).
- **Secciones con `file:` inexistente** y sin contenido propio ya no pintan una franja vacía: se omiten con un aviso.
- **Schema.org:** los nombres de los servicios de `org.services` salen sin HTML (`<br>`), y un servicio sin `area`
  usa las `areas` de la organización.
- **`do` raíz antiguo** (`./core/do $@`, que partía los argumentos con espacios, como `--project "Bravo Training"`):
  `sh do root-docs` (y por tanto `sh do update`) lo sustituye por el envoltorio universal.
- **Restos de temas antiguos:** `sh do check` y el final de `sh do update` avisan (sin cambiar nada) de horarios
  (`days`/`hours`) caídos en `links`, enlaces `type: br`, `menu_button` y selectores del tema viejo en
  `assets/_custom.scss` (`.section__icon`, `#principal`, `.column`, `.image__inner`…).

**Automatización:** ninguna salvo el `do` raíz.
**Validación:** la cabecera de la home queda donde estaba en el tema anterior; el menú activo, las estrellas, las
figuras flotantes y los SVG del pie se ven sin el CSS propio retirado; `sh do check` no muestra avisos de restos.

## 14.39.0 — 2026-12-02 — Envío por tramos de peso, países de la UE, aviso por producto y conceptos libres

**Impacto:** solo proyectos con comercio. Todo es opcional y compatible: sin las claves nuevas, nada cambia.

- **Tramos de peso en el envío.** El `shipping` de un destino o de una zona (`zones`, 14.35) acepta `weight_tiers` en
  lugar de `amount`: una lista de `{ up_to_kg, amount }` de menor a mayor. Manda el primer tramo cuyo límite cubre el
  peso embalado del pedido (`commerce_weight_kg` × cantidad); el límite es inclusivo (2 kg exactos son del tramo de 2).
  Por encima del último tramo, o con algún producto sin peso, el pedido va a presupuesto (`shipping_quote_required`),
  como con `max_weight_kg`. `weight_tiers` no se combina con `amount` ni con `max_weight_kg` (el build lo rechaza); sí
  con `max_units`. El carrito muestra el importe del tramo que calcula el servidor.
- **Los 27 países de la UE.** `totals_policy.destinations` admite ahora AT, BE, BG, CY, CZ, DE, DK, EE, ES, FI, FR, GR,
  HR, HU, IE, IT, LT, LU, LV, MT, NL, PL, PT, RO, SE, SI y SK, cada uno con su formato de código postal (el webhook lo
  comprueba igual que en España). Un país fuera de esa lista detiene el build con
  `invalid_totals_policy_country_not_supported_XX`. Para no repetir la misma regla 26 veces, usa un ancla YAML
  (`FR: &ue` … `DE: *ue`). `default_country` (opcional) es el país que el carrito propone; los demás salen por orden
  alfabético de su nombre. Las proformas siguen comprobando solo los códigos de España, Francia y Portugal.
- **Aviso por producto** (`commerce_notice`, campo «Aviso de compra» del CMS, traducible, markdown con negrita y
  enlaces): sale junto al botón de compra de la ficha y en el carrito bajo la línea de ese producto. Sin el campo, nada.
- **Conceptos libres en las proformas.** El editor tiene un botón propio «Añadir concepto libre» junto a «Añadir
  producto» (antes era la opción «Otro concepto» escondida en el buscador). La línea libre lleva concepto, cantidad y
  precio propios y el IVA de la proforma; en la factura sale con su texto, sin `item_label`.

```yaml
totals_policy:
  version: tienda-2026-12
  default_country: ES
  destinations:
    ES:
      tax: { mode: inclusive, rate_percent: 21 }
      shipping: { amount: 6, tax: { mode: inclusive, rate_percent: 21 } }
      zones:
        - name: canarias-ceuta-melilla
          postal_prefixes: ['35', '38', '51', '52']
          tax: { mode: exempt, remove_included_percent: 21 }
          shipping:
            tax: { mode: exempt }
            weight_tiers:
              - { up_to_kg: 2, amount: 13 }
              - { up_to_kg: 5, amount: 37 }
              - { up_to_kg: 10, amount: 46 }
    FR: &ue
      tax: { mode: inclusive, rate_percent: 21 }
      shipping: { amount: 13, tax: { mode: inclusive, rate_percent: 21 } }
    DE: *ue
```

**Acciones obligatorias:** ninguna. Si añades países o tramos, cambia `totals_policy.version` y
`checkout_legal_version`, y actualiza las condiciones de venta y las notas del carrito.

**Validación:** `POST /api/commerce/quote` devuelve el envío del tramo según el peso y 409 `shipping_quote_required`
por encima del último; un código postal de un país de la UE se cotiza con su regla; la ficha con `commerce_notice`
muestra el aviso y el carrito lo repite bajo la línea; en Pedidos → Presupuestos, «Añadir concepto libre» crea una
línea sin producto que sale en el PDF.

## 14.38.0 — 2026-12-02 — Aviso de compra a medias con un solo campo

**Impacto:** solo proyectos con `abandoned_recovery.enabled`. El carrito deja de mostrar la casilla «Guárdame el carrito y
avísame…» que desplegaba el correo: ahora hay **un único campo de correo opcional**, vacío, cuya etiqueta explica su única
finalidad («Tu correo (opcional): si no terminas la compra, te mandamos una vez el enlace para acabarla») y que enlaza
debajo a la sección de privacidad (`/privacidad/#aviso-compra-a-medias`, ancla fija que pone el shortcode
`commerce-privacy`). Escribir un correo válido es el acto afirmativo del consentimiento (art. 21 LSSI y art. 6.1.a RGPD):
se guarda igual que antes (versión del texto y fecha) y Stripe lo recibe como `customer_email`. Vacío, no se guarda nada.
Mal escrito, el carrito lo avisa junto al campo, se detiene una vez al pulsar pagar y, si se vuelve a pulsar, paga sin
aviso. Una casilla obligatoria no valdría (el consentimiento no sería libre, art. 7.4 RGPD) y pedir en la web los datos
que pide Stripe haría perder el autocompletado de Apple Pay, Google Pay y Link.

`consent_text` conserva su nombre y su formato (string o mapa por idioma), pero ahora es la **etiqueta del campo**: si lo
tenías personalizado con la frase de una casilla, reescríbelo para que diga que el correo es opcional y para qué sirve. El
texto por defecto está en los seis idiomas. El panel «Pedidos» dice «Si el comprador dejó su correo…» y «No dejó su
correo» en lugar de hablar de la casilla.

```yaml
abandoned_recovery:
  enabled: true
  consent_version: recovery-2026-12-02  # nueva versión: el texto que se acepta ha cambiado
  consent_text:                         # opcional; etiqueta del campo; por defecto, la del motor (seis idiomas)
    es: "Tu correo (opcional): si no terminas la compra, te mandamos una vez el enlace para acabarla"
```

**Acciones obligatorias:** ninguna. Recomendado si usas la opción: cambia `consent_version` (el texto aceptado es otro),
revisa `consent_text` si lo personalizaste y regenera la política de privacidad (el shortcode ya describe el campo). Si tu
política no usa el shortcode, describe el campo a mano y pon el ancla `{#aviso-compra-a-medias}` en su título.

Además: `sh do update` sin terminal interactiva (agente, cron, `ssh` sin `-t`) pasa solo a modo no interactivo
(`CI=true`), así que ya no hace falta `CI=true sh do update` para que pnpm reemplace `node_modules`.

**Validación:** el carrito muestra el campo (sin casilla) en el cajón y en la página del carrito; con un correo, el pago
abierto aparece en «Sin pagar» con ese correo; sin correo, sin datos.

## 14.37.0 — 2026-12-01 — Recuperación de compras a medias

**Impacto:** opción nueva del comercio, `abandoned_recovery` en `data/commerce.yml`; sin ella nada cambia, salvo la
migración D1 `commerce/0014_checkout_recovery.sql` (tabla vacía; la aplica el CI). Con la opción, el carrito muestra una
casilla desmarcada («Guárdame el carrito y avísame por correo si no termino la compra») que despliega un campo de
correo. Solo con la casilla marcada, el correo se guarda en D1 (con la versión del texto y la fecha), Stripe lo recibe ya
escrito (`customer_email`) y la sesión se crea con `after_expiration[recovery][enabled]`. Si caduca sin pagar, el webhook
`checkout.session.expired` guarda el enlace de recuperación de Stripe (válido 30 días) y encola un único aviso
`buyer.recovery` al comprador, en el idioma de la compra, con el resumen del carrito, el botón para terminarla y
`Reply-To` a la tienda. No se envía si el pedido se pagó, si ese correo pagó otro pedido después, si recibió otro aviso en
los últimos 7 días o si se dio de baja de los contactos. El panel «Pedidos», filtro «Sin pagar», muestra el correo, el
permiso y el estado del aviso; el aviso de pedido pagado al vendedor dice si la venta llegó tras el aviso. Un pago hecho
desde el enlace (sesión nueva de Stripe con `recovered_from`) se aplica al mismo pedido.

Por qué no se usa la casilla de Stripe: `consent_collection[promotions]` solo existe para cuentas y clientes de EE. UU.;
con una cuenta europea Stripe rechaza la sesión («not available in your country») y, sin ese permiso, no devuelve el
correo de una sesión caducada. Por eso el motor pide el correo y el permiso en el carrito.

```yaml
abandoned_recovery:
  enabled: true
  consent_version: recovery-2026-12-01  # versión del texto de la casilla: cámbiala al editarlo
  consent_text:                         # opcional; por defecto, el del motor (es/en)
    es: "Guárdame el carrito y avísame por correo si no termino la compra (un solo aviso)"
  expires_after_minutes: 1440           # opcional, 30–1440: lo que dura el pago abierto (y la reserva de stock)
  delay_minutes: 0                      # opcional, 0–10080: espera tras la caducidad antes de enviar el aviso
  retention_days: 30                    # opcional, 7–365: después se borran el correo y el enlace
privacy_retention:
  recovery: "30 días desde la caducidad del pago o el aviso"  # opcional; por defecto se escribe con retention_days
```

**Acciones obligatorias:** ninguna. Para activarla: añade la clave, revisa la política de privacidad (el shortcode
`commerce-privacy` añade la sección «Aviso si no termina la compra»; si la política no usa el shortcode, añade el
tratamiento a mano) y comprueba que el webhook de Stripe incluye `checkout.session.expired` (ya era obligatorio). No hace
falta nada en el panel de Stripe.

**Validación:** en el carrito, marcar la casilla muestra el campo de correo; con la casilla y sin correo válido no deja
pagar. Tras pagar una prueba o dejar caducar una sesión de prueba, «Sin pagar» muestra el correo y «Enviado».

## 14.36.0 — 2026-12-01 — Proformas a medias, buscador de productos y enlaces a la ruta del CMS

**Impacto:** panel «Pedidos» y correos de avisos, sin cambios de configuración ni migraciones D1. (1) Una proforma se
guarda como borrador con cualquier dato vacío (solo el nombre, sin correo, sin líneas o con cantidad 0); enviar, ver el
PDF o marcar la transferencia exigen nombre, correo válido y líneas con concepto y cantidad (y la dirección, para la
transferencia). Cuando falta algo, el Worker responde `quote_incomplete` con la lista `fields` y el editor marca esos
campos y los nombra; un valor mal escrito (p. ej. un importe) también dice cuál es. (2) El producto de cada línea se
elige con un buscador por nombre o código que muestra el código del producto (`commerce_code`, o el SKU si no hay),
ordenado por nombre, por el orden del catálogo (`weight` de la ficha, que el catálogo guarda como `position`) o por
código. (3) La lista de pedidos muestra solo los pagados (o reembolsados); los pagos que alguien abrió y no terminó
(pendientes, fallidos o caducados) pasan al filtro «Sin pagar». La API acepta `scope=paid|unpaid` (sin él, todo, como
antes) y la descarga CSV del panel usa `scope=paid`. (4) Los enlaces de los correos apuntan a la ruta del CMS:
`/admin/#/pages/orders` (avisos de pedidos), `/admin/#/pages/orders?quote=<id>` (solicitudes de presupuesto) y
`/admin/#/pages/forms` (adjuntos grandes de formularios), para que se abran con la barra lateral, el tema y el inicio
de sesión del CMS. El panel lee `quote` de la ruta del CMS (ventana padre) y sigue aceptando `/admin/orders/#quote=<id>`.

**Acciones obligatorias:** ninguna.

**Validación:** en Pedidos → Presupuestos, «Proforma sin solicitud» con solo el nombre se guarda; «Enviar al cliente»
marca Correo y las líneas que faltan. El buscador de la línea encuentra un producto por su código. En Pedidos no aparecen
pagos sin terminar salvo en «Sin pagar». `https://<sitio>/admin/#/pages/orders` abre Pedidos dentro del CMS.

## 14.35.0 — 2026-12-01 — Zonas por código postal y presupuesto del carrito en el CMS

**Impacto:** dos opciones nuevas del comercio, ambas opcionales; sin ellas nada cambia. (1) `zones` dentro de un destino
de `totals_policy`: prefijos postales de un país con su propio IVA y envío (p. ej. Canarias, Ceuta y Melilla), y
`remove_included_percent` en un `tax` para cobrar sin IVA unos precios que lo incluyen (22,90 € con el 21 % → 18,93 €
exento). La cotización, el pedido, Stripe, la factura y la comprobación del webhook usan la zona; una dirección de Stripe
fuera de la zona cotizada queda en revisión como hasta ahora. (2) `data/commerce_quote.yml`, editable en el CMS
(«Ajustes → Presupuesto del carrito»): si se ofrece el formulario de presupuesto del carrito, cuándo aparece el botón
(siempre, más de N unidades, más de X kg, prefijos postales) y qué campos pide. Si el archivo dice `enabled`, manda
sobre `cart_quote`; `cart_quote: true` sin archivo funciona igual que antes. Además: el editor de proformas, con
«Exento de IVA» y una tienda con IVA incluido, pone a los productos del catálogo su precio sin IVA; y `sh do update`
ya no quita el `schedule` del espejo de Netlify del workflow cuando aún no hay dependencias instaladas.

**Acciones obligatorias:** ninguna. Opcional: pasar destinos de `excluded_postal_prefixes` a una zona y mover
`cart_quote` a `data/commerce_quote.yml`.

**Validación:** con una zona sin IVA, la cotización de un código postal de la zona da el total sin IVA y el carrito muestra
«IVA descontado»; el pedido de prueba cobra ese total y su factura sale exenta con `invoice.exempt_note`. Con
`enabled: false` en `data/commerce_quote.yml`, el carrito no muestra «Solicitar presupuesto».
## 14.34.0 — 2026-12-01 — Pedidos: detalle a un lado y cargas visibles

**Impacto:** solo el panel «Pedidos» del CMS (`/admin/orders/`), sin cambios de datos ni de configuración. La lista
(pedidos, presupuestos, contactos) ocupa todo el ancho; el detalle de un pedido o el editor de una proforma se abre a un
lado solo al elegirlo, con el ancho que pide su contenido (en móvil, a pantalla completa con «Volver»), y se cierra con
la ✕ o con Esc, devolviendo el foco a su fila. Cada carga muestra el spinner de Formularios (la lista se atenúa) y las
acciones que esperan al Worker (guardar, enviar, fabricar, enviar el pedido, reembolsar, descargas) giran el botón
«Actualizar» y bloquean el panel hasta terminar. La pestaña y el filtro activos se marcan; las filas se abren con Intro.
Si guardar una proforma falla, lo escrito se conserva.

**Acciones obligatorias:** ninguna.

**Validación:** en `/admin/orders/`, sin selección la lista llena la pantalla; al elegir un pedido aparece a la derecha y
Esc lo cierra; al cambiar de pestaña o filtro se ve el spinner.

## 14.33.0 — 2026-12-01 — Código del producto, teléfono obligatorio y enlace a Pedidos

**Impacto:** tres opciones nuevas del comercio, todas opcionales. (1) Campo `commerce_code` en cada producto (CMS:
«Código del producto»): el código interno del titular. El concepto de la factura acepta `{code}` en `invoice.item_label`;
si el producto no tiene código, `{code}` usa el SKU. El código queda guardado en cada pedido nuevo y en las líneas de
catálogo de las proformas; las facturas ya emitidas no cambian. (2) `checkout_phone: true` en `data/commerce.yml`: Stripe
Checkout exige el teléfono del comprador y explica junto a la dirección que es para la empresa de reparto; el formulario
de presupuesto del carrito también lo exige. (3) Con `admin_panel: true`, el aviso de pedido al vendedor termina con el
enlace «Abrir Pedidos» (`https://<sitio>/admin/orders/`).

**Acciones obligatorias:** ninguna. Opcional: rellenar `commerce_code`, cambiar `item_label` a algo como
`"Venta material 3D ({code}) {name}"` y añadir `checkout_phone: true`.

**Validación:** un pedido nuevo de un producto con código muestra ese código en la factura; la página de pago de Stripe
pide el teléfono con el aviso; el aviso de pedido trae el enlace a Pedidos.

## 14.32.1 — 2026-11-30 — Remitente `forms@`

**Impacto:** el remitente por defecto del correo del sitio pasa de `formularios@` a `forms@`. Afecta a la cuenta
compartida (`forms@sends.seacomoseo.com`) y a Cloudflare (`MAIL_CLOUDFLARE: forms@<dominio>`, que `sh do new --only
mail` escribe en `hugo.yml`).

**Acciones obligatorias:** en los proyectos que ya tienen `MAIL_SHARED`, ejecutar `sh do new --only mail --rotate
--apply`: crea la clave nueva con el remitente `forms@` y borra la anterior. Si `hugo.yml` tiene `MAIL_CLOUDFLARE:
formularios@…`, cambiarlo a `forms@…`; el paso lo respeta y solo avisa. Los avisos que estén en cola con el remitente
anterior quedan retenidos (`authority_drift`) y se liberan desde el panel.

**Validación:** en «Correo», la cuenta compartida muestra `forms@sends.seacomoseo.com`, y una prueba de formulario a
achucore llega con ese remitente.

## 14.32.0 — 2026-11-30 — Correo por defecto: Cloudflare, Resend y cuentas de respaldo

**Impacto:** el correo del sitio admite dos proveedores nuevos y una cadena de respaldo. `cloudflare` envía con
Cloudflare Email Sending desde el dominio del propio proyecto (binding `MAIL_SEND`, que el build añade cuando
`params.worker_vars.MAIL_CLOUDFLARE` tiene el remitente). `resend` funciona como cuenta del panel o del secreto
`MAIL_SHARED`, que guarda las cuentas compartidas. Si la cuenta elegida no puede enviar y se sabe que no salió nada, el
envío pasa a la siguiente cuenta: primero la cuenta elegida en el CMS, luego Cloudflare, luego la compartida y, por
último, `FORMS_GMAIL_DEFAULT`. Una respuesta ambigua nunca pasa a otra cuenta. En los proyectos con cadena, los
archivos grandes van al Drive de `FORMS_GMAIL_DEFAULT` si nadie eligió otro. Sin cadena, nada cambia. La migración D1
`0010_mail_fallback.sql` añade `forms_jobs.sent_via`, donde queda la cuenta de respaldo que envió.

**Acciones obligatorias:** ninguna. Para activar el correo por defecto en un proyecto, `sh do new --only cloudflare,mail
--apply`. Añadir `--verify-mails` solo con el permiso del cliente, porque Cloudflare le envía un correo de verificación.
El paso escribe `MAIL_CLOUDFLARE` en `hugo.yml`, que hay que publicar.

**Validación:** en «Correo» aparecen las cuentas `cloudflare` y la compartida con el distintivo «Respaldo automático».
Una prueba de formulario a una dirección verificada sale por Cloudflare, y a una no verificada sale por la compartida
(el detalle del envío lo indica).

## 14.31.1 — 2026-11-28 — Histórico de formularios con filas sin fecha

**Impacto:** `sh do new --only forms-history` abortaba con `bad_timestamp:` si una fila de la hoja antigua no tenía
`Timestamp` (edición a mano). Ahora la fila se importa con la hora de la fila anterior (o de la siguiente si es la
primera) y lleva `timestamp:estimated` en sus motivos.

**Acciones obligatorias:** ninguna. Repetir el paso `forms-history` en los proyectos donde falló.

**Validación:** el paso termina con «histórico importado» y el número de envíos coincide con las filas de la pestaña.

## 14.31.0 — 2026-11-28 — Fecha y hora nativas y detalles del visto bueno

**Impacto:**

- Los campos `type: date` y `type: time` de los formularios son ya `<input type="date|time">` nativos: selector de
  calendario o rueda de hora del sistema (también en iPhone), validación y teclado propios, y un clic en cualquier punto
  del campo abre el selector. Mientras están vacíos se ve su placeholder (o la etiqueta flotante en reposo) igual que en
  los campos de texto; en iOS ya no se centran, no encogen ni pintan su propia caja. El valor que llega es ISO
  (`2026-12-24`, `17:30`).
- Los enlaces con un icono y sin texto (p. ej. el del mapa del sitio del pie) ya no llevan `icon--left`/`icon--right`.
- Los bloques antiguos del título de un enlace (`"[dark-dot]"`, `"[nofollow light-dot-sm]"`, `"Texto [noindex]"`)
  se reescriben en el proyecto a la forma actual, la que escribe el CMS: llaves, tokens separados por espacios y
  `lock` en lugar de `nofollow`/`noindex` (`"{dark dot}"`, `"{lock light dot sm}"`, `"Texto {lock}"`). El motor
  sigue leyendo la forma antigua (también con guiones) por si queda alguna, pero ningún proyecto debe conservarla.
- La atribución de los mapas queda en «Leaflet | © OpenStreetMap», sin «contributors».
- Las imágenes SVG del sprite combinado que se recortan («cover»: fondos, proporción fija o disco) usan una vista gemela
  `-cover` con `slice`, así que vuelven a cubrir su caja; los logos siguen con `meet` (14.29.1) sin deformarse.
- Las comillas de `.quotes` y `.aquotes` (apertura y cierre) son `inline-block`: la de apertura vuelve a girarse.

**Acciones obligatorias:** ninguna manual: `sh do update` reescribe los títulos de enlace.

**Automatización:** `core/scripts/migrations/14.31.0-link-title-blocks.js` (idempotente; `--check` solo informa;
avisa de los bloques entre corchetes con tokens desconocidos, que deja como están).

**Opcional:** los proyectos que pusieron `type: text` en campos de fecha u hora para evitar el aspecto anterior en
iPhone pueden volver a `type: date` o `type: time`.

**Validación:** `grep -rnE '\]\([^)]*\[[a-z0-9: -]+\]["\x27]\)' content data hugo.yml` no encuentra nada; en
iPhone y en escritorio, un campo de fecha vacío muestra su placeholder o etiqueta como los demás,
abre el calendario al tocarlo y deja el valor alineado a la izquierda con la misma altura que el resto.

## 14.30.1 — 2026-11-28 — Ayuda del campo de medidas

**Impacto:** la ayuda de «Medidas de la caja» de 14.30.0 rompía el YAML del CMS y el build. Corregida.

**Acciones obligatorias:** ninguna; actualizar desde 14.30.0.

**Validación:** el proyecto compila.

## 14.30.0 — 2026-11-28 — Embalaje en Pedidos y proformas

**Impacto:** el panel «Pedidos» muestra bajo cada artículo el peso por unidad y las medidas del producto
(`commerce_weight_kg` y `commerce_dimensions_cm` del catálogo actual) y el peso total del pedido. El editor de proformas
lo muestra bajo el concepto de cada línea de catálogo, con el peso total. Los productos sin esos campos no muestran nada.

**Acciones obligatorias:** ninguna. Opcional: rellenar peso y medidas de los productos que no los tengan.

**Validación:** un pedido con productos que tienen peso y medidas los muestra en su detalle, y el peso total cuadra.

## 14.29.3 — 2026-11-28 — Iconos de la página 404

**Impacto:** los iconos de Material Symbols que solo usa la página 404 (p. ej. `cancel`) no entraban en el subconjunto
de la fuente, porque `site.Pages` no incluye la 404, y se veía su primera letra («C») en su lugar. El motor suma ahora
la 404 al juntar iconos y SVG de todas las páginas.

**Acciones obligatorias:** ninguna.

**Validación:** el icono de la cabecera de `/404` se ve como icono, no como letra.

## 14.29.2 — 2026-11-27 — Ningún proyecto usa Apps Script por defecto

**Impacto:** ninguno en proyectos ya actualizados. La migración 14.18.0 deja de fijar `inputs.action` al Apps Script
compartido: un proyecto que se actualice desde una versión anterior a 14.18.0 envía sus formularios al Worker del
proyecto, como cualquier proyecto nuevo. Apps Script solo se usa si alguien pone su URL a mano en `form.action`
(o en el `action` de un formulario) de forma voluntaria. Antes de publicar un proyecto que viene de Apps Script,
configura su Worker y su correo (`sh do new`).

**Acciones obligatorias:** ninguna. Si un proyecto aún tiene la URL del Apps Script compartido en `data/styles.yml`,
quítala cuando su Worker esté listo.

## 14.29.1 — 2026-11-27 — Logos SVG en `<img>` deformados

**Impacto:** los SVG que se pintan como `<img>` desde el sprite combinado (`map.*.svg#sansoul-image-view-…`) se
estiraban: el navegador da a esa imagen una caja por defecto (2:1 en Chrome) y la vista heredaba
`preserveAspectRatio="none"` de la raíz, así que los logos anchos salían altos (p. ej. Areas y Roencar en dobbox). Cada
vista pasa a `xMidYMid meet` y las imágenes se colocan en diagonal, de modo que el margen sobrante nunca muestra otro logo.

**Acciones obligatorias:** ninguna.

**Validación:** los logos que salen como `<img>` desde el sprite conservan su proporción y no asoma ningún logo vecino.

## 14.29.0 — 2026-11-27 — Reembolsos: cancelación del pedido y factura rectificativa automática

**Impacto:** ninguno si no haces nada. Migración D1 nueva `commerce/0013_full_refund_cancels` (el CI la aplica). Solo afecta a proyectos con comercio.

1. **Reembolso total = pedido cancelado** si aún no se ha enviado, también en «En fabricación»: sale de las listas de trabajo y
   devuelve sus unidades (`held` y `committed`). `cancel-partial` también devuelve las `committed`. La migración repara los pedidos
   reembolsados del todo que se quedaron en fabricación. Un pedido enviado conserva su estado.
2. **Factura rectificativa automática** por cada reembolso (total o parcial), serie `credit_prefix` (por defecto `R` + `prefix`):
   adjunta al aviso de la tienda, copia en Drive con `drive_archive` y correo a la compradora si recibe facturas (`buyer_invoice`).
   Botón «Descargar rectificativa» en Pedidos; también emite la de reembolsos anteriores a esta versión.
3. **Panel**: tras «Reembolsar» espera la confirmación de Stripe con el formulario oculto (sin segundo clic sobre un pedido aún
   «Pagado») y un pedido ya reembolsado responde `refund_already_done` con un mensaje claro.

**Acciones obligatorias:** ninguna. Si la tienda emitía rectificativas a mano, deja de hacerlo para no duplicar números.

## 14.28.1 — 2026-11-27 — Divisores: el grupo de baldosas se pintaba dos veces

**Impacto:** desde la 13.7.0 (sprites por uso), cada divisor pintaba su grupo de baldosas dos veces (en el árbol visible
y con `<use>`), así que las capas con `opacity` se veían más opacas (0,8 → ≈0,96; 0,5 → 0,75): divisores más oscuros
que antes. Afecta a los 26 divisores con transparencias (`squares`, `tilt-op-alt`, `waves-op`…). El grupo pasa a
`<defs>` y se pinta una sola vez, como antes de la 13.7.0.

**Acciones obligatorias:** ninguna.

**Validación:** comparar los divisores con transparencias con la web publicada antes de la migración.

## 14.28.0 — 2026-11-27 — Color de las flechas del carrusel desde `btn` y token heredado `noindex`

**Impacto:** dos regresiones de los proyectos que vienen de versiones antiguas.

1. Hasta la 13.7.0, las flechas y los puntos de un carrusel tomaban el color del `btn` de su bloque (`box` o `review`);
   desde entonces las flechas usan `arrows` y `btn` solo colorea los botones de las cajas, así que esos carruseles
   pasaron a `cta` sin avisar. La migración automática añade `arrows: <color>` justo después de `btn` **solo** en los
   bloques que tienen su propio `slider: true`, su propio `btn` con un color distinto de `cta` y ningún `arrows`. Los
   bloques sin carrusel activo no se tocan y `btn` se conserva. No cambia: `data/styles.yml` (sus valores globales
   llegaron en la 14.19.0 y nunca colorearon flechas), los tipos de bloque con `arrows` global en `data/styles.yml`,
   los mapas en una línea (`box: { … }`) y `arrows: float` (ahora siempre `cta`); los tres últimos se avisan para
   revisarlos a mano. Los puntos (`pips`) siguen siempre en `cta`: su color antiguo no se puede recuperar.
2. El token heredado `noindex` en el título de un enlace (`"[noindex light]"`) no se reconocía y anulaba todo el bloque
   (color incluido). Ahora se lee como `lock`, igual que `nofollow`, en el render y en el CMS (que al guardar escribe
   `{light lock}`). No se reescriben archivos.

**Acciones obligatorias:** ninguna.

**Automatización:** `core/scripts/migrations/14.28.0-slider-arrows.js` (idempotente; `--check` solo informa).

**Validación:** revisar el diff (una línea `arrows:` por carrusel) y comparar los carruseles y los botones con
`noindex` con la web publicada.

## 14.27.0 — 2026-11-27 — `sh do new --production`: un solo host canónico y 301 desde el otro

**Impacto:** con el Worker sirviendo el dominio, `sh do new --production` ya no pone el dominio y `www` como dominios
propios del Worker (los dos respondían 200: contenido duplicado). Ahora el host canónico es el de `baseURL` (sin www,
salvo que `baseURL` lleve `www.`, como moverepilatestraining.es); solo ese va al Worker, y el otro responde 301 al
canónico conservando ruta y query: registro `AAAA 100::` con proxy y una regla de redirección única de la zona
(`http_request_dynamic_redirect`). Si el otro host ya era dominio del Worker, se quita. Una regla hecha a mano para el
mismo host se adopta, no se duplica; las demás reglas de la zona se conservan; un registro sin proxy no se sobrescribe
(queda como tarea manual). Con espejo de Netlify no cambia nada. Además, si la zona existe en dos cuentas (mudanza en
curso), el paso `cloudflare` se detiene y pide `--cf-account` en vez de elegir la primera.

**Acciones obligatorias:** ninguna. En los proyectos que ya estén en producción con el Worker sirviendo el dominio,
repetir `sh do new --only cloudflare --production` (plan) y, si propone cambios, `--apply`; comprobar con
`curl -sI https://www.<dominio>/` (301 y `location` correcto) y el dominio canónico (200). El token necesita
«Redirección única · Editar» y «DNS · Editar» en la zona.

## 14.26.0 — 2026-11-26 — Formularios de páginas estáticas, cuenta de Cloudflare sin ambigüedad y panel de Correo

**Impacto:** compatible. Tres cambios:

1. **`params.static_forms`** (opcional, en `hugo.yml`): declara el formulario de una página estática que Hugo no
   renderiza (una landing generada aparte) para que el Worker del proyecto lo acepte con destinatarios, asunto y
   campos del servidor. Ver `layouts/partials/files/forms-static.html`. La página envía a `/api/forms/submit` con
   `_form` (el `id`), `_page` (la `page`), `_submission_id` y `_gotcha`.
2. **`sh do new`**: si el nombre del Worker (`site` es habitual) existe en varias cuentas de Cloudflare, ya no elige
   la primera: se detiene y pide `--cf-account` (o `--project` con el nombre exacto de la cuenta). Antes podía escribir
   secretos en el Worker de otro cliente.
3. **Panel «Correo»:** si `FORMS_GMAIL_DEFAULT` nombra una cuenta que ya aparece en la lista, la cuenta por defecto no
   se ofrece dos veces.

**Acciones obligatorias:** ninguna. **En cada migración de un proyecto con formularios** (criterio de Loren,
2026-11-26) ejecutar también el paso `forms-history`, que copia el histórico de la hoja central a la D1:
`sh do new --only cloudflare,forms-history --apply` (repetir es seguro; no envía nada).

## 14.25.2 — 2026-11-26 — Espejo de Netlify: sin límite horario en el plan Free antiguo

**Impacto:** ninguno en los proyectos. En las cuentas de Netlify con plan Free antiguo (`credit_features` desactivado) el
espejo ya no espera una hora entre despliegues: cada commit se publica en su propia ejecución. Los planes con créditos y
las cuentas cuyo plan no se puede leer mantienen el límite de un despliegue por hora y sitio y el de 15 por equipo.

**Acciones obligatorias:** ninguna.

## 14.25.1 — 2026-11-26 — Títulos con icono lateral y línea: ya no se aplastan en vertical

**Impacto:** ninguno que requiera cambios. Un título con `icon_pos: side` y `line: true` repartía el ancho entre icono,
texto y la barra decorativa, y el texto quedaba letra a letra en vertical. Ahora la barra va en su propia fila. Si un
proyecto lo había parcheado en su `assets/_custom.scss`, puede quitar ese parche.

**Acciones obligatorias:** ninguna.

## 14.25.0 — 2026-11-26 — `sh do new` deja listo «Conectar Gmail»

**Impacto:** ninguno en el sitio. Nuevo paso `gmail` de `sh do new`: guarda en el Worker los secretos del botón
«Conectar Gmail» (`FORMS_GOOGLE_CLIENT_ID`, `FORMS_GOOGLE_CLIENT_SECRET`, `FORMS_GRANT_KEY`) si faltan, sin sustituir
nunca una `FORMS_GRANT_KEY` existente, y recuerda la URI de retorno del cliente OAuth.

**Acciones obligatorias:** en cada proyecto con Worker, `sh do new --only cloudflare,gmail --apply` (repetir es seguro).

## 14.24.0 — 2026-11-26 — Iconos del mapa en producción, alias de formularios y rutas heredadas en el espejo Netlify

**Impacto:** compatible; sin configurar nada todo sigue igual, salvo la corrección del icono del mapa.

- Los marcadores de los mapas (Leaflet) muestran su icono también en producción: el glifo entra en las fuentes recortadas.
- `params.forms_origins` (opcional) admite como origen de formularios alias del propio sitio que no redirigen a `baseURL`.
- `params.netlify_form_proxies` (opcional) conserva, en un espejo Netlify, las rutas de formularios que ya iban a otros Workers.
- Los paneles del CMS salen en este orden: Correo, Formularios, Pedidos y Ayuda.
- En Cloudflare Workers las redirecciones exactas no consumen el límite dinámico y se respeta el orden de las reglas del proyecto.

**Acciones obligatorias:** ninguna.

## 14.23.0 — 2026-11-26 — Reembolsos desde Pedidos y plazo de entrega por defecto

**Impacto:** ninguno si no haces nada.

1. **Reembolsos** en `/admin/orders/` (total o parcial, con motivo y confirmación) vía la API de Stripe. Para usarlos,
   añade el permiso **Charges and Refunds: Write** a la clave restringida de Stripe del proyecto (se edita sin cambiar la clave).
   Sin ese permiso el botón responde «la clave no tiene permiso» y no cambia nada.
2. **`delivery_retention_days` por defecto: 2192 días** (6 años, como pedidos y facturas). Antes, sin el valor, la dirección
   y el contacto de entrega no se borraban nunca y `live` quedaba cerrado; ahora el cron los borra a los 6 años del cierre
   del pedido y `live` abre con ese plazo. Si `privacy_retention.delivery` no tiene texto, la política de privacidad
   lo describe sola. Un proyecto que quiera otro plazo lo fija como antes.

**Acciones obligatorias:** ninguna. Si tu proyecto no tenía `delivery_retention_days` y su política de privacidad
promete otra cosa en `privacy_retention.delivery`, alinea ese texto o fija el valor.

## 14.22.0 — 2026-11-25 — Marca «documentos enviados» en Pedidos

**Impacto:** ninguno si no haces nada. Migración D1 nueva `commerce/0012_order_documents` (el CI la aplica).

1. **Opción `order_documents: true`** en `data/commerce.yml` (requiere `admin_panel: true`): en `/admin/orders/` cada pedido
   pagado se puede marcar como «documentos enviados» (con fecha), con columna «Documentos» y filtro «Sin documentos»
   junto a los estados a fabricar / en fabricación / enviado. Pensado para quien manda a mano facturas o PDF tras la compra.

**Acciones obligatorias:** ninguna.

## 14.21.1 — 2026-11-25 — Espejo de Netlify: sin presupuesto de créditos en el plan Free antiguo

**Impacto:** ninguno en los proyectos. El límite de 15 despliegues por equipo en 31 días solo protege los créditos
del plan Free actual de Netlify. Si la cuenta del espejo está en el plan Free antiguo (`credit_features` desactivado:
minutos de build y ancho de banda, sin créditos), solo se aplica el límite de un despliegue por hora. Si no se puede
leer la cuenta, se mantiene el presupuesto.

**Acciones obligatorias:** ninguna.

## 14.21.0 — 2026-11-25 — Logo y QR en los PDF, medidas de la caja y enlace al panel en las solicitudes de presupuesto

**Impacto:** compatible; todo es opcional y sin configurar nada los PDF y avisos salen como antes.

1. `invoice.logo` y `invoice.qr` en `data/commerce.yml` añaden el logo (arriba a la izquierda) y un QR (junto a
   los totales, con la dirección debajo) a facturas, facturas simplificadas, rectificativas y proformas. `logo: true`
   usa `uploads/base/logo.svg` (o una ruta `.svg` del proyecto); `qr: true` codifica `origin` (o una URL `https://`).
   Se compilan en el build como vectores del PDF (sin imágenes ni dependencias, unos 3 KB). El SVG admite trazados y
   formas básicas con relleno/trazo, `transform` y `var(--x, color)`; texto, imágenes, degradados, clases CSS u
   opacidad hacen fallar el build con el motivo (`invoice_logo_svg_…`). Las facturas ya emitidas también salen con
   el logo al volver a descargarlas: no forma parte de los datos guardados.
2. Campo de producto `commerce_dimensions_cm` («Medidas de la caja (cm)» en el CMS, `largo × ancho × alto`): solo lo
   ve el dueño, como columna del aviso de solicitud de presupuesto.
3. Con `admin_panel` y `quotes`, el aviso de solicitud de presupuesto lleva un botón al panel
   (`/admin/orders/#quote=<envío>`) que abre esa solicitud lista para preparar la proforma.
4. El formulario de presupuesto del carrito pide además «Dirección» y «Localidad» (opcionales), que rellenan la
   proforma. El teléfono sigue siendo opcional.

**Validación:** con `logo`/`qr`, descargar una factura o proforma desde el panel y comprobar logo y QR legible.

## 14.20.0 — 2026-11-19 — Correo del sitio: varias cuentas (Gmail, Brevo, SMTP2GO, SMTP) y reparto por tipo de envío

**Impacto:** compatible. Formularios y comercio envían por una configuración común de correo (`core/mail/`,
`core/mail/README.md`) que el cliente gestiona en la nueva página «Correo» del CMS (`/admin/mail/`): cuentas de
envío y la cuenta de cada tipo (avisos de formularios, confirmación al visitante, avisos de pedidos, correos al
comprador, Drive). Sin tocar nada, los proyectos con `FORMS_PROVIDER`, `FORMS_GMAIL_DEFAULT`/`CONNECT`/`CREDENTIALS`/
`FALLBACK` y `COMMERCE_NOTIFY_ACCOUNT` siguen enviando igual; lo elegido en el panel gana a esas variables (salvo
`FORMS_PROVIDER: hold` y `form.account`).

1. Nueva migración D1 `forms/migrations/0006_mail.sql` (`mail_accounts`, `mail_routes`); el CI la aplica con el resto.
2. Los proyectos con comercio enlazan también `FORMS_DB`/`FORMS_FILES` (`<worker>-forms`, `<worker>-files`): el CI
   los crea en el siguiente despliegue y aparecen las páginas «Correo» y «Formularios» aunque no haya formularios.
   El Worker atiende además `/api/mail/*`.
3. Un formulario del Worker sin cuenta de correo ya no responde 503: guarda el envío y deja el aviso retenido
   (`mail_unconfigured`) hasta que alguien configure el correo y pulse «Enviar pendientes».
4. Si el aviso no sale por Gmail y no hay Gmail para Drive, los adjuntos de más de 1 MB se quedan en el panel y el
   aviso enlaza a `/admin/forms/` (CPU de Workers Free medida en `core/mail/README.md`).
5. Opcional: relé de retorno OAuth (`FORMS_GOOGLE_REDIRECT` en el sitio, `FORMS_OAUTH_RELAY_HOSTS` en el relé) para
   conectar Gmail sin registrar cada dominio en Google Cloud.
6. D1 `0007_mail_account_names.sql` añade nombres visibles editables a cuentas y autorizaciones de Gmail.
   Conserva ids, rutas y credenciales. `0008_forms_annotations.sql` añade anotaciones y etiquetas de seguimiento
   para los envíos anteriores y futuros. El CI aplica ambas antes de desplegar el Worker.
7. Cuando Brevo no admite un adjunto, el aviso incluye un enlace a Drive o Formularios según la configuración.
   Los avisos retenidos tras un HTTP 400 de Brevo se pueden reintentar manualmente con la configuración actual.
8. D1 `0009_forms_multiple_labels.sql` conserva las etiquetas existentes y permite asignar varias por envío.
   Los filtros buscan pertenencia y la agrupación usa la combinación de etiquetas.
9. Los avisos al propietario aceptados por el proveedor se pueden reenviar desde el panel, con confirmación,
   la cuenta actual y un registro de entrega nuevo. Los adjuntos disponibles se enlazan y los ya eliminados se omiten.

**Acciones obligatorias:** ninguna. Para guardar cuentas desde el panel hace falta el secreto `FORMS_GRANT_KEY` (el
mismo de «Conectar Gmail»); para Brevo, SMTP2GO o SMTP, verificar el remitente y el dominio (SPF/DKIM) en el
proveedor.

**Validación:** tras desplegar, `GET /api/mail/admin/summary` sin credenciales responde 401 JSON y el CMS muestra
«Correo»; en un proyecto con Gmail conectado, la página lista esa cuenta y «Probar» llega al buzón indicado.

## 14.19.0 — 2026-11-18 — Defaults de bloque en `styles.yml` (`inputs` pasa a `form`), `if` con igualdad y política del actualizador

**Impacto:** compatible. `data/styles.yml` admite defaults globales para las cajas (`box`, con un subconjunto fijo de
claves de presentación: separación y carrusel del grupo, títulos, Markdown, icono, imagen, botón, fondo, caja y
`sort`) y para los bloques `step`, `gallery`, `faq`,
`review`, `when`, `dot`, `link`, `form` y `geo`, con las mismas claves que en la caja; la caja (o su `box`) los
sobrescribe. La clave `inputs` pasa a llamarse `form` y admite todas las claves del bloque de formulario (`action`,
`ajax`, `labels`, `fill`, `consent`…); `inputs` se sigue leyendo como respaldo. En el CMS, la colección Estilos
muestra un grupo por bloque.

1. `sh do update` ejecuta `core/scripts/migrations/14.19.0-styles-form.js`: renombra `inputs` a `form` en
   `data/styles.yml`, conservando claves y comentarios (si ya existía `form`, gana y completa con `inputs`), y aplica
   el orden del CMS: `shadow` justo después de `colors`, y `box` y los bloques al final.
2. `if` acepta igualdades de texto (`province=murcia`, `not province=murcia`), negar un término de `or`/`and` con
   `!` (`and province=alicante !landing.deduction`), y `and a b` ya funciona (antes siempre daba falso).
3. Con chaflanes (`rounded.chamfer`) y formularios sin relleno, el borde de los grupos de casillas y radios
   (`fieldset`) también queda achaflanado.
4. El actualizador lee su política de `scripts/migration-policy.json` del commit de destino. Un motor instalado en
   14.18.x o anterior aún usa su tabla interna: si dice «Migration 14.19.0 has no updater policy», ejecuta una vez
   `git submodule update --remote core` y repite `sh do update`.
5. `.box__title:has(> .box__icon)` ya no envuelve (`flex-wrap`): el icono lateral y el título quedan en la misma línea.
6. `sh do new` recuerda en «Solo Loren», para toda organización, el avatar y la aprobación de «CMS Authenticator».
7. `index_tpl: true` en `data/types/<type>.yml` hace que la página de la colección use la plantilla del tipo en vez del
   listado, y las claves no reservadas del `_index` (`hero`, `zonas`…) llegan a esa página como parámetros. Sin
   `index_tpl` nada cambia.

**Acciones obligatorias:** ninguna más allá de `sh do update`.

**Validación:** tras `sh do update`, `data/styles.yml` tiene `form` y no `inputs`, y los formularios publicados
apuntan a la misma `action` que antes.

## 14.18.1 — 2026-11-18 — `sh do new`: el histórico de formularios ya importado sale al día

**Impacto:** compatible; solo cambia el plan de `forms-history`. Si todas las filas de la hoja ya están en la D1
(comprobado por id), el paso sale como hecho («histórico al día») en vez de como acción pendiente, y `--apply` no
vuelve a insertar. Si faltan filas, el plan dice cuántas son nuevas.

**Acciones obligatorias:** ninguna.

## 14.18.0 — 2026-11-18 — El Worker del proyecto es el envío por defecto de los formularios; histórico de Sheets en el panel

**Impacto:** compatible. Un formulario sin `action` (ni propio ni en `inputs.action` de `data/styles.yml`) deja de
enviar al Apps Script compartido y pasa al Worker del proyecto (D1 + panel «Formularios» del CMS). Hasta 14.29.2 la
migración fijaba el comportamiento anterior en los proyectos existentes; desde 14.29.2 ya no (ver 14.29.2).

1. `sh do update` ejecuta `core/scripts/migrations/14.18.0-forms-worker-default.js`: desde 14.29.2 no escribe nada
   (antes fijaba `inputs.action` a la URL del Apps Script compartido). Los formularios con su propia
   `action` (Apps Script del cliente, FormSubmit, otra URL o `worker`) no se tocan.
2. Cada build publica la identidad del sitio para el manifiesto del Worker (`public/_forms/_site.json`, que
   `build-manifest.js` retira de `public/`). Con ella, si la cuenta ya tiene la D1 `<worker>-forms` (histórico
   importado o envíos anteriores), el CI mantiene el backend y el panel aunque no queden formularios del Worker. Si
   el token de CI no puede leer D1, se omite la comprobación y el despliegue sigue como antes.
3. Nuevo paso `forms-history` de `sh do new`: copia las pestañas `<dominio>#<formulario>` de la hoja central de
   formularios a la D1 del proyecto, de forma repetible (ver `forms/README.md`).

**Acciones obligatorias:** ninguna. Para pasar un proyecto al Worker, quita `inputs.action` de `data/styles.yml`
cuando su correo esté configurado (cuenta de Google conectada en el panel o `FORMS_PROVIDER`).

**Validación:** tras `sh do update`, `data/styles.yml` tiene `inputs.action` con el Apps Script (o la acción que ya
tenía) y los formularios publicados apuntan a la misma URL que antes. `worker/forms.generated.js` lleva `site` y
`repo` aunque no haya formularios del Worker.

## 14.17.0 — 2026-11-18 — Reseñas fuera del JSON-LD de la propia organización; `email` e idiomas en la organización

**Impacto:** compatible; cambia el JSON-LD.

1. El bloque de reseñas ya no emite `Review` ni `AggregateRating` salvo en páginas `base: product`. Las reseñas sobre la
   propia organización son autoatribuidas y Google no las admite para fragmentos de reseña. Nueva opción tri-estado
   `review.schema` (campo «Datos Estructurados» de la plantilla de reseñas): vacío = solo producto, `true` = siempre,
   `false` = nunca. Las reseñas se siguen mostrando igual.
2. La organización publica `email` a partir del campo existente `org.mail` y `knowsLanguage` con los idiomas del sitio.

**Acciones obligatorias:** ninguna. Si un proyecto quiere conservar el marcado anterior, añade `schema: true` en el
`review` de esa sección.

**Validación:** en una página de servicio con reseñas no aparece `AggregateRating` en el JSON-LD; en una ficha de
producto sí. El nodo `#schema-org` incluye `email` (si hay `org.mail`) y `knowsLanguage`.

## 14.16.1 — 2026-11-18 — `sh do dev|cms|local` no dejan Hugo huérfano

**Impacto:** ninguno en los proyectos. Si llegaba una señal de parada (SIGINT, SIGTERM o SIGHUP) justo al terminar el
prebuild, el supervisor limpiaba `public/` y `.sansoul-dev.lock` y después arrancaba `hugo server`, que quedaba vivo en
el 1313 sin dueño. Ahora no arranca nada tras empezar la parada, una segunda señal no corta la espera y, si el proceso
sale por un error, mata a sus hijos. `sh do local` tampoco lanza un build después de parar.

## 14.16.0 — 2026-11-18 — `{{% get %}}` en páginas de colección, `.sansoul-dev.lock` fuera de Git y fricciones de `sh do new`

**Impacto:** compatible; puede cambiar el HTML de páginas de colección.

1. **Render:** el Markdown de las secciones (`md`) se renderiza sobre la página en curso, no sobre la portada. Los
   shortcodes que leen parámetros de página (`{{% get header.md %}}`, `{{% get location %}}`, `{{% get others.* %}}`…)
   en una sección compartida devuelven ahora el valor de cada página de colección o single que lo defina; antes daban el
   de la portada. Los proyectos que esquivaron el fallo leyendo esos valores por datos (`get: from/to`) siguen
   funcionando y pueden volver al shortcode.
2. **`.gitignore`:** `sh do update` añade `.sansoul-dev.lock` (y `.pnpm-store`) si faltan. `sh do up` no sube nunca el
   bloqueo del servidor local y lo retira del índice si un commit anterior lo subió (el CI fallaba con «Stale SanSoul
   lifecycle lock»).
3. **`sh do new`:** instala las dependencias con el pnpm fijado en un clon recién hecho; reintenta con espera los
   429/5xx de las APIs; en un proyecto anterior a 14 explica que primero hay que actualizar el motor; y los correos de
   `params.drive_mails` salen en el plan y solo se comparten (hoja de accesos y GA4) tras confirmarlos o con `--mails`.

**Acciones obligatorias:** ninguna; `sh do update` aplica el punto 2.

**Validación:** tras actualizar, `git check-ignore .sansoul-dev.lock/owner` lo encuentra y `sh do build` termina bien. Si una
sección compartida usa `{{% get … %}}`, revisa una página de colección: debe mostrar su propio valor.

## 14.15.2 — 2026-11-18 — `sh do new`: Worker por defecto = repo (`<repo>.<org>.workers.dev`)

**Impacto:** ninguno en los proyectos. `sh do new` tomaba por defecto el owner (o `<owner>-<repo>`) como nombre del
Worker, mientras que el CI (`scripts/project.js`) usa el repo: el despliegue y la producción podían apuntar a Workers
distintos. Ahora ambos usan `params.worker` o, si falta, el repo (`site.acme.workers.dev`). Los proyectos migrados hasta
hoy ya despliegan con el nombre del repo.

## 14.15.1 — 2026-11-18 — `sh do new`: cuentas de Loren como owners de la org

**Impacto:** ninguno. El paso `team` deja `lorensansol`, `lorensansol2` y `seocomosea` como owners de la organización
del cliente (cuentas de respaldo por si suspenden una).

## 14.15.0 — 2026-11-18 — `sh do new`: permisos del cliente y retirada de lo antiguo

**Impacto:** ninguno en los proyectos. Pasos nuevos de `sh do new`:

1. **`team`**: en la organización del cliente, equipo `operations` (admin en el repo) y equipo `clients` (maintain:
   CMS y contenidos, sin ajustes); miembros sin acceso por defecto ni creación de repos. `--members` invita a los
   usuarios de GitHub del cliente al equipo `clients`.
2. **`retire`** (solo con `--retire`, con la migración ya comprobada): borra los proyectos de Cloudflare Pages del
   dominio o del repo antiguo y el repo antiguo (`seacomoseo/<dominio>` o `--old-repo`), con copia `git bundle`
   previa. No hace nada si el dominio aún apunta a Pages o si el repo antiguo tiene commits posteriores a la migración.
3. El paso `repo` hace privado un repo de cliente público; en un alta, la lista final incluye el avatar de la org, y
   al verificar Search Console, la vinculación con GA4 (sin API). Las plantillas de Drive pasan a `_SanSoul Demo*`.

## 14.14.3 — 2026-11-17 — `sh do new`: publicar sin identidad Git global

**Impacto:** ninguno. El paso `publish` firma como el usuario autenticado de GitHub cuando el clon no tiene
identidad Git, también en proyectos existentes.

## 14.14.2 — 2026-11-17 — `sh do new`: producción solo se revisa sin `--production`

**Impacto:** ninguno. Sin `--production`, el paso `cloudflare` comprueba en modo lectura la zona y los dominios del
Worker y solo lista como pendiente de aprobación lo que falte.

## 14.14.1 — 2026-11-17 — `sh do new`: GA4 respeta la propiedad existente

**Impacto:** ninguno. En un proyecto con `ga4` en `data/config.yml`, el paso `ga4` usa la propiedad de ese ID
(se llame como se llame) y, si está fuera de la cuenta de la agencia, no la toca; ya no crea una propiedad nueva.
También comprueba Google Signals y lo intenta activar (si Google exige el consentimiento en la interfaz, queda en la
lista manual).

## 14.14.0 — 2026-11-17 — `params.project`: nombre real del proyecto

**Impacto:** opcional. `hugo.yml` admite `params.project` con el nombre del proyecto tal como su nota del Vault
(mayúsculas, acentos y espacios). Lo escribe `sh do new --project "Nombre"`; si falta, el comando avisa.

1. **Cuenta de Cloudflare = nombre del proyecto.** `sh do new` la encuentra por la zona del dominio (una cuenta
   puede alojar varios dominios, p. ej. Cúprico con technimur.es), después por el Worker y por último por el nombre;
   solo renombra cuentas con nombre por defecto o con el nombre de ese mismo dominio.
2. **Drive por proyecto:** `<Proyecto>.md` y `<Proyecto> accesos.tsv`, uno por cliente aunque tenga varias webs.
   Los nombres antiguos (`<dominio>` o `<org>[-<repo>]`) se renombran en la migración.
3. GA4 sigue nombrando la propiedad por el dominio: una propiedad es un sitio.

## 14.13.0 — 2026-11-17 — alta y migración de proyectos con `sh do new`

**Impacto:** ninguno en los proyectos existentes. Sustituye al alta manual de `TODO.md` y a las herramientas
privadas `sansoul-ci-token` y `sansoul-gitlab-backup`.

1. **`sh <motor>/do new <dominio> --owner <org>`** da de alta un proyecto: repo privado copiado de `sansoul-demo`,
   cuenta de Cloudflare (subdominio workers.dev), token de CI, copia en GitLab con clave propia, propiedad GA4,
   Search Console, notas y hoja de accesos en Drive, y el primer push (el CI despliega). Sin `--apply` solo muestra
   el plan; zona, DNS, dominio del Worker y verificación de Search Console necesitan además `--production`.
2. **`sh do new [--only pasos]`** desde la raíz de un proyecto existente repite los mismos pasos, que son
   idempotentes (cada uno busca sus recursos por nombre). Es la vía de las migraciones: token de CI, GitLab
   (`--gitlab-old`, `--delete-old`), GA4 y Drive (pasa los archivos a la cuenta de la agencia y los renombra a
   `<org>.md` / `<org> accesos.tsv`, o `<org>-<repo>`, conservando lo compartido).

## 14.12.0 — 2026-11-17 — `sh do up`/`down` seguros y comandos sin `../_tools`

**Impacto:** solo quien usaba comandos que dependían de la carpeta `../_tools` del Mac de Loren. Sin acciones
obligatorias; `sh do update` regenera README y AGENTS raíz con los comandos nuevos.

1. **`sh do up [mensaje]`** ya vive en el motor: commit de todo (mensaje automático con fecha y archivos), rebase
   sobre el remoto y push. Resuelve solo lo seguro (lockfile regenerado, README/AGENTS/workflow generados, `core`
   que avanza en los dos lados); si no, deja la carpeta como estaba, sube el trabajo a `local/<fecha>` y escribe un
   encargo para un agente en `.git/sansoul-agent-prompt.md` (y al portapapeles).
2. **`sh do down`** trae el remoto apartando y devolviendo lo que no está guardado, con el mismo rescate.
3. **`sh do fonts`** convierte `.ttf`/`.otf` de `assets/fonts/` a `uploads/fonts/<familia>-<peso>[-italic].woff2`
   sin herramientas del sistema (conversores JavaScript en la caché del usuario).
4. **Retirados:** `sup`, `spush`, `sdown`, `spull`, `smerge`, `sreset`, `sremote`, `scheck`, `sbranch` y `sdu`
   (el motor se actualiza con `sh do update`), `merge` y `du` (los cubre `up`), `favicon` (lo genera el build),
   `gfonts` (el build descarga Google Fonts), `yml` (lo cubre la validación del CMS en cada build), `normalize`,
   `spaces`, `clean`, `places` y `reviews`.

## 14.11.0 — 2026-11-17 — presupuestos: factura proforma, pago con tarjeta por enlace y transferencia

**Impacto:** ninguno si no haces nada. Migración D1 nueva `commerce/0011_quotes` (el CI la aplica). Hace falta
`admin_panel: true` para ver la pestaña.

1. **Pestaña «Presupuestos»** en el panel de pedidos (`/admin/orders/`, con `admin_panel: true`, `cart_quote: true`
   e `invoice`): lista las solicitudes del carrito y las proformas. «Preparar proforma» precarga cliente y líneas
   (por SKU, con el precio del catálogo); la tienda añade portes, descuento (importe o %), IVA o exento (Canarias,
   Ceuta, Melilla, fuera de la UE), plazo de envío, nota y validez. El Worker calcula los totales.
2. **«Enviar al cliente»**: PDF «FACTURA PROFORMA» con numeración propia `P-AAAA-NNNN` (no es la serie fiscal) y
   correo desde la cuenta de `COMMERCE_NOTIFY_ACCOUNT` (o la de formularios), con `Reply-To` a `COMMERCE_NOTIFY_TO`.
   Cada envío lleva un enlace nuevo; editar una proforma enviada la devuelve a borrador e invalida el enlace.
3. **Pago con tarjeta**: el enlace abre `/api/commerce/quote/<token>` (página propia; los escáneres de correo no
   crean pagos) y su botón crea una sesión de Stripe Checkout por el importe exacto, una línea «Presupuesto
   P-…». Solo con cobros abiertos (mismas puertas que el carrito). El pago es un pedido normal: webhook, factura en
   la serie de la tienda, avisos y panel.
4. **Transferencia**: con `quotes.transfer.iban` la proforma y el correo llevan IBAN y concepto; «Marcar pagado por
   transferencia» crea el pedido pagado y la factura con «Pagado por transferencia bancaria». Pide la dirección
   completa del cliente.
5. Configuración opcional en `data/commerce.yml` (sección «Presupuestos y factura proforma» del README):
   `quotes: { validity_days, transfer: { iban, holder, payment_text }, note }`.

## 14.10.1 — 2026-11-17 — «Conectar Gmail» detrás del espejo y dentro del CMS

Corrección de 14.10.0: la URI de redirección usa el origen público del navegador (el de `baseURL`,
no el `workers.dev` que ve el Worker tras el espejo de Netlify) y se guarda en el `state`; el botón
sale del marco del CMS (Google no se carga en un iframe). Sin acciones.

## 14.10.0 — 2026-11-16 — conectar el Gmail del propietario desde el panel, respaldo y copia de facturas en Drive

**Impacto:** ninguno si no haces nada. Hay dos migraciones D1 nuevas (`forms/0005_grants`, `commerce/0010_invoice_archive`; el CI las aplica).

1. **«Conectar Gmail» en el panel** (`/admin/forms/`): una persona con acceso al repositorio autoriza su
   cuenta de Google sin llamadas ni SSH. Secretos del Worker: `FORMS_GOOGLE_CLIENT_ID`,
   `FORMS_GOOGLE_CLIENT_SECRET` (cliente OAuth **Web**, con la URI
   `https://<dominio>/api/forms/admin/google/callback` registrada), `FORMS_GRANT_KEY` (32 bytes en
   base64url) y `FORMS_GMAIL_CONNECT` (referencia que se conecta; si falta, `FORMS_GMAIL_DEFAULT`).
   El token se guarda cifrado (AES-GCM) en D1 `forms_grants`; el `state` va firmado, con PKCE, ligado al
   navegador por una cookie de 10 min y de un solo uso. Una referencia presente en
   `FORMS_GMAIL_CREDENTIALS` tiene prioridad y no se puede conectar desde el panel.
   Tras conectar, cambia `FORMS_GMAIL_DEFAULT` y `COMMERCE_NOTIFY_ACCOUNT` a esa referencia.
2. **Respaldo `FORMS_GMAIL_FALLBACK`**: si la cuenta principal da un rechazo que no envió nada
   (credencial caducada, cuenta distinta, falta de permiso, cuota), el envío sale por la de respaldo y el
   panel avisa hasta reconectar. Nunca ante un resultado ambiguo (no duplica). Ojo: los envíos
   quedan en «Enviados» de la cuenta de respaldo.
3. **`invoice.drive_archive: true`** (`data/commerce.yml`): cada factura emitida se copia como PDF en
   «Facturas web <sitio>» › año del Drive de la cuenta de correo (`drive.file`; evento `invoice.archive`
   con reintentos, idempotente, tabla `invoice_archive`).

## 14.9.0 — 2026-11-16 — contactos con permiso sincronizados con Brevo

**Impacto:** ninguno si no haces nada (sin `brevo_list_id` ni `BREVO_API_KEY` no se llama a Brevo).

1. **`audience.brevo_list_id`** (entero) en `data/commerce.yml` + secreto `BREVO_API_KEY` del Worker:
   cada compra con la casilla de promociones marcada da de alta el contacto en esa lista de Brevo
   (`POST /v3/contacts`, atributos NOMBRE, IDIOMA, ORIGEN, FECHA_CONSENTIMIENTO, VERSION_CONSENTIMIENTO;
   no gasta cupo de envío). Va por la cola de avisos (`audience.sync`, con reintentos).
2. **Baja web → Brevo:** `contacts/unsubscribe` encola `audience.unsubscribe` (quita de la lista).
   Un alta tardía nunca revierte una baja.
3. **Baja Brevo → web:** webhook de marketing de Brevo (`unsubscribe`, `spam`) a
   `https://<sitio>/api/commerce/audience/brevo?s=<BREVO_WEBHOOK_SECRET>` (secreto del Worker).

## 14.8.0 — 2026-11-16 — formulario de presupuesto en el carrito, chaflanes en todo y controles como los inputs

**Impacto:** ninguno si no haces nada; hay cambios visibles en la tienda y, con `cart_quote: true`,
un formulario nuevo.

1. **Formulario de presupuesto (`cart_quote: true`).** «Solicitar presupuesto» (en el aviso del
   carrito y cuando el cálculo exige presupuesto) ya no lleva a `#contacto`: abre una segunda vista
   del mismo cajón con el resumen del carrito y un formulario propio (nombre, email, teléfono, país,
   código postal y comentarios). Es un formulario Worker (`form-presupuesto`, una política por
   idioma ligada a la página del carrito): se guarda en D1, sale en el panel «Formularios» y se
   entrega como los demás. El navegador solo envía IDs, cantidades y rutas; el Worker añade nombre,
   referencia, precio, peso y el **motivo** del presupuesto (destino, unidades, peso, producto a
   consultar) desde el catálogo. El aviso al propietario lleva la tabla con enlaces a las fichas y
   el visitante recibe una confirmación con su resumen (responder a ella escribe al propietario).
   Requiere el backend de formularios Worker con proveedor configurado (Gmail); sin él, el envío
   falla con `forms_unavailable`. Revisa el texto de `notes.cart`: si enlaza a `#contacto`, ya no
   hace falta (el botón está al lado).
2. **Chaflanes en todo** (`rounded.chamfer: true`): miniaturas, aviso, columna, estado, resumen y
   campos del carrito achaflanados; badges, botones de icono y estados vacíos en rombo; en el tema,
   radios en rombo, casillas sin radio y banderas de idioma en rombo (`mixins.disc` ya no depende de
   `%radius`).
3. **Selector de cantidad y campos de destino = inputs del formulario** según `inputs.fill`
   (nueva variable Sass `$inputs-fill`): sin relleno, solo línea inferior; con relleno, borde
   completo con radio o chaflán y el mismo fondo.
4. Bloque de formulario: `autocomplete` e `inputmode` por campo y `form.show: false` para quitar
   la animación de entrada.

**Validación:** con artículos en el carrito, «Solicitar presupuesto» abre la vista de presupuesto
sin salir de la página; tras enviar, la confirmación muestra el email y «Volver al carrito» deja
las líneas intactas; el envío aparece en el panel con «Carrito» y «Motivo del presupuesto».

## 14.7.0 — 2026-11-14 — carrito más compacto y tarjetas de producto con el carrito al lado

**Impacto:** ninguno si no haces nada; hay cambios visibles en la tienda.

1. **Tarjetas de los listados de productos.** «Ver producto» y «Añadir al carrito» van en una
   sola fila: el carrito es un botón cuadrado solo con icono (con su texto accesible y un
   tooltip). Con el cursor sobre la tarjeta se animan la tarjeta, la imagen y «Ver producto»;
   sobre el carrito solo se anima ese botón. El tema expone la clase genérica
   `.box__own-hover` para cualquier zona de una tarjeta enlazada (`box--go`) con su propio hover.
2. **Cajón y página del carrito.** El selector de cantidad y los campos de destino siguen las
   esquinas de `styles.yml` (`rounded.radius` y `rounded.chamfer`). «Quitar» va en la misma fila
   que el selector. El número de artículos del título es un badge como el del botón del carrito.
   El aviso `notes.cart` y las casillas opcionales (factura, promociones) pasan a la parte con
   scroll; en el pie fijo quedan el total, la casilla obligatoria de condiciones y el pago.
3. **Opcional: `cart_quote: true`** en `data/commerce.yml` añade al aviso del carrito un botón
   «Solicitar presupuesto» hacia el formulario `#contacto` de la portada.

**Validación:** en un listado de productos y en el carrito, a 375 y 1280 px, los botones caben
en una fila y el cajón deja ver las líneas del pedido con el pie fijo a la vista.

## 14.6.0 — 2026-11-14 — aviso de formularios con enlace al formulario y «FACTURA SIMPLIFICADA»

**Impacto:** ninguno si no haces nada; hay dos cambios visibles.

1. **Pie del aviso de formularios.** Antes era texto plano (`sitio/ · id`). Ahora el correo al
   propietario termina con un enlace clicable `https://<sitio><página>#<id del formulario>` que
   abre la página directamente en el formulario, con el título de la página y el id del formulario
   como texto del enlace, y debajo la URL y el id del envío (HTML y texto plano). El título viaja en
   la política del formulario (`title`, generado por Hugo); los avisos ya en cola, sin título, usan
   la ruta de la página. Nada que configurar.
2. **`invoice.simplified`** (`data/commerce.yml`). Cuando el comprador no da NIF/CIF, el PDF se
   titula **FACTURA SIMPLIFICADA** (y **FACTURA RECTIFICATIVA SIMPLIFICADA** la rectificativa); con
   NIF sigue siendo FACTURA. Por defecto está **activo solo con `invoice.language: es`**; `false`
   conserva el título anterior en todos los casos y `true` lo fuerza también en `en`. Las facturas
   ya emitidas no cambian (el indicador se guarda al emitir). El golden de 14.3.3 fija
   `simplified: false` para seguir comprobando los bytes anteriores.

## 14.5.0 — 2026-11-13 — copia en GitLab con clave SSH de despliegue (`GL_DEPLOY_KEY`)

**Impacto:** ninguno si no haces nada: `GL_PAT` sigue funcionando. Novedad opcional y
recomendada: el secreto `GL_DEPLOY_KEY` (clave privada SSH, sin caducidad) sustituye al token,
que en gitlab.com caduca como máximo al año. El proyecto de GitLab (`<owner>` o
`<owner>-<repo>`) debe existir con la clave pública activada y permiso de escritura; el CI ya no
lo crea en este modo. El stub `.github/workflows/sansoul.yml` pasa el secreto nuevo; se
regenera con `sh do update`. La clave del servidor (gitlab.com) queda fijada en el script.

## 14.4.3 — 2026-11-13 — nombre de la copia en GitLab por regla (sustituye a 14.4.2)

**Impacto:** la copia a GitLab usa `<namespace>/<owner>` si el repositorio de GitHub se llama
`site`, y `<namespace>/<owner>-<repo>` en otro caso (`github.com/acme/site` →
`gitlab.com/seacomoseo/acme`; `acme/podologo` → `seacomoseo/acme-podologo`). Antes se usaba
`<namespace>/<repo>`, que para `site` colisionaba. El script crea el proyecto si no existe y
ahora consulta `/namespaces/<ns>` (sirve también para cuentas personales; `/groups/` daba 404).
`GITLAB_REPO` en el entorno sigue teniendo prioridad. **Acción:** si el proyecto de GitLab ya
existía con otro nombre, renómbralo (nombre y ruta) o se creará uno nuevo. `params.gitlab`, que
solo existió en 14.4.2, desaparece y no hace falta en `hugo.yml`.

## 14.4.1 — 2026-11-13 — el actualizador acepta 14.3.1–14.3.3

**Impacto:** ninguno en proyectos. `sh do update` ya no se detiene con «Migration 14.3.1 has no
updater policy» al saltar desde 14.3.0 o anteriores: 14.3.1, 14.3.2 y 14.3.3 (solo presentación
de correos) quedan registradas sin revisión manual.

## 14.4.0 — 2026-11-13 — avisos configurables, factura a petición, contactos y panel de pedidos

**Impacto:** ninguno en proyectos sin comercio o sin `invoice`. Es una versión *minor*: añade
las migraciones D1 `0008_buyer_tax_and_delivery_notes.sql` y `0009_audience_contacts.sql`, que
el CI aplica solas con el resto (`wrangler d1 migrations apply`). Las claves de 14.3
(`merchant_details`, `buyer_confirmation`, `buyer_invoice: true|false`) siguen valiendo; con la
configuración de 3DNAU los correos salen byte a byte como en 14.3.3 (prueba *golden*), salvo la
provincia (ver abajo).

### Qué cambia sin tocar la configuración (solo proyectos con `invoice`)

- `buyer_invoice` sin valor pasa de `always` a `on_request`: el comprador recibe la factura solo
  si marca «Quiero factura» o compra como empresa con NIF. Para conservar el envío a todos, pon
  `buyer_invoice: always`.
- `checkout_tax_id` vale `true` por defecto: Stripe Checkout muestra «Compro como empresa» (NIF y
  razón social). Para ocultarlo, `checkout_tax_id: false`.
- Las direcciones españolas muestran la provincia por su nombre («Murcia») y no por el código que
  devuelve Stripe («MU»), en avisos, confirmación, factura y panel; el CSV y la API conservan el código.
- El idioma de la página se guarda en el pedido y decide el idioma de Stripe Checkout y de la
  confirmación al comprador (es, en, de, fr, it, pt); los pedidos anteriores usan
  `order_notices.language`.

### Qué incorpora (opt-in en `data/commerce.yml`)

- `order_notices` ampliado: `merchant: full|summary|none`, `merchant_language`, `merchant_invoice`,
  `buyer: own|stripe|none`, `buyer_invoice: always|on_request|never`, `buyer_shipped` (aviso de
  envío con seguimiento) y `templates` por idioma.
- `checkout_fields` (teléfono del destinatario e indicaciones de entrega en Stripe Checkout),
  `checkout_terms` (casilla obligatoria con versión legal) y `audience` (contactos con
  consentimiento, exportables en CSV; sin envíos del motor).
- `admin_panel: true`: panel «Pedidos» en el CMS con la sesión GitHub del CMS.
- Capa de pagos `core/payments/` independiente de la tienda (`metadata[purpose]`).

### Acciones

- Proyectos con `invoice`: decide `buyer_invoice` y `checkout_tax_id` según lo anterior.
- Con `buyer: stripe`: activa «Pagos correctos» en Stripe (solo en modo live). Con `buyer: own`,
  desactívalo para no duplicar.
- Con `audience`: fija `privacy_retention.contacts` y, si usas una plataforma de correo,
  `audience.provider`; el shortcode `commerce-privacy` añade la sección de consentimiento.

### Validación

- `pnpm run test:commerce` y `pnpm run test:commerce:workers` desde `core/` (la integración D1
  tarda de 7 a 11 min; `COMMERCE_D1_TEST_TIMEOUT_MS` amplía su límite de 20 min).
- Con el Worker de pruebas: compra en TEST con y sin factura; el aviso y la confirmación salen
  en el idioma esperado.

## 14.3.3 — 2026-11-12 — avisos de formularios en tablas y envío compacto

**Impacto:** solo presentación. Los correos de formularios usan el mismo estilo de tabla que los de pedidos. En los de pedidos, «Enviar a» pasa a una fila de la tabla del comprador (nombre y dirección en una línea) y la confirmación al comprador muestra «Dirección de envío» con una tabla de dos filas (Nombre, Dirección).

## 14.3.2 — 2026-11-12 — frase explicativa en los avisos al vendedor

**Impacto:** solo presentación. Cada aviso al vendedor abre con una frase que dice qué ha pasado y qué hacer (pagado, reembolsado, sin dirección, destino o existencias por revisar). Sin migraciones ni configuración.

## 14.3.1 — 2026-11-12 — avisos de pedido en tablas

**Impacto:** solo presentación. Los avisos al vendedor y la confirmación al comprador pasan del listado con viñetas a tablas HTML (artículo, cantidad, precio; subtotal, envío, IVA y total al pie; comprador y dirección en tablas). El texto plano no cambia. Sin migraciones ni cambios de configuración.

## 14.3.0 — 2026-11-12 — avisos completos de pedido y factura PDF

**Impacto:** ninguno salvo que se active. Los proyectos sin `order_notices` ni `invoice` en
`data/commerce.yml` envían exactamente los mismos avisos que antes. Es una versión *minor*:
añade la migración D1 `0007_invoices.sql`, que el CI aplica sola con el resto
(`wrangler d1 migrations apply`).

### Qué incorpora

- **Factura PDF** generada en el Worker (`commerce/invoice.js`, `commerce/pdf.js`, sin
  dependencias; unos 3 KB por factura) desde el pedido pagado y la configuración `invoice`:
  titular, NIF, domicilio, serie propia por proyecto (`WEB-2026-0001`, contador atómico en D1
  sin saltos y sin duplicados por reintentos), desglose de IVA por tipo, IVA del envío,
  coletilla de exención y forma de pago configurable. Descarga/emisión manual:
  `GET /api/commerce/admin/orders/<id>/invoice.pdf` (token de administración).
- **Aviso completo al vendedor** (`order_notices`): además de artículos e importes, nombre,
  correo, teléfono y dirección de envío del comprador, con la factura adjunta y `Reply-To` al
  comprador. Sin activar, el aviso sigue sin datos personales.
- **Confirmación al comprador**, activada por defecto dentro de `order_notices`, con resumen y
  la misma factura (la adjunta se puede quitar aparte con `buyer_invoice: false`).
- Factura rectificativa preparada para reembolsos (serie propia, importes en negativo): el motor
  puede emitirla, pero ningún flujo la emite todavía.

### Acciones (opcionales)

- Para adoptarlo: añade `invoice` y `order_notices` a `data/commerce.yml` (ver README-ROOT,
  «Avisos completos y factura PDF») y revisa `privacy_retention`: el aviso ya no es «sin datos
  personales» y las facturas emitidas se conservan por obligación fiscal aunque se borren los
  datos de entrega.
- Con Stripe, desactiva en el panel los recibos por correo de Stripe si la confirmación propia
  está activada, para que el comprador no reciba dos.

### Validación

- `pnpm run test:commerce` (incluye `commerce/test/unit/invoice.test.js`) y
  `pnpm run test:commerce:d1` desde `core/`.
- Con el Worker de pruebas: una compra de prueba genera un correo con PDF; repetir el despacho
  no emite un segundo número.


## 14.1.0 — 2026-11-09 — espejo Netlify y Worker local

**Impacto:** ninguno salvo que se active. Proyectos sin `params.netlify` y sin
formularios `action: worker` ni comercio no notan cambios.

### Qué incorpora

- **Espejo Netlify** (`core/scripts/netlify-mirror.js`, paso 5 de `core/ci/run`): con
  `params.netlify` y el secreto `NETLIFY_AUTH_TOKEN`, el CI crea el sitio si falta (sin Git,
  sin distintivo «Powered by Netlify»), genera `netlify.toml` en una carpeta limpia
  (`/api/*` → Worker, `status = 200`, `signed = "SANSOUL_PROXY_SECRET"`), fija el secreto una
  sola vez en Netlify y en el Worker y publica `public/` con `netlify-cli` fijado
  (`deploy --prod --no-build`); las reglas de `_redirects` pasan al `netlify.toml` detrás de
  `/api/*`. Límites de créditos Free: un despliegue por hora por sitio y 15 por equipo de
  Netlify en 31 días; el workflow generado incluye una recuperación cada 6 horas solo en
  proyectos con `netlify`, que publica únicamente commits que el Worker ya ejecuta.
- Workflow generado: grupos de concurrencia `sansoul-deploy` y `sansoul-mirror`, permiso
  `actions: read` y `wrangler deploy --message "SanSoul <sha>"` en `core/ci/run`.
- Formularios `action: worker` de proyectos con espejo: 8 MB por archivo (Netlify rechaza
  peticiones de más de 8 MiB). El resto conserva 20 MB.
- **`sh do local` con Worker**: si el build genera backend (formularios o comercio), arranca
  `wrangler dev` con D1/KV locales (`worker/.wrangler/state`), `FORMS_PROVIDER=hold` y
  `COMMERCE_ENV=test`, y le envía `/api/*`. Secretos opcionales en `worker/.dev.vars`.

### Acciones

- Ninguna obligatoria. `sh do update` regenera el workflow con `sh do root-docs`.
- Para activar el espejo: `netlify: <sitio>` en `params`, secreto `NETLIFY_AUTH_TOKEN` en
  GitHub, `sh do root-docs` (añade la recuperación programada) y `baseURL` con el dominio que
  sirve Netlify. El dominio propio en Netlify se configura a mano.

### Validación

- Primer push: el paso «Netlify mirror» crea el sitio, informa «Proxy secret: Netlify created,
  Worker updated» y publica; `curl -X POST https://<dominio>/api/forms/submit` responde JSON del
  Worker (no 404 de Netlify).
- `sh do local`: el log muestra `Worker (forms/commerce, local D1/KV, …) on /api/*`.


## 14.0.0 — 2026-11-09 — solo Workers: CI y Worker generados por el motor

**Impacto:** todos los proyectos. Cloudflare Workers pasa a ser el único
hosting (Pages convive solo hasta verificar la migración de cada proyecto) y
todo lo repetido entre proyectos vive en `core/`. El proyecto conserva sus datos
(`hugo.yml`) y stubs generados.

### Qué cambia

- **Parámetros planos en `hugo.yml`:** `owner`, `repo` (repositorio GitHub),
  `worker` (nombre del Worker; por defecto `repo` en minúsculas), `netlify`
  (sitio espejo, opcional), `drive_url`, `drive_mails` y `worker_vars` (mapa de
  variables del Worker, p. ej. `FORMS_PROVIDER`). `domain` se deriva del host de
  `baseURL` y solo se escribe para sobrescribirlo. Se eliminan `name`,
  `netlify_id`, `netlify_hook` y `cloudflare_id`. El repositorio del CMS y del
  manifiesto de formularios es `owner/repo` (`cms_repo` sigue como override).
- **Worker generado:** `sh do build` + `core/scripts/worker-config.js` escriben
  `worker/entry.generated.js` y `worker/wrangler.jsonc` desde `hugo.yml`; el
  proyecto ya no lleva `worker.js` ni `wrangler.workers.toml`. D1/KV propios
  por nombre (`<worker>-forms`, `<worker>-files`, `<worker>-commerce`), buscados
  o creados (Free) por el CI; cuenta = la única que ve el token o
  `CLOUDFLARE_ACCOUNT_ID`. El reintento de entregas de formularios pasa a un
  cron del Worker cada 15 min (antes, Action programada).
- **Un único workflow:** `.github/workflows/sansoul.yml`, generado por
  `sh do root-docs` desde `core/templates/root/sansoul.yml`, llama a
  `core/ci/run`: copia en GitLab (`GL_PAT`), build, migraciones D1 y despliegue
  (`CLOUDFLARE_API_TOKEN`). Sustituye `deploy-workers.yml`, `backup.yml` y
  `forms-dispatch.yml`. Un solo job por push: menos minutos de Actions en
  repositorios privados.
- `/worker/`, `.wrangler` y `.dev.vars` quedan fuera de Git.
- **Publicar desde el CMS:** el CMS sigue guardando con `[skip ci]`; «Publicar
  cambios» (menú de la cuenta en Sveltia) envía `repository_dispatch`
  `sveltia-cms-publish`, que el workflow escucha. Sveltia muestra el estado del
  run junto a cada cambio.
- **`/admin/info/` desaparece** (páginas `content/page/cms.*`, `info.js`, sus
  estilos y textos, y los Workers `deploy`/`deploy-status` dejan de usarse): las
  redirecciones por defecto llevan `/admin/info/*` a `/admin/`. En el login de
  `/admin/` hay un botón «Ayuda» (acceso con GitHub, publicar, tutorial, hoja de
  Drive con emails escritos por JS, enlaces a GitHub, Actions, Cloudflare, Netlify
  y GitLab), que dentro del CMS es la página «Ayuda» (`/admin/help/`). El mapa del
  sitio enlaza a `/admin/`.
- **Worker tras el espejo Netlify:** los formularios aceptan también el `Origin`
  de `baseURL` (manifiesto `origins`); con `SANSOUL_PROXY_SECRET` y la firma
  `x-nf-sign` válida, formularios y comercio limitan por la IP real del visitante
  y comercio acepta el origen canónico a través del proxy (`core/edge/proxy.js`).
  `static/_headers` añade `X-Robots-Tag: noindex` solo en el host `workers.dev`.
  `_redirects` deja el sufijo `!` exclusivo de Netlify: un build sirve a ambos.
- Ejemplo `_examples/forms-backend/` sin archivos que copiar.

### Acciones obligatorias

1. Ejecutar `sh do update`. La automatización
   `core/scripts/migrations/14.0.0-workers-ci.js` aplana los parámetros
   (`owner`/`repo` desde el remoto GitHub, `worker` desde el Worker ya desplegado
   o desde `name` si el repositorio no es un nombre válido, `netlify` desde
   `name` si había `netlify_id`, `[vars]` de `wrangler.workers.toml` a
   `worker_vars`) y borra solo los archivos de serie reconocidos; los
   personalizados se conservan y se avisan.
2. Revisar `params` en `hugo.yml`: `worker` es el nombre del Worker en
   `workers.dev`; `domain` solo si difiere del host de `baseURL`.
3. Crear el secreto `CLOUDFLARE_API_TOKEN` (token **de cuenta** del cliente con
   Workers Scripts, D1 y Workers KV en escritura y Account Settings en lectura) y,
   para la copia, `GL_PAT`. Nunca el token personal amplio.
4. Si el proyecto ya tenía D1/KV de formularios con otro nombre, el primer
   despliegue crea `<worker>-forms`/`<worker>-files` vacíos: copiar los datos o
   aceptar el cambio antes de borrar los antiguos.
5. Tras verificar el despliegue en `workers.dev`, borrar el proyecto Pages o
   desconectar Netlify de Git y retirar `wrangler.toml`/`netlify.toml` heredados.
   Hacer privado el repositorio.

**Validación:** el run de `SanSoul` en Actions termina en verde con
«Deploy Worker» y la URL `workers.dev` sirve el build; `/api/forms/*` responde
si hay formularios `action: worker`.


## 13.7.0 — 2026-11-09 — formularios con backend propio

**Impacto:** ninguno para formularios existentes. GAS, FormSubmit y acciones
propias conservan su HTML y su JS. Aplica solo a formularios que elijan
`action: worker` (o `inputs.action: worker` en `data/styles.yml`).

### Qué incorpora

- `core/forms/`: recepción same-origin en `POST /api/forms/submit` del Worker
  del proyecto, política en servidor generada en el build (`worker/forms.generated.js`),
  recibo durable `accepted`/`review` en D1, adjuntos temporales en KV, entrega
  con lease/fencing y proveedor Gmail con cuenta por proyecto o por formulario
  (`form.account`, campo CMS nuevo). Contrato en `core/forms/README.md`.
- Archivos por subida raw (`POST /api/forms/upload`, uno por archivo, directo a
  KV sin parsear ni hashear en el Worker); el envío solo lleva texto y
  referencias. Hasta 20 MB por archivo y 25 MB por envío: si el total pasa de
  1 MB, va al Drive de la cuenta remitente (`Forms/<proyecto>/<formulario>/`,
  scope `drive.file`) con enlace en el correo; si no, adjunto. `FORMS_DRIVE =
  "false"` desactiva Drive (2 MB por envío). Migración `0002_files.sql`.
- Mensajes `form_error_file_size(_total)` con `{s}` (MB) en los seis idiomas; el
  JS usa 3/4 MB salvo que el formulario declare `data-file-max`/`data-files-max`.
  Un consumidor que haya sobrescrito esos textos con la cifra fija la conserva.
- Cuenta por defecto de SanSoul `sansoulsend@gmail.com`, cargada como
  configuración (`FORMS_GMAIL_DEFAULT` + secreto) con
  `forms/scripts/gmail-credentials.js`, que nunca imprime valores.
- Ejemplo `_examples/forms-backend/` (Worker + `wrangler.workers.toml`, Free).
- Panel de formularios en `/admin/forms/` (página «Formularios» del CMS vía
  `CMS.registerCustomPage`, solo si el Worker responde `/api/forms/admin/*`).
  Autoriza con la sesión GitHub del CMS (permiso de escritura en `cms_repo`).
  Tablas con orden, filtros, grupos y búsqueda en D1, borrado por lotes y CSV/ZIP.
  Retención opcional `FORMS_RETENTION_DAYS`. Migraciones `0003_panel.sql` (índice
  y tabla `forms_meta`; sin ella el panel funciona, sin el aviso de D1 compartida)
  y `0004_forms_index.sql` (índice por formulario).
- `scripts/update.js` registra 13.6.0 y 13.7.0 (13.6.0 faltaba en la política
  del actualizador).

### Acciones para adoptarlo (opcionales)

1. Copiar el ejemplo, crear D1 y KV **propios del proyecto** (no compartidos
   con otra web) y aplicar `core/forms/migrations`; añadir
   `worker/forms.generated.js` a `.gitignore`.
2. Configurar `FORMS_PROVIDER` (`hold` o `gmail`), los secretos
   `FORMS_GMAIL_CREDENTIALS`/`FORMS_ADMIN_TOKEN` y `FORMS_GMAIL_DEFAULT`
   (Drive activo salvo `FORMS_DRIVE = "false"`; opcional `FORMS_DRIVE_FOLDER`).
3. Marcar los formularios con `action: worker` y comprobar en el build que
   `public/_forms/` no existe y el manifiesto lista sus destinatarios.

**Validación:** `pnpm run test:forms` en `core/`; envío de prueba en local con
`FORMS_PROVIDER = "hold"` y recibo `accepted`. El puente GAS sigue vigente
hasta migrar cada proyecto; mover el frontend no copia su deduplicación.


## 13.6.0 — 2026-11-09 — comercio opt-in

**Impacto:** ninguno para proyectos sin `data/commerce.yml` o con
`enabled: false` y sin adaptadores: no se insertan UI, JS, CSS ni rutas de
comercio. Aplica solo a consumidores que adopten el comercio, incluidos los que
traían las ramas locales 7.1.0/8.0.0 de comercio (nunca publicadas en `main`).

### Qué incorpora

- Catálogo, carrito, ficha de compra y página `commerce-cart`, activados con
  `data/commerce.yml` `enabled: true`. Campos CMS ES/EN `commerce_id`,
  `commerce_active`, `commerce_quote` y `commerce_weight_kg` (visibles solo con
  comercio activo). El JS y el CSS de comercio entran en el pipeline selectivo
  de producción como componente `commerce`.
- Backend reutilizable en `core/commerce/` (checkout, totales y destinos
  cotizados en servidor, webhook Stripe, estado privado del comprador,
  administración, outbox con consumo `claim/ack`, mantenimiento acotado) con
  ejemplos Workers y Pages en `core/_examples/commerce-backend/`.
- `cms_repo` opcional en `data/config.yml` para separar el repositorio del CMS
  de `owner/domain`.

### Acciones al adoptar comercio

1. Sigue [Comercio opt-in](README-ROOT.md#comercio-opt-in): identidades UUID/SKU
   estables, `data/commerce.yml`, página `single/carrito` y backend copiado del
   ejemplo con las rutas `core/…`.
2. Base D1 aprobada y respaldada: aplica una vez y en orden
   `core/commerce/migrations/0001`–`0006`. Quien venga de 8.0.0 local ya tiene
   `0005`/`0006`; quien venga de 7.1.0 aplica solo las que falten. Ningún build
   aplica migraciones remotas.
3. Callers de mantenimiento: `reconcile` procesa un elemento por llamada y clase
   (`operation=expiration|orders|unmatched_webhooks`; sin parámetro, `orders`);
   `dispatch` devuelve `has_more` booleano en lugar del contador `pending`.
   Programa las clases por turnos con límite de llamadas, sin bucles de drenaje.
4. Mantén `checkout_approved: false` y `COMMERCE_CHECKOUT_APPROVED=false` hasta la
   aprobación comercial (impuestos, envío, legal). El proveedor `fake` solo vale
   con fixtures sintéticas en `test`.

### Validación

Desde `core/`: `pnpm run test:commerce` (unitarias y routing) y
`pnpm run test:commerce:workers` (workerd + D1 local; varios minutos). En el
consumidor: `sh do build`, CMS ES/EN con los campos opcionales, carrito, ficha
y regresión sin comercio (divisores). El pass local no certifica CPU Free cloud.

## 13.5.0 — 2026-11-07

**Impacto:** todos los proyectos. `sh do update` normaliza ahora, sin pasos
opcionales, la ubicación del motor y el gestor de dependencias.

### Cambios automáticos

- **Motor en `core/`.** Si el submódulo sigue en `themes/sansoul`, el actualizador
  ejecuta `git mv themes/sansoul core` (esto **hace staging** del movimiento),
  renombra la sección de `.gitmodules` a `[submodule "core"]`, elimina
  `themes/` si queda vacía y sustituye `themes/sansoul` por `core` en los archivos
  de texto versionados de la raíz (workflows, TOML, `package.json`, DNA…).
  Los selectores `theme`/`themesDir` los retira antes la migración 8.0.0. El wrapper
  `do` canónico admite ambas rutas y se conserva. Si `core/` ya existe o
  `.gitmodules` ya declara otro `core`, se detiene antes de cambiar nada.
- **pnpm obligatorio.** El proyecto queda con `packageManager` `pnpm@10.28.2`,
  `.npmrc` con `enable-global-virtual-store=false` y `strict-dep-builds=true`, y
  un único `pnpm-lock.yaml`. Con `package-lock.json` se usa `pnpm import` (mismas
  versiones) y luego se elimina; sin lockfile se genera uno. Los scripts de
  `package.json` pasan de `npx`/`npm run` a `pnpm dlx`/`pnpm run`. `netlify.toml`
  recibe `PNPM_FLAGS` y `wrangler.toml` recibe `PNPM_VERSION` para que Netlify y
  Cloudflare Pages instalen con el lockfile congelado. Si algo falla, se restauran
  los archivos tocados. Requiere `pnpm` 10.28.2 activo antes de empezar; el
  preflight lo comprueba y no modifica nada si falta.

### Revisión del consumidor

1. Revisa `git status`: el movimiento queda en staging, nada se confirma.
2. Comprueba que CI, Netlify y Cloudflare usan `pnpm-lock.yaml` y confirma la
   versión de Node.
3. Confirma `package.json`, `pnpm-lock.yaml`, `.npmrc`, `.gitmodules`, `core` y los
   archivos con referencias actualizadas en un solo commit.

## 13.3.0 — 2026-10-23

Funciones compatibles, sin migración obligatoria:

- `btn_full`, `btn_mt` y `btn_mt_vl` permiten anular el ancho automático y
  espaciar la acción de cada caja. Se conserva el comportamiento anterior por
  defecto. Personalizaciones que dependan de `.box__btn:where(.bg > *)` pueden
  usar la clase explícita `.box__btn--full`.
- `form.ajax` permite forzar fetch o navegación nativa; vacío conserva el
  comportamiento previo por proveedor.
- `imgs_remote` permite descargar y procesar imágenes externas en el build.
  Está desactivado por defecto; antes de activarlo, comprobar acceso al origen,
  coste de compilación y los avisos de fallback a URL externa.

Revisa los márgenes `mt`, `mb`, `ml`, `mr` y sus variantes `*_vl` en
los valores compartidos `box`: ahora afectan al grupo de cajas una sola vez.
Si una composición dependía de repetir un margen, define el valor en cada
entrada de `boxes` que lo necesite. Los márgenes individuales ya guardados
siguen vigentes.

Los selectores del calendario siguen `styles.inputs.fill`. Sus detalles de hover
se cierran al salir; clic/toque los fija. Las esquinas de medios laterales en el
borde de la ventana se eliminan también cuando hay chaflanes.

## 13.1.0 — 2026-10-22

Ampliación compatible y opcional: `list.view: calendar` muestra bases `event` y
`article` como calendario mensual, con agenda en contenedores pequeños. La vista
predeterminada sigue siendo `list`. Mantiene filtros y `max`; agrupa las entradas
seleccionadas sin paginación para no dividir los meses. Cada entrada aparece en
su fecha inicial y muestra su intervalo completo. Los artículos conservan la
lista cronológica salvo elección expresa. Validar fechas, zona horaria y enlaces.

`box.infinite` y `review.infinite` habilitan continuidad del carrusel reciclando
nodos originales, con suficiente contenido fuera de la vista. No se duplican
IDs, formularios o reproductores. Sin la API `moveBefore`, los carruseles con
medios incrustados permanecen finitos para preservar su estado. Comprobar gestos,
flechas, indicadores, foco y resize en los navegadores objetivo.

No hay renombres ni script de transformación. El actualizador registra la
revisión manual de estas opciones; pueden dejarse ausentes. También se aísla el
HTML de Google Sheets: revisar el formato de las hojas personalizadas después
de actualizar, pues su CSS ya no puede modificar el resto del documento.

## 13.0.0 — 2026-10-22

Se completan los defaults de bloques: `dot` configura `dots`; `when` configura
`whens`; `gss` pasa a ser un objeto con `id`, `sheet`, `mt` y `mt_vl`.
`dot` admite defaults de enlaces, columnas/fit, `align_x` y márgenes; conserva
el tamaño de los botones de icono y alineación centrada por defecto. `when.align_x` conserva
`grow` como reparto predeterminado. Los nombres de bloques de `sort` no cambian.

El actualizador ejecuta `core/scripts/migrations/13.0.0-block-defaults.js`.
Migra sólo composición: lista antigua `when` a `whens`, identificador antiguo
`gss` a `gss.id`, y `gss_sheet` a `gss.sheet`, incluidas rutas destino de `get`
y rutas de `remap`. Conserva `org.when` y las fuentes de datos ajenas a `tpl`.
También cubre payloads serializados y nombres de campos en defaults. `--check`
es de sólo lectura; una colisión, alias/merge o entrada no transformable detiene
todos los archivos antes de escribir. Puede reformatear el objeto de composición
afectado; conserva comentarios y cuerpo Markdown. Revisar diffs y compilar.

Guardar y reabrir defaults y elementos en CMS; verificar márgenes/alineación a
ambos tamaños y la carga lazy de la hoja con un identificador público autorizado.
No hace falta habilitar una hoja remota para comprobar su configuración o schema.

## 12.0.0 — 2026-10-21

Las secciones concretas guardan sus valores directamente en `tpl.sections[*]`;
se elimina el envoltorio `params`. El actualizador ejecuta
`core/scripts/migrations/12.0.0-section-fields.js`, disponible con `--check`.
Conserva el cuerpo Markdown y comentarios, rechaza colisiones antes de escribir
y cubre también defaults serializados `tpl` / `tpl.sections`. Los archivos de
secciones reutilizables y `tpl.section` ya eran planos. En el CMS «Contenido»
es un grupo visual plegado: al guardar no se crea ninguna clave adicional.
Los valores concretos de la sección prevalecen sobre los del archivo `file`.
Compilar, abrir una sección con archivo y valores propios, guardar/reabrirla en
el CMS e inspeccionar el YAML antes de marcar compatibilidad raíz.

Los márgenes de caja cambian de nombres: los antiguos `mt`, `mb`, `ml`, `mr`
pasan a `mt_vl`, `mb_vl`, `ml_vl`, `mr_vl`; los antiguos `mt_vs`, `mb_vs`,
`ml_vs`, `mr_vs` pasan a `mt`, `mb`, `ml`, `mr`. Por indicación expresa de Loren,
que no los utiliza en sus consumidores, esta transformación no se incluye en
scripts. Un consumidor externo que los emplee debe renombrarlos manualmente.
El cero sigue siendo explícito; el valor base se hereda al grande y un `_vl`
aislado parte de cero en pequeño. Los defaults estructurados de bloques admiten
`mt`/`mt_vl` para sustituir la separación automática. Verificar ambos tamaños.

## 11.0.0 — 2026-10-21

`data/customs.yml` cambia `sub` por `fields` en cada definición de campo anidado.
El script `core/scripts/migrations/11.0.0-custom-fields.js` renombra sólo esas
claves, conserva comentarios y valores ajenos, y rechaza colisiones `sub/fields`
y aliases/merges antes de escribir. También admite `data/customs.yaml`; si existen
ambos archivos se requiere resolver la colisión. Se puede revisar con `--check`.
No cambia las claves de los datos publicados ni la clave oficial `widget` de
Sveltia. El partial interno `cms/widget.html` pasa a `cms/field.html`; si un
consumidor tiene llamadas propias a `partial "cms/widget"`, debe ajustarlas.
Compilar, inspeccionar el schema y guardar/reabrir un objeto con campos anidados
en el CMS antes de marcar la compatibilidad raíz.

La salida CMS usa las opciones nativas de la versión fijada de Sveltia:
`modes` para Markdown, `allowInput` para color, `decimals` para mapa y
`media_libraries.all.max_file_size` para límites específicos de archivos.
No se migran valores de contenido por esta normalización.

## 10.0.0 — 2026-10-21

Cambios incompatibles de autoría e imágenes. El actualizador ejecuta
`core/scripts/migrations/10.0.0-authoring-api.js` (también en la instalación
legada `themes/sansoul/`), con preflight completo de colisiones antes de escribir.
Front matter TOML/JSON y aliases/merges de autoría requieren migración manual;
el script detiene todo el plan antes de escribir.
Para una copia de desarrollo con cambios locales, ejecuta primero el mismo
script con `--check` desde la raíz y revisa su plan; no fuerces el actualizador.

- Índices `content/<type>/_index.<lang>.md` y definiciones `data/types/*.yml`:
  `permalinks` pasa a `prefix`. Se deben migrar ambos para conservar las URLs
  personalizadas de las fichas. La configuración generada de Hugo conserva su clave oficial `permalinks`.
- Metadata de enlaces Markdown: `homefollow` pasa a `sublock` y `ga4` a
  `ga4:contact`. Sólo títulos con metadata; código literal no se convierte.
- `ga4: true` pasa a `ga4: contact` en contextos de enlace/formulario.
  `false` y los strings vacíos explícitos pasan a `none` para conservar la anulación de defaults heredados al guardar en el CMS.
  Un string solicita un evento adicional; los contactos tipados y formularios
  correctos conservan `contact`, sin duplicarlo si coincide el nombre.
- Botones de caja/galería: `pin` pasa a `il`. Enlaces, menú, callnow y dots:
  `icon` pasa a `il`; `ir` añade el icono derecho. `review.icon`/`icon_right`
  pasan a `il`/`ir`. Los iconos de caja, pasos, campos, FAQ y geografía se conservan.
- Config: `webp` pasa a `imgs_webp`; `img_sizes` se retira. `imgs_quality`
  controla AVIF/WebP (1–100, por defecto60); `imgs_dpr` limita las variantes
  calculables (mayor que0, por defecto2). Las URLs derivadas incluyen identidad del contenido y calidad; no
  referencies manualmente esos archivos generados. Los fondos de altura
  desconocida conservan el techo original para cubrir casos no medibles.
- CMS: medios heredan `duplicate_if_empty`; los cinco grupos de configuración
  son exclusivamente visuales y no cambian el YAML persistido.

Después de migrar: compila, inspecciona el schema CMS, guarda/reabre una entrada
representativa, revisa enlaces con iconos, eventos GA4 sin enviar datos reales,
y compara imágenes normales/fondos a distintos viewports/DPR. Las definiciones
personalizadas GA4 y eventos clave se configuran en cada propiedad por su dueño.

## 9.0.0 — 2026-10-19

### Cambios incompatibles de autoría

- `link` aporta defaults para `links`, incluidas columnas y alineación. Cada
  elemento puede sobrescribirlos. `link.cols/cols_vs` y `links.fit/fit_vs`
  comparten el cálculo de columnas de cajas. Sin columnas, un fit explícito usa
  el 100 % como base; sin fit/columnas, el ancho natural crece con `align_x: grow`.
- `form.cols/cols_vs` y `inputs.fit/fit_vs` reemplazan `inputs.full`. En modo
  automático los campos mantienen mínimo habitual 280 px, pero una sola columna
  encoge si los paddings dejan menos espacio. Los tipos antes completos lo
  siguen siendo salvo fit explícito.
- Se retira `full` de los elementos `inputs` y `links`; la migración convierte
  `full: true` en `fit: 1` y retira `full: false`. Revisa combinaciones con
  columnas nuevas: `fit: 1` representa una columna, no todo el grupo multicolumna.
- `map` pasa a `geo` como defaults de `geos`, incluido el token de `sort`.
  Clases DOM, SDK Leaflet y geometrías `geo` individuales no cambian.
- `box.grow: true` pasa a `box.align_x: grow`. `grow` es una opción de alineación
  en cajas y enlaces, pero sólo es default en `link`.
- Se retiran los tipos `links` h2–h6, hr y br. Por indicación de Loren no hay
  script para migrarlos: no se usan en proyectos consumidores. El catálogo deja
  de mostrarlos.

### Migración y revisión

El script `core/scripts/migrations/9.0.0-authoring-layout.js` realiza las conversiones
reconocidas de configuración de composición; `--check` informa sin escribir.
Necesita `yaml` 2 instalado en el proyecto; si falta, instala las dependencias
declaradas antes de actualizar. El preflight se detiene sin cambiar el checkout
ni los archivos si no puede analizar la configuración.
Valida colisiones antes de modificar archivos. Revisa referencias personalizadas
`get`/`remap`, código y overrides que mencionen las claves retiradas.

Los enlaces tienen un wrapper `.links__item`; adapta CSS personalizado que use
selectores directos `.links > a` o `.links > button`. Prueba anchos por viewport,
herencia, fit null/ausente y campos completos. Regenera el CMS, revisa una entrada
representativa y compila el YAML guardado antes de marcar la compatibilidad.

### Contraste de tarjetas

Las tarjetas con imagen mantienen el degradado encima del contenido; el panel
bajo el texto usa ahora su fondo configurado completo. Revisa overrides de
`.bg-card::before/::after`. Una transparencia de color elegida por el proyecto
sigue siendo transparente: debe validarse con su imagen y sus textos.

### Comandos locales

`sh do local` sirve builds completos de producción y reconstruye al cambiar las
fuentes; `live` pasa a ser alias de `local`, ya no de `cms`. Usa `cms` para editar
con Hugo en desarrollo y `dev` para desarrollo sin editor. Local escucha por
omisión en localhost:1313, no inyecta livereload y responde 503 durante builds o
fallos, evitando servir una salida parcial. Al cerrar elimina `public/` y
`resources/`. Revisa automatizaciones que antes usaran `local`/`live` para CMS.

El comando optativo `sh do preview` incorpora un prototipo local con Hugo
persistente; `--demo` usa archivos virtuales del navegador. No requiere migrar
contenido ni cambia la preview alojada. Consulta [su alcance](docs/cms-live-preview.md).

## 8.1.0 — 2026-10-18

**Impacto:** dimensiones de presentación editables y comandos de desarrollo
separados del CMS. No hay reescritura automática de contenido ni nuevas
versiones de dependencias.

### Revisión del consumidor

- Usa `sh do dev` para desarrollar el sitio: ahora también supervisa el prebuild,
  pero omite administrador, assets del CMS y anotaciones/manifiestos/receptor de
  preview. Si usabas el editor desde `dev`, cambia a `sh do cms`.
- `sh do cms` incluye el editor y la misma vigilancia de prebuild. `live` y
  `local` siguen funcionando como alias; `server` sigue siendo alias de `dev`.
- `sh do build` es el nombre canónico de compilación; `sh do hugo` sigue
  funcionando. `sh do` sin argumentos muestra ayuda. No es obligatorio modificar CI.
- `img_w` y `img_h` sobrescriben la presentación en `box`, `boxes.*` y modales.
  Una medida calcula la otra con el ratio explícito o proporción conocida.
  En Markdown: `{16/9 w360 h220}`, `{w360}`, `{h220}` o `{w360 h220}`.
  `{16/9}` conserva su significado. Comprueba medidas y herencia en la preview.
- `vid_w` y `vid_h` sustituyen los nombres del CMS `vid_width` y `vid_height`.
  Los nombres anteriores siguen como alias de lectura; una clave nueva no nula
  tiene prioridad. No se migran archivos automáticamente: revisa los valores
  legados al editar. Las medidas `img_*` no cambian los hechos del vídeo.
- Se conserva `cookies_legal`: `false` o ausente no espera consentimiento;
  `true` espera y respeta retirada para GA4 («Análisis») y medios externos
  («Medios»: YouTube/Vimeo, mapas y Disqus). Comprueba los textos alternativos,
  concesión, retirada, reactivación y reintento, y revisa la política de cookies
  del proyecto según sus proveedores. Los mapas/comentarios que antes
  se cargaban por intersección ahora esperan «Medios» cuando el flag es `true`.
  No se cambia el valor explícito de un consumidor al actualizar. La referencia
  usa `false`.

## 8.0.0 — 2026-10-15

**Impacto:** nueva sintaxis canónica de metadatos Markdown, selección del motor
derivada del prebuild, metadatos de vídeo persistentes, recursos compartidos y una vista previa
experimental para colecciones de contenido y grupos plegables del CMS. Se mantiene la lectura de Markdown legado y la ubicación
`themes/sansoul`; no se mueve ningún submódulo automáticamente.

### Migraciones automáticas

`sh do update` ejecuta:

1. `core/scripts/migrations/8.0.0-project-config.js`: retira selectores de tema
   redundantes reconocidos, ordena `domain`, `owner`, `name` y actualiza los
   wrappers históricos conocidos. Conserva configuraciones personalizadas con
   un aviso para revisarlas.
2. `core/scripts/migrations/8.0.0-markdown-metadata.js`: convierte los parámetros
   de títulos de enlaces a `{…}`, `nofollow` a `lock` y el ratio de imágenes del
   alt al título. Preserva código y las formas que no puede convertir con
   seguridad; el renderizador mantiene compatibilidad con ellas.

3. `core/scripts/migrations/8.0.0-cms-groups.js`: añade `yaml` a las dependencias
   de ejecución si falta (o la mueve desde desarrollo); conserva versiones
   personalizadas. El actualizador sincroniza el lockfile con el gestor declarado.

Los tres scripts admiten `--check`. La migración no cambia el gestor de paquetes:
pnpm sigue siendo una elección explícita mediante la herramienta documentada.

### Comprobaciones

- Revisa shortcodes y SCSS propios que dependan de `$timestamp`, de
  `partial "func/timestamp"` o de `/draws.<timestamp>.svg#...`: el motor actual
  resuelve SVG por recurso/página y no conserva ese sprite global. Usa el
  parcial `icon` y clases propias para el estado/color del icono, sin construir
  URLs de sprites ni selectores ligados a sus nombres. Esta adaptación de
  código personalizado requiere revisión manual; los scripts de migración no
  reescriben shortcodes ni SCSS arbitrarios.

- Los segmentos CSS pequeños pueden insertarse en HTML. Para una CSP que no
  permita esos bloques, configura `params.assets_inline_css: false`; no añadas
  `unsafe-inline` para resolverlo. Revisa el preview del CMS con su nuevo bootstrap.
- Los formularios admiten `type: range` (`min`, `max`, `step`, `value`). Los radios
  antiguos con `type: bool` siguen funcionando. Comprueba condiciones mixtas
  `||`/`&&` si antes dependían del comportamiento incorrecto.
- Los límites `list.date`/`list.end` son inicio y fin inclusivos y se aplican
  antes de paginar. Las fuentes remotas conservan cero, false y cadena vacía;
  `def` sólo sustituye valores ausentes o null. Revisa mapeos que dependieran de
  usar el default para una celda vacía.
- La caché YouTube se reutiliza por ID sin caducidad automática; `fetchedAt`
  conserva la procedencia. `sh do videos --refresh` actualiza explícitamente los
  vídeos referenciados y conserva overrides. No se borran entradas antiguas,
  sin fecha o ya no referenciadas. La política externa de renovación de Google
  sigue siendo aplicable: revisa [metadatos de vídeo](docs/video-metadata.md)
  antes de extender su persistencia a otros proyectos.

- La nueva dependencia requiere instalación: en consumidores npm, `npm install`;
  en pnpm, `pnpm install --no-frozen-lockfile` tras la migración para sincronizar
  el lockfile. El actualizador lo coordina; CI continúa usando lockfile congelado.
- Los [grupos plegables](docs/cms-field-groups.md) sustituyen el selector `view`
  sin anidar el YAML guardado. No elimines datos `view` existentes en masa:
  algunos campos geográficos usan ese nombre. Verifica editar/guardar/reabrir
  cajas y modales. `params.cms_groups: false` ofrece el editor plano. Los
  serializadores preservan valores, pero pueden normalizar formato y comentarios.
  Con cuerpo Markdown separado, no uses también su clave (`body` por defecto)
  en la cabecera: el formato agrupado rechaza esa colisión para evitar pérdida.
  Revisa `body_field.key`/`body_field.inline` o usa el editor plano si ocurre.
- Revisa imágenes, enlaces especiales y los avisos de migración; compila el
  contenido y abre entradas representativas en el CMS.
- El prebuild genera `theme` y `themesDir` para la ubicación instalada. No edites
  `prebuild/public/hugo.prebuild.yml`. Si quieres mover el submódulo, actualiza
  primero el motor y sigue [el procedimiento](docs/core-migration.md).
- Versiona `data/video_metadata.json` después de revisar los metadatos generados.
  FFprobe solo se necesita para inspeccionar vídeos locales nuevos o cambiados;
  las dimensiones de YouTube no se inventan. Véase [vídeos](docs/video-metadata.md).
- La [vista previa experimental](docs/cms-live-preview.md) queda activada en las
  colecciones de contenido. Revisa su aviso, el Markdown, medios y clic hacia
  campos anidados en `/admin/`. No evalúa `if` ni reconstruye la estructura.
- Los metadatos de medios usan `vid_width`, `vid_height`, `vid_duration`,
  `vid_upload`, `vid_title` y `vid_desc`, además de sus alias históricos.
  El CMS guarda `vid_upload` como fecha UTC `YYYY-MM-DD HH:mm:ss` y el JSON-LD
  la normaliza a ISO 8601. Revisa también un enlace `/shorts/` sin ratio conocido:
  su fallback es vertical.
- Los posters locales generados se guardan en `uploads/video-posters/`; revisa y
  versiona los usados junto con la caché. Los `VideoObject` sin nombre, poster o
  fecha real de publicación se omiten con un aviso.
- Producción comparte segmentos CSS y módulos JS. Revisa la navegación, los
  componentes y cualquier CSP personalizada; desarrollo conserva el bundle
  completo. Los nombres con hash son salidas generadas.

No todas las decisiones anteriores son migraciones automáticas: el cambio de
ruta y la conversión de gestor permanecen explícitos. El actualizador rechaza
árboles con cambios y no hace staging, commits, push ni despliegues.

## 7.7.0 — 2026-10-15

**Impacto:** el motor admite `core/` y la ubicación anterior `themes/sansoul/`.
La referencia copiable usa `core/`; actualizar un consumidor existente no mueve
automáticamente su submódulo.

### Acciones

1. Conserva la ubicación actual o sigue la [migración de ruta](docs/core-migration.md).
   El wrapper, el prebuild, los scripts y los documentos generados resuelven la
   ruta instalada. El nombre interno de Git puede seguir siendo `themes/sansoul`.
2. Regenera README/AGENTS con `sh do root-docs` y ejecuta `sh do check`.
3. Revisa las páginas sencillas y las que contienen componentes interactivos
   con el build de producción antes de sincronizar la versión compatible.
   Desarrollo conserva el pipeline completo.
4. La referencia incluye contenido ficticio para probar colecciones y bloques.
   Ese contenido pertenece al consumidor: actualizar solo el motor no lo copia
   a los sitios existentes. No habilites un proveedor real de formularios en
   las pruebas.

El proceso no cambia el repositorio remoto ni crea commits, staging, push o
despliegues. `sh do update` sigue rechazando cambios pendientes, incluido un
cambio de ruta todavía sin registrar en el índice de Git.

## 7.6.0 — 2026-10-14

**Impacto:** desarrollo local y proyectos que opten por usar pnpm. La conversión
de gestor es opcional; actualizar el tema no convierte otros proyectos.

### Cambios relevantes

- `sh do dev` y `sh do live` son los nombres preferidos de `server` y `local`;
  los nombres anteriores siguen funcionando como alias.
- `live` reinicia Hugo tras un prebuild válido para reconstruir desde cero;
  conserva la última configuración válida cuando el prebuild falla y recupera
  fallos de Hugo asociados a la actualización cuando se corrigen las entradas.
- Los servidores administrados bloquean el proyecto y limpian sus salidas
  generadas al terminar. No ejecutes un build u otro Hugo simultáneo en la misma
  carpeta. Ctrl-C, SIGTERM y SIGHUP permiten limpiar; SIGKILL y apagados no.
- El build y el actualizador respetan el gestor declarado. pnpm requiere una
  versión exacta y un `pnpm-lock.yaml` versionado; npm sigue admitido.
- El pipeline de SVG, fuentes, CSS y JavaScript en producción no cambia.
- La versión recomendada de Hugo pasa de 0.164.0 a 0.168.0 por sus correcciones
  de seguridad. El mínimo del motor sigue siendo 0.164.0; no se usan APIs nuevas.

### Acciones

1. Ejecuta `sh do root-docs` y actualiza tus accesos directos a `dev`/`live`.
2. Comprueba inicio, edición y cierre de ambos servidores; confirma que no quedan
   procesos Hugo ni salidas generadas de esa sesión.
3. Si conviertes a pnpm, sigue el [informe y procedimiento](docs/development-dependencies.md).
   Importa el lockfile sin actualizar versiones, conserva una copia de reversión,
   fija Node/pnpm y valida una instalación congelada y el build completo. No
   actives el virtual store experimental en CI.
4. Compila el proyecto y revisa `/admin/`, la home y los divisores antes de
   sincronizar la versión compatible.
5. Actualiza Hugo local y los `HUGO_VERSION` de despliegue a 0.168.0, manteniendo
   `netlify.toml` y `wrangler.toml` según el flujo de la referencia.
   Revisa los cambios de seguridad, globs y URLs descritos en la
   [comparación de versiones](docs/hugo-0.168.0.md).

### Validación

`sh do check` debe finalizar correctamente. Los proyectos npm continúan
instalando con npm; los convertidos deben compilar con una instalación limpia
`pnpm install --frozen-lockfile`, sin depender de un almacén de otra máquina.
La ruta del submódulo sigue siendo `themes/sansoul`.

## 7.0.0 — 2026-07-28

**Impacto:** todos los proyectos que usen valores globales localizados,
índices de colección o contenido remoto.

### Cambios relevantes

- `content/values.<lang>.yml` pasa a llamarse
  `content/global.<lang>.yml`.
- Los índices `content/<type>/_index.<lang>.md` continúan siendo fuentes
  editables por Sveltia, pero Hugo los monta como recursos y un Content
  Adapter crea sus páginas de sección.
- `data/remote.yml` genera páginas virtuales durante el build principal,
  sin materializar Markdown bajo `prebuild/public/content`.
- Los mounts son estáticos y viven en `hugo.default.yml`; la preconstrucción
  solo genera la configuración que Hugo debe conocer antes de ensamblar el
  sitio.
- `sh do local` publica esa configuración de forma atómica. Hugo la recarga
  dentro del mismo proceso y conserva la última versión válida si falla una
  regeneración.
- La configuración desactiva el `assets/jsconfig.json` autogenerado por Hugo
  para evitar una carrera entre ese cambio de asset y la recarga de
  configuración.

### Acciones obligatorias

1. Ejecuta
   `node themes/sansoul/scripts/migrations/7.0.0-content-adapters.js` desde la
   raíz para renombrar los archivos globales localizados.
2. Ejecuta `sh do root-docs`.
3. Ejecuta el build completo y comprueba una home, un índice de colección,
   una entrada normal y el CMS.
4. Si el proyecto usa `data/remote.yml`, valida una página remota y el
   comportamiento previsto cuando la fuente no esté disponible.

### Automatización

`scripts/migrations/7.0.0-content-adapters.js` renombra de forma idempotente
los archivos localizados. Se detiene sin sobrescribir cuando el destino ya
existe.

### Validación

`themes/sansoul/prebuild/public/` debe contener únicamente
`hugo.prebuild.yml`. El CMS debe guardar los textos globales en
`content/global.<lang>.yml`, y `sh do hugo` debe finalizar sin colisiones entre
índices físicos y virtuales. Tras validar y ejecutar
`sh do migrations mark --yes`, raíz y tema deben indicar `7.0.0`.

## 6.0.2 — 2026-07-27

**Impacto:** proyectos que conserven dependencias o archivos del antiguo
posprocesado de CSS.

### Cambios relevantes

- Se eliminan PurgeCSS y PostCSS porque el pipeline compila SCSS directamente
  con Hugo y Dart Sass.
- Hugo deja de generar `hugo_stats.json`.
- Desaparecen el comando `sh do css-purge`, el script de purgado y
  `postcss.config.js`.

### Acciones obligatorias

1. Ejecuta
   `node themes/sansoul/scripts/migrations/6.0.2-remove-legacy-css.js` desde la
   raíz y revisa el diff y cualquier aviso.
2. Si existe `package-lock.json`, ejecuta `npm install` para sincronizar el
   árbol instalado.
3. Revisa manualmente cualquier `postcss.config.js` personalizado que el script
   haya conservado.
4. Ejecuta el build completo.

### Automatización

`scripts/migrations/6.0.2-remove-legacy-css.js` elimina de `package.json` las
dependencias antiguas, limpia sus entradas de `.gitignore` y borra
`hugo_stats.json`. Solo elimina `postcss.config.js` cuando coincide exactamente
con la antigua copia generada por SanSoul; una configuración personalizada se
conserva y se avisa para revisión. También garantiza en `dependencies` de la
raíz `@fortawesome/fontawesome-free`, `simple-icons`, `sass-embedded`, `sharp`
y `sharp-ico`; conserva las versiones existentes salvo el Sharp histórico
`^0.33.5`, que actualiza a `^0.35.3`. El script es idempotente y no modifica
`package-lock.json` ni instala paquetes.

### Validación

`sh do hugo` debe finalizar correctamente sin generar `postcss.config.js` ni
`hugo_stats.json`. Tras validar y ejecutar `sh do migrations mark --yes`, raíz
y tema deben indicar `6.0.2`.

## 6.0.1 — 2026-07-27

**Impacto:** proyectos que generan imágenes AVIF, Open Graph desde SVG o
favicons durante el postprocesado de producción.

### Cambios relevantes

- Sharp se actualiza de `0.33.5` a `0.35.3`.
- `sharp-ico` permanece en `0.1.5`, su versión vigente.
- La calidad AVIF pasa de `50` a `60` para conservar la fidelidad visual con
  el codificador actualizado.

### Acciones obligatorias

1. Ejecuta
   `node themes/sansoul/scripts/migrations/6.0.1-sharp.js` desde la raíz.
2. Ejecuta `npm install` para sincronizar `package-lock.json` si existe.
3. Ejecuta el build completo.
4. Comprueba una variante AVIF, una imagen Open Graph procedente de SVG y el
   favicon ICO generado.

### Automatización

`scripts/migrations/6.0.1-sharp.js` obtiene la versión de Sharp declarada por
el tema, actualiza la antigua `^0.33.5` y mueve una dependencia existente de
`devDependencies` a `dependencies`. Conserva versiones personalizadas más
nuevas. La instalación y la comprobación de salidas siguen siendo necesarias.

### Validación

`sh do hugo` debe finalizar correctamente y los tres tipos de salida deben ser
archivos de imagen válidos. Tras validar y ejecutar
`sh do migrations mark --yes`, raíz y tema deben indicar `6.0.1`.

## 6.0.0 — 2026-07-27

**Impacto:** todos los proyectos que actualicen a Hugo 0.164.0 o posterior.

### Cambios relevantes

- SanSoul fija Hugo Extended 0.164.0 para desarrollo y despliegue.
- Hugo 0.164 ya no interpreta `y`/`n` como booleanos. En la configuración de
  Hugo, los datos y el front matter administrables se usan `true`/`false`.
  La ausencia o el valor nulo conserva la herencia del selector triestado.
- El pipeline SCSS usa Dart Sass en lugar del LibSass deprecado. En local puede
  instalarse una vez en el `PATH` sin Node; la dependencia `sass-embedded` del
  proyecto actúa como respaldo para los builds de producción.
- Los estilos del tema y del CMS usan el sistema de módulos de Sass; los
  parciales propios deben usar `@use` y declarar explícitamente sus
  dependencias.
- La configuración del tema exige Hugo 0.164.0 como versión mínima.
- Los defaults, contenidos, arquetipos y ejemplos del tema usan booleanos YAML
  reales `true`/`false`, compatibles con YAML 1.2 y con la evaluación booleana
  de Hugo.

### Acciones obligatorias

1. Ejecuta
   `node themes/sansoul/scripts/migrations/6.0.0-explicit-booleans.js` desde la
   raíz para convertir los booleanos, declarar `sass-embedded` con la versión
   del tema y sincronizar cualquier `HUGO_VERSION` existente en
   `netlify.toml` y `wrangler.toml`.
2. Si existe `package-lock.json`, ejecuta `npm install` para sincronizarlo.
3. Para desarrollo sin `node_modules`, instala Dart Sass standalone una vez en
   el `PATH`; en macOS: `brew install sass/sass/sass`.
4. Ejecuta `sh do root-docs`.
5. Compila con Hugo Extended 0.164.0 y ejecuta una auditoría con
   `--logLevel info` para detectar deprecaciones.
6. Valida el proyecto actual, el CMS generado y la copia de `_examples/`.

### Automatización

`scripts/migrations/6.0.0-explicit-booleans.js` convierte de forma idempotente
los escalares `y`/`n` en YAML y front matter a `true`/`false`, declara en la
raíz la versión de `sass-embedded` del tema y sincroniza los `HUGO_VERSION`
que ya existan en `netlify.toml` y `wrangler.toml` con
`module.hugoVersion.min`. No crea configuraciones ausentes ni toca uploads o
salidas generadas.

### Validación

El script debe indicar que no quedan booleanos heredados en una segunda
ejecución. `sh do hugo` debe finalizar con Hugo Extended 0.164.0 y la auditoría
no debe informar usos deprecados. Tras ejecutar
`sh do migrations mark --yes`, raíz y tema deben indicar `6.0.0`.

## 5.1.3 — 2026-07-27

**Impacto:** todos los proyectos que mantengan documentación en `dna/`.

### Cambios relevantes

- El contrato de agentes aclara que el ADN contiene solo identidad, audiencia, criterios editoriales, diseño, negocio, integraciones y excepciones propias del proyecto.
- El ADN no debe repetir arquitectura, flujos de trabajo, validaciones, seguridad ni uso genérico ya documentados en los README/AGENTS de la raíz o del tema.
- Toda petición de cambio reutilizable en README/AGENTS raíz debe aplicarse primero en `templates/root/` y regenerarse en el consumidor; las particularidades locales se redirigen al ADN.

### Acciones obligatorias

1. Ejecuta `sh do root-docs` para sincronizar el contrato raíz.
2. Revisa los documentos de `dna/` y elimina o sustituye por enlaces cualquier repetición de instrucciones genéricas de README/AGENTS.
3. Ejecuta el build completo y las comprobaciones proporcionales al proyecto.

### Validación

Una segunda ejecución de `sh do root-docs` no debe producir cambios. El ADN debe conservar únicamente contexto y restricciones propios del proyecto. Tras validar y ejecutar `sh do migrations mark --yes`, raíz y tema deben indicar `5.1.3`.

## 5.1.1 — 2026-07-23

**Impacto:** proyectos que todavía conservan README/AGENTS raíz no generados o un ADN sin completar.

### Cambios relevantes

- `sh do root-docs --force` reemplaza los documentos raíz antiguos sin copiar ni exigir que se traslade su contenido a `dna/`.
- Si falta `dna/_index.md`, el comando crea únicamente el scaffold del tema.
- Los agentes deben preguntar al usuario cuando el índice DNA falte, esté vacío o conserve solamente los textos orientativos.

### Acciones obligatorias

1. Ejecuta `sh do root-docs --force` si README/AGENTS todavía no son generados; su contenido anterior se descartará.
2. Completa `dna/_index.md` de forma independiente. No deduzcas particularidades desde los documentos reemplazados.
3. Ejecuta el build completo y las comprobaciones proporcionales al proyecto.

### Validación

Una segunda ejecución de `sh do root-docs` no debe producir cambios. El ADN no debe contener texto procedente de README/AGENTS antiguos. Tras validar y ejecutar `sh do migrations mark --yes`, raíz y tema deben indicar `5.1.1`.

## 5.1.0 — 2026-07-18

**Impacto:** todos los proyectos compatibles con `5.0.0`.

### Cambios relevantes

- Se incorpora el registro versionado de migraciones y la comparación entre los paquetes raíz y tema.
- README y AGENTS raíz pasan a generarse desde `templates/root/` mediante `sh do root-docs`.
- `dna/_index.md` pasa a ser la fuente obligatoria de identidad, particularidades y rutas documentales del proyecto.
- `sh do local` incorpora regeneración supervisada de la preconstrucción.

### Acciones obligatorias

1. Si los archivos raíz son antiguos, ejecuta `sh do root-docs --force`; si faltan o ya son generados, ejecuta `sh do root-docs` sin `--force`.
2. Define `dna/_index.md` independientemente; no copies ni deduzcas contenido desde README/AGENTS antiguos.
3. Revisa el diff y confirma que README/AGENTS solo contienen información genérica.
4. Ejecuta el build completo y las comprobaciones proporcionales al proyecto.

### Validación

Una segunda ejecución de `sh do root-docs` no debe producir cambios. Tras validar y ejecutar `sh do migrations mark --yes`, `sh do migrations check` debe indicar que raíz y tema están en `5.1.0`.

## 5.0.0 — línea base

**Impacto:** proyectos anteriores a la línea base `5.0.0`.

### Acciones obligatorias

1. No ejecutes el actualizador seguro en un proyecto anterior a `5.0.0`: se detendrá sin mover el submódulo.
2. Completa una migración verificada a la estructura de `5.0.0`, incluidas las transformaciones auxiliares anteriores al tema público, en especial los iconos, la configuración de recursos y los movimientos finales de medios y fuentes.
3. Compila y valida el proyecto en la línea base `5.0.0`. Solo después actualiza SanSoul y aplica las migraciones posteriores.

### Validación

`sh do hugo` debe finalizar correctamente en la línea base antes de continuar con versiones posteriores.
