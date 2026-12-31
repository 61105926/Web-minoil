// Pantalla de Permisos y módulos por cargo: JWT real, guards reales y HANA simulada en memoria.
// Uso: npm run build && node --test scripts/test-permisos.cjs
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const jwt = require('jsonwebtoken');
require('reflect-metadata');

const issuer = 'https://auth.minoil.com.bo/realms/Minoil';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const verificationKey = publicKey.export({ type: 'spki', format: 'pem' });
const jwks = require('jwks-rsa');
require.cache[require.resolve('jwks-rsa')].exports = {
  ...jwks,
  passportJwtSecret: () => (_req, _token, done) => done(null, verificationKey),
};

const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PassportModule } = require('@nestjs/passport');
const { ConfigService } = require('@nestjs/config');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { DatabaseService } = require('../dist/database/database.service');
const { PermisosController } = require('../dist/permisos/permisos.controller');
const { PermisosService, permisosPorDefecto, rutaInicio } = require('../dist/permisos/permisos.service');
const { ModuloGuard } = require('../dist/permisos/modulo.guard');
const { nivelMayor, normalizarCargo } = require('../dist/permisos/modulos');
const { SalasController } = require('../dist/salas/salas.controller');
const { SalasService } = require('../dist/salas/salas.service');
const { DistribuidoresController } = require('../dist/distribuidores/distribuidores.controller');
const { DistribuidoresService } = require('../dist/distribuidores/distribuidores.service');
const { ImpostorController } = require('../dist/impostor/impostor.controller');
const { ReemplazoCervezaController } = require('../dist/reemplazo-cerveza/reemplazo-cerveza.controller');
const { ProductosController, ProductosMobileController } = require('../dist/productos/productos.controller');
const { CategoriaRelevamientoController } = require('../dist/categoria-relevamiento/categoria-relevamiento.controller');
const { CategoriaRelevamientoMobileController } = require('../dist/categoria-relevamiento/categoria-relevamiento-mobile.controller');
const { ControlVehiculoController } = require('../dist/control-vehiculo/control-vehiculo.controller');
const { R15Controller } = require('../dist/r-15/r-15.controller');

/** HANA en memoria: las dos tablas de permisos y el procedimiento de empleados. */
const db = {
  cargo: [],
  usuario: [],
  empleados: [
    { ExtEmpNo: '', ci: '10024141', fullName: 'Juan Pérez', jobTitle: 'Chofer' },
    { ExtEmpNo: 'JROJAS', ci: '555', fullName: 'Rosa Rojas', jobTitle: 'Jefe reg. de distrib' },
    { ExtEmpNo: '', ci: '201', fullName: 'Ana Flores', jobTitle: 'Ejecutivo De Ventas' },
    { ExtEmpNo: '', ci: '202', fullName: 'Luis Vargas', jobTitle: 'Ejecutivo De Ventas' },
    { ExtEmpNo: '', ci: '203', fullName: 'Carla Mamani', jobTitle: 'Ejecutivo de ventas' },
  ],
  falla: null,
  escrituras: [],
  lotes: [],
  opcionesTransaccion: null,
  tabla(sql) {
    return /WEB_PERMISO_CARGO/.test(sql) ? this.cargo : this.usuario;
  },
  aplicar(sql, params) {
    this.escrituras.push({ sql, params });
    const filas = this.tabla(sql);
    const cargo = /WEB_PERMISO_CARGO/.test(sql);
    const [k1, k2] = params;
    const i = filas.findIndex((f) => (cargo ? f.CARGO : f.USUARIO) === k1 && f.MODULO === k2);
    if (/^\s*DELETE/.test(sql)) {
      if (i >= 0) filas.splice(i, 1);
    } else if (/^\s*UPSERT/.test(sql)) {
      const fila = cargo
        ? { CARGO: params[0], MODULO: params[1], NIVEL: params[2], UPDATED_BY: params[3] }
        : { USUARIO: params[0], MODULO: params[1], NIVEL: params[2], NOMBRE: params[3], UPDATED_BY: params[4] };
      if (i >= 0) filas[i] = fila;
      else filas.push(fila);
    }
  },
  async query(sql) {
    if (this.falla) throw this.falla;
    if (/R030EncuestadetrabajoDev/.test(sql)) return this.empleados;
    return this.tabla(sql).map((f) => ({ ...f }));
  },
  async execute(sql, params) {
    if (this.falla) throw this.falla;
    this.aplicar(sql, params);
  },
  async transaction(work, opciones) {
    this.opcionesTransaccion = opciones;
    if (this.falla) throw this.falla;
    const copia = [...this.cargo];
    try {
      return await work(
        async (sql, params = []) => (/^\s*SELECT/.test(sql) ? this.query(sql) : (this.aplicar(sql, params), [])),
        async (sql, filas) => {
          if (!filas.length) return;
          this.lotes.push({ sentencia: sql.trim().split(/\s+/)[0], filas: filas.length });
          for (const params of filas) this.aplicar(sql, params);
        },
      );
    } catch (e) {
      this.cargo = copia;
      throw e;
    }
  },
};

let app;
let base;
let servicio;

before(async () => {
  class TestModule {}
  Module({
    imports: [PassportModule],
    // Salas y Distribuidores: dos APIs de módulos reales (con servicios falsos) para probar el bloqueo de punta a punta.
    controllers: [PermisosController, SalasController, DistribuidoresController],
    providers: [
      PermisosService, ModuloGuard, JwtStrategy,
      { provide: SalasService, useValue: { getSalasPorTerritorio: async () => [] } },
      { provide: DistribuidoresService, useValue: { findAll: async () => [] } },
      { provide: DatabaseService, useValue: db },
      { provide: ConfigService, useValue: { get: (k) => (k === 'PERMISOS_ADMINS' ? ' Admin1 , otro.admin ' : undefined) } },
    ],
  })(TestModule);
  app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}/permisos`;
  servicio = app.get(PermisosService);
});

after(async () => { await app?.close(); });

beforeEach(() => {
  db.cargo = [];
  db.usuario = [];
  db.falla = null;
  db.escrituras = [];
  db.lotes = [];
  servicio.estado = null; // sin caché entre tests
});

const token = (usuario, cargo) =>
  jwt.sign({ sub: usuario, preferred_username: usuario, given_name: 'X', ...(cargo ? { cargo } : {}) }, privateKey, {
    algorithm: 'RS256', issuer, audience: 'account', expiresIn: '5m',
  });
const CHOFER = token('10024141', 'Chofer');
const JEFE = token('jrojas', 'Jefe reg. de distrib');
const VENTAS = token('201', 'Ejecutivo de Ventas');
const ADMIN = token('admin1', 'Analista de Sistemas');
/** Lo que ve un admin del servidor: todos los módulos con su nivel más alto. */
const TODOS = {
  'relevamiento-impostor': 'ver',
  'reemplazo-cerveza': 'ver',
  'programacion-relevamiento': 'ver',
  'r-15': 'ver',
  materiales: 'ver',
  distribuidores: 'ver',
  'control-vehiculo': 'todos',
  permisos: 'ver',
};

const pedir = async (ruta, tk, init = {}) => {
  const res = await fetch(base + ruta, {
    ...init,
    headers: { Authorization: `Bearer ${tk}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  const texto = await res.text();
  return { status: res.status, body: texto ? JSON.parse(texto) : null };
};
const guardar = (cargos, tk = ADMIN) => pedir('/matriz', tk, { method: 'PUT', body: JSON.stringify({ cargos }) });
const silenciar = async (fn) => {
  const [log, warn, error] = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = () => {};
  try { return await fn(); } finally { Object.assign(console, { log, warn, error }); }
};

test('reglas puras: cargo normalizado, niveles e inicio', () => {
  assert.equal(normalizarCargo('  Ejecutivo  De Ventás '), 'ejecutivo de ventas');
  assert.equal(nivelMayor('control-vehiculo', 'registrar', 'todos'), 'todos');
  assert.equal(nivelMayor('control-vehiculo', 'todos', 'registrar'), 'todos');
  assert.equal(nivelMayor('materiales', undefined, 'ver'), 'ver');
  assert.deepEqual(permisosPorDefecto('Chofer'), { 'control-vehiculo': 'registrar' });
  assert.deepEqual(permisosPorDefecto('Jefe reg. de distrib'), { distribuidores: 'ver', 'control-vehiculo': 'todos' });
  assert.equal(Object.keys(permisosPorDefecto('Ejecutivo de ventas')).length, 5);
  assert.equal(permisosPorDefecto('Ejecutivo de ventas')['control-vehiculo'], undefined);
  assert.equal(rutaInicio({ 'control-vehiculo': 'todos', distribuidores: 'ver' }), '/distribuidores');
  assert.equal(rutaInicio({}), null);
});

test('modo inicial (tablas vacías): rigen los permisos por defecto', async () => {
  assert.deepEqual((await pedir('/mios', CHOFER)).body, { permisos: { 'control-vehiculo': 'registrar' }, inicio: '/control-vehiculo' });
  assert.deepEqual((await pedir('/mios', JEFE)).body, { permisos: { distribuidores: 'ver', 'control-vehiculo': 'todos' }, inicio: '/distribuidores' });
  const ventas = (await pedir('/mios', VENTAS)).body;
  assert.equal(ventas.inicio, '/relevamiento-impostor');
  assert.equal(ventas.permisos.permisos, undefined, 'Permisos no es para todos');
  assert.deepEqual(
    (await pedir('/mios', ADMIN)).body,
    { permisos: TODOS, inicio: '/relevamiento-impostor' },
    'PERMISOS_ADMINS ve todo (sin importar mayúsculas) y entra al primero de los de su cargo',
  );
  assert.equal((await pedir('/mios', 'token-malo')).status, 401);
});

test('admin del servidor (PERMISOS_ADMINS): ve todos los módulos aunque su cargo no tenga ninguno', async () => {
  await silenciar(() => guardar([{ cargo: 'chofer', permisos: { 'control-vehiculo': 'registrar' } }]));
  // Su cargo (Analista de Sistemas) no tiene fila: igual ve todo, con el nivel más alto, y entra al primero.
  assert.deepEqual((await pedir('/mios', ADMIN)).body, { permisos: TODOS, inicio: '/relevamiento-impostor' });
  assert.deepEqual((await pedir('/mios', token('Otro.Admin', 'Cargo Nuevo'))).body.permisos, TODOS, 'el .env se compara sin mayúsculas ni espacios');

  // Si su cargo tiene módulos, entra al primero de esos.
  await silenciar(() =>
    guardar([
      { cargo: 'chofer', permisos: { 'control-vehiculo': 'registrar' } },
      { cargo: 'analista de sistemas', permisos: { distribuidores: 'ver' } },
    ]),
  );
  assert.deepEqual((await pedir('/mios', ADMIN)).body, { permisos: TODOS, inicio: '/distribuidores' });

  // Las APIs de los módulos también lo dejan pasar; al resto se les sigue pidiendo el módulo.
  const raiz = base.replace(/\/permisos$/, '');
  const get = (ruta, tk) => silenciar(() => fetch(raiz + ruta, { headers: { Authorization: `Bearer ${tk}` } }));
  assert.equal((await get('/salas', ADMIN)).status, 200);
  assert.equal((await get('/salas', CHOFER)).status, 403);

  // Aunque HANA no responda, un admin no depende de las tablas de permisos.
  servicio.estado = null;
  db.falla = Object.assign(new Error('conexión perdida'), { code: -10709 });
  assert.equal((await get('/salas', ADMIN)).status, 200);
});

test('si faltan las tablas, rigen los por defecto y la matriz lo avisa', async () => {
  const original = db.query;
  db.query = async (sql) => {
    if (/WEB_PERMISO_/.test(sql)) throw Object.assign(new Error('invalid table name'), { code: 259 });
    return original.call(db, sql);
  };
  try {
    await silenciar(async () => {
      assert.equal((await pedir('/mios', CHOFER)).body.inicio, '/control-vehiculo');
      const matriz = (await pedir('/matriz', ADMIN)).body;
      assert.equal(matriz.tablaFalta, true);
      assert.equal(matriz.modoInicial, true);
    });
  } finally {
    db.query = original;
  }
});

test('la matriz agrupa cargos escritos distinto y solo la ve quien tiene Permisos', async () => {
  const sinPermiso = await silenciar(() => pedir('/matriz', VENTAS));
  assert.equal(sinPermiso.status, 403);
  assert.match(sinPermiso.body.message, /No tienes acceso a Permisos/);

  const { status, body } = await pedir('/matriz', ADMIN);
  assert.equal(status, 200);
  assert.equal(body.modoInicial, true);
  assert.equal(body.modulos.length, 8);
  assert.deepEqual(body.modulos.find((m) => m.id === 'r-15'), { id: 'r-15', nombre: 'R-15', niveles: ['ver'] });
  const ventas = body.cargos.find((c) => c.cargo === 'ejecutivo de ventas');
  assert.deepEqual([ventas.etiqueta, ventas.personas], ['Ejecutivo De Ventas', 3]);
  assert.equal(body.cargos[0], ventas, 'ordenados por cantidad de personas');
  assert.deepEqual(body.cargos.find((c) => c.cargo === 'chofer').permisos, { 'control-vehiculo': 'registrar' });
  assert.deepEqual(body.excepciones, []);
  assert.deepEqual(body.admins, ['admin1', 'otro.admin'], 'para "Ver como"');
});

test('APIs de los módulos: la web pide el módulo; lo de la app móvil no se toca', async () => {
  const raiz = base.replace(/\/permisos$/, '');
  const get = (ruta, tk) => silenciar(() => fetch(raiz + ruta, { headers: { Authorization: `Bearer ${tk}` } }));

  // Modo inicial: el chofer no tiene Impostor ni Reemplazo, así que /salas le da 403; ventas sí entra.
  const chofer = await get('/salas', CHOFER);
  assert.equal(chofer.status, 403);
  assert.match((await chofer.json()).message, /No tienes acceso a Relevamiento de impostor ni a Reemplazo de cerveza/);
  assert.equal((await get('/salas', VENTAS)).status, 200);
  assert.equal((await get('/salas', 'token-malo')).status, 401);

  // Con uno de los dos módulos alcanza; Distribuidores es solo para quien lo tiene.
  await silenciar(() =>
    guardar([
      { cargo: 'ejecutivo de ventas', permisos: { 'reemplazo-cerveza': 'ver' } },
      { cargo: 'jefe reg. de distrib', permisos: { distribuidores: 'ver' } },
    ]),
  );
  assert.equal((await get('/salas', VENTAS)).status, 200);
  assert.equal((await get('/api/v1/mobile/distribuidores', VENTAS)).status, 403);
  assert.equal((await get('/api/v1/mobile/distribuidores', JEFE)).status, 200);

  // Cada controlador de la web lleva su módulo; los de la app móvil, ninguno.
  const modulos = (destino) => Reflect.getMetadata('permisos:modulo', destino);
  const conGuard = (destino) => (Reflect.getMetadata('__guards__', destino) ?? []).includes(ModuloGuard);
  for (const [controlador, esperado] of [
    [ImpostorController, ['relevamiento-impostor']],
    [SalasController, ['relevamiento-impostor', 'reemplazo-cerveza']],
    [ProductosController, ['relevamiento-impostor', 'reemplazo-cerveza']],
    [ReemplazoCervezaController, ['reemplazo-cerveza']],
    [CategoriaRelevamientoController, ['programacion-relevamiento']],
    [ControlVehiculoController, ['control-vehiculo']],
    [R15Controller, ['r-15']],
  ]) {
    assert.deepEqual(modulos(controlador), esperado, controlador.name);
    assert.ok(conGuard(controlador), `${controlador.name} usa ModuloGuard`);
  }
  const distrib = DistribuidoresController.prototype;
  for (const metodo of ['create', 'findAll', 'getTrayectoria', 'getClientesDia']) {
    assert.deepEqual(modulos(distrib[metodo]), ['distribuidores'], metodo);
    assert.ok(conGuard(distrib[metodo]), metodo);
  }
  assert.equal(modulos(distrib.updateUbicacion), undefined, 'la ubicación la manda la app de los distribuidores');
  assert.equal(modulos(ProductosMobileController), undefined);
  assert.equal(modulos(CategoriaRelevamientoMobileController), undefined);
});

test('guardar la matriz: valida, escribe solo lo que cambia y aplica al instante', async () => {
  assert.equal((await guardar([{ cargo: 'Chofer', permisos: { inventado: 'ver' } }])).status, 400);
  assert.equal((await guardar([{ cargo: 'Chofer', permisos: { 'control-vehiculo': 'ver' } }])).status, 400);
  assert.match((await guardar([{ cargo: 'Chofer', permisos: {} }])).body.message, /al menos un módulo/);
  assert.equal((await silenciar(() => guardar([{ cargo: 'Chofer', permisos: { materiales: 'ver' } }], VENTAS))).status, 403);

  const matriz = [
    { cargo: 'chofer', permisos: { 'control-vehiculo': 'registrar' } },
    { cargo: 'jefe reg. de distrib', permisos: { distribuidores: 'ver', 'control-vehiculo': 'todos' } },
    { cargo: 'ejecutivo de ventas', permisos: { materiales: 'ver', 'reemplazo-cerveza': 'ver' } },
  ];
  const res = await silenciar(() => guardar(matriz));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.cambios, 5);
  assert.deepEqual(db.lotes, [{ sentencia: 'UPSERT', filas: 5 }], 'todas las filas en un solo envío, no una ida y vuelta por fila');
  assert.deepEqual(db.opcionesTransaccion, { esperaBloqueoMs: 15000 });
  assert.deepEqual(db.cargo.find((f) => f.CARGO === 'chofer'), { CARGO: 'chofer', MODULO: 'control-vehiculo', NIVEL: 'registrar', UPDATED_BY: 'admin1' });

  // Ya no es modo inicial: ventas ve solo lo que se marcó y un cargo sin fila no ve nada.
  assert.deepEqual((await pedir('/mios', VENTAS)).body, { permisos: { 'reemplazo-cerveza': 'ver', materiales: 'ver' }, inicio: '/reemplazo-cerveza' });
  assert.deepEqual((await pedir('/mios', token('x9', 'Cargo Nuevo'))).body, { permisos: {}, inicio: null });

  // Segundo guardado: un nivel cambia y un módulo se quita → 2 escrituras, nada más.
  matriz[0].permisos['control-vehiculo'] = 'todos';
  delete matriz[2].permisos['reemplazo-cerveza'];
  db.escrituras = [];
  db.lotes = [];
  assert.equal((await silenciar(() => guardar(matriz))).body.cambios, 2);
  assert.equal(db.escrituras.length, 2);
  assert.deepEqual(db.lotes, [{ sentencia: 'DELETE', filas: 1 }, { sentencia: 'UPSERT', filas: 1 }]);

  // Otra persona guardando a la vez: HANA corta la espera (131) y la pantalla recibe un mensaje claro.
  const transaccion = db.transaction;
  db.transaction = async () => { throw Object.assign(new Error('transaction rolled back by lock wait timeout'), { code: 131 }); };
  const ocupado = await silenciar(() => guardar(matriz)).finally(() => { db.transaction = transaccion; });
  assert.equal(ocupado.status, 503);
  assert.match(ocupado.body.message, /Alguien más está guardando permisos/);
  assert.deepEqual((await pedir('/mios', VENTAS)).body.permisos, { materiales: 'ver' });
});

test('excepciones por persona: se suman a las de su cargo y se pueden quitar', async () => {
  const agregar = (body) => pedir('/excepciones', ADMIN, { method: 'PUT', body: JSON.stringify(body) });

  const enModoInicial = await agregar({ usuario: '10024141', modulo: 'materiales', nivel: 'ver' });
  assert.equal(enModoInicial.status, 409, 'sin matriz guardada, una excepción dejaría a todos sin módulos');

  await silenciar(() => guardar([{ cargo: 'chofer', permisos: { 'control-vehiculo': 'registrar' } }]));
  assert.equal((await agregar({ usuario: '', modulo: 'materiales', nivel: 'ver' })).status, 400);
  assert.equal((await agregar({ usuario: '10024141', modulo: 'materiales', nivel: 'todos' })).status, 400);

  await silenciar(async () => {
    assert.equal((await agregar({ usuario: '10024141', modulo: 'materiales', nivel: 'ver' })).status, 200);
    assert.equal((await agregar({ usuario: '10024141', modulo: 'control-vehiculo', nivel: 'todos' })).status, 200);
  });
  assert.equal(db.usuario[0].NOMBRE, 'Juan Pérez', 'el nombre sale de la lista de empleados');
  const conExcepcion = (await pedir('/mios', CHOFER)).body;
  assert.deepEqual(conExcepcion.permisos, { 'control-vehiculo': 'todos', materiales: 'ver' });
  assert.equal(conExcepcion.inicio, '/control-vehiculo', 'la excepción no le cambia la pantalla de entrada');
  // Alguien sin módulos por cargo entra a su excepción.
  await silenciar(() => agregar({ usuario: '201', modulo: 'distribuidores', nivel: 'ver' }));
  assert.deepEqual((await pedir('/mios', VENTAS)).body, { permisos: { distribuidores: 'ver' }, inicio: '/distribuidores' });

  const matriz = (await pedir('/matriz', ADMIN)).body;
  assert.equal(matriz.excepciones.length, 3);
  assert.deepEqual(matriz.excepciones[0], { usuario: '10024141', nombre: 'Juan Pérez', modulo: 'materiales', nivel: 'ver' });

  await silenciar(() => pedir('/excepciones/10024141/materiales', ADMIN, { method: 'DELETE' }));
  assert.deepEqual((await pedir('/mios', CHOFER)).body.permisos, { 'control-vehiculo': 'todos' });
});

test('empleados para elegir excepciones: usuario = AD en minúsculas o CI', async () => {
  const { body } = await pedir('/empleados', ADMIN);
  assert.deepEqual(body.slice(0, 2), [
    { usuario: '10024141', nombre: 'Juan Pérez', cargo: 'Chofer' },
    { usuario: 'jrojas', nombre: 'Rosa Rojas', cargo: 'Jefe reg. de distrib' },
  ]);
});

test('si HANA cae: usa los últimos permisos leídos; sin ninguno, 503', async () => {
  await silenciar(() => guardar([{ cargo: 'chofer', permisos: { materiales: 'ver' } }]));
  assert.deepEqual((await pedir('/mios', CHOFER)).body.permisos, { materiales: 'ver' });
  servicio.estado.hasta = 0; // caché vencida
  db.falla = Object.assign(new Error('caída'), { code: -10709 });
  await silenciar(async () => {
    assert.deepEqual((await pedir('/mios', CHOFER)).body.permisos, { materiales: 'ver' });
    servicio.estado = null;
    const res = await pedir('/mios', CHOFER);
    assert.equal(res.status, 503);
    assert.match(res.body.message, /No se pudieron cargar los permisos/);
  });
});

test('DatabaseService.transaction: lotes en un envío, límite de bloqueo y de conexión', async () => {
  const hanaCliente = require('@sap/hana-client');
  const original = hanaCliente.createConnection;
  const llamadas = [];
  let conectarNunca = false;
  hanaCliente.createConnection = () => ({
    connect: (_p, cb) => (conectarNunca ? undefined : cb(null)),
    exec: (sql, params, cb) => (llamadas.push(['exec', sql, params.length]), cb(null, [])),
    prepare: (sql, cb) => cb(null, {
      execBatch: (filas, cb2) => (llamadas.push(['execBatch', sql.trim().split(/\s+/)[0], filas.length]), cb2(null, filas.length)),
      drop: (cb2) => (llamadas.push(['drop']), cb2(null)),
    }),
    setAutoCommit: (v) => llamadas.push(['autocommit', v]),
    commit: (cb) => (llamadas.push(['commit']), cb(null)),
    rollback: (cb) => (llamadas.push(['rollback']), cb(null)),
    disconnect: (cb) => (llamadas.push(['disconnect']), cb(null)),
  });
  const config = { get: (k) => ({ HANA_HOST: 'h', HANA_USER: 'u', HANA_PASS: 'p' })[k] };
  const real = new DatabaseService(config);
  try {
    const r = await real.transaction(async (q, lote) => {
      await q('SELECT 1 FROM DUMMY');
      await lote('UPSERT T VALUES (?, ?)', [[1, 'a'], [2, 'b'], [3, 'c']]);
      await lote('DELETE FROM T WHERE A = ?', []);
      return 'ok';
    }, { esperaBloqueoMs: 15000 });
    assert.equal(r, 'ok');
    assert.deepEqual(llamadas, [
      ['exec', 'SET TRANSACTION LOCK WAIT TIMEOUT 15000', 0],
      ['autocommit', false],
      ['exec', 'SELECT 1 FROM DUMMY', 0],
      ['execBatch', 'UPSERT', 3],
      ['drop'],
      ['commit'],
      ['disconnect'],
    ]);

    // Sin opciones (los demás módulos): no se toca el límite de bloqueo.
    llamadas.length = 0;
    await real.transaction(async (q) => q('SELECT 1 FROM DUMMY'));
    assert.deepEqual(llamadas.map((l) => l[0]), ['autocommit', 'exec', 'commit', 'disconnect']);

    // HANA no contesta al conectar: falla a tiempo en vez de dejar la pantalla esperando.
    conectarNunca = true;
    const t0 = Date.now();
    await assert.rejects(real.transaction(async () => 'nunca', { conectarMs: 50 }), /Timeout conectando a SAP HANA/);
    assert.ok(Date.now() - t0 < 1000);
  } finally {
    hanaCliente.createConnection = original;
  }
});
