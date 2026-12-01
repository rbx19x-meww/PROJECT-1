<p align="center">
  <img src="assets/logo.svg" width="72" alt="">
</p>

<h1 align="center">Mapache</h1>

<p align="center">
  <b>Por dónde empezar a leer cualquier repo de GitHub.</b><br>
  <a href="https://rbx19x-meww.github.io/mapache/">Abrir Mapache</a> ·
  <a href="https://rbx19x-meww.github.io/mapache/?repo=pallets/flask">Ver un ejemplo</a> ·
  <a href="#english">English</a>
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Mapache explorando el repo de express" width="760">
</p>

Abrir un repo con cientos de archivos por primera vez agobia. ¿Cuál es el archivo importante? ¿Cómo se arranca esto? ¿Qué hace la carpeta `internal/`?

Mapache lee el árbol de archivos y el código de un repo público y te dice:

- **Qué leer primero y en qué orden.** El README, el archivo de configuración, el punto de arranque, el archivo principal… Lo puedes recorrer como una visita guiada.
- **Cuáles son los archivos clave.** Lee el código y cuenta quién importa a quién. Los archivos de los que más depende el resto suelen ser el corazón del proyecto: en Flask salen `globals.py` y `helpers.py`; en Spring PetClinic, `Owner`, `Pet` y `Vet`; en fzf, los paquetes `util` y `tui`.
- **Cómo ponerlo en marcha** en tu ordenador, con los comandos listos para copiar.
- **Qué es cada cosa:** carpetas, archivos, librerías que usa y los scripts de `package.json`, explicados en una frase.
- Y algunos extras: un mapa de carpetas, el nivel de dificultad para alguien que empieza, si tiene tests, licencia o guía para colaborar, y cuántos *good first issues* hay abiertos.

Al abrir un archivo ves su código, sus funciones y clases, qué importa y **qué archivos lo usan**. Puedes ir saltando de uno a otro por sus imports.

<p align="center">
  <img src="assets/viewer.png" alt="Visor de archivos de Mapache" width="760">
</p>

## Sin IA, a propósito

Mapache no le pregunta nada a un modelo de lenguaje. Todo lo que enseña sale del propio repo, aplicando reglas que están a la vista en [`js/knowledge.js`](js/knowledge.js) y [`js/core.js`](js/core.js). Por eso es instantáneo, gratis y no se inventa nada. A cambio, no te va a resumir lo que hace una función: eso te toca leerlo a ti (que es justo la idea).

Lo que **no** hace, de momento:

- No funciona con repos privados.
- El grafo de imports entiende JavaScript, TypeScript, Python, Go, Rust, Java y Kotlin (en Go cuenta paquetes, no archivos). C#, C++ o PHP todavía no.
- En repos gigantes lee como mucho 250 archivos para buscar los clave.

## Formas de abrir un repo

- Pegando el enlace en [la web](https://rbx19x-meww.github.io/mapache/).
- Cambiando `github.com` por `rbx19x-meww.github.io/mapache` en la dirección de cualquier repo.
- Con el botón **Abrir en Mapache**: arrástralo desde la web a tu barra de marcadores y púlsalo cuando estés en GitHub.
- Enlazando directamente a un archivo: `?repo=pallets/flask&file=src/flask/app.py`.

Atajos: `/` para buscar, `←` `→` para avanzar por la ruta, `Esc` para cerrar.

## Privacidad

No hay servidor, cuentas, cookies ni analíticas. Tu navegador habla con la API de GitHub (2 o 3 consultas por repo) y con `raw.githubusercontent.com` para leer archivos. El idioma, los repos que has mirado y el token de GitHub (si lo pones) se guardan solo en tu navegador.

> **Cuidado con el token.** Un token de GitHub da acceso a tu cuenta. Si lo usas, créalo sin marcar ningún permiso (para leer repos públicos no hace falta ninguno), no lo pongas en ordenadores compartidos y bórralo de GitHub si crees que alguien lo ha visto.

## Ejecutarlo en local

No hay que instalar ni compilar nada:

```bash
git clone https://github.com/rbx19x-meww/mapache
cd mapache
python3 -m http.server 8000
```

Y abre http://localhost:8000. Las pruebas se lanzan con `npm test` (Node 18 o superior).

```
index.html        la página
css/style.css     estilos (claro y oscuro)
js/knowledge.js   lo que Mapache sabe de carpetas, archivos, librerías y comandos
js/core.js        la lógica: árbol, ruta de lectura, grafo de imports, nivel…
js/app.js         la interfaz
js/share.js       la imagen para compartir
js/i18n.js        textos en español e inglés
tests/            pruebas de js/core.js
```

## Colaborar

La forma más fácil de ayudar es enseñarle algo que no sepa: una carpeta típica, un archivo, una librería o un comando. Es una línea en [`js/knowledge.js`](js/knowledge.js). Más detalles en [CONTRIBUTING.md](CONTRIBUTING.md).

Cosas que estaría bien tener:

- Grafo de imports para C#, PHP y C/C++.
- Soporte para GitLab.
- Más idiomas.

Si te resulta útil, una estrella en el repo ayuda a que lo encuentre más gente.

---

<h2 id="english">English</h2>

**Mapache** (Spanish for *raccoon*, and it sounds like *map*) tells you where to start reading any public GitHub repo.
Paste a link and you get a reading order you can follow as a guided tour, the **key files** (found by reading the code and counting who imports whom, in JavaScript, TypeScript, Python, Go, Rust, Java and Kotlin),
how to get it running locally, and a plain-language explanation of every folder, file, library and npm script.
Open any file to see its functions, what it imports and **which files use it**.

No AI involved: everything comes from the repo itself, using rules you can read and extend in [`js/knowledge.js`](js/knowledge.js).
It's instant, free and doesn't make things up. The interface is available in English and Spanish.

[Try it with Flask →](https://rbx19x-meww.github.io/mapache/?repo=pallets/flask)

Licencia / License: [MIT](LICENSE).

---

Hecho por [rbx19x-meww](https://github.com/rbx19x-meww), con ayuda de IA (Claude) para escribir parte del código y los textos.
<br>Made by rbx19x-meww, with AI assistance (Claude) for parts of the code and text.
