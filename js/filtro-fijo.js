// js/filtro-fijo.js
// Solo lo cargan las páginas generadas en facultad/, carrera/, tipo/ y programa/.
// Fija el filtro definido en window.FILTRO_FIJO sin modificar el dashboard principal.
// Debe cargarse después de app.js y antes de que la app arranque (DOMContentLoaded).

const fijo = window.FILTRO_FIJO || {};
const App = window.App;

// Selectores de la barra superior y los que cada sección dibuja dentro de la página.
const SELECTORES = {
  facultad: '#filter-facultad, select[id$="-sel-facultad"]',
  carrera: '#filter-carrera, select[id$="-sel-carrera"]',
  tipoPrograma: '#filter-tipo',
  programa: '#filter-programa'
};

// Copia de los filtros en la que los valores fijos ignoran cualquier cambio.
function blindar(origen) {
  const filtros = { ...origen };
  Object.entries(fijo).forEach(([clave, valor]) => {
    Object.defineProperty(filtros, clave, {
      enumerable: true,
      configurable: true,
      get: () => valor,
      set: () => {}
    });
  });
  return filtros;
}

function sincronizarSelectores() {
  Object.entries(fijo).forEach(([clave, valor]) => {
    document.querySelectorAll(SELECTORES[clave]).forEach(select => {
      // Si las opciones aún no se han cargado, se reintenta en el siguiente cambio.
      if (![...select.options].some(o => o.value === valor)) return;
      select.value = valor;
      select.disabled = true;
    });
  });

  // En una página de facultad, el selector de carrera solo ofrece las carreras de esa facultad.
  if (fijo.facultad && !fijo.carrera) {
    document.querySelectorAll(SELECTORES.carrera).forEach(select => {
      [...select.options].forEach(opcion => {
        if (opcion.value !== 'Todas' && window.DataLoader.getFacultadForCarrera(opcion.value) !== fijo.facultad) {
          opcion.remove();
        }
      });
    });
  }
}

let filtros = blindar(App.filters);
Object.defineProperty(App, 'filters', {
  enumerable: true,
  configurable: true,
  get: () => filtros,
  set: nuevos => { filtros = blindar(nuevos); }
});

new MutationObserver(sincronizarSelectores).observe(document.body, { childList: true, subtree: true });
