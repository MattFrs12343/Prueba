<?php
/**
 * Botón flotante y modal del asistente "Vida IA" (solo super_admin).
 *
 * No es IA real: es una animación de "pensando" seguida de una llamada a los
 * endpoints de reportes que ya existen (/api/reportes/{tipo}/pdf|csv). Ver
 * public/assets/panel/js/ai-assistant.js.
 */
?>
<button class="ai-chat-fab" type="button" data-ai-chat-open aria-haspopup="dialog" aria-controls="modal-ai-asistente" aria-label="Abrir Vida IA, asistente de reportes">
    <svg class="icon" aria-hidden="true"><use href="#i-robot"></use></svg>
</button>

<div class="modal ai-chat-modal" id="modal-ai-asistente" aria-hidden="true">
    <div class="modal-backdrop" data-modal-close></div>
    <div class="modal-panel ai-chat-panel" role="dialog" aria-modal="true" aria-labelledby="ai-chat-title">
        <header class="modal-head ai-chat-head">
            <div class="ai-chat-head-info">
                <span class="ai-chat-avatar" aria-hidden="true">
                    <svg class="icon"><use href="#i-robot"></use></svg>
                </span>
                <div>
                    <h2 id="ai-chat-title">Vida IA</h2>
                    <small>Asistente de reportes</small>
                </div>
            </div>
            <button class="modal-close" type="button" data-modal-close aria-label="Cerrar">
                <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
            </button>
        </header>

        <div class="ai-chat-body" data-ai-chat-log aria-live="polite"></div>

        <form class="ai-chat-input-row" data-ai-chat-form novalidate>
            <button class="ai-chat-mic" type="button" data-ai-chat-mic aria-label="Dictar por voz">
                <svg class="icon" aria-hidden="true"><use href="#i-mic"></use></svg>
            </button>
            <input type="text" data-ai-chat-input placeholder="Escribe o dicta tu solicitud…" autocomplete="off" maxlength="300">
            <button class="ai-chat-send" type="submit" aria-label="Enviar">
                <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg>
            </button>
        </form>
    </div>
</div>
