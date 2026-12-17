const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { enLetras, montoEnLetras, fecha, monto, renderNotaDespachoPdf } = require('../dist/nota-despacho/nota-despacho-pdf');
const { NotaDespachoService, validarCuf, numeroFacturaDesdeCuf } = require('../dist/nota-despacho/nota-despacho.service');

const status = code => error => error.getStatus() === code;
const CUF = '45D01BCA8AFCF8883B2103AE28D34EBE70AC1BF10132565D77E54BF74';

test('importe en letras en español', () => {
  assert.equal(enLetras(1), 'UN');
  assert.equal(enLetras(21), 'VEINTIÚN');
  assert.equal(enLetras(100), 'CIEN');
  assert.equal(enLetras(101), 'CIENTO UN');
  assert.equal(enLetras(198), 'CIENTO NOVENTA Y OCHO');
  assert.equal(enLetras(1000), 'MIL');
  assert.equal(enLetras(16443), 'DIECISÉIS MIL CUATROCIENTOS CUARENTA Y TRES');
  assert.equal(enLetras(2_500_000), 'DOS MILLONES QUINIENTOS MIL');
  assert.equal(montoEnLetras('198.32'), 'CIENTO NOVENTA Y OCHO 32/100 BOLIVIANOS');
  assert.equal(montoEnLetras('16443.530000'), 'DIECISÉIS MIL CUATROCIENTOS CUARENTA Y TRES 53/100 BOLIVIANOS');
  assert.equal(montoEnLetras(0.5), 'CERO 50/100 BOLIVIANOS');
});

test('formato de fecha y montos', () => {
  assert.equal(fecha('2026-10-01 00:00:00.000000000'), '01/10/2026');
  assert.equal(monto('16443.530000'), '16,443.53');
});

test('CUF: valida formato antes de consultar HANA', async () => {
  assert.equal(validarCuf(CUF.toLowerCase()), CUF);
  const service = new NotaDespachoService({ query: () => { throw new Error('No debe consultar'); } });
  for (const cuf of [undefined, '', "ABC' OR '1'='1", 'XYZ123']) {
    await assert.rejects(service.obtener(cuf), status(400));
  }
});

test('CUF enlazado como parámetro; 404 si no existe; bonificaciones al final', async () => {
  const calls = [];
  const service = new NotaDespachoService({ query: async (sql, params) => {
    calls.push(params);
    if (calls.length === 1) return [{ DocNum: 1, CardCode: 'C1', Cliente: 'X', DocTotalFC: '10' }];
    return [
      { Orden: '3.Bonificacion Proveedor-REF', ItemCode: 'B', VisOrder: 0 },
      { Orden: '1. Pedido', ItemCode: 'A2', VisOrder: 2 },
      { Orden: '1. Pedido', ItemCode: 'A1', VisOrder: 1 },
    ];
  } });
  const { lineas } = await service.obtener(CUF);
  assert.deepEqual(calls, [[CUF], [CUF, CUF]]);
  assert.deepEqual(lineas.map(l => l.ItemCode), ['A1', 'A2', 'B']);
  await assert.rejects(new NotaDespachoService({ query: async () => [] }).obtener(CUF), status(404));
});

test('genera un PDF de varias páginas', () => {
  const lineas = Array.from({ length: 60 }, (_, i) => ({
    Orden: i < 55 ? '1. Pedido' : '3.Bonificacion Proveedor-REF', ItemCode: String(i), Dscription: 'PRODUCTO '.repeat(8),
    UnidadMedida: 'Unidad', Quantity: 1, Precio: 2, SubTotal: 2, VisOrder: i, CodeBars: '123', ICE: 0,
  }));
  const pdf = renderNotaDespachoPdf({ DocNum: 1, CardCode: 'C1', Cliente: 'CLIENTE', Fecha: '2026-11-14', DocTotalFC: 110,
    Direccion: 'CALLE '.repeat(40), SlpCode: 1, SlpName: 'V', TransId: 9, Pedido: '7', NroFactura: 1, U_NIT: '1',
    SaldoVencido: 0, DiscSumFC: 0, Almacen: 'ALM', Vencimiento: '2026-11-30' }, lineas);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('número de factura leído del CUF (con dígito verificador)', () => {
  assert.equal(numeroFacturaDesdeCuf(CUF), 11880);
  assert.equal(numeroFacturaDesdeCuf('45D01BCA8AFC4DE6B315954A1AC39728BC50884253622C06CD977AF74'), 9709);
  // En los dos anteriores el resto módulo 11 es 10, donde "resto" y "11 − resto" coinciden; estos tienen otros restos.
  assert.equal(numeroFacturaDesdeCuf('45D01BCA8AFD21F5F3F6D35B18CE870ED9EE5F3C03922F5D76F77BF74'), 14944);
  assert.equal(numeroFacturaDesdeCuf('45D01BCA8AFD21F5F69D5F48D3E79040D03E60C2A6922F5D76F77BF74'), 14945);
  assert.equal(numeroFacturaDesdeCuf('45D01BCA8AFCE57C2F2A9890A84F0909CF5B7740077696A2AADE2BF74'), 10752);
  assert.equal(numeroFacturaDesdeCuf('45D01BCA8AFCE57D212D21A152293FAC296D6EF5027696A2AADE2BF74'), 10760);
  assert.equal(numeroFacturaDesdeCuf('FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF'), null);
});

test('Nro. Fact: usa U_NRO_FAC y, si viene en 0, el del CUF', async () => {
  const svc = nro => new NotaDespachoService({ query: async (sql, params) => params.length === 1 ? [{ DocNum: 1, NroFactura: nro }] : [] });
  assert.equal((await svc('0').obtener(CUF)).cabecera.NroFactura, 11880);
  assert.equal((await svc(null).obtener(CUF)).cabecera.NroFactura, 11880);
  assert.equal((await svc('14610').obtener(CUF)).cabecera.NroFactura, '14610');
});

test('todas las hojas llevan el número de factura', () => {
  for (const [cantidad, hojas] of [[2, 1], [32, 2], [60, 2], [120, 3]]) {
    const lineas = Array.from({ length: cantidad }, (_, i) => ({
      Orden: '1. Pedido', ItemCode: String(i), Dscription: 'PRODUCTO', UnidadMedida: 'Unidad', Quantity: 1, Precio: 2, SubTotal: 2, VisOrder: i, CodeBars: '123', ICE: 0,
    }));
    const pdf = renderNotaDespachoPdf({ DocNum: 1, CardCode: 'C1', Cliente: 'CLIENTE', Fecha: '2026-11-14', DocTotalFC: 110, Direccion: 'CALLE',
      SlpCode: 1, SlpName: 'V', TransId: 9, Pedido: '7', NroFactura: 11880, U_NIT: '1', SaldoVencido: 0, DiscSumFC: 0, Almacen: 'ALM', Vencimiento: '2026-11-30' }, lineas).toString('latin1');
    const total = (pdf.match(/\/Type \/Page\b(?!s)/g) ?? []).length;
    assert.equal(total, hojas, `${cantidad} líneas`);
    assert.equal((pdf.match(/11880/g) ?? []).length, total, `${cantidad} líneas: número en cada hoja`);
  }
});
