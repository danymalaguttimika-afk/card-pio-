/*
 * Burguer House — funções compartilhadas (Fase 2)
 * ---------------------------------------------------------------------------
 * Funções PURAS, sem dependências, usadas pelo cardápio, PDV e Gestão para
 * não duplicar regra de negócio em cada página HTML:
 *   - horários de funcionamento automáticos (+ override manual temporário)
 *   - checklist de prontidão para lançamento
 *   - serialização de backup (sem segredos, Timestamp -> ISO)
 *   - payload de auditoria (sem dados pessoais)
 *   - mensagens de erro amigáveis em PT-BR
 *
 * Uso no navegador:  <script src="burguer-house-shared.js"></script>
 *                    window.BHShared.evaluateStoreHours(config)
 * Uso em Node:       const BHShared = require('./burguer-house-shared.js');
 * Testes:            tests/shared.test.js  (node --test tests/shared.test.js)
 *
 * Contrato de configuração (settings/config):
 *   businessHours: {
 *     enabled: boolean,
 *     timezone: 'America/Sao_Paulo',
 *     days: { sun: [{open:'18:00', close:'23:00'}], mon: [...], ... sat: [] }
 *   }
 *     - close <= open significa que o turno atravessa a meia-noite
 *       (ex.: 18:00 -> 02:00 fecha às 2h da madrugada do dia seguinte;
 *        o turno que começou ontem e vira a madrugada conta).
 *     - close == open (ex.: 00:00 -> 00:00) = aberto o dia inteiro.
 *   manualOverride: { open: boolean, expiresAt: ISO string | epoch ms }
 *     - Override temporário ("abrir/fechar agora até tal hora"). Expirado,
 *       é ignorado e vale o horário programado (ou o manual legado).
 *   storeOpen: boolean (legado) — usado quando não há horário automático.
 */
(function (global) {
  'use strict';

  var WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var WEEKDAY_LABELS_PT = {
    sun: 'domingo', mon: 'segunda', tue: 'terça', wed: 'quarta',
    thu: 'quinta', fri: 'sexta', sat: 'sábado'
  };
  var DEFAULT_TIMEZONE = 'America/Sao_Paulo';

  // -------------------------------------------------------------------------
  // Horários
  // -------------------------------------------------------------------------

  /** 'HH:MM' -> minutos desde a meia-noite (0..1440) ou null se inválido. */
  function parseTimeToMinutes(value) {
    if (typeof value !== 'string') return null;
    var match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(value);
    if (!match) return null;
    var hour = Number(match[1]);
    var minute = Number(match[2]);
    if (minute > 59) return null;
    if (hour === 24 && minute === 0) return 1440; // fechamento à meia-noite
    if (hour > 23) return null;
    return hour * 60 + minute;
  }

  function formatMinutes(minutes) {
    var m = ((minutes % 1440) + 1440) % 1440;
    var hh = String(Math.floor(m / 60)).padStart(2, '0');
    var mm = String(m % 60).padStart(2, '0');
    return hh + ':' + mm;
  }

  var formatterCache = {};
  function partsInTimezone(date, timeZone) {
    var tz = timeZone || DEFAULT_TIMEZONE;
    var formatter = formatterCache[tz];
    if (!formatter) {
      try {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: tz, weekday: 'short',
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        });
      } catch (err) {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: DEFAULT_TIMEZONE, weekday: 'short',
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        });
      }
      formatterCache[tz] = formatter;
    }
    var found = {};
    formatter.formatToParts(date).forEach(function (part) {
      found[part.type] = part.value;
    });
    var weekday = String(found.weekday || '').slice(0, 3).toLowerCase();
    var hour = Number(found.hour) % 24; // alguns ambientes devolvem '24'
    return { weekday: weekday, minutes: hour * 60 + Number(found.minute) };
  }

  /**
   * Dia da semana e minutos do dia no fuso America/Sao_Paulo.
   * @returns {{weekday: 'sun'|'mon'|'tue'|'wed'|'thu'|'fri'|'sat', minutes: number}}
   */
  function saoPauloParts(date) {
    var d = date instanceof Date ? date : new Date(date);
    return partsInTimezone(d, DEFAULT_TIMEZONE);
  }

  // Normaliza businessHours.days para { sun: [{open, close} em minutos], ... }
  // Turnos inválidos são ignorados (nunca quebram a página do cliente).
  function normalizeSchedule(businessHours) {
    var days = {};
    var total = 0;
    WEEKDAYS.forEach(function (day) { days[day] = []; });
    if (!businessHours || typeof businessHours !== 'object') {
      return { days: days, total: 0 };
    }
    var rawDays = businessHours.days || {};
    WEEKDAYS.forEach(function (day, index) {
      // Compatibilidade homologação: formato legado sem wrapper {days},
      // com chaves numéricas 0=domingo..6=sábado ou sun..sat diretas.
      var shifts = Array.isArray(rawDays[day]) ? rawDays[day]
        : Array.isArray(rawDays[index]) ? rawDays[index]
        : Array.isArray(businessHours[day]) ? businessHours[day]
        : Array.isArray(businessHours[index]) ? businessHours[index] : [];
      shifts.forEach(function (shift) {
        if (!shift) return;
        var open = parseTimeToMinutes(shift.open);
        var close = parseTimeToMinutes(shift.close);
        if (open === null || close === null || open === 1440) return;
        days[day].push({ open: open, close: close });
        total += 1;
      });
    });
    return { days: days, total: total };
  }

  // Horário automático ativo? Canônico exige enabled===true; legado sem
  // wrapper {days} e sem enabled, mas com turnos, conta como ativo.
  function hoursEnabled(businessHours, schedule) {
    if (!businessHours || typeof businessHours !== 'object') return false;
    if (!schedule || schedule.total === 0) return false;
    if (businessHours.enabled === true) return true;
    return businessHours.enabled === undefined && !businessHours.days;
  }

  // A loja está aberta pelo horário programado neste dia/minuto local?
  function scheduledOpenAt(schedule, weekday, minutes) {
    var today = schedule.days[weekday] || [];
    for (var i = 0; i < today.length; i += 1) {
      var shift = today[i];
      if (shift.close > shift.open) {
        if (minutes >= shift.open && minutes < shift.close) return true;
      } else {
        // Atravessa a meia-noite: hoje vale a partir da abertura; a
        // madrugada (minutes < close) é coberta pelo turno de ontem abaixo,
        // senão sexta 01:00 abriria pelo turno de sexta 18:00-02:00.
        // close == open = dia inteiro a partir da abertura (+ ontem cobre
        // a madrugada), totalizando 24h.
        if (minutes >= shift.open) return true;
      }
    }
    // Turno que começou ontem e vira a madrugada de hoje.
    var yesterday = WEEKDAYS[(WEEKDAYS.indexOf(weekday) + 6) % 7];
    var yesterdayShifts = schedule.days[yesterday] || [];
    for (var j = 0; j < yesterdayShifts.length; j += 1) {
      var prev = yesterdayShifts[j];
      if (prev.close <= prev.open && minutes < prev.close) return true;
    }
    return false;
  }

  function parseInstant(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.getTime();
    }
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      var parsed = Date.parse(value);
      return Number.isNaN(parsed) ? null : parsed;
    }
    if (typeof value.toDate === 'function') {
      var fromTimestamp = value.toDate();
      return fromTimestamp instanceof Date && !Number.isNaN(fromTimestamp.getTime())
        ? fromTimestamp.getTime() : null;
    }
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return null;
  }

  /**
   * Avalia se a loja está aberta agora.
   *
   * @param {object} config  settings/config (businessHours, manualOverride,
   *                         storeOpen legado)
   * @param {Date} [now]
   * @returns {{
   *   configured: boolean,          // há horário automático válido?
   *   open: boolean,
   *   source: 'override'|'schedule'|'manual',
   *   nextOpenLabel: string|null,   // 'hoje às 18:00' quando fechada
   *   overrideExpiresAt: string|null,
   *   nextChangeAt: string|null     // ISO do próximo instante em que o
   *                                 // status muda ou o override expira
   * }}
   *
   * nextChangeAt/nextOpenLabel são calculados por varredura minuto a minuto
   * até 8 dias à frente, a partir do dia/minuto local de `now` (deslocamento
   * do fuso tratado como constante no período — válido para
   * America/Sao_Paulo, sem horário de verão desde 2019). Simples e
   * suficiente para a UI agendar a próxima atualização de status.
   */
  function evaluateStoreHours(config, now) {
    var cfg = config && typeof config === 'object' ? config : {};
    var instant = now instanceof Date && !Number.isNaN(now.getTime())
      ? now : new Date();
    var nowMs = instant.getTime();

    var businessHours = cfg.businessHours || {};
    var schedule = normalizeSchedule(businessHours);
    var configured = hoursEnabled(businessHours, schedule);
    var timeZone = typeof businessHours.timezone === 'string' && businessHours.timezone
      ? businessHours.timezone : DEFAULT_TIMEZONE;

    var override = cfg.manualOverride && typeof cfg.manualOverride === 'object'
      ? cfg.manualOverride : null;
    var overrideExpiresMs = override ? parseInstant(override.expiresAt) : null;
    var overrideActive = !!override && typeof override.open === 'boolean'
      && (overrideExpiresMs === null || overrideExpiresMs > nowMs);

    var local = partsInTimezone(instant, timeZone);
    var manualOpen = cfg.storeOpen !== false;

    function baseOpenAt(weekday, minutes) {
      return configured
        ? scheduledOpenAt(schedule, weekday, minutes)
        : manualOpen;
    }

    var open;
    var source;
    if (overrideActive) {
      open = override.open;
      source = 'override';
    } else if (configured) {
      open = scheduledOpenAt(schedule, local.weekday, local.minutes);
      source = 'schedule';
    } else {
      open = manualOpen;
      source = 'manual';
    }

    // Varredura minuto a minuto (até 8 dias) para próxima mudança/abertura.
    // O status num instante futuro considera o override ainda vigente nele.
    var minuteFloorMs = Math.floor(nowMs / 60000) * 60000;
    var weekdayIndex = WEEKDAYS.indexOf(local.weekday);

    function statusAtFuture(elapsedMinutes, atMs) {
      if (overrideActive
          && (overrideExpiresMs === null || overrideExpiresMs > atMs)) {
        return override.open;
      }
      var totalMinutes = local.minutes + elapsedMinutes;
      var dayOffset = Math.floor(totalMinutes / 1440);
      var weekday = WEEKDAYS[(((weekdayIndex + dayOffset) % 7) + 7) % 7];
      return baseOpenAt(weekday, totalMinutes - dayOffset * 1440);
    }

    var nextChangeMs = null;
    var nextOpen = null; // { atMs, dayOffset, minutes }
    var maxMinutes = 8 * 24 * 60;
    for (var elapsed = 1; elapsed <= maxMinutes; elapsed += 1) {
      var atMs = minuteFloorMs + elapsed * 60000;
      var status = statusAtFuture(elapsed, atMs);
      if (nextChangeMs === null && status !== open) nextChangeMs = atMs;
      if (!open && nextOpen === null && status === true) {
        var total = local.minutes + elapsed;
        nextOpen = {
          atMs: atMs,
          dayOffset: Math.floor(total / 1440),
          minutes: total % 1440
        };
      }
      if (nextChangeMs !== null && (open || nextOpen !== null)) break;
      // Sem horário programado e sem override vigente nada muda sozinho.
      if (!configured && !overrideActive) break;
      if (!configured && overrideActive && overrideExpiresMs === null) break;
    }

    // O override expira num instante exato (não necessariamente na virada
    // do minuto): esse instante também é uma "próxima mudança".
    if (overrideActive && overrideExpiresMs !== null) {
      if (nextChangeMs === null || overrideExpiresMs < nextChangeMs) {
        nextChangeMs = overrideExpiresMs;
      }
      // Fechada só pelo override e o horário programado abre ao expirar:
      // a próxima abertura é o próprio vencimento do override.
      if (!open && override.open === false) {
        var atExpiry = partsInTimezone(new Date(overrideExpiresMs), timeZone);
        if (baseOpenAt(atExpiry.weekday, atExpiry.minutes)
            && (nextOpen === null || overrideExpiresMs < nextOpen.atMs)) {
          var expiryElapsed = Math.round((overrideExpiresMs - minuteFloorMs) / 60000);
          nextOpen = {
            atMs: overrideExpiresMs,
            dayOffset: Math.floor((local.minutes + expiryElapsed) / 1440),
            minutes: atExpiry.minutes
          };
        }
      }
    }

    var nextOpenLabel = null;
    if (!open && nextOpen !== null) {
      var timeLabel = formatMinutes(nextOpen.minutes);
      if (nextOpen.dayOffset <= 0) {
        nextOpenLabel = 'hoje às ' + timeLabel;
      } else if (nextOpen.dayOffset === 1) {
        nextOpenLabel = 'amanhã às ' + timeLabel;
      } else {
        var openWeekday = WEEKDAYS[
          (((weekdayIndex + nextOpen.dayOffset) % 7) + 7) % 7
        ];
        nextOpenLabel = WEEKDAY_LABELS_PT[openWeekday] + ' às ' + timeLabel;
      }
    }

    return {
      configured: configured,
      open: open,
      source: source,
      nextOpenLabel: nextOpenLabel,
      overrideExpiresAt: overrideActive && overrideExpiresMs !== null
        ? new Date(overrideExpiresMs).toISOString() : null,
      nextChangeAt: nextChangeMs !== null
        ? new Date(nextChangeMs).toISOString() : null
    };
  }

  // -------------------------------------------------------------------------
  // Checklist de prontidão
  // -------------------------------------------------------------------------

  function formatBRL(value) {
    var fixed = Number(value).toFixed(2);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return 'R$ ' + parts.join(',');
  }

  function isActiveProduct(product) {
    if (!product || typeof product !== 'object') return false;
    if (product.active === false || product.paused === true
        || product.isPaused === true || product.available === false) {
      return false;
    }
    var status = String(product.status || '').toLowerCase();
    return ['pausado', 'paused', 'inativo', 'inactive', 'oculto', 'hidden']
      .indexOf(status) === -1;
  }

  /**
   * Checklist de prontidão para lançamento (Gestão).
   * Itens `optional: true` não devem bloquear a abertura (atenção apenas).
   * @returns {Array<{id,label,ok,detail,section,optional}>}
   *   section: 'loja' | 'produtos' | 'banners' (âncora de navegação na UI)
   */
  function readinessChecklist(input) {
    var data = input && typeof input === 'object' ? input : {};
    var config = data.config && typeof data.config === 'object' ? data.config : {};
    var products = Array.isArray(data.products) ? data.products : [];
    var banners = Array.isArray(data.banners) ? data.banners
      : (Array.isArray(config.banners) ? config.banners : []);

    var whatsappDigits = String(config.whatsappNumber || '').replace(/\D/g, '');
    var whatsappOk = whatsappDigits.length >= 12 && whatsappDigits.length <= 13;

    var pixOk = typeof config.pixKey === 'string' && config.pixKey.trim() !== '';

    var schedule = normalizeSchedule(config.businessHours || {});
    var hoursOk = hoursEnabled(config.businessHours, schedule);

    var feeDefined = config.fee !== null && config.fee !== undefined
      && config.fee !== '' && Number.isFinite(Number(config.fee))
      && Number(config.fee) >= 0;

    var minOrderRaw = config.minOrderValue !== undefined && config.minOrderValue !== null
      ? config.minOrderValue : config.minOrder;
    var minOrderOk = Number.isFinite(Number(minOrderRaw)) && Number(minOrderRaw) > 0;

    var activeProducts = products.filter(isActiveProduct).length;
    var validBanners = banners.filter(function (banner) {
      return banner && (typeof banner === 'string'
        ? banner.trim() !== ''
        : !!(banner.imageUrl || banner.image || banner.url || banner.src));
    }).length;

    return [
      {
        id: 'whatsapp', label: 'WhatsApp da loja', section: 'loja',
        ok: whatsappOk, optional: false,
        detail: whatsappOk
          ? 'Número configurado (' + whatsappDigits.length + ' dígitos com DDI).'
          : 'Não configurado ou inválido — informe DDI + DDD + número (12–13 dígitos).'
      },
      {
        id: 'pix', label: 'Chave Pix', section: 'loja',
        ok: pixOk, optional: false,
        detail: pixOk
          ? 'Chave Pix configurada.'
          : 'Nenhuma chave Pix configurada — clientes não conseguem pagar via Pix.'
      },
      {
        id: 'horarios', label: 'Horários de funcionamento', section: 'loja',
        ok: hoursOk, optional: false,
        detail: hoursOk
          ? 'Horário automático ativo (' + schedule.total + ' turno(s) na semana).'
          : 'Horário automático desativado ou sem turnos — a loja depende do abrir/fechar manual.'
      },
      {
        id: 'taxa', label: 'Taxa de entrega', section: 'loja',
        ok: feeDefined, optional: false,
        detail: feeDefined
          ? 'Taxa de entrega: ' + formatBRL(Number(config.fee))
            + (Number(config.fee) === 0 ? ' (entrega grátis)' : '') + '.'
          : 'Taxa de entrega não definida.'
      },
      {
        id: 'pedidoMinimo', label: 'Pedido mínimo', section: 'loja',
        ok: minOrderOk, optional: true,
        detail: minOrderOk
          ? 'Pedido mínimo: ' + formatBRL(Number(minOrderRaw)) + '.'
          : 'Sem pedido mínimo (opcional).'
      },
      {
        id: 'produtos', label: 'Produtos ativos', section: 'produtos',
        ok: activeProducts > 0, optional: false,
        detail: activeProducts > 0
          ? activeProducts + ' produto(s) ativo(s) no cardápio.'
          : 'Nenhum produto ativo — o cardápio abriria vazio.'
      },
      {
        id: 'banners', label: 'Banners do cardápio', section: 'banners',
        ok: validBanners > 0, optional: true,
        detail: validBanners > 0
          ? validBanners + ' banner(s) configurado(s).'
          : 'Nenhum banner configurado (opcional).'
      }
    ];
  }

  // -------------------------------------------------------------------------
  // Backup
  // -------------------------------------------------------------------------

  // Chaves removidas do backup/auditoria. pixKey e whatsappNumber são
  // configuração pública da loja e PERMANECEM (não casam com o padrão).
  var SENSITIVE_KEY = /(password|passwd|senha|token|secret|api[_-]?key|private[_-]?key|service[_-]?account|credential|authorization)/i;

  function cleanValue(value, seen) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return String(value);
    if (typeof value !== 'object') return undefined; // function/symbol

    // Firestore Timestamp (com toDate) ou objeto {seconds, nanoseconds}.
    if (typeof value.toDate === 'function') {
      try {
        var converted = value.toDate();
        return converted instanceof Date && !Number.isNaN(converted.getTime())
          ? converted.toISOString() : null;
      } catch (err) {
        return null;
      }
    }
    var keys = Object.keys(value);
    var isTimestampShape = keys.length > 0 && keys.every(function (key) {
      return ['seconds', 'nanoseconds', '_seconds', '_nanoseconds'].indexOf(key) !== -1;
    }) && (typeof value.seconds === 'number' || typeof value._seconds === 'number');
    if (isTimestampShape) {
      var seconds = typeof value.seconds === 'number' ? value.seconds : value._seconds;
      var nanos = typeof value.nanoseconds === 'number'
        ? value.nanoseconds : (value._nanoseconds || 0);
      return new Date(seconds * 1000 + Math.floor(nanos / 1e6)).toISOString();
    }

    if (seen.has(value)) return '[referência circular removida]';
    seen.add(value);
    var cleaned;
    if (Array.isArray(value)) {
      cleaned = [];
      value.forEach(function (item) {
        var cleanItem = cleanValue(item, seen);
        cleaned.push(cleanItem === undefined ? null : cleanItem);
      });
    } else {
      cleaned = {};
      keys.forEach(function (key) {
        if (SENSITIVE_KEY.test(key)) return;
        var cleanItem = cleanValue(value[key], seen);
        if (cleanItem !== undefined) cleaned[key] = cleanItem;
      });
    }
    seen.delete(value);
    return cleaned;
  }

  /**
   * Monta o objeto de backup exportável (JSON). Remove recursivamente
   * chaves sensíveis (password/token/secret/apiKey de serviço...), mantém
   * pixKey/whatsappNumber (config da loja), converte Timestamps para ISO
   * e remove undefined. O arquivo contém dados de clientes: guardar fora
   * do repositório público, com acesso restrito.
   */
  function serializeBackup(collections, meta) {
    return {
      app: 'burguer-house',
      version: 2,
      exportedAt: new Date().toISOString(),
      meta: cleanValue(meta && typeof meta === 'object' ? meta : {}, new Set()) || {},
      collections: cleanValue(
        collections && typeof collections === 'object' ? collections : {},
        new Set()
      ) || {}
    };
  }

  // -------------------------------------------------------------------------
  // Auditoria
  // -------------------------------------------------------------------------

  var PERSONAL_KEY = /(phone|telefone|whatsapp|address|endere[cç]o|cpf|e-?mail)/i;

  function cleanAuditDetails(details) {
    var cleaned = {};
    if (!details || typeof details !== 'object') return cleaned;
    Object.keys(details).slice(0, 30).forEach(function (key) {
      if (SENSITIVE_KEY.test(key) || PERSONAL_KEY.test(key)) return;
      var value = details[key];
      if (typeof value === 'string') {
        cleaned[key] = value.slice(0, 500);
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        cleaned[key] = value;
      } else if (typeof value === 'boolean' || value === null) {
        cleaned[key] = value;
      } else if (Array.isArray(value)) {
        cleaned[key] = value.slice(0, 20).filter(function (item) {
          return ['string', 'number', 'boolean'].indexOf(typeof item) !== -1;
        }).map(function (item) {
          return typeof item === 'string' ? item.slice(0, 200) : item;
        });
      }
      // Objetos aninhados são descartados: details é raso de propósito.
    });
    return cleaned;
  }

  /**
   * Payload para a coleção audit_logs. `details` é raso e sem chaves
   * sensíveis/telefone/endereço/e-mail. Quem grava pode substituir
   * `createdAt` por serverTimestamp() do Firestore; `createdAtIso`
   * permanece como registro do relógio do cliente.
   *
   * @param {string} action  ex.: 'configuracao_salva', 'pedido_cancelado'
   * @param {{uid?:string, email?:string}|string} actor
   * @param {{type?:string, id?:string}|string} target
   * @param {object} [details]
   */
  function auditPayload(action, actor, target, details) {
    var actorUid = null;
    var actorEmail = null;
    if (typeof actor === 'string') {
      actorUid = actor;
    } else if (actor && typeof actor === 'object') {
      actorUid = actor.uid || actor.actorUid || null;
      actorEmail = actor.email || actor.actorEmail || null;
    }
    var targetType = null;
    var targetId = null;
    if (typeof target === 'string') {
      targetId = target;
    } else if (target && typeof target === 'object') {
      targetType = target.type || target.targetType || null;
      targetId = target.id || target.targetId || null;
    }
    var nowIso = new Date().toISOString();
    return {
      action: String(action || 'unknown').slice(0, 120),
      actorUid: actorUid ? String(actorUid) : null,
      actorEmail: actorEmail ? String(actorEmail).slice(0, 200) : null,
      targetType: targetType ? String(targetType).slice(0, 80) : null,
      targetId: targetId ? String(targetId).slice(0, 200) : null,
      details: cleanAuditDetails(details),
      createdAt: nowIso,
      createdAtIso: nowIso
    };
  }

  // -------------------------------------------------------------------------
  // Erros amigáveis
  // -------------------------------------------------------------------------

  var ERROR_MESSAGES = [
    [/permission-denied|insufficient[- ]permissions/i,
      'Você não tem permissão para fazer isso. Confira se está logado com a conta da equipe; se continuar, peça ao administrador para verificar seu acesso.'],
    [/unauthenticated|auth\/user-token-expired|auth\/id-token-expired/i,
      'Sua sessão expirou. Saia e entre novamente para continuar.'],
    [/auth\/(wrong-password|invalid-credential|invalid-login-credentials|user-not-found|invalid-email)/i,
      'E-mail ou senha incorretos. Confira os dados e tente novamente.'],
    [/auth\/too-many-requests/i,
      'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'],
    [/auth\/email-already-in-use/i,
      'Este e-mail já está cadastrado. Tente entrar com ele ou use outro e-mail.'],
    [/auth\/weak-password/i,
      'Senha muito fraca. Use pelo menos 6 caracteres, misturando letras e números.'],
    [/network|failed to fetch|load failed|offline/i,
      'Sem conexão com a internet no momento. Verifique o Wi-Fi/dados móveis e tente novamente.'],
    [/unavailable|deadline-exceeded|timeout/i,
      'O serviço está temporariamente indisponível. Aguarde alguns segundos e tente novamente.'],
    [/resource-exhausted|quota/i,
      'Limite de uso do serviço atingido por agora. Aguarde um pouco e tente novamente; se persistir, avise o administrador.'],
    [/not-found/i,
      'Não encontramos esse registro — ele pode ter sido removido. Atualize a página e tente de novo.'],
    [/already-exists/i,
      'Esse registro já existe. Atualize a página para ver a versão mais recente.'],
    [/aborted|cancelled|canceled/i,
      'A operação foi interrompida (talvez outra pessoa alterou o mesmo item). Atualize a página e tente novamente.'],
    [/invalid-argument|failed-precondition/i,
      'Alguma informação não foi aceita. Revise os campos preenchidos e tente novamente.']
  ];

  /**
   * Traduz erros (Firestore/Auth/rede) para PT-BR amigável, com próximo
   * passo. Nunca devolve código cru (ex.: 'permission-denied').
   */
  function friendlyError(err, fallback) {
    var fallbackMessage = typeof fallback === 'string' && fallback.trim() !== ''
      ? fallback
      : 'Algo deu errado. Tente novamente em alguns segundos; se continuar, avise o administrador.';
    if (!err) return fallbackMessage;
    var haystack = [err.code, err.name, err.message]
      .filter(function (part) { return typeof part === 'string'; })
      .join(' ');
    for (var i = 0; i < ERROR_MESSAGES.length; i += 1) {
      if (ERROR_MESSAGES[i][0].test(haystack)) return ERROR_MESSAGES[i][1];
    }
    return fallbackMessage;
  }

  // -------------------------------------------------------------------------

  var api = {
    parseTimeToMinutes: parseTimeToMinutes,
    saoPauloParts: saoPauloParts,
    evaluateStoreHours: evaluateStoreHours,
    readinessChecklist: readinessChecklist,
    serializeBackup: serializeBackup,
    auditPayload: auditPayload,
    friendlyError: friendlyError
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.BHShared = api;
  }
})(typeof window !== 'undefined' ? window : null);
