<?php

declare(strict_types=1);

use App\Controllers\Api\AgendaApiController;
use App\Controllers\Api\AuditoriaApiController;
use App\Controllers\Api\CitaApiController;
use App\Controllers\Api\CobroApiController;
use App\Controllers\Api\ConsultaApiController;
use App\Controllers\Api\DisponibilidadApiController;
use App\Controllers\Api\EspecialidadApiController;
use App\Controllers\Api\ExamenApiController;
use App\Controllers\Api\FichaApiController;
use App\Controllers\Api\HorarioApiController;
use App\Controllers\Api\KioscoApiController;
use App\Controllers\Api\MedicoApiController;
use App\Controllers\Api\PacienteApiController;
use App\Controllers\Api\PagoApiController;
use App\Controllers\Api\PedidoApiController;
use App\Controllers\Api\PublicApiController;
use App\Controllers\Api\ReporteApiController;
use App\Controllers\Api\UsuarioApiController;
use App\Core\Response;

$router->get('/api/health', static function (): Response {
    return json_ok([
        'status' => 'ok',
        'time' => date(DATE_ATOM),
    ]);
});

$router->get('/api/csrf', static function (): Response {
    return json_ok([
        'token' => csrf_token(),
    ]);
});

$router->get('/api/me', static function (): Response {
    $user = auth();

    if ($user === null) {
        abort(401, 'No autenticado.');
    }

    return json_ok($user);
});

// Landing / reserva web (M-15, M-16)
$router->get('/api/public/especialidades', [PublicApiController::class, 'especialidades']);
$router->get('/api/public/medicos', [PublicApiController::class, 'medicos']);
$router->get('/api/public/disponibilidad', [PublicApiController::class, 'disponibilidad']);
$router->post('/api/public/reservar', [PublicApiController::class, 'reservar'], ['role:paciente', 'csrf:same-origin']);
$router->get('/api/public/pedido', [PublicApiController::class, 'pedido']);

// Kiosco (M-23, M-24). Las rutas protegidas usan el middleware `kiosk`.
$router->post('/api/kiosco/sesion', [KioscoApiController::class, 'sesion']);

$router->group('/api/kiosco', static function ($router): void {
    $router->post('/identificar', [KioscoApiController::class, 'identificar']);
    $router->post('/registrar', [KioscoApiController::class, 'registrar']);
    $router->get('/especialidades', [KioscoApiController::class, 'especialidades']);
    $router->get('/medicos', [KioscoApiController::class, 'medicos']);
    $router->get('/disponibilidad', [KioscoApiController::class, 'disponibilidad']);
    $router->post('/reservar', [KioscoApiController::class, 'reservar']);
    $router->get('/citas/{id}/pago', [KioscoApiController::class, 'estadoPago']);
    $router->post('/ficha', [KioscoApiController::class, 'ficha']);
    $router->get('/ficha/{codigo}', [KioscoApiController::class, 'verFicha']);
}, ['kiosk']);

// APIs administrativas (M-20). Las escrituras exigen CSRF.
$router->group('/api', static function ($router): void {
    // Usuarios
    $router->get('/usuarios', [UsuarioApiController::class, 'index'], ['role:admin,super_admin']);
    $router->post('/usuarios', [UsuarioApiController::class, 'store'], ['role:admin,super_admin', 'csrf']);
    $router->get('/usuarios/{id}', [UsuarioApiController::class, 'show'], ['role:admin,super_admin']);
    $router->put('/usuarios/{id}', [UsuarioApiController::class, 'update'], ['role:admin,super_admin', 'csrf']);
    $router->patch('/usuarios/{id}/estado', [UsuarioApiController::class, 'estado'], ['role:admin,super_admin', 'csrf']);
    $router->patch('/usuarios/{id}/desbloquear', [UsuarioApiController::class, 'desbloquear'], ['role:admin,super_admin', 'csrf']);

    // Médicos
    $router->get('/medicos', [MedicoApiController::class, 'index'], ['role:admin,super_admin,recepcionista']);
    $router->post('/medicos', [MedicoApiController::class, 'store'], ['role:admin,super_admin', 'csrf']);
    $router->get('/medicos/{id}', [MedicoApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->put('/medicos/{id}', [MedicoApiController::class, 'update'], ['role:admin,super_admin,medico', 'csrf']);
    $router->patch('/medicos/{id}/estado', [MedicoApiController::class, 'estado'], ['role:admin,super_admin', 'csrf']);
    $router->put('/medicos/{id}/especialidades', [MedicoApiController::class, 'especialidades'], ['role:admin,super_admin', 'csrf']);
    $router->post('/medicos/{id}/qr', [MedicoApiController::class, 'qr'], ['role:medico', 'csrf']);
    $router->post('/medicos/{id}/recepcionistas', [MedicoApiController::class, 'recepcionista'], ['role:admin,super_admin', 'csrf']);

    // Especialidades
    $router->get('/especialidades', [EspecialidadApiController::class, 'index'], ['role:admin,super_admin,recepcionista']);
    $router->post('/especialidades', [EspecialidadApiController::class, 'store'], ['role:admin,super_admin', 'csrf']);
    $router->get('/especialidades/{id}', [EspecialidadApiController::class, 'show'], ['role:admin,super_admin']);
    $router->put('/especialidades/{id}', [EspecialidadApiController::class, 'update'], ['role:admin,super_admin', 'csrf']);
    $router->patch('/especialidades/{id}/estado', [EspecialidadApiController::class, 'estado'], ['role:admin,super_admin', 'csrf']);

    // Horarios, cupos y bloqueos
    $router->get('/medicos/{medico}/horarios', [HorarioApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/medicos/{medico}/horarios', [HorarioApiController::class, 'store'], ['role:admin,super_admin', 'csrf']);
    $router->put('/horarios/{id}', [HorarioApiController::class, 'update'], ['role:admin,super_admin', 'csrf']);
    $router->delete('/horarios/{id}', [HorarioApiController::class, 'destroy'], ['role:admin,super_admin', 'csrf']);
    $router->get('/medicos/{medico}/bloqueos', [HorarioApiController::class, 'bloqueos'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/medicos/{medico}/bloqueos', [HorarioApiController::class, 'storeBloqueo'], ['role:admin,super_admin', 'csrf']);

    // Disponibilidad interna
    $router->get('/disponibilidad', [DisponibilidadApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);

    // Citas, agenda, reportes y auditoría (M-21)
    $router->get('/citas', [CitaApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/citas', [CitaApiController::class, 'store'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->get('/citas/{id}/historial-estados', [CitaApiController::class, 'historial'], ['role:admin,super_admin']);
    $router->get('/citas/{id}', [CitaApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente']);
    $router->put('/citas/{id}/reprogramar', [CitaApiController::class, 'reprogramar'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->patch('/citas/{id}/cancelar', [CitaApiController::class, 'cancelar'], ['role:admin,super_admin,recepcionista,recepcionista_medico,paciente', 'csrf']);
    $router->patch('/citas/{id}/atender', [CitaApiController::class, 'atender'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico', 'csrf']);
    $router->patch('/citas/{id}/inasistencia', [CitaApiController::class, 'inasistencia'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico', 'csrf']);
    $router->post('/citas/{id}/reconsulta', [CitaApiController::class, 'reconsulta'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico', 'csrf']);

    // Pacientes (M-27)
    $router->get('/pacientes', [PacienteApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->get('/pacientes/buscar', [PacienteApiController::class, 'buscar'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/pacientes', [PacienteApiController::class, 'store'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->get('/pacientes/{id}', [PacienteApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->put('/pacientes/{id}', [PacienteApiController::class, 'update'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->patch('/pacientes/{id}/estado', [PacienteApiController::class, 'estado'], ['role:admin,super_admin', 'csrf']);
    $router->get('/pacientes/{paciente}/citas', [AgendaApiController::class, 'historialPaciente'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->get('/pacientes/{paciente}/historia', [PacienteApiController::class, 'historia'], ['role:medico,paciente']);

    // Fichas y pagos (M-28)
    $router->get('/fichas', [FichaApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->get('/fichas/{codigo}', [FichaApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/fichas/{codigo}/reimprimir', [FichaApiController::class, 'reimprimir'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico', 'csrf']);
    $router->get('/pagos', [PagoApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/pagos', [PagoApiController::class, 'store'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico', 'csrf']);
    $router->get('/pagos/{id}', [PagoApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);

    // Cobros de consulta, adelantos, saldos, reembolsos y cancelaciones
    $router->get('/cobros/pendientes', [CobroApiController::class, 'pendientes'], ['role:admin,super_admin,recepcionista,recepcionista_medico']);
    $router->get('/cobros/ordenes-pendientes', [CobroApiController::class, 'ordenesPendientes'], ['role:admin,super_admin,recepcionista,recepcionista_medico']);
    $router->post('/cobros/expirar', [CobroApiController::class, 'expirar'], ['role:admin,super_admin,recepcionista', 'csrf']);
    $router->get('/citas/{id}/cobro', [CobroApiController::class, 'resumen'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente']);
    $router->post('/citas/{id}/adelanto', [CobroApiController::class, 'iniciarAdelanto'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente', 'csrf']);
    $router->post('/citas/{id}/adelanto/confirmar', [CobroApiController::class, 'confirmarAdelanto'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->post('/citas/{id}/saldo', [CobroApiController::class, 'cobrarSaldo'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->get('/citas/{id}/cancelacion/opciones', [CobroApiController::class, 'opcionesCancelacion'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente']);
    $router->post('/citas/{id}/cancelacion/reprogramar', [CobroApiController::class, 'reprogramar'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente', 'csrf']);
    $router->post('/citas/{id}/cancelacion/definitiva', [CobroApiController::class, 'cancelarDefinitivo'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente', 'csrf']);
    $router->post('/citas/{id}/reembolso/entregar', [CobroApiController::class, 'entregarReembolso'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);
    $router->post('/ordenes/{id}/pago', [CobroApiController::class, 'pagarOrden'], ['role:admin,super_admin,recepcionista,recepcionista_medico', 'csrf']);

    // Catálogo de exámenes de laboratorio/imagen (precios de recepción)
    $router->get('/examenes', [ExamenApiController::class, 'index'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->post('/examenes', [ExamenApiController::class, 'store'], ['role:admin,super_admin,recepcionista', 'csrf']);
    $router->get('/examenes/{id}', [ExamenApiController::class, 'show'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->put('/examenes/{id}', [ExamenApiController::class, 'update'], ['role:admin,super_admin,recepcionista', 'csrf']);
    $router->patch('/examenes/{id}/estado', [ExamenApiController::class, 'estado'], ['role:admin,super_admin,recepcionista', 'csrf']);

    // Portal del paciente (M-33)
    $router->get('/me/perfil', [PacienteApiController::class, 'perfil'], ['role:paciente']);
    $router->put('/me/perfil', [PacienteApiController::class, 'actualizarPerfil'], ['role:paciente', 'csrf']);
    $router->get('/me/citas', [PacienteApiController::class, 'misCitas'], ['role:paciente']);
    $router->get('/me/historial', [PacienteApiController::class, 'historial'], ['role:paciente']);
    $router->put('/me/password', [PacienteApiController::class, 'cambiarPassword'], ['role:paciente', 'csrf']);

    $router->get('/medicos/{medico}/agenda', [AgendaApiController::class, 'medico'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->get('/medicos/{medico}/agenda/dia', [AgendaApiController::class, 'dia'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico']);
    $router->get('/pacientes/{paciente}/historial', [AgendaApiController::class, 'historialPaciente'], ['role:admin,super_admin,recepcionista,recepcionista_medico,medico,paciente']);

    $router->get('/reportes/citas', [ReporteApiController::class, 'citas'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/citas-por-medico', [ReporteApiController::class, 'citasPorMedico'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/citas-por-especialidad', [ReporteApiController::class, 'citasPorEspecialidad'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/citas-por-estado', [ReporteApiController::class, 'citasPorEstado'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/pacientes', [ReporteApiController::class, 'pacientes'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/asistencia', [ReporteApiController::class, 'asistencia'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/agenda-diaria', [ReporteApiController::class, 'agendaDiaria'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/{tipo}/csv', [ReporteApiController::class, 'csv'], ['role:admin,super_admin,recepcionista']);
    $router->get('/reportes/{tipo}/pdf', [ReporteApiController::class, 'pdf'], ['role:admin,super_admin,recepcionista']);
    $router->get('/dashboard/admin', [ReporteApiController::class, 'dashboardAdmin'], ['role:admin,super_admin']);
    $router->get('/dashboard/medico', [ReporteApiController::class, 'dashboardMedico'], ['role:medico']);

    $router->get('/auditoria', [AuditoriaApiController::class, 'index'], ['role:admin,super_admin']);
    $router->get('/auditoria/{id}', [AuditoriaApiController::class, 'show'], ['role:admin,super_admin']);

    // Historia clínica y pedidos (M-31)
    $router->post('/citas/{id}/consulta', [ConsultaApiController::class, 'crear'], ['role:medico', 'csrf']);
    $router->get('/consultas/{id}', [ConsultaApiController::class, 'mostrar'], ['role:medico,paciente']);
    $router->post('/consultas/{id}/recetas', [ConsultaApiController::class, 'crearReceta'], ['role:medico', 'csrf']);
    $router->get('/recetas/{id}', [ConsultaApiController::class, 'mostrarReceta'], ['role:medico,paciente']);
    $router->get('/recetas/{id}/imprimir', [ConsultaApiController::class, 'imprimirReceta'], ['role:medico,paciente']);
    $router->post('/consultas/{id}/documentos', [ConsultaApiController::class, 'crearDocumento'], ['role:medico', 'csrf']);
    $router->get('/documentos/{id}/imprimir', [ConsultaApiController::class, 'imprimirDocumento'], ['role:medico,paciente']);
    $router->post('/consultas/{id}/ordenes', [ConsultaApiController::class, 'crearOrden'], ['role:medico', 'csrf']);
    $router->get('/ordenes/{id}/imprimir', [ConsultaApiController::class, 'imprimirOrden'], ['role:medico,paciente']);
    $router->post('/ordenes/{id}/resultados', [ConsultaApiController::class, 'crearResultado'], ['role:medico', 'csrf']);
    $router->post('/pedidos/{tipo}/{id}/enviar', [PedidoApiController::class, 'enviar'], ['role:medico,recepcionista_medico', 'csrf']);
}, ['auth']);

