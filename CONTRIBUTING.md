# Cómo colaborar con Mapache 🦝

¡Gracias por querer ayudar! Aquí cualquier aporte cuenta, aunque sea de una línea.

## La forma más fácil: enséñale algo al mapache

Todo lo que Mapache "sabe" está en [`js/knowledge.js`](js/knowledge.js). Cada texto va en español e inglés:

```js
// Una carpeta típica
hooks: ["Hooks de React: lógica reutilizable entre componentes.", "React hooks: logic shared between components."],

// Una librería: [emoji, español, english]
zustand: ["🐻", "Zustand: estado global sencillo.", "Zustand: simple global state."],
```

¿Has explorado un repo y Mapache no reconocía algo? Añádelo y abre un PR. 🙌

## Otras formas de ayudar

- 🐛 **Avisar de un fallo:** abre un issue con el repo que estabas explorando.
- 💡 **Proponer una idea:** abre un issue de tipo "Idea".
- 🌍 **Traducir:** los textos de la interfaz están en [`js/i18n.js`](js/i18n.js).
- ⭐ **Compartirlo:** una estrella o un post ayudan muchísimo.

## Trabajar en local

```bash
python3 -m http.server 8000   # abre http://localhost:8000
npm test                      # pruebas (Node 18+)
```

No hay que compilar nada. Reglas sencillas:

- Lógica pura en `js/core.js` (con su prueba en `tests/`), interfaz en `js/app.js`.
- Nada de dependencias nuevas sin hablarlo antes: queremos que siga siendo ligero.
- Los textos nuevos, en los dos idiomas.
- Sé amable en issues y PRs (ver el [código de conducta](CODE_OF_CONDUCT.md)).

---

**English:** contributions are very welcome! The easiest one is teaching Mapache new folders, files, libraries or scripts in
`js/knowledge.js` (each entry has a Spanish and an English text). Run it locally with `python3 -m http.server` and test with `npm test`.
