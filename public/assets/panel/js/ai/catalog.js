/**
 * Catálogo de capacidades de Vida IA.
 *
 * Cada capacidad declara:
 *  - `menu`: claves del sidebar que la habilitan (el sidebar es la fuente de
 *    verdad; si un perfil no ve esa sección, tampoco puede pedirla a la IA).
 *  - `roles`: refuerzo explícito para no depender solo del menú.
 *  - `slots`: datos que se extraen del mensaje; si falta uno obligatorio, la
 *    conversación lo pregunta.
 *  - `run`: consulta real contra la API con la sesión del usuario.
 *
 * Las escrituras (crear/editar/anular) llegan en la Fase 2 con confirmación.
 * Mientras tanto, todo lo de aquí es lectura y descargas.
 */

import { apiFetch, formatDateTime, formatDateNumeric, formatMoney } from '../app.js';
import {
    addDaysIso,
    detectHoraEn,
    detectPeriod,
    normalize,
    splitReprogramacion,
} from './text.js';

export const ROLE_LABELS = {
    super_admin: 'Super administrador',
    admin: 'Administrador',
    recepcionista: 'Recepción',
    recepcionista_medico: 'Recepción médica',
    medico: 'Médico',
};

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const enc = (params) => {
    const query = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
        if (value !== null && value !== undefined && value !== '') {
            query.set(key, String(value));
        }
    });

    return query.toString();
};

function linksFor(role) {
    if (role === 'medico') {
        return {
            citas: '/medico/agenda',
            agenda: '/medico/agenda',
            pacientes: '/medico/pacientes',
            pagos: '/medico/pagos',
            examenes: null,
            consultas: '/medico/consultas',
        };
    }

    if (role === 'recepcionista' || role === 'recepcionista_medico') {
        return {
            citas: '/recepcion/citas',
            agenda: '/recepcion/agenda',
            pacientes: '/recepcion/pacientes',
            fichas: '/recepcion/fichas',
            pagos: '/recepcion/pagos',
            examenes: '/recepcion/examenes',
            reconsultas: '/recepcion/reconsultas',
        };
    }

    return {
        citas: '/admin/citas',
        medicos: '/admin/medicos',
        especialidades: '/admin/especialidades',
        horarios: '/admin/horarios',
        usuarios: '/admin/usuarios',
        auditoria: '/admin/auditoria',
        reportes: '/admin/reportes',
        examenes: '/admin/examenes',
        dashboard: '/admin',
    };
}

function patientName(patient) {
    return patient?.nombre_completo
        || [patient?.nombres, patient?.apellidos].filter(Boolean).join(' ')
        || '—';
}

function doctorName(doctor) {
    return doctor?.nombre_completo
        || [doctor?.nombres, doctor?.apellidos].filter(Boolean).join(' ')
        || '—';
}

function hora(value) {
    return String(value || '').slice(0, 5);
}

/** Especialidades activas del médico, tal como las devuelve /api/medicos/{id}. */
async function especialidadesActivas(api, medicoId) {
    const { data } = await api(`/api/medicos/${medicoId}`);
    const especialidades = Array.isArray(data?.especialidades) ? data.especialidades : [];

    return especialidades.filter((especialidad) => (especialidad.estado ?? 'activo') === 'activo');
}

/** Horas libres de un médico en una fecha concreta (canal recepción). */
async function cuposLibres(api, medicoId, fecha) {
    const { data } = await api(`/api/disponibilidad?${enc({ medico: medicoId, fecha, canal: 'recepcion' })}`);
    const slots = Array.isArray(data?.slots) ? data.slots : [];

    return slots
        .filter((slot) => slot.disponible !== false)
        .map((slot) => hora(slot.hora));
}

/** 03:00 → 15:00, para cuando el usuario dice "a las 3" sin aclarar tarde. */
function sumarDoce(value) {
    const [hours, minutes] = hora(value).split(':').map(Number);

    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
        return null;
    }

    return `${String((hours + 12) % 24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function citasView(citas, title, subtitle, role, total) {
    const links = linksFor(role);

    return {
        kind: 'table',
        title,
        subtitle,
        columns: ['Hora', 'Paciente', 'Médico', 'Especialidad', 'Estado'],
        rows: (citas || []).map((cita) => [
            { time: cita.hora_inicio ?? cita.hora ?? '' },
            patientName(cita.paciente),
            doctorName(cita.medico),
            cita.especialidad?.nombre ?? '—',
            { badge: cita.estado },
        ]),
        total: total ?? (citas || []).length,
        href: links.citas,
        hrefLabel: 'Abrir Citas',
        empty: 'No hay citas para ese filtro.',
    };
}

/**
 * Resuelve un médico por nombre respetando el alcance del perfil.
 *
 * @returns {Promise<{value?: object, candidates?: object[], notFound?: boolean, message?: string}>}
 */
export async function resolveMedico(query, { api = apiFetch, role, panel }) {
    const self = role === 'medico'
        ? { id: Number(panel?.medicoId) || 0, nombre_completo: panel?.name || 'Mi agenda' }
        : null;

    if (role === 'medico') {
        if (!query || normalize(self.nombre_completo).includes(normalize(query))) {
            return { value: self };
        }

        return { value: self, notFound: true, message: 'Solo puedes consultar tu propia agenda.' };
    }

    if (role === 'recepcionista_medico') {
        const ids = (panel?.medicoIds || []).map((id) => Number(id)).filter((id) => id > 0);
        const detalle = await Promise.all(
            ids.map((id) => api(`/api/medicos/${id}`).then((res) => res.data).catch(() => null))
        );
        const disponibles = detalle.filter(Boolean);

        if (disponibles.length === 0) {
            return {
                notFound: true,
                message: 'No tienes médicos asignados. Pide a un administrador que asocie uno a tu cuenta.',
            };
        }

        if (!query) {
            return disponibles.length === 1 ? { value: disponibles[0] } : { candidates: disponibles };
        }

        const matches = disponibles.filter((medico) => doctorName(medico).toLowerCase().includes(query.toLowerCase()));

        if (matches.length === 1) {
            return { value: matches[0] };
        }

        if (matches.length > 1) {
            return { candidates: matches };
        }

        return { notFound: true, message: 'No encontré a ese médico entre los que tienes asignados.' };
    }

    const { data } = await api(`/api/medicos?${enc({ q: query || '', per_page: 50 })}`);
    const medicos = Array.isArray(data) ? data : [];

    if (!query) {
        return medicos.length === 0
            ? { notFound: true, message: 'No hay médicos activos para elegir.' }
            : { candidates: medicos };
    }

    if (medicos.length === 1) {
        return { value: medicos[0] };
    }

    if (medicos.length > 1) {
        return { candidates: medicos };
    }

    return { notFound: true, message: 'No encontré a ese médico. Prueba con el apellido.' };
}

/**
 * Resuelve un paciente por nombre o CI.
 */
export async function resolvePaciente(query, { api = apiFetch } = {}) {
    const { data } = await api(`/api/pacientes?${enc({ q: query, per_page: 10 })}`);
    const pacientes = Array.isArray(data) ? data : [];

    if (pacientes.length === 1) {
        return { value: pacientes[0] };
    }

    if (pacientes.length > 1) {
        return { candidates: pacientes };
    }

    return { notFound: true, message: 'No encontré a ese paciente. Prueba con la CI o el apellido completo.' };
}

export const CAPABILITIES = [
    {
        id: 'dashboard_admin',
        menu: ['dashboard'],
        roles: ['admin', 'super_admin'],
        chip: 'Resumen de hoy',
        triggers: [/resumen/, /dashboard/, /metricas/, /estadisticas/, /como (va|esta) (el )?dia/],
        slots: {},
        run: async ({ api }) => {
            const { data } = await api('/api/dashboard/admin');

            return {
                kind: 'stats',
                title: 'Resumen de hoy',
                items: [
                    { label: 'Citas hoy', value: data.citas_hoy ?? 0 },
                    { label: 'Programadas', value: data.programadas ?? 0 },
                    { label: 'Confirmadas', value: data.confirmadas ?? 0 },
                    { label: 'Atendidas', value: data.atendidas ?? 0 },
                    { label: 'Inasistencias', value: data.inasistencias ?? 0 },
                    { label: 'Tasa de asistencia', value: `${data.tasa_asistencia ?? 0}%` },
                    { label: 'Pacientes', value: data.total_pacientes ?? 0 },
                    { label: 'Médicos', value: data.total_medicos ?? 0 },
                ],
                href: linksFor('admin').dashboard,
                hrefLabel: 'Abrir Dashboard',
            };
        },
    },
    {
        id: 'dashboard_medico',
        menu: ['dashboard'],
        roles: ['medico'],
        chip: 'Mi resumen de hoy',
        triggers: [/resumen/, /dashboard/, /metricas/, /estadisticas/, /como (va|esta) (el )?dia/],
        slots: {},
        run: async ({ api }) => {
            const { data } = await api('/api/dashboard/medico');

            return {
                kind: 'stats',
                title: 'Mi resumen de hoy',
                subtitle: data.fecha,
                items: [
                    { label: 'Citas hoy', value: data.citas_hoy ?? 0 },
                    { label: 'En espera', value: data.en_espera ?? 0 },
                    { label: 'Atendidas', value: data.atendidas ?? 0 },
                    { label: 'Próximas', value: data.proximas ?? 0 },
                    { label: 'Inasistencias', value: data.inasistencias ?? 0 },
                ],
                table: {
                    columns: ['Hora', 'Paciente', 'Estado'],
                    rows: (data.agenda || []).map((cita) => [
                        { time: cita.hora },
                        cita.paciente ?? '—',
                        { badge: cita.estado },
                    ]),
                    empty: 'No tienes citas agendadas para hoy.',
                },
                href: '/medico',
                hrefLabel: 'Abrir Dashboard',
            };
        },
    },
    {
        id: 'dashboard_recepcion',
        menu: ['dashboard'],
        roles: ['recepcionista', 'recepcionista_medico'],
        chip: 'Resumen de hoy',
        triggers: [/resumen/, /dashboard/, /metricas/, /estadisticas/, /como (va|esta) (el )?dia/],
        slots: {},
        run: async ({ api, role, today }) => {
            const { data } = await api(`/api/citas?${enc({
                desde: today,
                hasta: today,
                per_page: 100,
                sort: 'hora',
                direction: 'asc',
            })}`);

            const citas = Array.isArray(data) ? data : [];
            const contar = (estado) => citas.filter((cita) => cita.estado === estado).length;

            return {
                kind: 'stats',
                title: 'Resumen de hoy',
                subtitle: formatDateNumeric(today),
                items: [
                    { label: 'Citas hoy', value: citas.length },
                    { label: 'En espera', value: contar('confirmada') },
                    { label: 'Atendidas', value: contar('atendida') },
                    { label: 'Programadas', value: contar('programada') },
                    { label: 'Inasistencias', value: contar('inasistencia') },
                    { label: 'Canceladas', value: contar('cancelada') },
                ],
                table: {
                    columns: ['Hora', 'Paciente', 'Médico', 'Estado'],
                    rows: citas.slice(0, 8).map((cita) => [
                        { time: cita.hora_inicio ?? cita.hora ?? '' },
                        patientName(cita.paciente),
                        doctorName(cita.medico),
                        { badge: cita.estado },
                    ]),
                    total: citas.length,
                    empty: 'No hay citas registradas para hoy.',
                },
                href: linksFor(role).agenda || linksFor(role).citas,
                hrefLabel: 'Abrir Agenda',
            };
        },
    },
    {
        id: 'citas_listar',
        menu: ['citas', 'agenda', 'dashboard', 'consultas'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Citas de hoy',
        example: 'citas de hoy',
        triggers: [/citas?/, /consultas?/, /atenciones?/, /turnos?/],
        priority: 12,
        slots: {
            periodo: { parse: 'periodo', ask: '¿De qué fecha o período?', hint: 'hoy, mañana, esta semana, del 1 al 15 de noviembre' },
            estado: { parse: 'estado', ask: '¿Qué estado? programada, confirmada, atendida, cancelada o inasistencia' },
            medico: { parse: 'medico', ask: '¿De qué médico?', strict: true },
            paciente: { parse: 'paciente', ask: '¿De qué paciente? Dame el nombre o la CI.' },
        },
        run: async ({ api, role, slots, today }) => {
            const periodo = slots.periodo || { desde: today, hasta: today, etiqueta: 'de hoy' };

            if (slots.paciente) {
                const query = enc({ desde: periodo.desde, hasta: periodo.hasta, estado: slots.estado });

                const { data } = await api(`/api/pacientes/${slots.paciente.id}/historial?${query}`);

                return citasView(
                    data.citas || [],
                    `Citas de ${patientName(slots.paciente)}`,
                    periodo.etiqueta,
                    role
                );
            }

            const query = enc({
                desde: periodo.desde,
                hasta: periodo.hasta,
                estado: slots.estado,
                medico: slots.medico?.id,
                sort: 'fecha',
                direction: 'asc',
                per_page: 10,
            });

            const { data, meta } = await api(`/api/citas?${query}`);

            const filtros = [
                periodo.etiqueta,
                slots.estado ? `estado ${slots.estado}` : null,
                slots.medico ? doctorName(slots.medico) : null,
            ].filter(Boolean).join(' · ');

            return citasView(data, 'Citas', filtros, role, meta?.total);
        },
    },
    {
        id: 'cita_agendar',
        menu: ['citas', 'agenda'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico'],
        chip: 'Agendar cita',
        example: 'agenda una cita',
        triggers: [
            /\bagendar\b/,
            /\bagenda(me)?\s+(una\s+)?cita/,
            /\bnueva\s+cita\b/,
            /\bcrear\s+(una\s+)?cita\b/,
            /\breservar\b/,
        ],
        priority: 30,
        write: true,
        slots: {
            paciente: {
                parse: 'paciente',
                ask: '¿Para qué paciente es la cita? Dame el nombre o la CI.',
            },
            medico: {
                parse: 'medico',
                ask: '¿Con qué médico?',
                hint: 'por ejemplo: Dr. Pérez',
                strict: true,
                defaultSelf: true,
            },
            especialidad: { parse: 'ninguno', ask: '¿Qué especialidad?' },
            fecha: {
                parse: 'fecha',
                ask: '¿Para qué día?',
                hint: 'hoy, mañana, el viernes o 20 de noviembre',
            },
            hora: {
                parse: 'hora',
                ask: '¿A qué hora?',
                hint: 'por ejemplo: 10:00 o 3 de la tarde',
            },
        },
        requirements: (slots) => [
            'paciente',
            'medico',
            ...(slots.especialidad ? [] : ['especialidad']),
            'fecha',
            'hora',
        ],
        prepare: async ({ api, slots, candidates }) => {
            if (!slots.medico) {
                return null;
            }

            if (!slots.especialidad) {
                const especialidades = await especialidadesActivas(api, slots.medico.id);

                if (especialidades.length === 0) {
                    return {
                        stop: true,
                        message: `${doctorName(slots.medico)} no tiene especialidades activas. Asigna una desde Administración antes de agendar.`,
                    };
                }

                if (especialidades.length === 1) {
                    slots.especialidad = especialidades[0];
                } else {
                    candidates.especialidad = especialidades;
                }
            }

            if (!slots.fecha) {
                return null;
            }

            const cupos = await cuposLibres(api, slots.medico.id, slots.fecha);

            if (cupos.length === 0) {
                return {
                    stop: true,
                    message: `No hay cupos disponibles el ${formatDateNumeric(slots.fecha)} con ${doctorName(slots.medico)}. Prueba con otro día.`,
                };
            }

            if (slots.hora && !cupos.includes(slots.hora)) {
                const alterno = sumarDoce(slots.hora);

                if (alterno && cupos.includes(alterno)) {
                    slots.hora = alterno;
                } else {
                    slots.hora = null;
                    candidates.hora = cupos;

                    return {
                        notice: `No hay cupo a esa hora. Estos son los horarios libres del ${formatDateNumeric(slots.fecha)}.`,
                    };
                }
            }

            if (!slots.hora) {
                candidates.hora = cupos;
            }

            return null;
        },
        confirm: ({ slots }) => ({
            title: 'Confirmar nueva cita',
            text: 'Voy a registrar esta cita en la agenda:',
            items: [
                { label: 'Paciente', value: patientName(slots.paciente) },
                { label: 'Médico', value: doctorName(slots.medico) },
                { label: 'Especialidad', value: slots.especialidad?.nombre || '—' },
                { label: 'Fecha', value: formatDateNumeric(slots.fecha) },
                { label: 'Hora', value: hora(slots.hora) },
            ],
            note: 'Se guardará en la agenda real. Si el cupo se ocupa justo ahora, te lo avisaré.',
            confirmLabel: 'Agendar cita',
        }),
        run: async ({ api, role, slots }) => {
            const { data, message } = await api('/api/citas', {
                method: 'POST',
                body: {
                    paciente_id: slots.paciente.id,
                    medico_id: slots.medico.id,
                    especialidad_id: slots.especialidad.id,
                    fecha: slots.fecha,
                    hora: slots.hora,
                    motivo: null,
                    es_prioritaria: false,
                },
            });

            return {
                kind: 'success',
                title: 'Cita agendada',
                text: message || 'La cita quedó registrada.',
                items: [
                    { label: 'Código', value: data?.codigo || '—' },
                    { label: 'Paciente', value: patientName(data?.paciente || slots.paciente) },
                    { label: 'Médico', value: doctorName(data?.medico || slots.medico) },
                    {
                        label: 'Fecha y hora',
                        value: `${formatDateNumeric(data?.fecha || slots.fecha)} · ${hora(data?.hora_inicio || slots.hora)}`,
                    },
                ],
                href: linksFor(role).citas,
                hrefLabel: 'Abrir Citas',
            };
        },
    },
    {
        id: 'cita_cancelar',
        menu: ['citas', 'agenda'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico'],
        chip: 'Cancelar cita',
        example: 'cancela una cita',
        triggers: [/\bcancelar\b/, /\bcancela\b/, /\banular\b/, /\banula\b/],
        priority: 30,
        write: true,
        slots: {
            paciente: { parse: 'paciente', ask: '¿De qué paciente es la cita?' },
            medico: { parse: 'medico', ask: '¿De qué médico?', strict: true },
            periodo: { parse: 'periodo', ask: '¿De qué día es la cita?' },
            hora: { parse: 'hora', ask: '¿A qué hora es la cita?' },
            cita: { parse: 'ninguno', ask: '¿Cuál cita quieres cancelar?' },
            motivo: {
                parse: 'motivo',
                ask: '¿Cuál es el motivo de la cancelación?',
                hint: 'por ejemplo: el paciente no puede asistir',
            },
        },
        required: ['cita', 'motivo'],
        prepare: async ({ api, slots, candidates, today }) => {
            if (slots.cita) {
                return null;
            }

            const desde = slots.periodo?.desde || today;
            const hasta = slots.periodo?.hasta || addDaysIso(today, 30);
            let citas;

            if (slots.paciente) {
                const { data } = await api(`/api/pacientes/${slots.paciente.id}/historial?${enc({
                    desde,
                    hasta,
                    per_page: 100,
                })}`);

                citas = data?.citas || [];
            } else {
                const { data } = await api(`/api/citas?${enc({
                    desde,
                    hasta,
                    medico: slots.medico?.id,
                    per_page: 100,
                    sort: 'fecha',
                    direction: 'asc',
                })}`);

                citas = Array.isArray(data) ? data : [];
            }

            citas = citas.filter((cita) => ['programada', 'confirmada'].includes(String(cita.estado)));

            if (slots.medico && slots.paciente) {
                citas = citas.filter(
                    (cita) => Number(cita.medico_id ?? cita.medico?.id) === Number(slots.medico.id)
                );
            }

            if (slots.hora) {
                citas = citas.filter((cita) => hora(cita.hora_inicio ?? cita.hora) === slots.hora);
            }

            if (citas.length === 0) {
                return {
                    stop: true,
                    message: 'No encontré citas activas con esos datos. Revisa el paciente, la fecha o el médico.',
                };
            }

            if (citas.length === 1) {
                slots.cita = citas[0];
                return null;
            }

            candidates.cita = citas.slice(0, 12);

            if (citas.length > 12) {
                return {
                    notice: `Encontré ${citas.length} citas activas. Afina con el paciente, el médico o el día; te muestro las primeras 12.`,
                };
            }

            return null;
        },
        confirm: ({ slots }) => {
            const pagada = ['adelanto_pagado', 'pagado'].includes(String(slots.cita.estado_pago));

            return {
                title: 'Confirmar cancelación',
                text: 'Voy a cancelar esta cita:',
                items: [
                    { label: 'Paciente', value: patientName(slots.cita.paciente) },
                    { label: 'Médico', value: doctorName(slots.cita.medico) },
                    { label: 'Fecha', value: formatDateNumeric(slots.cita.fecha) },
                    { label: 'Hora', value: hora(slots.cita.hora_inicio ?? slots.cita.hora) },
                    { label: 'Motivo', value: slots.motivo },
                ],
                note: pagada
                    ? 'La cita tiene pago registrado: se generará una solicitud de reembolso que recepción debe entregar.'
                    : 'La cita pasará a estado cancelada y el cupo quedará libre.',
                confirmLabel: 'Cancelar cita',
            };
        },
        run: async ({ api, role, slots }) => {
            const { data, message } = await api(`/api/citas/${slots.cita.id}/cancelar`, {
                method: 'PATCH',
                body: { motivo: slots.motivo },
            });

            const reembolso = Boolean(data?.comprobante)
                || ['adelanto_pagado', 'pagado'].includes(String(slots.cita.estado_pago));

            return {
                kind: 'success',
                title: reembolso ? 'Cancelación y reembolso solicitados' : 'Cita cancelada',
                text: reembolso
                    ? 'Registré la cancelación y la solicitud de reembolso.'
                    : (message || 'La cita quedó cancelada.'),
                items: [
                    { label: 'Código', value: data?.codigo || slots.cita.codigo || '—' },
                    { label: 'Paciente', value: patientName(data?.paciente || slots.cita.paciente) },
                    { label: 'Fecha', value: formatDateNumeric(data?.fecha || slots.cita.fecha) },
                    { label: 'Hora', value: hora(data?.hora_inicio || slots.cita.hora_inicio || slots.cita.hora) },
                    { label: 'Motivo', value: slots.motivo },
                ],
                note: reembolso
                    ? 'El comprobante de reembolso está disponible en la cita, dentro de Recepción.'
                    : null,
                href: linksFor(role).citas,
                hrefLabel: 'Abrir Citas',
            };
        },
    },
    {
        id: 'cita_reprogramar',
        menu: ['citas', 'agenda'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico'],
        chip: 'Reprogramar cita',
        example: 'reprogramar una cita',
        triggers: [
            /\breprogramar\b/,
            /\breprograma\b/,
            /\bmover\s+(la\s+)?cita\b/,
            /\bmueve\s+(la\s+)?cita\b/,
            /\bpasar\s+(la\s+)?cita\b/,
            /\bpasa\s+(la\s+)?cita\b/,
            /\bcambiar\s+(la\s+)?(fecha|hora|horario|cita)\b/,
            /\bcambia\s+(la\s+)?(fecha|hora|horario|cita)\b/,
        ],
        priority: 30,
        write: true,
        slots: {
            paciente: { parse: 'paciente', ask: '¿De qué paciente es la cita?' },
            medico: { parse: 'medico', ask: '¿De qué médico?', strict: true },
            periodo: { parse: 'periodo', ask: '¿De qué día es la cita actual?' },
            horaActual: { parse: 'ninguno' },
            cita: { parse: 'ninguno', ask: '¿Cuál cita quieres mover?' },
            fecha: {
                parse: 'fecha',
                ask: '¿Para qué día la movemos?',
                hint: 'hoy, mañana, el lunes o 20 de noviembre',
            },
            hora: {
                parse: 'hora',
                ask: '¿A qué hora la movemos?',
                hint: 'por ejemplo: 10:00 o 3 de la tarde',
            },
        },
        // "mueve la cita de mañana al viernes a las 3": la primera fecha es la
        // cita actual y la segunda el destino. Sin este corte, la fecha nueva
        // se confundiría con el filtro de búsqueda.
        parseOverrides: (raw, { today }) => {
            const { actual, nueva } = splitReprogramacion(raw, today);

            if (actual === '') {
                // Sin conector no sabemos si la fecha mencionada es la actual
                // o el destino: la tomamos como destino ("muévela el lunes") y
                // no filtramos la búsqueda por día.
                if (!detectPeriod(nueva, today) && !detectHoraEn(nueva)) {
                    return null;
                }

                return { clear: ['periodo', 'horaActual'], set: {} };
            }

            const set = {};

            if (actual) {
                const periodoActual = detectPeriod(actual, today);
                const periodoNuevo = detectPeriod(nueva, today);
                const horaVieja = detectHoraEn(actual);

                if (horaVieja) {
                    set.horaActual = horaVieja;
                }

                if (periodoNuevo?.tipo === 'dia') {
                    set.fecha = periodoNuevo.desde;

                    // Con dos fechas, la primera describe la cita actual.
                    if (periodoActual?.tipo === 'dia') {
                        set.periodo = periodoActual;
                    }
                } else if (periodoActual?.tipo === 'dia') {
                    // "muévela el lunes a las 3": el día pertenece al destino.
                    set.fecha = periodoActual.desde;
                }
            }

            const horaNueva = detectHoraEn(nueva);

            if (horaNueva) {
                set.hora = horaNueva;
            }

            return { clear: ['periodo', 'horaActual', 'fecha', 'hora'], set };
        },
        required: ['cita', 'fecha', 'hora'],
        prepare: async ({ api, slots, candidates, today }) => {
            if (!slots.cita) {
                const desde = slots.periodo?.desde || today;
                const hasta = slots.periodo?.hasta || addDaysIso(today, 60);
                let citas;

                if (slots.paciente) {
                    const { data } = await api(`/api/pacientes/${slots.paciente.id}/historial?${enc({
                        desde,
                        hasta,
                        per_page: 100,
                    })}`);

                    citas = data?.citas || [];
                } else {
                    const { data } = await api(`/api/citas?${enc({
                        desde,
                        hasta,
                        medico: slots.medico?.id,
                        per_page: 100,
                        sort: 'fecha',
                        direction: 'asc',
                    })}`);

                    citas = Array.isArray(data) ? data : [];
                }

                citas = citas.filter((cita) => ['programada', 'confirmada'].includes(String(cita.estado)));

                // Sin día indicado, solo tiene sentido mover citas futuras.
                if (!slots.periodo && !slots.paciente) {
                    citas = citas.filter((cita) => String(cita.fecha) >= today);
                }

                if (slots.medico && slots.paciente) {
                    citas = citas.filter(
                        (cita) => Number(cita.medico_id ?? cita.medico?.id) === Number(slots.medico.id)
                    );
                }

                if (slots.horaActual) {
                    citas = citas.filter(
                        (cita) => hora(cita.hora_inicio ?? cita.hora) === slots.horaActual
                    );
                }

                if (citas.length === 0) {
                    return {
                        stop: true,
                        message: 'No encontré citas activas para reprogramar con esos datos. Revisa el paciente, el médico o el día actual.',
                    };
                }

                if (citas.length === 1) {
                    slots.cita = citas[0];
                } else {
                    candidates.cita = citas.slice(0, 12);

                    if (citas.length > 12) {
                        return {
                            notice: `Encontré ${citas.length} citas activas. Afina con el paciente, el médico o el día; te muestro las primeras 12.`,
                        };
                    }

                    return null;
                }
            }

            const cita = slots.cita;
            const medicoId = Number(cita.medico_id ?? cita.medico?.id);

            if (slots.fecha && slots.hora
                && slots.fecha === String(cita.fecha)
                && slots.hora === hora(cita.hora_inicio ?? cita.hora)) {
                slots.fecha = null;
                slots.hora = null;

                return { notice: 'La cita ya está agendada para ese día y hora. Indícame el nuevo horario.' };
            }

            if (!slots.fecha) {
                return null;
            }

            const cupos = await cuposLibres(api, medicoId, slots.fecha);

            if (cupos.length === 0) {
                return {
                    stop: true,
                    message: `No hay cupos disponibles el ${formatDateNumeric(slots.fecha)} con ${doctorName(cita.medico)}. Prueba con otro día.`,
                };
            }

            if (slots.hora && !cupos.includes(slots.hora)) {
                const alterno = sumarDoce(slots.hora);

                if (alterno && cupos.includes(alterno)) {
                    slots.hora = alterno;
                } else {
                    slots.hora = null;
                    candidates.hora = cupos;

                    return {
                        notice: `No hay cupo a esa hora. Estos son los horarios libres del ${formatDateNumeric(slots.fecha)}.`,
                    };
                }
            }

            if (!slots.hora) {
                candidates.hora = cupos;
            }

            return null;
        },
        confirm: ({ slots }) => ({
            title: 'Confirmar reprogramación',
            text: 'Voy a mover esta cita:',
            items: [
                { label: 'Paciente', value: patientName(slots.cita.paciente) },
                { label: 'Médico', value: doctorName(slots.cita.medico) },
                {
                    label: 'Horario actual',
                    value: `${formatDateNumeric(slots.cita.fecha)} · ${hora(slots.cita.hora_inicio ?? slots.cita.hora)}`,
                },
                {
                    label: 'Nuevo horario',
                    value: `${formatDateNumeric(slots.fecha)} · ${hora(slots.hora)}`,
                },
            ],
            note: 'El horario anterior quedará libre. La cita mantiene paciente, médico y estado.',
            confirmLabel: 'Reprogramar cita',
        }),
        run: async ({ api, role, slots }) => {
            const { data, message } = await api(`/api/citas/${slots.cita.id}/reprogramar`, {
                method: 'PUT',
                body: { fecha: slots.fecha, hora: slots.hora, motivo: null },
            });

            return {
                kind: 'success',
                title: 'Cita reprogramada',
                text: message || 'La cita quedó en el nuevo horario.',
                items: [
                    { label: 'Código', value: data?.codigo || slots.cita.codigo || '—' },
                    { label: 'Paciente', value: patientName(data?.paciente || slots.cita.paciente) },
                    { label: 'Médico', value: doctorName(data?.medico || slots.cita.medico) },
                    {
                        label: 'Nuevo horario',
                        value: `${formatDateNumeric(data?.fecha || slots.fecha)} · ${hora(data?.hora_inicio || slots.hora)}`,
                    },
                ],
                href: linksFor(role).citas,
                hrefLabel: 'Abrir Citas',
            };
        },
    },
    {
        id: 'agenda_medico',
        menu: ['agenda', 'citas'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Agenda del día',
        example: 'agenda de hoy',
        triggers: [/agenda/, /horario del (dr|dra|doctor)/],
        priority: 12,
        slots: {
            medico: { parse: 'medico', ask: '¿De qué médico es la agenda?', defaultSelf: true },
            periodo: { parse: 'periodo', ask: '¿De qué día?', defaultToday: true },
            estado: { parse: 'estado', ask: '¿Qué estado?' },
        },
        required: ['medico'],
        run: async ({ api, role, slots, today }) => {
            const periodo = slots.periodo || { desde: today, hasta: today, etiqueta: 'de hoy' };
            const query = enc({ desde: periodo.desde, hasta: periodo.hasta, estado: slots.estado });

            const { data } = await api(`/api/medicos/${slots.medico.id}/agenda?${query}`);

            return citasView(
                data.citas || [],
                `Agenda de ${doctorName(slots.medico)}`,
                periodo.etiqueta,
                role
            );
        },
    },
    {
        id: 'pacientes_buscar',
        menu: ['pacientes'],
        roles: ['recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Buscar paciente',
        example: 'busca a María',
        triggers: [
            /pacientes?/,
            /busca(r)?\s+(a|al|la|el)\s+[a-z]/,
            /busca(r)?\s+pacientes?/,
            /buscame/,
            /quien es/,
            /\bci\b/,
            /cedula/,
        ],
        priority: 15,
        slots: {
            q: { parse: 'texto', ask: '¿Qué nombre o CI busco?', stop: ['paciente', 'pacientes', 'ci', 'cedula', 'documento', 'nombre', 'apellido', 'busca', 'buscar', 'buscame'] },
        },
        required: ['q'],
        run: async ({ api, role, slots }) => {
            const { data, meta } = await api(`/api/pacientes?${enc({ q: slots.q, per_page: 10 })}`);

            return {
                kind: 'table',
                title: 'Pacientes',
                subtitle: `Búsqueda: ${slots.q}`,
                columns: ['Paciente', 'CI', 'Edad', 'Teléfono', 'Estado'],
                rows: (data || []).map((paciente) => [
                    { strong: patientName(paciente) },
                    paciente.ci ?? '—',
                    paciente.edad ?? '—',
                    paciente.telefono ?? '—',
                    { badge: paciente.estado },
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor(role).pacientes,
                hrefLabel: 'Abrir Pacientes',
                empty: `No encontré pacientes con "${slots.q}".`,
            };
        },
    },
    {
        id: 'paciente_historial',
        menu: ['pacientes', 'historia', 'consultas'],
        roles: ['recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Historial de paciente',
        example: 'historial de Juan Pérez',
        triggers: [/historial/, /historia/, /ultimas citas/, /sus citas/],
        priority: 10,
        slots: {
            paciente: { parse: 'paciente', ask: '¿De qué paciente? Dame el nombre o la CI.', required: true },
            periodo: { parse: 'periodo', ask: '¿De qué período?' },
            estado: { parse: 'estado', ask: '¿Qué estado?' },
        },
        required: ['paciente'],
        run: async ({ api, role, slots }) => {
            const periodo = slots.periodo;
            const query = enc({ desde: periodo?.desde, hasta: periodo?.hasta, estado: slots.estado });
            const { data } = await api(`/api/pacientes/${slots.paciente.id}/historial?${query}`);

            return citasView(
                data.citas || [],
                `Historial de ${patientName(slots.paciente)}`,
                periodo?.etiqueta || 'todas sus citas',
                role
            );
        },
    },
    {
        id: 'historia_clinica',
        menu: ['historia', 'consultas'],
        roles: ['medico'],
        chip: 'Historia clínica',
        example: 'historia clínica de Juan Pérez',
        triggers: [/historia clinica/, /diagnosticos?/, /consultas? (del|de la) paciente/],
        priority: 18,
        slots: {
            paciente: { parse: 'paciente', ask: '¿De qué paciente necesitas la historia clínica?', required: true },
        },
        required: ['paciente'],
        run: async ({ api, slots }) => {
            const { data } = await api(`/api/pacientes/${slots.paciente.id}/historia`);

            return {
                kind: 'table',
                title: `Historia clínica de ${patientName(slots.paciente)}`,
                subtitle: `${data.total ?? (data.consultas || []).length} consulta(s)`,
                columns: ['Fecha', 'Motivo', 'Diagnóstico', 'Tratamiento'],
                rows: (data.consultas || []).map((consulta) => [
                    formatDateNumeric(consulta.fecha),
                    consulta.motivo ?? '—',
                    consulta.diagnostico ?? '—',
                    consulta.tratamiento ?? '—',
                ]),
                href: '/medico/historia',
                hrefLabel: 'Abrir Historia clínica',
                empty: 'Este paciente todavía no tiene consultas registradas.',
            };
        },
    },
    {
        id: 'medicos_listar',
        menu: ['medicos'],
        roles: ['admin', 'super_admin', 'recepcionista'],
        chip: 'Médicos',
        triggers: [/medicos?/, /doctores?/, /plantilla medica/],
        priority: 10,
        slots: {
            q: { parse: 'texto', ask: '¿Qué médico busco?', stop: ['medico', 'medicos', 'doctor', 'doctores', 'busca', 'buscar'] },
            estado: { parse: 'estadoRegistro', ask: '¿Activos o inactivos?' },
        },
        run: async ({ api, slots }) => {
            const { data, meta } = await api(`/api/medicos?${enc({ q: slots.q, estado: slots.estado, per_page: 20 })}`);

            return {
                kind: 'table',
                title: 'Médicos',
                subtitle: slots.q ? `Búsqueda: ${slots.q}` : 'Plantilla médica',
                columns: ['Médico', 'Registro', 'Especialidades', 'Estado'],
                rows: (data || []).map((medico) => [
                    { strong: doctorName(medico) },
                    medico.registro_profesional ?? '—',
                    (medico.especialidades || []).map((especialidad) => especialidad.nombre).join(', ') || '—',
                    { badge: medico.estado },
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor('admin').medicos,
                hrefLabel: 'Abrir Médicos',
                empty: 'No encontré médicos con ese filtro.',
            };
        },
    },
    {
        id: 'especialidades_listar',
        menu: ['especialidades'],
        roles: ['admin', 'super_admin', 'recepcionista'],
        chip: 'Especialidades',
        triggers: [/especialidades?/],
        slots: {},
        run: async ({ api }) => {
            const { data } = await api('/api/especialidades');

            return {
                kind: 'table',
                title: 'Especialidades',
                columns: ['Especialidad', 'Sexo', 'Edad', 'Destacada', 'Estado'],
                rows: (data || []).map((especialidad) => [
                    { strong: especialidad.nombre },
                    especialidad.sexo_permitido ?? 'ambos',
                    `${especialidad.edad_min ?? '—'} a ${especialidad.edad_max ?? '—'}`,
                    especialidad.destacada ? 'Sí' : 'No',
                    { badge: especialidad.estado },
                ]),
                total: (data || []).length,
                href: linksFor('admin').especialidades,
                hrefLabel: 'Abrir Especialidades',
                empty: 'No hay especialidades registradas.',
            };
        },
    },
    {
        id: 'usuarios_listar',
        menu: ['usuarios'],
        roles: ['admin', 'super_admin'],
        chip: 'Usuarios',
        triggers: [/usuarios?/, /cuentas?/, /logins?/],
        priority: 18,
        slots: {
            q: { parse: 'texto', ask: '¿Qué usuario o correo busco?', stop: ['usuario', 'usuarios', 'cuenta', 'cuentas', 'busca', 'buscar'] },
            rol: { parse: 'rol', ask: '¿Qué rol? admin, recepcionista, recepción médica, médico o paciente' },
            estado: { parse: 'estadoRegistro', ask: '¿Activos o inactivos?' },
        },
        run: async ({ api, slots }) => {
            const { data, meta } = await api(`/api/usuarios?${enc({ q: slots.q, rol: slots.rol, estado: slots.estado, per_page: 10 })}`);

            return {
                kind: 'table',
                title: 'Usuarios',
                subtitle: slots.rol ? `Rol: ${slots.rol}` : 'Últimos usuarios',
                columns: ['Usuario', 'Email', 'Rol', 'Estado', 'Último acceso'],
                rows: (data || []).map((usuario) => [
                    { strong: usuario.username },
                    usuario.email ?? '—',
                    ROLE_LABELS[usuario.rol] || usuario.rol,
                    usuario.bloqueado
                        ? { badge: 'inactivo' }
                        : { badge: usuario.activo ? 'activo' : 'inactivo' },
                    usuario.ultimo_acceso ? formatDateTime(usuario.ultimo_acceso) : 'Nunca',
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor('admin').usuarios,
                hrefLabel: 'Abrir Usuarios',
                empty: 'No encontré usuarios con ese filtro.',
            };
        },
    },
    {
        id: 'horarios_medico',
        menu: ['horarios'],
        roles: ['admin', 'super_admin'],
        chip: 'Horarios',
        triggers: [/horarios?/, /franjas?/],
        priority: 10,
        slots: {
            medico: { parse: 'medico', ask: '¿De qué médico quieres ver los horarios?', required: true },
        },
        required: ['medico'],
        run: async ({ api, slots }) => {
            const { data } = await api(`/api/medicos/${slots.medico.id}/horarios`);

            return {
                kind: 'table',
                title: `Horarios de ${doctorName(slots.medico)}`,
                columns: ['Día', 'Inicio', 'Fin', 'Cupos web', 'Cupos kiosco', 'Estado'],
                rows: (data || []).map((franja) => [
                    DAYS[franja.dia_semana] || '—',
                    { time: franja.hora_inicio },
                    { time: franja.hora_fin },
                    franja.cupos_web ?? 0,
                    franja.cupos_kiosco ?? 0,
                    { badge: franja.activo ? 'activo' : 'inactivo' },
                ]),
                total: (data || []).length,
                href: linksFor('admin').horarios,
                hrefLabel: 'Abrir Horarios',
                empty: 'Ese médico no tiene franjas registradas.',
            };
        },
    },
    {
        id: 'fichas_buscar',
        menu: ['fichas'],
        roles: ['recepcionista', 'recepcionista_medico'],
        chip: 'Buscar ficha',
        example: 'ficha FIC-0120',
        triggers: [/fichas?/, /ticket/, /turno emitido/],
        slots: {
            q: { parse: 'texto', ask: '¿Qué código de ficha, CI o paciente busco?', stop: ['ficha', 'fichas', 'busca', 'buscar'] },
            periodo: { parse: 'periodo', ask: '¿De qué fecha?', defaultToday: true },
        },
        run: async ({ api, role, slots }) => {
            const { data, meta } = await api(`/api/fichas?${enc({
                q: slots.q,
                fecha: !slots.q && slots.periodo?.tipo === 'dia' ? slots.periodo.desde : undefined,
                per_page: 10,
            })}`);

            return {
                kind: 'table',
                title: 'Fichas',
                subtitle: slots.q ? `Búsqueda: ${slots.q}` : (slots.periodo?.etiqueta || 'del día'),
                columns: ['Ficha', 'Cita', 'Paciente', 'Médico', 'Fecha y hora', 'Estado'],
                rows: (data || []).map((ficha) => [
                    { strong: ficha.codigo },
                    ficha.cita_codigo ?? '—',
                    typeof ficha.paciente === 'string' ? ficha.paciente : patientName(ficha.paciente),
                    typeof ficha.medico === 'string' ? ficha.medico : doctorName(ficha.medico),
                    `${formatDateNumeric(ficha.fecha)} ${ficha.hora ?? ficha.hora_inicio ?? ''}`.trim(),
                    { badge: ficha.cita_estado ?? ficha.estado ?? 'confirmada' },
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor(role).fichas,
                hrefLabel: 'Abrir Fichas',
                empty: 'No encontré fichas con ese filtro.',
            };
        },
    },
    {
        id: 'pago_registrar',
        menu: ['pagos'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Registrar pago',
        example: 'registrar un pago',
        triggers: [
            /\bregistrar\s+(un\s+)?pago\b/,
            /\bregistra(r)?\s+(el\s+)?pago\b/,
            /\bcobrar\b/,
            /\bcobra\b/,
            /\bnuevo\s+pago\b/,
        ],
        priority: 30,
        write: true,
        slots: {
            paciente: {
                parse: 'paciente',
                ask: '¿De qué paciente es el pago?',
                hint: 'nombre o CI del paciente',
            },
            medico: {
                parse: 'medico',
                ask: '¿A qué médico corresponde el pago?',
                hint: 'por ejemplo: Dr. Pérez',
                strict: true,
                defaultSelf: true,
            },
            monto: {
                parse: 'monto',
                ask: '¿Cuál es el monto del pago?',
                hint: 'por ejemplo: 150 o 150.00 Bs',
            },
            metodo: {
                parse: 'metodo',
                ask: '¿Cuál es el método de pago?',
                hint: 'efectivo, visa o mastercard',
            },
            referencia: {
                parse: 'referencia',
                ask: '¿Tiene alguna referencia o comprobante? (opcional)',
                hint: 'escribe la referencia o "no" para omitir',
            },
        },
        required: ['paciente', 'medico', 'monto', 'metodo'],
        prepare: async ({ slots }) => {
            if (slots.referencia === undefined) {
                // Opcional: si no se mencionó, no bloquear el flujo.
                // Se pedirá solo si el usuario lo indica en el contexto; para
                // evitar fricción, lo dejamos vacío por defecto.
                slots.referencia = '';
            }

            return null;
        },
        confirm: ({ slots }) => {
            const metodoLabel = {
                efectivo: 'Efectivo',
                visa: 'Visa',
                mastercard: 'Mastercard',
            }[slots.metodo] || slots.metodo || '—';
            const referencia = slots.referencia && String(slots.referencia).trim() !== ''
                ? String(slots.referencia).trim()
                : '—';

            return {
                title: 'Confirmar registro de pago',
                text: 'Voy a registrar este pago:',
                items: [
                    { label: 'Paciente', value: patientName(slots.paciente) },
                    { label: 'Médico', value: doctorName(slots.medico) },
                    { label: 'Monto', value: formatMoney(slots.monto) },
                    { label: 'Método', value: metodoLabel },
                    { label: 'Referencia', value: referencia },
                ],
                note: 'Se guardará el pago en el sistema. Verifica que los datos sean correctos antes de confirmar.',
                confirmLabel: 'Registrar pago',
            };
        },
        run: async ({ api, role, slots }) => {
            const referencia = slots.referencia && String(slots.referencia).trim() !== ''
                ? String(slots.referencia).trim()
                : null;
            const metodoLabel = {
                efectivo: 'Efectivo',
                visa: 'Visa',
                mastercard: 'Mastercard',
            }[slots.metodo] || slots.metodo || '—';
            const { data, message } = await api('/api/pagos', {
                method: 'POST',
                body: {
                    paciente_id: slots.paciente.id,
                    medico_id: slots.medico.id,
                    monto: slots.monto,
                    metodo: slots.metodo,
                    referencia_paciente: referencia,
                },
            });

            return {
                kind: 'success',
                title: 'Pago registrado',
                text: message || 'El pago quedó registrado correctamente.',
                items: [
                    { label: 'Paciente', value: patientName(data?.paciente || slots.paciente) },
                    { label: 'Médico', value: doctorName(data?.medico || slots.medico) },
                    { label: 'Monto', value: formatMoney(data?.monto ?? slots.monto) },
                    { label: 'Método', value: metodoLabel },
                    { label: 'Referencia', value: referencia || '—' },
                    ...(data?.fecha ? [{ label: 'Fecha', value: formatDateNumeric(data.fecha) }] : []),
                ],
                href: linksFor(role).pagos,
                hrefLabel: 'Abrir Pagos',
            };
        },
    },
    {
        id: 'pagos_adelantos_realizados',
        menu: ['pagos'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Adelantos pagados',
        example: 'muéstrame los pagos adelantados realizados hoy',
        triggers: [
            /\badelant(?:o|os|ada|adas|ado|ados)\b.*\b(pag(?:o|os|ada|adas|ado|ados|aron)|realiz(?:o|ado|ada|ados|adas|aron)|confirm(?:o|ado|ada|ados|adas|aron)|hech(?:o|os)|abon(?:o|ado|ados|aron)|cobr(?:o|ado|ados|aron))\b/,
            /\b(pag(?:o|os|ada|adas|ado|ados|aron)|realiz(?:o|ado|ada|ados|adas|aron)|confirm(?:o|ado|ada|ados|adas|aron)|abon(?:o|ado|ados|aron))\b.*\badelant(?:o|os|ada|adas|ado|ados)\b/,
            /\banticipo(?:s)?\b.*\b(pag(?:o|os|ada|adas|ado|ados|aron)|realiz(?:o|ado|ada|ados|adas|aron)|confirm(?:o|ado|ada|ados|adas|aron))\b/,
            /\b(pag(?:o|os|ada|adas|ado|ados|aron)|realiz(?:o|ado|ada|ados|adas|aron)|confirm(?:o|ado|ada|ados|adas|aron))\b.*\banticipo(?:s)?\b/,
            /\b(quienes|quiénes|personas|pacientes)\b.*\b(adelant(?:o|os|aron)|anticipo)\b/,
            /\b(mitad|50\s*%?)\b.*\bconsulta\b/,
        ],
        priority: 24,
        slots: {
            periodo: { parse: 'periodo', defaultToday: true },
            medico: { parse: 'medico', strict: true },
        },
        run: async ({ api, role, slots }) => {
            const periodo = slots.periodo || { desde: null, hasta: null, etiqueta: 'recientes' };
            const { data, meta } = await api(`/api/pagos?${enc({
                desde: periodo.desde,
                hasta: periodo.hasta,
                medico: slots.medico?.id,
                tipo: 'adelanto',
                estado: 'confirmado',
                per_page: 50,
            })}`);

            return {
                kind: 'table',
                title: 'Pagos adelantados realizados',
                subtitle: [periodo.etiqueta, slots.medico ? doctorName(slots.medico) : null]
                    .filter(Boolean).join(' · '),
                columns: ['Fecha', 'Paciente', 'Médico', 'Monto', 'Método', 'Referencia'],
                rows: (data || []).map((pago) => [
                    formatDateNumeric(pago.fecha),
                    patientName(pago.paciente),
                    doctorName(pago.medico),
                    { money: pago.monto },
                    pago.metodo ?? '—',
                    pago.referencia_paciente || pago.referencia || '—',
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor(role).pagos,
                hrefLabel: 'Abrir Pagos',
                empty: 'No se encontraron pagos adelantados confirmados para ese filtro.',
            };
        },
    },
    {
        id: 'pagos_listar',
        menu: ['pagos'],
        roles: ['recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Pagos',
        triggers: [/pagos?/, /ingresos?/, /recaudacion/],
        priority: 14,
        slots: {
            periodo: { parse: 'periodo', ask: '¿De qué período?', defaultToday: true },
            medico: { parse: 'medico', ask: '¿De qué médico?', strict: true },
        },
        run: async ({ api, role, slots }) => {
            const periodo = slots.periodo;
            const { data, meta } = await api(`/api/pagos?${enc({
                desde: periodo?.desde,
                hasta: periodo?.hasta,
                medico: slots.medico?.id,
                per_page: 10,
            })}`);

            return {
                kind: 'table',
                title: 'Pagos',
                subtitle: periodo?.etiqueta || 'del día',
                columns: ['Fecha', 'Paciente', 'Médico', 'Monto', 'Método'],
                rows: (data || []).map((pago) => [
                    formatDateNumeric(pago.fecha),
                    patientName(pago.paciente),
                    doctorName(pago.medico),
                    { money: pago.monto },
                    pago.metodo ?? '—',
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor(role).pagos,
                hrefLabel: 'Abrir Pagos',
                empty: 'No hay pagos registrados para ese filtro.',
            };
        },
    },
    {
        id: 'cobros_pendientes',
        menu: ['pagos'],
        roles: ['recepcionista', 'recepcionista_medico'],
        chip: 'Cobros pendientes',
        example: 'cobros pendientes',
        triggers: [/pendientes?/, /por cobrar/, /adeud/, /saldos?/, /reembolsos?/],
        priority: 15,
        slots: {},
        run: async ({ api, role }) => {
            const { data } = await api('/api/cobros/pendientes');

            const grupo = (label, items, montoKey) => ({
                label,
                columns: ['Cita', 'Paciente', 'Fecha', 'Monto'],
                rows: (items || []).map((item) => [
                    { strong: item.codigo },
                    patientName(item.paciente),
                    formatDateNumeric(item.fecha),
                    { money: item[montoKey] ?? item.saldo ?? 0 },
                ]),
                empty: `Sin ${label.toLowerCase()}.`,
            });

            return {
                kind: 'groups',
                title: 'Cobros pendientes',
                groups: [
                    grupo('Adelantos', data.adelantos, 'adelanto'),
                    grupo('Saldos', data.saldos, 'saldo'),
                    grupo('Reembolsos', data.reembolsos, 'reembolso_monto'),
                ],
                href: linksFor(role).pagos,
                hrefLabel: 'Abrir Pagos',
            };
        },
    },
    {
        id: 'examenes_listar',
        menu: ['examenes'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico'],
        chip: 'Exámenes',
        triggers: [/examenes?/, /laboratorio/, /catalogo/],
        slots: {
            tipoExamen: { parse: 'tipoExamen', ask: '¿Qué tipo: laboratorio, imagen u otro?' },
        },
        run: async ({ api, role, slots }) => {
            const { data, meta } = await api(`/api/examenes?${enc({ tipo: slots.tipoExamen, per_page: 20 })}`);

            return {
                kind: 'table',
                title: 'Catálogo de exámenes',
                subtitle: slots.tipoExamen || 'Todos los tipos',
                columns: ['Examen', 'Tipo', 'Precio', 'Estado'],
                rows: (data || []).map((examen) => [
                    { strong: examen.nombre },
                    examen.tipo ?? '—',
                    { money: examen.precio },
                    { badge: examen.activo ? 'activo' : 'inactivo' },
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor(role).examenes || linksFor('admin').examenes,
                hrefLabel: 'Abrir Exámenes',
                empty: 'No hay exámenes con ese filtro.',
            };
        },
    },
    {
        id: 'auditoria_listar',
        menu: ['auditoria'],
        roles: ['admin', 'super_admin'],
        chip: 'Auditoría',
        triggers: [/auditoria/, /cambios/, /historial de cambios/],
        priority: 20,
        slots: {
            tabla: { parse: 'tabla', ask: '¿De qué tabla? usuarios, pacientes, citas, pagos…' },
            periodo: { parse: 'periodo', ask: '¿De qué período?', defaultToday: true },
        },
        run: async ({ api, slots }) => {
            const periodo = slots.periodo;
            const { data, meta } = await api(`/api/auditoria?${enc({
                tabla: slots.tabla,
                desde: periodo?.desde,
                hasta: periodo?.hasta,
                per_page: 10,
            })}`);

            return {
                kind: 'table',
                title: 'Auditoría',
                subtitle: periodo?.etiqueta || 'del día',
                columns: ['Fecha', 'Usuario', 'Acción', 'Tabla', 'Registro'],
                rows: (data || []).map((registro) => [
                    formatDateTime(registro.fecha),
                    registro.usuario?.username ?? 'Sistema',
                    registro.accion ?? '—',
                    registro.tabla_afectada ?? '—',
                    registro.registro_id ?? '—',
                ]),
                total: meta?.total ?? (data || []).length,
                href: linksFor('admin').auditoria,
                hrefLabel: 'Abrir Auditoría',
                empty: 'No hay movimientos con ese filtro.',
            };
        },
    },
    {
        id: 'reporte_generar',
        menu: ['reportes'],
        roles: ['admin', 'super_admin'],
        chip: 'Generar reporte',
        example: 'reporte de citas de este mes en PDF',
        triggers: [/reportes?/, /exporta/, /descarga/, /\bpdf\b/, /\bcsv\b/],
        priority: 25,
        slots: {
            tipo: { parse: 'reporte', defaultValue: 'citas' },
            formato: { parse: 'formato', ask: '¿En qué formato lo quieres: PDF o CSV?' },
            periodo: { parse: 'periodo', ask: '¿De qué período? Puede ser "hoy", "esta semana", "este mes" o un rango como "del 1 al 15 de noviembre".' },
            medico: { parse: 'medico', ask: '¿De qué médico?', defaultSelf: true, strict: true },
        },
        requirements: (slots) => (slots.tipo === 'agenda-diaria' ? ['formato', 'medico', 'periodo'] : ['formato', 'periodo']),
        run: async ({ slots, today }) => {
            const tipo = slots.tipo || 'citas';
            const formato = slots.formato;
            let params;

            if (tipo === 'agenda-diaria') {
                params = {
                    medico: slots.medico?.id,
                    fecha: slots.periodo?.desde || today,
                };
            } else {
                params = {
                    desde: slots.periodo?.desde,
                    hasta: slots.periodo?.hasta,
                    medico: slots.medico?.id,
                };
            }

            return descargar(`/api/reportes/${tipo}/${formato}?${enc(params)}`, `reporte-${tipo}.${formato}`);
        },
    },
    {
        id: 'disponibilidad',
        menu: ['citas', 'agenda'],
        roles: ['admin', 'super_admin', 'recepcionista', 'recepcionista_medico', 'medico'],
        chip: 'Horarios libres',
        example: 'disponibilidad del Dr. Pérez mañana',
        triggers: [/disponibilidad/, /horarios? libres/, /cupos?/, /espacios?/],
        priority: 12,
        slots: {
            medico: { parse: 'medico', ask: '¿De qué médico?', required: true, defaultSelf: true, strict: true },
            periodo: { parse: 'periodo', ask: '¿Para qué día?', defaultToday: true },
        },
        required: ['medico'],
        run: async ({ api, role, slots, today }) => {
            const fecha = slots.periodo?.desde || today;
            const { data } = await api(`/api/disponibilidad?${enc({ medico: slots.medico.id, fecha })}`);

            return {
                kind: 'table',
                title: `Disponibilidad de ${doctorName(slots.medico)}`,
                subtitle: formatDateNumeric(fecha),
                columns: ['Hora', 'Disponible', 'Cupo restante'],
                rows: (data.slots || []).map((slot) => [
                    { time: slot.hora },
                    slot.disponible ? 'Sí' : 'No',
                    slot.cupo_restante ?? 0,
                ]),
                href: role === 'medico' ? '/medico/agenda' : linksFor(role).agenda || linksFor(role).citas,
                hrefLabel: 'Abrir Agenda',
                empty: 'No hay cupos configurados para ese día.',
            };
        },
    },
    {
        id: 'reconsultas_listar',
        menu: ['reconsultas'],
        roles: ['recepcionista', 'recepcionista_medico'],
        chip: 'Reconsultas',
        triggers: [/reconsultas?/],
        priority: 20,
        slots: {
            periodo: { parse: 'periodo', ask: '¿De qué período?' },
        },
        run: async ({ api, role, slots, today }) => {
            const periodo = slots.periodo || {
                desde: today,
                hasta: addDaysIso(today, 30),
                etiqueta: 'de los próximos 30 días',
            };

            const { data } = await api(`/api/citas?${enc({
                desde: periodo.desde,
                hasta: periodo.hasta,
                per_page: 100,
            })}`);

            const reconsultas = (data || []).filter((cita) => cita.es_reconsulta);

            return citasView(reconsultas, 'Reconsultas', periodo.etiqueta, role);
        },
    },
    {
        id: 'mi_qr',
        menu: ['qr'],
        roles: ['medico'],
        chip: 'Mi QR',
        triggers: [/\bqr\b/, /codigo qr/],
        priority: 20,
        slots: {},
        run: async ({ api, panel }) => {
            const { data } = await api(`/api/medicos/${panel.medicoId}`);

            return {
                kind: 'qr',
                title: 'Mi código QR',
                image: data.qr_url,
                href: '/medico/qr',
                hrefLabel: 'Abrir Mi QR',
            };
        },
    },
    {
        id: 'pedidos_nav',
        menu: ['pedidos'],
        roles: ['medico'],
        chip: 'Recetas y órdenes',
        triggers: [/pedidos?/, /recetas?/, /ordenes?/],
        priority: 10,
        slots: {},
        run: async () => ({
            kind: 'nav',
            title: 'Recetas y órdenes',
            text: 'Las recetas, órdenes y documentos se crean desde la consulta del paciente. Abre la sección para revisarlos.',
            href: '/medico/pedidos',
            hrefLabel: 'Abrir Recetas y órdenes',
        }),
    },
];

/**
 * Descarga un archivo de reporte y devuelve la vista de descarga.
 */
async function descargar(url, nombrePorDefecto) {
    const response = await fetch(url, { credentials: 'same-origin' });

    if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error?.message || 'No pude generar el reporte en este momento.');
    }

    const blob = await response.blob();
    const disposicion = response.headers.get('content-disposition') || '';
    const match = disposicion.match(/filename="([^"]+)"/);
    const fileName = match ? match[1] : nombrePorDefecto;

    return {
        kind: 'download',
        title: 'Reporte generado',
        text: 'Listo. El archivo está fuera del chat; usa el enlace para descargarlo.',
        fileName,
        blobUrl: URL.createObjectURL(blob),
        size: blob.size,
    };
}

/**
 * Filtra el catálogo por rol y por las secciones visibles del sidebar.
 */
export function capabilitiesFor(role, menuKeys = []) {
    const keys = new Set(menuKeys);

    return CAPABILITIES.filter((capability) => {
        if (!capability.roles.includes(role)) {
            return false;
        }

        if (keys.size === 0) {
            return true;
        }

        return capability.menu.some((key) => keys.has(key));
    });
}

/**
 * Elige la capacidad con más coincidencias en el texto.
 */
export function matchCapability(text, capabilities) {
    const normalized = normalize(text);
    let best = null;
    let bestScore = 0;

    capabilities.forEach((capability) => {
        const matches = capability.triggers.filter((trigger) => trigger.test(normalized)).length;

        if (matches === 0) {
            return;
        }

        const score = matches * 10 + (capability.priority || 0);

        if (score > bestScore) {
            best = capability;
            bestScore = score;
        }
    });

    return best;
}

export { enc, linksFor };
