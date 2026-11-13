import { $, escapeHtml, openModal, closeModal } from './app.js';

/**
 * "Vida IA" — asistente simulado disponible para super_admin y recepcionista.
 *
 * No hay modelo de lenguaje real detrás: es un árbol de reglas por palabras
 * clave (mismo espíritu que el chatbot "Dr. Alex" del kiosco) que, cuando
 * reconoce una solicitud de reporte, llama a los endpoints reales
 * `/api/reportes/{tipo}/pdf|csv` que ya existen. La animación de
 * "pensando/analizando/estructurando" es puramente cosmética.
 *
 * Si falta el formato o el período, el asistente pregunta en vez de asumir
 * un valor por defecto — solo genera directo cuando el usuario ya dio todo
 * en el mismo mensaje.
 */

const REPORT_LABELS = {
    'citas': 'Citas del período',
    'citas-por-medico': 'Citas por médico',
    'citas-por-especialidad': 'Citas por especialidad',
    'citas-por-estado': 'Citas por estado',
    'pacientes': 'Pacientes registrados',
    'asistencia': 'Asistencia',
    'agenda-diaria': 'Agenda diaria',
};

const THINKING_STEPS = ['Pensando', 'Analizando', 'Estructurando'];

const MESES = {
    enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5,
    julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9,
    noviembre: 10, diciembre: 11,
};

// Tolera transcripciones imperfectas de "CSV" por voz: csv, csb, ccb, ssb...
const FUZZY_CSV = /\b[cs][cs][bv]\b/i;

export default function initAiAssistant() {
    const fab = $('[data-ai-chat-open]');
    const modal = $('#modal-ai-asistente');
    const log = $('[data-ai-chat-log]');
    const form = $('[data-ai-chat-form]');
    const input = $('[data-ai-chat-input]');
    const micButton = $('[data-ai-chat-mic]');

    if (!fab || !modal || !log || !form || !input) {
        return;
    }

    const state = {
        greeted: false,
        busy: false,
        pending: null, // { tipo, formato, periodo, medico, etapa }
    };

    const scrollToEnd = () => {
        log.scrollTop = log.scrollHeight;
    };

    const addMessage = (role, html) => {
        const bubble = document.createElement('div');
        bubble.className = `ai-msg ai-msg-${role}`;
        bubble.innerHTML = html;
        log.appendChild(bubble);
        scrollToEnd();
        return bubble;
    };

    const addThinking = () => {
        const bubble = addMessage('bot ai-msg-thinking', '');
        let step = 0;

        const render = () => {
            bubble.innerHTML = `${THINKING_STEPS[step]}<span class="ai-dot"></span><span class="ai-dot"></span><span class="ai-dot"></span>`;
        };

        render();
        const timer = window.setInterval(() => {
            step = (step + 1) % THINKING_STEPS.length;
            render();
        }, 550);

        return {
            stop: () => window.clearInterval(timer),
            replaceWith: (html) => {
                window.clearInterval(timer);
                bubble.className = 'ai-msg ai-msg-bot';
                bubble.innerHTML = html;
                scrollToEnd();
            },
        };
    };

    const greet = () => {
        if (state.greeted) {
            return;
        }

        state.greeted = true;
        addMessage(
            'bot',
            'Buen día. Soy <strong>Vida IA</strong>, el asistente de reportes del panel.<br><br>' +
            'Puedo generar: citas por médico, por especialidad, por estado, pacientes registrados, ' +
            'asistencia y agenda diaria — en <strong>PDF</strong> o <strong>CSV</strong>.<br><br>' +
            'Por ejemplo: <em>"Hazme un reporte de citas por médico del mes en PDF"</em>. Si me falta algún ' +
            'dato te lo voy a preguntar. Fuera de generar reportes, mis capacidades son limitadas.'
        );
    };

    /* Interpretación por palabras clave --------------------------------- */

    const detectarTipo = (texto) => {
        if (/especialidad/.test(texto)) return 'citas-por-especialidad';
        if (/\bestados?\b/.test(texto)) return 'citas-por-estado';
        if (/m[ée]dicos?/.test(texto)) return 'citas-por-medico';
        if (/inasistencia|asistencia/.test(texto)) return 'asistencia';
        if (/agenda/.test(texto)) return 'agenda-diaria';
        if (/pacientes?/.test(texto)) return 'pacientes';
        if (/citas?|reporte/.test(texto)) return 'citas-por-medico';
        return null;
    };

    const detectarFormatoExplicito = (texto) => {
        if (FUZZY_CSV.test(texto)) return 'csv';
        if (/\bpdf\b/.test(texto)) return 'pdf';
        return null;
    };

    const iso = (date) => date.toISOString().slice(0, 10);

    const detectarPeriodoExplicito = (texto) => {
        const hoy = new Date();

        const isoMatches = texto.match(/\d{4}-\d{2}-\d{2}/g);
        if (isoMatches && isoMatches.length >= 2) {
            return { desde: isoMatches[0], hasta: isoMatches[1], etiqueta: `del ${isoMatches[0]} al ${isoMatches[1]}` };
        }

        const rango = texto.match(/(\d{1,2})\s*(?:de\s+)?([a-záéíóúñ]+)?\s*(?:al|hasta)\s*(\d{1,2})\s*(?:de\s+)?([a-záéíóúñ]+)/i);
        if (rango) {
            const [, d1, m1, d2, m2] = rango;
            const mesNombre = (m2 || m1 || '').toLowerCase();
            const mesIdx = MESES[mesNombre];

            if (mesIdx !== undefined) {
                const anio = hoy.getFullYear();
                const desde = new Date(anio, mesIdx, parseInt(d1, 10));
                const hasta = new Date(anio, mesIdx, parseInt(d2, 10));
                return { desde: iso(desde), hasta: iso(hasta), etiqueta: `del ${d1} al ${d2} de ${mesNombre}` };
            }
        }

        if (/\bhoy\b|del d[ií]a/.test(texto)) {
            return { desde: iso(hoy), hasta: iso(hoy), etiqueta: 'de hoy' };
        }

        if (/semana/.test(texto)) {
            const desde = new Date(hoy);
            desde.setDate(desde.getDate() - 6);
            return { desde: iso(desde), hasta: iso(hoy), etiqueta: 'de la última semana' };
        }

        if (/\bmes\b|mensual/.test(texto)) {
            const primerDia = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
            return { desde: iso(primerDia), hasta: iso(hoy), etiqueta: 'del mes actual' };
        }

        return null;
    };

    const esSolicitudReporte = (texto) => /reporte|repórtame|rep[oó]rtame/.test(texto)
        || /h[aá]zme|dame|gen[eé]rame|necesito/.test(texto);

    const buscarMedicoPorNombre = async (texto) => {
        const limpio = texto
            .replace(/reporte|agenda|diaria|de|del|la|el|hoy|en|pdf|csv|h[aá]zme|dame/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        if (limpio.length < 3) {
            return null;
        }

        try {
            const { apiFetch } = await import('./app.js');
            const response = await apiFetch(`/api/medicos?q=${encodeURIComponent(limpio)}&per_page=1`);
            const medico = Array.isArray(response?.data) ? response.data[0] : null;
            return medico ? { id: medico.id, nombre: `${medico.nombres} ${medico.apellidos}` } : null;
        } catch (error) {
            return null;
        }
    };

    const descargarReporte = async (tipo, formato, params) => {
        const query = new URLSearchParams(params);
        const url = `/api/reportes/${tipo}/${formato}?${query.toString()}`;
        const response = await fetch(url, { credentials: 'same-origin' });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const blob = await response.blob();
        const disposicion = response.headers.get('content-disposition') || '';
        const match = disposicion.match(/filename="([^"]+)"/);
        const nombre = match ? match[1] : `reporte-${tipo}.${formato}`;
        const blobUrl = URL.createObjectURL(blob);

        return { blobUrl, nombre, size: blob.size };
    };

    const responderLimitacion = () => {
        addMessage(
            'bot',
            'No logré identificar un reporte en ese mensaje. Puedo generar: citas, citas por médico, ' +
            'por especialidad, por estado, pacientes registrados, asistencia o agenda diaria — en PDF o CSV. ' +
            '¿Puedes reformular tu solicitud mencionando alguno de esos reportes?'
        );
    };

    /* Generación final una vez completos los datos ----------------------- */

    const generar = async (pedido) => {
        const { tipo, formato, periodo, medico } = pedido;
        const thinking = addThinking();

        try {
            let params;
            let etiquetaPeriodo;

            if (tipo === 'agenda-diaria') {
                params = { medico: medico.id, fecha: new Date().toISOString().slice(0, 10) };
                etiquetaPeriodo = `de hoy, Dr(a). ${medico.nombre}`;
            } else {
                params = { desde: periodo.desde, hasta: periodo.hasta };
                etiquetaPeriodo = periodo.etiqueta;
            }

            await new Promise((resolve) => window.setTimeout(resolve, 1600));

            const { blobUrl, nombre, size } = await descargarReporte(tipo, formato, params);
            const kb = Math.max(1, Math.round(size / 1024));

            thinking.replaceWith(
                `Listo. Generé el reporte <strong>${escapeHtml(REPORT_LABELS[tipo] || tipo)}</strong> ${escapeHtml(etiquetaPeriodo)} en ${formato.toUpperCase()}.` +
                `<div class="ai-msg-report">` +
                `<svg class="icon" aria-hidden="true" width="18" height="18"><use href="#i-download"></use></svg>` +
                `<a href="${blobUrl}" download="${escapeHtml(nombre)}">${escapeHtml(nombre)}</a>` +
                `<small>(${kb} KB)</small>` +
                `</div>`
            );
        } catch (error) {
            thinking.replaceWith('No pude generar el reporte en este momento. Intenta de nuevo en unos segundos.');
        }
    };

    /* Continúa un pedido una vez se completan formato/período/médico ----- */

    const continuarPedido = (pedido) => {
        if (pedido.tipo === 'agenda-diaria') {
            if (!pedido.medico) {
                state.pending = { ...pedido, etapa: 'medico' };
                addMessage('bot', '¿De qué médico necesitas la agenda diaria?');
                return;
            }

            if (!pedido.formato) {
                state.pending = { ...pedido, etapa: 'formato' };
                addMessage('bot', '¿En qué formato lo prefieres, PDF o CSV?');
                return;
            }

            state.pending = null;
            generar(pedido);
            return;
        }

        if (!pedido.formato) {
            state.pending = { ...pedido, etapa: 'formato' };
            addMessage('bot', '¿En qué formato quieres el reporte: PDF o CSV?');
            return;
        }

        if (!pedido.periodo) {
            state.pending = { ...pedido, etapa: 'periodo' };
            addMessage(
                'bot',
                '¿De qué período? Puede ser de hoy, de la última semana, del último mes, o dime un rango ' +
                'de fechas, por ejemplo <em>"del 1 al 15 de noviembre"</em>.'
            );
            return;
        }

        state.pending = null;
        generar(pedido);
    };

    /* Responde al turno siguiente cuando hay un pedido a medio completar - */

    const manejarPendiente = async (texto) => {
        const pedido = state.pending;

        if (pedido.etapa === 'formato') {
            const formato = detectarFormatoExplicito(texto);

            if (!formato) {
                addMessage('bot', 'No reconocí el formato. Responde "PDF" o "CSV", por favor.');
                return;
            }

            continuarPedido({ ...pedido, formato });
            return;
        }

        if (pedido.etapa === 'periodo') {
            const periodo = detectarPeriodoExplicito(texto);

            if (!periodo) {
                addMessage(
                    'bot',
                    'No logré interpretar ese período. Intenta con "hoy", "la última semana", "el último mes", ' +
                    'o un rango como "del 1 al 15 de noviembre".'
                );
                return;
            }

            continuarPedido({ ...pedido, periodo });
            return;
        }

        if (pedido.etapa === 'medico') {
            const medico = await buscarMedicoPorNombre(texto);

            if (!medico) {
                addMessage('bot', 'No encontré a ese médico. ¿Puedes darme el nombre o apellido completo?');
                return;
            }

            continuarPedido({ ...pedido, medico });
        }
    };

    /* Primer mensaje de una solicitud nueva -------------------------------- */

    const procesarMensaje = async (textoOriginal) => {
        const texto = textoOriginal.toLowerCase();

        if (state.pending) {
            await manejarPendiente(texto);
            return;
        }

        if (!esSolicitudReporte(texto)) {
            const saludo = /hola|buenas|buenos d[ií]as|buenas tardes/.test(texto);
            addMessage(
                'bot',
                saludo
                    ? 'Hola de nuevo. Mi única función es generar reportes en PDF o CSV. ¿Cuál necesitas?'
                    : 'Por ahora solo puedo ayudarte a generar reportes (no soy un asistente de propósito general). ¿Qué reporte necesitas?'
            );
            return;
        }

        const tipo = detectarTipo(texto);

        if (!tipo) {
            responderLimitacion();
            return;
        }

        const formato = detectarFormatoExplicito(texto);
        const periodo = tipo === 'agenda-diaria' ? null : detectarPeriodoExplicito(texto);
        const medico = tipo === 'agenda-diaria' ? await buscarMedicoPorNombre(texto) : null;

        continuarPedido({ tipo, formato, periodo, medico });
    };

    const enviar = async (texto) => {
        const limpio = texto.trim();

        if (limpio === '' || state.busy) {
            return;
        }

        addMessage('user', escapeHtml(limpio));
        input.value = '';
        state.busy = true;

        try {
            await procesarMensaje(limpio);
        } finally {
            state.busy = false;
        }
    };

    fab.addEventListener('click', () => {
        openModal(modal);
        greet();
        window.setTimeout(() => input.focus(), 120);
    });

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        enviar(input.value);
    });

    /* Dictado por voz (solo transcribe a texto, no se sube audio) -------- */

    const SpeechRecognitionImpl = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionImpl || !micButton) {
        micButton?.setAttribute('disabled', 'true');
        micButton?.setAttribute('title', 'Dictado por voz no disponible en este navegador');
    } else {
        const recognition = new SpeechRecognitionImpl();
        recognition.lang = 'es-BO';
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        let listening = false;

        recognition.addEventListener('result', (event) => {
            const texto = event.results?.[0]?.[0]?.transcript ?? '';

            if (texto.trim() === '') {
                addMessage('bot', 'No logré escuchar nada claro. Intenta de nuevo.');
                return;
            }

            enviar(texto);
        });

        recognition.addEventListener('end', () => {
            listening = false;
            micButton.classList.remove('is-recording');
        });

        const MENSAJES_ERROR = {
            'not-allowed': 'No tengo permiso para usar tu micrófono. Habilítalo desde el ícono de candado/cámara en la barra de direcciones y vuelve a intentar.',
            'service-not-allowed': 'El navegador bloqueó el acceso al micrófono para este sitio.',
            'audio-capture': 'No encontré ningún micrófono disponible en este dispositivo.',
            'no-speech': 'No escuché nada. Intenta de nuevo, un poco más cerca del micrófono.',
            'network': 'Hubo un problema de red al transcribir el audio. Intenta de nuevo.',
            'aborted': null,
        };

        recognition.addEventListener('error', (event) => {
            listening = false;
            micButton.classList.remove('is-recording');

            const mensaje = MENSAJES_ERROR[event.error] ?? `No pude usar el micrófono (${event.error}).`;

            if (mensaje) {
                addMessage('bot', mensaje);
            }
        });

        micButton.addEventListener('click', () => {
            if (listening) {
                recognition.stop();
                return;
            }

            listening = true;
            micButton.classList.add('is-recording');

            try {
                recognition.start();
            } catch (error) {
                listening = false;
                micButton.classList.remove('is-recording');
                addMessage('bot', 'No pude iniciar el dictado por voz. Intenta de nuevo.');
            }
        });
    }
}

initAiAssistant();
