# Checklist de homologação — Burguer House (pré-lançamento)

Roteiro de testes manuais completos antes de colocar o sistema em uso real.
O sistema está **em teste**, então a homologação pode (e deve) usar **dados
de teste controlados**: produtos, clientes, cupons e pedidos fictícios
identificáveis, criados só para isso. **Nada neste checklist foi executado
ainda** — marque cada item somente depois de testar de verdade.

Como usar:

- Registre em cada rodada: data, quem testou, aparelho/navegador, versões
  (commit das páginas e se as regras novas já foram publicadas) e resultado.
- Item que falhar vira pendência com descrição do passo a passo para
  reproduzir; corrija e **reteste o item e os vizinhos** antes de lançar.
- Não use dados reais de clientes para testar. Ao terminar, limpe ou
  arquive os dados de teste e confira o `officialStartAt` na virada.
- Legenda: `[ ]` pendente · `[x]` passou · `[!]` falhou (descrever).

Ambiente da rodada: ____  Data: ____  Responsável: ____  Commit: ____

---

## 1. Preparação

- [ ] Backup/exportação do Firestore feito e guardado **fora** do repo
      público antes de qualquer teste destrutivo.
- [ ] Usuários de teste criados: equipe PDV/Gestão, usuário de precificação,
      e um usuário comum (para provar que ele **não** vira equipe).
- [ ] Produtos de teste cadastrados (com/sem foto, com/sem adicionais,
      bebida sem adicionais, um pausado) e custos em `product_costs`.
- [ ] `settings/config` de teste conferido: taxa, chave Pix de teste,
      mensagens de despacho/retirada e `whatsappNumber` (vazio enquanto o
      oficial não for definido — nenhum número de exemplo pode aparecer).
- [ ] Verificação estática rodada: `python3 tests/verificacao-estatica.py`
      sem falhas (ou falhas explicadas e aceitas por escrito).

## 2. Loja aberta/fechada e cardápio público

- [ ] Loja **aberta**: cardápio mostra produtos, preços e banners ativos no
      período; produto pausado não aparece para o cliente.
- [ ] Fechar a loja pelo PDV: cardápio avisa "fechada" e bloqueia o
      checkout; reabrir pelo PDV e pela Gestão reflete sem recarregar.
- [ ] Banner fora do período/inativo não aparece; ordem dos banners respeitada.
- [ ] Categoria sem adicionais (ex.: Bebidas) não oferece adicionais;
      categoria com adicionais oferece e recalcula o preço.
- [ ] Observação do item ("sem milho") vai para a sacola e para o pedido.
- [ ] Zoom do navegador funciona no cardápio (pinça/duplo toque) e textos
      são legíveis; navegação por teclado mostra foco visível.
- [ ] Compartilhar o cardápio (Web Share/clipboard) manda a URL oficial.
- [ ] Landing pública abre, CTAs levam ao cardápio oficial e nenhum
      WhatsApp/horário/endereço inventado aparece nela.

## 3. Checkout — entrega e retirada

- [ ] **Entrega** completa: nome, telefone válido, rua/número/bairro/
      referência; total = subtotal − desconto + taxa de entrega.
- [ ] **Retirada** completa: sem taxa, endereço registrado como retirada,
      total coerente.
- [ ] Sacola: aumentar/diminuir/remover item recalcula subtotal e total;
      sacola vazia não deixa finalizar.
- [ ] **Duplo clique/duplo toque** no botão de enviar (inclusive com rede
      lenta simulada): cria **um** pedido só, com retorno claro ao cliente.
- [ ] **Telefone inválido** (curto, com letras, sem DDD): checkout bloqueia
      com mensagem compreensível e não grava pedido.
- [ ] Nome/endereço vazios ou só espaços: bloqueia sem gravar.
- [ ] **Produto pausado ou preço alterado** com a tela do cliente aberta há
      tempo: ao finalizar, o sistema revalida/avisa em vez de gravar preço
      antigo ou item indisponível silenciosamente.
- [ ] Loja fechada durante o checkout (fechar com a sacola aberta): envio é
      recusado com aviso, sem pedido fantasma.
- [ ] Pedido gravado aparece no PDV em tempo real, com itens, adicionais,
      observações, tipo, pagamento e `source` de site (não `whatsapp`).
- [ ] Cliente acompanha o status no cardápio (pendente → preparando →
      saiu/pronto → entregue/cancelado) e encontra o pedido no histórico
      do mesmo aparelho; outro aparelho/cliente não vê esse pedido.

## 4. Pagamentos: Pix, cartão, dinheiro + troco

- [ ] **Pix**: chave exibida é a configurada (copia-e-cola funciona);
      botão de comprovante só aparece se houver `whatsappNumber` oficial e
      abre conversa para o número certo, com o pedido identificado.
- [ ] **Cartão**: pedido registra a forma; PDV/caixa classificam como cartão.
- [ ] **Dinheiro com troco**: campo "troco para quanto" (`changeFor`)
      aparece, valida valor ≥ total e chega ao PDV/ticket.
- [ ] **Dinheiro sem troco / valor exato**: funciona sem exigir `changeFor`.
- [ ] `changeFor` menor que o total ou negativo: bloqueia/avisa.
- [ ] Pedido novo nasce com `paymentStatus` de "a receber"; confirmar
      recebimento no PDV muda para recebido e reflete no caixa.

## 5. Cupons

- [ ] Cupom **válido** percentual e fixo: desconto aparece na sacola, no
      pedido gravado (`discountAmount`/`total` finais), no PDV e no caixa —
      o valor que o cliente viu é o valor cobrado.
- [ ] Cupom via link `?coupon=` aplica/valida igual ao digitado.
- [ ] Cupom **inválido** (inexistente, expirado, esgotado, desativado,
      abaixo do pedido mínimo, de outro cliente): mensagem clara, pedido
      pode seguir **sem** desconto somente com o cliente ciente.
- [ ] **Resgate falho** após gravar o pedido (simular falha da API):
      `couponStatus` registra a falha, desconto não é aplicado, cliente é
      avisado e o PDV enxerga o aviso — sem divergência silenciosa.
- [ ] Mesmo cupom usado duas vezes (limite 1): segunda vez é recusada;
      `usedCount` fica consistente.
- [ ] Desconto nunca maior que o subtotal; total nunca negativo; taxa de
      entrega tratada conforme a regra combinada (com/sem desconto nela).
- [ ] Cancelar pedido com cupom: comportamento do cupom (volta ou não)
      é o combinado e fica registrado.

## 6. PDV — fila, preparo, despacho, entrega, pagamento

- [ ] Login de equipe funciona; usuário sem conta/errado não entra; sair e
      entrar de novo mantém a operação.
- [ ] **Alerta de novo pedido** (som e/ou destaque visual) dispara com a aba
      aberta e não dispara repetido para o mesmo pedido; respeita o
      navegador sem travar a tela.
- [ ] Filtros da fila (novos/cozinha/prontos/cancelados/todos) e busca por
      cliente/telefone/ID encontram os pedidos de teste.
- [ ] **Iniciar preparo**: status muda, cliente vê "em preparo", histórico
      de status registra quem/quando.
- [ ] **Despacho (entrega)**: escolher motoboy da lista (`settings/motoboys`),
      status de "saiu para entrega", WhatsApp de despacho abre com a
      mensagem configurada para o cliente certo.
- [ ] **Pronto para retirada**: status correto e WhatsApp de retirada pronta.
- [ ] **Entregue/retirado**: concluir grava `deliveredAt`; pedido some da
      fila ativa e continua no histórico/análises.
- [ ] **Pago**: confirmar pagamento (`paymentStatus`) separado de entregue;
      pedido entregue e não pago continua visível como "a receber".
- [ ] Cancelar com motivo: sai dos totais, cliente vê cancelado, motivo
      fica registrado; cancelar já entregue/pago exige confirmação/regra clara.
- [ ] Brinde: adicionar item de brinde registra valor/custo, não cobra do
      cliente e aparece nas análises.
- [ ] Imprimir ticket 72 mm: itens, adicionais, observação, endereço,
      pagamento, troco e total legíveis, sem corte.
- [ ] Venda manual de balcão/telefone (entrega e retirada) cria pedido
      `source: manual`, sincroniza o cliente no CRM e entra no caixa.
- [ ] Pausar/reativar produto pelo PDV reflete no cardápio na hora.
- [ ] Fallback `burguer-house-pdv-desktop.html` (se ainda for mantido)
      abre e opera com os mesmos contratos, ou foi aposentado conscientemente.

## 7. Caixa

- [ ] Abrir caixa com troco inicial; **abertura duplicada** (dois aparelhos/
      duas abas ao mesmo tempo) é impedida ou alertada — nunca dois caixas
      abertos silenciosos.
- [ ] Totais da sessão por forma de pagamento batem com os pedidos de teste.
- [ ] **Recebido × a receber**: pedido pendente/em preparo ou Pix não
      confirmado **não** entra como dinheiro recebido; ao confirmar
      pagamento, migra de coluna.
- [ ] **Retirada/sangria** com motivo reduz o esperado na gaveta; estornar
      retirada mantém histórico e volta o valor.
- [ ] Acerto por entregador: entregas, dinheiro recolhido, taxas e líquido
      conferem com os despachos de teste.
- [ ] **Fechar caixa**: dinheiro contado, diferença (falta/sobra) calculada
      e confirmada, observação salva e relatório imprimível.
- [ ] Pedido feito com caixa fechado entra na sessão seguinte conforme a
      regra combinada, sem sumir nem duplicar.
- [ ] Gestão lista o fechamento no histórico com os mesmos números do PDV.

## 8. Gestão/CRM, catálogo e análises

- [ ] Dashboard (hoje, 7 dias, ticket, recorrentes, canais) bate com os
      pedidos de teste e respeita `officialStartAt`.
- [ ] Criar/editar/excluir produto, categoria e adicional reflete no
      cardápio/PDV; custo é gravado em `product_costs` e **não** aparece em
      `products` nem na rede do cardápio público.
- [ ] Excluir categoria em uso: produtos ficam sem categoria conforme o
      combinado, sem quebrar o cardápio.
- [ ] Configurações: taxa, Pix, loja aberta/fechada, mensagens e
      `whatsappNumber` salvam e refletem; banners respeitam limite/tamanho.
- [ ] Entregadores: cadastrar/remover reflete na lista do PDV.
- [ ] CRM: segmentos (fiéis, inativos, aniversários, top gastos), busca,
      histórico/preferências do cliente e edição de cadastro funcionam.
- [ ] **Sync de clientes com mais de 500 clientes simulados** (base de teste
      gerada): sincronização conclui sem erro de lote, sem duplicar e sem
      apagar cadastro manual (aniversário/consentimento/observações).
- [ ] Exportar CSV de clientes abre no Excel com acentos e colunas certas;
      arquivo é tratado como dado pessoal (não vai para o repo).
- [ ] Campanha de WhatsApp: modelo com `[Nome]`, abre conversa individual,
      histórico local registra preparada/enviada/venda.
- [ ] Cupons na Gestão: criar, listar status (ativo/expirado/esgotado/
      desativado), desativar e abrir cardápio com `?coupon=` funcionam.
- [ ] Análises por período: faturamento, descontos, cancelamentos,
      pagamentos, cupons, brindes, ranking e entregadores batem com a base
      de teste.

## 9. Precificação

- [ ] Só o usuário autorizado entra; outra conta de equipe é recusada na
      tela **e** pelas regras (ver seção 10).
- [ ] Insumos/preparos/fichas/revendas/combos calculam custo e preço
      sugerido por canal; taxas + margem ≥ 100% são tratadas sem número
      absurdo.
- [ ] **Excluir insumo/preparo em uso** numa ficha: sistema avisa/bloqueia
      ou marca a referência quebrada — nunca custo zero silencioso.
- [ ] Salvar e reabrir mantém os dados; editar em dois aparelhos ao mesmo
      tempo não apaga trabalho sem aviso.
- [ ] Preço sugerido **não** publica sozinho no cardápio (publicação manual
      na Gestão, conferida).

## 10. Regras do Firestore por papel (emulador/console)

Testar `firestore.rules` no emulador e/ou simulador **antes** de publicar,
e repetir uma amostra depois de publicar. Papéis: visitante sem login,
cliente anônimo dono do pedido, outro cliente anônimo, equipe, usuário de
precificação, usuário comum recém-criado.

- [ ] Público lê `products`, `addons`, `settings/config`,
      `settings/categories`; **não** lê `product_costs`, `customers`,
      `coupons`, `cash_registers`, `settings/motoboys`, `pricing_data`.
- [ ] Produto público não contém `costPrice` (conferir documento e rede).
- [ ] Cliente anônimo cria pedido válido próprio; **não** cria pedido com
      `customerUid` de outro, status diferente de `pendente`, total negativo,
      desconto maior que o subtotal, total incoerente, itens vazios/acima do
      limite ou `source: whatsapp`.
- [ ] Cliente lê o próprio pedido e lista só os dele; **não** lê pedido de
      outro cliente nem lista todos.
- [ ] Cliente atualiza só os campos do cupom no próprio pedido pendente;
      **não** muda status, itens, endereço, pagamento nem pedido alheio;
      resgate falho não cria desconto.
- [ ] Cliente **não** escreve em produtos, configurações, clientes, cupons,
      caixa, custos nem precificação; não apaga pedido.
- [ ] Equipe opera pedidos, caixa, clientes, cupons, catálogo, custos e
      configurações (incluindo ler `settings/motoboys` no PDV).
- [ ] Equipe comum **não** acessa `pricing_data`; usuário de precificação
      (UID substituído nas regras) acessa e salva.
- [ ] Usuário comum recém-criado **não** ganha acesso de equipe (cadastro
      público desativado/contas auditadas) — se ganhar, parar e corrigir.
- [ ] Coleção/documento não previsto é negado (negação por padrão).
- [ ] Páginas oficiais inteiras funcionam com as regras novas (cardápio,
      PDV, Gestão, precificação, fallback) sem erro de permissão no console.
- [ ] Rollback das regras ensaiado: voltar às regras anteriores guardadas
      fora do repo funciona e está documentado.

## 11. Backup, restauração e virada oficial

- [ ] Exportação completa do Firestore gerada e guardada fora do repo
      público, com acesso restrito.
- [ ] **Restauração testada** em ambiente/projeto de teste: dados voltam e
      as páginas leem o restaurado.
- [ ] Dados de teste limpos/arquivados; `officialStartAt` marcado na virada
      com o caixa fechado, conforme o procedimento da Gestão.
- [ ] WhatsApp oficial e chave Pix reais definidos, preenchidos e testados
      com um pedido controlado de ponta a ponta.
- [ ] Plano de rollback das páginas (commit/cópia `*-anterior-*`) e das
      regras conhecido por quem estiver de plantão no lançamento.

## 12. Mobile e condições reais

- [ ] Cardápio completo num celular Android e num iPhone (ou emuladores
      fiéis): montar sacola, checkout, cupom, Pix e acompanhamento com uma
      mão, sem rolagem horizontal nem botão cortado.
- [ ] PDV e Gestão utilizáveis no celular (fila, despacho, caixa) e no
      computador da loja, incluindo impressão.
- [ ] Rede lenta/instável: telas avisam carregamento/erro em vez de travar
      ou duplicar pedido; voltar a rede sincroniza.
- [ ] Landing no celular: hero, CTAs e leitura confortáveis; imagens
      abaixo da dobra carregam preguiçosamente (`loading="lazy"`).
- [ ] Acessibilidade básica: foco visível, alvos de toque adequados,
      `alt` nas imagens, zoom liberado e `prefers-reduced-motion` respeitado.

## 13. Fase 2 — prontidão, horários automáticos, backup, auditoria e PWA

### Checklist de prontidão (Gestão)

- [ ] Com WhatsApp/Pix/horários/taxa/produtos faltando, o checklist aponta
      cada pendência e navega para a seção certa (loja/produtos/banners).
- [ ] Taxa de entrega R$ 0,00 definida conta como ok (entrega grátis);
      pedido mínimo e banners aparecem como atenção opcional, sem bloquear.
- [ ] Com tudo preenchido (dados de teste), todos os itens bloqueantes
      ficam ok. Nenhum número de WhatsApp/Pix de exemplo é sugerido pela UI.

### Horários automáticos + override

- [ ] Definir turnos de teste (incl. um que vira a madrugada, ex.:
      18:00–02:00) e conferir cardápio e PDV abertos dentro do turno,
      fechados fora, e abertos à 01:00 pelo turno que começou no dia
      anterior.
- [ ] Fechado, o cardápio mostra a próxima abertura correta ("hoje às…",
      "amanhã às…" ou dia da semana) no fuso America/Sao_Paulo, mesmo com
      o relógio do aparelho em outro fuso.
- [ ] Override "fechar agora até HH:MM" fecha na hora e, ao vencer, volta
      sozinho ao horário programado; override "abrir agora" idem.
- [ ] Desativar o horário automático volta ao abrir/fechar manual legado
      (`storeOpen`) sem travar cardápio/PDV.
- [ ] Deixar a página aberta na virada do turno: o status atualiza sem
      recarregar manualmente (ou no máximo na próxima interação registrada).

### Backup e restauração manual assistida

- [ ] Gerar backup pela Gestão: arquivo JSON com `app:'burguer-house'`,
      `version:2`, coleções esperadas, Timestamps legíveis (ISO) e
      **nenhuma** senha/token/chave de serviço; `pixKey`/`whatsappNumber`
      presentes.
- [ ] Guardar o arquivo fora do repositório público e confirmar que ele
      não aparece no `git status`.
- [ ] Restauração assistida em ambiente/projeto de teste: importar
      documentos selecionados, conferir nas páginas e registrar o
      resultado. Nunca restaurar por cima de produção sem essa conferência.

### Auditoria (`audit_logs`)

- [ ] Ação auditada da equipe (ex.: alterar configuração) grava registro
      com ação, autor (UID/e-mail), alvo e horário — sem telefone, endereço
      ou segredos em `details`.
- [ ] No emulador/simulador: visitante anônimo e cliente não leem nem
      criam `audit_logs`; equipe cria só com o próprio UID; ninguém edita
      nem apaga registro existente.

### PWA (cardápio e PDV)

- [ ] Android/Chrome: cardápio e PDV oferecem instalar; ícone e nome
      ("BH Cardápio"/"BH PDV") corretos na tela inicial; abre em tela
      cheia (standalone) na página oficial.
- [ ] iPhone/Safari: "Adicionar à Tela de Início" funciona nos dois.
- [ ] Modo avião após primeira visita: abrir o app mostra a tela offline
      amigável (não uma página quebrada nem cardápio desatualizado);
      voltar a rede e recarregar recupera o funcionamento normal.
- [ ] Pedidos, login e dados ao vivo continuam vindo da rede (nada de
      pedido/cache de Firestore): fazer pedido de teste com o app instalado.
- [ ] Atualização: publicar versão nova em ambiente de teste, fechar e
      reabrir o app e confirmar a versão nova; limpar dados do site força
      baixar tudo de novo sem apagar dados do Firestore.

### Publicação Fase 2

- [ ] Testes locais verdes: `node --test tests/shared.test.js` e
      `python3 tests/verificacao-estatica.py`.
- [ ] Ordem do README seguida: arquivos novos + páginas → migração de
      custo/UIDs → regras testadas e publicadas → WhatsApp/Pix reais →
      checklist de prontidão → pedido controlado de ponta a ponta.
- [ ] Rollback conhecido, incluindo o service worker (versão nova que
      limpa caches; apagar o arquivo não desinstala o SW dos aparelhos).

---

### Registro da rodada

| Data | Quem | Escopo testado | Resultado | Pendências geradas |
|---|---|---|---|---|
|  |  |  |  |  |
