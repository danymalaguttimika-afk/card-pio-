/*
 * Testes unitários de burguer-house-shared.js (sem dependências).
 * Rodar:  node --test tests/shared.test.js
 *
 * Referência de datas: America/Sao_Paulo = UTC-3 (sem horário de verão).
 * 2026-12-12 = sábado, 13 = domingo, 14 = segunda, 15 = terça,
 * 18 = sexta, 19 = sábado, 21 = segunda.
 * Ex.: segunda 18:00 em SP = 2026-12-14T21:00:00Z.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const BHShared = require('../burguer-house-shared.js');

const {
  parseTimeToMinutes,
  saoPauloParts,
  evaluateStoreHours,
  readinessChecklist,
  serializeBackup,
  auditPayload,
  friendlyError
} = BHShared;

test('exporta todas as funções da API', () => {
  for (const name of [
    'parseTimeToMinutes', 'saoPauloParts', 'evaluateStoreHours',
    'readinessChecklist', 'serializeBackup', 'auditPayload', 'friendlyError'
  ]) {
    assert.equal(typeof BHShared[name], 'function', name);
  }
});

test('parseTimeToMinutes: válidos e inválidos', () => {
  assert.equal(parseTimeToMinutes('00:00'), 0);
  assert.equal(parseTimeToMinutes('18:30'), 18 * 60 + 30);
  assert.equal(parseTimeToMinutes('9:05'), 9 * 60 + 5);
  assert.equal(parseTimeToMinutes('24:00'), 1440);
  assert.equal(parseTimeToMinutes('24:01'), null);
  assert.equal(parseTimeToMinutes('25:00'), null);
  assert.equal(parseTimeToMinutes('18:60'), null);
  assert.equal(parseTimeToMinutes('abc'), null);
  assert.equal(parseTimeToMinutes(''), null);
  assert.equal(parseTimeToMinutes(null), null);
  assert.equal(parseTimeToMinutes(1830), null);
});

test('saoPauloParts usa America/Sao_Paulo', () => {
  // Segunda 2026-12-14 18:00 em SP = 21:00Z.
  assert.deepEqual(saoPauloParts(new Date('2026-12-14T21:00:00Z')),
    { weekday: 'mon', minutes: 18 * 60 });
  // 02:30Z de terça ainda é segunda 23:30 em SP.
  assert.deepEqual(saoPauloParts(new Date('2026-12-15T02:30:00Z')),
    { weekday: 'mon', minutes: 23 * 60 + 30 });
});

const configSemana = {
  storeOpen: true,
  businessHours: {
    enabled: true,
    timezone: 'America/Sao_Paulo',
    days: {
      mon: [{ open: '18:00', close: '23:00' }],
      tue: [{ open: '18:00', close: '23:00' }],
      fri: [{ open: '18:00', close: '02:00' }] // vira a madrugada
    }
  }
};

test('horário programado: aberto dentro do turno', () => {
  // Segunda 19:00 SP.
  const result = evaluateStoreHours(configSemana, new Date('2026-12-14T22:00:00Z'));
  assert.equal(result.open, true);
  assert.equal(result.configured, true);
  assert.equal(result.source, 'schedule');
  assert.equal(result.nextOpenLabel, null);
  // Fecha às 23:00 SP = 02:00Z do dia seguinte.
  assert.equal(result.nextChangeAt, '2026-12-15T02:00:00.000Z');
});

test('horário programado: fechado antes de abrir, abre hoje', () => {
  // Segunda 17:00 SP.
  const result = evaluateStoreHours(configSemana, new Date('2026-12-14T20:00:00Z'));
  assert.equal(result.open, false);
  assert.equal(result.source, 'schedule');
  assert.equal(result.nextOpenLabel, 'hoje às 18:00');
  assert.equal(result.nextChangeAt, '2026-12-14T21:00:00.000Z');
});

test('nextOpenLabel: amanhã e dia da semana', () => {
  // Segunda 23:30 SP (já fechou) -> terça 18:00.
  const amanha = evaluateStoreHours(configSemana, new Date('2026-12-15T02:30:00Z'));
  assert.equal(amanha.open, false);
  assert.equal(amanha.nextOpenLabel, 'amanhã às 18:00');

  // Sábado 12:00 SP, próximo turno só segunda -> "segunda às 18:00".
  const segunda = evaluateStoreHours(configSemana, new Date('2026-12-19T15:00:00Z'));
  assert.equal(segunda.open, false);
  assert.equal(segunda.nextOpenLabel, 'segunda às 18:00');
});

test('virada de madrugada: turno de sexta vale sábado de madrugada', () => {
  // Sexta 20:00 SP: aberto.
  assert.equal(
    evaluateStoreHours(configSemana, new Date('2026-12-18T23:00:00Z')).open, true);
  // Sábado 01:00 SP: ainda aberto pelo turno que começou sexta.
  const madrugada = evaluateStoreHours(configSemana, new Date('2026-12-19T04:00:00Z'));
  assert.equal(madrugada.open, true);
  assert.equal(madrugada.nextChangeAt, '2026-12-19T05:00:00.000Z'); // 02:00 SP
  // Sexta 01:00 SP: fechado — o turno de sexta 18:00-02:00 ainda não
  // começou; só a madrugada de sábado é coberta por ele (regressão).
  assert.equal(
    evaluateStoreHours(configSemana, new Date('2026-12-18T04:00:00Z')).open, false);
  // Sábado 03:00 SP: fechado.
  assert.equal(
    evaluateStoreHours(configSemana, new Date('2026-12-19T06:00:00Z')).open, false);
});

test('override válido fecha/abre fora do horário programado', () => {
  const fechadoPeloOverride = evaluateStoreHours({
    ...configSemana,
    manualOverride: { open: false, expiresAt: '2026-12-14T23:00:00Z' }
  }, new Date('2026-12-14T22:00:00Z')); // segunda 19:00 SP, turno aberto
  assert.equal(fechadoPeloOverride.open, false);
  assert.equal(fechadoPeloOverride.source, 'override');
  assert.equal(fechadoPeloOverride.overrideExpiresAt, '2026-12-14T23:00:00.000Z');
  assert.equal(fechadoPeloOverride.nextChangeAt, '2026-12-14T23:00:00.000Z');
  // Ao expirar (20:00 SP) o turno ainda está aberto: reabre hoje às 20:00.
  assert.equal(fechadoPeloOverride.nextOpenLabel, 'hoje às 20:00');

  const abertoPeloOverride = evaluateStoreHours({
    ...configSemana,
    manualOverride: { open: true, expiresAt: '2026-12-14T20:30:00Z' }
  }, new Date('2026-12-14T20:00:00Z')); // segunda 17:00 SP, antes do turno
  assert.equal(abertoPeloOverride.open, true);
  assert.equal(abertoPeloOverride.source, 'override');
  assert.equal(abertoPeloOverride.nextChangeAt, '2026-12-14T20:30:00.000Z');
});

test('override expirado é ignorado', () => {
  const result = evaluateStoreHours({
    ...configSemana,
    manualOverride: { open: false, expiresAt: '2026-12-14T21:30:00Z' }
  }, new Date('2026-12-14T22:00:00Z')); // segunda 19:00 SP
  assert.equal(result.open, true);
  assert.equal(result.source, 'schedule');
  assert.equal(result.overrideExpiresAt, null);
});

test('sem horário automático: vale o manual legado (storeOpen)', () => {
  const agora = new Date('2026-12-14T22:00:00Z');
  assert.deepEqual(
    (({ configured, open, source, nextChangeAt }) =>
      ({ configured, open, source, nextChangeAt }))(
      evaluateStoreHours({ storeOpen: false }, agora)),
    { configured: false, open: false, source: 'manual', nextChangeAt: null });
  assert.equal(evaluateStoreHours({ storeOpen: true }, agora).open, true);
  assert.equal(evaluateStoreHours({}, agora).open, true); // legado: !== false
  assert.equal(evaluateStoreHours(null, agora).open, true);
  // businessHours ligado mas sem nenhum turno válido = manual.
  const semTurnos = evaluateStoreHours({
    storeOpen: false,
    businessHours: { enabled: true, days: { mon: [{ open: 'x', close: 'y' }] } }
  }, agora);
  assert.equal(semTurnos.configured, false);
  assert.equal(semTurnos.source, 'manual');
  assert.equal(semTurnos.open, false);
  // businessHours com turnos mas desativado = manual.
  const desativado = evaluateStoreHours({
    storeOpen: true,
    businessHours: { enabled: false, days: { mon: [{ open: '18:00', close: '23:00' }] } }
  }, agora);
  assert.equal(desativado.configured, false);
  assert.equal(desativado.open, true);
});

test('readinessChecklist: loja pronta', () => {
  const items = readinessChecklist({
    config: {
      whatsappNumber: '5511987654321',
      pixKey: 'loja@exemplo.com',
      fee: 0,
      minOrderValue: 25,
      businessHours: { enabled: true, days: { mon: [{ open: '18:00', close: '23:00' }] } }
    },
    products: [{ name: 'Burger', active: true }, { name: 'Pausado', paused: true }],
    banners: [{ imageUrl: 'https://exemplo/banner.jpg' }]
  });
  assert.equal(items.length, 7);
  assert.ok(items.every((item) => item.ok), JSON.stringify(items));
  const taxa = items.find((item) => item.id === 'taxa');
  assert.match(taxa.detail, /R\$ 0,00/); // taxa 0 definida conta como ok
  assert.equal(items.find((item) => item.id === 'produtos').section, 'produtos');
  assert.equal(items.find((item) => item.id === 'banners').section, 'banners');
});

test('readinessChecklist: pendências e itens opcionais', () => {
  const items = readinessChecklist({
    config: { whatsappNumber: '11987654321', pixKey: '  ', fee: undefined },
    products: [{ name: 'Pausado', paused: true }],
    banners: []
  });
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.whatsapp.ok, false); // sem DDI: 11 dígitos
  assert.equal(byId.pix.ok, false);
  assert.equal(byId.horarios.ok, false);
  assert.equal(byId.taxa.ok, false);
  assert.equal(byId.pedidoMinimo.ok, false);
  assert.equal(byId.pedidoMinimo.optional, true);
  assert.match(byId.pedidoMinimo.detail, /opcional/);
  assert.equal(byId.produtos.ok, false);
  assert.equal(byId.banners.ok, false);
  assert.equal(byId.banners.optional, true);
  // Banners também podem vir de config.banners.
  const comBanner = readinessChecklist({
    config: { banners: ['https://exemplo/banner.jpg'] }, products: []
  });
  assert.equal(comBanner.find((item) => item.id === 'banners').ok, true);
});

test('serializeBackup: remove segredos, mantém config da loja, converte Timestamp', () => {
  const backup = serializeBackup({
    settings: [{
      id: 'config',
      pixKey: 'loja@exemplo.com',
      whatsappNumber: '5511987654321',
      apiKey: 'segredo-de-servico',
      nested: { password: '123', token: 'abc', fee: 5 }
    }],
    orders: [{
      id: 'p1',
      createdAt: { seconds: 1765000000, nanoseconds: 500000000 },
      deliveredAt: { toDate: () => new Date('2026-12-14T22:00:00Z') },
      notes: undefined,
      items: [{ name: 'Burger', secretSauce: 'não é segredo, mas a chave some' }]
    }]
  }, { exportedBy: 'equipe@exemplo.com', accessToken: 'remover' });

  assert.equal(backup.app, 'burguer-house');
  assert.equal(backup.version, 2);
  assert.ok(!Number.isNaN(Date.parse(backup.exportedAt)));

  const config = backup.collections.settings[0];
  assert.equal(config.pixKey, 'loja@exemplo.com');
  assert.equal(config.whatsappNumber, '5511987654321');
  assert.equal('apiKey' in config, false);
  assert.deepEqual(config.nested, { fee: 5 });

  const order = backup.collections.orders[0];
  assert.equal(order.createdAt, new Date(1765000000500).toISOString());
  assert.equal(order.deliveredAt, '2026-12-14T22:00:00.000Z');
  assert.equal('notes' in order, false);
  assert.equal('secretSauce' in order.items[0], false);

  assert.equal(backup.meta.exportedBy, 'equipe@exemplo.com');
  assert.equal('accessToken' in backup.meta, false);
  // Resultado precisa ser JSON puro.
  assert.doesNotThrow(() => JSON.stringify(backup));
});

test('auditPayload: sem telefone/endereço/segredo, details raso', () => {
  const payload = auditPayload(
    'config.update',
    { uid: 'uid-equipe', email: 'equipe@exemplo.com' },
    { type: 'settings', id: 'config' },
    {
      fee: 7,
      customerPhone: '5511987654321',
      address: 'Rua Exemplo, 123',
      password: '123',
      nested: { anything: true },
      changedFields: ['fee', 'storeOpen']
    }
  );
  assert.equal(payload.action, 'config.update');
  assert.equal(payload.actorUid, 'uid-equipe');
  assert.equal(payload.actorEmail, 'equipe@exemplo.com');
  assert.equal(payload.targetType, 'settings');
  assert.equal(payload.targetId, 'config');
  assert.deepEqual(payload.details, { fee: 7, changedFields: ['fee', 'storeOpen'] });
  assert.equal(payload.createdAt, payload.createdAtIso);
  assert.ok(!Number.isNaN(Date.parse(payload.createdAtIso)));
});

test('friendlyError: PT-BR amigável, nunca código cru', () => {
  assert.match(friendlyError({ code: 'permission-denied' }), /permissão/i);
  assert.match(friendlyError({ code: 'firestore/unavailable' }), /indisponível/i);
  assert.match(friendlyError(new Error('Failed to fetch')), /conexão/i);
  assert.match(friendlyError({ code: 'auth/wrong-password' }), /senha/i);
  assert.match(friendlyError({ code: 'auth/too-many-requests' }), /tentativas/i);
  const fallback = friendlyError({ code: 'codigo-desconhecido-xyz' }, 'Tente de novo.');
  assert.equal(fallback, 'Tente de novo.');
  assert.ok(!friendlyError({ code: 'permission-denied' }).includes('permission-denied'));
  assert.match(friendlyError(null), /Algo deu errado/);
});

test('evaluateStoreHours: businessHours legado numérico sem wrapper (homologação)', () => {
  // Segunda 2026-12-14 19:00 SP = 22:00Z; legado {1:[18-23]} sem enabled/days
  const legacy = { storeOpen: true, businessHours: { 1: [{ open: '18:00', close: '23:00' }] } };
  const open = evaluateStoreHours(legacy, new Date('2026-12-14T22:00:00Z'));
  assert.equal(open.configured, true);
  assert.equal(open.open, true);
  // Segunda 10:00 SP = 13:00Z: fechada pelo horário legado
  const closed = evaluateStoreHours(legacy, new Date('2026-12-14T13:00:00Z'));
  assert.equal(closed.configured, true);
  assert.equal(closed.open, false);
  // Canônico desativado continua desativado mesmo com turnos
  const disabled = { storeOpen: true, businessHours: { enabled: false, days: { mon: [{ open: '18:00', close: '23:00' }] } } };
  assert.equal(evaluateStoreHours(disabled, new Date('2026-12-14T13:00:00Z')).configured, false);
});
