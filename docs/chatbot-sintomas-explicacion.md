# Chatbot de síntomas del kiosco ("Dr. Alex")

## ¿Qué es?

Es un asistente que aparece automáticamente cuando alguien abre la pantalla de bienvenida del kiosco. Le hace preguntas al paciente sobre lo que siente y, al final, le recomienda una especialidad médica. Si el paciente quiere, el chat lo lleva directo a agendar la cita sin salir de la conversación.

No usa IA generativa ni llamadas a ningún servicio externo. Es un árbol de decisión fijo escrito a mano: cada respuesta del usuario lleva a la siguiente pregunta predefinida, hasta llegar a una especialidad recomendada. Por eso es gratis y funciona sin conexión a ningún proveedor de IA.

## Cómo se arma la conversación

1. El paciente escribe en texto libre qué le pasa (ej: "me duele la cabeza").
2. El chatbot busca palabras clave en esa frase para ubicarla dentro de una de 10 categorías generales (dolor de cabeza, estómago, piel, garganta, niño, embarazo, etc.).
3. A partir de ahí, hace **siempre al menos 3 preguntas de confirmación** (de opción múltiple, no texto libre) para afinar el diagnóstico antes de recomendar una especialidad. Esto es a propósito: evita que una sola palabra mande a alguien a la especialidad equivocada.
4. Si la frase inicial no se entiende o el paciente escribe algo muy ambiguo, el bot pide que la vuelva a describir una vez; si sigue sin entenderla, muestra una lista de categorías generales para que el paciente elija directamente (así nunca se queda trabado sin salida).
5. Al final muestra la especialidad recomendada con una foto/descripción, y pregunta "¿Quieres agendar una cita para esto?".
6. Si dice que sí, el mismo chat le pide la cédula (ahí es el único momento en que se permiten números — en cualquier otro paso del chat, si escribís números te lo bloquea, porque se supone que ahí solo describís síntomas).
7. Con la cédula, el chat llama a la misma API que usa el flujo normal del kiosco para identificar al paciente, y lo continúa directo hacia el flujo ya existente de agendar cita (especialidad → médico → horario → confirmar → pago → ficha). No duplica esa pantalla, solo lo empuja a entrar ya con la especialidad pre-seleccionada.

## Personaje "Dr. Alex"

Es solo una animación visual: una imagen de un doctor que aparece presentándose la primera vez que se abre el chat (se agranda un poco y muestra un globo de texto), y después queda "acoplado" al costado del chat, más chico, mientras dura la conversación. No tiene lógica propia, es puramente decorativo — reacciona a cuándo el modal del chat está abierto o cerrado.

## Dónde está el código (por si tu amigo quiere mirarlo)

| Qué | Archivo |
|---|---|
| Lógica del árbol de preguntas | `public/assets/kiosco/js/kiosco-sintomas.js` |
| Animación del Dr. Alex | `public/assets/kiosco/js/kiosco-chat-buddy.js` |
| Estilos del chat/modal | `public/assets/kiosco/css/kiosco.css` (buscar `.chat-*`) |
| Markup HTML del modal | `app/views/kiosco/index.php` |
| Dónde se cargan los scripts | `app/views/layouts/kiosco.php` |

Todo vive en el frontend del kiosco. No toca el backend de PHP más que para reusar la misma API de identificación de pacientes que ya existía (`/api/kiosco/identificar`), así que no hay nada nuevo que revisar del lado del servidor.
