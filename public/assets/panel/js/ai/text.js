/**
 * Interpretación de lenguaje natural para Vida IA.
 *
 * No hay modelo de lenguaje detrás: estas funciones normalizan el texto y
 * extraen fechas, estados, formatos y nombres con reglas explícitas. Todo se
 * resuelve en el navegador; las entidades (paciente/médico) se confirman
 * contra la API antes de usarlas.
 */

const MONTHS = {
    enero: 0,
    febrero: 1,
    marzo: 2,
    abril: 3,
    mayo: 4,
    junio: 5,
    julio: 6,
    agosto: 7,
    septiembre: 8,
    setiembre: 8,
    octubre: 9,
    noviembre: 10,
    diciembre: 11,
};

const WEEKDAYS = {
    domingo: 0,
    lunes: 1,
    martes: 2,
    miercoles: 3,
    miércoles: 3,
    jueves: 4,
    viernes: 5,
    sabado: 6,
    sábado: 6,
};

const MONTH_NAMES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export const ESTADOS_CITA = ['programada', 'confirmada', 'atendida', 'cancelada', 'inasistencia'];

export const REPORT_TYPES = [
    'citas',
    'citas-por-medico',
    'citas-por-especialidad',
    'citas-por-estado',
    'pacientes',
    'asistencia',
    'agenda-diaria',
];

/** Minúsculas, sin tildes y con espacios colapsados. */
export function normalize(value) {
    return String(value ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

const pad = (value) => String(value).padStart(2, '0');

export function isoFromDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        return null;
    }

    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDay(value) {
    if (!value) {
        return null;
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }

    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);

    if (!match) {
        return null;
    }

    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));

    return Number.isNaN(date.getTime()) ? null : date;
}

export function addDaysIso(iso, days) {
    const date = parseDay(iso) || new Date();
    date.setDate(date.getDate() + Number(days || 0));

    return isoFromDate(date);
}

function makeRange(desde, hasta, etiqueta) {
    return {
        desde,
        hasta,
        etiqueta,
        tipo: desde === hasta ? 'dia' : 'rango',
    };
}

function monthRange(year, month, etiqueta) {
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);

    return makeRange(isoFromDate(first), isoFromDate(last), etiqueta);
}

function singleDay(date, etiqueta) {
    const iso = isoFromDate(date);

    return makeRange(iso, iso, etiqueta);
}

function nextWeekday(today, weekday) {
    let diff = (weekday - today.getDay() + 7) % 7;
    const date = new Date(today);

    if (diff === 0) {
        diff = 0;
    }

    date.setDate(date.getDate() + diff);

    return date;
}

/**
 * Detecta un día o un rango en el texto.
 *
 * @returns {{desde: string, hasta: string, etiqueta: string, tipo: 'dia'|'rango'}|null}
 */
export function detectPeriod(raw, todayValue) {
    const text = normalize(raw);
    const today = parseDay(todayValue) || new Date();

    const isoMatches = [...text.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)];

    if (isoMatches.length >= 2) {
        return makeRange(
            isoMatches[0][0],
            isoMatches[1][0],
            `del ${isoMatches[0][0]} al ${isoMatches[1][0]}`
        );
    }

    if (isoMatches.length === 1) {
        return makeRange(isoMatches[0][0], isoMatches[0][0], `del ${isoMatches[0][0]}`);
    }

    const range = text.match(
        /\b(?:del?\s+)?(\d{1,2})(?:\s+de\s+([a-z]+))?\s+(?:al|hasta)\s+(\d{1,2})(?:\s+de\s+([a-z]+))?/
    );

    if (range) {
        const firstMonth = MONTHS[range[2] || ''] ?? MONTHS[range[4] || ''];
        const lastMonth = MONTHS[range[4] || ''] ?? MONTHS[range[2] || ''];

        if (firstMonth !== undefined || lastMonth !== undefined) {
            const monthA = firstMonth ?? lastMonth;
            const monthB = lastMonth ?? firstMonth;
            const from = new Date(today.getFullYear(), monthA, Number(range[1]));
            const to = new Date(today.getFullYear(), monthB, Number(range[3]));

            return makeRange(
                isoFromDate(from),
                isoFromDate(to),
                `del ${range[1]} al ${range[3]} de ${MONTH_NAMES[monthA]}`
            );
        }
    }

    const single = text.match(/\b(?:del?\s+)?(\d{1,2})\s+de\s+([a-z]+)/);

    if (single && MONTHS[single[2]] !== undefined) {
        const date = new Date(today.getFullYear(), MONTHS[single[2]], Number(single[1]));

        return singleDay(date, `del ${single[1]} de ${MONTH_NAMES[MONTHS[single[2]]]}`);
    }

    const monthOnly = text.match(
        /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/
    );

    if (monthOnly) {
        const month = MONTHS[monthOnly[1]];

        return monthRange(today.getFullYear(), month, `de ${MONTH_NAMES[month]}`);
    }

    if (/\bpasado manana\b|\bpasado mañana\b/.test(text)) {
        return singleDay(addDaysDate(today, 2), 'de pasado mañana');
    }

    if (/\bmanana\b|\bmañana\b/.test(text)) {
        return singleDay(addDaysDate(today, 1), 'de mañana');
    }

    if (/\banteayer\b|\bantes de ayer\b/.test(text)) {
        return singleDay(addDaysDate(today, -2), 'de anteayer');
    }

    if (/\bayer\b/.test(text)) {
        return singleDay(addDaysDate(today, -1), 'de ayer');
    }

    if (/\bsemana pasada\b|\bla semana pasada\b/.test(text)) {
        const monday = startOfWeek(today);
        monday.setDate(monday.getDate() - 7);
        const sunday = addDaysDate(monday, 6);

        return makeRange(isoFromDate(monday), isoFromDate(sunday), 'de la semana pasada');
    }

    if (/\bultima semana\b|\bultimos 7 dias\b|\bultimos siete dias\b/.test(text)) {
        return makeRange(addDaysIso(isoFromDate(today), -6), isoFromDate(today), 'de los últimos 7 días');
    }

    if (/\b(proxima|siguiente) semana\b/.test(text)) {
        const monday = startOfWeek(today);
        monday.setDate(monday.getDate() + 7);
        const sunday = addDaysDate(monday, 6);

        return makeRange(isoFromDate(monday), isoFromDate(sunday), 'de la próxima semana');
    }

    if (/\besta semana\b|\bsemana\b/.test(text)) {
        const monday = startOfWeek(today);
        const sunday = addDaysDate(monday, 6);

        return makeRange(isoFromDate(monday), isoFromDate(sunday), 'de esta semana');
    }

    if (/\bmes pasado\b/.test(text)) {
        const date = new Date(today.getFullYear(), today.getMonth() - 1, 1);

        return monthRange(date.getFullYear(), date.getMonth(), `de ${MONTH_NAMES[date.getMonth()]}`);
    }

    if (/\b(proximo|siguiente) mes\b/.test(text)) {
        const date = new Date(today.getFullYear(), today.getMonth() + 1, 1);

        return monthRange(date.getFullYear(), date.getMonth(), `de ${MONTH_NAMES[date.getMonth()]}`);
    }

    if (/\beste mes\b|\bdel mes\b|\bmes\b|\bmensual\b/.test(text)) {
        return monthRange(today.getFullYear(), today.getMonth(), 'del mes actual');
    }

    if (/\bhoy\b|\bdel dia\b|\bdia de hoy\b/.test(text)) {
        return singleDay(today, 'de hoy');
    }

    const weekday = text.match(/\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/);

    if (weekday) {
        const date = nextWeekday(today, WEEKDAYS[weekday[1]]);

        return singleDay(date, `del ${weekday[1]}`);
    }

    return null;
}

function addDaysDate(date, days) {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + Number(days || 0));

    return copy;
}

function startOfWeek(date) {
    const copy = new Date(date);
    const offset = (copy.getDay() + 6) % 7;
    copy.setDate(copy.getDate() - offset);

    return copy;
}

/** Devuelve hoy si el texto no menciona una fecha. */
export function periodOrDefault(text, todayValue) {
    return detectPeriod(text, todayValue) || {
        desde: todayValue,
        hasta: todayValue,
        etiqueta: 'de hoy',
        tipo: 'dia',
    };
}

export function detectEstado(raw) {
    const text = normalize(raw);

    if (/\binasistencias?\b/.test(text)) return 'inasistencia';
    if (/\bcancelad[ao]s?\b/.test(text)) return 'cancelada';
    if (/\batendid[ao]s?\b/.test(text)) return 'atendida';
    if (/\bconfirmad[ao]s?\b/.test(text)) return 'confirmada';
    if (/\bprogramad[ao]s?\b/.test(text)) return 'programada';

    return null;
}

/** Activo/inactivo para catálogos (usuarios, médicos, exámenes). */
export function detectEstadoRegistro(raw) {
    const text = normalize(raw);

    if (/\binactivos?\b|\bdeshabilitad[ao]s?\b/.test(text)) return 'inactivo';
    if (/\bactivos?\b|\bhabilitad[ao]s?\b/.test(text)) return 'activo';

    return null;
}

export function detectFormat(raw) {
    const text = normalize(raw);

    // Tolera transcripciones imperfectas de "CSV" por voz: csv, csb, ccb, ssb...
    if (/\b[cs][cs][bv]\b/.test(text)) return 'csv';
    if (/\bpdf\b/.test(text)) return 'pdf';

    return null;
}

export function detectReportType(raw) {
    const text = normalize(raw);

    if (/por\s+medicos?\b/.test(text)) return 'citas-por-medico';
    if (/por\s+especialidad/.test(text)) return 'citas-por-especialidad';
    if (/por\s+estados?\b/.test(text)) return 'citas-por-estado';
    if (/\basistencia\b|\binasistencia\b/.test(text)) return 'asistencia';
    if (/\bagenda\b/.test(text)) return 'agenda-diaria';
    if (/\bpacientes?\b/.test(text) && !/\bcitas?\b/.test(text)) return 'pacientes';
    if (/\bcitas?\b|\breportes?\b/.test(text)) return 'citas';

    return null;
}

/**
 * Detecta una hora concreta ("10:30", "a las 9", "3 de la tarde", "15 hs").
 * Devuelve HH:MM en formato 24 h o null si el texto no trae una hora.
 */
export function detectHora(raw) {
    const text = normalize(raw);
    const evening = /\b(?:tarde|noche)\b/.test(text);
    const ajustar = (hours) => (evening && hours < 12 ? hours + 12 : hours);

    const colon = text.match(/\b(\d{1,2}):(\d{2})\b/);

    if (colon) {
        const hours = ajustar(Number(colon[1]));
        const minutes = Number(colon[2]);

        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
            return `${pad(hours)}:${pad(minutes)}`;
        }
    }

    const meridiem = text.match(/\b(?:a\s+las?\s+)?(\d{1,2})\s*(am|pm|a\.?\s*m\.?|p\.?\s*m\.?)\b/);

    if (meridiem) {
        let hours = Number(meridiem[1]);
        const suffix = meridiem[2].replace(/[^ap]/g, '');

        if (suffix.startsWith('p') && hours < 12) {
            hours += 12;
        }

        if (suffix.startsWith('a') && hours === 12) {
            hours = 0;
        }

        if (hours >= 0 && hours <= 23) {
            return `${pad(hours)}:00`;
        }
    }

    const explicit = text.match(/\b(?:a\s+las?\s+)(\d{1,2})\b/);

    if (explicit) {
        const hours = ajustar(Number(explicit[1]));

        if (hours >= 0 && hours <= 23) {
            return `${pad(hours)}:00`;
        }
    }

    // "la cita de las 10" (hora actual de una cita que se va a mover).
    const desde = text.match(/\bde\s+las?\s+(\d{1,2})\b/);

    if (desde) {
        const hours = ajustar(Number(desde[1]));

        if (hours >= 0 && hours <= 23) {
            return `${pad(hours)}:00`;
        }
    }

    const suffix = text.match(/\b(\d{1,2})\s*(?:hs|hrs|horas)\b/);

    if (suffix) {
        const hours = ajustar(Number(suffix[1]));

        if (hours >= 0 && hours <= 23) {
            return `${pad(hours)}:00`;
        }
    }

    const tarde = text.match(/\b(\d{1,2})\s+de\s+la\s+(?:tarde|noche)\b/);

    if (tarde) {
        const hours = Number(tarde[1]) + 12;

        if (hours >= 0 && hours <= 23) {
            return `${pad(hours)}:00`;
        }
    }

    return null;
}

/** Como detectHora, pero acepta la respuesta suelta "4" cuando ya preguntamos la hora. */
export function detectHoraEn(raw) {
    const text = normalize(raw);
    const direct = detectHora(text);

    if (direct) {
        return direct;
    }

    if (/^\d{1,2}(?::\d{2})?$/.test(text)) {
        return detectHora(`a las ${text}`);
    }

    return null;
}

/** Extrae el motivo cuando el usuario lo escribe tras "porque", "motivo", etc. */
export function detectMotivo(raw) {
    const text = normalize(raw);
    const match = text.match(/\b(?:porque|motivo|debido a|ya que|pues)\b[:\s]+(.+)$/);

    if (!match) {
        return null;
    }

    const motivo = match[1].replace(/[.,;]+$/, '').trim();

    return motivo.length >= 3 ? motivo : null;
}

/**
 * Separa "mueve la cita del viernes al lunes a las 3" en la parte que describe
 * la cita actual y la que describe el destino. El corte se hace en el último
 * conector ("al", "a las", "para el/la") que vaya seguido de una fecha u hora,
 * para no romper frases como "la cita de María para el lunes".
 *
 * @returns {{actual: string, nueva: string}} `actual` vacío si no hay destino.
 */
export function splitReprogramacion(raw, todayValue) {
    const text = normalize(raw);
    const markers = [...text.matchAll(/\b(?:al|a\s+las?|para\s+el|para\s+la|para)\s+/g)];
    const candidates = markers
        .map((marker) => ({
            actual: text.slice(0, marker.index).trim(),
            nueva: text.slice(marker.index + marker[0].length).trim(),
        }))
        .filter((candidate) => candidate.actual !== '' && candidate.nueva !== '');

    // El destino es lo último que se menciona: buscamos desde el final el
    // primer tramo con fecha y, si no hay, el primero con hora.
    const conPeriodo = [...candidates]
        .reverse()
        .find((candidate) => detectPeriod(candidate.nueva, todayValue) !== null);

    if (conPeriodo) {
        return conPeriodo;
    }

    const conHora = [...candidates]
        .reverse()
        .find((candidate) => detectHoraEn(candidate.nueva) !== null);

    return conHora || { actual: '', nueva: text };
}

export function detectTipoExamen(raw) {
    const text = normalize(raw);

    if (/\blaboratorio\b/.test(text)) return 'laboratorio';
    if (/\bimagen\b|\brayos\b|\becografia\b/.test(text)) return 'imagen';
    if (/\botro\b/.test(text)) return 'otro';

    return null;
}

export function detectRol(raw) {
    const text = normalize(raw);

    if (/recepcion(ista)?\s+medic/.test(text)) return 'recepcionista_medico';
    if (/super\s*admin/.test(text)) return 'super_admin';
    if (/\brecepcion(ista)?\b/.test(text)) return 'recepcionista';
    if (/\bmedicos?\b/.test(text)) return 'medico';
    if (/\badmins?\b|\badministrador/.test(text)) return 'admin';
    if (/\bpacientes?\b/.test(text)) return 'paciente';

    return null;
}

export function detectTabla(raw) {
    const text = normalize(raw);
    const tablas = [
        'usuarios', 'pacientes', 'medicos', 'especialidades', 'horarios',
        'citas', 'fichas', 'pagos', 'examenes_laboratorio', 'consultas',
        'recetas', 'ordenes', 'documentos',
    ];

    for (const tabla of tablas) {
        const singular = tabla.replace(/s$/, '');

        if (text.includes(tabla) || text.includes(singular)) {
            return tabla;
        }
    }

    return null;
}

const BASE_STOP = new Set([
    'hola', 'buenas', 'buenos', 'dias', 'tardes', 'noches', 'por', 'favor',
    'gracias', 'muestrame', 'muestra', 'mostrar', 'dame', 'busca', 'buscar',
    'buscame', 'consulta', 'consultar', 'consultame', 'ver', 'veamos', 'listar',
    'lista', 'listado', 'reporte', 'reportes', 'genera', 'generame', 'generar',
    'hazme', 'hacer', 'necesito', 'quiero', 'sabes', 'puedes', 'podrias',
    'ayuda', 'ayudame', 'informacion', 'info', 'datos', 'detalle', 'detalles',
    'del', 'de', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al',
    'a', 'en', 'para', 'que', 'cuales', 'cuantos', 'cuantas', 'como', 'esta',
    'este', 'hoy', 'manana', 'ayer', 'semana', 'mes', 'anio', 'ano', 'pasada',
    'pasado', 'ultima', 'ultimo', 'ultimos', 'ultimas', 'dia', 'dias', 'pdf',
    'csv', 'activo', 'activos', 'activa', 'activas', 'inactivo', 'inactivos',
    'programada', 'programadas', 'confirmada', 'confirmadas', 'atendida',
    'atendidas', 'cancelada', 'canceladas', 'inasistencia', 'inasistencias',
    'estado', 'estados', 'total', 'todos', 'todas', 'cual', 'cuando', 'donde',
    'me', 'mi', 'mis', 'te', 'se', 'es', 'son', 'hay', 'con', 'sin', 'y', 'o',
]);

/**
 * Limpia palabras de mando para quedarse con el nombre/CI consultado.
 */
export function stripQuery(raw, extraStop = []) {
    const stop = new Set([...BASE_STOP, ...extraStop]);

    return normalize(raw)
        .split(/[^a-z0-9-]+/)
        .filter((token) => token !== '' && !stop.has(token))
        .join(' ')
        .trim();
}

const PACIENTE_STOP = [
    'paciente', 'pacientes', 'ci', 'cedula', 'documento', 'nombre', 'nombres',
    'apellido', 'apellidos', 'senor', 'senora', 'sr', 'sra', 'registrado',
    'registrada', 'atiende', 'atendido', 'historial', 'historia', 'historias',
    'clinica', 'clinicas', 'diagnostico', 'diagnosticos', 'tratamiento',
    'consulta', 'consultas', 'reconsulta', 'reconsultas', 'turno', 'turnos',
    'atencion', 'atenciones', 'cita', 'citas', 'ficha', 'fichas',
    'medico', 'medicos', 'medica', 'doctor', 'doctora', 'doctores', 'especialidad',
    'especialidades', 'usuario', 'usuarios', 'pago', 'pagos',
    'examen', 'examenes', 'horario', 'horarios', 'agenda', 'auditoria',
    'agendar', 'agendame', 'reservar', 'reserva', 'crear', 'crea', 'registrar',
    'registra', 'nueva', 'nuevo', 'hora', 'horas', 'manana', 'pasado', 'hoy',
    'tarde', 'noche', 'am', 'pm', 'porque', 'motivo', 'lunes', 'martes',
    'miercoles', 'jueves', 'viernes', 'sabado', 'domingo',
    'cancela', 'cancelar', 'anula', 'anular', 'elimina', 'eliminar',
    'reprograma', 'reprogramar', 'mueve', 'mover', 'cambia', 'cambiar',
    'no', 'puede', 'pueden', 'asistir', 'asistira', 'tiene', 'tienen',
    'viaje', 'viajara', 'enfermo', 'enferma', 'personal', 'personales',
    'trabajo', 'motivos', 'imprevisto', 'emergencia', 'salud',
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'setiembre', 'octubre', 'noviembre', 'diciembre',
];

const NAME_STOP = new Set([
    ...PACIENTE_STOP,
    'dr', 'dra', 'con', 'del', 'de', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
    'para', 'que', 'por', 'favor', 'y', 'o', 'a', 'al', 'en', 'su', 'sus', 'mi',
    'mis', 'del', 'se', 'es', 'son', 'hay', 'quiero', 'necesito', 'puedes',
    'podrias', 'dame', 'busca', 'buscar', 'buscame',
]);

/** Limpia el nombre dejando solo tokens que puedan ser nombres o apellidos. */
function cleanName(raw) {
    const tokens = normalize(raw)
        .split(/[^a-z0-9-]+/)
        .filter((token) => token !== '' && !NAME_STOP.has(token) && !/^\d{1,3}$/.test(token));

    const name = tokens.join(' ');

    return name.length >= 3 ? name : null;
}

const MEDICO_STOP = [
    'medico', 'medicos', 'medica', 'doctor', 'doctora', 'dr', 'dra', 'agenda',
    'horario', 'horarios', 'disponibilidad', 'atiende', 'trabaja', 'citas',
    'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo',
    'hoy', 'manana', 'tarde', 'noche', 'hora', 'horas',
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'setiembre', 'octubre', 'noviembre', 'diciembre',
];

export function extractPacienteQuery(raw) {
    const full = normalize(raw);
    // El motivo ("porque no puede asistir") no forma parte del nombre.
    const text = full.split(/\b(?:porque|motivo|debido a|ya que|pues)\b/)[0].trim();
    const ci = text.match(/\b\d{5,10}(?:-[0-9a-z]{1,2})?\b/);

    if (ci) {
        return ci[0];
    }

    // "agenda una cita para María con el Dr. Pérez": el paciente viene marcado
    // por "para" o "paciente" y el médico aparece después. Cortamos el bloque
    // en el primer conector para no mezclar ambos nombres.
    const marked = text.match(
        /\b(?:para|paciente|a nombre de)\s+(?:el|la|los|las|un|una)?\s*([a-z][a-z\s]{1,40})/
    );

    if (marked) {
        const rawSegment = marked[1].trim();

        if (/^(?:dr|dra|doctor|doctora|medico|medica)\b/.test(rawSegment)) {
            return null;
        }

        const segment = rawSegment.split(/\s+(?:con|de|del|el|la|los|las|para|que|por|a)\s+/)[0];
        const name = cleanName(segment);

        if (name) {
            return name;
        }
    }

    // Si el mensaje habla de un médico, no intentamos adivinar un paciente.
    if (/\b(dr|dra|doctor|doctora|medico|medica)\b/.test(text)) {
        return null;
    }

    return cleanName(stripQuery(text, PACIENTE_STOP));
}

export function extractMedicoQuery(raw, strict = false) {
    const text = normalize(raw);
    const doctor = text.match(/\b(?:dr|dra|doctor|doctora)\.?\s+([a-z]+(?:\s+[a-z]+){0,3})/);

    if (doctor) {
        return stripQuery(doctor[1], MEDICO_STOP) || null;
    }

    if (strict && !/\b(medico|medica|doctor|doctora|dr|dra)\b/.test(text)) {
        return null;
    }

    const query = stripQuery(text, MEDICO_STOP)
        .split(' ')
        .filter((token) => token !== '' && !/^\d{1,3}$/.test(token))
        .join(' ');

    return query.length >= 3 ? query : null;
}

/** Nombres y CI que el usuario pudo dictar por voz sin tildes. */
export function sameText(a, b) {
    return normalize(a).includes(normalize(b));
}

export function detectMonto(raw) {
    const text = String(raw || '').toLowerCase().replace(',', '.');
    const patterns = [
        /\b(?:bs\.?|bob|bolivianos?)\s*(\d{1,6}(?:\.\d{1,2})?)\b/,
        /\b(\d{1,6}(?:\.\d{1,2})?)\s*(?:bs\.?|bob|bolivianos?)\b/,
        /\b(?:monto|pago|cobro|cobra(?:r)?|paga(?:r)?|importe|por)\s*(?:de|por)?\s*(\d{1,6}(?:\.\d{1,2})?)\b/,
    ];

    for (const pattern of patterns) {
        const match = text.match(pattern);

        if (!match) {
            continue;
        }

        const value = Number.parseFloat(match[1]);

        if (Number.isFinite(value) && value > 0) {
            return value.toFixed(2);
        }
    }

    return null;
}

export function detectMetodo(raw) {
    const text = normalize(raw);

    if (/\befectivo\b/.test(text)) return 'efectivo';
    if (/\bvisa\b/.test(text)) return 'visa';
    if (/\bmaster(card)?\b/.test(text)) return 'mastercard';
    if (/\btarjeta\b/.test(text)) return 'visa';

    return null;
}

export function detectReferenciaPago(raw) {
    const text = String(raw || '');
    const match = text.match(/\b(?:ref(?:erencia)?|comprobante|recibo|voucher)\s*(?:es|:)?\s*([A-Za-z0-9._-]{3,40})/i);

    return match ? match[1] : null;
}
