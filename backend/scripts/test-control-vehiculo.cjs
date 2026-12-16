// Control de vehículo de punta a punta: guards reales (JWT + cargo), multipart real, base de datos y MinIO simulados.
// El último test usa el MinioService real contra un S3 local (no toca el MinIO de producción).
// Uso: npm run build && node --test scripts/test-control-vehiculo.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const http = require('node:http');
const { Readable } = require('node:stream');
const jwt = require('jsonwebtoken');
require('reflect-metadata');

const issuer = 'https://auth.minoil.com.bo/realms/Minoil';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const verificationKey = publicKey.export({ type: 'spki', format: 'pem' });
// Sustituir solo la consulta remota de claves; conservar la validación JWT real.
const jwks = require('jwks-rsa');
require.cache[require.resolve('jwks-rsa')].exports = {
  ...jwks,
  passportJwtSecret: () => (_req, _token, done) => done(null, verificationKey),
};

const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PassportModule } = require('@nestjs/passport');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { DatabaseService } = require('../dist/database/database.service');
const { ControlVehiculoController } = require('../dist/control-vehiculo/control-vehiculo.controller');
const { ControlVehiculoService } = require('../dist/control-vehiculo/control-vehiculo.service');
const { ConfigService } = require('@nestjs/config');
const { ModuloGuard } = require('../dist/permisos/modulo.guard');
const { PermisosService } = require('../dist/permisos/permisos.service');
const { perfilVehiculo } = require('../dist/control-vehiculo/perfil');
const { MinioService, MinioSinConfigurar, ObjetoNoEncontrado } = require('../dist/minio/minio.service');

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

const db = {
  calls: [],
  filas: [],
  async execute(sql, params) { this.calls.push({ sql, params }); },
  async query(sql, params) {
    // Tablas de permisos vacías: rigen los permisos por defecto (chofer → registrar, jefe → todos).
    if (/WEB_PERMISO_/.test(sql)) return [];
    this.calls.push({ sql, params });
    return this.filas;
  },
};

const minio = {
  objetos: new Map(),
  borrados: [],
  falla: null,
  async subir(ruta, contenido, tipo) {
    if (this.falla) throw this.falla;
    this.objetos.set(ruta, { contenido, tipo });
  },
  async leer(ruta) {
    const objeto = this.objetos.get(ruta);
    if (!objeto) throw new ObjetoNoEncontrado(ruta);
    return Readable.from(objeto.contenido);
  },
  async borrar(ruta) {
    this.borrados.push(ruta);
    this.objetos.delete(ruta);
  },
};

/** Silencia console.error mientras corre fn y devuelve lo que se registró. */
async function capturarErrores(fn) {
  const original = console.error;
  const logs = [];
  console.error = (m) => logs.push(String(m));
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return logs.join('\n');
}

let base;
let app;

before(async () => {
  class TestModule {}
  Module({
    imports: [PassportModule],
    controllers: [ControlVehiculoController],
    providers: [
      ControlVehiculoService, PermisosService, ModuloGuard, JwtStrategy,
      { provide: DatabaseService, useValue: db },
      { provide: ConfigService, useValue: { get: () => undefined } },
      { provide: MinioService, useValue: minio },
    ],
  })(TestModule);
  app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}/control-vehiculo`;
});

after(async () => { await app?.close(); });

const token = (claims = {}) =>
  jwt.sign({ sub: 'u1', preferred_username: '10024141', given_name: 'Juan', family_name: 'Pérez', empID: 77, ...claims }, privateKey, {
    algorithm: 'RS256', issuer, audience: 'account', expiresIn: '5m',
  });

const CHOFER = token({ cargo: 'Chofer Repartidor' });
const JEFE = token({ cargo: 'Jefe De Distribución', preferred_username: 'jefe1' });

function formulario({ placa = ' 1393-hen ', kilometraje = '123456', nivelCombustible = '3', foto = JPEG } = {}) {
  const fd = new FormData();
  if (placa != null) fd.append('placa', placa);
  if (kilometraje != null) fd.append('kilometraje', kilometraje);
  if (nivelCombustible != null) fd.append('nivelCombustible', nivelCombustible);
  if (foto) fd.append('foto', new Blob([foto], { type: 'image/jpeg' }), 'foto.jpg');
  return fd;
}

const pedir = (ruta, { tk, ...init } = {}) =>
  fetch(base + ruta, { ...init, headers: { ...(tk ? { Authorization: `Bearer ${tk}` } : {}), ...init.headers } });

test('perfilVehiculo: solo choferes y jefes de distribución', () => {
  assert.equal(perfilVehiculo('Chofer'), 'chofer');
  assert.equal(perfilVehiculo('CHOFER DE DISTRIBUCIÓN'), 'chofer');
  assert.equal(perfilVehiculo('  chofer   repartidor '), 'chofer');
  assert.equal(perfilVehiculo('Jefe De Distribucion'), 'jefe');
  assert.equal(perfilVehiculo('Jefe Regional de Distribución'), 'jefe');
  assert.equal(perfilVehiculo('Jefe reg. de distrib'), 'jefe'); // así llega de SAP (20 caracteres)
  assert.equal(perfilVehiculo('Ayudante De Chofer'), null);
  assert.equal(perfilVehiculo('Jefe De Ventas'), null);
  assert.equal(perfilVehiculo('Aux. De Auditoria'), null);
  assert.equal(perfilVehiculo(''), null);
  assert.equal(perfilVehiculo(undefined), null);
});

test('sin token responde 401; otro cargo o token sin cargo responde 403', async () => {
  assert.equal((await pedir('/registros')).status, 401);
  assert.equal((await pedir('/registros', { tk: token({ cargo: 'Aux. De Auditoria' }) })).status, 403);
  const sinCargo = await pedir('/registros', { tk: token() });
  assert.equal(sinCargo.status, 403);
  assert.match((await sinCargo.json()).message, /No tienes acceso a Control de vehículo/);
});

test('el chofer registra: la foto va a MinIO y su ruta al INSERT', async () => {
  db.calls = [];
  minio.objetos.clear();
  const res = await pedir('/registros', { tk: CHOFER, method: 'POST', body: formulario() });
  assert.equal(res.status, 201, await res.clone().text());
  const [{ sql, params }] = db.calls;
  assert.match(sql, /INSERT INTO "MINOILDES"."CONTROL_VEHICULO"/);
  assert.match(sql, /"FOTO_RUTA"/);
  assert.deepEqual(params.slice(0, 7), ['10024141', 'Juan Pérez', '77', 'Chofer Repartidor', '1393HEN', 123456, 3]);
  const ruta = params[7];
  assert.match(ruta, /^control-vehiculo\/\d{4}\/\d{2}\/\d{2}\/1393HEN-[0-9a-f-]{36}\.jpg$/);
  assert.deepEqual(params.slice(8), ['image/jpeg', JPEG.length]);
  const guardada = minio.objetos.get(ruta);
  assert.ok(guardada?.contenido.equals(JPEG), 'la foto debe estar en el bucket con esa ruta');
  assert.equal(guardada.tipo, 'image/jpeg');
});

test('si MinIO falla no se inserta nada y responde 503', async () => {
  db.calls = [];
  minio.falla = Object.assign(new Error('Access Denied.'), { code: 'AccessDenied' });
  try {
    let res;
    const logs = await capturarErrores(async () => {
      res = await pedir('/registros', { tk: CHOFER, method: 'POST', body: formulario() });
    });
    assert.equal(res.status, 503);
    assert.match((await res.json()).message, /No se pudo guardar la foto/);
    assert.match(logs, /MinIO: AccessDenied/);
    assert.equal(db.calls.length, 0);
  } finally {
    minio.falla = null;
  }
});

test('si HANA falla después de subir la foto, la foto se borra del bucket', async () => {
  minio.objetos.clear();
  minio.borrados = [];
  const original = db.execute;
  db.execute = async () => { throw Object.assign(new Error('falla'), { code: 10 }); };
  try {
    let res;
    await capturarErrores(async () => {
      res = await pedir('/registros', { tk: CHOFER, method: 'POST', body: formulario() });
    });
    assert.equal(res.status, 503);
    assert.equal(minio.borrados.length, 1);
    assert.equal(minio.objetos.size, 0, 'no deben quedar fotos huérfanas');
  } finally {
    db.execute = original;
  }
});

test('validaciones del registro', async () => {
  const casos = [
    [{ placa: '12' }, /placa de la lista/],
    [{ placa: '9999ZZZ' }, /placa de la lista/],
    [{ placa: null }, /placa de la lista/],
    [{ kilometraje: '12.345' }, /kilometraje/],
    [{ kilometraje: '' }, /kilometraje/],
    [{ nivelCombustible: '6' }, /combustible/],
    [{ nivelCombustible: null }, /combustible/],
    [{ foto: null }, /Falta la fotografía/],
    [{ foto: Buffer.from('no soy una imagen') }, /JPG, PNG o WebP/],
  ];
  minio.objetos.clear();
  for (const [cambio, mensaje] of casos) {
    db.calls = [];
    const res = await pedir('/registros', { tk: CHOFER, method: 'POST', body: formulario(cambio) });
    assert.equal(res.status, 400, JSON.stringify(cambio));
    assert.match((await res.json()).message, mensaje);
    assert.equal(db.calls.length, 0, 'no debe llegar a la base de datos');
    assert.equal(minio.objetos.size, 0, 'no debe subir nada a MinIO');
  }
  const grande = Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]);
  assert.equal((await pedir('/registros', { tk: CHOFER, method: 'POST', body: formulario({ foto: grande }) })).status, 413);
});

test('la lista de placas solo la ven choferes y jefes', async () => {
  const res = await pedir('/placas', { tk: CHOFER });
  assert.equal(res.status, 200);
  const placas = await res.json();
  assert.equal(placas.length, 11);
  assert.equal(placas[0], '1393HEN');
  assert.ok(placas.every((p) => /^[A-Z0-9]+$/.test(p)));
  assert.equal((await pedir('/placas', { tk: JEFE })).status, 200);
  assert.equal((await pedir('/placas', { tk: token({ cargo: 'Aux. De Auditoria' }) })).status, 403);
});

test('el chofer ve solo sus últimos 10; las fechas vuelven en ISO UTC', async () => {
  db.calls = [];
  db.filas = [{ ID: 5, USUARIO: '10024141', NOMBRE: 'Juan Pérez', PLACA: '1393HEN', KILOMETRAJE: 123456, NIVEL_COMBUSTIBLE: 3, FOTO_BYTES: 204, CREATED_AT: '2026-12-15 13:05:09.1230000' }];
  const res = await pedir('/registros?desde=2020-01-01', { tk: CHOFER });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), [{ id: 5, fecha: '2026-12-15T13:05:09.123Z', usuario: '10024141', nombre: 'Juan Pérez', placa: '1393HEN', kilometraje: 123456, nivelCombustible: 3, fotoBytes: 204 }]);
  assert.match(db.calls[0].sql, /WHERE "USUARIO" = \? ORDER BY "CREATED_AT" DESC LIMIT 10/);
  assert.deepEqual(db.calls[0].params, ['10024141']);
});

test('el jefe consulta por rango de días de Bolivia (UTC-4)', async () => {
  db.calls = [];
  db.filas = [];
  assert.equal((await pedir('/registros?desde=2026-12-01&hasta=2026-12-07', { tk: JEFE })).status, 200);
  assert.deepEqual(db.calls[0].params, ['2026-12-01 04:00:00', '2026-12-08 04:00:00']);
  assert.equal((await pedir('/registros?desde=2026-12-09&hasta=2026-12-07', { tk: JEFE })).status, 400);
  assert.equal((await pedir('/registros?desde=01/12/2026', { tk: JEFE })).status, 400);
});

test('fotos: se leen de MinIO; el chofer solo las suyas, el jefe todas', async () => {
  minio.objetos.set('control-vehiculo/2026/12/15/1393HEN-a.jpg', { contenido: JPEG, tipo: 'image/jpeg' });
  db.filas = [{ USUARIO: 'otro', FOTO_RUTA: 'control-vehiculo/2026/12/15/1393HEN-a.jpg', FOTO_TIPO: 'image/jpeg' }];
  assert.equal((await pedir('/registros/9/foto', { tk: CHOFER })).status, 404);
  const delJefe = await pedir('/registros/9/foto', { tk: JEFE });
  assert.equal(delJefe.status, 200);
  assert.equal(delJefe.headers.get('content-type'), 'image/jpeg');
  assert.ok(Buffer.from(await delJefe.arrayBuffer()).equals(JPEG));
  db.filas = [{ USUARIO: '10024141', FOTO_RUTA: 'control-vehiculo/2026/12/15/1393HEN-a.jpg', FOTO_TIPO: 'image/jpeg' }];
  assert.equal((await pedir('/registros/9/foto', { tk: CHOFER })).status, 200);
  assert.equal((await pedir('/registros/abc/foto', { tk: JEFE })).status, 404);
  // La fila existe pero el archivo ya no está en el bucket.
  db.filas = [{ USUARIO: '10024141', FOTO_RUTA: 'control-vehiculo/borrada.jpg', FOTO_TIPO: 'image/jpeg' }];
  assert.equal((await pedir('/registros/9/foto', { tk: CHOFER })).status, 404);
});

test('un error de HANA responde 503 con mensaje claro', async () => {
  const original = db.query;
  db.query = async (sql) => {
    if (/WEB_PERMISO_/.test(sql)) return [];
    const e = new Error('invalid table name'); e.code = 259; throw e;
  };
  const origError = console.error;
  const logs = [];
  console.error = (m) => logs.push(m);
  try {
    const res = await pedir('/registros', { tk: JEFE });
    assert.equal(res.status, 503);
    assert.match((await res.json()).message, /No se pudieron cargar/);
    assert.match(logs.join('\n'), /control-vehiculo\.sql/);
  } finally {
    db.query = original;
    console.error = origError;
  }
});

test('MinioService real contra un S3 local: ruta, tipo, firma, lectura y errores', async () => {
  const pedidos = [];
  const guardado = new Map();
  const s3 = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => {
      pedidos.push({ metodo: req.method, url: req.url, auth: req.headers.authorization, tipo: req.headers['content-type'] });
      if (req.method === 'PUT') {
        guardado.set(req.url, Buffer.concat(partes));
        res.writeHead(200, { ETag: '"1"' });
        return res.end();
      }
      if (req.method === 'GET' && guardado.has(req.url)) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        return res.end(guardado.get(req.url));
      }
      if (req.method === 'DELETE') {
        guardado.delete(req.url);
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(404, { 'Content-Type': 'application/xml' });
      res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>');
    });
  });
  await new Promise((r) => s3.listen(0, '127.0.0.1', r));
  const config = (valores) => ({ get: (clave) => valores[clave] });
  const ruta = 'control-vehiculo/2026/12/15/1393HEN-x.jpg';
  try {
    const servicio = new MinioService(config({
      MINIO_URL: `http://127.0.0.1:${s3.address().port}`, MINIO_ACCESS_KEY: 'clave', MINIO_SECRET_KEY: 'secreto',
    }));
    await servicio.subir(ruta, JPEG, 'image/jpeg');
    assert.equal(pedidos[0].metodo, 'PUT');
    assert.equal(pedidos[0].url, `/webminoil/${ruta}`);
    assert.equal(pedidos[0].tipo, 'image/jpeg');
    assert.match(pedidos[0].auth, /^AWS4-HMAC-SHA256 Credential=clave\/\d{8}\/us-east-1\/s3\/aws4_request/);
    assert.ok(guardado.get(`/webminoil/${ruta}`).equals(JPEG));

    const partes = [];
    for await (const parte of await servicio.leer(ruta)) partes.push(parte);
    assert.ok(Buffer.concat(partes).equals(JPEG));

    await assert.rejects(servicio.leer('control-vehiculo/no-existe.jpg'), ObjetoNoEncontrado);
    await servicio.borrar(ruta);
    assert.equal(pedidos.at(-1).metodo, 'DELETE');
    assert.equal(guardado.size, 0);

    await assert.rejects(new MinioService(config({})).subir(ruta, JPEG, 'image/jpeg'), MinioSinConfigurar);
  } finally {
    s3.close();
  }
});
