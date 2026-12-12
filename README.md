# Burguer House — sistema digital do delivery

Sistema em **teste** (ainda sem uso real): cardápio digital, PDV, gestão/CRM
e precificação do delivery, em páginas HTML únicas publicadas no GitHub Pages
e ligadas ao Firebase (Authentication + Cloud Firestore). Não há servidor
próprio nem etapa de build: React/Babel/Tailwind e o SDK do Firebase são
carregados por CDN no navegador (a precificação é JavaScript puro e a landing
é HTML/CSS estático).

> **Cuidado redobrado:** este é o programa central de vendas e gestão da
> loja. Antes de alterar uma página oficial, leia o arquivo inteiro, entenda
> o impacto, prefira mudanças revisáveis (branch/PR) e rode o checklist de
> homologação. Nunca suba credenciais, tokens, chaves de serviço ou dados de
> clientes para este repositório **público**.

## Páginas oficiais

| Página | Arquivo | Endereço |
|---|---|---|
| Cardápio do cliente | `burguer-house-cardapio-dados.html` | https://danymalaguttimika-afk.github.io/card-pio-/burguer-house-cardapio-dados.html |
| PDV operacional | `burguer-house-pdv.html` | https://danymalaguttimika-afk.github.io/card-pio-/burguer-house-pdv.html |
| Gestão/CRM | `burguer-house-gestao-crm.html` | https://danymalaguttimika-afk.github.io/card-pio-/burguer-house-gestao-crm.html |
| Precificação privada | `burguer-house-precificacao-privada.html` | https://danymalaguttimika-afk.github.io/card-pio-/burguer-house-precificacao-privada.html |
| Landing pública (repo `burger-house`) | `burguer-house-landing-v2.html` | https://danymalaguttimika-afk.github.io/burger-house/burguer-house-landing-v2.html |

### Fallback, rollback, redirecionamentos e protótipos

- **Fallback do PDV:** `burguer-house-pdv-desktop.html` — mesma lógica do PDV
  oficial, layout anterior. Manter preservado até decisão explícita de
  substituição. Se o PDV oficial mudar de contrato de dados, o fallback
  precisa acompanhar ou ser aposentado conscientemente.
- **Rollback:** arquivos `*-anterior-*` são cópias datadas de versões
  anteriores, não páginas de uso diário. Preserve as essenciais; elas também
  são públicas, então nunca devem conter dados de clientes.
- **Redirecionamentos de compatibilidade:** `index.html`,
  `cardapio-realtime-v3.html`, `pdv-estavel-v4.html`,
  `burguer-house-*-profissional.html`, `burguer-house-visual-*.html` e
  `burguer-house-cardapio-navegacao-preview.html` apontam para as páginas
  oficiais preservando query string/hash (links antigos de cupom dependem
  disso). Manter enquanto links/favoritos antigos puderem existir.
- **Protótipos isolados de mesas/comandas** (dados fictícios em memória, sem
  Firebase, sem gravar/enviar/imprimir — não usar para atender clientes):
  `burguer-house-comandas-prototype.html`,
  `burguer-house-pdv-comandas-test.html`,
  `burguer-house-garcom-caixa-test.html`,
  `burguer-house-pdv-delivery-comanda-test.html` e
  `burguer-house-pdv-comanda-integrado-test.html`. Servem para revisar o
  fluxo de comandas/garçom/caixa antes de qualquer mudança no PDV oficial.
- **Rota retirada:** `burguer-house-precificacao-preview.html` era um
  protótipo sem referências ativas e foi removido após a publicação do
  painel privado oficial.

Os cartões do cardápio e do PDV devem usar a imagem própria do produto
(`imageUrl`). Se ela ainda não estiver cadastrada, a interface mostra um
aviso neutro; não substituir por foto genérica.

## Arquitetura

```
Landing (burger-house) ──link──▶ Cardápio ──cria orders──▶ Firestore
                                      ▲ onSnapshot            │
Gestão/CRM ──CRUD catálogo/config/CRM─▶ Firestore ◀──onSnapshot── PDV
Precificação ──pricing_data/workspace─▶ Firestore
Cardápio ──validate/redeem──▶ API externa de cupons
PDV/Gestão/Cardápio ──links wa.me──▶ WhatsApp (manual, abre conversa pronta)
```

- **Autenticação:** cardápio usa login **anônimo** automático (o `uid` vira
  `customerUid` do pedido e chave do histórico naquele aparelho); PDV e
  Gestão usam e-mail/senha da equipe, sem cadastro na interface;
  precificação usa e-mail/senha + trava de um único usuário (na tela e,
  obrigatoriamente, nas regras do Firestore).
- **Tempo real:** `onSnapshot` em produtos, adicionais, pedidos, caixa,
  clientes, cupons e configurações. Mudança na Gestão reflete no
  cardápio/PDV sem recarregar.
- **WhatsApp:** só links `wa.me` com texto pronto (comprovante Pix, despacho,
  retirada pronta, campanhas). Não há API oficial nem envio automático.
  **O número oficial da loja ainda não foi definido** (ver Pendências).
- **Cupons:** validação/resgate numa API externa HTTPS chamada do navegador;
  a Gestão cria/gere os cupons na coleção `coupons` e o cardápio **não** lê
  essa coleção.
- **Impressão:** ticket 72 mm via CSS `@media print`/`window.print()`.
- **Imagens:** URL externa ou foto enviada e reduzida em canvas, salva como
  data URL dentro do Firestore (`imageUrl`). Não há Firebase Storage em uso.
- **Armazenamento local:** perfil do cliente e pedido em acompanhamento no
  `localStorage` do cardápio; modelo/histórico de campanha no navegador da
  Gestão. A sacola não é persistida.

## Modelo de dados (Firestore)

| Coleção/documento | Quem lê | Quem escreve | Conteúdo |
|---|---|---|---|
| `products` | público (cardápio) | Gestão; PDV pausa/reativa | `name`, `price`, `category`, `description`, `imageUrl`, `paused`, `createdAt` — **sem custo** |
| `product_costs/{productId}` | só equipe | Gestão | custo interno do produto (ex.: `costPrice`) |
| `addons` | público | Gestão | `name`, `price` |
| `orders` | equipe; cliente lê o próprio (`customerUid == auth.uid`) | cardápio cria; PDV cria manual e opera | ver contrato do pedido abaixo |
| `cash_registers` | só equipe | PDV | abertura/fechamento, totais por pagamento, retiradas, contado/diferença |
| `customers` (ID = telefone normalizado com 55) | só equipe | PDV (sync) e Gestão | cadastro, agregados, aniversário/consentimento, observações |
| `coupons` | só equipe | Gestão (resgate na API externa) | código, tipo, desconto, validade, limite/uso, ativo |
| `settings/config` | público | Gestão; PDV abre/fecha loja | `fee`, `pixKey`, `storeOpen`, `whatsappNumber`, `banners[]` (até 4), `dispatchMessage`, `pickupReadyMessage`, `officialStartAt` |
| `settings/categories` | público | Gestão | `list[]`, `addonCategories{}` |
| `settings/motoboys` | só equipe (PDV logado lê para despachar) | Gestão | `list[]` de entregadores |
| `pricing_data/workspace` | só usuário de precificação | precificação | documento único com insumos, fichas, custos fixos etc. |

O workspace de precificação é privado e separado: sugestões de preço **não**
atualizam produtos, custos, cardápio ou PDV automaticamente; a publicação do
preço é manual, na Gestão.

### Contratos novos (correção pré-lançamento)

- **`settings/config.whatsappNumber`**: número oficial da loja (somente
  dígitos, com DDI/DDD) usado pelo cardápio no comprovante Pix e pela Gestão.
  Enquanto não for definido, o campo fica vazio/nulo e nenhum número de
  exemplo deve ser exibido ao cliente.
- **`product_costs`**: o custo sai de `products` (público) para esta coleção
  só da equipe. Documento legado pode ainda ter `costPrice` em `products`
  até a migração manual (abaixo); depois dela, as regras recusam gravar
  `costPrice` em `products`.
- **Pedido (`orders`)**: `customerUid`, `customerName`, `customerPhone`,
  `customerAddress`, `items[]` (produto, adicionais, observação, quantidade,
  preços), `subtotal`, `discountAmount`, `couponCode`/`couponId`/
  `couponStatus`/`couponRedeemedAt`, `orderType` (`Entrega`/`Retirada`),
  `deliveryFee`, `total` (= subtotal − desconto + taxa), `paymentMethod`
  (`Pix`/`Cartão`/`Dinheiro`), `status`, `createdAt`.
  - **`source`**: origem real do pedido — checkout online usa valor de site
    (ex.: `online`), **não** `whatsapp`; pedido manual do PDV usa `manual`.
  - **`changeFor`**: troco para quanto, quando pagamento em dinheiro
    (nulo/ausente nos demais casos).
  - **`paymentStatus`**: situação do recebimento (ex.: `pendente`/
    `a_receber` ao criar; confirmado pela equipe), separando **recebido ×
    a receber** no caixa.
  - **`deliveredAt`**: quando a entrega/retirada foi concluída de fato
    (nulo até lá), separando "saiu/pronto" de "entregue".
- **Status do pedido**: `pendente` → `preparando` → despacho/retirada pronta
  → entregue, ou `cancelado` (com motivo). Os valores exatos gravados pelas
  páginas precisam estar entre os aceitos em `firestore.rules`; se um status
  novo for criado, atualize as regras antes de publicar.

## Regras do Firestore (`firestore.rules`)

O arquivo [`firestore.rules`](firestore.rules) versiona as regras propostas,
comentadas em português: negação por padrão, leitura pública mínima
(`products`, `addons`, `settings/config`, `settings/categories`), cliente
anônimo cria e lê só o próprio pedido com validação básica, equipe
não-anônima opera, `product_costs`/`customers`/`coupons`/`cash_registers`
só da equipe, `settings/motoboys` só da equipe e `pricing_data` só do
usuário autorizado.

**Antes de publicar, obrigatoriamente:**

1. As regras atuais do console são **desconhecidas** (não estavam no repo).
   Copie/exporte as atuais e guarde **fora** do repositório público, para
   rollback.
2. Audite os usuários do Firebase Authentication: "equipe" nas regras é
   qualquer autenticado não-anônimo. Contas de equipe devem ser criadas
   manualmente pelo administrador, com cadastro público desativado; remova
   contas desconhecidas. (Evolução: custom claims de papel.)
3. Substitua o **placeholder de UID** em `isPricingUser()` pelo UID real do
   usuário de precificação. O UID real não foi copiado para as regras de
   propósito; sem a substituição, ninguém acessa `pricing_data`.
4. Publique primeiro o código novo das páginas e faça a migração de custo
   (abaixo). Publicar as regras antes quebra páginas antigas (ex.: produto
   legado com `costPrice` não pode mais ser atualizado/pausado).
5. Teste no **emulador** do Firestore e/ou no simulador do console, por
   papel (anônimo, cliente dono, outro cliente, equipe, precificação,
   usuário comum tentando virar equipe) — roteiro no
   [`CHECKLIST-HOMOLOGACAO.md`](CHECKLIST-HOMOLOGACAO.md).
6. Publique em horário tranquilo, com cardápio e PDV abertos conferindo, e
   saiba voltar às regras anteriores se algo quebrar.

Risco residual documentado nas regras: enquanto o desfecho do cupom for
gravado pelo navegador do cliente (e não pela API via Admin SDK), as regras
limitam mas não eliminam a possibilidade de desconto forjado. A correção
definitiva é o backend de cupons atualizar o pedido/`usedCount` de forma
idempotente e a permissão de update do cliente ser removida.

## Migração manual de custo: `products.costPrice` → `product_costs`

Passo manual, uma única vez, com o sistema ainda em teste:

1. Faça backup/exportação do Firestore (abaixo) antes de mexer.
2. Para cada produto com `costPrice` em `products`, crie/atualize
   `product_costs/{mesmoId}` com esse custo (e metadados que a Gestão usa).
3. Confira na Gestão que os custos aparecem a partir de `product_costs`.
4. Remova o campo `costPrice` de todos os documentos de `products`.
5. Só então publique as `firestore.rules` (elas recusam `costPrice` em
   `products`, inclusive em update de produto legado não migrado).
6. Refaça a homologação dos itens de produto/pausa/custo do checklist.

Não automatize isso contra dados reais sem revisão: é uma alteração em massa
no catálogo. Como o sistema está em teste, prefira fazer com dados de teste
controlados e repetir o procedimento validado na virada oficial.

## Publicação (GitHub Pages)

1. Trabalhe em branch, revise o diff e rode a verificação estática:
   `python3 tests/verificacao-estatica.py`
2. Rode o [`CHECKLIST-HOMOLOGACAO.md`](CHECKLIST-HOMOLOGACAO.md) nos itens
   afetados (dados de teste controlados; nada aqui foi executado ainda
   contra dados reais).
3. Faça merge na branch publicada pelo GitHub Pages do repositório e aguarde
   a publicação; confira as URLs oficiais acima (cache do navegador pode
   segurar a versão antiga — teste em aba anônima).
4. A landing é publicada a partir do repositório `burger-house`; o CTA dela
   aponta para o cardápio oficial deste repositório. Se a URL do cardápio
   mudar, atualize a landing e os redirecionamentos juntos.
5. **Rollback:** reverta o commit/merge ou restaure a cópia `*-anterior-*`
   correspondente, republicando em seguida. Regras do Firestore têm
   rollback próprio (cópia das regras anteriores guardada fora do repo).

## Backup e exportação

- Faça backup/exportação periódica do Firestore (pedidos, clientes,
  produtos, custos, configurações, cupons, caixa e precificação) usando os
  recursos do console/`gcloud` do projeto Firebase, e guarde **fora** deste
  repositório público, com acesso restrito — há dados pessoais de clientes.
- A exportação CSV de clientes da Gestão é operacional, não é backup do
  sistema. Arquivos exportados nunca devem ser commitados (o `.gitignore`
  cobre padrões comuns, mas confira o `git status` antes de commitar).
- Teste a **restauração** num projeto/ambiente de teste antes do lançamento;
  backup nunca restaurado é só uma esperança.
- `officialStartAt` separa dados de teste das métricas na virada oficial;
  ele não apaga nada e não substitui backup.

## Segurança e privacidade

- Repositório público: nada de credenciais, tokens, chaves de serviço,
  senhas, exports ou dados de clientes. A configuração web do Firebase
  embutida nas páginas é pública por natureza; a proteção real são as regras
  do Firestore + o Authentication.
- Dados pessoais (nome, telefone, endereço, aniversário) vivem em `orders` e
  `customers`, acessíveis só à equipe pelas regras. Campanhas de WhatsApp e
  exportações exigem cuidado com consentimento (LGPD).
- Páginas de equipe devem ter `noindex`; o cardápio deve permitir zoom
  (sem `user-scalable=no`). A verificação estática confere esses pontos.
- Dependências por CDN sem SRI/CSP são um risco conhecido das páginas
  operacionais: Tailwind (script gerado), Babel e SDK modular do Firebase
  não têm um hash único estável para `integrity` em todos os casos, e uma
  CSP via `<meta>` quebraria estilos/scripts inline atuais. Não adicionar
  SRI/CSP "no escuro": tratar como projeto próprio, testado página a página
  (ver também o README do repo `burger-house` para a landing).

## Homologação

Roteiro completo em [`CHECKLIST-HOMOLOGACAO.md`](CHECKLIST-HOMOLOGACAO.md):
loja aberta/fechada, checkout entrega/retirada, Pix/cartão/dinheiro+troco,
cupons, duplo clique, validações, PDV, caixa, CRM, precificação, regras por
papel, backup/restauração e mobile. Como o sistema está em teste, a
homologação pode usar dados de teste controlados — mas nenhum item deve ser
marcado como feito sem ter sido executado e registrado (data, quem testou,
resultado).

## Fase 2 — pacote essencial de profissionalização

> Estado: código pronto na branch local `fix/profissionalizacao`, **não
> publicado**. Nada aqui foi executado contra dados reais do Firebase.

### Código compartilhado (`burguer-house-shared.js`)

Funções puras, sem dependências, carregadas pelas páginas via
`<script src="burguer-house-shared.js"></script>` (`window.BHShared`) e
testáveis em Node (`module.exports`). Testes:
`node --test tests/shared.test.js`.

- `evaluateStoreHours(config, now)` — loja aberta/fechada a partir de
  `settings/config.businessHours` (`{enabled, timezone:'America/Sao_Paulo',
  days:{sun:[{open:'18:00',close:'23:00'}],...}}`; `close <= open` atravessa
  a meia-noite e o turno que começou ontem conta na madrugada),
  `manualOverride` (`{open, expiresAt}` — override temporário; expirado é
  ignorado) e, sem horário automático, o legado `storeOpen`. Retorna
  `{configured, open, source:'override'|'schedule'|'manual', nextOpenLabel,
  overrideExpiresAt, nextChangeAt}` — `nextOpenLabel` é texto pronto para o
  cliente ("hoje às 18:00", "amanhã às 18:00", "segunda às 18:00") e
  `nextChangeAt` permite à página agendar a próxima atualização de status
  sem polling (varredura minuto a minuto até 8 dias; deslocamento do fuso
  tratado como constante, válido para America/Sao_Paulo sem horário de
  verão).
- `readinessChecklist({config, products, banners})` — itens
  `{id,label,ok,detail,section,optional}` de prontidão para lançamento:
  WhatsApp (12–13 dígitos com DDI), Pix, horários automáticos, taxa de
  entrega (definida, inclusive R$ 0,00), pedido mínimo (opcional),
  produtos ativos e banners (opcional). `section`
  (`loja`/`produtos`/`banners`) é a âncora de navegação na Gestão.
  O pedido mínimo (`settings/config.minOrderValue`, 0 = sem mínimo) é
  validado no cardápio sobre o subtotal dos itens, antes da taxa de
  entrega e do desconto de cupom.
- `serializeBackup(collections, meta)` — objeto
  `{app:'burguer-house', version:2, exportedAt, meta, collections}` pronto
  para JSON: remove recursivamente chaves sensíveis
  (password/token/secret/apiKey de serviço), **mantém** `pixKey` e
  `whatsappNumber` (configuração da loja), converte Timestamp do Firestore
  para ISO e remove `undefined`.
- `auditPayload(action, actor, target, details)` — payload de
  `audit_logs` com `details` raso e sem telefone/endereço/e-mail/segredos;
  quem grava pode trocar `createdAt` por `serverTimestamp()`
  (`createdAtIso` fica como relógio do cliente).
- `friendlyError(err, fallback)` — traduz códigos Firestore/Auth/rede para
  PT-BR com próximo passo; nunca mostra código cru ao usuário.
- `parseTimeToMinutes('HH:MM')` e `saoPauloParts(date)` — utilidades de
  horário no fuso da loja.

### Horários automáticos + override manual

Com `businessHours.enabled` e ao menos um turno, cardápio e PDV derivam
aberto/fechado do relógio (America/Sao_Paulo), sem depender de alguém
lembrar de virar a chave. O `manualOverride` cobre exceções ("fechar mais
cedo hoje", "abrir no feriado") com vencimento automático — depois de
`expiresAt`, volta o horário programado. Sem horário automático, continua
valendo o `storeOpen` manual legado. **Não** inventar horários: os turnos
reais são definidos pela loja na Gestão durante a homologação.

### Checklist de prontidão

A Gestão mostra o checklist (`readinessChecklist`) antes da abertura:
itens bloqueantes (WhatsApp, Pix, horários, taxa, produtos ativos) e
atenções opcionais (pedido mínimo, banners). Ele não substitui a
homologação manual — só impede abrir com configuração faltando.

### Backup e restauração manual assistida

Além da exportação periódica do Firestore (seção "Backup e exportação"),
a Gestão pode gerar um arquivo JSON via `serializeBackup` com as coleções
operacionais. Regras de uso:

- O arquivo contém **dados pessoais de clientes**: guardar fora deste
  repositório público, com acesso restrito; nunca commitar (conferir
  `git status`).
- **Restauração é manual assistida**: não há botão de "restaurar tudo".
  Restaurar = importar documentos selecionados num ambiente de teste,
  conferir, e só então repetir em produção com acompanhamento — restaurar
  por cima de produção sem conferir pode ressuscitar pedidos/clientes
  apagados e desfazer correções.
- Backup nunca restaurado em teste não conta como backup válido.

### Auditoria (`audit_logs`)

Ações relevantes da equipe (mudança de configuração, cancelamento,
exportação de backup etc.) gravam um registro append-only em
`audit_logs` via `auditPayload`. Nas regras do Firestore: leitura só da
equipe, criação só de equipe não-anônima com `actorUid == request.auth.uid`
e forma fechada de campos, `update`/`delete` negados para todos. Sem
telefone/endereço/segredos no registro.
Nomes de ação em PT-BR e estáveis (`loja_aberta`, `pedido_cancelado`,
`caixa_fechado`, `produto_pausado`, `configuracao_salva`,
`backup_exportado` etc.), para o filtro da Gestão continuar legível.

### PWA (cardápio e PDV)

Arquivos: `manifest-cardapio.webmanifest`, `manifest-pdv.webmanifest`
(`start_url` relativo para a página oficial, `scope:'./'`,
`display:'standalone'`, cores da identidade: tema `#B71C1C`, fundo
`#1E1E1E`), ícones `bh-icon-192.png`, `bh-icon-512.png`,
`bh-icon-maskable-512.png` (gerados da logo oficial
`bh-original-logo-preview.png` sobre o carvão da marca) + `favicon.ico`,
`service-worker.js` e `offline.html`.

Service worker **conservador de propósito**:

- Pré-cacheia só assets estáticos próprios versionados (manifests,
  ícones, `offline.html`, `burguer-house-shared.js`).
- HTML é network-first e **nunca** é cacheado; sem rede, aparece
  `offline.html`. Cardápio/PDV desatualizados são piores que uma tela
  offline honesta.
- Nunca intercepta Firestore/googleapis/wa.me, origem externa nem
  requisições não-GET (pedidos e cupons passam direto).
- Atualização controlada: publicar versão nova = incrementar
  `CACHE_VERSION` em `service-worker.js`; o SW novo só ativa quando a
  página envia `{type:'SKIP_WAITING'}` ou todas as abas fecham; caches
  antigos são apagados na ativação.

**Instalar:** no Chrome/Android, menu ⋮ → "Instalar app"/"Adicionar à tela
inicial"; no iPhone/Safari, Compartilhar → "Adicionar à Tela de Início".
**Atualizar:** fechar e reabrir o app (ou recarregar a página) após a
publicação; se a tela parecer antiga, fechar todas as abas do site e
reabrir. **Limpar cache:** configurações do navegador → dados do site →
limpar; ou DevTools → Application → Clear storage (equipe). Limpar o cache
não apaga dados do Firestore — só força baixar os arquivos de novo.

Tags de instalação (inserir no `<head>` do cardápio e do PDV, cada um com
seu manifest; o registro do SW vai antes de `</body>`):

```html
<!-- cardápio (no PDV, trocar para manifest-pdv.webmanifest) -->
<meta name="theme-color" content="#B71C1C">
<link rel="manifest" href="manifest-cardapio.webmanifest">
<link rel="apple-touch-icon" href="bh-icon-192.png">
<script src="burguer-house-shared.js"></script>

<script>
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('service-worker.js').then(function (reg) {
        reg.addEventListener('updatefound', function () {
          var novo = reg.installing;
          if (!novo) return;
          novo.addEventListener('statechange', function () {
            // Nova versão pronta: ativar na próxima abertura é o padrão
            // seguro. Para aplicar já (ex.: botão "Atualizar" da equipe):
            // novo.postMessage({ type: 'SKIP_WAITING' });
          });
        });
      }).catch(function () { /* PWA é melhoria, nunca pode quebrar a página */ });
    });
  }
</script>
```

> Nota de integração: as tags acima já foram inseridas de forma cirúrgica
> no cardápio (`manifest-cardapio.webmanifest`) e no PDV
> (`manifest-pdv.webmanifest`), com registro simples do service worker
> (sem `SKIP_WAITING` automático: a versão nova assume na próxima
> abertura). Não duplicar ao editar as páginas. O `service-worker.js`
> precisa estar na raiz publicada, ao lado das páginas, para o escopo
> cobrir o site.

### Ordem de publicação atualizada (Fase 2)

1. Revisar o diff completo da branch e rodar os testes:
   `node --test tests/shared.test.js` e
   `python3 tests/verificacao-estatica.py`.
2. Homologar com dados de teste (checklist, incluindo a seção Fase 2):
   horários/override, checklist de prontidão, backup gerado e restauração
   assistida em ambiente de teste, auditoria gravando/lendo, PWA
   instalando e abrindo offline.
3. Publicar primeiro os arquivos novos (shared, manifests, ícones,
   service worker, offline) junto das páginas que os usam — nunca o
   service worker sozinho antes das páginas que o registram.
4. Migrar `costPrice` → `product_costs`, substituir o placeholder de UID
   da precificação e auditar usuários do Auth (como na Fase 1).
5. Testar `firestore.rules` (agora incluindo `audit_logs`) no
   emulador/simulador por papel e só então publicar as regras, em horário
   de baixo movimento, com cópia das regras anteriores guardada fora do
   repo para rollback.
6. Preencher WhatsApp/Pix reais, rodar o checklist de prontidão na Gestão
   e fazer um pedido controlado de ponta a ponta antes de abrir ao
   público.
7. Rollback: reverter o merge republica as páginas; para o PWA, publicar
   `service-worker.js` com `CACHE_VERSION` novo (ou uma versão que limpe
   os caches) — apagar o arquivo do servidor **não** desinstala o SW já
   ativo nos aparelhos.

### Pendências de produção (Fase 2)

- [ ] WhatsApp oficial e chave Pix reais preenchidos e testados (o
      checklist de prontidão aponta, mas não inventa os valores).
- [ ] Regras do Firestore publicadas na ordem segura, com UIDs reais
      (precificação) e auditoria de usuários do Auth; `audit_logs`
      testado por papel no emulador/simulador.
- [ ] Migração `costPrice` → `product_costs` concluída antes das regras.
- [ ] Backend de cupons confirmado com o fornecedor (quem resgata e
      atualiza pedido/`usedCount`; remover a permissão do cliente).
- [ ] Backup real gerado, guardado fora do repo e restauração assistida
      testada em ambiente de teste.
- [ ] Homologação completa executada e registrada (incl. Fase 2: PWA em
      Android/iPhone, offline, atualização e limpeza de cache).
- [ ] Publicação (merge na branch do GitHub Pages) e conferência das URLs
      oficiais em aba anônima/aparelho limpo.

## Pendências conhecidas

- [ ] Definir o **WhatsApp oficial** da loja e preencher
      `settings/config.whatsappNumber` (hoje não definido; nenhum número de
      exemplo pode ir para o cliente).
- [ ] Confirmar a **chave Pix** configurada em `settings/config.pixKey`.
- [ ] Substituir o **placeholder de UID** da precificação nas regras e
      auditar usuários do Firebase Authentication (equipe × cadastro
      público).
- [ ] Confirmar com o fornecedor da **API de cupons**: autenticação,
      anti-replay/idempotência, vínculo cupom↔cliente↔pedido, quem atualiza
      `discountAmount`/`total`/`usedCount` e se usa Admin SDK.
- [ ] Migrar `costPrice` → `product_costs` e publicar as regras na ordem
      segura descrita acima.
- [ ] Backup/exportação periódica do Firestore fora do repo + teste de
      restauração.
- [ ] Executar e registrar o checklist de homologação completo.
- [ ] Evoluções futuras: papéis com custom claims, validação de
      preço/disponibilidade no servidor, consultas paginadas, imagens fora
      do Firestore, SRI/CSP testados, mesas/comandas e estoque.
