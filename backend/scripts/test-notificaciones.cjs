const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { NotificacionesService } = require('../dist/notificaciones/notificaciones.service');
const { RecordatorioVacacionesService } = require('../dist/vacaciones/recordatorio-vacaciones.service');

/** Cambia una variable de entorno durante la prueba y la deja como estaba. */
function conEntorno(t, nombre, valor) {
  const antes = process.env[nombre];
  if (valor === undefined) delete process.env[nombre];
  else process.env[nombre] = valor;
  t.after(() => {
    if (antes === undefined) delete process.env[nombre];
    else process.env[nombre] = antes;
  });
}

/** Un Hub falso que guarda cada envío y responde 202. No sale nada a la red; datos ficticios. */
function hubFalso(t) {
  conEntorno(t, 'NOTIFY_URL', 'http://hub.prueba');
  conEntorno(t, 'NOTIFY_API_KEY', 'clave-de-prueba');
  const envios = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    envios.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 'evt-1', status: 'accepted' }), { status: 202 });
  };
  t.after(() => { globalThis.fetch = original; });
  return envios;
}

const directorio = { ciDe: async () => '1234567' };

test('aprobada: la boleta viaja como adjunto, en base64', async (t) => {
  const envios = hubFalso(t);
  const pdf = Buffer.from('%PDF-1.3 boleta de prueba');
  await new NotificacionesService(directorio).solicitudResuelta({
    tipo: 'rrhh.vacaciones.aprobada', empId: 5, solicitudId: 7, fechas: ['2099-03-10'], dias: 1,
    tipoSolicitud: 'PROGRAMADA', comentario: '', boleta: { nombre: 'Boleta_Vacacion_7.pdf', pdf },
  });
  assert.equal(envios.length, 1);
  const [envio] = envios;
  assert.equal(envio.url, 'http://hub.prueba/v1/events');
  assert.equal(envio.headers['idempotency-key'], 'rrhh-vacaciones:rrhh.vacaciones.aprobada:7');
  assert.deepEqual(envio.body.subject, { source: 'rrhh', id: '5', ci: '1234567' });
  assert.deepEqual(envio.body.data, { solicitudId: 7, fechas: ['2099-03-10'], dias: 1, tipo: 'PROGRAMADA' });
  assert.deepEqual(envio.body.attachments, [
    { fileName: 'Boleta_Vacacion_7.pdf', contentType: 'application/pdf', content: pdf.toString('base64') },
  ]);
});

test('sin boleta, o en la rechazada, el sobre no lleva attachments', async (t) => {
  const envios = hubFalso(t);
  const service = new NotificacionesService(directorio);
  const base = { empId: 5, solicitudId: 7, fechas: ['2099-03-10'], dias: 1 };
  await service.solicitudResuelta({ ...base, tipo: 'rrhh.vacaciones.aprobada', boleta: null });
  await service.solicitudResuelta({
    ...base, tipo: 'rrhh.vacaciones.rechazada', boleta: { nombre: 'x.pdf', pdf: Buffer.from('%PDF-') },
  });
  assert.equal(envios.length, 2);
  for (const envio of envios) assert.ok(!('attachments' in envio.body));
});

test('reemplazo: el evento es del reemplazante, con una clave por solicitud y persona', async (t) => {
  const envios = hubFalso(t);
  const r = await new NotificacionesService(directorio).reemplazo({
    empId: '31', solicitudId: 7, titular: '  Ana Pérez ', fechas: ['2099-03-10', '2099-03-11'], dias: 2,
  });
  assert.equal(r, 'publicado');
  const [envio] = envios;
  assert.equal(envio.body.type, 'rrhh.vacaciones.reemplazo');
  assert.equal(envio.headers['idempotency-key'], 'rrhh-vacaciones:rrhh.vacaciones.reemplazo:7:31');
  assert.deepEqual(envio.body.subject, { source: 'rrhh', id: '31', ci: '1234567' });
  assert.deepEqual(envio.body.data, { solicitudId: 7, titular: 'Ana Pérez', fechas: ['2099-03-10', '2099-03-11'], dias: 2 });
});

test('recordatorio del día anterior: apagado si no hay una hora válida', (t) => {
  const arrancar = (valor) => {
    conEntorno(t, 'VACACIONES_RECORDATORIO_HORA', valor);
    const service = new RecordatorioVacacionesService({}, { configurado: true });
    service.onModuleInit();
    service.onModuleDestroy();
    return service.hora;
  };
  assert.equal(arrancar(undefined), null);
  assert.equal(arrancar(''), null);
  assert.equal(arrancar('off'), null);
  assert.equal(arrancar('nueve'), null);
  assert.equal(arrancar('22:00'), null);
  assert.equal(arrancar('09:00'), '09:00');
});

test('recordatorio del día anterior: un aviso sin_aprobar por vacación, y el reintento no lo repite', async (t) => {
  const envios = hubFalso(t);
  const consultadas = [];
  const vacaciones = {
    sinAprobarQueEmpiezan: async (fecha) => {
      consultadas.push(fecha);
      return [{ solicitudId: 101, empId: '5', fechas: ['2099-03-10', '2099-03-11'], dias: 2 }];
    },
  };
  const service = new RecordatorioVacacionesService(vacaciones, new NotificacionesService(directorio));
  const ahora = Date.UTC(2099, 2, 9, 13, 0); // las 09:00 del 09/03/2099 en La Paz
  assert.equal(await service.publicarLasDeManana(ahora), 0);
  assert.equal(await service.publicarLasDeManana(ahora), 0);
  assert.deepEqual(consultadas, ['2099-03-10', '2099-03-10']);
  assert.equal(envios.length, 1);
  const [envio] = envios;
  assert.equal(envio.body.type, 'rrhh.vacaciones.sin_aprobar');
  assert.equal(envio.headers['idempotency-key'], 'rrhh-vacaciones:rrhh.vacaciones.sin_aprobar:101:2099-03-10');
  assert.deepEqual(envio.body.subject, { source: 'rrhh', id: '5', ci: '1234567' });
  assert.deepEqual(envio.body.data, { solicitudId: 101, fechas: ['2099-03-10', '2099-03-11'], dias: 2 });
});
