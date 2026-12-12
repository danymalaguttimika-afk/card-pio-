/*
 * Burguer House — service worker (PWA conservador, Fase 2)
 * ---------------------------------------------------------------------------
 * O que ele faz:
 *   - Pré-cacheia SOMENTE assets estáticos próprios e versionados:
 *     manifests, ícones, offline.html e burguer-house-shared.js.
 *   - HTML (navegação): network-first; sem rede, mostra offline.html.
 *     As páginas oficiais NUNCA são cacheadas (cardápio/PDV desatualizados
 *     são piores que uma tela offline honesta).
 *   - NUNCA intercepta/cacheia: Firestore, googleapis, wa.me, qualquer
 *     origem externa, nem requisições que não sejam GET (POST de pedido,
 *     API de cupons etc. passam direto).
 *
 * Atualização: ao publicar uma versão nova, incremente CACHE_VERSION.
 * A ativação é controlada: o SW novo espera a página enviar
 * { type: 'SKIP_WAITING' } (ver snippet de registro no README) ou todas
 * as abas fecharem; na ativação, caches antigos são apagados.
 */
'use strict';

var CACHE_VERSION = 'v4';
var CACHE_NAME = 'burguer-house-pwa-' + CACHE_VERSION;

var PRECACHE_URLS = [
  'offline.html',
  'manifest-cardapio.webmanifest',
  'manifest-pdv.webmanifest',
  'manifest-gestao.webmanifest',
  'burguer-house-shared.js',
  'bh-icon-192.png',
  'bh-icon-512.png',
  'bh-icon-maskable-512.png',
  'bh-icon-crm-192.png',
  'bh-icon-crm-512.png',
  'bh-icon-crm-maskable-512.png',
  'bh-icon-pdv-192.png',
  'bh-icon-pdv-512.png',
  'bh-icon-pdv-maskable-512.png',
  'favicon.ico'
];

// Arquivos próprios que podem ser servidos do cache (cache-first).
var CACHEABLE_FILES = PRECACHE_URLS.slice();

// Nunca interceptar: dados ao vivo e serviços externos.
var NEVER_INTERCEPT = [
  'firestore.googleapis.com',
  'googleapis.com',
  'firebaseio.com',
  'wa.me',
  'api.whatsapp.com'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // Um asset faltando não pode impedir a instalação do SW inteiro.
      return Promise.all(PRECACHE_URLS.map(function (url) {
        return cache.add(url).catch(function () {});
      }));
    })
    // Sem skipWaiting automático: atualização é controlada pela página.
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE_NAME ? null : caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;

  // Só GET; POST (pedidos, cupons, Firestore) nunca é interceptado.
  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Origem externa ou serviço de dados: passa direto, sem cache.
  if (url.origin !== self.location.origin) return;
  for (var i = 0; i < NEVER_INTERCEPT.length; i += 1) {
    if (url.hostname.indexOf(NEVER_INTERCEPT[i]) !== -1) return;
  }

  // Navegação/HTML: network-first, fallback para offline.html.
  var isNavigation = request.mode === 'navigate'
    || (request.headers.get('accept') || '').indexOf('text/html') !== -1;
  if (isNavigation) {
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match('offline.html', { ignoreSearch: true });
      })
    );
    return;
  }

  // Assets estáticos próprios da lista: cache-first (com atualização em
  // segundo plano quando houver rede).
  var fileName = url.pathname.split('/').pop();
  if (CACHEABLE_FILES.indexOf(fileName) !== -1) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        }).catch(function () {
          return cached;
        });
        return cached || network;
      })
    );
  }
  // Todo o resto (imagens de produto, CDN, etc.): rede, sem interferência.
});
