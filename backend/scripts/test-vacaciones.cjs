const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const {
  VacacionesService, toIsoDate, leerComment, escribirComment, confirmarReemplazos,
} = require('../dist/vacaciones/vacaciones.service');
const { parseSolicitud, renderVacacionPdf, detalleDesdeFechas } = require('../dist/vacaciones/vacacion-pdf');

const status = code => error => error.getStatus() === code;
const noDb = { query: () => { throw new Error('No debe consultar'); } };

test('fechas: acepta AAAA-MM-DD y DD-MM-AAAA, rechaza fechas imposibles', () => {
  assert.equal(toIsoDate('2026-11-04'), '2026-11-04');
  assert.equal(toIsoDate('04-11-2026'), '2026-11-04');
  assert.equal(toIsoDate('2026-11-04T10:00:00Z'), '2026-11-04');
  assert.equal(toIsoDate('2026-02-30'), null);
});

test('los parámetros se enlazan, no se concatenan en el SQL', async () => {
  const service = new VacacionesService({ query: async (sql, params) => {
    assert.equal(sql, 'CALL "MINOILDES"."RH__API_RecomendarReemplazante"(?)');
    assert.deepEqual(params, ["1'); DROP TABLE X;--"]);
    return [{ NOMBRE: 'A' }];
  } });
  assert.deepEqual(await service.recomendarReemplazante("1'); DROP TABLE X;--"),
    { empId: "1'); DROP TABLE X;--", reemplazantes: [{ NOMBRE: 'A' }] });
});

test('empleado: separa reemplazos concatenados', async () => {
  const service = new VacacionesService({ query: async () => [{
    EmpleadoID: 1, EmpleadoNombre: 'Ana', Departamento: 'TI', Anios: 3, Disponible: 5, ManagerID: 9,
    ReemplazosNombres: 'Luis, Eva', ReemplazosCargos: 'Dev, QA', ReemplazosPhones: '7, 8', ReemplazosTipo: 'T, P',
  }] });
  const [emp] = await service.getEmpleadoData('1');
  assert.equal(emp.departamento, 'TI');
  assert.equal(emp.vacation.available, 5);
  assert.equal(emp.manager.id_manager, 9);
  assert.deepEqual(emp.replacements, [
    { id: 1, name: 'Luis', cargo: 'Dev', phone: '7', type: 'T' },
    { id: 2, name: 'Eva', cargo: 'QA', phone: '8', type: 'P' },
  ]);
  assert.deepEqual(await new VacacionesService({ query: async () => [] }).getEmpleadoData('1'), []);
});

test('solicitudes por empleado: agrupa fechas y adjunta reemplazantes en una sola consulta', async () => {
  const calls = [];
  const service = new VacacionesService({ query: async (sql, params) => {
    calls.push(params);
    if (sql.startsWith('CALL')) return [
      { ID_SOLICITUD: 1, EMP_ID: 5, ESTADO: 'PROCESO', FECHA: '2026-11-10', TURNO: 'COMPLETO' },
      { ID_SOLICITUD: 1, EMP_ID: 5, ESTADO: 'PROCESO', FECHA: '2026-11-11', TURNO: 'TARDE' },
      { ID_SOLICITUD: 2, EMP_ID: 5, ESTADO: 'APROBADO', FECHA: '2026-12-01', TURNO: 'MAÑANA' },
    ];
    return [{ ID_SOLICITUD: 1, ID_REEMPLAZO: 7, NOMBRE: 'Luis' }];
  } });
  const { data } = await service.getVacacionesPorEmpleado('5');
  assert.equal(data.length, 2);
  assert.equal(data[0].fechas.length, 2);
  assert.deepEqual(data[0].reemplazantes, [{ ID_REEMPLAZO: 7, NOMBRE: 'Luis' }]);
  assert.deepEqual(data[1].reemplazantes, []);
  assert.deepEqual(calls[1], [1, 2]);
});

test('actualizar estado valida antes de llamar a HANA', async () => {
  const service = new VacacionesService(noDb);
  await assert.rejects(service.actualizarEstado({ id_solicitud: 1, estado: 'OTRO' }), status(400));
  await assert.rejects(service.actualizarEstado({ id_solicitud: 'x', estado: 'APROBADO' }), status(400));
  await assert.rejects(service.actualizarEstado({ id_solicitud: 1, estado: 'APROBADO', comentario: 'x'.repeat(201) }), status(400));
});

test('registrar solicitud: medio día por turno, transacción y 422 con errores', async () => {
  assert.equal(VacacionesService.diasPorTurno('mañana'), 0.5);
  assert.equal(VacacionesService.diasPorTurno('Tarde'), 0.5);
  assert.equal(VacacionesService.diasPorTurno('COMPLETO'), 1);

  const sqls = [];
  const service = new VacacionesService({ transaction: async work => work(async (sql, params) => {
    sqls.push([sql, params]);
    return sql.includes('MAX') ? [{ ID: 42 }] : [];
  }) });
  const result = await service.storeVacationData({
    emp_id: '5', tipo: 'VACACION', manager_id: '9',
    detalle: [{ fecha: '2026-11-10', turno: 'COMPLETO' }, { fecha: '11-11-2026', turno: 'TARDE' }],
    reemplazantes: [{ nombre: 'Luis' }],
  });
  assert.deepEqual(result, { status: 'success', solicitud_id: 42, total_dias: 1.5 });
  assert.equal(sqls[2][1][1], '2026-11-10');
  assert.equal(sqls[3][1][1], '2026-11-11');
  assert.deepEqual(sqls[4][1], [42, null, 'Luis', null, null, 'TEMPORAL']);

  await assert.rejects(new VacacionesService(noDb).storeVacationData({ detalle: [] }),
    e => e.getStatus() === 422 && 'emp_id' in e.getResponse().errors);
});

test('SAP: detecta fechas duplicadas con parámetros enlazados (409)', async () => {
  const service = new VacacionesService({ query: async (sql, params) => {
    assert.match(sql, /LIKE '%' \|\| \? \|\| '%'/);
    // La fecha entera para las boletas viejas y su mes para las del formato corto.
    assert.deepEqual(params, [5, '10-11-2026', '11-11-2026', '/11/2026']);
    // La segunda cae en el mismo mes pero no tiene ninguna de las dos fechas.
    return [{ U_COMMENT: 'Fechas, 11-11-2026: COMPLETO' }, { U_COMMENT: '20 al 22/11/2026' }];
  } });
  await assert.rejects(service.addVacation({ EMPID: 5, FROMDATE: '2026-11-10', TODATE: '2026-11-11',
    COMMENT: '10-11-2026: COMPLETO, 11-11-2026: TARDE' }), e => e.getStatus() === 409
      && e.getResponse().fechas_duplicadas.join() === '11-11-2026');
});

test('SAP: un duplicado en una boleta del formato corto también se detecta', async () => {
  const service = new VacacionesService({ query: async (sql) => {
    if (sql.includes('U_COMMENT')) return [{ U_COMMENT: '09 al 12/11/2026 | Viaje' }];
    throw new Error('No debe insertar');
  } });
  await assert.rejects(service.addVacation({ EMPID: 5, COMMENT: '12-11-2026: COMPLETO, 13-11-2026: COMPLETO' }),
    e => e.getStatus() === 409 && e.getResponse().fechas_duplicadas.join() === '12-11-2026');
});

test('COMMENT: el formato corto agrupa por mes, junta días seguidos y se vuelve a leer igual', () => {
  const dias = [
    ...['10', '11', '12', '13', '14', '16', '17', '18', '19', '20', '21', '23', '24', '25', '26', '27', '28', '30']
      .map((d) => ({ ddmm: `${d}-11-2026`, turno: 'COMPLETO' })),
    { ddmm: '01-12-2026', turno: 'COMPLETO' },
    { ddmm: '02-12-2026', turno: 'TARDE' },
    { ddmm: '03-12-2026', turno: 'MAÑANA' },
    { ddmm: '04-12-2026', turno: 'MAÑANA' },
  ];
  const largo = ['Viaje, con familia', ...dias.map((d) => `${d.ddmm}: ${d.turno}`)].join(', ');
  const leido = leerComment(largo);
  assert.equal(leido.corto, false);
  assert.equal(leido.texto, 'Viaje, con familia');
  assert.deepEqual(leido.dias, dias);

  const corto = escribirComment(leido.dias, leido.texto);
  assert.equal(corto, '10 al 14, 16 al 21, 23 al 28, 30/11/2026; 01, 02 (tarde), 03 al 04 (mañana)/12/2026 | Viaje, con familia');
  assert.ok(largo.length > 254 && corto.length < 120, `${largo.length} -> ${corto.length}`);

  const releido = leerComment(corto);
  assert.equal(releido.corto, true);
  assert.equal(releido.texto, 'Viaje, con familia');
  assert.deepEqual(releido.dias, dias);

  // Lo que no se sabe leer se deja como está.
  assert.equal(leerComment('del 10-11-2026 al 14-11-2026'), null);
  assert.deepEqual(leerComment("O'Brien"), { dias: [], texto: "O'Brien", corto: false });
  assert.equal(escribirComment([], "O'Brien"), "O'Brien");
  // Cambio de año y orden de entrada cualquiera.
  assert.equal(escribirComment([
    { ddmm: '02-01-2027', turno: 'COMPLETO' }, { ddmm: '31-12-2026', turno: 'COMPLETO' }, { ddmm: '01-01-2027', turno: 'COMPLETO' },
  ], ''), '31/12/2026; 01 al 02/01/2027');
});

test('SAP: COMMENT se guarda como viene si entra, y en el corto solo si no entra', async () => {
  const inserts = [];
  const service = new VacacionesService({ query: async (sql, params) => {
    if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000041' }];
    if (sql.startsWith('INSERT')) inserts.push(params);
    if (sql.includes('TOP 200')) return [{ Code: '00000042', U_DOCVAC: 42, U_COMMENT: '10 al 11, 13 (tarde)/11/2026 | Viaje', U_ESTADO: 'A' }];
    return []; // SYS no responde: se toma el máximo de SAP, 254
  } });
  const corto = 'Viaje, 10-11-2026: COMPLETO, 11-11-2026: COMPLETO, 13-11-2026: TARDE';
  await service.addVacation({ EMPID: 5, COMMENT: corto });
  assert.equal(inserts[0][6], corto);

  const dias = Array.from({ length: 20 }, (_, i) => `${String(i + 1).padStart(2, '0')}-11-2026: COMPLETO`);
  const largo = ['Viaje', ...dias].join(', ');
  assert.ok(largo.length > 254);
  await service.addVacation({ EMPID: 5, COMMENT: largo });
  assert.equal(inserts[1][6], '01 al 20/11/2026 | Viaje');

  const { data: [fila] } = await service.getVacacionesSap(5);
  assert.equal(fila.comment, 'Viaje, 10-11-2026: COMPLETO, 11-11-2026: COMPLETO, 13-11-2026: TARDE');
  assert.deepEqual(fila.fechas, ['10-11-2026', '11-11-2026', '13-11-2026']);
});

test('SAP: el límite para acortar es el largo real de U_COMMENT en SAP', async () => {
  const inserts = [];
  const service = new VacacionesService({ query: async (sql, params) => {
    if (sql.includes('SYS')) return [{ COLUMN_NAME: 'U_COMMENT', DATA_TYPE_NAME: 'NVARCHAR', LENGTH: 50 }];
    if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000041' }];
    if (sql.startsWith('INSERT')) inserts.push(params);
    return [];
  } });
  await service.addVacation({ EMPID: 5, COMMENT: '10-11-2026: COMPLETO, 11-11-2026: COMPLETO' }); // 42
  await service.addVacation({ EMPID: 5, COMMENT: '10-11-2026: COMPLETO, 11-11-2026: COMPLETO, 12-11-2026: COMPLETO' }); // 64
  assert.equal(inserts[0][6], '10-11-2026: COMPLETO, 11-11-2026: COMPLETO');
  assert.equal(inserts[1][6], '10 al 12/11/2026');
});

test('SAP: siguiente Code con ceros a la izquierda e INSERT parametrizado', async () => {
  let insert;
  const service = new VacacionesService({ query: async (sql, params) => {
    if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000041' }];
    insert = { sql, params };
    return [];
  } });
  const result = await service.addVacation({ EMPID: '5', FECHA: '04-11-2026', COMMENT: "O'Brien" });
  assert.deepEqual(result, { success: true, message: 'Vacación registrada correctamente', code: '00000042' });
  assert.ok(!insert.sql.includes("O'Brien"));
  assert.deepEqual(insert.params.slice(0, 8), ['00000042', '00000042', 42, '2026-11-04', 0, 5, "O'Brien", '0']);
});

test('SAP: un texto más largo que su columna se rechaza con 422 y el campo, sin enviar el INSERT', async () => {
  const sqls = [];
  const logs = [];
  const warn = console.warn;
  console.warn = (msg) => logs.push(msg);
  const service = new VacacionesService({ query: async (sql) => {
    sqls.push(sql);
    if (sql.includes('SYS')) return [
      { COLUMN_NAME: 'U_COMMENT', DATA_TYPE_NAME: 'NVARCHAR', LENGTH: 20 },
      { COLUMN_NAME: 'U_NAMEEMP', DATA_TYPE_NAME: 'NVARCHAR', LENGTH: 100 },
      { COLUMN_NAME: 'U_EMPID', DATA_TYPE_NAME: 'INTEGER', LENGTH: 10 },
    ];
    if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000041' }];
    return [];
  } });
  try {
    const comment = 'Ana Pérez ' + 'x'.repeat(30); // sin fechas: no consulta duplicados
    await assert.rejects(service.addVacation({ EMPID: 1234567, COMMENT: comment, NAMEEMP: 'Ana Pérez' }), (e) => {
      assert.equal(e.getStatus(), 422);
      assert.deepEqual(e.getResponse().campos, [{ campo: 'COMMENT', largo: 40, max: 20 }]);
      assert.match(e.getResponse().message, /COMMENT \(tiene 40 caracteres, máximo 20\)/);
      return true;
    });
    assert.ok(!sqls.some((s) => s.startsWith('INSERT')), 'no debe enviar el INSERT');
    assert.equal(logs.length, 1);
    assert.match(logs[0], /COMMENT 40 de 20 caracteres/);
    assert.ok(!logs[0].includes('Ana'), 'el log no lleva el valor');

    // El largo de las columnas se lee una sola vez.
    await assert.rejects(service.addVacation({ EMPID: 5, COMMENT: 'x'.repeat(21) }), status(422));
    assert.equal(sqls.filter((s) => s.includes('SYS')).length, 1);
  } finally {
    console.warn = warn;
  }
});

test('SAP: si no se puede leer el largo de las columnas, el INSERT se envía igual', async () => {
  const warn = console.warn;
  console.warn = () => {};
  let inserto = false;
  const service = new VacacionesService({ query: async (sql) => {
    if (sql.includes('SYS')) throw Object.assign(new Error('sin permiso'), { code: 258 });
    if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000041' }];
    if (sql.startsWith('INSERT')) inserto = true;
    return [];
  } });
  try {
    const result = await service.addVacation({ EMPID: 5, COMMENT: 'x'.repeat(500) });
    assert.equal(result.code, '00000042');
    assert.ok(inserto);
  } finally {
    console.warn = warn;
  }
});

/** HANA falsa para los caminos que reemiten boletas: guarda cada INSERT a @PLVCH. */
function hanaDeBoletas(boletas, extra = () => undefined) {
  const inserts = [];
  const anuladas = [];
  const db = {
    query: async (sql, params) => {
      const r = extra(sql, params);
      if (r !== undefined) return r;
      if (sql.includes('MAX("Code")')) return [{ LAST_CODE: '00000060' }];
      if (sql.startsWith('INSERT') && sql.includes('@PLVCH')) { inserts.push(params); return []; }
      if (sql.includes(`SET "U_ESTADO" = 'R'`)) { anuladas.push(params[0]); return []; }
      if (sql.includes('SELECT *') && sql.includes('@PLVCH')) return boletas;
      return [];
    },
    transaction: async (work) => work(async (sql) => (sql.includes('MAX') ? [{ ID: 99 }] : [])),
  };
  return { db, inserts, anuladas };
}

test('SAP: rechazar una fecha ubica la boleta corta por mes y la reemite sin ese día', async () => {
  const { db, inserts, anuladas } = hanaDeBoletas([
    { Code: '00000050', U_EMPID: 5, U_COMMENT: '10 al 12/03/2099', U_ESTADO: 'A', U_FROMDATE: '2099-03-10', U_TODATE: '2099-03-12' },
    // Mismo mes, otra vacación: el LIKE por "/03/2099" la trae, pero no tiene el 11.
    { Code: '00000051', U_EMPID: 5, U_COMMENT: '20/03/2099', U_ESTADO: 'A', U_FROMDATE: '2099-03-20', U_TODATE: '2099-03-20' },
  ]);
  const result = await new VacacionesService(db).actualizarEstadoSap({ emp_id: 5, estado: 'RECHAZADO', fechas: ['2099-03-11'] });
  assert.deepEqual(result.codes, ['00000050']);
  assert.deepEqual(anuladas, ['00000050']);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0][6], '10, 12/03/2099');
});

test('rechazo parcial: una boleta en formato largo se reemite en el largo', async () => {
  const { db, inserts, anuladas } = hanaDeBoletas([{
    Code: '00000050', U_EMPID: 5, U_ESTADO: 'A', U_FROMDATE: '2099-03-10', U_TODATE: '2099-03-13',
    U_COMMENT: 'Viaje, 10-03-2099: COMPLETO, 11-03-2099: COMPLETO, 12-03-2099: TARDE, 13-03-2099: COMPLETO',
  }], (sql) => {
    if (sql.includes('"ESTADO", "TIPO", "MANAGER_ID"')) return [{ EMP_ID: 5, ESTADO: 'APROBADO', TIPO: 'V' }];
    if (sql.includes('VAC_DETALLE_FECHAS')) return ['2099-03-10', '2099-03-11', '2099-03-12', '2099-03-13']
      .map((FECHA) => ({ FECHA, TURNO: FECHA.endsWith('12') ? 'TARDE' : 'COMPLETO' }));
    return undefined;
  });
  const service = new VacacionesService(db, { diasRechazados: async () => {} });
  const result = await service.rechazoParcial({ id_solicitud: 7, fechas_rechazadas: ['2099-03-11'] });
  assert.equal(result.sap.estado, 'reemitida');
  assert.deepEqual(anuladas, ['00000050']);
  assert.equal(inserts[0][6], 'Viaje, 10-03-2099: COMPLETO, 12-03-2099: TARDE, 13-03-2099: COMPLETO');
});

test('PDF de solicitud: valida y genera un PDF', () => {
  assert.throws(() => parseSolicitud({ Codigo: 'X' }), status(400));
  const solicitud = parseSolicitud({
    Codigo: 'V-1', Empleado: 'Ana Pérez', Cargo: 'Dev', Departamento: 'TI',
    FechaIngreso: '2020-01-15', FechaSolicitud: '2026-11-04', Estado: 'PROCESO',
    detalle: [{ Desde: '2026-11-10', Hasta: '2026-11-11', Dias: 1.5, Turno: 'TARDE' }],
  });
  const pdf = renderVacacionPdf(solicitud);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('boleta: el detalle junta los días seguidos con el mismo turno', () => {
  assert.deepEqual(detalleDesdeFechas([
    { fecha: '2099-03-12', turno: 'TARDE' },
    { fecha: '2099-03-10', turno: 'COMPLETO' },
    { fecha: '11-03-2099', turno: null },
    { fecha: '2099-03-13', turno: 'tarde' },
    { fecha: '2099-03-16', turno: 'COMPLETO' },
    { fecha: '2099-03-16', turno: 'TARDE' }, // repetida: vale la primera
    { fecha: 'no es fecha', turno: 'COMPLETO' },
  ], 'PROGRAMADA'), [
    { Desde: '2099-03-10', Hasta: '2099-03-11', Dias: 2, Tipo: 'Vacación', Turno: null },
    { Desde: '2099-03-12', Hasta: '2099-03-13', Dias: 1, Tipo: 'Vacación', Turno: 'TARDE' },
    { Desde: '2099-03-16', Hasta: '2099-03-16', Dias: 1, Tipo: 'Vacación', Turno: null },
  ]);
  assert.equal(detalleDesdeFechas([{ fecha: '2099-03-10', turno: 'MAÑANA' }], 'SOLICITADA')[0].Tipo, 'SOLICITADA');
  assert.equal(detalleDesdeFechas([{ fecha: '2099-03-10', turno: 'MAÑANA' }], null)[0].Dias, 0.5);
  assert.deepEqual(detalleDesdeFechas([], 'PROGRAMADA'), []);
});

test('reemplazos: solo códigos confirmados; el número de orden se traduce por el nombre', () => {
  const conocidos = [{ empId: '31', nombre: 'Luis Rojas' }, { empId: '32', nombre: 'Eva Diaz' }];
  const porOrden = [{ id: 1, name: 'Luis Rojas' }, { id: 2, name: 'Eva  Díaz' }, { id: 3, name: 'Otra Persona' }];
  assert.deepEqual(confirmarReemplazos(['31'], conocidos, porOrden), ['31']);
  assert.deepEqual(confirmarReemplazos(['2'], conocidos, porOrden), ['32']);
  assert.deepEqual(confirmarReemplazos(['3', '999'], conocidos, porOrden), []);
  // Dos conocidos con el mismo nombre: no se adivina.
  assert.deepEqual(confirmarReemplazos(['1'], [...conocidos, { empId: '40', nombre: 'LUIS ROJAS' }], porOrden), []);
  // Elegido dos veces (por código y por orden): un solo aviso.
  assert.deepEqual(confirmarReemplazos(['31', '1'], conocidos, porOrden), ['31']);
});

/**
 * HANA falsa para aprobar o rechazar solicitudes de la persona 5 (datos ficticios). Por
 * defecto, la 7: dos días completos y una tarde. Tiene dos reemplazantes asignados (31 y 32).
 */
function hanaDeAprobacion({
  empleado = true,
  registrados = [{ EMP_ID: 31, NOMBRE: 'Luis Rojas' }],
  solicitudes = { 7: [['2099-03-10', 'COMPLETO'], ['2099-03-11', 'COMPLETO'], ['2099-03-12', 'TARDE']] },
} = {}) {
  const consultas = [];
  const db = {
    query: async (sql, params) => {
      consultas.push(sql);
      const dias = solicitudes[params?.[0]];
      if (sql.includes('VAC_ACTUALIZAR_ESTADO')) return 1;
      if (sql.includes('VAC_DETALLE_FECHAS')) return (dias ?? []).map(([FECHA, TURNO]) => ({ FECHA, TURNO }));
      if (sql.includes('"FECHA_SOLICITUD" FROM')) {
        const total = (dias ?? []).reduce((t, [, turno]) => t + VacacionesService.diasPorTurno(turno), 0);
        return dias ? [{ EMP_ID: 5, TIPO: 'PROGRAMADA', TOTAL_DIAS: total, FECHA_SOLICITUD: '2099-01-02' }] : [];
      }
      if (sql.includes('"ESTADO" FROM')) return [{ ESTADO: 'PROCESO' }];
      if (sql.includes('EMP_INFO_BASICO')) return empleado ? [{
        EmpleadoID: 5, EmpleadoNombre: 'Ana Pérez', EmpleadoCargo: 'Analista', Departamento: 'TI',
        FechaIngreso: '2020-01-15', ReemplazosNombres: 'Luis Rojas, Eva Díaz', ReemplazosCargos: 'Dev, QA',
        ReemplazosPhones: '7, 8', ReemplazosTipo: 'T, P',
      }] : [];
      if (sql.includes('VAC_REEMPLAZANTES')) return registrados;
      if (sql.includes('EMP_REEMPLAZOS')) return [{
        REEMPLAZOS_NOMBRES: 'Luis Rojas,Eva Diaz', REEMPLAZOS_EMPIDS: '31,32', REEMPLAZOS_CARGOS: 'Dev,QA',
        REEMPLAZOS_PHONES: '7,8', REEMPLAZOS_TIPO: 'T,P',
      }];
      if (sql.includes('RecomendarReemplazante')) return [];
      throw new Error(`Consulta inesperada: ${sql}`);
    },
  };
  return { db, consultas };
}

/** Lo que se le pasa al servicio de notificaciones, sin publicar nada. */
function avisosFalsos() {
  const resueltas = [];
  const reemplazos = [];
  return {
    resueltas,
    reemplazos,
    solicitudResuelta: async (d) => { resueltas.push(d); },
    reemplazo: async (d) => { reemplazos.push(d); return 'publicado'; },
  };
}

test('aprobar: el aviso lleva la boleta en PDF y avisa a los reemplazantes confirmados', async () => {
  const { db } = hanaDeAprobacion();
  const avisos = avisosFalsos();
  const service = new VacacionesService(db, avisos);
  // "2" es el número de orden de Eva en EMP_INFO_BASICO; "999" no es nadie conocido.
  await service.actualizarEstado({
    id_solicitud: 7, estado: 'APROBADO', comentario: 'Buen viaje', REEMPLAZOS_EMPIDS: ['31', '2', '999'],
  });
  assert.equal(avisos.resueltas.length, 0, 'el aviso espera unos segundos para juntarse con otros');
  await service.avisarPendientes();

  assert.equal(avisos.resueltas.length, 1);
  const [aviso] = avisos.resueltas;
  assert.equal(aviso.tipo, 'rrhh.vacaciones.aprobada');
  assert.equal(aviso.empId, '5');
  assert.equal(aviso.solicitudId, 7);
  assert.equal(aviso.clave, '7');
  assert.deepEqual(aviso.fechas, ['2099-03-10', '2099-03-11', '2099-03-12']);
  assert.equal(aviso.dias, 2.5);
  assert.equal(aviso.comentario, 'Buen viaje');
  assert.ok(!('turnos' in aviso) && !('fechaSolicitud' in aviso), 'los datos de la boleta no van en el evento');
  assert.equal(aviso.boleta.nombre, 'Boleta_Vacacion_7.pdf');
  assert.equal(aviso.boleta.pdf.subarray(0, 5).toString(), '%PDF-');
  const texto = aviso.boleta.pdf.toString('latin1');
  for (const dato of ['Autorizado', 'Buen viaje', 'Analista']) assert.ok(texto.includes(dato), `la boleta dice ${dato}`);

  assert.deepEqual(avisos.reemplazos.map((r) => r.empId).sort(), ['31', '32']);
  for (const r of avisos.reemplazos) {
    assert.deepEqual({ ...r, empId: undefined }, {
      empId: undefined, solicitudId: 7, clave: '7', titular: 'Ana Pérez',
      fechas: ['2099-03-10', '2099-03-11', '2099-03-12'], dias: 2.5,
    });
  }
});

test('aprobar varias de la misma persona a la vez: un solo aviso, una boleta con todos los días', async () => {
  const { db } = hanaDeAprobacion({
    solicitudes: { 9: [['2099-03-12', 'TARDE']], 7: [['2099-03-10', 'COMPLETO']], 8: [['2099-03-11', 'COMPLETO']] },
  });
  const avisos = avisosFalsos();
  const service = new VacacionesService(db, avisos);
  // Así aprueba el panel una programada: una solicitud por día, todas juntas.
  await Promise.all([9, 7, 8, 7].map((id) => service.actualizarEstado({
    id_solicitud: id, estado: 'APROBADO', comentario: '', REEMPLAZOS_EMPIDS: ['31'],
  })));
  await service.avisarPendientes();

  assert.equal(avisos.resueltas.length, 1);
  const [aviso] = avisos.resueltas;
  assert.equal(aviso.solicitudId, 7);
  assert.match(aviso.clave, /^7\+2:[0-9a-f]{16}$/);
  assert.deepEqual(aviso.fechas, ['2099-03-10', '2099-03-11', '2099-03-12']);
  assert.equal(aviso.dias, 2.5);
  assert.equal(aviso.boleta.nombre, 'Boleta_Vacacion_7.pdf');
  // Los dos días completos seguidos van en una fila, y la tarde en otra.
  const texto = aviso.boleta.pdf.toString('latin1');
  assert.ok(texto.includes('2.00') && texto.includes('0.50'));
  assert.deepEqual(avisos.reemplazos.map((r) => [r.empId, r.clave]), [['31', aviso.clave]]);

  // Otra aprobación después, aparte: es otro aviso, con su propia clave.
  await service.actualizarEstado({ id_solicitud: 9, estado: 'APROBADO' });
  await service.avisarPendientes();
  assert.equal(avisos.resueltas.length, 2);
  assert.equal(avisos.resueltas[1].clave, '9');
});

test('aprobar con "No tiene reemplazo" no avisa a nadie; sin elegir, a los de la solicitud', async () => {
  const sinReemplazo = avisosFalsos();
  const uno = new VacacionesService(hanaDeAprobacion().db, sinReemplazo);
  await uno.actualizarEstado({ id_solicitud: 7, estado: 'APROBADO', SIN_REEMPLAZO: true });
  await uno.avisarPendientes();
  assert.equal(sinReemplazo.resueltas.length, 1);
  assert.deepEqual(sinReemplazo.reemplazos, []);

  const sinElegir = avisosFalsos();
  const otro = new VacacionesService(hanaDeAprobacion().db, sinElegir);
  await otro.actualizarEstado({ id_solicitud: 7, estado: 'APROBADO' });
  await otro.avisarPendientes();
  assert.deepEqual(sinElegir.reemplazos.map((r) => r.empId), ['31']);
});

test('aprobar sin los datos del empleado: el aviso sale igual, sin boleta ni reemplazos', async () => {
  const avisos = avisosFalsos();
  const service = new VacacionesService(hanaDeAprobacion({ empleado: false }).db, avisos);
  await service.actualizarEstado({ id_solicitud: 7, estado: 'APROBADO', REEMPLAZOS_EMPIDS: ['31'] });
  await service.avisarPendientes();
  assert.equal(avisos.resueltas.length, 1);
  assert.equal(avisos.resueltas[0].boleta, null);
  assert.deepEqual(avisos.reemplazos, []);
});

test('rechazar no arma boleta ni avisa a reemplazantes', async () => {
  const { db, consultas } = hanaDeAprobacion();
  const avisos = avisosFalsos();
  const service = new VacacionesService(db, avisos);
  await service.actualizarEstado({
    id_solicitud: 7, estado: 'RECHAZADO', comentario: 'No hay cobertura', REEMPLAZOS_EMPIDS: ['31'],
  });
  await service.avisarPendientes();
  assert.equal(avisos.resueltas.length, 1);
  assert.equal(avisos.resueltas[0].tipo, 'rrhh.vacaciones.rechazada');
  assert.equal(avisos.resueltas[0].comentario, 'No hay cobertura');
  assert.equal(avisos.resueltas[0].boleta, undefined);
  assert.deepEqual(avisos.reemplazos, []);
  assert.ok(!consultas.some((sql) => sql.includes('EMP_INFO_BASICO')));
});

/** Aviso del día anterior. Personas, solicitudes y fechas ficticias. */
function avisosSinAprobar(filas) {
  const consultas = [];
  const service = new VacacionesService({ query: async (sql, params) => { consultas.push({ sql, params }); return filas; } });
  return { consultas, para: (fecha) => service.sinAprobarQueEmpiezan(fecha) };
}
const dia = (id, emp, fecha, estado = 'PROCESO', turno = 'COMPLETO') =>
  ({ ID_SOLICITUD: id, EMP_ID: emp, ESTADO: estado, FECHA: fecha, TURNO: turno });

test('aviso del día anterior: una programada de varios días (una solicitud por día) es un solo aviso', async () => {
  const { consultas, para } = avisosSinAprobar([
    dia(101, '5', '2026-12-29'), dia(102, '5', '2026-12-30'), dia(103, '5', '2026-12-31', 'PROCESO', 'TARDE'),
  ]);
  assert.deepEqual(await para('2026-12-29'), [
    { solicitudId: 101, empId: '5', fechas: ['2026-12-29', '2026-12-30', '2026-12-31'], dias: 2.5 },
  ]);
  // Los días siguientes ya no avisan: la persona está de vacaciones y ya tuvo su aviso.
  assert.deepEqual(await para('2026-12-30'), []);
  assert.deepEqual(await para('2026-12-31'), []);
  // Las fechas van enlazadas; se lee de la semana anterior a dos meses después.
  assert.deepEqual(consultas[0].params, [
    'APROBADO', 'PROCESO', 'PENDIENTE', 'PRE-APROBADO', 'PREAPROBADO', '2026-12-22', '2027-03-01',
    'PROCESO', 'PENDIENTE', 'PRE-APROBADO', 'PREAPROBADO', '2026-12-29',
  ]);
  assert.ok(!consultas[0].sql.includes('2026-12-29'));
});

test('aviso del día anterior: van juntos los días con hasta una semana entre uno y otro', async () => {
  // 4, 5, 6, 7 y 9 de enero: el viernes 8 trabaja y el sábado 9 vuelve a tener vacación.
  const enero = avisosSinAprobar([
    dia(201, '7', '2027-01-04'), dia(202, '7', '2027-01-05'), dia(203, '7', '2027-01-06'),
    dia(204, '7', '2027-01-07'), dia(205, '7', '2027-01-09'),
  ]);
  assert.deepEqual(await enero.para('2027-01-04'), [
    { solicitudId: 201, empId: '7', fechas: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-09'], dias: 5 },
  ]);
  assert.deepEqual(await enero.para('2027-01-09'), []);

  // Justo una semana entre uno y otro, junto; ocho días, otro aviso.
  const semanas = avisosSinAprobar([dia(211, '8', '2027-01-08'), dia(212, '8', '2027-01-15'), dia(213, '8', '2027-01-23')]);
  assert.deepEqual(await semanas.para('2027-01-08'), [{ solicitudId: 211, empId: '8', fechas: ['2027-01-08', '2027-01-15'], dias: 2 }]);
  assert.deepEqual(await semanas.para('2027-01-15'), []);
  assert.deepEqual(await semanas.para('2027-01-23'), [{ solicitudId: 213, empId: '8', fechas: ['2027-01-23'], dias: 1 }]);

  // Todo el año programado de una vez: enero y julio son avisos distintos.
  const anio = avisosSinAprobar([dia(221, '9', '2027-01-04'), dia(222, '9', '2027-01-05'), dia(223, '9', '2027-07-12')]);
  assert.deepEqual(await anio.para('2027-01-04'), [{ solicitudId: 221, empId: '9', fechas: ['2027-01-04', '2027-01-05'], dias: 2 }]);
  assert.deepEqual(await anio.para('2027-07-12'), [{ solicitudId: 223, empId: '9', fechas: ['2027-07-12'], dias: 1 }]);
});

test('aviso del día anterior: las aprobadas no avisan ni van en el aviso', async () => {
  const { para } = avisosSinAprobar([
    dia(301, '10', '2026-12-29', 'APROBADO'), dia(302, '10', '2026-12-30'),
    dia(303, '10', '2026-12-31', 'APROBADO'), dia(304, '10', '2027-01-04', 'PRE-APROBADO'),
    // 11: el mismo día aprobado en una solicitud y pendiente en otra cuenta como aprobado.
    dia(311, '11', '2026-12-29', 'APROBADO'), dia(312, '11', '2026-12-29'),
  ]);
  assert.deepEqual(await para('2026-12-29'), []);
  assert.deepEqual(await para('2026-12-30'), [{ solicitudId: 302, empId: '10', fechas: ['2026-12-30', '2027-01-04'], dias: 2 }]);
  assert.deepEqual(await para('2027-01-04'), []);
});

test('aviso del día anterior: medios días, la solicitud más baja del primer día y el tope de 62 fechas', async () => {
  const { para } = avisosSinAprobar([
    dia(401, '12', '2026-12-29', 'PROCESO', 'MAÑANA'), dia(400, '12', '2026-12-29', 'PROCESO', 'Tarde'),
    dia(402, '12', '2026-12-30', 'PENDIENTE', 'MAÑANA'),
    // 13 no tiene el 29 sin aprobar: aunque la base lo devolviera, no se le avisa ese día.
    dia(411, '13', '2026-12-30'),
    // 15: un día sin aprobar de hace semanas no tapa el aviso de este.
    dia(431, '15', '2026-12-01'), dia(432, '15', '2026-12-29'),
    // Filas que no sirven: sin persona o con una fecha que no es fecha.
    dia(421, '', '2026-12-29'), dia(422, '14', 'no es fecha'),
  ]);
  assert.deepEqual(await para('2026-12-29'), [
    { solicitudId: 400, empId: '12', fechas: ['2026-12-29', '2026-12-30'], dias: 1.5 },
    { solicitudId: 432, empId: '15', fechas: ['2026-12-29'], dias: 1 },
  ]);

  // Tres meses seguidos: el aviso lleva lo que acepta el Hub, 62 fechas.
  const largos = Array.from({ length: 90 }, (_, i) =>
    dia(500 + i, '16', new Date(Date.UTC(2027, 0, 4 + i)).toISOString().slice(0, 10)));
  const [aviso] = await avisosSinAprobar(largos).para('2027-01-04');
  assert.equal(aviso.fechas.length, 62);
  assert.equal(aviso.fechas[61], '2027-03-06');
  assert.equal(aviso.dias, 62);
});
