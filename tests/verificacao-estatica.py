#!/usr/bin/env python3
"""Verificação estática do sistema Burguer House (sem dependências).

Confere invariantes de texto/estrutura nas páginas oficiais, nas regras do
Firestore e (se estiver ao lado) na landing do repositório burger-house.
Não executa as páginas, não acessa Firebase nem a rede.

Uso:
    python3 tests/verificacao-estatica.py [--root CAMINHO_DO_REPO_CARD_PIO]

Código de saída: 0 = tudo passou (avisos permitidos); 1 = alguma falha.
Enquanto páginas oficiais estiverem sendo editadas em paralelo, algumas
checagens podem falhar: o relatório diz exatamente quais.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

CARDAPIO = "burguer-house-cardapio-dados.html"
PDV = "burguer-house-pdv.html"
PDV_FALLBACK = "burguer-house-pdv-desktop.html"
GESTAO = "burguer-house-gestao-crm.html"
PRECIFICACAO = "burguer-house-precificacao-privada.html"
PAGINAS_EQUIPE = [PDV, PDV_FALLBACK, GESTAO, PRECIFICACAO]
PAGINAS_OFICIAIS = [CARDAPIO, PDV, GESTAO, PRECIFICACAO]
CTA_CARDAPIO = (
    "https://danymalaguttimika-afk.github.io/card-pio-/"
    "burguer-house-cardapio-dados.html"
)
# Número de exemplo clássico (DDD 11 + 99999-9999) e variantes com DDI.
NUMERO_EXEMPLO = re.compile(
    r"(?:55\s*)?\(?11\)?[\s.-]*9?9999[\s.-]*9999|5511999999999|11999999999"
)

resultados: list[tuple[str, str, str]] = []  # (status, checagem, detalhe)


def registrar(status: str, checagem: str, detalhe: str = "") -> None:
    resultados.append((status, checagem, detalhe))


def ok(checagem: str, detalhe: str = "") -> None:
    registrar("PASS", checagem, detalhe)


def falha(checagem: str, detalhe: str = "") -> None:
    registrar("FAIL", checagem, detalhe)


def aviso(checagem: str, detalhe: str = "") -> None:
    registrar("WARN", checagem, detalhe)


def ler(root: Path, nome: str) -> str | None:
    caminho = root / nome
    if not caminho.is_file():
        falha(f"arquivo existe: {nome}", "não encontrado")
        return None
    return caminho.read_text(encoding="utf-8", errors="ignore")


def contem(texto: str, padrao: str) -> bool:
    return re.search(padrao, texto, flags=re.IGNORECASE) is not None


def exigir(texto: str, padrao: str, checagem: str, detalhe: str = "") -> None:
    if contem(texto, padrao):
        ok(checagem)
    else:
        falha(checagem, detalhe or f"padrão não encontrado: {padrao}")


def proibir(texto: str, padrao: str, checagem: str, detalhe: str = "") -> None:
    if contem(texto, padrao):
        falha(checagem, detalhe or f"padrão proibido encontrado: {padrao}")
    else:
        ok(checagem)


class EstruturaHTML(HTMLParser):
    """Coleta tags de abertura/fechamento fora de script/style."""

    VOID = {
        "area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr",
    }

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.pilha: list[str] = []
        self.erros: list[str] = []
        self.imagens: list[dict[str, str | None]] = []

    def handle_starttag(self, tag, attrs):
        if tag == "img":
            self.imagens.append(dict(attrs))
        if tag not in self.VOID:
            self.pilha.append(tag)

    def handle_startendtag(self, tag, attrs):
        if tag == "img":
            self.imagens.append(dict(attrs))

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        if self.pilha and self.pilha[-1] == tag:
            self.pilha.pop()
        elif tag in self.pilha:
            # Fecha tags intermediárias esquecidas: registra como erro leve.
            while self.pilha and self.pilha[-1] != tag:
                self.erros.append(f"</{tag}> fechou com <{self.pilha.pop()}> aberto")
            if self.pilha:
                self.pilha.pop()
        else:
            self.erros.append(f"</{tag}> sem abertura correspondente")


def checar_estrutura(nome: str, texto: str) -> EstruturaHTML:
    parser = EstruturaHTML()
    try:
        parser.feed(texto)
        parser.close()
    except Exception as exc:  # HTML muito quebrado: reporta, não explode.
        falha(f"{nome}: estrutura HTML parseável", str(exc))
        return parser
    exigir(texto, r"<!doctype html", f"{nome}: tem <!doctype html>")
    exigir(texto, r"<html[^>]+lang=[\"']pt-BR[\"']", f"{nome}: <html lang=pt-BR>")
    exigir(texto, r"<meta[^>]+charset=", f"{nome}: meta charset")
    exigir(texto, r"<meta[^>]+name=[\"']viewport[\"']", f"{nome}: meta viewport")
    exigir(texto, r"<title>[^<]+</title>", f"{nome}: <title> não vazio")
    exigir(texto, r"</body>\s*</html>", f"{nome}: fecha </body></html>")
    abertos = [t for t in parser.pilha if t not in ("html", "body")]
    if abertos or parser.erros:
        aviso(
            f"{nome}: balanceamento de tags",
            f"abertas no fim: {abertos[:8]}; erros: {parser.erros[:4]}",
        )
    else:
        ok(f"{nome}: balanceamento de tags")
    return parser


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="raiz do repositório card-pio (padrão: pasta acima de tests/)",
    )
    args = ap.parse_args()
    root: Path = args.root

    textos: dict[str, str] = {}
    for nome in PAGINAS_OFICIAIS + [PDV_FALLBACK]:
        texto = ler(root, nome)
        if texto is not None:
            textos[nome] = texto
            checar_estrutura(nome, texto)

    # --- Páginas de equipe fora dos buscadores ---------------------------
    for nome in PAGINAS_EQUIPE:
        if nome in textos:
            exigir(
                textos[nome],
                r"<meta[^>]+name=[\"']robots[\"'][^>]+content=[\"'][^\"']*noindex",
                f"{nome}: noindex (página de equipe)",
            )

    # --- Cardápio do cliente ---------------------------------------------
    if CARDAPIO in textos:
        t = textos[CARDAPIO]
        proibir(t, r"user-scalable\s*=\s*no", "cardápio: sem user-scalable=no")
        proibir(t, r"maximum-scale\s*=\s*1(?:\.0)?\b",
                "cardápio: sem maximum-scale=1 (zoom liberado)")
        proibir(t, r"source\s*:\s*[\"']whatsapp[\"']",
                "cardápio: checkout sem source 'whatsapp'")
        exigir(t, r"source\s*:\s*[\"'](?:online|cardapio|site|web|app|delivery)[\"']",
               "cardápio: source do pedido online definido")
        exigir(t, r"whatsappNumber",
               "cardápio: usa settings/config.whatsappNumber")
        exigir(t, r"changeFor", "cardápio: grava changeFor (troco)")
        exigir(t, r"paymentStatus", "cardápio: grava paymentStatus")
        # Número de exemplo só é problema se for usado como número da loja
        # (constante/wa.me/whatsappNumber); como placeholder "Ex.: (11)
        # 99999-9999" do campo de telefone do cliente, é texto de ajuda.
        usos = [
            m for m in NUMERO_EXEMPLO.finditer(t)
            if "placeholder" not in t[max(0, m.start() - 80):m.start()]
            and "Ex.:" not in t[max(0, m.start() - 30):m.start()]
        ]
        if usos or contem(t, r"WHATSAPP_NUMBER\s*=\s*[\"']\d"):
            falha("cardápio: sem número de WhatsApp de exemplo",
                  "número padrão 11 99999-9999 usado como número da loja")
        else:
            ok("cardápio: sem número de WhatsApp de exemplo")
        if "costPrice" in t:
            aviso("cardápio: referência a costPrice",
                  "custo não deve trafegar para o cliente; conferir código morto/legado")
        else:
            ok("cardápio: sem referência a costPrice")

    # --- PDV --------------------------------------------------------------
    if PDV in textos:
        t = textos[PDV]
        exigir(t, r"paymentStatus", "PDV: usa paymentStatus (recebido x a receber)")
        exigir(t, r"deliveredAt", "PDV: grava deliveredAt (entregue)")
        exigir(t, r"runTransaction",
               "PDV: runTransaction (caixa/abertura sem duplicar)")
        exigir(t, r"source\s*:\s*[\"']manual[\"']",
               "PDV: pedido manual com source 'manual'")
        # Fluxo balcão/retirada: pago+retirado em um clique e telefone opcional
        exigir(t, r"Pago e retirado — concluir",
               "PDV: botão combinado pago+retirado na retirada pronta")
        exigir(t, r"Entregar e concluir",
               "PDV: botão entregar e concluir (retirada já paga)")
        exigir(t, r"markPaidAndPickedUp[\s\S]{0,400}runTransaction",
               "PDV: pago+retirado em uma transação")
        exigir(t, r"pedido_pago_retirado",
               "PDV: auditoria do evento pago+retirado")
        exigir(t, r"isConcluded",
               "PDV: selo/contagem de pedido concluído")
        exigir(t, r"phoneOptional\s*=\s*orderType===\'Retirada\'",
               "PDV: telefone opcional na retirada/balcão")
        exigir(t, r"Marcar só pago",
               "PDV: opção separada de marcar só pago")
        exigir(t, r"isOnlineOrder",
               "PDV: identifica pedido online do cardápio")
        exigir(t, r"!pickup\|\|isOnlineOrder\(order\)",
               "PDV: WhatsApp de pronto p/ retirada só p/ pedido online (balcão não avisa)")
        # Entrega finaliza no despacho (sem etapa "Marcar entregue")
        exigir(t, r"dispatched_delivered",
               "PDV: despacho de entrega grava histórico dispatched_delivered")
        exigir(t, r"finishOrder[\s\S]{0,600}deliveredAt:order\.deliveredAt\|\|now",
               "PDV: despacho de entrega grava deliveredAt/deliveredBy")
        exigir(t, r"Saiu para entrega",
               "PDV: entrega finalizada exibe Saiu para entrega")
        exigir(t, r"isDeliveryDone",
               "PDV: entrega legada finalizada sem deliveredAt conta como entregue")
        if "Marcar entregue" in t:
            falha("PDV: sem botão Marcar entregue", "entrega deve finalizar no despacho")
        else:
            ok("PDV: sem botão Marcar entregue (finaliza no despacho)")

    # --- Gestão/CRM --------------------------------------------------------
    if GESTAO in textos:
        t = textos[GESTAO]
        exigir(t, r"whatsappNumber",
               "Gestão: configura settings/config.whatsappNumber")
        exigir(t, r"product_costs",
               "Gestão: custo em product_costs (fora de products)")
        exigir(t, r"runTransaction|writeBatch",
               "Gestão: escrita em lote/transação (sync de clientes)")

    # --- Precificação ------------------------------------------------------
    if PRECIFICACAO in textos:
        exigir(textos[PRECIFICACAO], r"pricing_data",
               "precificação: usa pricing_data")

    # --- Regras do Firestore ----------------------------------------------
    rules = ler(root, "firestore.rules")
    if rules is not None:
        exigir(rules, r"rules_version\s*=\s*'2'", "firestore.rules: rules_version 2")
        exigir(rules, r"match\s+/\{document=\*\*\}[\s\S]*?allow\s+read,\s*write:\s*if\s+false",
               "firestore.rules: negação por padrão")
        exigir(rules, r"sign_in_provider\s*!=\s*'anonymous'",
               "firestore.rules: equipe = não-anônimo")
        exigir(rules, r"match\s+/product_costs/", "firestore.rules: product_costs")
        exigir(rules, r"match\s+/pricing_data/", "firestore.rules: pricing_data restrito")
        exigir(rules, r"match\s+/settings/motoboys",
               "firestore.rules: settings/motoboys definido")
        exigir(rules, r"customerUid\s*==\s*request\.auth\.uid",
               "firestore.rules: cliente só no próprio pedido")
        if "SUBSTITUIR_PELO_UID" in rules:
            aviso("firestore.rules: placeholder de UID da precificação",
                  "substituir pelo UID real antes de publicar as regras")
        else:
            ok("firestore.rules: UID da precificação preenchido")

    # --- Documentos de apoio ----------------------------------------------
    for nome in ("README.md", "CHECKLIST-HOMOLOGACAO.md", ".gitignore"):
        if (root / nome).is_file():
            ok(f"arquivo existe: {nome}")
        else:
            falha(f"arquivo existe: {nome}", "não encontrado")

    # --- Landing (repositório irmão burger-house, se presente) -------------
    landing_path = root.parent / "burger-house" / "burguer-house-landing-v2.html"
    if landing_path.is_file():
        landing = landing_path.read_text(encoding="utf-8", errors="ignore")
        parser = checar_estrutura("landing", landing)
        if CTA_CARDAPIO in landing:
            ok("landing: CTA para o cardápio oficial")
        else:
            falha("landing: CTA para o cardápio oficial", CTA_CARDAPIO)
        exigir(landing, r"<meta[^>]+name=[\"']description[\"']",
               "landing: meta description")
        exigir(landing, r"<meta[^>]+property=[\"']og:title[\"']",
               "landing: Open Graph (og:title)")
        exigir(landing, r"<meta[^>]+property=[\"']og:image[\"']",
               "landing: Open Graph (og:image)")
        if NUMERO_EXEMPLO.search(landing) or "wa.me" in landing:
            falha("landing: sem número de exemplo/WhatsApp inventado",
                  "WhatsApp oficial ainda não foi definido")
        else:
            ok("landing: sem número de exemplo/WhatsApp inventado")
        sem_alt = [i for i in parser.imagens if "alt" not in i]
        if sem_alt:
            falha("landing: toda imagem tem alt", f"{len(sem_alt)} sem alt")
        else:
            ok("landing: toda imagem tem alt")
        # Imagens abaixo da dobra (todas menos a primeira/hero) preguiçosas.
        abaixo = parser.imagens[2:] if len(parser.imagens) > 2 else []
        sem_lazy = [i for i in abaixo if i.get("loading") != "lazy"]
        if sem_lazy:
            falha("landing: imagens abaixo da dobra com loading=lazy",
                  f"{len(sem_lazy)} sem lazy")
        else:
            ok("landing: imagens abaixo da dobra com loading=lazy")
    else:
        aviso("landing: repositório burger-house ao lado",
              f"não encontrado em {landing_path}; checagens da landing puladas")

    # --- Fase 2: shared.js -------------------------------------------------
    shared = ler(root, "burguer-house-shared.js")
    if shared is not None:
        for funcao in (
            "parseTimeToMinutes", "saoPauloParts", "evaluateStoreHours",
            "readinessChecklist", "serializeBackup", "auditPayload",
            "friendlyError",
        ):
            exigir(shared, rf"\b{funcao}\b",
                   f"shared.js: exporta {funcao}")
        exigir(shared, r"window\.BHShared|global\.BHShared|BHShared\s*=",
               "shared.js: expõe BHShared no navegador")
        exigir(shared, r"module\.exports",
               "shared.js: module.exports para Node/testes")
        exigir(shared, r"America/Sao_Paulo",
               "shared.js: fuso America/Sao_Paulo")
    if (root / "tests" / "shared.test.js").is_file():
        ok("arquivo existe: tests/shared.test.js")
    else:
        falha("arquivo existe: tests/shared.test.js", "não encontrado")

    # --- Fase 2: PWA (manifests, ícones, service worker, offline) ----------
    manifest_ids, manifest_scopes = [], []
    for manifest_nome, pagina in (
        ("manifest-cardapio.webmanifest", CARDAPIO),
        ("manifest-pdv.webmanifest", PDV),
        ("manifest-gestao.webmanifest", GESTAO),
    ):
        caminho = root / manifest_nome
        if not caminho.is_file():
            falha(f"arquivo existe: {manifest_nome}", "não encontrado")
            continue
        try:
            manifest = json.loads(caminho.read_text(encoding="utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            falha(f"{manifest_nome}: JSON válido", str(exc))
            continue
        ok(f"{manifest_nome}: JSON válido")
        if manifest.get("display") == "standalone":
            ok(f"{manifest_nome}: display standalone")
        else:
            falha(f"{manifest_nome}: display standalone",
                  f"display={manifest.get('display')!r}")
        if pagina in str(manifest.get("start_url", "")):
            ok(f"{manifest_nome}: start_url para a página oficial")
        else:
            falha(f"{manifest_nome}: start_url para a página oficial",
                  f"start_url={manifest.get('start_url')!r}")
        # Identidade distinta por app: id e scope restritos à própria
        # página. Scope './' compartilhado fazia o Chrome tratar
        # cardápio/PDV/Gestão como o mesmo app instalado.
        esperado = f"./{pagina}"
        manifest_ids.append(manifest.get("id"))
        manifest_scopes.append(manifest.get("scope"))
        if manifest.get("id") == esperado:
            ok(f"{manifest_nome}: id próprio da página")
        else:
            falha(f"{manifest_nome}: id próprio da página",
                  f"id={manifest.get('id')!r}")
        if manifest.get("scope") == esperado:
            ok(f"{manifest_nome}: scope restrito à página")
        else:
            falha(f"{manifest_nome}: scope restrito à página",
                  f"scope={manifest.get('scope')!r}")
        if str(manifest.get("start_url", "")).startswith(
                str(manifest.get("scope", ""))):
            ok(f"{manifest_nome}: start_url dentro do scope")
        else:
            falha(f"{manifest_nome}: start_url dentro do scope",
                  f"start_url={manifest.get('start_url')!r} "
                  f"scope={manifest.get('scope')!r}")
        icones = manifest.get("icons") or []
        tamanhos = {str(i.get("sizes", "")) for i in icones}
        if "192x192" in tamanhos and "512x512" in tamanhos:
            ok(f"{manifest_nome}: ícones 192 e 512")
        else:
            falha(f"{manifest_nome}: ícones 192 e 512",
                  f"sizes={sorted(tamanhos)}")
        for icone in icones:
            src = str(icone.get("src", ""))
            if src and not src.startswith(("http://", "https://", "data:")):
                if (root / src).is_file():
                    ok(f"{manifest_nome}: ícone existe: {src}")
                else:
                    falha(f"{manifest_nome}: ícone existe: {src}",
                          "arquivo não encontrado")

    if len(set(manifest_ids)) == 3 and None not in manifest_ids:
        ok("manifests: ids distintos entre cardápio/PDV/Gestão")
    else:
        falha("manifests: ids distintos entre cardápio/PDV/Gestão",
              f"ids={manifest_ids!r}")
    if len(set(manifest_scopes)) == 3 and None not in manifest_scopes:
        ok("manifests: scopes distintos entre cardápio/PDV/Gestão")
    else:
        falha("manifests: scopes distintos entre cardápio/PDV/Gestão",
              f"scopes={manifest_scopes!r}")

    sw = ler(root, "service-worker.js")
    if sw is not None:
        exigir(sw, r"CACHE_VERSION|CACHE_NAME",
               "service-worker.js: cache versionado")
        exigir(sw, r"offline\.html",
               "service-worker.js: fallback offline.html")
        exigir(sw, r"method\s*!==\s*['\"]GET['\"]",
               "service-worker.js: só intercepta GET (POST passa direto)")
        exigir(sw, r"firestore\.googleapis\.com",
               "service-worker.js: nunca intercepta Firestore")
        exigir(sw, r"googleapis\.com",
               "service-worker.js: nunca intercepta googleapis")
        exigir(sw, r"wa\.me",
               "service-worker.js: nunca intercepta wa.me")
        exigir(sw, r"SKIP_WAITING",
               "service-worker.js: skipWaiting controlado por mensagem")
        exigir(sw, r"clients\.claim",
               "service-worker.js: clients.claim na ativação")
        exigir(sw, r"caches\.delete",
               "service-worker.js: limpa caches antigos")
        # HTML não pode entrar no cache: nada de cache.put/add de página.
        proibir(sw, r"cache\.(?:put|add|addAll)\([^)]*\.html['\"]\)",
                "service-worker.js: não cacheia páginas HTML",
                "HTML deve ser network-first com fallback offline.html")

    offline = ler(root, "offline.html")
    if offline is not None:
        exigir(offline, r"<html[^>]+lang=[\"']pt-BR[\"']",
               "offline.html: <html lang=pt-BR>")
        exigir(offline, r"<title>[^<]+</title>",
               "offline.html: <title> não vazio")

    # --- Fase 2: audit_logs nas regras --------------------------------------
    if rules is not None:
        exigir(rules, r"match\s+/audit_logs/",
               "firestore.rules: audit_logs definido")
        exigir(rules, r"actorUid\s*==\s*request\.auth\.uid",
               "firestore.rules: audit_logs só com o próprio UID")
        exigir(rules, r"match\s+/audit_logs/\{[^}]+\}[\s\S]*?allow\s+update,\s*delete:\s*if\s+false",
               "firestore.rules: audit_logs append-only (sem update/delete)")

    # --- Fase 2: presença nas páginas (integração dos outros escopos) -------
    for nome, rotulo in ((CARDAPIO, "cardápio"), (PDV, "PDV")):
        if nome in textos:
            exigir(textos[nome], r"BHShared",
                   f"{rotulo}: usa BHShared (shared.js)")
            exigir(textos[nome], r"evaluateStoreHours",
                   f"{rotulo}: horários via evaluateStoreHours")
            exigir(textos[nome], r"burguer-house-shared\.js",
                   f"{rotulo}: carrega burguer-house-shared.js")
            exigir(textos[nome], r"rel=[\"']manifest[\"']",
                   f"{rotulo}: link rel=manifest (PWA)")
            exigir(textos[nome], r"serviceWorker\.register",
                   f"{rotulo}: registra service-worker.js (PWA)")
    if GESTAO in textos:
        exigir(textos[GESTAO], r"readinessChecklist",
               "Gestão: checklist de prontidão (readinessChecklist)")
        exigir(textos[GESTAO], r"serializeBackup",
               "Gestão: backup via serializeBackup")
        exigir(textos[GESTAO], r"auditPayload|audit_logs",
               "Gestão: auditoria via auditPayload/audit_logs")
        exigir(textos[GESTAO], r"manifest-gestao\.webmanifest",
               "Gestão: manifest-gestao.webmanifest")
        exigir(textos[GESTAO], r"serviceWorker\.register",
               "Gestão: registra service-worker.js (PWA)")
    # Botão "Baixe o app" só no cardápio (tela do cliente); PDV/Gestão são
    # instaláveis pelo navegador, sem botão. Regressão PR #3: o bloco do
    # botão foi inserido dentro de template de impressão no PDV/CRM e o
    # </script> interno encerrava o script principal, quebrando a tela.
    if CARDAPIO in textos:
        exigir(textos[CARDAPIO], r"bh-install-btn",
               "cardápio: botão Baixe o app")
        exigir(textos[CARDAPIO], r"Baixe o app",
               "cardápio: texto do botão é Baixe o app")
        exigir(textos[CARDAPIO], r"beforeinstallprompt",
               "cardápio: captura beforeinstallprompt")
        exigir(textos[CARDAPIO], r"appinstalled",
               "cardápio: trata appinstalled")
        exigir(textos[CARDAPIO], r"display-mode: standalone",
               "cardápio: esconde botão se já instalado (standalone)")
        exigir(textos[CARDAPIO], r"Adicionar à Tela de Início",
               "cardápio: instrução de instalação iPhone")
        # Cliente no WhatsApp/webview não instala direto: o botão abre o
        # cardápio no Chrome via intent, já com ?instalar=1, onde o prompt
        # nativo fica a um toque (sem explicar três pontinhos).
        exigir(textos[CARDAPIO], r"intent://",
               "cardápio: botão abre Chrome via intent no Android/webview")
        exigir(textos[CARDAPIO], r"package=com\.android\.chrome",
               "cardápio: intent mira o Chrome Android")
        exigir(textos[CARDAPIO], r"S\.browser_fallback_url=",
               "cardápio: intent com fallback para URL normal")
        exigir(textos[CARDAPIO], r"searchParams\.set\('instalar','1'\)",
               "cardápio: destino do intent leva ?instalar=1")
        exigir(textos[CARDAPIO], r"get\('instalar'\)==='1'",
               "cardápio: trata parâmetro ?instalar=1 ao carregar")
        exigir(textos[CARDAPIO], r"bh-install-pulse",
               "cardápio: botão pulsante quando ?instalar=1")
        exigir(textos[CARDAPIO], r"WhatsApp\|Instagram",
               "cardápio: detecta webview WhatsApp/Instagram")
    for nome, rotulo in ((PDV, "PDV"), (GESTAO, "Gestão")):
        if nome in textos:
            proibir(textos[nome], r"bh-install-btn|Baixe o app",
                    f"{rotulo}: sem botão Baixe o app (só cardápio)")

    # --- Fase 2: documentação ------------------------------------------------
    for nome in ("README.md", "CHECKLIST-HOMOLOGACAO.md"):
        caminho = root / nome
        if caminho.is_file():
            texto = caminho.read_text(encoding="utf-8", errors="ignore")
            exigir(texto, r"[Ff]ase 2", f"{nome}: seção Fase 2")
            for termo, rotulo in (
                (r"prontidão", "checklist de prontidão"),
                (r"override", "override de horário"),
                (r"backup", "backup"),
                (r"audit", "auditoria"),
                (r"PWA", "PWA"),
            ):
                exigir(texto, termo, f"{nome}: Fase 2 menciona {rotulo}")

    # --- Relatório ----------------------------------------------------------
    largura = max(len(c) for _, c, _ in resultados)
    for status, checagem, detalhe in resultados:
        linha = f"[{status}] {checagem:<{largura}}"
        if detalhe and status != "PASS":
            linha += f"  -- {detalhe}"
        print(linha)
    falhas = sum(1 for s, _, _ in resultados if s == "FAIL")
    avisos = sum(1 for s, _, _ in resultados if s == "WARN")
    passes = sum(1 for s, _, _ in resultados if s == "PASS")
    print(f"\nResumo: {passes} PASS, {avisos} WARN, {falhas} FAIL "
          f"({len(resultados)} checagens)")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
