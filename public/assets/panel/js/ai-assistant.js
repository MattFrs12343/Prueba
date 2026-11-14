import { $, escapeHtml, openModal, closeModal, apiFetch, formatDateNumeric, formatTimeValue } from './app.js';
import { renderView } from './ai/render.js';
import {
    ROLE_LABELS,
    capabilitiesFor,
    matchCapability,
    resolveMedico,
    resolvePaciente,
} from './ai/catalog.js';
import {
    normalize,
    detectEstado,
    detectEstadoRegistro,
    detectFormat,
    detectHoraEn,
    detectMetodo,
    detectMonto,
    detectMotivo,
    detectPeriod,
    detectReferenciaPago,
    detectReportType,
    detectRol,
    detectTabla,
    detectTipoExamen,
    extractMedicoQuery,
    extractPacienteQuery,
    stripQuery,
} from './ai/text.js';

/**
 * Vida IA — asistente del panel.
 *
 * Motor propio de intenciones (sin LLM): cada perfil ve únicamente las
 * capacidades de las secciones que tiene en su sidebar. Las consultas se
 * hacen contra la API real con la sesión del usuario, así que el backend
 * sigue siendo la última barrera de permisos.
 */

const PANEL = window.PANEL || {};
const ROLE = String(PANEL.role || document.body.dataset.role || '');
const MENU = Array.isArray(PANEL.menu) ? PANEL.menu : [];
const MENU_KEYS = MENU.map((item) => item.key);
const TODAY = PANEL.today || document.body.dataset.today || new Date().toISOString().slice(0, 10);
const CAPABILITIES = capabilitiesFor(ROLE, MENU_KEYS);

const HELP = /^(ayuda|que puedes hacer|qué puedes hacer|capacidades|opciones|comandos)$/;
const RESET = /^(cancelar|olvidalo|olvídalo|reinicia|reiniciar|empezar de nuevo|nueva consulta|borra)$/;
const GREETING = /^(hola|buenas|buenos dias|buenos días|buenas tardes|buenas noches)$/;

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
        pending: null, // { cap, slots, missing }
        choice: null, // { cap, slots, key, candidates }
        confirmation: null, // { cap, slots, bubble, token }
    };

    const scrollToEnd = () => {
        log.scrollTop = log.scrollHeight;
    };

    const addMessage = (kind, html) => {
        const bubble = document.createElement('div');
        bubble.className = `ai-msg ai-msg-${kind}`;
        bubble.innerHTML = html;
        log.appendChild(bubble);
        scrollToEnd();

        return bubble;
    };

    const addChips = (chips, onPick) => {
        if (chips.length === 0) {
            return;
        }

        const wrap = document.createElement('div');
        wrap.className = 'ai-chips';

        chips.forEach((chip) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'ai-chip';
            button.textContent = chip.label;
            button.addEventListener('click', () => {
                wrap.remove();
                onPick(chip.value ?? chip.label);
            });
            wrap.appendChild(button);
        });

        log.appendChild(wrap);
        scrollToEnd();
    };

    const addThinking = (label = 'Consultando') => {
        const bubble = addMessage(
            'bot ai-msg-thinking',
            `${escapeHtml(label)}<span class="ai-dot"></span><span class="ai-dot"></span><span class="ai-dot"></span>`
        );

        return {
            replaceWith: (html) => {
                bubble.className = 'ai-msg ai-msg-bot ai-msg-rich';
                bubble.innerHTML = html;
                scrollToEnd();
            },
        };
    };

    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const THINKING_DELAY_MIN = 1100;
    const THINKING_DELAY_MAX = 2200;
    const thinkingDelay = () => Math.round(
        THINKING_DELAY_MIN + Math.random() * (THINKING_DELAY_MAX - THINKING_DELAY_MIN)
    );

    const todayPeriod = () => ({ desde: TODAY, hasta: TODAY, etiqueta: 'de hoy', tipo: 'dia' });

    const quickChips = () => {
        const seen = new Set();
        const chips = [];

        CAPABILITIES.forEach((capability) => {
            if (!capability.chip || seen.has(capability.chip)) {
                return;
            }

            seen.add(capability.chip);
            chips.push({ label: capability.chip, value: capability.example || capability.chip });
        });

        return chips.slice(0, 5);
    };

    const menuGroups = () => {
        const groups = new Map();

        MENU.forEach((item) => {
            if (!groups.has(item.group)) {
                groups.set(item.group, item.label);
            }
        });

        return [...groups.keys()];
    };

    /* Saludo / ayuda ------------------------------------------------------- */

    const greet = () => {
        if (state.greeted) {
            return;
        }

        state.greeted = true;

        const nombre = PANEL.name ? String(PANEL.name).split(/\s+/)[0] : '';
        const saludo = nombre ? `Hola, ${escapeHtml(nombre)}.` : 'Hola.';
        const rol = ROLE_LABELS[ROLE] || 'tu perfil';

        addMessage(
            'bot',
            `${saludo} Soy <strong>Vida IA</strong>, el asistente de Clínica Vida Salud.<br>` +
            `Estoy aquí para ayudarte con las tareas de tu perfil (<strong>${escapeHtml(rol)}</strong>) dentro del sistema.<br><br>` +
            'Puedo indicarte qué acciones tienes disponibles, consultar información y realizar gestiones habilitadas. ' +
            'Si necesitas algo, dímelo y te guiaré; si falta un dato, te lo preguntaré.'
        );

        addChips(quickChips(), (value) => enviar(value));
    };

    const showHelp = () => {
        if (CAPABILITIES.length === 0) {
            addMessage(
                'bot',
                'Tu perfil no tiene acciones habilitadas en este asistente. ' +
                'Si crees que falta un acceso, consulta con un administrador.'
            );
            return;
        }

        const rol = ROLE_LABELS[ROLE] || 'tu perfil';
        const seen = new Set();
        const rows = CAPABILITIES
            .filter((capability) => capability.chip && !seen.has(capability.chip) && seen.add(capability.chip))
            .map((capability) => `<li>${escapeHtml(capability.chip)}</li>`)
            .join('');

        addMessage(
            'bot',
            `En tu perfil (<strong>${escapeHtml(rol)}</strong>) puedo ayudarte con lo siguiente:<br>` +
            `<ul class="ai-help">${rows}</ul>` +
            '<strong>Limitaciones:</strong> solo puedo realizar acciones y consultas disponibles en tu perfil dentro de Clínica Vida Salud. ' +
            'No tengo acceso a información externa ni a temas fuera del sistema (por ejemplo, clima, noticias u otros asuntos no relacionados).'
        );

        addChips(quickChips(), (value) => enviar(value));
    };

    const showFallback = () => {
        const rol = ROLE_LABELS[ROLE] || 'tu perfil';

        addMessage(
            'bot',
            'No puedo ayudarte con esa solicitud porque está fuera de mis funciones programadas como asistente de software médico de Clínica Vida Salud. ' +
            'No respondo consultas externas o ajenas al sistema (por ejemplo, clima, noticias u otros temas no relacionados).<br><br>' +
            `Si lo deseas, puedo asistirte con las tareas disponibles para tu perfil (<strong>${escapeHtml(rol)}</strong>). ` +
            'Escribe <strong>"ayuda"</strong> para ver lo que puedo hacer o elige una opción:'
        );

        addChips(quickChips(), (value) => enviar(value));
    };

    /* Slots ---------------------------------------------------------------- */

    const slotValue = async (capability, key, definition, raw, direct = false) => {
        switch (definition.parse) {
            case 'periodo':
                return { value: detectPeriod(raw, TODAY) };
            case 'estado':
                return { value: detectEstado(raw) };
            case 'estadoRegistro':
                return { value: detectEstadoRegistro(raw) };
            case 'fecha': {
                const periodo = detectPeriod(raw, TODAY);

                return { value: periodo?.tipo === 'dia' ? periodo.desde : null };
            }
            case 'hora':
                return { value: detectHoraEn(raw) };
            case 'motivo': {
                const detected = detectMotivo(raw);

                if (detected) {
                    return { value: detected };
                }

                // Si estamos preguntando por el motivo, la respuesta completa
                // del usuario es válida ("no puede asistir").
                if (direct) {
                    const text = String(raw || '').trim();

                    return { value: text.length >= 3 ? text : null };
                }

                return { value: null };
            }
            case 'monto':
                return { value: detectMonto(raw) };
            case 'metodo': {
                const detected = detectMetodo(raw);

                if (detected) {
                    return { value: detected };
                }

                if (direct) {
                    const text = normalize(raw);

                    if (/^efectivo$|^visa$|^mastercard$/.test(text)) {
                        return { value: text };
                    }
                }

                return { value: null };
            }
            case 'referencia': {
                const detected = detectReferenciaPago(raw);

                if (detected) {
                    return { value: detected };
                }

                if (direct) {
                    const text = String(raw || '').trim();
                    const lowered = normalize(text);

                    if (/^(no|ninguna|ninguno|sin referencia|omitir|saltar)$/.test(lowered)) {
                        return { value: '' };
                    }

                    if (text.length >= 2 && text.length <= 150) {
                        return { value: text };
                    }
                }

                return { value: null };
            }
            case 'formato':
                return { value: detectFormat(raw) };
            case 'reporte':
                return { value: detectReportType(raw) };
            case 'tipoExamen':
                return { value: detectTipoExamen(raw) };
            case 'rol':
                return { value: detectRol(raw) };
            case 'tabla':
                return { value: detectTabla(raw) };
            case 'texto': {
                const text = stripQuery(raw, definition.stop || []);

                return { value: text.length >= 2 ? text : null };
            }
            case 'medico': {
                const query = extractMedicoQuery(raw, definition.strict === true);

                if (!query) {
                    return definition.defaultSelf
                        ? resolveMedico('', { api: apiFetch, role: ROLE, panel: PANEL })
                        : { value: null };
                }

                return resolveMedico(query, { api: apiFetch, role: ROLE, panel: PANEL });
            }
            case 'paciente': {
                const query = extractPacienteQuery(raw);

                return query
                    ? resolvePaciente(query, { api: apiFetch })
                    : { value: null };
            }
            default:
                return { value: null };
        }
    };

    const requirementsOf = (capability, slots) => {
        if (typeof capability.requirements === 'function') {
            return capability.requirements(slots);
        }

        return capability.required || [];
    };

    const applyDefaults = async (capability, slots, candidates) => {
        for (const [key, definition] of Object.entries(capability.slots || {})) {
            if (slots[key]) {
                continue;
            }

            if (definition.defaultValue !== undefined) {
                slots[key] = typeof definition.defaultValue === 'function'
                    ? definition.defaultValue()
                    : definition.defaultValue;
                continue;
            }

            if (definition.defaultToday) {
                slots[key] = todayPeriod();
                continue;
            }

            if (definition.defaultSelf && (ROLE === 'medico' || ROLE === 'recepcionista_medico')) {
                const resolved = await resolveMedico('', { api: apiFetch, role: ROLE, panel: PANEL });

                if (resolved.value) {
                    slots[key] = resolved.value;
                } else if (resolved.candidates) {
                    candidates[key] = resolved.candidates;
                }
            }
        }
    };

    const askSlot = (capability, key) => {
        const definition = capability.slots[key];
        const hint = definition.hint
            ? `<br><small class="ai-hint">${escapeHtml(definition.hint)}</small>`
            : '';

        addMessage(
            'bot',
            `${escapeHtml(definition.ask || '¿Me das ese dato?')}${hint}` +
            '<br><small class="ai-hint">Escribe "cancelar" para empezar de nuevo.</small>'
        );
    };

    const beginChoice = (capability, slots, key, candidates) => {
        state.pending = null;
        state.choice = { cap: capability, slots, key, candidates };
        const definition = capability.slots[key];
        const labels = {
            medico: 'el médico',
            paciente: 'el paciente',
            especialidad: 'la especialidad',
            hora: 'la hora',
            cita: 'la cita',
        };
        const label = definition.label || labels[key] || 'ese dato';

        addMessage(
            'bot',
            `Encontré varias opciones para <strong>${escapeHtml(label)}</strong>. ¿Cuál es?`
        );

        addChips(
            candidates.slice(0, 12).map((candidate) => ({
                label: nameOfCandidate(candidate, key),
                value: candidate,
            })),
            (chosen) => {
                state.choice = null;
                slots[key] = chosen;
                continueWith(capability, slots).catch((error) => {
                    addMessage('bot', `<span class="ai-error">${escapeHtml(errorMessage(error))}</span>`);
                });
            }
        );
    };

    const nameOfCandidate = (candidate, key) => {
        if (key === 'medico') {
            return candidate.nombre_completo
                || [candidate.nombres, candidate.apellidos].filter(Boolean).join(' ')
                || 'Médico';
        }

        if (key === 'paciente') {
            const name = candidate.nombre_completo
                || [candidate.nombres, candidate.apellidos].filter(Boolean).join(' ')
                || 'Paciente';

            return candidate.ci ? `${name} · CI ${candidate.ci}` : name;
        }

        if (key === 'especialidad') {
            return candidate.nombre || 'Especialidad';
        }

        if (key === 'hora') {
            return formatTimeValue(candidate) || String(candidate);
        }

        if (key === 'cita') {
            const paciente = candidate.paciente?.nombre_completo
                || [candidate.paciente?.nombres, candidate.paciente?.apellidos].filter(Boolean).join(' ');

            return `${formatDateNumeric(candidate.fecha)} · ${formatTimeValue(candidate.hora_inicio ?? candidate.hora)} · ${paciente || 'Paciente'}`;
        }

        return candidate.nombre || candidate.codigo || String(candidate);
    };

    const continueWith = async (capability, slots, knownCandidates = {}) => {
        const candidates = { ...knownCandidates };
        await applyDefaults(capability, slots, candidates);

        if (typeof capability.prepare === 'function') {
            const prepared = await capability.prepare({
                api: apiFetch,
                role: ROLE,
                panel: PANEL,
                slots,
                candidates,
                today: TODAY,
            });

            if (prepared?.notice) {
                addMessage('bot', escapeHtml(prepared.notice));
            }

            if (prepared?.stop) {
                if (prepared.message) {
                    addMessage('bot', escapeHtml(prepared.message));
                }

                state.pending = null;
                return;
            }
        }

        const missing = requirementsOf(capability, slots).filter((key) => !slots[key]);

        if (missing.length > 0) {
            const key = missing[0];

            if (candidates[key]) {
                beginChoice(capability, slots, key, candidates[key]);
                return;
            }

            state.pending = { cap: capability, slots, missing };
            askSlot(capability, key);
            return;
        }

        // El usuario mencionó una entidad ambigua (p. ej. "citas de Juan" con
        // varios Juanes): se pregunta aunque el dato fuera opcional.
        const ambiguous = Object.keys(candidates).find((key) => !slots[key]);

        if (ambiguous) {
            beginChoice(capability, slots, ambiguous, candidates[ambiguous]);
            return;
        }

        state.pending = null;
        await execute(capability, slots);
    };

    const startCapability = async (capability, raw) => {
        const slots = {};
        const candidates = {};
        const notFound = {};

        for (const [key, definition] of Object.entries(capability.slots || {})) {
            const result = await slotValue(capability, key, definition, raw);

            if (!result) {
                continue;
            }

            if (result.candidates) {
                candidates[key] = result.candidates;
                continue;
            }

            if (result.value !== null && result.value !== undefined && result.value !== '') {
                slots[key] = result.value;
            }

            if (result.notFound) {
                notFound[key] = result.message;
            }
        }

        // Solo avisamos "no encontrado" cuando el dato era obligatorio: si el
        // usuario mencionó de pasada a un médico que no existe, la consulta
        // general sigue funcionando sin ese filtro.
        requirementsOf(capability, slots)
            .filter((key) => notFound[key])
            .forEach((key) => addMessage('bot', escapeHtml(notFound[key])));

        // Algunas acciones necesitan separar el mensaje en dos partes (por
        // ejemplo "la cita de mañana" vs "al viernes" al reprogramar).
        if (typeof capability.parseOverrides === 'function') {
            const overrides = await capability.parseOverrides(raw, {
                role: ROLE,
                panel: PANEL,
                today: TODAY,
            });

            if (overrides) {
                (overrides.clear || []).forEach((key) => {
                    delete slots[key];
                    delete candidates[key];
                    delete notFound[key];
                });

                Object.assign(slots, overrides.set || {});
            }
        }

        await continueWith(capability, slots, candidates);
    };

    /* Ejecución ------------------------------------------------------------ */

    const errorMessage = (error) => {
        if (error?.code === 'SLOT_TAKEN') {
            return 'Ese horario acaba de ocuparse. Intenta con otro.';
        }

        if (error?.code === 'NOT_ELIGIBLE') {
            return 'La especialidad no está disponible para ese paciente.';
        }

        if (error?.code === 'PATIENT_INACTIVE') {
            return 'El paciente está inactivo y no puede agendar nuevas citas.';
        }

        if (error?.code === 'INVALID_STATE') {
            return error?.message || 'La cita ya no permite esa acción en su estado actual.';
        }

        if (error?.status === 403) {
            return 'Tu perfil no tiene acceso a esa acción.';
        }

        if (error?.status === 404) {
            return 'No encontré ese registro. Puede que ya no esté disponible.';
        }

        const field = Object.values(error?.fields || {})[0];

        return field || error?.message || 'No pude completar la acción en este momento.';
    };

    const runCapability = async (capability, slots, label = 'Consultando') => {
        const thinking = addThinking(label);

        try {
            const [view] = await Promise.all([
                capability.run({
                    api: apiFetch,
                    role: ROLE,
                    panel: PANEL,
                    slots,
                    today: TODAY,
                }),
                delay(thinkingDelay()),
            ]);

            thinking.replaceWith(renderView(view));
        } catch (error) {
            // Mantiene una pausa breve también ante errores para que la respuesta
            // no cambie de forma instantánea.
            await delay(450);
            thinking.replaceWith(
                `<span class="ai-error">${escapeHtml(errorMessage(error))}</span>`
            );
        }
    };

    const askConfirmation = (capability, slots) => {
        const view = typeof capability.confirm === 'function'
            ? capability.confirm({ slots, role: ROLE, panel: PANEL })
            : { title: 'Confirmar acción', items: [] };
        const bubble = addMessage('bot ai-msg-rich', renderView({ kind: 'confirm', ...view }));
        const token = Symbol('confirm');

        state.pending = null;
        state.confirmation = { capability, slots, bubble, token };

        bubble.querySelector('[data-ai-confirm]')?.addEventListener('click', () => {
            if (state.confirmation?.token !== token) {
                return;
            }

            state.confirmation = null;
            bubble.className = 'ai-msg ai-msg-bot';
            bubble.innerHTML = '<p class="ai-muted">Confirmado. Guardando el cambio…</p>';
            runCapability(capability, slots, 'Guardando');
        });

        bubble.querySelector('[data-ai-cancel]')?.addEventListener('click', () => {
            if (state.confirmation?.token !== token) {
                return;
            }

            state.confirmation = null;
            bubble.className = 'ai-msg ai-msg-bot';
            bubble.innerHTML = '<p class="ai-muted">Acción cancelada. No se guardó ningún cambio.</p>';
            scrollToEnd();
        });

        scrollToEnd();
    };

    const discardConfirmation = () => {
        const current = state.confirmation;

        if (!current) {
            return;
        }

        state.confirmation = null;
        current.bubble.className = 'ai-msg ai-msg-bot';
        current.bubble.innerHTML = '<p class="ai-muted">Confirmación descartada. No se guardó ningún cambio.</p>';
    };

    const execute = async (capability, slots) => {
        if (capability.write === true) {
            askConfirmation(capability, slots);
            return;
        }

        await runCapability(
            capability,
            slots,
            capability.id === 'reporte_generar' ? 'Generando' : 'Consultando'
        );
    };

    /* Turnos ---------------------------------------------------------------- */

    const pickCandidate = async (raw) => {
        const choice = state.choice;
        const text = normalize(raw);

        const match = choice.candidates.find((candidate) => {
            const name = normalize(nameOfCandidate(candidate, choice.key));
            const code = normalize(candidate.ci || candidate.codigo || '');

            return name.includes(text) || (code !== '' && code.includes(text));
        });

        if (!match) {
            addMessage('bot', 'No reconocí esa opción. Elige una de la lista o escribe el nombre completo.');
            return;
        }

        state.choice = null;
        choice.slots[choice.key] = match;
        await continueWith(choice.cap, choice.slots);
    };

    const fillPending = async (raw) => {
        const pending = state.pending;
        const key = pending.missing[0];
        const definition = pending.cap.slots[key];
        const result = await slotValue(pending.cap, key, definition, raw, true);

        if (result?.candidates) {
            beginChoice(pending.cap, pending.slots, key, result.candidates);
            return;
        }

        if (result?.notFound) {
            addMessage('bot', escapeHtml(result.message || 'No encontré ese dato. ¿Puedes darme más detalle?'));
            askSlot(pending.cap, key);
            return;
        }

        if (!result || result.value === null || result.value === undefined || result.value === '') {
            addMessage('bot', 'No logré interpretar ese dato.');
            askSlot(pending.cap, key);
            return;
        }

        pending.slots[key] = result.value;
        pending.missing.shift();

        if (pending.missing.length > 0) {
            askSlot(pending.cap, pending.missing[0]);
            return;
        }

        // Volvemos al flujo normal para que `prepare` valide el dato recién
        // escrito (por ejemplo, que la hora siga teniendo cupo).
        const capability = pending.cap;
        state.pending = null;
        await continueWith(capability, pending.slots);
    };

    const process = async (raw) => {
        discardConfirmation();

        const text = normalize(raw);
        const command = text.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

        if (RESET.test(command)) {
            state.pending = null;
            state.choice = null;
            addMessage('bot', 'Listo, empezamos de nuevo. ¿Qué necesitas?');
            return;
        }

        if (HELP.test(command)) {
            showHelp();
            return;
        }

        if (state.choice) {
            await pickCandidate(raw);
            return;
        }

        if (state.pending) {
            await fillPending(raw);
            return;
        }

        if (GREETING.test(command)) {
            greet();
            return;
        }

        const capability = matchCapability(raw, CAPABILITIES);

        if (!capability) {
            showFallback();
            return;
        }

        await startCapability(capability, raw);
    };

    const enviar = async (texto) => {
        const limpio = String(texto || '').trim();

        if (limpio === '' || state.busy) {
            return;
        }

        addMessage('user', escapeHtml(limpio));
        input.value = '';
        state.busy = true;

        try {
            await process(limpio);
        } catch (error) {
            addMessage('bot', `<span class="ai-error">${escapeHtml(errorMessage(error))}</span>`);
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

    /* Dictado por voz (solo transcribe a texto, no se sube audio) ---------- */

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
                addMessage('bot', escapeHtml(mensaje));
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

    // Cierra el modal con Escape (el chat no usa el cierre global de modales).
    modal.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeModal(modal);
        }
    });
}

initAiAssistant();
