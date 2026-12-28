# Manual de un proyecto SanSoul

Este es el manual humano compartido para el repositorio que consume SanSoul. Vive dentro de `core/` para distribuirse con el motor, pero los comandos y rutas parten de la raíz del proyecto. Los consumidores existentes también pueden conservar `themes/sansoul/`.

Para la arquitectura interna del tema, consulta [`core/README.md`](README.md). Las instrucciones operativas se generan directamente en el `AGENTS.md` raíz desde `core/templates/root/AGENTS.md`; no son una traducción de este manual.

## Principios del proyecto

- La raíz contiene la configuración, el contenido y las personalizaciones de un sitio concreto.
- `core/` contiene el motor compartido y es un submódulo Git.
- Se priorizan los datos y la composición de secciones frente a los overrides de layouts.
- Los README se dirigen a personas y están escritos en español; los AGENTS se dirigen a agentes y están escritos en inglés. Se actualiza solo el documento cuya audiencia o contrato haya cambiado.
- No se deben incluir credenciales ni secretos en archivos rastreados: el contenido del sitio, la configuración generada del CMS y los parámetros de Hugo pueden terminar publicados.

## Requisitos e instalación

Necesitas Git y Hugo Extended. Para desarrollar sin `node_modules` en cada
proyecto, instala Dart Sass una sola vez en el `PATH`
(`brew install sass/sass/sass` en macOS). Node.js se requiere para los servidores
administrados y el build completo; `sh do build` instala las dependencias ausentes
con el gestor del proyecto. Node se fija en `.node-version`; Hugo y Wrangler, en
el motor (`core/ci/run` y `core/package.json`).

```sh
git clone --recurse-submodules <url-del-repositorio>
cd <carpeta-del-proyecto>
sh do dev
```

Si el repositorio ya estaba clonado:

```sh
git submodule update --init --recursive
```

Solo debes usar `git submodule add https://github.com/seacomoseo/sansoul.git core` al crear un repositorio nuevo que aún no tenga la entrada de SanSoul en `.gitmodules`.

## Comandos principales

Ejecuta todos los comandos desde la raíz:

| Comando | Función |
| --- | --- |
| `sh do dev` | Vigila sitio y prebuild, con salida en disco y sin generar CMS ni preview. |
| `sh do cms` | Servidor del CMS con salida en disco, invalidación de rutas eliminadas y regeneración atómica del prebuild. |
| `sh do preview --demo` | Prototipo de preview estructural con Hugo persistente en una copia temporal; demo virtual sin escrituras en el proyecto. |
| `sh do local` | Sirve producción en localhost:1313 y repite el build completo al cambiar las fuentes; alias `live`. |
| `sh do build` | Ejecuta la compilación completa y el posprocesado de imágenes. |
| `sh do update` | Actualiza SanSoul, ejecuta migraciones automáticas, regenera README/AGENTS y compila; hace preflight y se detiene ante cambios locales o conflictos. Sin terminal interactiva (agente, cron, `ssh` sin `-t`) pasa solo a modo no interactivo (`CI=true`), desde 14.38. |
| `sh do update --check` | Comprueba el plan y los conflictos sin cambiar archivos ni el commit activo del tema. |
| `sh do migrations` | Muestra las adaptaciones pendientes para la versión instalada del tema. |
| `sh do root-docs` | Genera README/AGENTS raíz desde las plantillas canónicas del tema. |
| `sh do prebuild` | Regenera únicamente la configuración previa requerida por Hugo. |
| `sh do imgs` | Regenera favicon, PNG derivados y variantes AVIF a partir de los manifiestos del build. |
| `sh do up [mensaje]` | Guarda todo en un commit, trae lo nuevo del remoto y sube. Sin mensaje, pone la fecha y los primeros archivos cambiados. |
| `sh do down` | Trae lo nuevo del remoto sin tocar lo que estás editando. |
| `sh do fonts` | Convierte las fuentes `.ttf`/`.otf` de `assets/fonts/` en los `.woff2` de `uploads/fonts/` que busca el build. |
| `sh do new` | Alta o revisión del proyecto fuera de su carpeta (GitHub, Cloudflare, GitLab, GA4, Search Console, Drive). Sin `--apply` solo muestra el plan. |

`public/`, `resources/`, `.hugo_build.lock` y `core/prebuild/public/` son salidas generadas. No deben editarse a mano.

`dev`, `cms` y `local` eliminan esas salidas al cerrar con Ctrl-C, SIGTERM, SIGHUP o una
salida normal. Alias: `server` = `dev`, `live` = `local`, `hugo` = `build`.
`sh do` sin argumentos muestra ayuda. Hay un bloqueo por
proyecto: no ejecutes dos servidores administrados ni un build simultáneo en
la misma carpeta; usa copias independientes. SIGKILL, un apagado o un fallo del
sistema no permiten ejecutar la limpieza. El siguiente arranque detecta el
bloqueo abandonado.

### Subir y bajar cambios (`up` y `down`)

`sh do up` y `sh do down` nunca se quedan a medias. Si alguien ha subido cambios
mientras trabajabas, los integran con los tuyos. Cuando el choque tiene una única
respuesta razonable, lo resuelven solos: el `pnpm-lock.yaml` se regenera, README,
AGENTS y el workflow vuelven a generarse y, si `core` avanzó en los dos lados, se
queda la versión más nueva. Si no:

1. deshacen la integración y dejan tu carpeta exactamente como estaba;
2. guardan una copia de tu trabajo en una rama `local/AAAA-MM-DD-HHMM` y la suben;
3. escriben un encargo listo para pegarle a un agente, con la rama, los archivos en
   conflicto y los pasos. Lo muestran en pantalla, lo copian al portapapeles si
   pueden (Mac, Linux con escritorio, Termux) y lo guardan en
   `.git/sansoul-agent-prompt.md`.

`down` aparta un momento lo que tengas sin guardar y lo devuelve tal cual. Los
cambios dentro de `core/` no se suben desde aquí: el motor es otro repositorio y
se actualiza con `sh do update`.

### Alta y migración de proyectos (`new`)

`sh do new` prepara todo lo que un proyecto necesita fuera de su carpeta. Primero
muestra lo que ya existe (✓) y lo que haría (+), sin tocar nada; con `--apply` lo
hace. Repetirlo es seguro: cada paso busca sus recursos por nombre y solo crea lo
que falta. Al final lista lo que solo puede hacer una persona.

```sh
# Proyecto nuevo (desde cualquier carpeta; se clona en ~/repos/<dominio>)
sh ~/repos/sansoul/do new acme.es --owner acme --project "Clínica Acmé" --mails cliente@acme.es
sh ~/repos/sansoul/do new acme.es --owner acme --project "Clínica Acmé" --mails cliente@acme.es --apply

# Proyecto existente (desde su raíz; lee hugo.yml): migración o revisión
sh do new --only ci-token,gitlab,drive --apply
```

Pasos, en este orden:

1. **repo**: repositorio privado `<org>/site` copiado de `sansoul-demo`, con el motor en `core/` (un repo de cliente
   público pasa a privado).
2. **team**: en la organización, las cuentas de Loren como owners (respaldo), equipo `operations` (admin) y `clients` (maintain: contenidos y CMS), con los usuarios
   de GitHub del cliente (`--members`).
3. **cloudflare**: la cuenta del cliente, que se llama como el proyecto (`params.project`, el nombre de su nota del
   Vault). Se encuentra por la zona del dominio, por el Worker o por ese nombre (o `--cf-account`); una cuenta puede
   tener varios dominios. Solo se renombra si aún tiene el nombre por defecto o el del dominio. Y su subdominio
   workers.dev, que es el de la org: el Worker se llama como el repo (`<repo>.<org>.workers.dev`, p. ej.
   `site.acme.workers.dev`; `params.worker` solo para otro nombre). Worker, D1 y KV los crea el CI en el primer despliegue.
4. **ci-token**: token de Cloudflare limitado a esa cuenta, guardado como secreto `CLOUDFLARE_API_TOKEN`.
5. **gitlab**: copia de refuerzo `seacomoseo/<org>` (o `<org>-<repo>`; `seacomoseo/<repo>` si el repo está en la org `seacomoseo`) con su propia clave (`GL_DEPLOY_KEY`).
6. **netlify** (solo con `params.netlify`): comprueba el secreto `NETLIFY_AUTH_TOKEN`; el CI crea el espejo.
7. **ga4**: propiedad en la cuenta de Sea Como SEO con flujo web, retención de 14 meses, evento clave `contact`,
   dimensiones `id`, `label` y `type`, y acceso de lectura para los correos del cliente. El ID va a
   `data/config.yml` (`ga4`), que el cliente puede cambiar desde el CMS.
8. **gsc**: propiedad de dominio en Search Console. Se verifica por DNS y se envía el sitemap con `--production`.
9. **drive**: `<Proyecto>.md` (notas) y `<Proyecto> accesos.tsv` (accesos, sin contraseñas; uno por cliente aunque
   tenga varias webs) en la carpeta SanSoul, propiedad de Sea Como SEO y compartida con `params.drive_mails`; el enlace queda en `params.drive_url`.
   Los destinatarios (de la hoja y de la lectura en GA4) salen en el plan. Si vienen de `hugo.yml` y no de `--mails`,
   `--apply` pregunta antes de compartir; sin terminal interactiva no comparte y deja el comando con `--mails` para
   repetirlo. Un `--mails` confirmado sustituye también `params.drive_mails`.
10. **forms-history**: copia los envíos del proyecto desde la hoja central de formularios (pestañas
    `<dominio>#<formulario>`) a su base de datos de Cloudflare, para verlos en el panel «Formularios» del CMS. Crea la
    base si falta; repetirlo solo añade lo nuevo y no envía nada. Necesita el paso **cloudflare** en la misma
    ejecución: `sh do new --only cloudflare,forms-history`. **Obligatorio en toda migración de un proyecto con
    formularios** (si no, el panel arranca sin su histórico). Detalle en [forms/README.md](forms/README.md).
11. **gmail**: deja listo «Conectar Gmail» en los paneles de Correo y Formularios. Guarda en el Worker
    `FORMS_GOOGLE_CLIENT_ID` y `FORMS_GOOGLE_CLIENT_SECRET` (cliente OAuth «SanSoul Web») y `FORMS_GRANT_KEY` (una por
    proyecto, nunca se sustituye: cifra las cuentas ya conectadas). Necesita el Worker (en un proyecto nuevo, repetir
    tras el primer despliegue) y el paso **cloudflare** en la misma ejecución: `sh do new --only cloudflare,gmail`.
    Avisa si `params.worker_vars` no tiene `FORMS_PROVIDER: gmail` y `FORMS_GMAIL_DEFAULT`, y recuerda registrar la
    URI de retorno `https://<dominio>/api/forms/admin/google/callback` en el cliente OAuth.
12. **publish**: commit y push de lo que hayan cambiado los pasos (en un proyecto nuevo, el primer push).
13. **retire** (solo con `--retire`, con la migración comprobada): borra el Cloudflare Pages antiguo y el repo antiguo
    `seacomoseo/<dominio>`, con copia previa. No toca nada si el dominio aún apunta a Pages o si el repo antiguo
    tiene cambios posteriores a la migración.

**Migrar un proyecto anterior a 14** (p. ej. 13.x): `sh do new` lee `params.owner` y `params.repo`, que llegan con
14.0.0, así que el orden es:

1. Copiar el repositorio a la org del cliente y clonarlo.
2. Actualizar el motor desde su raíz, con el árbol limpio y el servidor local parado:
   `sansoul_update=$(curl -fsSL https://raw.githubusercontent.com/seacomoseo/sansoul/main/scripts/update-project.sh) && sh -c "$sansoul_update"`.
3. Revisar en `hugo.yml` `params.owner` y `params.repo` (org y repo de destino) y confirmar el cambio.
4. `sh do new` (plan) y `sh do new --apply`.

Si se ejecuta `sh do new` antes de actualizar, se detiene y recuerda estos pasos.

**Lo que el script no puede hacer** (sale en «Solo Loren» al final de cada ejecución; repásalo en cada alta o
migración):

- **Avatar de la organización** con el icono del cliente en PNG o JPG cuadrado; basta el símbolo, sin el texto del logo (GitHub no tiene API para esto).
- **Aprobar «CMS Authenticator» en la organización.** Las organizaciones nuevas restringen las aplicaciones de terceros;
  sin esta aprobación el CMS inicia sesión pero dice que no tiene acceso al repositorio. Se hace como owner con el botón
  «Grant» de la aplicación.
- **Producción**, con aprobación: `--only cloudflare,gsc --production`, y después `--retire` (plan y `--apply`).
- **Tras el paso a producción**, pedir al cliente que conecte su cuenta de Google en la página «Correo» del CMS (o en
  «Formularios»), para que los avisos salgan de su Gmail y los adjuntos vayan a su Drive. Si prefiere Brevo, SMTP2GO
  o un SMTP propio, lo añade en esa misma página con su clave y verifica su dominio en el proveedor
  ([mail/README.md](mail/README.md)).
- Crear la cuenta de Cloudflare si no existe, y el token de Netlify si el proyecto usa espejo.

Lo que toca producción (zona del dominio, DNS, dominio del Worker, verificación) solo
se hace con `--production`, después de aprobarlo. `--rotate` renueva el token de CI y
la clave de GitLab. Las credenciales se leen de variables de entorno o de
`~/.config/agentes/secrets/` (el VPS de los agentes); nunca se escriben en el repo
ni se muestran.

### Dependencias compartidas con pnpm

Hugo recomendado: **0.168.0** (mínimo del motor: 0.164.0). La
[comparación y validación de la actualización](docs/hugo-0.168.0.md) recoge los
cambios de seguridad y compatibilidad. El CI la instala desde `core/ci/run`.

Cada repositorio mantiene su propio `package.json` y `pnpm-lock.yaml`. No se
necesita un monorepo ni un workspace compartido. El almacén de contenido de pnpm
reutiliza paquetes entre proyectos, incluidas versiones distintas; el virtual
store estable sigue dentro de `node_modules/.pnpm` de cada proyecto.

En los proyectos convertidos, usa Node y pnpm en las versiones fijadas. Instala
dependencias al clonar o cuando cambie el lockfile; no en cada arranque:

```sh
# Activa previamente Node según .node-version y pnpm según packageManager.
# Diagnóstico opcional: pnpm --version; pnpm store path
pnpm install --frozen-lockfile
sh do dev
sh do cms
sh do build
```

La configuración de referencia fija pnpm 10.28.2 y el virtual store de proyecto.
No cambia configuración global. El almacén debe estar en el mismo sistema de
archivos que los proyectos para aprovechar enlaces o copias CoW. En un entorno
normal, pnpm lo ubica en `~/Library/pnpm/store` en macOS o
`~/.local/share/pnpm/store` en Linux; compruébalo con `pnpm store path`. No borres
ese almacén ni los `node_modules` ajenos para migrar un proyecto.

El modo experimental se prueba por comando con
`pnpm install --frozen-lockfile --config.enable-global-virtual-store=true`.
No es el modo recomendado por defecto y no debe activarse en CI. Hugo 0.166+
restringe symlinks e imports fuera de sus rutas permitidas; el modo global
requiere una validación adicional y no se habilita ampliando permisos generales.
En pnpm 10 la
opción se llama `enableGlobalVirtualStore`; `virtualStoreType` pertenece a
versiones posteriores. Cambiar de modo puede requerir reinstalar el
`node_modules` propio; no compartas una carpeta mutable de dependencias mediante
un enlace a `../_tools/node_modules` entre proyectos con versiones distintas.

El build utiliza el gestor declarado y exige el lockfile de pnpm. Las
migraciones que modifican dependencias actualizan el lockfile de ese gestor
antes de compilar. `sh do update` convierte automáticamente los proyectos npm a pnpm;
ya no es opcional.
Consulta el [informe de pruebas y migración](docs/development-dependencies.md)
antes de convertir otros proyectos.

### Recursos de producción

Los segmentos CSS autocontenidos de hasta 1 KiB se insertan en su posición
original, sin cambiar la especificidad ni la cascada. Para mantener todos como
archivos externos, usa `params.assets_inline_css: false` en `hugo.yml`.

Producción selecciona módulos completos de JavaScript y SCSS según los
componentes renderizados, incluidos los modales ocultos. No elimina estados
dinámicos por no aparecer activos en el HTML. JavaScript comparte módulos ESM
y CSS comparte segmentos contiguos, manteniendo el orden de la cascada. Hay más
peticiones y algo más de transferencia en la primera carga; navegar reutiliza
el código común. Desarrollo mantiene los bundles completos. Las fuentes de texto conservan todos sus pesos y solo precargan los
roles críticos; los binarios idénticos de una familia comparten URL en producción.

Las integraciones personalizadas que no se pueden inferir conservan el modo
completo. Para desactivarlo explícitamente, configura `params.assets_full: true`
en `hugo.yml`. Es un ajuste técnico de integración; no un campo editorial nuevo
del CMS. Consulta el [contrato y mediciones](docs/production-assets.md).

## Estructura del repositorio

### Contenido y datos

- `content/`: contenido traducible.
  - `content/<type>/*.<lang>.md`: entradas de una colección.
  - `content/<type>/_index.<lang>.md`: metadatos y URL de la página índice de una colección.
  - `content/single/_home.<lang>.md`: página de inicio de cada idioma.
  - `content/single/*.<lang>.md`: páginas únicas componibles.
  - `content/page/*.<lang>.md`: páginas simples; algunas tienen una implementación predeterminada en el tema.
  - `content/global.<lang>.yml`: valores globales por idioma, como menú, botones flotantes y pie.
- `data/`: configuración que Hugo fusiona con los valores del tema.
  - `data/config.yml`: comportamiento general, integraciones y CMS.
  - `data/langs.yml`: idiomas y ajustes por idioma.
  - `data/styles.yml`: tipografías, iconos, colores y estilos globales.
  - `data/types/*.yml`: colecciones y plantillas por tipo.
  - `data/section/*.yml`: secciones reutilizables del constructor de páginas.
  - `data/defaults.yml`: valores predeterminados aplicados por idioma, tipo o ruta.
  - `data/customs.yml`: campos de contenido personalizados que también se exponen en el CMS.
  - `data/remote.yml`: fuentes remotas que el Content Adapter transforma en páginas virtuales.
  - `data/redirects.yml`: redirecciones generadas para el despliegue. En
    Cloudflare, las reglas que siguen al primer comodín o marcador consumen el
    límite dinámico. Coloca primero las rutas exactas cuando su precedencia lo
    permita. SanSoul conserva el orden de las reglas del proyecto.
  - `data/resources.yml`: recursos que CSS, JavaScript o datos dinámicos usan sin pasar por los layouts; los usos renderizados se agrupan automáticamente.
- `dna/`: identidad, criterios y restricciones particulares del proyecto.
  - `dna/_index.md`: resumen obligatorio e índice que indica qué otros documentos consultar según la tarea.

Desde Hugo 0.164, `y` y `n` son cadenas, no booleanos. En `hugo.yml`,
`content/` y `data/` escribe `true` o `false`; en los campos pseudobooleanos
que administra el CMS, la ausencia o el valor nulo hereda el valor de la
cadena de merges.

### Personalización y archivos públicos

- `assets/_custom.scss`: estilos adicionales incluidos en el CSS final.
- `assets/custom.js`: JavaScript adicional, si existe.
- `assets/robots.txt`: reglas adicionales para rastreadores; el sitemap se incorpora durante el build.
- `assets/llms.txt`: contenido adicional para el archivo `llms.txt` generado.
- `uploads/`: medios originales administrables por el CMS.
- `assets/fonts/`: fuentes propias en `.ttf`/`.otf` (no se publican). `sh do fonts` las convierte en `uploads/fonts/<familia>-<peso>[-italic].woff2`; las de Google Fonts no necesitan nada porque las descarga el build.

`uploads/foo/bar.png` se monta como recurso y como archivo estático. En el contenido se referencia mediante `/u/foo/bar.png`, no mediante `/uploads/...`.

### Recursos dinámicos

Los iconos usados por layouts, shortcodes, render hooks y componentes se registran al renderizar la página. Solo los recursos consumidos indirectamente por CSS, JavaScript o contenido dinámico necesitan declararse en `data/resources.yml`:

```yaml
glyphs: [arrow_forward]
svgs: [svg:base/logo, brand:github]
divs: [waves]
```

En desarrollo (`dev` y `cms`), los SVG se resuelven por página sin agrupar por uso global: cada icono o imagen usa un archivo independiente y cada conjunto local de divisores usa su hoja. Los archivos conservan URLs con hash; las fuentes de símbolos usan el recurso local completo. Esta vía prioriza la respuesta del servidor y no cambia la salida de producción.

En producción, declara aquí solo los recursos que CSS, JavaScript o contenido dinámico usan sin pasar por los layouts. SanSoul detecta los SVG usados por layouts y contenido al renderizar, y agrupa los recursos seguros por el conjunto exacto de páginas que los utiliza. Los iconos usados solo en una página se insertan allí, salvo que esa página ya necesite un sprite para imágenes SVG o divisores; en ese caso comparten ese archivo. Las animaciones se mantienen dentro del documento de cada página; los SVG con IDs en colisión o reglas `<style>` quedan como archivos independientes y se siguen usando con `<use>`.

Los SVG usados como imágenes conservan `<img>`, `alt` y la carga diferida. Imágenes, iconos seguros y divisores que aparecen en las mismas páginas pueden compartir un sprite; cada `<img>` apunta a su vista, mientras los iconos quedan dentro de `<defs>` y no aparecen dentro de ella. Los grupos se calculan automáticamente por conjunto de páginas de uso. Los sprites conservan raíces SVG anidadas, gradientes, referencias internas y animaciones; no se convierten a `<symbol>`. No hace falta declarar grupos manuales.

Las fuentes y los SVG publicados usan SHA-256 truncado a 12 caracteres hexadecimales. En JavaScript, el bundle de cada página expone el mapa `icons` mediante `@params`, con las claves SVG normalizadas existentes y las URLs finales. En CSS se publican propiedades `--sansoul-svg-<id>` con la URL del SVG. Los nombres `brand:` usan los mounts existentes de Font Awesome Brands y Simple Icons.

### ADN del proyecto

`dna/_index.md` es obligatorio y se lee antes de trabajar. Resume la identidad y las restricciones del sitio, enumera los demás documentos de `dna/` y explica cuándo consultar cada uno. Un agente no debe cargar todo el directorio por defecto: lee el índice y abre solo las referencias pertinentes para la tarea. Si el índice falta, está vacío o conserva únicamente los textos orientativos de la plantilla, debe preguntar al usuario cómo definirlo antes de realizar trabajo específico del proyecto.

Utiliza Markdown para las reglas y resúmenes que deban buscarse con facilidad. PDF, imágenes y otros originales pueden convivir como fuentes de apoyo, siempre enlazados desde el índice con una indicación clara de su autoridad. Copy, audiencia, identidad visual, negocio e integraciones son ejemplos, no una estructura obligatoria.

Las particularidades nunca deben añadirse a README/AGENTS raíz porque son generados. `sh do root-docs` crea un índice orientativo cuando falta, pero no copia en él contenido de documentos antiguos. Después, el ADN pertenece exclusivamente al proyecto y no se sobrescribe al sincronizar.

### Operación del proyecto

- `hugo.yml`: URL base y parámetros del proyecto —específicos, no secretos—, incluida su identidad de despliegue (`owner`, `repo`, `worker`, `netlify`, `worker_vars`; `domain` sale del host de `baseURL`).
- `package.json`: dependencias Node utilizadas por Hugo y los scripts de posprocesado.
- `.github/workflows/sansoul.yml`: stub generado por `sh do root-docs`; toda la lógica está en `core/ci/run`.
- `worker/` (generado, fuera de Git): entrada del Worker, manifiesto de formularios y `wrangler.jsonc`.
- `TODO.md`: lista humana de tareas y anotaciones; los agentes no deben leerla ni modificarla salvo petición expresa.

## El ciclo de construcción

SanSoul usa dos compilaciones de Hugo.

1. El wrapper raíz `do` delega en `core/do`.
2. La preconstrucción ejecuta el sitio Hugo de `core/prebuild/`.
3. Ese sitio combina `hugo.yml`, idiomas, tipos, defaults y metadatos de índices.
4. Publica atómicamente `core/prebuild/public/hugo.prebuild.yml`.
5. La compilación principal carga, en orden, la configuración base del tema, la configuración generada y `hugo.yml`.
6. Los mounts estáticos exponen contenido, datos, uploads, iconos y dependencias; el Content Adapter crea índices de colección y páginas remotas.
7. En producción, el script de imágenes procesa los manifiestos creados por Hugo.

Tanto `sh do dev` como `sh do cms` vigilan las entradas de la preconstrucción, agrupa cambios rápidos y regenera la configuración de forma serial y atómica. Después de una regeneración válida reinicia Hugo y rehace el build completo. Una preconstrucción fallida conserva la última configuración válida; si Hugo cae durante una actualización, el supervisor lo recupera al corregir las entradas. Se actualizan automáticamente al cambiar:

- `data/config.yml`, `data/langs.yml`, `data/defaults.yml` o `data/customs.yml`;
- `data/types/*.yml`, salvo cambios estrictamente internos a `tpl` que Hugo pueda recargar;
- `content/<type>/_index.<lang>.md`, especialmente `prefix`.

Los cambios en `data/remote.yml` y `content/global.<lang>.yml` se reconstruyen directamente dentro del proceso principal de Hugo.

## Markdown, vídeos y vista previa del CMS

Los títulos Markdown usan llaves para los parámetros: `[Texto](/ruta/ "{lock blank}")`
y `![Descripción](/u/imagen.jpg "Leyenda {3/2}")`. El ratio ya no ocupa el texto
alternativo de la imagen. Las dimensiones de presentación usan tokens explícitos:
`![Descripción](/u/imagen.jpg "Leyenda {16/9 w360 h220}")`. Se puede indicar solo
`w360`, solo `h220` o combinarlos con el ratio; el lado que falta se calcula
según ese ratio o la proporción intrínseca. En `box` y `boxes.*` se usan `img_w`
y `img_h`, enteros positivos en píxeles. Si se indican ambas medidas, se usan
ambas. Una imagen remota sin medidas conocidas ni ratio conserva solo el lado
indicado, sin descargarla para calcular el otro. Estos ajustes no modifican los
metadatos reales del vídeo.
El CMS escribe esta sintaxis y el renderizador sigue
leyendo la anterior; la [migración](docs/markdown-metadata.md) convierte las formas
reconocidas sin reescribir código ni contenido ambiguo.

El [sistema de vídeos](docs/video-metadata.md) completa una caché versionable con
FFprobe para archivos locales y las APIs disponibles de YouTube/Vimeo. Puede
extraer el primer fotograma local como poster; no descarga vídeos externos.
`sh do videos` actualiza la caché; los builds lo hacen automáticamente y los
servidores vigilan cambios. El HTML siempre dispone de dimensiones de
presentación, que se mantienen separadas de los metadatos reales. Solo un ratio
escrito por el autor activa `.img--ratio`. El poster usa los tamaños del vídeo.
El schema omite vídeos que carezcan de los datos obligatorios de Google, con
un aviso; no inventa fechas de publicación.
Los ajustes opcionales de cada vídeo son `vid_w`, `vid_h`,
`vid_duration`, `vid_upload`, `vid_title` y `vid_desc`; también se editan desde
el CMS. `vid_width` y `vid_height` siguen como alias de lectura para consumidores
existentes; si la clave nueva tiene un valor no nulo, tiene prioridad. No se reescriben
archivos automáticamente. `vid_upload: '2025-01-01 00:00:00'` se interpreta como UTC.

Con `cookies_legal: true`, GA4 espera «Análisis» y YouTube, Vimeo y Disqus
esperan «Medios». La retirada del permiso detiene los componentes correspondientes.
Con `false` o sin el ajuste, estos componentes cargan sin esperar selección.

Los mapas y los campos geográficos cargan al acercarse a la vista. Leaflet y
Leaflet Draw se sirven desde el propio sitio. El navegador pide las imágenes de
OpenStreetMap o Google mediante CORS anónimo, sin enviar las cookies del proveedor
ni aceptar cookies de esas respuestas. El proveedor recibe la IP y los datos de
la petición de la tesela. La capa inicial depende de la configuración y las otras
capas solo solicitan imágenes cuando se seleccionan. Las coordenadas o figuras
del formulario siguen siendo datos del formulario. Editarlas o borrarlas
actualiza sus campos condicionales.

Si el navegador impide guardar la selección, el banner permanece abierto y no
anuncia una aceptación. Intenta restaurar los valores anteriores si hubo una
escritura parcial; si el almacenamiento también impide borrar o restaurar, no
puede garantizarse una revocación persistida. Retirar una integración tampoco
deshace un SDK ya ejecutado ni las peticiones enviadas antes de la retirada.

La [vista previa visual experimental](docs/cms-live-preview.md) se activa en las
colecciones de contenido, también en producción, sin parámetros manuales en la
URL. Usa la página real compilada por Hugo y actualiza sus campos enlazados sin
guardar, con Markdown aproximado y medios remotos. Hacer clic en un componente
enlazado localiza su campo en Sveltia. Los cambios estructurales y las condiciones
requieren recompilar; no se generan ramas ocultas.

Para probar la recompilación estructural local usa `sh do preview --demo` y abre
`http://127.0.0.1:13164/admin/`. Mantiene Hugo vivo sobre una copia temporal y
recalcula `if/get/remap` al editar, sin guardar en el proyecto. Es experimental:
consulta los límites y la diferencia respecto al CMS alojado en la guía enlazada.

Guardar no publica: el CMS guarda con `[skip ci]`. Para publicar, «Publicar
cambios» en el menú de la cuenta de Sveltia lanza el workflow `SanSoul`
(`repository_dispatch`), y Sveltia muestra el estado del run junto a cada cambio.
`/admin/info/` ya no existe: redirige a `/admin/`, que antes de iniciar sesión
muestra la ayuda de acceso.

La [validación de SanSoul 8](docs/sansoul-8-validation.md) recoge las pruebas
integradas, el clon limpio y las comprobaciones reales del editor y reproductor.

## Idiomas y valores globales

Cada entrada traducible usa el sufijo `.<lang>.md`, por ejemplo `servicio.es.md`. `data/langs.yml` declara los idiomas disponibles; `hide: true` desactiva uno en el proyecto sin borrar su configuración.

`content/global.<lang>.yml` se monta internamente como datos localizados. Sus usos habituales son:

- `menu`: logo, título, subtítulo y navegación personalizada;
- `callnows`: accesos flotantes;
- `footer`: contenido y aspecto del pie;
- cualquier valor propio consumido por `get` o por el shortcode `get`.

## Tipos de página

Un archivo `data/types/<type>.yml` declara una colección. Sus páginas viven en `content/<type>/` y su índice opcional en `content/<type>/_index.<lang>.md`.

La página de la colección muestra por defecto el listado de sus fichas. Con `index_tpl: true` en `data/types/<type>.yml` usa la misma plantilla del tipo, para convertirla en una landing (por ejemplo, una página regional que enlaza a todos los municipios). Las secciones que solo correspondan a las fichas o al índice se separan con `if: not collection` o `if: collection`. Las claves del `_index` que no son metadatos de la colección (`hero`, `zonas`, `landing`…) llegan a esa página como parámetros, igual que el front matter de una ficha; `tpl` en el `_index` se ignora. El índice es `noindex` salvo `seo.noindex: false`.

Los tipos base reconocidos incluyen `article`, `event`, `product`, `brand`, `author`, `org`, `service` y `page`. Nombres habituales como `blog`, `new`, `category`, `supplier` o `manufacturer` reciben valores i18n predeterminados, pero pueden sobrescribirse por completo.

Tres tipos tienen un papel estructural:

- `all`: defaults de plantilla compartidos por todas las páginas;
- `single`: páginas únicas, cuya composición puede ampliarse en su propio front matter;
- `page`: páginas simples y páginas de sistema como legal, privacidad, cookies, sitemap, búsqueda y CMS.

Si `data/types/all.yml`, `single.yml` o `page.yml` no existen en la raíz, se usan los equivalentes del tema.

Parámetros relevantes de un tipo:

- `base`: familia semántica y de schema;
- `title`, `icon`, `emoji`, `weight`: presentación en CMS e índices;
- `hide`, `noindex`, `body`, `comments`, `rel`: capacidades y valores predeterminados;
- `tax_of`: relaciones entre colecciones;
- `tpl`: composición visual.

## Composición `tpl`

El constructor no depende de un layout distinto por cada página. Fusiona objetos `tpl` y renderiza una lista de secciones.

Prioridad general, de menor a mayor:

1. defaults internos del tema;
2. valores globales por idioma;
3. `data/types/all.yml`;
4. `data/types/<type>.yml`;
5. `content/single/<page>.<lang>.md` para páginas únicas;
6. valores específicos de la página.

Dentro de `tpl`:

- `section`: defaults de secciones. El elemento `0` se aplica a todas; los elementos siguientes se aplican cíclicamente por posición.
- `sections`: lista concreta de secciones que se van a renderizar.
- `bg`, `menu`, `callnow`, `list` y `rel`: configuración compartida de fondo, navegación y listados.

Una base habitual es:

```yml
tpl:
  sections:
  - file: base-_hero
  - file: base-toc
  - file: base-content
  - file: base-address
  - file: base-author
  - file: base-social
  - file: base-comments
  - file: base-children
  - file: base-share
  - file: base-rel
```

Cada `file` carga `data/section/<file>.yml`. Los valores específicos se escriben directamente en el mismo elemento de `sections` (`id`, `color`, `box`, `boxes`, etc.) y tienen prioridad sobre el archivo. En el CMS se muestran en el grupo plegado «Contenido»; ese grupo es sólo visual y no añade una clave al YAML. La raíz puede definir secciones propias o sobrescribir las secciones base del tema con el mismo nombre.

## Secciones, cajas y bloques

La jerarquía de renderizado es:

```text
página → secciones → cajas → bloques o subcajas
```

Los márgenes `mt`, `mb`, `ml`, `mr` de `box` se aplican una vez al
conjunto de `boxes`, también cuando se muestra como carrusel. Las variantes
`*_vl` permiten otro valor en pantallas grandes. Los márgenes ya definidos
directamente en una entrada de `boxes` siguen siendo individuales.

Una sección controla fondo, tamaño, espaciado, separadores, entrada de menú y modales. `boxes` contiene sus cajas y `box` define valores compartidos para ellas. `pt` y `pb` ajustan el padding vertical base; `pt_vl` y `pb_vl` permiten otro valor en viewports grandes. Si solo se define uno de los dos valores de cada lado, se usa en todos los tamaños; si se definen ambos, se interpolan entre pantallas pequeñas y grandes. El cero es un valor explícito. Si faltan ambos, se conservan los valores predeterminados (5 em; el padding superior del footer es 3 em). Como CSS no admite padding negativo, los valores negativos se representan como márgenes exteriores que desplazan la sección o el contenido siguiente.

Las cajas aceptan títulos, Markdown, icono, imagen o vídeo, botón, fondo, distribución y composición recursiva. `class` añade clases CSS al contenedor de la caja; el título conserva sus propias clases. `mt`, `mb`, `ml` y `mr` ajustan sus márgenes base; las variantes `_vl` permiten otro valor en viewports grandes. Admiten valores negativos y se interpolan entre tamaños. Si sólo se define el valor base, se hereda al grande; si sólo se define `_vl`, el pequeño parte de cero. `mt` y `mt_vl` en los defaults de un bloque (`step`, `review`, `gallery`, `faq`, `form`, `geo`, `link` o `list`) sustituyen su separación superior, incluido cero. Si se omiten ambos se conserva la separación automática. Algunas claves activan bloques especializados:

| Clave | Bloque |
| --- | --- |
| `list` | Listado de páginas o relaciones. |
| `steps` | Pasos de un proceso; `step` configura sus defaults. |
| `imgs` / `limgs` | Galería; `gallery` configura el conjunto. |
| `faqs` | Preguntas desplegables; `faq` configura el conjunto. |
| `reviews` | Reseñas; `review` configura el conjunto. Solo las páginas de producto las marcan en JSON-LD salvo `review.schema: true`; las reseñas sobre la propia organización son autoatribuidas. |
| `inputs` | Formulario; `form` configura envío y presentación. |
| `geos` | Mapa; `geo` configura vista y capas. |
| `links`, `dots`, `when`, `gss` | Enlaces, redes, horarios y datos tabulares. |
| `boxes` | Subcajas recursivas. |

Los defaults de bloque `step`, `gallery`, `faq`, `review`, `when`, `dot`, `link`, `form` y `geo` también pueden fijarse para todo el sitio en `data/styles.yml`, con las mismas claves que en la caja (pestaña Estilos del CMS). `box` admite además un subconjunto de claves de caja para todas las cajas: separación y carrusel del grupo (`gap`, `gap_vs`, `gap_ny`, `infinite`, `time`, `pips`, `arrows`, `align_x`, `align_y`), `caps`, `line`, las de Markdown (`md_*`), `icon_size`, `icon_color`, las de imagen (`disc`, `contain`, `border`, `inset`, `gray`, `shade`), `alpha`, `scroll`, `space`, `pd`, `pd_vs`, `align`, `align_vl`, las de botón (`il`, `ir`, `btn`, `btn_dot`, `btn_sm`, `btn_full`, `btn_mt`, `btn_mt_vl`, `swap`) y `sort`. Solo rellenan lo que la sección o la caja no definen. En el archivo y en el CMS van al final, después de los tokens de diseño. Se aplican a toda caja que pinte ese bloque y cualquier valor de la caja o de su `box` los sobrescribe. `form` sustituye a la antigua clave `inputs` desde 14.19.0; `inputs` se sigue leyendo como respaldo.

Los formularios admiten `type: range` con `min`, `max`, `step` y `value`,
incluido el cero. El control tiene etiqueta, valor visible y teclado nativo;
también está disponible en el CMS. `show_if` y `req_if` interpretan `&&` antes
que `||` y tienen en cuenta la opción marcada de los grupos de radio.

SanSoul respeta «Reducir movimiento» del sistema (`prefers-reduced-motion`),
incluso si cambia mientras la página está abierta. Desactiva el desplazamiento
suave, el parallax y el avance automático de carruseles; muestra los contadores
sin animarlos y acorta las transiciones decorativas. Los controles siguen
funcionando y esta preferencia no cambia la reproducción de vídeos ni su
consentimiento. Comprueba también tus animaciones personalizadas con esta
preferencia activada.

Los placeholders y la opción vacía de los selectores heredan el color del
campo sin atenuación adicional. Los formularios sin relleno usan el color
del texto para delimitar sus campos. Los
campos de texto muestran un contorno interior al recibir foco de teclado;
radios y casillas usan un contorno exterior en el color del texto. Comprueba
el contraste de texto, foco y fondo cuando personalices los colores.

`get` obtiene valores de la página o de `content/global.<lang>.yml`. `remap` mueve, copia o elimina rutas de parámetros. `if` condiciona el renderizado: una palabra clave (`content`, `rel`, `children`, `collection`…), una ruta de parámetro que debe tener valor (`zonas`, `landing.s1`), una igualdad de texto (`province=murcia`), cualquiera precedida de `not `, o varias con `or a b` / `and a b` (`!término` niega uno solo: `and province=alicante !landing.deduction`). Son herramientas potentes: pruébalas con una página aislada antes de reutilizarlas globalmente.

Los formularios enviados a Google Apps Script asignan un `_submission_id` estable y conservan temporalmente en `localStorage` los envíos sin recibo verificable para reintentarlos. También adjuntan `User Agent` y, cuando el servicio externo responde en 1,5 segundos, la IP pública consultada mediante ipify; un fallo de esa consulta nunca bloquea el formulario. El Apps Script receptor debe persistir el payload antes de responder y devolver el mismo identificador. Documenta este tratamiento y su finalidad en la política de privacidad del sitio.

Para enviar una confirmación al correo facilitado por el usuario únicamente después de aceptar el envío, actívala en la configuración del formulario:

```yml
form:
  confirm:
    enabled: true
```

SanSoul resuelve los textos en el idioma de la página y envía a GAS un único campo oculto `_confirmation` con la configuración ya traducida. `intro` y `notice` aceptan Markdown, que Hugo convierte a HTML y el receptor filtra antes de incluirlo en el correo. `fields` decide si se muestra la tabla con los datos enviados y vale `true` por defecto. Cualquier valor omitido usa la traducción predeterminada:

Los textos también pueden insertar el primer valor de un campo mediante su nombre entre corchetes dobles, por ejemplo `[[Nombre]]`. Un `notice` vacío elimina por completo el aviso final.

```yml
form:
  confirm:
    enabled: true
    fields: false
    subject: Confirmación de inscripción
    intro: |
      Hemos recibido **correctamente** tu inscripción.
    notice: |
      Este es un mensaje automático. Por favor, no respondas a este correo.
```

El receptor duradero mantiene una sola fila por payload en `logs` y registra cada archivo adjunto por separado en `file_logs`. Conserva el JSON completo en `Raw Parameters`; solo crea un archivo de Drive cuando el payload supera el límite seguro de una celda, en cuyo caso esa misma celda contiene el enlace de recuperación. Los reintentos reutilizan el registro y los archivos ya creados; si un mismo `_submission_id` llega con contenido distinto, el receptor conserva ambos payloads y deriva el segundo a revisión. Los clientes antiguos sin identificador reciben uno determinista a partir del payload para que repetir exactamente la misma petición no genere otro registro.

`file_logs` guarda el hash SHA-256 y el enlace del archivo binario. No duplica el base64 de un archivo válido porque ya está conservado dentro de `Raw Parameters`; cuando el archivo no puede procesarse, intenta añadir además un enlace `Recovery Data` al payload base64 independiente. La copia local del navegador protege los envíos modernos mientras no exista un recibo verificable, pero ningún receptor puede prometer persistencia si fallan simultáneamente el navegador, Google Sheets y Google Drive.

Los envíos en `Review` o `Error`, los que permanecen en `Received` durante más de cinco minutos y los aceptados con errores de correo quedan pendientes de revisión administrativa. `retryFailedSubmissionEmails`, ejecutado por el activador periódico de cada spreadsheet, envía a partir de las 09:00 de `Europe/Madrid` un único resumen diario a `info@seacomoseo.com`. El resumen incluye el estado, enlaces, metadatos y una tabla equivalente a la del correo aceptado; los valores demasiado grandes se acortan en el email, pero permanecen completos en `logs`. Solo un error que impida crear el registro duradero se avisa inmediatamente, porque no podría recuperarse para el resumen.

La confirmación puede usar el remitente genérico `no-reply` únicamente cuando el script se ejecuta desde Google Workspace. En cuentas personales de Gmail incluye un aviso de correo automático, pero técnicamente no puede impedir que el destinatario pulse «Responder».

Consulta [`_examples/data/section/example.yml`](_examples/data/section/example.yml) como catálogo comentado y [`_examples/content/blog/2020-01-01-entrada.es.md`](_examples/content/blog/2020-01-01-entrada.es.md) como chuleta de Markdown.

## CMS

SanSoul genera la configuración de Sveltia CMS a partir de los idiomas, tipos, secciones, defaults y campos personalizados. Usa `sh do cms` para trabajar con el editor. `sh do dev` no genera el administrador, sus assets ni los bindings/manifiestos/receptor de preview; mantiene el prebuild necesario para renderizar el sitio. `sh do build` conserva el CMS para el sitio construido. Tras construir, la configuración final se encuentra en `public/admin/config.<hash>.yml` y se enlaza desde `public/admin/index.html`.

Las secciones, modales y cajas usan [grupos plegables](docs/cms-field-groups.md)
con widgets nativos. Los campos siguen siendo hermanos en el YAML; no requieren
migrar contenido. `params.cms_groups: false` permite desactivar el adaptador y
usar campos planos. El antiguo selector `view` ya no se utiliza.

Esa salida es la referencia más precisa para comprobar qué campos ve el editor, pero nunca debe modificarse a mano. En Sveltia CMS los campos son obligatorios de forma predeterminada; usa `required: false` cuando corresponda.

Cuando cambies el modelo de contenido:

1. usa `sh do cms` y espera a que termine la regeneración automática;
2. comprueba que se genera el YAML del CMS;
3. abre `/admin/` y prueba crear o editar una entrada representativa;
4. compila el contenido guardado por el CMS.

## Defaults y campos personalizados

`data/defaults.yml` aplica valores sin repetirlos en cada archivo. Debido a su alcance, una regla demasiado amplia puede cambiar muchas páginas; usa selectores de ruta, tipo e idioma tan específicos como sea posible.

`data/customs.yml` declara campos adicionales. Un campo puede exponerse al CMS y luego consumirse desde una sección mediante `get`. Para rutas anidadas se usa notación de puntos, por ejemplo `example.param`.

### Dónde va el texto

Las plantillas y las secciones son piezas de diseño: quien edita la web no las toca. Todo texto que ve el visitante va en el contenido.

Todo archivo de `content/` lleva el idioma justo antes de la extensión, también el del idioma principal y en las webs de un solo idioma: `pagina.es.md`, `_index.en.md`, `global.es.yml`, nunca `pagina.md`. Las herramientas toman un archivo sin idioma como del idioma principal, pero solo como reserva: `sh do content-check` lo avisa.

Dónde va cada texto:

- lo propio de una página, en el front matter de su `.<idioma>.md` (títulos, subtítulos, `md`, botones, FAQ, reseñas, textos alternativos, etiquetas de formularios e imágenes propias de esa página);
- lo común a varias páginas, en `content/global.<idioma>.yml` (una página puede sobrescribirlo con su propio valor);
- los datos de contacto, desde `org` (`'{{ get org.mail }}'` en un campo; `{{< get org.mail >}}` dentro de `md`).

La sección o la caja lo trae con `get` (también bloques enteros: `from: services.boxes`, `to: boxes`; las rutas admiten índices, como `services.boxes.0.title`). `get` no se aplica dentro de enlaces, campos de formulario, opciones, reseñas o FAQ: mueve la lista entera desde su caja o escribe `{{ get x }}` dentro del texto (una línea, sin HTML ni comillas; funciona en cualquier campo de una sección o plantilla, pero no dentro de un valor que `get` trae del contenido: ahí escribe el texto completo en cada página). `{{< get x >}}` y `{{% get x %}}` solo funcionan dentro de `md`. Cada campo se declara en `data/customs.yml` para editarlo en su página del CMS (`types` + `pages`) o en Valores globales (sin `types`): claves en inglés agrupadas por sección (`services.title`) y etiquetas en el idioma del CMS (`cms_lang` de `data/config.yml`, español por defecto). Usa `var` para reutilizar campos del motor; define el campo a mano para personalizarlo o cuando una lista u objeto necesita menos subcampos (por ejemplo `boxes` solo con `img`, `title` y `md`).

Sin `index_tpl: true`, la página de la colección (`content/<tipo>/_index.<idioma>.md`) no tiene campos personalizados en el CMS. Con `index_tpl: true`, recibe los campos del tipo igual que las fichas: sin `pages` se editan en todas, incluido el índice; `pages: [_index]` los deja solo en el índice; y una lista de `pages` sin `_index` los deja fuera de él. No hay forma de excluir solo el índice.

Como norma general, las imágenes y listas de elementos del motor (`img`, `imgs`, `steps`, `faqs`, `reviews`, `dots`, `whens`, `links`, `inputs`, `geos`) se declaran en `data/customs.yml` solo con `var: <clave>`, sin `name` propio, `widget: list` ni `fields` personalizados. Para guardarla con otra clave dentro de su grupo, añade solo `name` (`var: faqs` + `name: items` da `faq.items`). `boxes` es lo contrario: se declara a mano (`name: boxes`, `widget: slice`) con solo los subcampos que usa su diseño.

`remap` completa a `get` (en secciones y cajas, después de `get` y antes de `if`): `from`/`to` mueve un valor (`copy: true` lo copia; sin `to` lo elimina), las rutas con puntos crean objetos anidados y `*` recorre una lista: `boxes.*.name` → `boxes.*.title` renombra dentro de cada elemento y respeta los que no tienen esa clave. `remap` no admite índices numéricos (`get` sí). Así el contenido puede usar claves con significado (`team: [{name, role}]`, traído con `get` a `boxes` y remapeado a `title`/`sub`) y un mismo valor puede rellenar varios campos.

Formularios: lo que lee el visitante va en el idioma de la página; lo que se envía es igual en todos los idiomas, para recibir cada respuesta con las mismas claves. Son claves del envío `name`, la `key` de cada opción (una opción de radio o desplegable sin `key` envía su `label`; una de `checks` sin `key` envía `<etiqueta del campo> ➡️ <etiqueta de la opción>`), `show_if`, `req_if` y el `label` de un campo `hidden` (se envía como valor). Escríbelas todas en un solo idioma, el que quiera recibir el cliente (normalmente el principal; inglés en una web alemana que recibe en inglés), nunca con `{{ get }}`. Solo se traduce el `label` visible; si traduces la etiqueta de una opción, dale `key`. `sh do content-check` avisa de las claves que cambiarían con el idioma.

Las palabras genéricas de la interfaz salen de las traducciones del motor (`i18n/`), que no son contenido: `{{< i18n clave >}}` dentro de `md` y `'{{ i18n clave }}'` en cualquier otro campo, también en el `tpl` de `data/types/*.yml` (el botón de un listado: `label: '{{ i18n see_more }}'`).

`get` solo sustituye cuando encuentra un valor: un texto que se quede en la sección sale como reserva y, con varios idiomas, se cuela en el idioma equivocado. No traduzcas copiando secciones dentro de `tpl.sections` de la página traducida.

Para probar un diseño puedes escribir el texto en la sección; antes de publicar, `sh do content-check` no debe listar nada. Mira `core/_examples/content/single/contenido-editable.es.md` como ejemplo completo.

### Convenciones de autoría

Valen para proyectos nuevos y para refactorizar los existentes. Una refactorización no cambia las páginas generadas: compila antes y después y compara.

- **El orden sigue a la página.** Los grupos de `data/customs.yml`, `content/global.<idioma>.yml` y el front matter van en el orden en que las secciones de `tpl.sections` los leen. Dentro de cada grupo, el contenido sigue el orden de campos de `data/customs.yml`, que es el que escribe el CMS: `id`/`hanchor`, `title`, `sub`, `url`, `label` y después las listas.
- **YAML como lo escribe el CMS:** 2 espacios, los elementos de una lista sin indentar bajo su clave, sin comillas salvo que hagan falta (entonces simples), `|` para textos de varias líneas y sin estilo plegado ni en línea (única excepción: las redirecciones).
- **Fechas de página como las guarda el CMS:** `date`, `mod` y `end` van como `YYYY-MM-DD HH:mm:ss`, sin comillas (`date: 2025-08-15 00:00:00`).
- **Una redirección por línea** en `data/redirects.yml`, como objeto en línea: `- { from: /qr, to: / }`. Si el CMS las guarda en bloque, `content-format` las devuelve a este formato.
- `sh do content-format` lista lo que no cumple estas reglas de formato y `--write` lo reescribe, sin permitir ningún cambio de datos.
- **Una sola fuente por lista.** Si el diseño usa los mismos elementos dos veces (tarjetas y sus modales), la lista vive una vez en el contenido, se trae entera con `get` y se adapta con `remap` y `set` (ejemplo en [Valores hermanos con set](#valores-hermanos-con-set)). Un enlace que solo repite el `id` del elemento con `#` delante no se guarda en el contenido ni se declara en `data/customs.yml`: lo construye la sección con `set`. `sh do content-check` lo avisa.
- **Claves con significado** (`services.title`, `services.boxes`), nunca posicionales ni repetidas (`box1`, `treatments.treatments`). Una lista es un array en el contenido (`portfolio.boxes: [{vid, title, md}]`), nunca objetos numerados (`portfolio.box1`, `portfolio.box2`); si un diseño fijo coloca cada elemento de forma distinta, la sección los lee por índice (`policy.boxes.0.md`).
- **Sin niveles intermedios.** Un objeto que solo envuelve a otro objeto o a un único valor sobra: `what_is.title`, no `what_is.box2.title`; `projects.label`, no `projects.box2.box1.label`. La excepción es el grupo con el nombre de una sección: siempre es un objeto, aunque tenga un solo campo (`allies.title`, `map.hanchor`, `chart.hanchor`).
- **Un grupo por tipo de sección, no por página.** Las páginas cuyas secciones comparten estructura usan el mismo nombre de grupo (`hero`, `contact`, `form`, `faq`, `benefits`), declarado una vez en `data/customs.yml` con todas sus páginas en `pages`, en vez de prefijos como `cae_hero` o `hydrox_faq`. Los nombres de grupo no se repiten dentro de un tipo, porque el CMS los muestra todos en la misma colección. Los textos comunes a todas las páginas de un tipo van en un objeto global con el nombre del tipo (`service.form.title`, `service.study.boxes`); evita nombres globales que ya use un campo de página de ese tipo, porque gana el de la página.
- **Anclas de las secciones.** Las secciones hero no llevan `id`: el motor escribe `hero`. Las demás anclas pueden quedarse fijas en la sección o salir del contenido (`get` de `<grupo>.id`) según lo que importen para el SEO y la experiencia de uso en cada proyecto; las dos opciones son válidas.
- **`footer` va al final** de `content/global.<idioma>.yml` y de `data/customs.yml`.
- **Artículos como tipo de contenido** (`content/blog/`), listados con `list.type`, no tarjetas escritas a mano; cada uno con `date`, `sum`, `seo.title`, `seo.desc` y autor, sin `seo.noindex`. Si cambian las URL, redirecciones 301 en `data/redirects.yml` para cada idioma.
- **Mejor una opción del motor que SCSS propio.**
- **Los idiomas dicen lo mismo:** precios, pasos, servicios, contacto y estructura coinciden con el idioma principal.
- **`hide` anula un valor heredado** (`fade: hide`, `color: hide`…): se pinta como `null`, pero el CMS conserva la clave y el valor por defecto no vuelve.
- **Imágenes del proyecto**, como norma general no estricta, igual que las sube el CMS: WebP, calidad 85, máximo 2048×2048, los SVG sin tocar y nombre en formato slug. Las variantes por idioma terminan en el código del idioma (`foto-en.svg`).

## Fuentes remotas

`data/remote.yml` permite generar páginas virtuales durante el build principal desde JSON, YAML, Markdown, CSV u otros recursos. El Content Adapter se vuelve a ejecutar al cambiar la configuración local. La salida es determinista solo si la fuente también lo es. Evita credenciales en URLs, define fallos aceptables de forma explícita y no dependas de una API remota para contenido crítico sin una estrategia de caché o respaldo.

## Overrides del tema

Hugo permite sobrescribir layouts, partials, shortcodes, assets y datos del tema desde la raíz. Úsalo solo cuando la diferencia sea propia de un proyecto. Si la corrección beneficia a todos los sitios, debe hacerse en el submódulo y publicarse como una actualización del tema.

Un override crea una bifurcación silenciosa: documenta el motivo, el archivo original y cómo comprobarlo tras actualizar el submódulo.

## Ejemplos reutilizables

`core/_examples/` es a la vez un sitio de demostración copiable y un conjunto de chuletas. Para poblar un proyecto vacío, copia sus carpetas `data/` y `content/` sobre la raíz después de revisar posibles colisiones. Lee primero su [`README.md`](_examples/README.md).

## Actualizar el tema

El `package.json` del tema declara la versión instalada; el de la raíz declara la última versión con la que el proyecto ya es compatible. Las acciones necesarias para pasar de una a otra se publican en [`MIGRATIONS.md`](MIGRATIONS.md).

También puedes ejecutar el flujo desde la terminal:

```sh
sh do update --check
sh do update
```

`--check` descarga la referencia remota y presenta el plan, pero no cambia archivos ni el commit activo del tema. `sh do update` repite el preflight y, si es seguro, avanza SanSoul, ejecuta las migraciones automáticas conocidas, mueve el motor a `core/` si seguía en `themes/sansoul` (con `git mv`, que hace staging solo de ese movimiento), convierte a pnpm si aún usaba npm, sincroniza `README.md` y `AGENTS.md` desde sus plantillas y compila el proyecto. Se detiene si detecta cambios locales, historial divergente, documentos raíz no generados, una migración desconocida o un destino de renombrado ocupado. No confirma ni publica cambios.

Si quedan validaciones manuales de alguna migración, el comando las muestra y pide confirmación antes de actualizar la versión compatible en `package.json`. Si se ejecuta sin terminal interactiva, conserva la versión anterior; completa esas comprobaciones y ejecuta:

```sh
sh do migrations mark --yes
```

Si el submódulo instalado es demasiado antiguo para incluir `sh do update`, hay que incorporarlo una vez con `git submodule update --remote core`; después se puede ejecutar `sh do update --check` y `sh do update`.

### Archivos README y AGENTS de la raíz

README y AGENTS raíz son archivos genéricos generados íntegramente desde `core/templates/root/`; `sh do update` siempre los sincroniza. Sus cabeceras advierten que no deben personalizarse.

Si README/AGENTS no fueron generados, `sh do root-docs` se niega a sobrescribirlos sin `--force`. Con `--force` los reemplaza íntegramente y descarta su contenido: no intenta interpretarlo ni trasladarlo al ADN. Si falta `dna/_index.md`, crea únicamente el scaffold orientativo. En actualizaciones posteriores puede reemplazar README/AGENTS de forma segura, pero nunca sobrescribe el ADN.

El README raíz es una portada breve que enlaza este manual. El AGENTS raíz contiene el contrato operativo completo para que Codex lo descubra sin lecturas indirectas. Toda particularidad debe vivir en `dna/`, cuyo `_index.md` se lee siempre y dirige hacia los documentos relevantes.

## Comercio opt-in

### Alta de cobros con Stripe (lista de comprobación)

Lo que hace falta para que un proyecto cobre; el detalle de cada punto está en las secciones siguientes. Referencia real: 3DNAU (2026-11).

1. **Cuenta Stripe del cliente**, con los pagos activados (cobros y transferencias habilitados, sin requisitos pendientes). Nunca la de la agencia.
2. **Clave restringida** («Developers → API keys → Create restricted key»), una por proyecto y modo (`rk_test_…` / `rk_live_…`), con solo **Checkout Sessions: Write** y **Charges and Refunds: Write** (este segundo es el de los reembolsos del panel; en la API se llama Refunds). El resto, None. Los permisos se pueden editar después sin cambiar la clave.
3. **Webhook** a `https://<dominio>/api/commerce/webhook` con los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` y `charge.refunded`.
4. **Secretos del Worker** (nunca en el repositorio): `STRIPE_SECRET_KEY` (la clave restringida), `STRIPE_WEBHOOK_SECRET` (`whsec_…` del webhook), `COMMERCE_ADMIN_TOKEN` y `COMMERCE_RATE_LIMIT_SALT` (aleatorios, de 32 caracteres o más).
5. **`worker_vars` en `hugo.yml`**: `COMMERCE_ENV` (`test` y después `live`), `COMMERCE_PROVIDER: stripe`, `COMMERCE_CHECKOUT_APPROVED: 'true'` y `COMMERCE_NOTIFY_TO`. La base D1 `<worker>-commerce` y sus migraciones las crea y aplica el CI.
6. **`data/commerce.yml`**: catálogo, `totals_policy` (IVA y envío por destino), aprobación (`checkout_approved`, `checkout_legal_version`, políticas) y, si hace falta, `privacy_retention`. `delivery_retention_days` es opcional: por defecto 6 años. Con `invoice` activado, desactiva en Stripe los recibos por pagos y reembolsos para que el comprador no reciba dos correos.
7. **Panel**: `admin_panel: true` y acceso de escritura (o «maintain») al repositorio para quien lleve la tienda.
8. **Pruebas**: compra en `test` con la tarjeta de pruebas de Stripe; después, en `live`, una compra real barata del cliente y su reembolso desde el panel «Pedidos». Comprueba factura, avisos, copia en Drive y estado `refunded`.

El comercio es opt-in y su backend corre como Worker del proyecto (o, por compatibilidad, como Pages Functions). `enabled` activa el catálogo; `functions_enabled` controla por separado el enrutamiento de Pages Functions. Si este último se omite, sigue el valor de `enabled` para conservar la configuración de consumidores existentes. Sin `data/commerce.yml`, o con ambos valores desactivados, no se enrutan Functions de comercio. Ninguno de estos ajustes autoriza cobros: la autorización de checkout es independiente y falla cerrada.

Con comercio activo, `data/commerce.yml` también requiere `origin`, `currency` y `stock_mode`. La parte de aprobación usa `checkout_approved` (booleano), `checkout_legal_version` (identificador de versión aprobada), `checkout_destination_countries` (lista de códigos ISO alfa-2 en mayúsculas), `checkout_tax_policy` (`included`, `calculated` o `not_applicable`) y `checkout_shipping_policy` (`included`, `flat_rate`, `calculated` o `not_applicable`). Sus valores iniciales son `false`, `null`, `[]`, `null` y `null`, respectivamente. El parser admite arrays YAML en línea y en bloque; por ejemplo:

```yaml
checkout_destination_countries:
  - "ES"
  - "PT"
```

El generador valida formato y coherencia, no verifica el contenido real del aviso legal, los destinos autorizados ni las reglas del negocio: debe aprobarlos la persona responsable. No guardes secretos ahí: el catálogo generado puede publicarse junto a Functions.

La autorización de Stripe requiere además configuración explícita del servidor (variables del Worker): `COMMERCE_ENV` debe ser `test` o `live`, `COMMERCE_PROVIDER=stripe` y `COMMERCE_CHECKOUT_APPROVED=true`. Los parámetros de URL, `localStorage` y el payload del navegador no pueden habilitarla. Sin `totals_policy` (impuestos y envío calculados en el servidor) Stripe queda bloqueado aunque el resto esté completo: no se considera `subtotal` un total comercial válido para productos físicos.

El proveedor `fake` solo admite fixtures sintéticos cuando `COMMERCE_ENV=test` y `COMMERCE_TEST_FIXTURE=synthetic-commerce-test`; se rechaza en `live`. Al apagar la autorización se bloquean también los replays de checkout para no volver a entregar URLs de pago. Esto no revoca sesiones Stripe emitidas previamente; esas sesiones caducan según su expiración o requieren cancelación por el proveedor. Webhooks, conciliación y consulta privada del estado de pedidos anteriores siguen activos.


En `stock_mode: finite`, las reservas `held` descuentan disponibilidad hasta que se confirman (`committed`), se liberan o vencen (`expired`). Un checkout válido o `POST /api/commerce/admin/reconcile?operation=expiration` repara como máximo un pedido vencido por llamada y sus reservas `held`; no necesita que llegue un webhook. Stripe deja vencer sus Checkout Sessions a las 24 horas de su creación real por defecto. El backend omite `expires_at` para que Stripe aplique ese plazo desde la creación efectiva y el payload siga idéntico en reintentos con la misma clave. El backend permite reintentar durante 23 horas (margen previo a la retención mínima documentada de claves de idempotencia); conserva la reserva hasta el posible vencimiento de una sesión creada en el último reintento, con cinco minutos de margen, y limita el watchdog de recuperación a 47 h y 5 min (23 h + 24 h + 5 min). Al recibir la sesión, alinea el pedido y las reservas `held` con el `expires_at` devuelto por Stripe. Un timeout ambiguo no demuestra que el proveedor no creara la sesión ni autoriza ampliar una sesión existente. Aplica, en este orden, las migraciones `0001_commerce.sql` a `0006_bounded_maintenance.sql` antes de actualizar el backend. `0001` crea las tablas de idempotencia, pedidos, inventario, reservas, límites, webhooks y outbox con sus restricciones; `0002` añade capabilities de estado privadas para comprador; `0003` permite alinear el vencimiento operativo del pedido con el vencimiento real de la sesión sin hacer mutable el snapshot; `0004` crea el almacenamiento privado de datos de entrega, el resumen durable de webhooks sin pedido y los cursores de operaciones. En D1, aplica cada SQL solo tras verificar la base, el entorno y una copia recuperable; `pnpm run test:commerce:d1` (desde `core/`) prueba D1 local y no aplica migraciones remotas.

Desde la raíz del consumidor, usa la versión de Wrangler fijada en `core/package.json` (`devDependencies`). Tras aprobar y respaldar el entorno, ejecuta cada archivo una sola vez y en orden:

```sh
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0001_commerce.sql
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0002_buyer_status.sql
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0003_provider_session_expiry.sql
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0004_operations_and_delivery.sql
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0005_outbox_indexes.sql
pnpm dlx wrangler@4.147.0 d1 execute <NOMBRE_BASE> --remote --file core/commerce/migrations/0006_bounded_maintenance.sql
```

Un pago tardío se registra, pero pasa a `inventory_exception`, no se prepara automáticamente y genera una notificación en el outbox durable para revisión. Un reembolso parcial antes o después de `paid`, mientras el pedido esté en `awaiting_payment` o `ready`, también lo lleva a `inventory_exception` sin cambiar `payment_status=partially_refunded` ni reducir `refund_amount_minor`. La conciliación mueve a esa misma excepción los pedidos heredados que aún estén esperando; nunca trata un reembolso parcial como un pago impagado, ni vence o libera automáticamente sus reservas `held`. La notificación durable de excepción/cancelación no contiene contacto ni dirección.

Una persona autorizada puede resolver esa excepción con `POST /api/commerce/admin/orders/<orderId>/cancel-partial`, usando la misma autenticación administrativa. En un único batch condicionado al ganador, cancela solo el fulfillment y libera sus reservas (`held` y, desde 14.29, también `committed`: el pedido no se envía); conserva el estado monetario y el importe reembolsado. Repetir una cancelación aplicada devuelve éxito sin repetir efectos. Esta acción no devuelve dinero ni confirma un reembolso: el saldo restante se devuelve con la ruta `refund` (panel «Pedidos») o desde el panel del proveedor. Las rutas `manufacture` y `ship` rechazan pedidos en excepción. Un reembolso completo (14.29) cancela el pedido si aún no se ha enviado (`awaiting_payment`, `ready`, `manufacturing` o `inventory_exception` → `cancelled`, fuera de «A fabricar» y «En fabricación») y libera sus reservas `held` y `committed`; si la pieza ya estaba hecha o dañada, ajusta `on_hand` después. Un pedido `shipped` conserva su fase y sus unidades `committed`: la devolución física se resuelve aparte. La migración `0013_full_refund_cancels.sql` (la aplica el CI) repara los pedidos reembolsados del todo antes de 14.29 que se quedaron sin cancelar.

El estado privado para comprador está disponible en `GET /api/commerce/status/<orderId>` solo con la cookie de capability que emitió checkout. No basta conocer el UUID del pedido. Las órdenes creadas antes de migrar `0002_buyer_status.sql` no reciben una capability retroactiva ni se vuelven accesibles por su ID. La capability aleatoria de 256 bits se guarda en D1 como hash y se vincula a la orden, la clave de idempotencia y la sesión; la cookie `__Secure-commerce-status-<orderId>` usa `HttpOnly`, `Secure`, `SameSite=Lax`, ruta `/api/commerce` y caduca como máximo a los 90 días o al vencimiento operativo de la orden. La respuesta contiene únicamente `order_id` y `payment_status`, no incluye dirección ni contacto y se entrega sin caché, con `Vary: Cookie` y `Referrer-Policy: no-referrer`. Si se pierde la respuesta inicial o la cookie, no hay recuperación de acceso por UUID o clave de idempotencia ni reasignación automática de la capability a una orden antigua; el endpoint falla cerrado con 404. No registres la URL ni la capability en analytics, referer o almacenamiento del navegador.

Durante `sh do build`, el tema genera el catálogo antes de la compilación Hugo. Sin adaptadores de Pages Functions no genera artefactos de comercio. Con los adaptadores presentes, una configuración ausente o desactivada sin `functions_enabled: true` genera un catálogo desactivado y `_routes.json` incluye y excluye únicamente `/`; no exige SKU ni activa tráfico de Functions. `functions_enabled: true` conserva `/api/commerce/*` incluso cuando `enabled: false`: ese modo mantiene webhook, estado privado, administración y conciliación accesibles, mientras el checkout y sus replays quedan bloqueados por el catálogo desactivado. Para detener todo el tráfico de Functions, usa `functions_enabled: false` o elimina la configuración únicamente cuando no haya operaciones pendientes. Quitar configuración/rutas no cancela sesiones ya emitidas ni revierte pedidos o pagos en D1/Stripe; para pausar una tienda con pedidos, conserva binding, base y credenciales necesarias, y usa `enabled: false` junto a `functions_enabled: true`. La salida de catálogo queda en `functions/_commerce/catalog.generated.js`, fuera de `public/`; no la copies ni publiques como asset estático.

### Textos visibles y avisos de pedidos

`notes` (opcional) en `data/commerce.yml` añade una línea Markdown bajo el botón de compra de la ficha (`product`) y un aviso destacado en el carrito (`cart`), en la parte con scroll del cajón y en la columna de la página del carrito, encima de las casillas opcionales: IVA incluido, condiciones de envío, destinos con presupuesto. Cada valor es un texto o un mapa idioma → texto; son solo informativos y no cambian el cálculo, que sigue saliendo de `totals_policy`. En el pie fijo del cajón quedan solo el total, la casilla obligatoria de condiciones (`checkout_terms`) y el pago.

```yaml
notes:
  product: "IVA incluido. Envío a península y Baleares: 12,05 €."
  cart:
    es: "Otros destinos o más de 2 kg: pide presupuesto."
```

#### Presupuesto del carrito (`data/commerce_quote.yml`)

El formulario «Solicitar presupuesto» del carrito (formulario Worker `form-presupuesto`: requiere el backend de formularios con proveedor) se configura en `data/commerce_quote.yml`, que el CMS muestra en **Ajustes → Presupuesto del carrito** cuando la tienda tiene comercio. El navegador envía solo IDs y cantidades; el Worker completa nombre, referencia, precio, peso y el motivo del presupuesto desde el catálogo, el aviso al propietario lleva la tabla con enlaces a las fichas y el envío sale en el panel «Formularios» (y, con facturas y panel, en «Pedidos → Presupuestos»).

```yaml
enabled: true            # hay formulario de presupuesto en el cajón del carrito
when:                    # cuándo sale el botón en el aviso del carrito (basta una condición)
  always: false          # siempre que haya artículos
  units_over: 10         # más de 10 unidades (0 = no se usa)
  weight_over_kg: 5      # más de 5 kg (un producto sin peso cuenta como pesado)
  postal_prefixes: ['35', '38']   # código postal que escribe el comprador para calcular el envío
blocked: true            # cuando el servidor no deja pagar (destino excluido, límites), el botón abre el formulario
fields:                  # nombre, correo, país y código postal se piden siempre
  phone: optional        # required, optional o hidden (checkout_phone: true lo hace obligatorio)
  address: optional
  locality: optional
  comments: optional
intro: ""                # texto propio sobre el formulario (vacío: el de siempre)
contact_url: /#contacto  # sin formulario y en productos «solo con presupuesto» (commerce_quote: true)
```

Las condiciones de `when` solo deciden cuándo se **ofrece** el botón; quien bloquea el pago es `totals_policy` (destinos excluidos, `max_units`, `max_weight_kg`). Cuando el servidor no deja pagar, el carrito muestra siempre «Solicitar presupuesto»: abre el formulario si `enabled` y `blocked`, y si no, lleva a `contact_url`. Con `enabled: false` no hay formulario. Si el archivo dice `enabled`, manda sobre `cart_quote` de `data/commerce.yml`; `cart_quote: true` sin archivo sigue funcionando como antes (botón siempre en el aviso). El build rechaza claves o valores desconocidos.

El cron del Worker (el mismo de formularios, cada 15 minutos) envía a la tienda un correo por cada evento del outbox (`payment.paid`, reembolsos y excepciones) cuando hay `COMMERCE_NOTIFY_TO` (una o varias direcciones separadas por comas, en `worker_vars`) y una cuenta de correo del sitio (página «Correo» del CMS: tipos «Avisos de pedidos» y «Correos al comprador»; si no hay ruta, `COMMERCE_NOTIFY_ACCOUNT`, la cuenta por defecto o `FORMS_GMAIL_DEFAULT`; ver [mail/README.md](mail/README.md)). La copia de facturas en Drive usa la cuenta Gmail del tipo «Archivos en Drive». Por defecto el correo lleva pedido, identificador de pago, artículos, totales y código postal de destino; nombre, contacto y dirección se consultan en el panel de Stripe o en `admin/orders`, para no dejar datos personales en el buzón emisor (para recibirlos por correo y con factura, ver «Avisos completos y factura PDF»). Si el envío falla, el evento queda pendiente con reintentos y el código del proveedor en `last_error` (p. ej. `gmail_grant_invalid`). Un binding `COMMERCE_NOTIFIER` tiene prioridad sobre el correo. La conciliación sigue siendo manual (`admin/reconcile`).

### Avisos completos y factura PDF

Opcional y por proyecto, en `data/commerce.yml`. Sin las claves `order_notices` e `invoice` todo queda como arriba: avisos sin datos personales y sin factura. Hace falta lo mismo que para los avisos (`COMMERCE_NOTIFY_TO` y credenciales Gmail de formularios) y que el Worker tenga aplicadas las migraciones D1 `0007_invoices.sql` y `0008_buyer_tax_and_delivery_notes.sql` (el CI las aplica con el resto).

```yaml
order_notices:
  enabled: true              # sin esto, nada de lo de abajo se activa
  language: es               # idioma por defecto del comprador (es, en, de, fr, it, pt) si la compra no trae el suyo
  merchant: full             # full = con nombre, contacto y dirección | summary = sin datos personales | none = sin aviso nuestro
  merchant_language: es      # es | en (aviso al vendedor)
  merchant_invoice: true     # factura PDF adjunta en el aviso de pedido pagado (por defecto: true si hay `invoice` y aviso)
  buyer: own                 # own = confirmación nuestra | stripe = solo el recibo de Stripe | none = nada
  buyer_invoice: on_request  # always | on_request (casilla en el carrito o empresa con NIF) | never. Por defecto on_request si hay `invoice`
  templates:                 # opcional: textos propios por idioma; sin ellos, los del motor
    buyer_paid:              # confirmación al comprador
      subject: { es: "Hemos recibido tu pedido {order}", en: "We received your order {order}" }
      intro: { es: "Hola {name}, gracias por tu compra.", en: "Hi {name}, thank you." }
      outro: "Plazo de fabricación: unas **2 semanas**. [Condiciones](https://example.com/legal/)"
    buyer_invoice: { subject: "…", intro: "…", outro: "…" }   # correo aparte con la factura (buyer: stripe)
    merchant_paid: { subject: "Pedido de {name}", intro: "…" } # aviso de pedido pagado
```

Las claves de 14.3 siguen valiendo: `merchant_details: true|false` = `merchant: full|summary`, `buyer_confirmation: true|false` = `buyer: own|none`, `buyer_invoice: true|false` = `always|never`. Usar a la vez una clave antigua y su sustituta detiene el build.

invoice:
  enabled: true
  language: es               # es | en
  timezone: Europe/Madrid    # para la fecha y el año de la serie (ver zonas admitidas abajo)
  seller:
    name: Nombre o razón social del titular
    tax_id: 00000000T
    address:                    # de 1 a 4 líneas (una por elemento; cuidado con las comas en la sintaxis [a, b])
      - Calle Ejemplo 4, 2.º A
      - 30000 Ciudad (Provincia)
    email: tienda@example.com   # opcional
    phone: 600 000 000          # opcional
  series:
    prefix: WEB               # serie propia de la tienda: WEB-2026-0001
    year: true                # una serie por año (empieza en `start` cada enero); false = WEB-0001 continua
    digits: 4
    start: 1                  # número con el que empieza cada serie
    credit_prefix: RWEB       # serie de las rectificativas (por defecto R + prefix)
    full_prefix: FWEB         # serie de las facturas completas que sustituyen a una simplificada (por defecto F + prefix)
  item_label: "Venta material 3D ({code}) {name}"   # concepto de cada línea; {name}, {sku} y {code} (commerce_code del producto, o el SKU si no tiene)
  shipping_label: Envío                      # opcional
  simplified: true                           # sin NIF del comprador: «FACTURA SIMPLIFICADA» (por defecto true solo con language: es); false = siempre «FACTURA»
  payment_text: Pagado con tarjeta           # omitido = texto por defecto; false o '' = no imprimir forma de pago
  exempt_note: "Operación exenta de IVA según art. 21 Ley 37/1992 (envío a Canarias)"   # sale solo si hay líneas exentas
  footer: Texto libre al pie (opcional)
  logo: true                # opcional: logo en el PDF (true = uploads/base/logo.svg, o ruta .svg del proyecto)
  qr: true                  # opcional: QR junto a los totales (true = origin, o una URL https://)
```

Cómo funciona, en llano:

- **Cuándo se emite**: al enviar el aviso de `payment.paid` (o al pedirla a mano con `GET /api/commerce/admin/orders/<id>/invoice.pdf`, con el token de administración). Se emite **una por pedido**: reintentos del webhook, del cron o de la descarga devuelven la misma, con el mismo número. El número se asigna dentro de la misma operación D1 que guarda la factura, así que un fallo no deja huecos. Las filas son registros fiscales: un trigger impide modificarlas o borrarlas. La factura guarda en D1 todo lo que dibuja (titular, cliente, líneas, IVA); por eso se puede regenerar el PDF aunque `delivery_retention_days` ya haya borrado la dirección de entrega. Eso es una conservación por obligación fiscal: refleja el plazo en `privacy_retention.orders`.
- **Qué lleva**: fecha (en `timezone`), número, titular y NIF, cliente (nombre y dirección de entrega que devolvió Stripe; si compró como empresa, razón social y NIF), una línea por artículo y el envío, desglose por tipo de IVA (base imponible e IVA, o base exenta), total y forma de pago. Con IVA incluido se imprime «Precios con IVA incluido». Los importes salen de `snapshot.totals` del pedido (la misma política que cobró), no se recalculan. Si el pedido no tiene esos totales (pedidos antiguos), el aviso sale igualmente con «Factura no generada (código)».
- **IVA del envío y exenciones**: el envío usa el IVA de su regla en `totals_policy` (`shipping.tax`). La coletilla `exempt_note` se imprime solo si alguna línea o el envío están exentos (`mode: exempt`), p. ej. una zona de Canarias con regla propia.
- **Factura simplificada**: si el comprador no da NIF/CIF (`checkout_tax_id`), el documento se titula «FACTURA SIMPLIFICADA» (la rectificativa, «FACTURA RECTIFICATIVA SIMPLIFICADA»); con NIF, «FACTURA». Por defecto solo con `language: es` (`simplified` lo fuerza o lo desactiva); las ya emitidas no cambian.
- **Factura completa que sustituye a una simplificada** (14.51): cuando el comprador da su NIF después. La simplificada no se borra ni se cambia; se emite otra factura, que **no es rectificativa** (art. 15.6 del RD 1619/2012), con los mismos importes, la referencia «Sustituye a la factura simplificada WEB-2026-0003 (fecha)», la fecha de la operación, los precios sin IVA y serie propia (`full_prefix`; el art. 7.1.a exige series separadas). `POST /api/commerce/admin/orders/<id>/replacement-invoice` con `{"tax_id": "…"}` y, solo si cambian, `"name"` y `"address": ["…"]` devuelve un **borrador** en PDF sin número y no escribe nada; con `"issue": true` la emite, la copia en Drive (`drive_archive`) y devuelve el PDF. No envía correos. Es una por pedido: repetir la misma petición devuelve la misma y otros datos se rechazan (`replacement_exists`). `invoice.pdf` descarga desde entonces la completa, y `invoice.pdf?document=original`, la simplificada. En la contabilidad la venta cuenta una sola vez (tipo F3 de la AEAT). Límite: un pedido con reembolsos se rechaza (`replacement_after_refund`), y si se reembolsa después, la rectificativa automática corrige la simplificada, pero falta emitir a mano la completa negativa que la AEAT pide para el comprador.
- **Logo y QR** (14.21): se compilan en el build como vectores del PDF (también en proformas). El SVG debe usar trazados o formas básicas con colores planos; si lleva texto, imágenes, degradados, clases CSS u opacidad, el build falla con el motivo. Al volver a descargar una factura antigua sale con el logo actual (no es dato fiscal guardado).
- **Rectificativa** (14.29): cada reembolso confirmado por Stripe (webhook `charge.refunded`) emite **sola** una factura rectificativa de la serie `credit_prefix` (por defecto `R` + `prefix`: `RWEB-2026-0001`) que referencia la factura del pedido (si aún no existía, la emite antes). Un reembolso total la niega entera (mismas líneas, en negativo); uno parcial lleva una línea «Devolución parcial del pedido» por lo devuelto, con la base y el IVA repartidos en proporción a cada tipo de la factura, y la que completa el total cierra cada tipo exactamente, así que todas suman la factura. Es una por importe acumulado reembolsado: reintentos y eventos repetidos no emiten otra, y dos envíos simultáneos no acreditan dos veces. Se fecha cuando se registró el reembolso, se emite aunque los avisos estén apagados (registro fiscal), se adjunta al aviso de reembolso de la tienda si `merchant_invoice`, se archiva en Drive con `drive_archive` y se envía a la compradora (evento propio `buyer.credit_note`, plantilla `buyer_refund`) si recibe facturas según `buyer_invoice`. En el panel «Pedidos», «Descargar rectificativa» (`GET /api/commerce/admin/orders/<id>/credit-note.pdf`) baja la última y emite la que le falte a un reembolso anterior a 14.29.
- **Aviso al vendedor** (`merchant`): con `full` el correo añade comprador, correo, teléfono, razón social y NIF si es empresa, dirección de envío, teléfono e indicaciones de entrega, si el comprador pidió factura, y pone `Reply-To` al comprador. Con `admin_panel: true`, todo aviso al vendedor termina con el enlace «Abrir Pedidos» (`https://<sitio>/admin/#/pages/orders`, la ruta del CMS desde 14.36: se abre con la barra lateral, el tema y el inicio de sesión; tras entrar, el CMS vuelve a esa ruta). Esos datos quedan también en la carpeta de enviados de la cuenta Gmail emisora y en la bandeja de quien recibe: alinea `privacy_retention` y el texto de privacidad (el shortcode `commerce-privacy` cambia su frase de destinatarios según `order_notices`). Con `none` no se envía aviso nuestro; el aviso de Stripe a los miembros del equipo se activa en el perfil de cada usuario de Stripe (no es configurable por API). `COMMERCE_NOTIFY_TO` sigue haciendo falta: es el `Reply-To` de los correos al comprador.
- **Confirmación al comprador** (`buyer: own`, por defecto): se encola un evento propio `buyer.confirmation` al procesar el aviso de pedido pagado: resumen, dirección, indicaciones de entrega y, según `buyer_invoice`, la factura PDF. Va en el idioma de la compra (ver abajo). Sale desde la cuenta Gmail de formularios (nombre del titular, `Reply-To` a la primera dirección de `COMMERCE_NOTIFY_TO`). Si el comprador no dejó correo no se envía nada. Es la opción recomendada: puede llevar condiciones y plazos (plantilla `outro`), cosa que el recibo de Stripe no permite. **Desactiva entonces los recibos de Stripe** (Ajustes → Correos electrónicos de clientes → Pagos correctos) para no duplicar. Solo funciona con el correo integrado (no con un binding `COMMERCE_NOTIFIER` ni con un relé por pull).
- **Recibo de Stripe** (`buyer: stripe`): el motor no envía confirmación; **activa «Pagos correctos»** en Stripe (solo editable en modo live) para que Stripe mande su recibo (logo y colores en Branding; texto no editable; sin dirección de envío ni factura). Si además `buyer_invoice` no es `never`, el motor manda un segundo correo corto solo con la factura (evento `buyer.invoice`) a quien la pidió, es empresa o, con `always`, a todos.
- **Factura a petición** (`buyer_invoice: on_request`): el carrito muestra la casilla «Quiero factura»; quien la marca o se identifica como empresa con NIF en Stripe recibe la factura. El motor la **emite siempre** (numeración correlativa) y la adjunta al aviso del vendedor si `merchant_invoice`; lo que cambia es a quién se envía. Con `never`, el titular puede reenviarla a mano (`admin/orders/<id>/invoice.pdf`).
- **Plantillas** (`templates`): asunto, entrada y cierre por tipo de correo, en Markdown sencillo (párrafos, `**negrita**`, `*cursiva*`, `[enlace](https://…)`), una cadena para todos los idiomas o un mapa idioma → texto. Marcadores: `{site}`, `{name}`, `{order}`, `{total}` (los valores del comprador se escapan). Falta el idioma de la compra → texto `*` (cadena única) → idioma `language` → texto del motor. La entrada sustituye al saludo; el cierre, a «Si necesitas algo, responde a este correo». Las tablas (artículos, totales, dirección) las pone siempre el motor.
- **Zonas horarias admitidas** (se calcula sin `Intl`, que costaría más CPU de la que permite Workers Free): `UTC`, `Europe/Madrid`, `Europe/Paris`, `Europe/Berlin`, `Europe/Rome`, `Europe/Brussels`, `Europe/Amsterdam`, `Europe/Lisbon`, `Atlantic/Canary`, `Europe/London`, `Europe/Dublin`, `America/Argentina/Buenos_Aires`, `America/Bogota`, `America/Lima`, `America/Mexico_City`, `America/Montevideo`. Otra zona detiene el build.
- **Coste**: unos 5 ms de CPU y ~3 KB por factura en local (el generador de PDF no usa dependencias, solo Helvetica estándar; límite Free 10 ms por invocación), 3-4 consultas D1 por aviso y un correo más por pedido. El cron sigue drenando como máximo 3 eventos por pasada.
- **Spam**: en la prueba real, Gmail mandó a spam el primer aviso a la tienda (la confirmación al comprador llegó a la bandeja). Pide a quien lo reciba que lo marque como «No es spam» o cree un filtro para el remitente.
- **Probar**: `pnpm run test:commerce` (incluye `commerce/test/unit/invoice.test.js`); con un Worker de prueba, cambia `COMMERCE_NOTIFY_TO` a tu correo y lanza `POST /api/commerce/admin/outbox/dispatch` o espera al cron. Abre el PDF y compara con tu modelo.

### Presupuestos y factura proforma

Con el presupuesto del carrito activo (`data/commerce_quote.yml` o `cart_quote: true`) o una clave `quotes`, más `invoice` y `admin_panel: true`, el panel de pedidos (`/admin/#/pages/orders` en el CMS; la página suelta es `/admin/orders/`) tiene la pestaña **«Presupuestos»**: las solicitudes del carrito pendientes y las proformas hechas. El aviso de cada solicitud enlaza a `/admin/#/pages/orders?quote=<id>` y el panel abre esa solicitud (lee `quote` de la ruta del CMS; `/admin/orders/#quote=<id>` sigue funcionando). Requiere la migración D1 `0011_quotes.sql` (el CI la aplica).

```yaml
quotes:                      # opcional: sin la clave, valores por defecto
  validity_days: 15          # validez de la proforma (1-90 días)
  transfer:                  # opcional: sin IBAN, la proforma solo ofrece tarjeta
    iban: ES00 0000 0000 0000 0000 0000
    holder: Nombre del titular        # opcional; por defecto invoice.seller.name
    payment_text: Pagado por transferencia bancaria   # opcional: texto en la factura
  note: Texto fijo al pie de cada proforma (opcional)
  # enabled: false           # desactiva las proformas aunque haya presupuesto en el carrito
```

Cómo funciona:

- **Preparar**: «Preparar proforma» abre el editor con el cliente (nombre, correo, teléfono, país y código postal de la solicitud) y las líneas del carrito (por referencia, con el precio del catálogo; se pueden cambiar o quitar). «Añadir producto» añade una línea del catálogo y «Añadir concepto libre» (14.39) una línea sin producto, con concepto, cantidad y precio propios (estudio, diseño, modificación de modelos…), que lleva el IVA de la proforma y sale en el PDF y en la factura con su texto. La tienda añade portes, descuento (importe o porcentaje, sobre los productos), IVA de la tienda o exento (el editor propone exento para Canarias, Ceuta, Melilla y fuera de la UE; la nota es `invoice.exempt_note`), plazo de envío, nota y validez. Un solo tipo de IVA por proforma. El Worker recalcula los totales al guardar. El producto de cada línea se elige con un buscador por nombre o código (muestra `commerce_code`, o el SKU si no hay) y se puede ordenar por nombre, por el orden del catálogo (el `weight` de la ficha) o por código.
- **Borrador a medias** (14.36): «Guardar» acepta cualquier dato vacío (solo el nombre, sin correo, sin líneas o con cantidad 0). Enviar, ver el PDF y marcar la transferencia exigen nombre, correo válido y al menos una línea con concepto y cantidad (la transferencia, también dirección, localidad y código postal). Si falta algo, el Worker responde `409 {"error": "quote_incomplete", "fields": ["customer.email", "lines.0.description"]}` y el editor marca y nombra esos campos; un valor mal escrito responde `400` con su campo (p. ej. `invalid_quote_amount` y `shipping_minor`).
- **Enviar**: PDF «FACTURA PROFORMA» con numeración propia por año (`P-2026-0001`, nunca la serie fiscal) y correo desde la cuenta de `COMMERCE_NOTIFY_ACCOUNT` (o la de formularios), con el titular como remitente y `Reply-To` a `COMMERCE_NOTIFY_TO`. Cada envío genera un enlace nuevo, que se guarda antes de que salga el correo (14.52.1) y sustituye al anterior cuando el correo sale: si el envío falla, el anterior sigue valiendo. Editar una proforma enviada la devuelve a borrador; guardarla sin cambios, no.
- **Tarjeta**: el botón del correo abre `/api/commerce/quote/<token>`, una página del Worker con el resumen y el botón de pago (los escáneres de enlaces del correo solo hacen GET y no crean pagos). El botón crea en ese momento una sesión de Stripe Checkout por el importe exacto (una línea «Presupuesto P-…», dirección de envío limitada al país de la proforma). Necesita los cobros abiertos (las mismas puertas que el carrito); si están cerrados, el correo sale sin botón y el panel lo avisa. El pago es un pedido normal: webhook, factura en la serie de la tienda, avisos, confirmación al comprador y panel. La proforma pasa a «Pagada».
- **Un solo cobro** (14.52.1): una proforma tiene como máximo un pago abierto. Editar, reenviar, cancelar, marcar la transferencia o abrir otro pago cierran antes el que hubiera en Stripe y comprueban que está cerrado. Si no se puede, no se cambia nada y el panel lo explica: `quote_payment_received` (ya pagada; el pedido se actualiza en ese momento), `quote_payment_processing` (pago bancario en curso) o `quote_payment_unknown` (Stripe no responde). El fallo de un pago bancario llega con el evento `checkout.session.async_payment_failed` del webhook; si ese aviso se perdiera, el motor solo puede comprobarlo con el permiso opcional **PaymentIntents: Read** en la clave.
- **Transferencia**: con `transfer.iban` (validado), el PDF y el correo llevan IBAN, titular y concepto. Al recibirla, «Marcar pagado por transferencia» crea el pedido pagado (hace falta dirección, localidad y código postal del cliente en el editor) y su factura con la forma de pago de `payment_text`.
- **Coste**: un correo por envío y unas pocas consultas D1; el PDF no usa dependencias (~5 ms de CPU).

### Idioma de la compra, datos de empresa y entrega

- **Idioma de la compra**: el carrito envía el idioma de la página (`es`, `en`, `de`, `fr`, `it`, `pt`); se guarda en el pedido y decide el idioma de la página de pago de Stripe (y de su recibo), las líneas «IVA» y «Envío», el nombre del producto y la confirmación al comprador. Pedidos sin idioma (carritos anteriores a 14.4) usan `order_notices.language`. La factura sigue en `invoice.language` y el aviso al vendedor en `merchant_language`.
- **Empresa con NIF** (`checkout_tax_id`, por defecto `true` si hay `invoice`): Stripe Checkout ofrece «Compro como empresa» con razón social y NIF (CIF español, IVA intracomunitario, etc.; Stripe comprueba el formato). Llegan con el webhook, se guardan junto a la dirección (mismo borrado por `delivery_retention_days`) y salen en el aviso y en la factura. Stripe no recoge DNI de particulares. `checkout_tax_id: false` lo desactiva.
- **Teléfono obligatorio** (`checkout_phone: true`, opcional): Stripe Checkout exige el teléfono del comprador y muestra junto a la dirección por qué se pide (para la empresa de reparto); el formulario de presupuesto del carrito también lo exige. Sale en el aviso, en Pedidos y en el CSV.
- **Entrega** (`checkout_fields`, opcional): `[recipient_phone, delivery_notes]` añade a la página de pago «Teléfono de quien recibe (si no eres tú)» e «Indicaciones para el repartidor», opcionales, como campos propios de Stripe (máximo 3 por sesión; etiquetas en el idioma de la compra; hasta 40 y 255 caracteres). Se ven en el aviso, la confirmación, `admin/orders` y el CSV.
- **Comprobado con Stripe TEST real** (2026-11-13): «Compro como empresa» funciona en modo `payment` sin Customer; la razón social llega en `customer_details.business_name` (y también como `name`; `individual_name` queda vacío) y el NIF español como `eu_vat`; los campos propios llegan en `custom_fields[].text.value` con las claves `recipientphone` y `deliverynotes`; con `locale: en` Stripe traduce la página y el motor las etiquetas. Las provincias españolas (Stripe da el código, «MU») se muestran por nombre en avisos, factura y panel.
- El CSV de `admin/export.csv` añade al final las columnas `buyer_business_name`, `buyer_tax_id`, `buyer_tax_id_type`, `recipient_phone`, `delivery_notes`, `invoice_requested` y `locale` (las anteriores no cambian de posición).

### Aviso de envío, condiciones, contactos y panel de pedidos

Todo opcional y por proyecto (`data/commerce.yml`); sin estas claves nada cambia.

```yaml
order_notices:
  buyer_shipped: true        # correo al comprador cuando se marca «enviado» (plantilla `templates.buyer_shipped`: subject, intro, outro)
checkout_legal_version: terms-v1
checkout_terms: true         # casilla obligatoria en el carrito; el pedido guarda `terms: { version, acceptedAt }`
checkout_terms_text:         # opcional: texto de la casilla (Markdown, string o mapa por idioma); por defecto, el del motor (es/en)
  es: "He leído y acepto las [condiciones de compra](/condiciones/)"
audience:                    # contactos con permiso para avisos puntuales (nada de envíos periódicos)
  enabled: true
  customers: false           # true = guardar también a quien compra sin marcar la casilla (sin permiso comercial)
  consent_version: promo-v1  # versión del texto: cambia al editarlo
  consent_text:              # texto de la casilla (siempre desmarcada); string o mapa por idioma
    es: "Quiero recibir avisos puntuales de modelos nuevos."
  provider: "Brevo (Sendinblue SAS, Francia)"  # opcional: plataforma que envía los avisos (solo para el texto de privacidad)
admin_panel: true            # panel «Pedidos» del CMS (/admin/#/pages/orders)
order_documents: true        # opcional (requiere admin_panel): marca «documentos enviados» en cada pedido
```

- **Reembolsos** (14.23.0): en el detalle de un pedido pagado o con reembolso parcial, importe (por defecto lo que queda), motivo obligatorio y confirmación. El Worker llama a `POST /v1/refunds` de Stripe con el `payment_intent` del pedido y el motivo en `metadata[note]`; no escribe D1: el pedido pasa a `partially_refunded`/`refunded` (y la tienda recibe su aviso) cuando llega el webhook firmado `charge.refunded`. La clave de idempotencia sale del importe ya reembolsado y del pedido, así que un doble clic o una segunda pestaña desfasada no duplican el reembolso; para dos reembolsos parciales iguales seguidos, espera a que el primero se refleje. La clave restringida necesita **Charges and Refunds: Write** (así se llama en el panel de Stripe) además de Checkout Sessions: Write (Stripe deja editar los permisos sin cambiar la clave); sin él el panel lo explica (`refund_permission_missing`). API: `POST /api/commerce/admin/orders/<id>/refund` con `{"reason": "…", "amount_minor": 500}` (`amount_minor` opcional). Un reembolso parcial de un pedido aún «A fabricar» lo lleva a «Revisar» (ver `cancel-partial`); uno total cancela el pedido no enviado. Tras pulsar «Reembolsar», el panel oculta el formulario y espera unos segundos la confirmación de Stripe; si el pedido ya estaba reembolsado responde `refund_already_done` (14.29). Cada reembolso emite su factura rectificativa (ver «Rectificativa»). Pagos al banco y disputas siguen en el panel de Stripe.

- **Marca «documentos enviados»** (`order_documents: true`, migración D1 `0012_order_documents.sql`, la aplica el CI): cuando la tienda envía a mano la factura u otros PDF, marca el pedido pagado en el panel (botón en el detalle, columna «Documentos» y filtro «Sin documentos», que lista los pagados sin marca y no cancelados). Guarda la fecha del marcado; se puede quitar. API: `POST /api/commerce/admin/orders/<id>/documents` con `{"sent": true|false}` y `GET …/orders?documents=pending|sent`. Sin la opción, la ruta no existe y la API no devuelve el campo.

- **Aviso de envío**: `POST /api/commerce/admin/orders/<id>/ship` acepta `{"tracking": "<enlace https o código>"}` (opcional, 200 caracteres). El correo se encola en la misma transacción del cambio a `shipped`, una vez por pedido; sale en el idioma de la compra, con el seguimiento como enlace si empieza por `https://`. Sin `buyer_shipped` o con `buyer: none` no se envía nada.
- **Condiciones**: sin la casilla marcada el botón de pago queda desactivado y el servidor responde `terms_required` (400). Exige `checkout_legal_version`.
- **Contactos** (módulo `audience`, migración D1 `0009_audience_contacts.sql`): al cobrarse el pedido, el consentimiento elegido en el carrito se une al correo que devuelve Stripe y se guarda en `contacts` (correo normalizado, idioma, fecha, versión del texto, pedido de origen). Un pedido posterior sin la casilla **no** retira un permiso anterior; un permiso nuevo anula una baja. Las bajas son manuales (panel o `POST admin/contacts/unsubscribe` con `{"email"}`); el motor no envía promociones. `GET admin/contacts.csv` (por defecto solo con permiso y sin baja; `?scope=all` para todos) trae `email,name,language,source,consent_promotions,consent_at,consent_version,order_id,unsubscribed_at`, importable en Brevo, Mailchimp o MailerLite. Los contactos se conservan mientras no se borren a mano (no hay purga automática): fija el plazo en `privacy_retention.contacts`. Con `audience.enabled`, el shortcode `commerce-privacy` añade la sección «Avisos de novedades» (finalidad, texto de la casilla, base legal: consentimiento y, con `customers: true`, interés legítimo; conservación; destinatario según `provider`).
- **Panel «Pedidos»** (`/admin/#/pages/orders`, pestaña del CMS si el Worker lo sirve; la página suelta es `/admin/orders/`): lista filtrable por estado (desde 14.36, solo pedidos pagados o reembolsados; los pagos que alguien abrió y no terminó —pendientes, fallidos o caducados— quedan en el filtro «Sin pagar»), detalle con comprador, embalaje de cada artículo (peso por unidad y medidas de `commerce_weight_kg` y `commerce_dimensions_cm` del catálogo actual) y peso total, empresa/NIF, dirección, teléfono y notas de entrega, condiciones aceptadas, factura y rectificativa en PDF, paso a «en fabricación» y «enviado» (con seguimiento), reembolso total o parcial, exportación CSV y pestaña de contactos. Entra quien tenga **permiso de escritura en el repositorio del CMS** (`cms_repo` de `data/config.yml` o `owner/repo` de `hugo.yml`), con la misma sesión GitHub del CMS que el panel «Formularios» (comprobación compartida en `edge/github-access.js`, caché de 5 min). Las rutas de operación (`reconcile`, `outbox/*`, `inventory`, `cancel-partial`) siguen siendo solo del token Bearer.

### Recuperación de compras a medias (`abandoned_recovery`, 14.37)

Opcional por proyecto y sin cuentas de usuario. Configuración y migración en `MIGRATIONS.md` (14.37.0 y 14.38.0).

- **Carrito** (desde 14.38): un único campo de correo opcional, vacío, sin casilla, en el cajón y en la página del carrito (`layouts/partials/commerce/options.html`). Su etiqueta (`abandoned_recovery.consent_text` o `commerce_recovery_consent`, seis idiomas) explica solo esa finalidad y debajo enlaza a la sección de privacidad (`page/privacy#aviso-compra-a-medias`). Escribir un correo válido es el consentimiento: `POST /api/commerce/checkout` recibe `recovery_email`. Vacío, no se envía nada. Mal escrito, el carrito lo marca junto al campo al salir de él; al pulsar pagar se detiene una vez y enfoca el campo, y si se vuelve a pulsar con el mismo texto paga sin aviso. El campo usa `type=email`, `autocomplete=email` e `inputmode=email` para que el navegador lo rellene. El correo no se guarda en el navegador ni entra en el hash de idempotencia (solo la marca de que existe). Sin la opción, el servidor ignora el campo; mal formado responde `invalid_recovery_email` (400).
- **Pedido**: el correo va a `checkout_recoveries` (migración `0014_checkout_recovery.sql`), nunca al `snapshot` del pedido, que solo guarda `recovery: { version, acceptedAt, delaySeconds }`. Stripe recibe `customer_email` (lo ve ya escrito) y `after_expiration[recovery][enabled]=true`, sin códigos promocionales (la sesión recuperada debe cobrar el mismo total). `consent_collection[promotions]` no se usa: solo existe en EE. UU. y Stripe rechaza la sesión en cuentas europeas.
- **Caducidad**: con `expires_after_minutes` (30–1440) la sesión lleva `expires_at` fijado en el pedido (más 2 min de margen, como mucho 24 h), así que los reintentos envían lo mismo; el pedido y la reserva de stock caducan a la vez. Un reintento con menos de 30 min por delante responde `checkout_expired` y el carrito empieza con otra clave. Sin la clave, las 24 h de Stripe, como antes.
- **Aviso**: `checkout.session.expired` con `after_expiration.recovery.url` (solo enlaces https de `buy.stripe.com` o `checkout.stripe.com`) pasa la fila a `queued` y encola `buyer.recovery` (clave única por pedido) tras `delay_minutes`. Al enviarlo se comprueba de nuevo: pedido aún caducado, enlace con más de 1 h de vida, ningún pedido pagado posterior de ese correo, ningún otro aviso a ese correo en 7 días y sin baja en `contacts`; si no, la fila queda `skipped` con su motivo. El correo sale por la ruta `commerce.buyer` con `Reply-To` a `COMMERCE_NOTIFY_TO`, en el idioma de la compra (seis idiomas), con artículos, total, botón y fecha de caducidad del enlace. Plantilla editable: `order_notices.templates.buyer_recovery` (`subject`, `intro`, `outro`). Desactivar la opción descarta los avisos pendientes.
- **Pago recuperado**: Stripe crea una sesión nueva con la misma `metadata` y `recovered_from` = la sesión caducada; el webhook la acepta para ese pedido (cualquier otra sesión distinta sigue siendo `payment_event_mismatch`). El pedido pasa de `expired` a `paid`; con `stock_mode: finite` la reserva ya caducó y queda en «Revisar». El aviso de pago al vendedor añade «Recuperado: pagado tras el aviso de compra a medias».
- **Panel** (filtro «Sin pagar»): columnas Correo y Aviso; el detalle muestra correo, permiso (versión y fecha) y estado del aviso. La API añade `recovery: { email, consent_at, consent_version, status, skip_reason, notified_at }` (o `null` si no dejó correo) y `recovery: true` en la respuesta cuando la opción está activa.
- **Privacidad y retención**: sin correo no se guarda ningún dato de un pago sin terminar. El cron borra correo y enlace `retention_days` (por defecto 30) después del último cambio de la fila, también con la opción apagada; un aviso que aún espera su retraso se conserva hasta que pasa. El shortcode `commerce-privacy` añade «Aviso si no termina la compra», con el ancla fija `#aviso-compra-a-medias` a la que enlaza el carrito (finalidad, consentimiento y art. 21 LSSI, `privacy_retention.recovery` o el plazo de `retention_days`, Stripe y Cloudflare como destinatarios).
- **Pruebas**: `commerce/test/unit/recovery.test.js` (SQLite real con las migraciones, proveedor falso y Gmail falso) y la prueba D1 «unfinished checkout recovery» (`commerce/test/d1.integration.test.js`; con `COMMERCE_FAKE_EMAIL=gmail` el modo sintético ejecuta la lógica real de avisos sobre un Gmail falso).

### Capa de pagos

El código de Stripe común (claves, peticiones, validación de sesiones y firma de webhooks) vive en `core/payments/` y no depende de la tienda. Cada sesión y PaymentIntent lleva `metadata[purpose]=order`; el webhook aplica a pedidos solo los eventos de comercio (los que no traen `purpose` también, por compatibilidad) y registra como ignorados los de otro propósito. Así, un formulario con pago, reservas o acceso a contenidos podrán usar la misma cuenta y el mismo endpoint de Stripe como consumidores propios, sin tocar la tienda. Las tablas genéricas de pagos y el alias `/api/payments/webhook` llegarán con el primer consumidor que no sea la tienda; hoy el endpoint sigue siendo `/api/commerce/webhook`.

### Operación privada, exportación y respaldo

Todas las rutas `/api/commerce/admin/*` exigen `Authorization: Bearer <COMMERCE_ADMIN_TOKEN>` (o, con `admin_panel: true`, `Authorization: GitHub <token>` de una persona con permiso de escritura en el repositorio, solo para las rutas de pedidos y contactos) y el binding privado `COMMERCE_ADMIN_TOKEN`, de al menos 32 caracteres; las respuestas no se almacenan en caché. Falta de configuración válida devuelve 503 y credenciales incorrectas 401. Usa el token solo desde un cliente administrativo protegido: no lo incluyas en HTML, JavaScript del navegador, URL, CMS o `localStorage`. `GET /api/commerce/admin/orders?limit=50&cursor=…` admite 1–100 pedidos por página, en orden estable `(created_at DESC, id DESC)`, y devuelve `next_cursor`. `scope=paid` limita a pedidos con pago (`paid`, `partially_refunded`, `refunded`) y `scope=unpaid` a los que no lo tienen (`pending`, `failed`, `expired`); sin `scope`, todos (el panel usa `paid` por defecto, también en su CSV). Reutiliza el cursor con los mismos filtros `payment_status`/`fulfillment_status`/`scope`; no es un snapshot transaccional: cambios de estado no reordenan filas y pedidos nuevos anteriores al cursor quedan para una consulta posterior.

`GET /api/commerce/admin/export.csv?limit=100&cursor=…` exporta una página y devuelve la siguiente clave en `x-next-cursor`; solicita páginas sucesivas hasta que esa cabecera esté vacía para recorrer todo el historial. Incluye snapshot de artículos/precios, estados, referencias del proveedor, reembolsos y, si el proveedor los entregó, contacto/dirección privada. Guárdalo como dato sensible y compártelo solo con personal autorizado. Es un extracto operativo CSV, no copia de seguridad: no contiene el esquema completo, reservas, eventos, deduplicación, capacidades ni outbox.

Para una copia SQL, desde un entorno autorizado ejecuta `pnpm dlx wrangler@4.147.0 d1 export <nombre-base> --remote --output <ruta-segura>/commerce.sql`. El SQL incluye pedidos y datos personales: cifra/restringe la copia y no la añadas al repositorio. `pnpm run test:commerce:d1` (desde `core/`) ejercita el export SQL con Wrangler/D1 local, restaura en otra base local (`commerce-restored`) y otro `--persist-to`, y compara filas completas/estados de todas las tablas de comercio. Comprueba que el SQL exportado conserva tablas, índices y triggers; en la base restaurada verifica con escrituras rechazadas el trigger de snapshot, las restricciones `CHECK` y las claves foráneas. El ejecutor D1 local bloquea consultas directas a `sqlite_master` y `PRAGMA` (`SQLITE_AUTH`), por lo que este test no las usa. La prueba no ejecuta `--remote`, no verifica una copia alojada ni acredita recuperación ante desastre en Cloudflare. Restaura únicamente en una D1 desechable y vacía; una copia antigua sobre una base viva puede sobrescribir pedidos o pagos posteriores.

**Mantenimiento acotado (desde 13.6.0).**
`POST /api/commerce/admin/reconcile?operation=orders` concilia un solo pedido;
`operation=expiration` repara un solo pedido vencido o parcialmente reembolsado;
`operation=unmatched_webhooks` replaya un solo evento. Omitir `operation` selecciona
`orders`, ya no ejecuta las otras clases. Cursores D1 independientes por
`(created_at, id)` con revisión CAS rotan los pendientes, incluso una cola de un
solo elemento. La respuesta añade `operation` y `has_more`: un lookahead acotado
indica otros candidatos, no garantiza agotamiento ni éxito (el elemento actual
puede fallar/diferirse y reaparecer en otra pasada). El caller debe programar las
tres clases con turnos independientes y límite de llamadas, sin bucles de drenaje
ilimitados ni esperar `has_more=false` antes de dar turno a otra clase. Aplicar
`0005_outbox_indexes.sql` y `0006_bounded_maintenance.sql` en orden, una vez y solo
sobre la base aprobada/respaldada; `0006` conserva posiciones, añade revisión y
cursor de expiración e índices. No borra pedidos/eventos/capabilities/idempotencia.

Si falta `session_id`, la recuperación reutiliza el UUID de pedido como clave idempotente del proveedor y el snapshot/payload inmutable persistido; checkout debe estar autorizado. Con el checkout cerrado (aprobación incompleta o claves de otro modo), estos casos se conservan y se informan como diferidos fuera de fixtures sintéticos. Los webhooks firmados sin pedido guardan un resumen mínimo sin nombre/dirección; después de aparecer el pedido, conciliación puede replayarlo idempotentemente tras validar identidad, importe y moneda. El contacto y la dirección se leen entonces de la sesión de Stripe (14.52.1); si Stripe no responde, el evento espera a otra pasada. Esta cola solo recupera eventos ya persistidos: consultar sesiones Checkout no descubre un evento `charge.refunded` que nunca llegó. Si falta, una persona autorizada debe volver a enviar el evento original desde el panel autenticado del proveedor a la URL webhook configurada; se verifica su firma y, si sigue sin pedido, `reconcile` lo aplica cuando exista la orden. Si el proveedor ya no permite reenvío, no hay endpoint de importación/reparación manual en este corte: no edites D1 directamente y escala la conciliación a una operación aprobada. El replay de un reembolso no se probó con Stripe real; el reembolso directo sí (2026-11-13: webhook `charge.refunded` → `refunded`/`cancelled` y aviso a la tienda).

El outbox de D1 conserva fallos y programa reintentos con espera creciente. Dispatch intenta una notificación y recupera como máximo una lease caducada por llamada. La respuesta es `{ attempted, delivered, failed, has_more }`: se elimina el campo numérico `pending` en este contrato incompatible documentado. `has_more` comprueba presencia con `LIMIT 1`, incluye fallos diferidos y leases frescas, y no invita a hacer busy-loop; reprograma con espera/límite. Usa `eventKey` como clave de deduplicación del notifier: una entrega seguida de un ack perdido puede repetirse (at-least-once). `POST /api/commerce/admin/outbox/dispatch` no demuestra entrega de email/factura. Solo se probó con notifier sintético que falla una vez y luego reintenta; la integración real sigue pendiente de acceso y validación en Ops.

Stripe Checkout solicita dirección de entrega únicamente cuando la política y la lista de destinos aprobados la permiten; no se inventan destinos, tarifas ni IVA. El webhook valida y persiste en `order_delivery_details` solo el contacto y dirección devueltos por Stripe. Solo pedidos/exportación administrativos autenticados exponen esos datos; el status del comprador devuelve exclusivamente ID y estado. `ship` exige destinatario, calle, localidad, código postal y país; si faltan, devuelve `delivery_details_missing`. Los webhooks no encontrados guardan un resumen sin PII y el outbox/errores no incluye dirección o contacto. El carrito del frontend conserva únicamente IDs/cantidades: hasta que destinos y políticas estén aprobados, no añadas captura de dirección en UI ni la guardes en URL, analytics o `localStorage`; Stripe Checkout es el punto de captura previsto cuando se autorice. `delivery_retention_days` (entero de 30 a 3650; por defecto 2192, seis años como pedidos y facturas, porque el RGPD exige fijar un plazo: arts. 5.1.e y 13.2.a) fija los días que se conservan dirección y contacto de entrega tras cerrarse el pedido (enviado, cancelado, reembolsado, caducado o fallido; cuenta desde su última actualización). El cron del Worker los borra en lotes acotados; el pedido, importes y estados se conservan para la contabilidad, y las exportaciones protegidas, que se generan desde D1, dejan de incluirlos. Sin `privacy_retention.delivery`, el shortcode `commerce-privacy` escribe el plazo a partir de este valor; si pones un texto propio, debe coincidir con él.

#### Zonas por código postal (`zones`, 14.35)

Un destino de `totals_policy` puede tener zonas: prefijos postales del mismo país con su propio IVA y envío. Sirve, por ejemplo, para que Canarias, Ceuta y Melilla compren directamente sin IVA en vez de ir a presupuesto. `remove_included_percent` en un `tax` quita del precio el IVA que ya incluye antes de aplicar el modo de la regla: con precios con el 21 % incluido, `{ mode: exempt, remove_included_percent: 21 }` cobra 22,90 € como 18,93 € exento (se redondea por unidad para que Stripe cobre precio × cantidad exacto). También vale en el `tax` del envío (6 € → 4,96 €) o con `mode: exclusive` y otro tipo (p. ej. un impuesto local sobre el precio sin IVA).

```yaml
totals_policy:
  version: tienda-2026-12
  destinations:
    ES:
      tax: { mode: inclusive, rate_percent: 21 }
      excluded_postal_prefixes: []          # siguen yendo a presupuesto
      shipping: { amount: 6, tax: { mode: inclusive, rate_percent: 21 } }
      zones:
        - name: canarias-ceuta-melilla      # minúsculas, números y guiones
          postal_prefixes: ['35', '38', '51', '52']
          tax: { mode: exempt, remove_included_percent: 21 }
          shipping: { amount: 6, tax: { mode: exempt } }
          # tax_by_sku y max_units/max_weight_kg en shipping, como en el destino
```

**Tramos de peso (`weight_tiers`, 14.39).** En lugar de `amount`, el `shipping` de un destino o de una zona puede llevar
tramos por peso embalado del pedido (suma de `commerce_weight_kg` × cantidad), de menor a mayor; el límite es inclusivo:

```yaml
          shipping:
            tax: { mode: exempt }
            weight_tiers:
              - { up_to_kg: 2, amount: 13 }    # hasta 2 kg
              - { up_to_kg: 5, amount: 37 }    # de más de 2 a 5 kg
              - { up_to_kg: 10, amount: 46 }   # de más de 5 a 10 kg; por encima, presupuesto
```

Por encima del último tramo, o si algún producto no tiene peso, el pago se bloquea con `shipping_quote_required` y el
carrito ofrece «Solicitar presupuesto» (el aviso de la solicitud dice el peso y hasta dónde llega la tarifa). No se
combina con `amount` ni con `max_weight_kg`; sí con `max_units`. Hasta 20 tramos.

**Países (14.39).** Se puede vender a los 27 países de la UE (AT, BE, BG, CY, CZ, DE, DK, EE, ES, FI, FR, GR, HR, HU, IE,
IT, LT, LU, LV, MT, NL, PL, PT, RO, SE, SI, SK): cada uno tiene su formato de código postal (normalizado sin espacios ni
guiones, en mayúsculas y sin prefijo de país: `LV-1050` → `1050`, `1012 ab` → `1012AB`), que el carrito, la
cotización y el webhook comprueban igual. Stripe solo deja escribir una dirección del país cotizado. Para repetir la
misma regla, ancla YAML (`FR: &ue` y `DE: *ue`). `totals_policy.default_country` fija el país que el carrito propone;
el resto aparece por orden alfabético de su nombre en el idioma de la página, y el campo del código postal pasa a
teclado completo en Irlanda, Malta y Países Bajos. Un país sin formato conocido (Reino Unido, Suiza, Noruega…) no
se puede poner en `destinations`: va a presupuesto.

Reglas: los prefijos de dos zonas no pueden solaparse ni caer dentro de un prefijo excluido (sí se puede excluir un prefijo más largo dentro de una zona). Fuera de las zonas se aplica la regla del país, y el pedido guarda como excluidos los prefijos de todas las zonas; dentro de una zona, el pedido guarda sus prefijos como obligatorios. Así el webhook comprueba que el código postal de la dirección de Stripe cae donde se cotizó; si no, el pedido queda en revisión (`payment.destination_review`), igual que un destino excluido. El pedido guarda los precios cobrados (`unitAmountMinor`) y el de catálogo (`catalogUnitAmountMinor`); la factura y los avisos usan los cobrados y, con líneas exentas, imprimen `invoice.exempt_note`. El carrito muestra el subtotal de catálogo, la fila «IVA descontado» y el total. En las proformas, «Exento de IVA» con una tienda de IVA incluido pone a los productos del catálogo su precio sin IVA (portes y descuento van como se escriban).

El generador usa un parser YAML completo para `data/commerce.yml` y el front matter de productos: errores, claves duplicadas y tipos incorrectos detienen el build. Con comercio activo, cada producto necesita `commerce_id` estable, `sku` único en mayúsculas y `commerce_active` booleano; no se inventan ni corrigen identificadores. Los precios se convierten a céntimos desde su texto decimal exacto.

### Catálogo, carrito e identidades

`enabled: true` activa también la UI: acciones de cantidad/añadir en productos y
un panel de carrito compartido. El CMS ES/EN añade `commerce_id`, `sku`,
`commerce_active` y `commerce_quote` opcionales (`required: false`); el build exige
los datos válidos cuando se activa comercio. `commerce_quote: true` sustituye la
compra por un enlace «Solicitar presupuesto» a `contact_url` de
`data/commerce_quote.yml` (por defecto `/#contacto`), sin inventar un precio. `commerce_notice` (14.39, campo
«Aviso de compra», opcional y traducible, markdown con negrita y enlaces) es un consejo de compra de ese producto
(«Para institutos te conviene el pack de 3»): sale en un recuadro discreto bajo el botón de compra y, en el carrito,
bajo la línea del producto. El carrito guarda solo
UUID/cantidad, nunca datos de entrega; sus importes son informativos y el backend
vuelve a validar el catálogo autorizado. Subtotal no equivale a total aprobado.

Para una página completa de carrito, crea `content/single/carrito.<lang>.md` para
cada idioma; el enlace del panel resuelve precisamente `single/carrito`:

```markdown
---
title: Carrito
slug: carrito
seo:
  noindex: true
---

{{< commerce-cart >}}
```

Mantén `checkout_approved: false` hasta aprobación comercial e implementación de
totales completos. `CHECKOUT_TOTALS_SUPPORTED=false` sigue bloqueando Stripe;
activar el catálogo, el CMS o el carrito no aprueba impuestos, envío ni contratos.
Sin `enabled: true` no se insertan shell/acciones/JS/SCSS comerciales; el shortcode
es un no-op. El ejemplo general sigue sin comercio y conserva los divisores.

Para altas, usa el allocator/validator del consumidor si dispone de él. Conserva
un registro versionado fuera de `content/`, `data/`, `static/` y mounts públicos,
con el propietario de cada UUID/SKU, bajas permanentes y high-watermark. No asignes
por orden/título ni rellenes huecos: un borrado o traducción no libera identidades.
Reserva la identidad antes de guardar las traducciones, conserva la misma pareja
en todas ellas y valida duplicados, propietario y tombstones antes del build.
Un cambio de ruta requiere trasladar explícitamente el propietario, no asignar
una identidad nueva. Nunca elimines bajas del registro al clonar o publicar.

`themeVersion` del manifiesto se toma del paquete del tema; `release` es SHA256 de
su contenido completo (incluida esa versión), no una aprobación comercial. UI y
backend identifican productos por el mismo UUID; publicar un paquete/manifiesto
nuevo requiere reconstruir y revalidar el snapshot, no reutilizar un gate de otro
hash. Versiones y ambos locks deben ir juntos en la publicación autorizada.

La carpeta [`_examples/commerce-backend/`](_examples/commerce-backend/README.md) es un ejemplo opt-in aislado de backend, sin productos, UI ni datos comerciales reales. No forma parte de las carpetas `data/` y `content/` que se copian como ejemplo general.

## Despliegue

Hosting único: **Cloudflare Workers Free** (Worker con Static Assets en
`<worker>.<subdominio>.workers.dev` o en el dominio del cliente). Cada push a
`main`, «Publicar cambios» en el CMS (`repository_dispatch`) o una ejecución
manual lanzan el workflow `SanSoul`, que ejecuta `core/ci/run` en un solo job:

1. copia en GitLab si existe el secreto `GL_DEPLOY_KEY` (clave SSH de despliegue sin caducidad; preferido) o, heredado, `GL_PAT` (`GITLAB_NAMESPACE`, por defecto `seacomoseo`). El proyecto se llama `<owner>`, `<repo>` si el owner es ese mismo namespace (`seacomoseo/acme`), o `<owner>-<repo>` si el repo no es `site`. Con la clave SSH debe existir ya, con la clave activada y permiso de escritura (se crea al migrar); con `GL_PAT` se crea solo si falta;
2. Hugo Extended fijado por el motor, `pnpm install --frozen-lockfile` y `sh do build`;
3. con `CLOUDFLARE_API_TOKEN`: `core/scripts/worker-config.js --resolve` elige la cuenta
   (la única que ve el token, o `CLOUDFLARE_ACCOUNT_ID`), busca o crea por nombre las
   D1/KV propias (`<worker>-forms`, `<worker>-files`, `<worker>-commerce`), aplica sus
   migraciones y despliega. Sin el secreto, un push a `main` falla de forma visible;
4. con `params.netlify` y el secreto `NETLIFY_AUTH_TOKEN`: publica el espejo en Netlify
   (siguiente apartado).

El token de CI es **de cuenta** (Workers Scripts, D1 y Workers KV en escritura;
Account Settings en lectura; Email Routing Addresses para verificar los destinatarios
de los avisos, ver `core/mail/README.md`), nunca un token personal. Tras el despliegue,
si hay `MAIL_CLOUDFLARE`, el CI pide a Cloudflare la verificación de los destinatarios
nuevos (una vez por dirección). `params.legacy: true` marca un proyecto histórico y lo
deja fuera de esas verificaciones. Los secretos del Worker
(`FORMS_ADMIN_TOKEN`, credenciales de Gmail…) se cargan una vez con
`wrangler secret put` y sobreviven a los despliegues; las variables no secretas van
en `params.worker_vars`. Con formularios, un cron del Worker cada 15 minutos
reintenta las entregas pendientes. La copia `workers.dev` responde
`X-Robots-Tag: noindex` (`static/_headers`) cuando el canónico es otro dominio.

Para probar la configuración sin desplegar: `sh do build && node core/scripts/worker-config.js`
y `pnpm dlx wrangler@4.147.0 deploy --config worker/wrangler.jsonc --dry-run`.

### Espejo Netlify (opcional)

Para clientes cuyo dominio se sirve desde Netlify (por ejemplo, cuando Cloudflare
puede quedar bloqueado). Basta con `netlify: <nombre-del-sitio>` en `params` y el
secreto `NETLIFY_AUTH_TOKEN` en GitHub; `core/scripts/netlify-mirror.js` hace el resto:

- crea el sitio en Netlify si no existe (sin conectarlo a Git; en el equipo de la variable
  `NETLIFY_ACCOUNT_SLUG` si la defines) y quita el distintivo «Powered by Netlify»;
- sube el mismo `public/` ya construido (`netlify deploy --prod --no-build`, CLI fijada) con
  un `netlify.toml` generado que reenvía `/api/*` al Worker con firma y, detrás, las reglas de
  `_redirects` (Netlify aplica `_redirects` antes que `netlify.toml` y una regla `/*` se
  tragaría `/api/*`);
- genera una sola vez el secreto `SANSOUL_PROXY_SECRET`, lo guarda en el sitio Netlify y en
  el Worker, y no lo rota. Para rotarlo: borrar la variable en Netlify y relanzar el workflow
  (la sincronización se hace aunque no toque desplegar).

Así formularios y comercio siguen viviendo solo en el Worker, que reconoce las peticiones
firmadas por Netlify y usa la IP real del visitante. `baseURL` debe ser el dominio que sirve
Netlify (los formularios solo aceptan ese origen).

Al reutilizar un sitio Netlify que ya reenvía formularios a otros Workers,
`params.netlify_form_proxies` permite conservar esas rutas durante la migración.
Declara las reescrituras en orden, con `from` exacto bajo `/api/forms`, `to` como
URL HTTPS fija en `workers.dev` y, opcionalmente, el valor literal del parámetro
`route`. El espejo aplica esas reglas antes de `/api/*` y reserva la firma de
Netlify para el Worker del proyecto. Comprueba la validación de peticiones de
cada receptor existente antes de publicar. [Ejemplo](_examples/forms-backend/README.md).

Límites del plan Free de Netlify, medidos:

- **Créditos**: cada despliegue de producción cuesta 15 de los 300 que tiene cada equipo de
  Netlify por ciclo. El CI publica como mucho una vez por hora por sitio y 15 veces en
  cualquier periodo de 31 días sumando todos los sitios del equipo; si se salta un commit, lo
  publica el siguiente push o la recuperación automática cada 6 horas (solo en proyectos con
  `netlify`; tras añadir el parámetro, `sh do root-docs`). La recuperación solo publica un
  commit que el Worker ya tiene desplegado y espera si hay otro despliegue en marcha.
- **Adjuntos**: Netlify no deja pasar peticiones de más de 8 MiB, así que en estos proyectos
  el formulario limita cada archivo a 8 MB (en lugar de 20).
- **Tiempo**: Netlify corta a los ~28 s si el Worker no responde.
- En Free, la variable del secreto no puede ocultarse: la ve quien tenga acceso al sitio
  Netlify. Netlify añade además un comentario HTML propio en cada página.

## Lista mínima de validación

Antes de dar por terminado un cambio:

1. revisa `git status` en la raíz y dentro del submódulo;
2. ejecuta `sh do build` y comprueba que también finaliza el posprocesado de imágenes;
3. distingue avisos de red de errores reales de plantillas o assets;
4. prueba las páginas afectadas y `/admin/` cuando cambie el modelo de contenido;
5. revisa la página de referencia de separadores indicada en el ADN, si existe, cuando cambies secciones o estilos;
6. verifica enlaces, responsive, accesibilidad básica y consola del navegador;
7. sincroniza la documentación afectada.

## Layout de enlaces y formularios (9.0)

`link` define defaults para `links`: URL, etiqueta, icono, botón, intercambio,
bloqueo y GA4. Los valores individuales tienen prioridad, incluido `false`.
`link.cols`/`cols_vs` y `form.cols`/`cols_vs` eligen columnas; cero conserva
el cálculo automático compartido con cajas. `fit`/`fit_vs` en cada enlace o
campo expresan fracciones de columna. Sin columnas declaradas, fit tiene
base 100 %; `fit: 0.75` con `fit_vs: null` da 100 % en `vs` y 75 % en `vl`.

Los enlaces sin columnas/fit conservan ancho de contenido y `link.align_x`
omiso equivale a `grow`, que reparte el espacio creciendo. Las proporciones
explícitas se respetan; otras alineaciones usan las opciones de `box.align_x`.
En cajas `grow` es optativo, no su nuevo default. Se retiran `inputs.full` y
`links.full`: la migración transforma `true` en `fit: 1`. Los campos de área,
geografía, radios, checks, archivos y encabezados continúan completos salvo
fit explícito. Los campos automáticos usan 280 px como mínimo habitual,
permitiendo encoger una columna estrecha sin desbordamiento.

Los defaults de mapas se llaman `geo` y sus elementos siguen en `geos`; las
clases y el SDK Leaflet conservan sus nombres. Véase [migración 9.0](MIGRATIONS.md).

## Producción en local

`sh do local` (alias `live`) prioriza fidelidad: ejecuta el build completo,
sirve en localhost:1313 y vigila las fuentes para repetirlo. Mientras construye
o hay un fallo devuelve 503 en lugar de mostrar una salida parcial. No inyecta
livereload: recarga el navegador después del build. Ctrl-C/SIGTERM/SIGHUP
eliminan public/resources; sólo un proceso administrado por proyecto.

Si el proyecto tiene formularios del Worker (sin `action` o con `action: worker`) o comercio, `sh do local` también
arranca el Worker del proyecto en tu equipo (`wrangler dev`) y le pasa todo lo que
llega a `/api/*`, así que puedes enviar formularios y probar el carrito de verdad:

- los datos se guardan en una D1/KV local (`worker/.wrangler/state`), nunca en Cloudflare,
  y se conservan entre sesiones (borra esa carpeta para empezar de cero);
- los formularios quedan retenidos (`FORMS_PROVIDER=hold`): no sale ningún correo;
- el comercio funciona solo en modo prueba (`COMMERCE_ENV=test`: Stripe exige claves de test);
- los secretos opcionales (por ejemplo `FORMS_ADMIN_TOKEN` o `STRIPE_SECRET_KEY` de test) van en
  `worker/.dev.vars`, que Git ignora.

El Worker se reinicia tras cada build (mientras tanto, `/api/*` responde 503). Con
`--bind 0.0.0.0` también lo alcanza tu red local, incluidos los secretos de `.dev.vars`.
`sh do dev` y `sh do cms` siguen sin Worker.

Para el editor usa `sh do cms`; para iterar rápido sin editor, `sh do dev`.
La evaluación de [plantillas de preview](docs/preview-template-evaluation-2026-10-19.md)
explica por qué un shell HTML por tipo no ejecuta de nuevo la composición Hugo.


## Autoría 10.0: prefijos, iconos y eventos

En los índices de colección, `prefix` define el prefijo de las URLs de fichas;
Hugo sigue recibiendo `permalinks` en el prebuild. `sublock` sustituye
`homefollow` en metadata de enlaces Markdown.

Los enlaces usan `il`/`ir` para iconos izquierdo/derecho. Las cajas conservan
su `icon` propio; su antiguo `pin` pasa a `il`. En reseñas, `il`/`ir`
sustituyen `icon`/`icon_right`. También puedes escribir iconos Markdown en
orden: `[::check:: Texto ::link:: intermedio ::close::](url)`.

`ga4: lead_contact,special_click` solicita ambos eventos. También admite un solo nombre. En Markdown, escribe `[Ejemplo](/ejemplo/ "{ga4:lead_contact,special_click}")`. Los iconos de un enlace o botón se eligen por separado en el editor. La sintaxis es `[::download:: Ejemplo ::brand:github::](/ejemplo/)`. `ga4: none` anula el evento personalizado heredado y se conserva al guardar en el CMS; los eventos automáticos `contact` siguen activos. En Markdown se escribe `{ga4:none}`. Los enlaces
de contacto tipados y los formularios enviados correctamente conservan
además `contact`; el nombre coincidente se envía una sola vez. En un enlace
genérico, el string sólo solicita el evento personalizado. Markdown usa
`[Descargar](url "Título {ga4:descargar_catalogo sublock}")`. No escribas
identificadores personales en nombres o etiquetas. Los eventos respetan la
infraestructura y consentimiento GA4 existentes; configurar eventos clave y
definiciones personalizadas en GA4 corresponde a cada proyecto.

El CMS usa `duplicate_if_empty` por defecto en medios y ofrece esa opción
en campos personalizados. Los grupos Google, locale, CMS, comportamiento e
imágenes de `data/config.yml` son sólo visuales: los campos se guardan planos.

## Imágenes responsive

`imgs_webp: true` selecciona WebP; por defecto se conserva AVIF.
`imgs_quality` (1–100, por defecto60) controla ambos codificadores, aunque un
mismo número no garantiza idéntica calidad perceptual entre formatos.
`imgs_dpr` (positivo, por defecto2) limita la generación según el ancho de
presentación estimable; nunca se amplía el original. `img_sizes` se retira.

La escala compartida parte de150 px y crece ×1,5, más el techo necesario por
uso. El cálculo conserva containers y productos recursivos de columnas;
el fallback interpola entre extremos y descuenta el margen exterior conocido.
Los gaps y paddings arbitrarios de contenido anidado siguen siendo una
estimación conservadora en navegadores sin auto-sizes. Las imágenes lazy
normales usan `sizes="auto, <fallback>"`; las eager usan el fallback explícito.
Sólo la primera imagen eager elegible recibe prioridad alta.

Las imágenes con ratio o disco recortado usan también el fallback explícito,
para evitar que auto-sizes subestime su escala interna.

Los fondos `cover` no usan auto-sizes: estiman la ampliación como el máximo
entre ancho del wrapper y una altura de viewport por la proporción original.
En cajas con `rate` se incluye además la ampliación exigida por su altura
mínima (`ancho / rate`), incluidos los valores implícitos de tarjetas y cajas
vacías. Esto evita subestimar cajas muy altas; no trata el mínimo como una
altura máxima ni reduce la estimación de contenido desconocido.
Para altura de contenido desconocida se conserva el techo original en la
escala. Una sección excepcionalmente más alta que el viewport puede necesitar
el original: ninguna heurística estática conoce todos los contenidos. No hay
JS que cambie tamaños tras iniciar la descarga. Tampoco se introducen recortes
automáticos que puedan eliminar contenido; los ratios expresamente pedidos
por el autor mantienen su recorte anterior.

AVIF se procesa con concurrencia acotada y caché por contenido/dimensiones/
calidad/versión del codificador en `resources/_gen/sansoul-avif`; los resultados
se guardan en caché mediante archivo temporal y renombrado. Las URLs derivadas
distinguen contenido original y calidad, evitando colisiones de basename y
cachés antiguas tras sustituir una imagen. WebP conserva
la caché nativa de Hugo, ahora con calidad explícita.


### Campos personalizados y etiquetas de formularios

En `data/customs.yml`, los hijos de un objeto/lista se declaran con `fields`,
no con `sub`. La migración 11.0.0 conserva las claves de contenido y sólo renombra
la definición del esquema. La clave `widget` sigue siendo la de Sveltia; el partial
interno del motor ahora se llama `cms/field`. Los valores explícitos de i18n y los
defaults false/0 se conservan al compilar campos personalizados. Los medios
individuales usan `duplicate_if_empty` por defecto; los campos de medios con
`multiple: true` usan `i18n: true`, porque Sveltia no admite aquella estrategia
para arrays. Una configuración i18n explícita se conserva.

`form.labels` en estilos y por formulario admiten `in`, `out` y
`both`. Con `both`, una etiqueta HTML asociada empieza dentro del campo vacío,
sube al enfocar o tener valor y vuelve al interior al vaciarlo y perder foco.
No se necesita JavaScript para sincronizarla: responde también a valores nativos
y autofill. Selectores y fechas conservan sus controles; rangos, archivos, grupos
y mapas mantienen su presentación específica. Se respeta Reducir movimiento.

En cajas con `side: left/right`, sizes calcula viewport completo bajo el umbral
xl y medio viewport por encima; `side: center` usa el viewport completo. Se ignora
el gap en la estimación de forma conservadora, y se mantienen el límite del
original y el tratamiento cover. La alternancia de `box.sides` se resuelve antes
del cálculo. Se propaga a imágenes, hover, vídeos con poster y fondos. Las reglas
side permiten explícitamente que el contenedor de medios supere el ancho de la
caja; esto no genera derivados mayores que el archivo original.

La [evaluación del modelo de autoría](docs/authoring-model-evaluation-2026-10-21.md)
explica las propuestas de globals por archivos, catálogo de singles y templates.
Son propuestas para revisión, no funcionalidades activas.


### Indicadores de slider

`pips` admite `line`, `dot`, `pill` y `hide`. Con `pill`, el punto activo se
alarga horizontalmente junto con su botón, desplazando suavemente a los
indicadores vecinos mientras el anterior se contrae. Hereda las esquinas
redondeadas o los chaflanes del diseño. La transición se desactiva al solicitar
«Reducir movimiento».
`time` se expresa en segundos; `0` desactiva el avance automático.


### Valores hermanos con set

Una cadena puede interpolar valores escalares de su mismo objeto:

```yml
boxes:
- custom: contacto
  url: '#{{ set custom }}'
  title: Ir al contacto
```

El caso típico son tarjetas que abren cada una su modal, con una sola lista en
el contenido. Cada elemento lleva su `id`, nunca una `url` que lo repita:

```yml
# content/single/proyectos.es.md
projects:
- id: proyecto-1
  title: Proyecto 1
  md: Texto largo del modal
  img: /u/proyecto-1.jpg
```

```yml
# data/section/projects.yml
boxes:
- box:
    url: '#{{ set hash }}'  # cada tarjeta abre su modal
  get:
  - from: projects
    to: boxes
  remap:
  - from: boxes.*.md        # la tarjeta no muestra el texto largo
  - from: boxes.*.id
    to: boxes.*.hash        # se conserva para `set` sin dar ese id a la tarjeta
get:
- from: projects            # los mismos elementos, completos, como modales
  to: modals
```

`set` también lee los valores que llegan con `get`, renombrados con `remap` o
definidos en `box:`. El `remap` del `id` evita que tarjeta y modal compartan el
mismo identificador. En `data/customs.yml` el grupo declara `id`, `title`, `md`
e `img`, sin `url`.

`set` resuelve después de obtener y remapear los valores y de fusionar defaults
con el elemento concreto. No busca en padres ni evalúa código Hugo. Conserva
`0` y `false` al convertirlos en texto; una clave ausente, una referencia a un
objeto/lista o un ciclo produce un error de build con contexto. Los objetos
anidados tienen su propio ámbito de hermanos. La preview estructural requiere
Hugo para recalcular estos valores; la vista alojada no promete resolverlos.


### Defaults de acciones circulares, horarios y hojas

`dot` configura los elementos de `dots`, con los mismos defaults de enlace que
`link` (iconos, URL, etiqueta, botón, consentimiento analítico, columnas/fit) y
`align_x`, `mt`, `mt_vl`. Admite listas antiguas de URLs o mapas de cada elemento;
los valores concretos tienen prioridad. Por defecto los iconos se agrupan al
centro, manteniendo el tamaño del botón de icono incluso con columnas explícitas.

`when` contiene `align_x`, `mt` y `mt_vl`; `whens` contiene los horarios (`days`,
`hours`, `full`). Su reparto predeterminado sigue siendo `grow`. La información
estructurada de organización `org.when` conserva su contrato independiente.

`gss` carga la hoja al aproximarse a la ventana. Si falla la red, vuelve a
intentarlo cuando se aleja y vuelve a entrar en esa zona; una carga completada
se reutiliza en la misma página.

`gss` contiene `id` (archivo publicado), `sheet` (pestaña, incluido cero), `mt`
y `mt_vl`. Sin `id` no se solicita una hoja remota; con él conserva la carga
lazy existente. Véase la migración 13 antes de actualizar consumidores anteriores.

La interpolación `set` limita cada resultado intermedio a 64 KiB y acumula hasta
1 MiB de trabajo de sustitución por objeto efectivo. Comprueba el tamaño antes
de reemplazar tokens repetidos para impedir expansiones multiplicativas.


## Calendario opcional y carruseles continuos

En un bloque `list`, `view: calendar` presenta páginas de base `event` o
`article` por fecha. En un contenedor amplio muestra la cuadrícula mensual y en
uno pequeño un mes compacto con días marcados. El selector de vista permite
mes, año y agenda. El año reúne sus doce meses; los días con eventos usan
mini botones con el estilo y los chaflanes compartidos, y un contador cuando
coinciden varios. Pasar el ratón, enfocar o pulsar un día abre un panel con
todos sus eventos, enlaces y fechas completas. Al retirar el ratón se cierra,
salvo mientras el foco esté dentro o se haya fijado por clic/toque. El panel
permite mover el ratón desde el día hasta sus enlaces. Escape o el botón × lo cierran y
devuelven el foco al día. Los controles recorren los meses o años con entradas; sin
JavaScript se conservan todos los meses y sus enlaces. Los intervalos ocupan una barra continua con el estilo compartido `btn main`
(colores de texto e iconos, esquinas y estados de interacción del botón) desde su fecha
inicial hasta el día final incluido. Se dividen al cambiar de semana y los eventos solapados ocupan filas
independientes. Los días adyacentes visibles de otros meses también muestran
sus eventos; la vista agenda conserva sólo los que afectan al mes seleccionado. En la cuadrícula, los laterales
donde el evento continúa quedan rectos y se desvanecen con una máscara corta;
los extremos reales mantienen las esquinas del botón. La vista agenda muestra
las tarjetas completas, sin ese efecto. El intervalo completo permanece
visible debajo del título con el mismo formato e iconos que las etiquetas de
eventos: una fecha y horas separadas si coinciden los días, inicio/final si no.
Los títulos se muestran completos, con salto de línea; la semana crece para
acomodarlos, sin truncamiento ni puntos suspensivos. Los filtros y `max` se aplican antes de agrupar, y esta
vista no pagina. Para artículos se recomienda conservar `view: list`, la vista
predeterminada. Ejemplo copiable: `_examples/content/single/calendario.es.md`.

```yaml
list:
  type: event
  view: calendar
  max: 100
```

`box.infinite: true` (también `review.infinite`) permite seguir desplazando un
slider en ambos sentidos con sus elementos originales. Se mantiene desactivado
por defecto y sólo entra en funcionamiento cuando hay suficiente contenido
fuera de la vista. Conserva los índices lógicos de los indicadores y no clona
formularios, IDs o medios. El autoplay se pausa con foco y con Reducir
movimiento. Las flechas rápidas se procesan en orden y los gestos directos
cancelan la cola. Los elementos sólo se reciclan al terminar el desplazamiento,
nunca durante su inercia. Un gesto muy largo puede alcanzar un extremo físico
antes de soltar; al detenerse se recupera espacio para el siguiente gesto.
Se prioriza conservar la inercia nativa sin saltos ni parpadeos frente a reciclar
continuamente mientras se arrastra.

La API nativa `moveBefore` permite reordenar sin reiniciar medios incrustados.
Cuando el navegador no la ofrece, los sliders con vídeo, audio o iframes se
mantienen finitos; las tarjetas simples pueden seguir siendo continuas. También
se conserva el modo finito cuando faltan elementos. No garantiza una puntuación
PageSpeed concreta. Ejemplo: `_examples/content/single/carrusel-infinito.es.md`.


Las hojas `gss` se reconstruyen como tablas pasivas: conservan texto, spans,
enlaces HTTP(S) y formato permitido de celdas, sin insertar estilos globales,
scripts ni recursos activos del documento de Google. Las tablas anchas se
desplazan dentro de su bloque. Si una hoja dependía de imágenes o CSS externo,
revisa su presentación tras actualizar; ese contenido activo no se incrusta.


## Ancho y margen de la acción de una caja

En HTML, combina `btn btn--dot btn--sm` para un botón pequeño de icono:
su superficie visible ocupa 2em por lado y conserva las esquinas y colores del
sistema. El área pulsable reserva un mínimo de 48 × 48px en el propio layout,
sin invadir los controles vecinos.
El calendario utiliza esta variante en sus flechas y cierre de detalles.

`btn_full` se declara junto a `url` y `btn`. Vacío conserva el ancho completo
cuando la propia caja tiene fondo. `true` lo fuerza también sin fondo y `false`
conserva el ancho del contenido incluso con fondo o disposición pill.
`btn_mt` y `btn_mt_vl` controlan el margen superior en em; admiten cero y usan
la misma interpolación adaptable que los bloques. Sin `btn_mt_vl`, el margen
se conserva en todos los tamaños.

```yaml
url: /contacto/
btn: cta
btn_full: false
btn_mt: 1
btn_mt_vl: 2
```

## Elegir el envío de formularios

Desde 14.18.0, un formulario sin `action` (ni en el formulario ni en `form.action` de `data/styles.yml`) envía al
Worker del propio proyecto: guarda cada envío en su base de datos, lo muestra en el panel «Formularios» del CMS y
avisa por correo con la cuenta configurada en la página «Correo» del CMS ([forms/README.md](forms/README.md),
[mail/README.md](mail/README.md)). Sin cuenta, los envíos se guardan y sus avisos esperan en el panel. Una URL en `action`
mantiene ese proveedor. Al actualizar desde una versión anterior, `sh do update` fija el Apps Script compartido en
`form.action` (antes `inputs.action`) para no cambiar nada; borrar esa línea pasa el proyecto al Worker.

`form.ajax` vacío conserva el comportamiento del proveedor: Apps Script usa
fetch, FormSubmit lo usa sin archivos y las otras acciones navegan normalmente.
`true` fuerza fetch para una acción propia; `false` fuerza el envío nativo,
incluido FormSubmit con su URL sin `/ajax`. Se mantiene la validación compartida.
La acción debe admitir el origen del sitio (CORS) y el formato enviado: con
archivos se usa multipart; sin archivos, datos URL-encoded. Las acciones genéricas
se consideran correctas con HTTP 2xx; Apps Script conserva su validación de
recibo persistido. No se intenta interpretar una página HTML como un recibo JSON.

```yaml
form:
  action: https://receiver.example/contact
  ajax: true
```

### Añadir cada envío a una hoja de Google (`form.sheet`)

Desde 14.49.0, un formulario del Worker puede añadir además cada envío como fila de una pestaña existente de Google
Sheets, sin Apps Script. Se configura en el propio formulario y las columnas se buscan por su cabecera (el nombre de
cada campo, más `_submission_id` y, si existen, `Timestamp`, `URL` y `CC`); las demás columnas y sus fórmulas no se
tocan. La cuenta de `sheet.account` debe estar en `FORMS_GMAIL_CREDENTIALS` con acceso a la hoja. Detalle, permisos y
límites en [forms/README.md](forms/README.md#exportar-a-una-hoja-de-google-sheets-sheet-14490).

```yaml
form:
  sheet:
    id: <ID de la hoja>
    tab: Socios
    account: <referencia de la cuenta>
    files: public   # opcional: comparte los archivos y escribe enlaces lh3 públicos
```

## Publicar imágenes externas desde el propio dominio

`data/config.yml` admite `imgs_remote: true`. Durante la compilación, las imágenes
HTTP(S) del sistema de medios —también fondos y pósteres— se descargan con la
caché de recursos de Hugo. Los formatos raster que Hugo puede procesar usan la
misma calidad, recorte y fuentes responsive que los locales; los originales y
sus derivados se publican bajo `/u/remote/`. El contenido forma parte del nombre
para que un cambio de imagen no reutilice la URL anterior. Los SVG se publican
como archivos de imagen, sin insertar su contenido remoto como HTML ni sprites.
Esto no descarga archivos de vídeo ni URLs de integraciones personalizadas que
no pasen por el sistema de medios.

La opción está desactivada por defecto. Si la descarga falla o el formato no es
compatible, el build avisa y conserva la URL remota: ese recurso concreto seguirá
siendo externo. La primera compilación necesita acceso al origen y el volumen de
trabajo de imágenes aumenta según los recursos utilizados; las siguientes
compilaciones pueden reutilizar la caché. No requiere un proxy en producción.

### CMS y Actions: guardar no equivale a privado

`data/config.yml` admite `cms_repo: organization/site`; ausente mantiene
owner/domain. No cambia el dominio, URLs ni sitio público. El campo CMS es
opcional. Se conserva `backend.skip_ci: true`: guardar sin publicar usa
[skip ci] y no debe iniciar push builds. Un commit de publicación sin marcador
puede iniciar el push workflow; no asumir que todo botón Publicar crea un commit. Un commit guardado sigue en Git y puede salir en un build posterior:
esto no es privacidad ni un branch de borrador aislado. Sveltia delete/deleteMedia
no omite despliegues por seguridad de retención.
# Dirección estructurada y mapa

En cada objeto `address`, `has_map: false` evita que SanSoul derive un `hasMap` de la dirección postal o de `geo`. La dirección y las coordenadas siguen en JSON-LD. Si `url` está presente, se conserva como `hasMap` explícito. El campo también aparece en el CMS como «Mapa estructurado automático» / “Automatic structured map”.
