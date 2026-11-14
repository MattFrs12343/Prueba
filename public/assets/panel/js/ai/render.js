/**
 * Render de las respuestas de Vida IA.
 *
 * Todas las celdas pasan por escapeHtml salvo `{ html }`, que solo usan los
 * módulos internos con contenido propio (nunca datos del usuario).
 */

import { escapeHtml, formatMoney, statusBadge, formatDateNumeric, formatTimeValue } from '../app.js';

const MAX_ROWS = 8;

function cellHtml(cell) {
    if (cell === null || cell === undefined || cell === '') {
        return '<span class="ai-muted">—</span>';
    }

    if (typeof cell === 'object') {
        if (cell.html !== undefined) return cell.html;
        if (cell.badge !== undefined) return statusBadge(cell.badge);
        if (cell.strong !== undefined) return `<strong>${escapeHtml(cell.strong)}</strong>`;
        if (cell.muted !== undefined) return `<span class="ai-muted">${escapeHtml(cell.muted)}</span>`;
        if (cell.money !== undefined) return escapeHtml(formatMoney(cell.money));
        if (cell.date !== undefined) return escapeHtml(formatDateNumeric(cell.date));
        if (cell.time !== undefined) return escapeHtml(formatTimeValue(cell.time));
        if (cell.link) {
            return `<a class="ai-inline-link" href="${escapeHtml(cell.link.href)}">${escapeHtml(cell.link.text)}</a>`;
        }
    }

    return escapeHtml(cell);
}

function tableHtml({ columns, rows, empty, total }) {
    if (!rows || rows.length === 0) {
        return `<p class="ai-empty">${escapeHtml(empty || 'No encontré resultados para esa consulta.')}</p>`;
    }

    const visible = rows.slice(0, MAX_ROWS);
    const hidden = (total ?? rows.length) - visible.length;

    const head = columns.map((column) => `<th scope="col">${escapeHtml(column)}</th>`).join('');
    const body = visible
        .map((row) => `<tr>${row.map((cell) => `<td>${cellHtml(cell)}</td>`).join('')}</tr>`)
        .join('');

    return `
        <div class="ai-table-wrap">
            <table class="ai-table">
                <thead><tr>${head}</tr></thead>
                <tbody>${body}</tbody>
            </table>
        </div>
        ${hidden > 0 ? `<p class="ai-more">y ${hidden} resultado${hidden === 1 ? '' : 's'} más…</p>` : ''}
    `;
}

function openLink(href, label) {
    if (!href) {
        return '';
    }

    return `
        <a class="ai-open-link" href="${escapeHtml(href)}">
            ${escapeHtml(label || 'Abrir en el panel')}
            <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg>
        </a>
    `;
}

function detailRows(items) {
    if (!Array.isArray(items) || items.length === 0) {
        return '';
    }

    const rows = items
        .map((item) => `
            <div class="ai-detail-row">
                <span>${escapeHtml(item.label || '')}</span>
                <strong>${escapeHtml(item.value ?? '—')}</strong>
            </div>
        `)
        .join('');

    return `<div class="ai-detail">${rows}</div>`;
}

function successHtml(view) {
    return `
        <p>${escapeHtml(view.text || 'Listo.')}</p>
        ${detailRows(view.items)}
        ${view.note ? `<p class="ai-note">${escapeHtml(view.note)}</p>` : ''}
        ${openLink(view.href, view.hrefLabel)}
    `;
}

function confirmHtml(view) {
    return `
        <p>${escapeHtml(view.text || 'Revisa los datos antes de guardar.')}</p>
        ${detailRows(view.items)}
        ${view.note ? `<p class="ai-warn">${escapeHtml(view.note)}</p>` : ''}
        <div class="ai-confirm-actions">
            <button type="button" class="ai-btn ai-btn-primary" data-ai-confirm>
                ${escapeHtml(view.confirmLabel || 'Confirmar')}
            </button>
            <button type="button" class="ai-btn" data-ai-cancel>Cancelar</button>
        </div>
    `;
}

function statsHtml(view) {
    const items = (view.items || [])
        .map((item) => `
            <div class="ai-stat">
                <strong>${escapeHtml(item.value ?? '—')}</strong>
                <span>${escapeHtml(item.label || '')}</span>
            </div>
        `)
        .join('');

    return `
        <div class="ai-stats">${items}</div>
        ${view.table ? tableHtml(view.table) : ''}
        ${openLink(view.href, view.hrefLabel)}
    `;
}

function groupsHtml(view) {
    return (view.groups || [])
        .map((group) => `
            <div class="ai-group">
                <h4>${escapeHtml(group.label || '')}</h4>
                ${tableHtml(group)}
            </div>
        `)
        .join('') + openLink(view.href, view.hrefLabel);
}

/**
 * @param {{
 *   kind: string,
 *   title?: string,
 *   subtitle?: string,
 *   note?: string,
 *   columns?: string[],
 *   rows?: Array<Array<unknown>>,
 *   total?: number,
 *   empty?: string,
 *   items?: Array<{label: string, value: unknown, hint?: string}>,
 *   groups?: Array<{label: string, columns: string[], rows: Array<Array<unknown>>, total?: number, empty?: string}>,
 *   href?: string,
 *   hrefLabel?: string,
 *   fileName?: string,
 *   blobUrl?: string,
 *   size?: number,
 *   image?: string,
 *   text?: string,
 * }} view
 */
export function renderView(view) {
    const title = view.title
        ? `<div class="ai-view-head"><strong>${escapeHtml(view.title)}</strong>${view.subtitle ? `<span>${escapeHtml(view.subtitle)}</span>` : ''}</div>`
        : '';

    let body = '';

    switch (view.kind) {
        case 'stats':
            body = statsHtml(view);
            break;
        case 'groups':
            body = groupsHtml(view);
            break;
        case 'download':
            body = `
                <p>${escapeHtml(view.text || 'Reporte listo.')}</p>
                <div class="ai-download">
                    <svg class="icon" aria-hidden="true"><use href="#i-download"></use></svg>
                    <a href="${escapeHtml(view.blobUrl || '#')}" download="${escapeHtml(view.fileName || 'reporte')}">
                        ${escapeHtml(view.fileName || 'Descargar reporte')}
                    </a>
                    <small>${escapeHtml(`${Math.max(1, Math.round((view.size || 0) / 1024))} KB`)}</small>
                </div>
            `;
            break;
        case 'qr':
            body = `
                <div class="ai-qr">
                    ${view.image
                        ? `<img src="${escapeHtml(view.image)}" alt="Código QR del médico" loading="lazy">`
                        : '<p class="ai-empty">Todavía no has subido tu código QR.</p>'}
                    ${openLink(view.href, view.hrefLabel)}
                </div>
            `;
            break;
        case 'nav':
            body = `
                <p>${escapeHtml(view.text || '')}</p>
                ${openLink(view.href, view.hrefLabel)}
            `;
            break;
        case 'confirm':
            body = confirmHtml(view);
            break;
        case 'success':
            body = successHtml(view);
            break;
        case 'table':
        default:
            body = tableHtml(view) + openLink(view.href, view.hrefLabel);
            break;
    }

    return `${title}${body}`;
}
