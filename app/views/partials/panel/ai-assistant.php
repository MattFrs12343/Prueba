<?php
/**
 * Botón flotante y modal del asistente "Vida IA".
 *
 * No es un LLM: es un motor de intenciones propio que consulta la API real
 * con la sesión del usuario. Las capacidades se filtran por rol y por las
 * secciones visibles del sidebar (`$panelMenuData`, definido en menu.php).
 * Ver public/assets/panel/js/ai-assistant.js y public/assets/panel/js/ai/.
 */

$asistenteRol = (string) ($rol ?? '');
$asistenteRolLabel = ($roles ?? [])[$asistenteRol] ?? 'Panel';
$asistenteMenu = $panelMenuData ?? [];
?>
<script>
    window.PANEL = window.PANEL || {};
    window.PANEL.menu = <?= json_encode(
        $asistenteMenu,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
    ) ?>;
</script>

<button class="ai-chat-fab" type="button" data-ai-chat-open aria-haspopup="dialog" aria-controls="modal-ai-asistente" aria-label="Abrir Vida IA, asistente del panel">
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
                    <small>Asistente del panel · <?= e($asistenteRolLabel) ?></small>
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
            <input type="text" data-ai-chat-input placeholder="Pregunta o dicta lo que necesitas…" autocomplete="off" maxlength="300">
            <button class="ai-chat-send" type="submit" aria-label="Enviar">
                <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg>
            </button>
        </form>
    </div>
</div>
