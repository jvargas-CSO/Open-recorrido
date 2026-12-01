(function () {
  'use strict';

  var CONFIG = window.APP_CONFIG;
  var TRAFICO = window.TRAFICO_PILOTO || {};

  var state = {
    seleccionAdmin: {},      // id_open -> sitio (mientras el ejecutivo arma el recorrido)
    recorridoId: null,
    sitios: [],              // sitios del recorrido activo
    respuestas: {},          // id_open -> {like, notas}
    autor: null,
    map: null,
    markers: {},             // id_open -> leaflet marker
    fichaActivaId: null
  };

  // ===================== API =====================

  function apiGet(action, params) {
    var url = CONFIG.APPS_SCRIPT_URL + '?action=' + encodeURIComponent(action);
    Object.keys(params || {}).forEach(function (k) {
      url += '&' + k + '=' + encodeURIComponent(params[k]);
    });
    return fetch(url).then(function (r) { return r.json(); }).then(unwrap);
  }

  function apiPost(action, payload) {
    return fetch(CONFIG.APPS_SCRIPT_URL, {
      method: 'POST',
      body: JSON.stringify({ action: action, payload: payload })
    }).then(function (r) { return r.json(); }).then(unwrap);
  }

  function unwrap(res) {
    if (!res.ok) throw new Error(res.error || 'Error desconocido.');
    return res.data;
  }

  // ===================== Util =====================

  function showView(id) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.getElementById(id).classList.add('active');
  }

  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  // ===================== ADMIN: seleccion de sitios =====================

  function initAdmin() {
    var btnBuscar = document.getElementById('btn-buscar');
    btnBuscar.addEventListener('click', buscarSitios);
    document.getElementById('q-texto').addEventListener('keyup', function (e) {
      if (e.key === 'Enter') buscarSitios();
    });
    document.getElementById('btn-crear-recorrido').addEventListener('click', crearRecorridoAdmin);
    document.getElementById('btn-masivo').addEventListener('click', cargaMasiva);
    renderSeleccionChips();
  }

  function cargaMasiva() {
    var items = document.getElementById('q-masivo').value.split(/[\s,;]+/).filter(Boolean);
    var out = document.getElementById('masivo-resultado');
    var btn = document.getElementById('btn-masivo');
    if (!items.length) { toast('Pega al menos un ID o link.'); return; }
    btn.disabled = true;
    out.textContent = 'Buscando ' + items.length + ' sitios…';
    apiPost('buscarPorIds', { items: items }).then(function (res) {
      var nuevos = 0;
      res.encontrados.forEach(function (s) {
        if (!state.seleccionAdmin[s['ID OPEN']]) nuevos++;
        state.seleccionAdmin[s['ID OPEN']] = s;
      });
      renderSeleccionChips();
      out.innerHTML = '';
      var ok = document.createElement('div');
      ok.textContent = '✅ ' + nuevos + ' sitios agregados' +
        (res.encontrados.length > nuevos ? ' (' + (res.encontrados.length - nuevos) + ' ya estaban)' : '') + '.';
      out.appendChild(ok);
      if (res.noEncontrados.length) {
        var no = document.createElement('div');
        no.style.color = 'var(--pink-dark)';
        no.textContent = '⚠️ No encontrados: ' + res.noEncontrados.join(', ');
        out.appendChild(no);
        document.getElementById('q-masivo').value = res.noEncontrados.join('\n');
      } else {
        document.getElementById('q-masivo').value = '';
      }
    }).catch(function (err) {
      out.textContent = 'Error: ' + err.message;
    }).then(function () { btn.disabled = false; });
  }

  function buscarSitios() {
    var query = document.getElementById('q-texto').value.trim();
    var lista = document.getElementById('resultados-lista');
    lista.innerHTML = '<div class="sitio-row">Buscando…</div>';
    apiGet('buscarSitios', { query: query }).then(function (sitios) {
      if (!sitios.length) {
        lista.innerHTML = '<div class="sitio-row">Sin resultados. Prueba otra ciudad o palabra clave.</div>';
        return;
      }
      lista.innerHTML = '';
      sitios.forEach(function (s) {
        var id = s['ID OPEN'];
        var row = document.createElement('label');
        row.className = 'sitio-row';
        var checked = state.seleccionAdmin[id] ? 'checked' : '';
        row.innerHTML =
          '<input type="checkbox" data-id="' + id + '" ' + checked + '>' +
          '<span><span class="id">' + id + '</span><br>' +
          '<span class="detalle">' + [s['Medio'], s['Soporte'], s['Vista'], s['Ciudad o Localidad']].filter(Boolean).join(' · ') + '</span></span>';
        row.querySelector('input').addEventListener('change', function (e) {
          if (e.target.checked) state.seleccionAdmin[id] = s;
          else delete state.seleccionAdmin[id];
          renderSeleccionChips();
        });
        lista.appendChild(row);
      });
    }).catch(function (err) { lista.innerHTML = '<div class="sitio-row">Error: ' + err.message + '</div>'; });
  }

  function renderSeleccionChips() {
    var ids = Object.keys(state.seleccionAdmin);
    document.getElementById('contador-seleccion').textContent = ids.length;
    document.getElementById('btn-crear-recorrido').disabled = ids.length === 0;

    var cont = document.getElementById('seleccionados-lista');
    if (!ids.length) {
      cont.innerHTML = '<div class="sitio-row">Todavía no seleccionas ningún sitio.</div>';
      return;
    }
    cont.innerHTML = ids.map(function (id) {
      var s = state.seleccionAdmin[id];
      return '<div class="sitio-row">' +
        '<button type="button" class="btn-quitar" data-id="' + id + '" title="Quitar">✕</button>' +
        '<span><span class="id">' + id + '</span><br>' +
        '<span class="detalle">' + [s['Medio'], s['Soporte'], s['Vista'], s['Ciudad o Localidad']].filter(Boolean).join(' · ') + '</span></span>' +
        '</div>';
    }).join('');
    cont.querySelectorAll('.btn-quitar').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        delete state.seleccionAdmin[id];
        renderSeleccionChips();
        // Si ese sitio sigue visible en los resultados de busqueda, desmarca su checkbox.
        var checkbox = document.querySelector('#resultados-lista input[data-id="' + CSS.escape(id) + '"]');
        if (checkbox) checkbox.checked = false;
      });
    });
  }

  function crearRecorridoAdmin() {
    var nombreCliente = document.getElementById('f-cliente').value.trim();
    var ejecutivo = document.getElementById('f-ejecutivo').value.trim();
    var pin = document.getElementById('f-pin').value.trim();
    var ids = Object.keys(state.seleccionAdmin);

    if (!nombreCliente) { toast('Falta el nombre del cliente.'); return; }
    if (!ids.length) { toast('Selecciona al menos un sitio.'); return; }

    apiPost('crearRecorrido', {
      nombre_cliente: nombreCliente,
      ejecutivo: ejecutivo,
      ids_seleccionados: ids,
      pin: pin
    }).then(function (data) {
      var url = location.origin + location.pathname + '?recorrido=' + data.recorrido_id;
      var box = document.getElementById('link-generado');
      box.innerHTML = '<strong>Recorrido creado.</strong><br>Comparte este link (ejecutivo y cliente, cada uno en su celular):<br>' +
        '<div class="link-box">' + url + '</div>' +
        '<button class="btn-secondary" id="btn-copiar" style="margin-top:8px;">Copiar link</button> ' +
        '<button class="btn-secondary" id="btn-abrir" style="margin-top:8px;">Abrir ahora</button>';
      document.getElementById('btn-copiar').addEventListener('click', function () {
        navigator.clipboard.writeText(url);
        toast('Link copiado.');
      });
      document.getElementById('btn-abrir').addEventListener('click', function () {
        location.href = url;
      });
    }).catch(function (err) { toast('Error: ' + err.message); });
  }

  // ===================== RECORRIDO: mapa + swipe =====================

  // Esri sirve estos tiles sin API key (OSM y CartoDB ya bloquean este uso).
  var TILES = {
    mapa: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
    ],
    satelite: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
    ]
  };
  var SVG_CORAZON = '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.6-4.6-9.5-9.3C1 7.6 3.3 4 6.8 4c2 0 3.5 1.1 5.2 3.1C13.7 5.1 15.2 4 17.2 4c3.5 0 5.8 3.6 4.3 7.2-1.9 4.7-9.5 9.3-9.5 9.3z"/></svg>';
  var SVG_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var SVG_UBICACION = '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
  var ETIQUETA_ESTADO = { like: 'Me gusta', duda: 'Lo pienso', dislike: 'No', '': 'Pendiente' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function medioDe(s) { return [s['Medio'], s['Soporte'], s['Vista']].filter(Boolean).join(' · '); }
  function direccionDe(s) {
    return [s['Domicilio'] || s['Referencia'], s['Ciudad o Localidad']].filter(Boolean).join(', ')
      .replace(/\s*,(\s*,)+/g, ',').replace(/\s+/g, ' ').trim();
  }
  function fechaLegible(v) {
    if (!v || !/^\d{4}-\d{2}-\d{2}T/.test(String(v))) return v;
    return new Date(v).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function indexDe(idOpen) {
    for (var i = 0; i < state.sitios.length; i++) if (state.sitios[i]['ID OPEN'] === idOpen) return i;
    return -1;
  }

  function initRecorrido(recorridoId) {
    state.recorridoId = recorridoId;
    showView('view-recorrido');
    pedirAutor();

    apiGet('getRecorrido', { recorrido_id: recorridoId }).then(function (data) {
      state.sitios = data.sitios;
      state.nombreCliente = data.nombre_cliente;
      (data.respuestas || []).forEach(function (r) {
        state.respuestas[r.id_open] = { like: r.like, notas: r.notas };
      });
      document.getElementById('nombre-cliente-top').textContent = data.nombre_cliente;
      document.title = 'Recorrido · ' + data.nombre_cliente;
      renderMapa();
      renderPerfil();
      actualizarProgreso();
      document.getElementById('rec-cargando').classList.add('oculto');
    }).catch(function (err) {
      var c = document.getElementById('rec-cargando');
      c.classList.add('error');
      c.textContent = 'No se pudo cargar el recorrido. ' + err.message;
    });

    document.getElementById('btn-finalizar').addEventListener('click', finalizarRecorrido);
    document.getElementById('btn-cerrar-ficha').addEventListener('click', cerrarFicha);
    document.getElementById('ficha-overlay').addEventListener('click', function (e) {
      if (e.target.id === 'ficha-overlay') cerrarFicha();
    });
    document.addEventListener('keyup', function (e) {
      if (e.key !== 'Escape') return;
      if (document.getElementById('toma').classList.contains('activo')) cerrarToma();
      else cerrarFicha();
    });
    initToma();
    document.getElementById('btn-like').addEventListener('click', function () { marcarLike(true, this); });
    document.getElementById('btn-dislike').addEventListener('click', function () { marcarLike(false, this); });
    document.getElementById('btn-duda').addEventListener('click', function () { marcarLike('duda', this); });
    var guardarConPausa = debounce(guardarNotas, 700);
    document.getElementById('ficha-notas').addEventListener('input', function () {
      document.getElementById('notas-estado').textContent = 'Guardando…';
      guardarConPausa();
    });
    document.getElementById('btn-siguiente').addEventListener('click', siguienteParada);
    document.getElementById('btn-satelite').addEventListener('click', function () {
      ponerCapa(state.capaActual === 'mapa' ? 'satelite' : 'mapa');
    });
    document.querySelectorAll('.segmento button').forEach(function (b) {
      b.addEventListener('click', function () { setVista(b.getAttribute('data-vista')); });
    });
    document.getElementById('btn-volver-mapa').addEventListener('click', function () {
      showView('view-recorrido');
      if (state.map) setTimeout(function () { state.map.invalidateSize(); }, 50);
    });
  }

  function pedirAutor() {
    var guardado = null;
    try { guardado = localStorage.getItem('recorrido_autor'); } catch (e) {}
    if (guardado) { state.autor = guardado; return; }
    var modal = document.getElementById('modal-nombre');
    var input = document.getElementById('input-nombre');
    modal.classList.add('active');
    function listo() {
      state.autor = input.value.trim() || 'Invitado';
      try { localStorage.setItem('recorrido_autor', state.autor); } catch (e) {}
      modal.classList.remove('active');
    }
    document.getElementById('btn-nombre').addEventListener('click', listo);
    input.addEventListener('keyup', function (e) { if (e.key === 'Enter') listo(); });
  }

  // Tri-estado: true/'true' = like, false/'false' = dislike, 'duda' = "tengo que pensarlo
  // mas", ''/undefined = todavia sin calificar.
  function estadoDe(idOpen) {
    var r = state.respuestas[idOpen];
    if (!r || r.like === '' || r.like === undefined || r.like === null) return '';
    if (r.like === 'duda') return 'duda';
    return (r.like === true || r.like === 'true') ? 'like' : 'dislike';
  }

  function ponerCapa(tipo) {
    (state.capas || []).forEach(function (c) { state.map.removeLayer(c); });
    state.capas = TILES[tipo].map(function (url) {
      return L.tileLayer(url, { attribution: 'Tiles © Esri', maxZoom: 19 }).addTo(state.map);
    });
    state.capaActual = tipo;
    document.getElementById('btn-satelite').textContent = tipo === 'mapa' ? 'Satélite' : 'Mapa';
    document.getElementById('map').classList.toggle('es-satelite', tipo === 'satelite');
  }

  function contenidoPin(idOpen, i) {
    var estado = estadoDe(idOpen);
    if (estado === 'like') return SVG_CORAZON;
    if (estado === 'dislike') return SVG_X;
    if (estado === 'duda') return '?';
    return String(i + 1);
  }

  function clasePin(idOpen) {
    return 'pin ' + (estadoDe(idOpen) || 'pendiente') + (state.fichaActivaId === idOpen ? ' activo' : '');
  }

  function renderMapa() {
    state.map = L.map('map', { zoomControl: false }).setView([20.6597, -103.3496], 12);
    state.map.attributionControl.setPrefix(false);
    ponerCapa('mapa');

    var puntos = [];
    state.sitios.forEach(function (sitio, i) {
      var lat = parseFloat(sitio['Latitud']);
      var lon = parseFloat(sitio['Longitud']);
      if (!lat || !lon) return;
      var idOpen = sitio['ID OPEN'];
      var icon = L.divIcon({
        className: 'pin-wrap',
        html: '<div class="' + clasePin(idOpen) + '" id="pin-' + esc(idOpen) + '" style="animation-delay:' + (250 + i * 90) + 'ms">' +
          '<span>' + contenidoPin(idOpen, i) + '</span></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20]
      });
      var marker = L.marker([lat, lon], { icon: icon, riseOnHover: true }).addTo(state.map);
      marker.on('click', function () { abrirFicha(idOpen); });
      state.markers[idOpen] = marker;
      puntos.push([lat, lon]);
    });
    if (puntos.length > 1) {
      L.polyline(puntos, {
        color: '#d6c5a3', weight: 2.5, opacity: 0.9, dashArray: '2 9', lineCap: 'round', className: 'ruta-animada'
      }).addTo(state.map);
    }
    if (puntos.length) state.map.fitBounds(puntos, { padding: [70, 70], maxZoom: 15 });
  }

  function actualizarPin(idOpen) {
    var el = document.getElementById('pin-' + idOpen);
    if (!el) return;
    el.className = clasePin(idOpen);
    el.innerHTML = '<span>' + contenidoPin(idOpen, indexDe(idOpen)) + '</span>';
  }

  function miniMapa(lat, lon) {
    var el = document.getElementById('ficha-mini-mapa');
    el.classList.toggle('vacio', !(lat && lon));
    if (!lat || !lon) return;
    if (!state.mini) {
      state.mini = L.map(el, {
        zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
        doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, tap: false
      });
      L.tileLayer(TILES.satelite[0], { maxZoom: 19 }).addTo(state.mini);
      state.miniPin = L.marker([lat, lon], {
        interactive: false,
        icon: L.divIcon({ className: '', html: '<div class="mini-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] })
      }).addTo(state.mini);
    }
    state.mini.invalidateSize();
    state.mini.setView([lat, lon], 18, { animate: false });
    state.mini.panBy([0, 40], { animate: false });
    state.miniPin.setLatLng([lat, lon]);
  }

  function abrirFicha(idOpen) {
    var i = indexDe(idOpen);
    var sitio = state.sitios[i];
    if (!sitio) return;
    var previo = state.fichaActivaId;
    state.fichaActivaId = idOpen;
    if (previo && previo !== idOpen) actualizarPin(previo);
    actualizarPin(idOpen);

    document.getElementById('ficha-parada').textContent = 'Parada ' + (i + 1) + ' de ' + state.sitios.length;
    document.getElementById('ficha-id').textContent = idOpen;
    document.getElementById('ficha-subtitulo').textContent = medioDe(sitio);

    var stats = [];
    var trafico = TRAFICO[idOpen];
    if (trafico) {
      stats.push({ n: trafico.impactos_dia, l: 'Impactos / día', destacado: true });
      stats.push({ n: trafico.vehiculos_dia, l: 'Vehículos / día' });
    }
    var m2 = parseFloat(sitio['Total M2']);
    if (m2) stats.push({ n: m2, dec: m2 % 1 ? 1 : 0, l: 'm² de exhibición' });
    var usaMedidas = sitio['Base'] && sitio['Altura'];
    if (usaMedidas) stats.push({ txt: sitio['Base'] + ' × ' + sitio['Altura'] + ' m', l: 'Base × altura' });
    var cajaStats = document.getElementById('ficha-stats');
    cajaStats.innerHTML = stats.slice(0, 3).map(function (s) {
      var valor = s.txt != null ? esc(s.txt) : '0';
      var data = s.txt != null ? '' : ' data-n="' + s.n + '" data-dec="' + (s.dec || 0) + '"';
      return '<div class="stat' + (s.destacado ? ' destacado' : '') + '"><b' + data + '>' + valor + '</b><span>' + s.l + '</span></div>';
    }).join('');
    contarNumeros(cajaStats);

    var dir = direccionDe(sitio);
    document.getElementById('ficha-domicilio').innerHTML = dir ? SVG_UBICACION + '<span>' + esc(dir) + '</span>' : '';

    var specs = [
      ['Material', sitio['Material']],
      ['# de medios', sitio['# de Medios']],
      ['Vigencia', fechaLegible(sitio['Vigencia'])]
    ];
    if (!usaMedidas) specs.push(['Base', sitio['Base']], ['Altura', sitio['Altura']]);
    document.getElementById('ficha-specs').innerHTML = specs.filter(function (p) { return p[1]; }).map(function (p) {
      return '<div class="spec"><b>' + p[0] + '</b>' + esc(p[1]) + '</div>';
    }).join('');

    var linkPdf = document.getElementById('ficha-pdf-link');
    linkPdf.hidden = !sitio['URL'];
    if (sitio['URL']) linkPdf.href = sitio['URL'];
    var lat = parseFloat(sitio['Latitud']);
    var lon = parseFloat(sitio['Longitud']);
    var linkRuta = document.getElementById('ficha-como-llegar');
    linkRuta.hidden = !(lat && lon);
    linkRuta.href = 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lon;

    var r = state.respuestas[idOpen] || {};
    document.getElementById('ficha-notas').value = r.notas || '';
    document.getElementById('notas-estado').textContent = '';
    marcarBotones(estadoDe(idOpen));
    actualizarSiguiente();

    document.getElementById('ficha-overlay').classList.add('active');
    document.getElementById('ficha-card').scrollTop = 0;
    setTimeout(function () { miniMapa(lat, lon); }, 30);
    if (lat && lon && state.map && !document.getElementById('lista-sitios').classList.contains('active')) {
      state.map.flyTo([lat, lon], Math.max(state.map.getZoom(), 15), { duration: 0.8 });
    }
  }

  function cerrarFicha() {
    var previo = state.fichaActivaId;
    document.getElementById('ficha-overlay').classList.remove('active');
    state.fichaActivaId = null;
    if (previo) actualizarPin(previo);
  }

  function contarNumeros(cont) {
    cont.querySelectorAll('[data-n]').forEach(function (el) {
      var fin = parseFloat(el.getAttribute('data-n'));
      var dec = Number(el.getAttribute('data-dec'));
      var inicio = null;
      function paso(t) {
        if (!inicio) inicio = t;
        var p = Math.min(1, (t - inicio) / 900);
        var e = 1 - Math.pow(1 - p, 3);
        el.textContent = (fin * e).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec });
        if (p < 1) requestAnimationFrame(paso);
      }
      requestAnimationFrame(paso);
    });
  }

  function marcarBotones(estado) {
    document.getElementById('btn-like').classList.toggle('sel', estado === 'like');
    document.getElementById('btn-dislike').classList.toggle('sel', estado === 'dislike');
    document.getElementById('btn-duda').classList.toggle('sel', estado === 'duda');
  }

  function celebrar(btn, valor) {
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
    if (valor !== true) return;
    var r = btn.getBoundingClientRect();
    for (var k = 0; k < 12; k++) {
      var h = document.createElement('div');
      h.className = 'corazon-vuela';
      h.innerHTML = SVG_CORAZON;
      h.style.color = ['#42E86F', '#d6c5a3', '#F274AC'][k % 3];
      h.style.left = (r.left + r.width / 2) + 'px';
      h.style.top = (r.top + r.height / 2) + 'px';
      var ang = (-90 + (Math.random() * 140 - 70)) * Math.PI / 180;
      var dist = 70 + Math.random() * 110;
      h.style.setProperty('--x', (Math.cos(ang) * dist) + 'px');
      h.style.setProperty('--y', (Math.sin(ang) * dist) + 'px');
      h.style.animationDelay = (k * 20) + 'ms';
      document.body.appendChild(h);
      setTimeout(h.remove.bind(h), 1300);
    }
  }

  function marcarLike(valor, btn) {
    var idOpen = state.fichaActivaId;
    if (!idOpen) return;
    var actual = state.respuestas[idOpen] || {};
    var nuevo = actual.like === valor ? '' : valor; // tocar otra vez quita la marca
    state.respuestas[idOpen] = { like: nuevo, notas: actual.notas || '' };

    if (nuevo !== '') celebrar(btn, nuevo);
    marcarBotones(estadoDe(idOpen));
    actualizarPin(idOpen);
    renderPerfil();
    actualizarProgreso();
    renderLista();
    actualizarSiguiente();

    apiPost('guardarRespuesta', {
      recorrido_id: state.recorridoId, id_open: idOpen, like: nuevo,
      notas: state.respuestas[idOpen].notas, autor: state.autor || 'Invitado'
    }).catch(function (err) { toast('No se guardó: ' + err.message); });
  }

  function guardarNotas() {
    var idOpen = state.fichaActivaId;
    if (!idOpen) return;
    var texto = document.getElementById('ficha-notas').value;
    var actual = state.respuestas[idOpen] || {};
    state.respuestas[idOpen] = { like: actual.like, notas: texto };
    apiPost('guardarRespuesta', {
      recorrido_id: state.recorridoId, id_open: idOpen, notas: texto, autor: state.autor || 'Invitado'
    }).then(function () {
      if (state.fichaActivaId === idOpen) document.getElementById('notas-estado').textContent = 'Guardado ✓';
    }).catch(function (err) { toast('No se guardó: ' + err.message); });
  }

  // La siguiente parada pendiente despues de la actual (dando la vuelta); si ya no hay, toca finalizar.
  function proximaPendiente() {
    var i = indexDe(state.fichaActivaId);
    for (var k = 1; k <= state.sitios.length; k++) {
      var s = state.sitios[(i + k) % state.sitios.length];
      if (s['ID OPEN'] !== state.fichaActivaId && !estadoDe(s['ID OPEN'])) return s['ID OPEN'];
    }
    return null;
  }

  function actualizarSiguiente() {
    var btn = document.getElementById('btn-siguiente');
    var prox = proximaPendiente();
    btn.innerHTML = prox ? 'Siguiente parada <span>›</span>' : 'Finalizar recorrido <span>›</span>';
    btn.classList.toggle('listo', estadoDe(state.fichaActivaId) !== '');
  }

  function siguienteParada() {
    var prox = proximaPendiente();
    if (prox) abrirFicha(prox);
    else finalizarRecorrido();
  }

  // ---------- Toma de dron ----------
  // Las fichas del Inventario son PDFs en Drive compartidos con liga; Drive genera una imagen
  // de la primera pagina. La foto del sitio ocupa la franja superior de esa plantilla de OPEN.

  var VUELO_MS = 2600;
  var ESPERA_MS = 550;

  function driveIdDe(url) {
    var m = String(url || '').match(/(?:\/d\/|[?&]id=)([-\w]{20,})/);
    return m ? m[1] : null;
  }

  function initToma() {
    document.getElementById('btn-volar').addEventListener('click', function (e) { e.stopPropagation(); volarAlSitio(); });
    document.querySelector('.ficha-hero').addEventListener('click', function (e) {
      if (!e.target.closest('.cerrar')) volarAlSitio();
    });
    document.getElementById('toma-cerrar').addEventListener('click', cerrarToma);
    document.getElementById('toma-repetir').addEventListener('click', volarAlSitio);
    document.getElementById('toma-ver-completa').addEventListener('click', function () {
      document.getElementById('toma-foto').classList.add('completa');
      document.getElementById('toma-foto').scrollTop = 0;
    });
    document.getElementById('toma-volver').addEventListener('click', function () {
      document.getElementById('toma-foto').classList.remove('completa');
    });
  }

  function volarAlSitio() {
    var i = indexDe(state.fichaActivaId);
    var sitio = state.sitios[i];
    if (!sitio) return;
    var lat = parseFloat(sitio['Latitud']);
    var lon = parseFloat(sitio['Longitud']);
    if (!lat || !lon) return;

    var toma = document.getElementById('toma');
    var token = state.tomaToken = (state.tomaToken || 0) + 1;
    var sinMovimiento = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    // La toma "sale" del recuadro de la vista aerea y se expande a pantalla completa.
    var r = document.querySelector('.ficha-hero').getBoundingClientRect();
    toma.className = '';
    toma.style.transition = 'none';
    toma.style.clipPath = 'inset(' + r.top + 'px ' + (innerWidth - r.right) + 'px ' + (innerHeight - r.bottom) + 'px ' + r.left + 'px round 26px)';
    document.getElementById('toma-foto').classList.remove('completa');
    toma.classList.add('activo');
    void toma.offsetWidth;
    toma.style.transition = '';
    toma.style.clipPath = 'inset(0px 0px 0px 0px round 0px)';

    if (!state.tomaMapa) {
      state.tomaMapa = L.map('toma-mapa', {
        zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
        doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, tap: false, maxZoom: 20
      });
      L.tileLayer(TILES.satelite[0], { maxNativeZoom: 19, maxZoom: 20 }).addTo(state.tomaMapa);
    }
    state.tomaMapa.stop();
    state.tomaMapa.invalidateSize();
    state.tomaMapa.setView([lat, lon], 14, { animate: false });

    document.getElementById('hud-coord').textContent = lat.toFixed(4) + ', ' + lon.toFixed(4);
    document.getElementById('toma-parada').textContent = 'Parada ' + (i + 1) + ' de ' + state.sitios.length;
    document.getElementById('toma-id').textContent = sitio['ID OPEN'];
    document.getElementById('toma-dir').textContent = direccionDe(sitio);

    var driveId = driveIdDe(sitio['URL']);
    var img = document.getElementById('toma-img');
    var src = driveId ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(driveId) + '&sz=w1600' : '';
    if (img.getAttribute('src') !== src) {
      img.classList.remove('cargada');
      img.onload = function () { img.classList.add('cargada'); };
      img.onerror = function () {
        if (token !== state.tomaToken) return;
        toma.classList.remove('revelado');
        toast('Esta ficha no tiene foto disponible.');
      };
      img.src = src;
      document.getElementById('toma-img-completa').src = src;
      document.getElementById('toma-foto-fondo').style.backgroundImage = src ? 'url("' + src + '")' : '';
    }

    function enTiempo(fn, ms) {
      setTimeout(function () { if (token === state.tomaToken) fn(); }, ms);
    }

    if (sinMovimiento) {
      state.tomaMapa.setView([lat, lon], 19, { animate: false });
      toma.classList.add('volando', 'fijado');
      if (src) enTiempo(function () { toma.classList.add('revelado'); }, 300);
      return;
    }

    enTiempo(function () {
      toma.classList.add('volando');
      state.tomaMapa.flyTo([lat, lon], 19, { duration: VUELO_MS / 1000, easeLinearity: 0.15 });
      animarHud(token);
    }, ESPERA_MS);
    enTiempo(function () { toma.classList.add('fijado'); }, ESPERA_MS + VUELO_MS);
    if (src) enTiempo(function () { toma.classList.add('revelado'); }, ESPERA_MS + VUELO_MS + 800);
  }

  function animarHud(token) {
    var alt = document.getElementById('hud-alt');
    var zoom = document.getElementById('hud-zoom');
    var reloj = document.getElementById('hud-tiempo');
    var inicio = null;
    function paso(t) {
      if (token !== state.tomaToken) return;
      if (!inicio) inicio = t;
      var p = Math.min(1, (t - inicio) / VUELO_MS);
      var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      alt.textContent = Math.round(1200 - 1160 * e).toLocaleString('es-MX') + ' m';
      zoom.textContent = 'x' + (1 + 31 * e).toFixed(1);
      var seg = Math.floor((t - inicio) / 1000);
      reloj.textContent = '00:' + (seg < 10 ? '0' : '') + seg;
      requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  }

  function cerrarToma() {
    state.tomaToken = (state.tomaToken || 0) + 1;
    if (state.tomaMapa) state.tomaMapa.stop();
    document.getElementById('toma').className = '';
  }

  // ---------- Perfil de gusto en vivo ----------

  function calcularPerfil() {
    var cuentas = {};
    state.sitios.forEach(function (sitio) {
      if (estadoDe(sitio['ID OPEN']) !== 'like') return;
      [sitio['Medio'], sitio['Soporte'], sitio['Vista']].forEach(function (tag) {
        if (!tag) return;
        cuentas[tag] = (cuentas[tag] || 0) + 1;
      });
    });
    return Object.keys(cuentas).sort(function (a, b) { return cuentas[b] - cuentas[a]; }).slice(0, 6);
  }

  function renderPerfil() {
    var top = calcularPerfil();
    var cont = document.getElementById('perfil-bar');
    if (!top.length) {
      cont.innerHTML = '<span class="perfil-label">Tu perfil</span><span class="perfil-vacio">Califica los sitios y aquí verás lo que más te gusta</span>';
      return;
    }
    cont.innerHTML = '<span class="perfil-label">Te gusta</span>' +
      top.map(function (t) { return '<span class="perfil-chip">' + esc(t) + '</span>'; }).join('');
  }

  var CIRCUNFERENCIA = 2 * Math.PI * 19;

  function actualizarProgreso() {
    var total = state.sitios.length;
    var vistos = state.sitios.filter(function (s) { return estadoDe(s['ID OPEN']) !== ''; }).length;
    document.getElementById('progreso-top').textContent = vistos + '/' + total;
    var p = total ? vistos / total : 0;
    document.getElementById('progreso-anillo').style.strokeDashoffset = CIRCUNFERENCIA * (1 - p);
  }

  // ---------- Lista de sitios (alterna con el mapa) ----------

  function setVista(vista) {
    var esLista = vista === 'lista';
    document.querySelectorAll('.segmento button').forEach(function (b) {
      b.classList.toggle('activo', b.getAttribute('data-vista') === vista);
    });
    document.getElementById('lista-sitios').classList.toggle('active', esLista);
    document.getElementById('map').style.display = esLista ? 'none' : '';
    document.getElementById('btn-satelite').classList.toggle('oculto', esLista);
    if (esLista) renderLista();
    else if (state.map) setTimeout(function () { state.map.invalidateSize(); }, 50);
  }

  function renderLista() {
    var cont = document.getElementById('lista-sitios');
    if (!cont.classList.contains('active')) return;
    cont.innerHTML = state.sitios.map(function (s, i) {
      var idOpen = s['ID OPEN'];
      var estado = estadoDe(idOpen);
      return '<div class="lista-item ' + estado + '" data-id="' + esc(idOpen) + '" style="animation-delay:' + (i * 40) + 'ms">' +
        '<div class="lista-num">' + contenidoPin(idOpen, i) + '</div>' +
        '<div class="lista-info"><div class="info-id">' + esc(idOpen) + '</div>' +
        '<div class="info-medio">' + esc(medioDe(s)) + '</div>' +
        '<div class="info-dir">' + esc(direccionDe(s)) + '</div></div>' +
        '<div class="lista-estado ' + estado + '">' + ETIQUETA_ESTADO[estado] + '</div>' +
        '</div>';
    }).join('');
    cont.querySelectorAll('.lista-item').forEach(function (item) {
      item.addEventListener('click', function () { abrirFicha(item.getAttribute('data-id')); });
    });
  }

  // ---------- Cierre / resumen ----------

  var GRUPOS_RESUMEN = [
    { key: 'like', titulo: 'Les gustó', icono: SVG_CORAZON, vacio: 'Ningún sitio quedó marcado con me gusta.' },
    { key: 'duda', titulo: 'Lo están pensando', icono: '?', vacio: 'Ningún sitio quedó en duda.' },
    { key: 'dislike', titulo: 'Descartados', icono: SVG_X, vacio: 'Ningún sitio quedó descartado.' }
  ];

  function finalizarRecorrido() {
    cerrarFicha();
    apiPost('finalizarRecorrido', { recorrido_id: state.recorridoId }).catch(function () {});

    document.getElementById('resumen-cliente').textContent = state.nombreCliente || '';
    document.getElementById('resumen-fecha').textContent = new Date().toLocaleDateString('es-MX', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });

    var porGrupo = { like: [], duda: [], dislike: [] };
    state.sitios.forEach(function (s) {
      var estado = estadoDe(s['ID OPEN']);
      if (porGrupo[estado]) porGrupo[estado].push(s);
    });

    document.getElementById('resumen-stats').innerHTML = GRUPOS_RESUMEN.map(function (g) {
      return '<div class="rstat ' + g.key + '"><b data-n="' + porGrupo[g.key].length + '" data-dec="0">0</b><span>' + g.titulo + '</span></div>';
    }).join('');

    var perfil = calcularPerfil();
    document.getElementById('resumen-perfil').innerHTML = perfil.length
      ? '<span class="perfil-label">Su perfil</span>' + perfil.map(function (t) { return '<span class="perfil-chip">' + esc(t) + '</span>'; }).join('')
      : '';

    document.getElementById('resumen-contenido').innerHTML = GRUPOS_RESUMEN.map(function (g) {
      var sitios = porGrupo[g.key];
      var cuerpo = sitios.length
        ? sitios.map(function (s) { return tarjetaResumen(s, g.key); }).join('')
        : '<div class="resumen-vacio">' + g.vacio + '</div>';
      return '<div class="resumen-grupo">' +
        '<div class="resumen-grupo-header ' + g.key + '"><span class="ico">' + g.icono + '</span>' + g.titulo +
        '<span class="n">' + sitios.length + '</span></div>' + cuerpo + '</div>';
    }).join('');

    showView('view-resumen');
    document.querySelector('#view-resumen .resumen-wrap').scrollTop = 0;
    contarNumeros(document.getElementById('resumen-stats'));
  }

  function tarjetaResumen(s, estado) {
    var r = state.respuestas[s['ID OPEN']] || {};
    var i = indexDe(s['ID OPEN']);
    return '<div class="resumen-sitio ' + estado + '">' +
      '<div class="lista-num">' + (i + 1) + '</div>' +
      '<div class="lista-info">' +
      '<div class="id">' + esc(s['ID OPEN']) + '</div>' +
      '<div class="medio">' + esc(medioDe(s)) + '</div>' +
      '<div class="dir">' + esc(direccionDe(s)) + '</div>' +
      (r.notas ? '<div class="notas-txt">“' + esc(r.notas) + '”</div>' : '') +
      (s['URL'] ? '<a href="' + esc(s['URL']) + '" target="_blank" rel="noopener">Ver ficha técnica ›</a>' : '') +
      '</div></div>';
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      clearTimeout(t);
      var args = arguments;
      t = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  // ===================== Arranque =====================

  function cerrarSplash() {
    var s = document.getElementById('splash');
    if (!s || s.classList.contains('salida')) return;
    s.classList.add('salida');
    try { sessionStorage.setItem('splash_visto', '1'); } catch (e) {}
    setTimeout(function () { s.remove(); }, 1100);
  }

  function initSplash() {
    if (!document.getElementById('splash')) return;
    var cont = document.getElementById('splash-particulas');
    for (var i = 0; i < 22; i++) {
      var p = document.createElement('i');
      var size = 2 + Math.random() * 4;
      p.style.width = p.style.height = size + 'px';
      p.style.left = (Math.random() * 100) + '%';
      p.style.setProperty('--dx', (Math.random() * 60 - 30) + 'px');
      p.style.animationDuration = (7 + Math.random() * 7) + 's';
      p.style.animationDelay = (1 + Math.random() * 6) + 's';
      cont.appendChild(p);
    }
    document.getElementById('splash-iniciar').addEventListener('click', cerrarSplash);
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSplash();
    document.getElementById('btn-imprimir').addEventListener('click', function () { window.print(); });

    var params = new URLSearchParams(location.search);
    var recorridoId = params.get('recorrido');
    if (recorridoId) {
      initRecorrido(recorridoId);
    } else {
      showView('view-admin');
      initAdmin();
    }
  });
})();
