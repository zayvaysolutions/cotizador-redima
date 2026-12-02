/* =========================================================
   Cotizador Redima - app.js (reescritura limpia)
   Requiere: data.min.js cargado antes (window.examenesDB
   y window.recomendacionesData) y comprobante.js (opcional,
   window.GeneradorComprobante).
   ========================================================= */
(function () {
  "use strict";

  // ---------- Estado ----------
  const state = {
    todosExamenes: [],
    categoriaActual: "todas",
    examenesSeleccionados: [],
    sugerenciasActuales: [],
    indiceSugerenciaSeleccionada: -1
  };

  // ---------- Utilidades ----------
  const normalizar = (s) =>
    (s == null ? "" : String(s))
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const money = (n) => "$ " + Number(n || 0).toFixed(2);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escaparHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------- Init ----------
  document.addEventListener("DOMContentLoaded", init);

  function init() {
    configurarModalPrivacidad();
    configurarFecha();

    if (!window.examenesDB || !Array.isArray(window.examenesDB)) {
      mostrarErrorDatos();
      return;
    }

    state.todosExamenes = [];
    window.examenesDB.forEach((cat) => {
      (cat.examenes || []).forEach((ex) => {
        state.todosExamenes.push({
          nombre: ex.nombre,
          precio: Number(ex.precio) || 0,
          categoria: cat.categoria,
          sinonimos: Array.isArray(ex.sinonimos) ? ex.sinonimos : []
        });
      });
    });

    // Fusionar sinónimos externos (js/sinonimos.js) si existen
    if (window.sinonimosPorExamen) {
      state.todosExamenes.forEach((ex) => {
        const extra = window.sinonimosPorExamen[ex.nombre];
        if (Array.isArray(extra)) {
          const set = new Set([...ex.sinonimos, ...extra].map(s => s));
          ex.sinonimos = Array.from(set);
        }
      });
    }

    generarCategorias();
    generarExamenes("todas");
    cargarRecomendaciones();
    configurarEventos();

    console.log("Aplicación lista. Total exámenes:", state.todosExamenes.length);
  }

  // ---------- Fecha ----------
  function configurarFecha() {
    const el = document.getElementById("fecha-actual");
    if (!el) return;
    const ahora = new Date();
    const fecha = ahora.toLocaleDateString("es-ES", {
      year: "numeric", month: "long", day: "numeric"
    });
    const hora = ahora.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    el.textContent = fecha + " - " + hora;
  }

  // ---------- Categorías ----------
  function generarCategorias() {
    const cont = document.getElementById("categorias-container");
    if (!cont) return;
    cont.innerHTML = "";

    const categorias = ["todas", ...window.examenesDB.map((c) => c.categoria)];
    categorias.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "category-btn" + (cat === "todas" ? " active" : "");
      btn.textContent = cat === "todas" ? "Todos" : cat;
      btn.dataset.categoria = cat;
      btn.addEventListener("click", () => filtrarPorCategoria(cat));
      cont.appendChild(btn);
    });
  }

  function filtrarPorCategoria(categoria) {
    state.categoriaActual = categoria || "todas";
    $$(".category-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.categoria === state.categoriaActual);
    });
    generarExamenes(state.categoriaActual);
  }

  // ---------- Exámenes ----------
  function generarExamenes(categoria) {
    const cont = document.getElementById("examenes-container");
    if (!cont) return;
    cont.innerHTML = "";

    const filtrados =
      !categoria || categoria === "todas"
        ? state.todosExamenes
        : state.todosExamenes.filter((ex) => ex.categoria === categoria);

    const grupos = new Map();
    filtrados.forEach((ex) => {
      if (!grupos.has(ex.categoria)) grupos.set(ex.categoria, []);
      grupos.get(ex.categoria).push(ex);
    });

    grupos.forEach((examenes, cat) => {
      const bloque = document.createElement("div");
      bloque.className = "exam-category";

      const h3 = document.createElement("h3");
      h3.textContent = cat;
      bloque.appendChild(h3);

      examenes.forEach((ex) => {
        const item = document.createElement("div");
        item.className = "exam-item";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = ex.nombre;
        input.dataset.precio = String(ex.precio);
        input.dataset.categoria = ex.categoria;
        input.checked = state.examenesSeleccionados.some((s) => s.nombre === ex.nombre);
        input.addEventListener("change", onToggleExamen);

        const label = document.createElement("label");
        label.appendChild(input);
        label.appendChild(document.createTextNode(" " + ex.nombre));
        // Nota: el precio ya no se muestra en la lista, solo el nombre.

        item.appendChild(label);
        bloque.appendChild(item);
      });

      cont.appendChild(bloque);
    });

    calcularTotal();
  }

  function onToggleExamen(e) {
    const input = e.target;
    const nombre = input.value;
    const precio = parseFloat(input.dataset.precio) || 0;

    if (input.checked) {
      if (!state.examenesSeleccionados.some((s) => s.nombre === nombre)) {
        state.examenesSeleccionados.push({ nombre, precio });
      }
    } else {
      state.examenesSeleccionados = state.examenesSeleccionados.filter((s) => s.nombre !== nombre);
    }
    calcularTotal();
  }

  function calcularTotal() {
    const total = state.examenesSeleccionados.reduce((a, s) => a + Number(s.precio || 0), 0);
    const display = $(".price-display");
    if (display) display.textContent = money(total);
  }

  // ---------- Buscador con sinónimos y scoring ----------
  function escaparRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buscarExamenes(consulta) {
    const q = normalizar(consulta);
    if (!q) return [];

    const resultados = [];
    const regexInicioPalabra = new RegExp("\\b" + escaparRegex(q));

    state.todosExamenes.forEach((ex) => {
      const campos = [ex.nombre, ex.categoria, ...ex.sinonimos];
      let mejorScore = -1;

      campos.forEach((campo, idx) => {
        const norm = normalizar(campo);
        if (!norm.includes(q)) return;

        let score = 0;
        // Coincidencia exacta del campo completo: máxima prioridad
        if (norm === q) score = 100;
        // Empieza con la consulta: alta prioridad
        else if (norm.startsWith(q)) score = 80;
        // Coincide al inicio de alguna palabra: prioridad media
        else if (regexInicioPalabra.test(norm)) score = 60;
        // Coincide en cualquier parte: prioridad baja
        else score = 40;

        // El nombre del examen pesa más que categoría/sinónimos
        if (idx === 0) score += 20;
        // Penaliza campos muy largos para evitar que una frase genérica gane
        score -= norm.length / 1000;

        if (score > mejorScore) mejorScore = score;
      });

      if (mejorScore > 0) {
        // Desempate: nombre más corto = más específico = gana
        resultados.push({ ex, score: mejorScore, largoNombre: ex.nombre.length });
      }
    });

    resultados.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.largoNombre - b.largoNombre;
    });

    return resultados.map((r) => r.ex);
  }

  function resaltarTexto(texto, consulta) {
    const q = normalizar(consulta);
    if (!q) return escaparHtml(texto);
    const original = String(texto);
    const norm = normalizar(original);
    const idx = norm.indexOf(q);
    if (idx === -1) return escaparHtml(original);
    const ini = idx;
    const fin = idx + q.length;
    return (
      escaparHtml(original.slice(0, ini)) +
      '<span class="highlight">' + escaparHtml(original.slice(ini, fin)) + "</span>" +
      escaparHtml(original.slice(fin))
    );
  }

  function mostrarSugerencias(consulta) {
    const cont = document.getElementById("suggestions-container");
    if (!cont) return;

    if (!normalizar(consulta)) { ocultarSugerencias(); return; }

    state.sugerenciasActuales = buscarExamenes(consulta).slice(0, 8);
    state.indiceSugerenciaSeleccionada = -1;

    if (!state.sugerenciasActuales.length) { ocultarSugerencias(); return; }

    cont.innerHTML = "";
    state.sugerenciasActuales.forEach((ex, i) => {
      const div = document.createElement("div");
      div.className = "search-suggestion-item";
      div.dataset.index = String(i);
      div.innerHTML =
        '<div style="font-weight:500;">' + resaltarTexto(ex.nombre, consulta) + "</div>" +
        '<div style="font-size:12px; color:#666; margin-top:2px;">' + escaparHtml(ex.categoria) + "</div>";
      div.addEventListener("click", () => seleccionarExamenDesdeSugerencia(i));
      div.addEventListener("mouseenter", () => {
        $$(".search-suggestion-item").forEach((el) => el.classList.remove("highlighted"));
        div.classList.add("highlighted");
        state.indiceSugerenciaSeleccionada = i;
      });
      cont.appendChild(div);
    });
    cont.style.display = "block";
  }

  function ocultarSugerencias() {
    const cont = document.getElementById("suggestions-container");
    if (cont) cont.style.display = "none";
    state.sugerenciasActuales = [];
    state.indiceSugerenciaSeleccionada = -1;
  }

  function manejarTecladoSugerencias(e) {
    const cont = document.getElementById("suggestions-container");
    if (!cont || cont.style.display !== "block") return;
    const items = $$(".search-suggestion-item");
    if (!items.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.indiceSugerenciaSeleccionada = (state.indiceSugerenciaSeleccionada + 1) % items.length;
      items.forEach((el) => el.classList.remove("highlighted"));
      items[state.indiceSugerenciaSeleccionada].classList.add("highlighted");
      items[state.indiceSugerenciaSeleccionada].scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.indiceSugerenciaSeleccionada = (state.indiceSugerenciaSeleccionada - 1 + items.length) % items.length;
      items.forEach((el) => el.classList.remove("highlighted"));
      items[state.indiceSugerenciaSeleccionada].classList.add("highlighted");
      items[state.indiceSugerenciaSeleccionada].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      if (state.indiceSugerenciaSeleccionada >= 0) {
        e.preventDefault();
        seleccionarExamenDesdeSugerencia(state.indiceSugerenciaSeleccionada);
      }
    } else if (e.key === "Escape") {
      ocultarSugerencias();
    }
  }

  function seleccionarExamenDesdeSugerencia(indice) {
    const ex = state.sugerenciasActuales[indice];
    if (!ex) return;

    // Si estamos en una categoría distinta, cambiar a la del examen
    // para que el checkbox exista en el DOM (sin hacer scroll).
    if (state.categoriaActual !== "todas" && state.categoriaActual !== ex.categoria) {
      filtrarPorCategoria(ex.categoria);
    }

    const input = document.querySelector(
      '.exam-item input[type="checkbox"][value="' + CSS.escape(ex.nombre) + '"]'
    );
    if (input && !input.checked) {
      input.checked = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    // Dejar el campo de búsqueda en blanco y devolver el foco
    const buscar = document.getElementById("buscar");
    if (buscar) {
      buscar.value = "";
      buscar.focus();
    }

    // No se hace scroll al item seleccionado
    ocultarSugerencias();
  }

  // ---------- Recomendaciones ----------
  function cargarRecomendaciones() {
    const tbody = document.getElementById("recomendaciones-body");
    if (!tbody) return;
    tbody.innerHTML = "";
    (window.recomendacionesData || []).forEach((r) => {
      const tr = document.createElement("tr");
      const td1 = document.createElement("td");
      td1.textContent = r.examen;
      const td2 = document.createElement("td");
      td2.innerHTML = Array.isArray(r.instrucciones)
        ? r.instrucciones.join("<br/>")
        : String(r.instrucciones || "");
      tr.appendChild(td1);
      tr.appendChild(td2);
      tbody.appendChild(tr);
    });
  }

  // Exponer las funciones usadas en el HTML
  window.abrirRecomendaciones = function () {
    const modal = document.getElementById("modal-recomendaciones");
    if (modal) {
      modal.style.display = "flex";
      document.body.style.overflow = "hidden";
    }
  };
  window.cerrarRecomendaciones = function () {
    const modal = document.getElementById("modal-recomendaciones");
    if (modal) modal.style.display = "none";
    document.body.style.overflow = "auto";
  };

  // ---------- Modal privacidad ----------
  function configurarModalPrivacidad() {
    const modal = document.getElementById("modal-privacidad");
    const btn = document.getElementById("btn-aceptar-privacidad");
    const acepto = document.getElementById("acepto-privacidad");
    if (!modal) return;

    modal.style.display = "flex";
    document.body.style.overflow = "hidden";

    if (btn && acepto) {
      btn.disabled = !acepto.checked;
      acepto.addEventListener("change", () => { btn.disabled = !acepto.checked; });
      btn.addEventListener("click", () => {
        modal.style.display = "none";
        document.body.style.overflow = "auto";
      });
    }
  }

  // ---------- Eventos ----------
  function configurarEventos() {
    const buscar = document.getElementById("buscar");
    if (buscar) {
      buscar.addEventListener("input", (e) => mostrarSugerencias(e.target.value));
      buscar.addEventListener("keydown", manejarTecladoSugerencias);
    }

    // Cerrar sugerencias al hacer clic fuera del search-box-google
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-box-google")) ocultarSugerencias();
    });

    const btnCotizar = document.getElementById("btn-cotizar");
    if (btnCotizar) btnCotizar.addEventListener("click", imprimirCotizacion);

    const btnCancelar = document.getElementById("btn-cancelar");
    if (btnCancelar) btnCancelar.addEventListener("click", limpiarFormulario);

    // Validación cédula: solo números, máx 10
    const cedula = document.getElementById("cedula");
    const cedulaError = document.getElementById("cedula-error");
    if (cedula) {
      cedula.addEventListener("input", () => {
        const limpio = cedula.value.replace(/\D/g, "").slice(0, 10);
        if (cedula.value !== limpio) cedula.value = limpio;
        if (cedulaError) {
          cedulaError.style.display = /\D/.test(cedula.value) ? "block" : "none";
        }
      });
    }
  }

  // ---------- Cotizar / limpiar ----------
  function imprimirCotizacion() {
    const pacienteEl = document.getElementById("paciente");
    const cedulaEl = document.getElementById("cedula");
    const paciente = pacienteEl ? pacienteEl.value.trim() : "";
    const cedula = cedulaEl ? cedulaEl.value.trim() : "";

    if (!paciente) {
      alert("Por favor, ingrese el nombre del paciente antes de generar la cotización.");
      if (pacienteEl) pacienteEl.focus();
      return;
    }
    if (!state.examenesSeleccionados.length) {
      alert("Por favor, seleccione al menos un examen antes de generar la cotización.");
      return;
    }

    const total = state.examenesSeleccionados.reduce((a, s) => a + Number(s.precio || 0), 0);

    if (window.GeneradorComprobante && typeof window.GeneradorComprobante.generar === "function") {
      window.GeneradorComprobante.generar({
        paciente,
        cedula: cedula || "No ingresada",
        // Solo se envían los nombres; el comprobante no debe mostrar precios por examen
        examenes: state.examenesSeleccionados.map((s) => ({ nombre: s.nombre })),
        total
      });
    } else {
      console.warn("GeneradorComprobante no disponible. Datos:", {
        paciente, cedula, examenes: state.examenesSeleccionados, total
      });
      alert("Cotización generada para " + paciente + ". Total: " + money(total));
    }
  }

  function limpiarFormulario() {
    const paciente = document.getElementById("paciente");
    const cedula = document.getElementById("cedula");
    const buscar = document.getElementById("buscar");
    if (paciente) paciente.value = "";
    if (cedula) cedula.value = "";
    if (buscar) buscar.value = "";

    $$('input[type="checkbox"]').forEach((c) => (c.checked = false));
    state.examenesSeleccionados = [];
    calcularTotal();
    ocultarSugerencias();
    filtrarPorCategoria("todas");
    if (paciente) paciente.focus();
  }

  // ---------- Error de datos ----------
  function mostrarErrorDatos() {
    const cont = document.getElementById("examenes-container");
    if (!cont) return;
    cont.innerHTML =
      '<div style="text-align:center; padding:40px; color:#e53e3e;">' +
      '<i class="fas fa-exclamation-triangle" style="font-size:48px; margin-bottom:20px;"></i>' +
      "<h3>Error al cargar los datos</h3>" +
      "<p>No se pudieron cargar los exámenes. Por favor:</p>" +
      '<ol style="text-align:left; display:inline-block; margin:20px auto;">' +
      "<li>Verifique que el archivo data.js exista</li>" +
      "<li>Recargue la página (F5)</li>" +
      "<li>Si el problema persiste, contacte al administrador</li>" +
      "</ol></div>";
  }

  // ---------- API pública ----------
  window.CotizadorApp = {
    buscarExamenes,
    filtrarPorCategoria,
    calcularTotal,
    get seleccionados() { return state.examenesSeleccionados.slice(); },
    get total() {
      return state.examenesSeleccionados.reduce((a, s) => a + Number(s.precio || 0), 0);
    }
  };
})();