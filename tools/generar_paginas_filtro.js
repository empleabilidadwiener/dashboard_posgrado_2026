#!/usr/bin/env node
// Genera una página con filtro fijo (y enlace propio) por cada facultad y carrera
// (en posgrado: por cada tipo de programa y programa).
//
// Uso, desde la carpeta del dashboard:   node tools/generar_paginas_filtro.js
//
// Volver a ejecutarlo si cambia index.html o aparecen carreras/programas nuevos en los datos.
// No modifica ningún archivo del dashboard: solo escribe las carpetas generadas y enlaces.html.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.resolve(__dirname, '..');
const MARCA = '<!-- Generado por tools/generar_paginas_filtro.js: no editar a mano -->';
const ruta = relativa => path.join(RAIZ, relativa);
const XLSX = require(ruta('js/vendor/xlsx.full.min.js'));

const leer = relativa => fs.readFileSync(ruta(relativa));
const esPosgrado = fs.existsSync(ruta('js/config.js'));

// Se reutiliza el dataLoader del dashboard para que nombres y facultades coincidan exactamente.
function cargarDataLoader() {
  const contexto = {
    window: {},
    XLSX,
    console,
    fetch: async url => {
      const buffer = leer(url.split('?')[0]);
      return {
        ok: true,
        json: async () => JSON.parse(buffer.toString('utf-8')),
        arrayBuffer: async () => new Uint8Array(buffer).buffer
      };
    }
  };
  vm.createContext(contexto);
  if (esPosgrado) {
    vm.runInContext(leer('js/config.js').toString(), contexto);
    contexto.POSGRADO_CONFIG = contexto.window.POSGRADO_CONFIG;
  }
  vm.runInContext(leer('js/dataLoader.js').toString(), contexto);
  return contexto.window;
}

function leerCsv(relativa) {
  const libro = XLSX.read(new Uint8Array(leer(relativa)), { type: 'array', raw: true, FS: ';' });
  return XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]]);
}

// Devuelve [{ carpeta, titulo, grupos: [{ nombre, valores, hijos: [{ nombre, valores }] }] }]
async function obtenerFiltros() {
  const { DataLoader, toTitleCase } = cargarDataLoader();

  if (esPosgrado) {
    await DataLoader.load();
    const columnaTipo = DataLoader.getFilterColumn('tipoPrograma');
    const columnaPrograma = DataLoader.getFilterColumn('programa');
    const tiposDe = programa => new Set(DataLoader.rows
      .filter(f => String(f[columnaPrograma]).trim() === programa)
      .map(f => String(f[columnaTipo]).trim()));

    return {
      carpetas: ['tipo', 'programa'],
      grupos: DataLoader.getOptions('tipoPrograma').map(tipo => ({
        nombre: tipo,
        valores: { tipoPrograma: tipo },
        hijos: DataLoader.getOptions('programa')
          .filter(programa => tiposDe(programa).has(tipo))
          .map(programa => ({
            nombre: programa,
            // Si el programa existe en varios tipos, la página no fija el tipo.
            valores: tiposDe(programa).size === 1 ? { tipoPrograma: tipo, programa } : { programa }
          }))
      }))
    };
  }

  const archivo = fs.existsSync(ruta('data/encuesta_alumnos.csv'))
    ? 'data/encuesta_alumnos.csv'
    : 'data/respuestas_encuestas_2026.csv';
  DataLoader.encuestas = DataLoader.sanitizeNullBytes(leerCsv(archivo));
  const carreras = DataLoader.getCarreras().filter(Boolean);

  return {
    carpetas: ['facultad', 'carrera'],
    grupos: DataLoader.getFacultades().map(facultad => ({
      nombre: facultad,
      valores: { facultad },
      hijos: carreras
        .filter(carrera => DataLoader.getFacultadForCarrera(carrera) === facultad)
        .map(carrera => ({ nombre: toTitleCase(carrera), valores: { facultad, carrera } }))
    })).filter(grupo => grupo.hijos.length)
  };
}

const slug = texto => texto
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

const escapar = texto => String(texto)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function construirPagina(plantilla, nombre, valores) {
  const json = JSON.stringify(valores).replace(/</g, '\\u003c');
  const pagina = plantilla
    .replace(/<meta charset="UTF-8">/i, m => `${m}\n  ${MARCA}\n  <base href="../../">`)
    .replace(/<title>(.*?)<\/title>/, (_, titulo) => `<title>${escapar(nombre)} · ${titulo}</title>`)
    .replace(/<\/body>/, () =>
      `  <script>window.FILTRO_FIJO = ${json};</script>\n` +
      `  <script type="module" src="js/filtro-fijo.js"></script>\n</body>`);

  for (const requerido of ['<base href', 'window.FILTRO_FIJO', MARCA]) {
    if (!pagina.includes(requerido)) throw new Error(`index.html no tiene la estructura esperada (${requerido})`);
  }
  return pagina;
}

// Borra únicamente lo que este script generó antes.
function limpiar(carpeta) {
  if (!fs.existsSync(ruta(carpeta))) return;
  for (const nombre of fs.readdirSync(ruta(carpeta))) {
    const indice = ruta(`${carpeta}/${nombre}/index.html`);
    if (fs.existsSync(indice) && fs.readFileSync(indice, 'utf-8').includes(MARCA)) {
      fs.rmSync(indice);
      if (!fs.readdirSync(path.dirname(indice)).length) fs.rmdirSync(path.dirname(indice));
    }
  }
}

(async () => {
  const plantilla = leer('index.html').toString();
  const titulo = (plantilla.match(/<title>(.*?)<\/title>/) || [])[1] || 'Dashboard';
  const { carpetas: [carpetaGrupo, carpetaHijo], grupos } = await obtenerFiltros();
  const usados = new Set();
  let total = 0;

  [carpetaGrupo, carpetaHijo].forEach(limpiar);

  const crear = (carpeta, { nombre, valores }) => {
    let destino = `${carpeta}/${slug(nombre)}`;
    for (let n = 2; usados.has(destino); n++) destino = `${carpeta}/${slug(nombre)}-${n}`;
    usados.add(destino);
    fs.mkdirSync(ruta(destino), { recursive: true });
    fs.writeFileSync(ruta(`${destino}/index.html`), construirPagina(plantilla, nombre, valores));
    total++;
    return `<a href="${destino}/">${escapar(nombre)}</a>`;
  };

  const secciones = grupos.map(grupo =>
    `<h2>${crear(carpetaGrupo, grupo)}</h2>\n<ul>\n` +
    grupo.hijos.map(hijo => `  <li>${crear(carpetaHijo, hijo)}</li>`).join('\n') +
    '\n</ul>');

  fs.writeFileSync(ruta('enlaces.html'), `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  ${MARCA}
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Enlaces · ${titulo}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 640px; margin: 32px auto; padding: 0 16px; line-height: 1.7; }
    h1 { font-size: 22px; } h2 { font-size: 17px; margin: 24px 0 4px; }
  </style>
</head>
<body>
<h1>${titulo}: enlaces por filtro</h1>
<p><a href="./">Dashboard completo (sin filtro)</a></p>
${secciones.join('\n')}
</body>
</html>
`);

  console.log(`${total} páginas generadas (${grupos.length} en ${carpetaGrupo}/, ${total - grupos.length} en ${carpetaHijo}/) + enlaces.html`);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
