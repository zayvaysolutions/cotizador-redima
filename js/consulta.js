/* =========================================================
   consulta.js - Portal de consulta rápida (Estilo POS con teclado)
   ========================================================= */
(function () {
  "use strict";

  const state = {
    todosExamenes: [],
    seleccionados: new Map(), // nombre -> { nombre, precio, categoria }
    resultadosActuales: [],
    focusIndex: -1 // -1 significa que no hay nada seleccionado visualmente
  };

  const normalizar = (s) =>
    (s == null ? "" : String(s))
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const money = (n) => "$ " + Number(n || 0).toFixed(2);

  const inputBuscar = document.getElementById("buscar");
  const listaResultados = document.getElementById("resultados-list");

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    configurarFechaHora();

    if (!window.examenesDB || !Array.isArray(window.examenesDB)) {
      const c = document.getElementById("carrito-list");
      if (c) c.innerHTML = "<p style='padding:20px; color:#e53e3e;'>Error al cargar los datos de exámenes.</p>";
      return;
    }

    // Aplanar exámenes y unir sinónimos
    window.examenesDB.forEach((cat) => {
      (cat.examenes || []).forEach((ex) => {
        const sinonimos = Array.isArray(ex.sinonimos) ? ex.sinonimos.slice() : [];
        const extra = (window.sinonimosPorExamen || {})[ex.nombre];
        if (Array.isArray(extra)) sinonimos.push(...extra);

        state.todosExamenes.push({
          nombre: ex.nombre,
          precio: Number(ex.precio) || 0,
          categoria: cat.categoria,
          sinonimos
        });
      });
    });

    configurarEventos();
    renderizarCarrito();
    actualizarTotal();
  }

  function configurarFechaHora() {
    const el = document.getElementById("fecha-hora");
    if (!el) return;
    const actualizar = () => {
      const ahora = new Date();
      const fecha = ahora.toLocaleDateString("es-ES", {
        weekday: "long", day: "2-digit", month: "short", year: "numeric"
      });
      const hora = ahora.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      el.textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1) + " - " + hora;
    };
    // Se actualiza justo al cambiar cada segundo (sin necesidad de recargar)
    let timer = null;
    const programar = () => {
      clearTimeout(timer);
      const ms = 1000 - (Date.now() % 1000) + 5; // hasta el próximo segundo exacto
      timer = setTimeout(() => { actualizar(); programar(); }, ms);
    };
    const refrescar = () => { actualizar(); programar(); };

    refrescar();

    // Al volver a la pestaña/app (móvil o PC) se corrige de inmediato
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refrescar();
    });
    window.addEventListener("focus", refrescar);
    window.addEventListener("pageshow", refrescar);
  }

  // ---------- Buscador ----------
  function buscar(consulta) {
    const q = normalizar(consulta);
    if (!q) return [];

    const resultados = [];
    const reInicio = new RegExp("\\b" + escaparRegex(q));

    state.todosExamenes.forEach((ex) => {
      // No mostrar los que ya están en el carrito
      if (state.seleccionados.has(ex.nombre)) return;

      const campos = [ex.nombre, ex.categoria, ...ex.sinonimos];
      let mejor = -1;
      
      campos.forEach((campo, idx) => {
        const norm = normalizar(campo);
        if (!norm.includes(q)) return;
        
        let score = norm === q ? 100 : norm.startsWith(q) ? 80 : reInicio.test(norm) ? 60 : 40;
        if (idx === 0) score += 20;
        score -= norm.length / 1000;
        if (score > mejor) mejor = score;
      });
      
      if (mejor > 0) resultados.push({ ex, score: mejor, largo: ex.nombre.length });
    });

    resultados.sort((a, b) => b.score - a.score || a.largo - b.largo);
    return resultados.map((r) => r.ex).slice(0, 15); // Máximo 15 resultados
  }

  function escaparRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function resaltarTexto(texto, consulta) {
    const q = normalizar(consulta);
    if (!q) return texto;
    const norm = normalizar(texto);
    const idx = norm.indexOf(q);
    if (idx === -1) return texto;
    return (
      texto.slice(0, idx) +
      '<span class="highlight">' + texto.slice(idx, idx + q.length) + "</span>" +
      texto.slice(idx + q.length)
    );
  }

  // ---------- Renderizar Lista Izquierda ----------
  function renderizarResultados() {
    const consulta = inputBuscar.value;
    
    if (!normalizar(consulta)) {
      listaResultados.classList.remove("active");
      state.resultadosActuales = [];
      state.focusIndex = -1;
      return;
    }

    state.resultadosActuales = buscar(consulta);
    state.focusIndex = -1; // ¡IMPORTANTE! Ya no seleccionamos el primero por defecto

    if (state.resultadosActuales.length === 0) {
      listaResultados.innerHTML = "<div style='padding:15px; color:#666;'>No se encontraron coincidencias.</div>";
      listaResultados.classList.add("active");
      ajustarAlturaLista();
      return;
    }

    listaResultados.innerHTML = "";
    state.resultadosActuales.forEach((ex, i) => {
      const div = document.createElement("div");
      div.className = "resultado-item";
      
      div.innerHTML = `
        <span>${resaltarTexto(ex.nombre, consulta)} <small style="color:#888">(${ex.categoria})</small></span>
        <span class="precio">${ex.precio.toFixed(2)}</span>
      `;

      // Evita que el input pierda el foco al tocar (en móvil el teclado se cierra,
      // el layout cambia y el "click" se pierde)
      div.addEventListener("mousedown", (e) => e.preventDefault());

      div.addEventListener("click", (e) => {
        e.preventDefault();
        seleccionarExamen(ex);
        // En móviles, al seleccionar, ocultamos el teclado
        if (window.innerWidth <= 768) inputBuscar.blur();
      });

      div.addEventListener("mouseenter", () => {
        document.querySelectorAll(".resultado-item").forEach(el => el.classList.remove("focused"));
        div.classList.add("focused");
        state.focusIndex = i;
      });

      listaResultados.appendChild(div);
    });

    listaResultados.scrollTop = 0;
    listaResultados.classList.add("active");
    ajustarAlturaLista();
  }

  // Limita la altura de la lista al espacio realmente visible (encima del teclado virtual en móviles)
  function ajustarAlturaLista() {
    if (!listaResultados.classList.contains("active")) return;
    const vv = window.visualViewport;
    const altoVisible = vv ? vv.height : window.innerHeight;
    const topVisible = vv ? vv.offsetTop : 0;
    const rect = inputBuscar.getBoundingClientRect();
    const disponible = altoVisible + topVisible - rect.bottom - 8;
    listaResultados.style.maxHeight = Math.max(120, Math.min(disponible, 480)) + "px";
  }

  function actualizarFocoVisual() {
    const items = listaResultados.querySelectorAll(".resultado-item");
    items.forEach((el, i) => {
      if (i === state.focusIndex) {
        el.classList.add("focused");
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.classList.remove("focused");
      }
    });
  }

  // ---------- Carrito ----------
  function seleccionarExamen(ex) {
    state.seleccionados.set(ex.nombre, ex);
    renderizarCarrito();
    actualizarTotal();
    
    // Limpiar buscador y ocultar lista
    inputBuscar.value = "";
    listaResultados.classList.remove("active");
    state.focusIndex = -1;
    
    // Si fue con teclado físico, devolvemos el foco
    if (window.innerWidth > 768) {
      inputBuscar.focus(); 
    }
  }

  function eliminarDelCarrito(nombre) {
    state.seleccionados.delete(nombre);
    renderizarCarrito();
    actualizarTotal();
  }

  function renderizarCarrito() {
    const cont = document.getElementById("carrito-list");
    cont.innerHTML = "";

    if (state.seleccionados.size === 0) {
      cont.innerHTML = "<div style='padding:15px; color:#888; text-align:center;'>No hay exámenes seleccionados</div>";
      return;
    }

    let index = 1;
    state.seleccionados.forEach((ex, nombre) => {
      const div = document.createElement("div");
      div.className = "carrito-item";
      div.innerHTML = `
        <span style="color:#888; width:20px;">${index}</span>
        <span class="nombre">${nombre} <small style="color:#888">- ${ex.categoria}</small></span>
        <span class="precio">${ex.precio.toFixed(2)}</span>
        <button class="btn-eliminar" title="Eliminar">−</button>
      `;
      
      div.querySelector(".btn-eliminar").addEventListener("click", (e) => {
        e.preventDefault();
        eliminarDelCarrito(nombre);
        if (window.innerWidth > 768) inputBuscar.focus(); 
      });

      cont.appendChild(div);
      index++;
    });
  }

  function actualizarTotal() {
    let total = 0;
    state.seleccionados.forEach((ex) => { total += ex.precio; });
    
    document.getElementById("total-pagar").textContent = money(total);
    document.getElementById("header-total").textContent = money(total);
  }

  // ---------- Eventos de Teclado y Botones ----------
  function configurarEventos() {
    // Al escribir
    inputBuscar.addEventListener("input", () => {
      renderizarResultados();
    });

    // Al volver a enfocar el campo con texto, reabrir las coincidencias
    inputBuscar.addEventListener("focus", () => {
      if (normalizar(inputBuscar.value) && !listaResultados.classList.contains("active")) {
        renderizarResultados();
      }
    });

    // Reajustar la altura cuando aparece/desaparece el teclado virtual
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", ajustarAlturaLista);
      window.visualViewport.addEventListener("scroll", ajustarAlturaLista);
    }
    window.addEventListener("resize", ajustarAlturaLista);

    // Manejo de teclas (PC y Teclado Virtual)
    inputBuscar.addEventListener("keydown", (e) => {
      if (listaResultados.classList.contains("active")) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          // Si no hay nada seleccionado, empieza en 0
          if (state.focusIndex === -1) state.focusIndex = 0;
          else state.focusIndex = Math.min(state.focusIndex + 1, state.resultadosActuales.length - 1);
          actualizarFocoVisual();
        } 
        else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (state.focusIndex > -1) {
            state.focusIndex = Math.max(state.focusIndex - 1, 0);
            actualizarFocoVisual();
          }
        } 
        else if (e.key === "Enter") {
          // Solo selecciona si el usuario movió las flechas para elegir uno
          if (state.focusIndex >= 0 && state.resultadosActuales[state.focusIndex]) {
            e.preventDefault();
            seleccionarExamen(state.resultadosActuales[state.focusIndex]);
          }
          // Si no hay focusIndex, simplemente no hace nada (evita auto-selección errónea)
        }
        else if (e.key === "Escape") {
          listaResultados.classList.remove("active");
        }
      }
    });

    // Cerrar si se hace clic fuera
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) {
        listaResultados.classList.remove("active");
      }
    });

    // Botones
    document.getElementById("btn-limpiar").addEventListener("click", () => {
      if (state.seleccionados.size > 0 && confirm("¿Vaciar todo el carrito?")) {
        state.seleccionados.clear();
        renderizarCarrito();
        actualizarTotal();
        if (window.innerWidth > 768) inputBuscar.focus();
      }
    });

    document.getElementById("btn-imprimir").addEventListener("click", imprimirComprobante);
    document.getElementById("btn-copiar").addEventListener("click", copiarParaWhatsApp);
  }

  // ---------- Acciones (Imprimir / Copiar) ----------
  function imprimirComprobante() {
    if (state.seleccionados.size === 0) {
      alert("Agrega al menos un examen para imprimir.");
      return;
    }
    let total = 0;
    state.seleccionados.forEach((ex) => { total += ex.precio; });
    
    if (window.GeneradorComprobante && typeof window.GeneradorComprobante.generar === "function") {
      window.GeneradorComprobante.generar({
        paciente: "Consulta en recepción",
        cedula: "N/A",
        examenes: Array.from(state.seleccionados.values()).map((ex) => ({ nombre: ex.nombre })),
        total: total
      });
    } else {
      alert("Error: Generador de comprobante no cargado.");
    }
  }

  function copiarParaWhatsApp() {
    if (state.seleccionados.size === 0) {
      alert("Agrega al menos un examen para copiar.");
      return;
    }

    let total = 0;
    const lineas = ["*Cotización de exámenes - Redima*", ""];
    let index = 1;
    
    state.seleccionados.forEach((ex, nombre) => {
      lineas.push(`${index}. ${nombre}`);
      total += ex.precio;
      index++;
    });
    
    lineas.push("");
    lineas.push(`*Total: ${money(total)}*`);
    const texto = lineas.join("\n");

    copiarAlPortapapeles(texto).then(() => {
      const btn = document.getElementById("btn-copiar");
      const original = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-check"></i> <span class="texto-btn">Copiado</span>';
      btn.classList.add("copiado");
      setTimeout(() => {
        btn.innerHTML = original;
        btn.classList.remove("copiado");
      }, 2000);
    }).catch(() => {
      alert("No se pudo copiar. Texto:\n\n" + texto);
    });
  }

  function copiarAlPortapapeles(texto) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(texto);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = texto;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        resolve();
      } catch (err) { reject(err); }
    });
  }

})();