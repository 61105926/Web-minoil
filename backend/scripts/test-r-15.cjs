// R-15 (vencimientos por sala) de punta a punta: guards reales (JWT + permisos por cargo) y base de datos simulada.
// Uso: npm run build && node --test scripts/test-r-15.cjs
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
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

const { Logger, Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PassportModule } = require('@nestjs/passport');
const { ConfigService } = require('@nestjs/config');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { DatabaseService } = require('../dist/database/database.service');
const { ModuloGuard } = require('../dist/permisos/modulo.guard');
const { PermisosService } = require('../dist/permisos/permisos.service');
const { SalasService } = require('../dist/salas/salas.service');
const { territorioDe } = require('../dist/salas/territorio');
const { R15Controller } = require('../dist/r-15/r-15.controller');
const { R15Service, fechaValida, hoyBolivia, rangoVencimiento } = require('../dist/r-15/r-15.service');

// SalasService escribe en consola en cada llamada.
console.log = () => undefined;

// Lo que el servicio deja en el log (la tabla no guarda quién cargó: el log es el rastro).
const logs = { log: [], error: [] };
Logger.prototype.log = function (m) { logs.log.push(String(m)); };
Logger.prototype.error = function (m) { logs.error.push(String(m)); };

const SALAS = [
  { CardCode: 'C001', CardName: 'HIPERMAXI S.A.', AliasName: 'Equipetrol', GlblLocNum: 'HIPERMAXI' },
  { CardCode: 'C001', CardName: 'HIPERMAXI S.A.', AliasName: 'Equipetrol', GlblLocNum: 'HIPERMAXI' },
  { CardCode: 'C002', CardName: 'FIDALGA', AliasName: null, GlblLocNum: 'FIDALGA' },
];
const PRODUCTOS = [
  { ItemCode: 'P1', ItemName: 'ACEITE FINO 1L', CodeBars: '7771234000011' },
  { ItemCode: ' P2 ', ItemName: 'ARROZ GRANO DE ORO', CodeBars: null },
  { ItemCode: '', ItemName: 'SIN CÓDIGO', CodeBars: null },
];
const CENSOS = [
  { Id: 1, Descripcion: 'Nuevo' },
  { Id: 2, Descripcion: 'Bandeo' },
  { Id: 3, Descripcion: '2x1' },
];

const db = {
  calls: [],
  filas: [],
  actualizadas: [],
  borradas: 1,
  falla: null,
  async execute() { throw new Error('R-15 no usa execute'); },
  async query(sql, params = []) {
    if (/WEB_PERMISO_CARGO/.test(sql)) return [{ CARGO: 'mercaderista', MODULO: 'r-15', NIVEL: 'ver' }];
    if (/WEB_PERMISO_USUARIO/.test(sql)) return [];
    this.calls.push({ sql, params });
    if (this.falla) throw this.falla;
    if (/FROM "BD_MINOIL_PROD"\."OCRD" c/.test(sql)) return params[0] === 2 ? SALAS : [];
    if (/SELECT "CardCode" FROM "BD_MINOIL_PROD"\."OCRD"/.test(sql)) {
      return ['C001', 'C002'].includes(params[0]) && params[1] === 2 ? [{ CardCode: params[0] }] : [];
    }
    if (/SELECT "ItemCode", "ItemName", "CodeBars" FROM/.test(sql)) return PRODUCTOS;
    if (/SELECT "ItemName" FROM "BD_MINOIL_PROD"\."OITM"/.test(sql)) return params[0] === 'P1' ? [{ ItemName: 'ACEITE FINO 1L' }] : [];
    if (/FROM "MINOILDES"\."TRADE_TipoCenso" ORDER BY/.test(sql)) return CENSOS;
    if (/SELECT "Id" FROM "MINOILDES"\."TRADE_TipoCenso"/.test(sql)) return CENSOS.filter((c) => c.Id === params[0]);
    if (/^\s*SELECT t0\."ItemCode"/.test(sql)) return this.filas;
    if (/^\s*UPDATE "MINOILDES"\."TRADE_StockLotes"/.test(sql)) return this.actualizadas;
    if (/^\s*INSERT INTO "MINOILDES"\."TRADE_StockLotes"/.test(sql)) return 1;
    if (/^\s*DELETE FROM "MINOILDES"\."TRADE_StockLotes"/.test(sql)) return this.borradas;
    throw new Error(`Consulta no esperada en el test: ${sql}`);
  },
};

let base;
let app;

before(async () => {
  class TestModule {}
  Module({
    imports: [PassportModule],
    controllers: [R15Controller],
    providers: [
      R15Service, SalasService, PermisosService, ModuloGuard, JwtStrategy,
      { provide: DatabaseService, useValue: db },
      { provide: ConfigService, useValue: { get: () => undefined } },
    ],
  })(TestModule);
  app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}/r-15`;
});

after(async () => { await app?.close(); });

beforeEach(() => {
  db.calls = [];
  db.filas = [];
  db.actualizadas = [];
  db.borradas = 1;
  db.falla = null;
  logs.log = [];
  logs.error = [];
});

const token = (claims = {}) =>
  jwt.sign(
    { sub: 'u1', preferred_username: 'merca1', given_name: 'Ana', family_name: 'Rojas', cargo: 'Mercaderista', code_regional: '2', regional: 'SANTA CRUZ', ...claims },
    privateKey,
    { algorithm: 'RS256', issuer, audience: 'account', expiresIn: '5m' },
  );

const MERCA = token();

const pedir = (ruta, { tk = MERCA, body, ...init } = {}) =>
  fetch(base + ruta, {
    ...init,
    headers: { ...(tk ? { Authorization: `Bearer ${tk}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const hoy = hoyBolivia();
const primerDia = `${hoy.slice(0, 7)}-01`;
const [anio, mes] = hoy.split('-').map(Number);
const primerDiaSiguiente = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10);
const enDias = (n) => {
  const [a, m, d] = hoy.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};

const nuevo = (cambios = {}) => ({ sala: 'C001', producto: 'P1', censo: 2, vencimiento: enDias(90), cantidad: 12, ...cambios });
const sqlDe = (patron) => db.calls.filter((c) => patron.test(c.sql));

// ---------------- utilidades ----------------

test('fechaValida: solo fechas AAAA-MM-DD que existen', () => {
  assert.equal(fechaValida('2026-12-30'), '2026-12-30');
  assert.equal(fechaValida(' 2028-02-29 '), '2028-02-29');
  assert.equal(fechaValida('2027-02-29'), null);
  assert.equal(fechaValida('2026-13-01'), null);
  assert.equal(fechaValida('30/12/2026'), null);
  assert.equal(fechaValida(''), null);
  assert.equal(fechaValida(undefined), null);
});

test('hoyBolivia usa la hora de La Paz y el vencimiento va de hace un año a dentro de tres', () => {
  // 03:00 UTC del 1 de enero todavía es 31 de diciembre en Bolivia (UTC-4).
  assert.equal(hoyBolivia(new Date('2026-01-01T03:00:00Z')), '2025-12-31');
  assert.deepEqual(rangoVencimiento('2026-12-30'), { desde: '2025-12-30', hasta: '2029-12-30' });
  assert.deepEqual(rangoVencimiento('2028-02-29'), { desde: '2027-02-28', hasta: '2031-02-28' });
});

test('territorioDe: el code_regional del token, o 2 si no viene', () => {
  assert.equal(territorioDe({ codeRegional: '1' }), 1);
  assert.equal(territorioDe({ codeRegional: 3 }), 3);
  assert.equal(territorioDe({ codeRegional: null }), 2);
  assert.equal(territorioDe({ codeRegional: 'x' }), 2);
  assert.equal(territorioDe(undefined), 2);
});

// ---------------- acceso ----------------

test('sin token responde 401; un cargo sin R-15 responde 403', async () => {
  assert.equal((await pedir('/catalogo', { tk: null })).status, 401);
  const res = await pedir('/catalogo', { tk: token({ cargo: 'Chofer Repartidor' }) });
  assert.equal(res.status, 403);
  assert.match((await res.json()).message, /No tienes acceso a R-15/);
  assert.equal(db.calls.length, 0);
});

// ---------------- catálogo ----------------

test('catálogo: salas de la regional del token (sin repetir), productos con código y los tipos de censo', async () => {
  const res = await pedir('/catalogo');
  assert.equal(res.status, 200, await res.clone().text());
  const cat = await res.json();
  assert.equal(cat.regional, 'SANTA CRUZ');
  assert.equal(cat.mes, hoy.slice(0, 7));
  assert.deepEqual(cat.vencimiento, rangoVencimiento(hoy));
  assert.deepEqual(cat.salas, [
    { codigo: 'C001', nombre: 'HIPERMAXI S.A.', alias: 'Equipetrol', cadena: 'HIPERMAXI' },
    { codigo: 'C002', nombre: 'FIDALGA', alias: '', cadena: 'FIDALGA' },
  ]);
  assert.deepEqual(cat.productos, [
    { codigo: 'P1', nombre: 'ACEITE FINO 1L', codigoBarras: '7771234000011' },
    { codigo: 'P2', nombre: 'ARROZ GRANO DE ORO', codigoBarras: '' },
  ]);
  assert.deepEqual(cat.censos, [{ id: 1, nombre: 'Nuevo' }, { id: 2, nombre: 'Bandeo' }, { id: 3, nombre: '2x1' }]);
  const [salas] = sqlDe(/FROM "BD_MINOIL_PROD"\."OCRD" c/);
  assert.deepEqual(salas.params, [2]);
});

test('catálogo: sin code_regional en el token se usa el territorio 2, como /salas', async () => {
  await pedir('/catalogo', { tk: token({ code_regional: undefined }) });
  assert.deepEqual(sqlDe(/FROM "BD_MINOIL_PROD"\."OCRD" c/)[0].params, [2]);
  db.calls = [];
  const otra = await (await pedir('/catalogo', { tk: token({ code_regional: '1' }) })).json();
  assert.deepEqual(sqlDe(/FROM "BD_MINOIL_PROD"\."OCRD" c/)[0].params, [1]);
  assert.deepEqual(otra.salas, []);
});

test('catálogo: si SAP falla responde 503 y deja el detalle en el log', async (t) => {
  t.mock.method(console, 'error', () => undefined); // SalasService también lo escribe en consola
  db.falla = new Error('Connection closed');
  const res = await pedir('/catalogo');
  assert.equal(res.status, 503);
  assert.equal((await res.json()).message, 'No se pudo leer las salas y los productos de SAP. Intenta de nuevo en unos minutos.');
  assert.match(logs.error.join('\n'), /Connection closed/);
});

// ---------------- consulta del mes ----------------

test('registros: lo cargado este mes en la sala, con fechas y cantidades limpias', async () => {
  db.filas = [
    { ItemCode: 'P1', ItemName: 'ACEITE FINO 1L', CodeBars: '7771234000011', IdCenso: 2, FV: '2027-03-31', Stock: '12.000', CreateDate: `${hoy} 00:00:00.000000000` },
    { ItemCode: 'P9', ItemName: null, CodeBars: null, IdCenso: '1', FV: '2027-01-15', Stock: 4, CreateDate: primerDia },
  ];
  const res = await pedir('/registros?sala=C001');
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), {
    mes: hoy.slice(0, 7),
    registros: [
      { sala: 'C001', producto: 'P1', nombre: 'ACEITE FINO 1L', codigoBarras: '7771234000011', censo: 2, vencimiento: '2027-03-31', cantidad: 12, cargado: hoy },
      { sala: 'C001', producto: 'P9', nombre: '', codigoBarras: '', censo: 1, vencimiento: '2027-01-15', cantidad: 4, cargado: primerDia },
    ],
  });
  const [lectura] = sqlDe(/^\s*SELECT t0\."ItemCode"/);
  assert.deepEqual(lectura.params, ['C001', primerDia, primerDiaSiguiente]);
  // Sin el INNER JOIN a @LINEA del Laravel, que escondía productos sin línea.
  assert.doesNotMatch(lectura.sql, /@LINEA/);
  assert.match(lectura.sql, /LEFT JOIN "BD_MINOIL_PROD"\."OITM"/);
});

test('registros: sin sala, o con una de otra regional, responde 400 sin leer la tabla', async () => {
  const sinSala = await pedir('/registros');
  assert.equal(sinSala.status, 400);
  assert.equal((await sinSala.json()).message, 'Elige una sala.');
  const otra = await pedir('/registros?sala=C777');
  assert.equal(otra.status, 400);
  assert.equal((await otra.json()).message, 'Elige una sala de tu regional.');
  assert.equal(sqlDe(/TRADE_StockLotes/).length, 0);
});

// ---------------- guardar ----------------

test('guardar: si no estaba cargado este mes, lo inserta igual que el Laravel', async () => {
  const res = await pedir('/registros', { method: 'POST', body: nuevo() });
  assert.equal(res.status, 201, await res.clone().text());
  assert.deepEqual(await res.json(), { accion: 'creado', nombre: 'ACEITE FINO 1L' });

  const [update] = sqlDe(/^\s*UPDATE/);
  assert.deepEqual(update.params, [12, 'C001', 'P1', 2, enDias(90), primerDia, primerDiaSiguiente]);
  const [insert] = sqlDe(/^\s*INSERT/);
  assert.match(insert.sql, /\("CardCode", "ItemCode", "Lote", "FV", "Stock", "CreateDate", "IdCenso"\)/);
  assert.deepEqual(insert.params, ['C001', 'P1', 'null', enDias(90), 12, hoy, 2]);
  assert.match(logs.log.join('\n'), new RegExp(`merca1 creado: P1 en C001, 12 u\\., vence ${enDias(90)}, censo 2`));
});

test('guardar: si ya estaba cargado este mes con el mismo censo y vencimiento, cambia la cantidad y no inserta', async () => {
  db.actualizadas = 1;
  const res = await pedir('/registros', { method: 'POST', body: nuevo({ cantidad: '30' }) });
  assert.equal(res.status, 201, await res.clone().text());
  assert.deepEqual(await res.json(), { accion: 'actualizado', nombre: 'ACEITE FINO 1L' });
  assert.equal(sqlDe(/^\s*UPDATE/)[0].params[0], 30);
  assert.equal(sqlDe(/^\s*INSERT/).length, 0);
  assert.match(logs.log.join('\n'), /merca1 actualizado: P1 en C001, 30 u\./);
});

test('guardar: sin tipo de censo usa el 1, como el Laravel', async () => {
  const res = await pedir('/registros', { method: 'POST', body: nuevo({ censo: undefined }) });
  assert.equal(res.status, 201, await res.clone().text());
  assert.deepEqual(sqlDe(/SELECT "Id" FROM "MINOILDES"\."TRADE_TipoCenso"/)[0].params, [1]);
  assert.equal(sqlDe(/^\s*INSERT/)[0].params[6], 1);
});

test('guardar: datos inválidos responden 400 y no tocan la tabla', async () => {
  const { desde, hasta } = rangoVencimiento(hoy);
  const dma = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
  const casos = [
    [{ sala: '' }, 'Elige una sala.'],
    [{ sala: 'C777' }, 'Elige una sala de tu regional.'],
    [{ producto: '' }, 'Elige un producto.'],
    [{ producto: 'P404' }, 'Ese producto no existe o está congelado en SAP.'],
    [{ censo: 9 }, 'Elige un tipo de censo de la lista.'],
    [{ censo: 'dos' }, 'Elige un tipo de censo de la lista.'],
    [{ vencimiento: '2027-02-29' }, 'La fecha de vencimiento debe tener formato AAAA-MM-DD.'],
    [{ vencimiento: enDias(-400) }, `La fecha de vencimiento debe estar entre el ${dma(desde)} y el ${dma(hasta)}.`],
    [{ vencimiento: '2099-01-01' }, `La fecha de vencimiento debe estar entre el ${dma(desde)} y el ${dma(hasta)}.`],
    [{ cantidad: 0 }, 'La cantidad debe ser un número entero entre 1 y 99.999.'],
    [{ cantidad: 1.5 }, 'La cantidad debe ser un número entero entre 1 y 99.999.'],
    [{ cantidad: 100000 }, 'La cantidad debe ser un número entero entre 1 y 99.999.'],
    [{ cantidad: '' }, 'La cantidad debe ser un número entero entre 1 y 99.999.'],
  ];
  for (const [cambio, mensaje] of casos) {
    const res = await pedir('/registros', { method: 'POST', body: nuevo(cambio) });
    assert.equal(res.status, 400, `${JSON.stringify(cambio)} debía dar 400`);
    assert.equal((await res.json()).message, mensaje, JSON.stringify(cambio));
  }
  assert.equal(sqlDe(/TRADE_StockLotes/).length, 0);
});

test('guardar: si SAP falla responde 503 sin mostrar el error de HANA', async () => {
  db.falla = new Error('SQL error: insufficient privilege');
  const res = await pedir('/registros', { method: 'POST', body: nuevo() });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).message, 'No se pudo guardar el registro. Intenta de nuevo en unos minutos.');
  assert.match(logs.error.join('\n'), /insufficient privilege/);
});

// ---------------- borrar ----------------

const registro = (cambios = {}) => ({ sala: 'C001', producto: 'P1', censo: 2, vencimiento: '2027-03-31', cargado: hoy, cantidad: 12, ...cambios });

test('borrar: ubica la fila por todos sus datos dentro del día en que se cargó', async () => {
  const res = await pedir('/registros', { method: 'DELETE', body: registro() });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { borrados: 1 });
  const [borrado] = sqlDe(/^\s*DELETE/);
  assert.deepEqual(borrado.params, ['C001', 'P1', 2, '2027-03-31', hoy, enDias(1), 12]);
  assert.match(logs.log.join('\n'), /merca1 borró: P1 en C001, 12 u\., vence 2027-03-31, censo 2/);
});

test('borrar: si la fila ya no está (o cambió la cantidad) responde 404', async () => {
  db.borradas = [];
  const res = await pedir('/registros', { method: 'DELETE', body: registro() });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).message, 'Ese registro ya no está: puede que lo hayan borrado o cambiado la cantidad.');
});

test('borrar: solo registros de este mes, de la regional y con todos sus datos', async () => {
  const delMesPasado = await pedir('/registros', { method: 'DELETE', body: registro({ cargado: enDias(-Number(hoy.slice(8, 10))) }) });
  assert.equal(delMesPasado.status, 400);
  assert.equal((await delMesPasado.json()).message, 'Solo se pueden borrar los registros de este mes.');

  const otraRegional = await pedir('/registros', { method: 'DELETE', body: registro({ sala: 'C777' }) });
  assert.equal(otraRegional.status, 400);

  for (const falta of ['censo', 'vencimiento', 'cargado', 'cantidad']) {
    const res = await pedir('/registros', { method: 'DELETE', body: registro({ [falta]: undefined }) });
    assert.equal(res.status, 400, `sin ${falta} debía dar 400`);
    assert.match((await res.json()).message, /Faltan datos del registro a borrar/);
  }
  assert.equal(sqlDe(/^\s*DELETE/).length, 0);
});
