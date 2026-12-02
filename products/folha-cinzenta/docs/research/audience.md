# Pesquisa — Público e canais · Folha Cinzenta

> **Faixa:** audience · **Produto:** `folha-cinzenta` · **Agente:** market-researcher · **Data:** 2026-12-02 · **Profundidade:** standard · **Pesquisas feitas:** 24 WebSearch + 28 WebFetch (6 falharam: 403/404/503/bloqueio) + ~45 chamadas a APIs públicas (HN Algolia, Google Suggest pt-PT/en, Eurostat). Registo resumido em §4.

## 1. Perguntas e falsificadores

| Pressuposto (brief) | Pergunta | Falsificador | Resultado | Fontes |
|---|---|---|---|---|
| A1 | Existe uma dor recorrente, expressa por pessoas reais, em ler notícias de forma discreta no trabalho? | Falso se < 10 publicações datadas e independentes descreverem a dor (não só a preferência por texto simples) | **Enfraquecido / em aberto**: 16 citações datadas, mas só 4 tocam a discrição no trabalho (nenhuma é testemunho em 1.ª pessoa em pt-PT); as restantes exprimem preferência por páginas leves e sem anúncios. Zero sugestões de autocomplete para «ver notícias no trabalho» e «esconder separador» | [S10][S11][S12][S13][S14][S15][S16][S17][S18][S20][S21] |
| A4 | Há disposição para pagar (apoio opcional 2–3 €/mês) ou outra receita ligada ao público? | Falso se nenhum comparável cobrar e não houver gigs/vendas pagas para o trabalho | **Refutado com a evidência atual** (confiança baixa): comparáveis são gratuitos ou de nicho minúsculo (extensões com 35 a ~500 utilizadores); só 8% pagam por notícias em PT; não encontrei gigs pagos nem preços | [S1][S2][S19][S22][S23][S25] |
| A5 | O canal inicial orgânico (comunidades, HN, imprensa tech, boca-a-boca) é suficiente e permitido? | Falso se nenhum canal tiver alcance verificável e regras que permitam divulgação | **Em aberto**: existem canais permitidos (Show HN, r/portugal com exceção para criadores), mas alcance e regras do Reddit só verificados por espelho não oficial; um Show HN do concorrente mais próximo teve 1 ponto e 0 comentários | [S8][S9][S10][S24] |
| A7 | pt-PT como idioma principal alcança público suficiente? | Falso se o universo pt-PT de leitores de notícias online em idade ativa < 500k | **Confirmado quanto ao universo** (80,5% dos internautas leem notícias online), **com ressalva**: a intenção «disfarce» tem as sugestões de pesquisa em variante brasileira («fingir que trabalha», «trabalhando») | [S4][S6][S23] |
| A10 | O fundador não tem audiência própria a aproveitar | — | **Confirmado**: os campos «Ativos que já tens» e «Nome ou marca pública» de `FOUNDER.md` estão vazios; sem contas sociais declaradas | `FOUNDER.md` |

## 2. Resumo da faixa

- **Quem:** o público primário (empregados de escritório com ecrã próprio) é grande: 1.129,4 mil pessoas em teletrabalho no 4.º trimestre de 2025 (21,2% dos empregados) [FACTO] [S5] e 80,5% dos internautas portugueses leem notícias online (85,7% entre os 25–54 anos; média UE 70,8%) [FACTO] [S4].
- **A dor é de preferência, não de urgência.** O que as pessoas dizem espontaneamente é «sites de notícias com anúncios e vídeo automático são insuportáveis» (HN 2017, 2022, 2023) [FACTO] [S10][S11][S12]; a necessidade de **discrição** só aparece em artigos de imprensa portuguesa sobre ver o Mundial às escondidas (2022) e «task masking» (2025) e em produtos de nicho (REXL, SneakRead) [FACTO] [S14][S15][S17][S18]. Não encontrei nenhum pedido em 1.ª pessoa, em português, por um leitor de notícias discreto.
- **Alternativas já usadas:** páginas «lite» (lite.cnn.com, text.npr.org, CBC/NBC lite), leitores RSS, modo de leitura, atalhos de «esconder janela» e extensões «botão de pânico» [FACTO] [S10][S11][S12][S16][S20]. O objetor mais forte nos comentários: «porque não ter fontes escolhidas num leitor RSS?» [FACTO] [S12].
- **Concorrência direta ao ângulo «disfarce»:** SneakRead (gratuito, MIT, ~15 aparências de aplicações de trabalho, tecla Esc → folha de orçamento, interface em português) [FACTO] [S18]; o seu Show HN (2026-07-07) teve 1 ponto, 0 comentários [FACTO] [S19]. Looking Busy, Fake Work Tab e REXL são brinquedos de baixa tração [FACTO] [S20][S21][S22].
- **Disposição para pagar:** sem evidência de pagamento. Só 8% pagam por notícias online em PT (−2 p.p.) [FACTO] [S1]; os comparáveis diretos são gratuitos; as extensões do tipo têm 35 a ~500 utilizadores [FACTO] [S22][S23].
- **Canais (orçamento de anúncios = 0 €):** Reddit PT, Show HN/Lobsters, imprensa tech PT e partilha entre colegas (WhatsApp/Teams) são os plausíveis; nenhum tem conversão provada. O SEO de topo de funil (notícias, resultados) é dominado por grandes marcas; o SEO do conceito não tem procura medida [ESTIMATIVA] [S25][S26][S27].
- **Canal mais sensível:** todas as ações públicas (Reddit, HN, e-mails a jornalistas, redes sociais) são em nome do fundador e passam por tarefa humana; sem audiência própria, o arranque é a frio.

## 3. Constatações

### 3C. Público e canais

**Segmentos** (≤ 3)

| # | Segmento | Contexto e gatilho | Solução atual | Quem paga |
|---|---|---|---|---|
| S-A | **Empregados de escritório em open space / híbridos** (25–54 anos, PT) | Gatilho: ecrã visível para colegas atrás; vontade de ver notícias, resultado do jogo, bolsa e tempo durante pausas. Almoços longos de 1–2 h e conversa sobre as notícias do dia são hábito declarado em PT [C] [S16]. Universo base: ~1,9 M (estimativa da faixa de mercado, ver `market.md`) | Sites normais, telemóvel, separador escondido (Win+M / Cmd+M), extensões «botão de pânico» [S14][S20] | Ninguém diretamente (publicidade/afiliados) |
| S-B | **Teletrabalhadores em partilha de ecrã/videochamadas** (1,13 M em PT) | Gatilho: partilha de ecrã, monitorização crescente (um terço das empresas do Reino Unido usa «bossware», 2025) [S29]; a necessidade de «parecer ocupado» é reconhecida na imprensa PT («task masking», 2025) [S15] | Segundo ecrã, janelas escondidas, tab escondido | Ninguém diretamente; o público dispara mais *risco* de reputação (ver `risks.md`) |
| S-C | **Entusiastas de texto simples / minimalismo / baixa largura de banda e acessibilidade** | Gatilho: aversão a anúncios, vídeo automático, JavaScript pesado; comunidade HN 2017/2022/2023 (259, 87 e 197 pontos) [S10][S11][S12][S13] | lite.cnn.com, text.npr.org, RSS, modo de leitura | Pagam pouco, mas são **os evangelizadores** (partilham, fazem forks) |

**Funil indicativo** (para o SOM da faixa de mercado; todas as taxas são PRESSUPOSTO, sem fonte)

| Cenário | Universo S-A+S-B | Adoção regular (12 m) | Utilizadores regulares | Pagantes (apoio 2,5 €/mês, IVA incl.) | Receita bruta anual |
|---|---|---|---|---|---|
| Baixo | 1,1 M (só teletrabalho, [S5]) | 0,2% | 1,1 M × 0,2% = **2.200** | 0,5% → 11 | 11 × 2,5 × 12 = **330 €** |
| Base | 1,9 M (ver `market.md`) | 0,8% | 1,9 M × 0,8% = **15.200** | 1% → 152 | 152 × 2,5 × 12 = **4.560 €** |
| Alto | 2,4 M (PRESSUPOSTO: 45% dos empregados) | 2% | 2,4 M × 2% = **48.000** | 2% → 960 | 960 × 2,5 × 12 = **28.800 €** |

Referência de contraste: 8% pagam por notícias online em PT [S1]; o produto é um agregador gratuito de ligações, pelo que ≤ 2% é mais plausível. Não estimei receita de anúncios (sem CPM de fonte; ver `market.md`/`competitors.md`).

**Dor e frequência** (16 publicações datadas; **sem nomes de utilizador**; citações ≤ 25 palavras; frequência = frequência do *consumo*, não de um problema agudo)

| Citação | Frequência | Gravidade (tempo/€) | Solução alternativa usada | Fonte |
|---|---|---|---|---|
| «whenever I run into an html4 days webpage, I feel all relaxed. I know there's gonna be zero shitty tricks to monetize anything.» (HN, 2017-12-24) | diária | baixa (conforto) | páginas sem anúncios | [S10] |
| «It is built around showing you information, instead of information being an excuse to show you ads.» (HN, 2017-12-24, sobre o Drudge Report) | diária | baixa | Drudge Report | [S10] |
| «A lot of times I just want to read the headlines from top news sites.» (HN, 2017-12-24) | diária | baixa; escreveu o próprio leitor RSS em PHP | RSS caseiro | [S10] |
| «"Lite" versions of news sites are a smart compromise between two competing forces» (HN, 2017-12-24) | semanal | baixa | versões lite | [S10] |
| «Most news sites are an utter nightmare these days with ads & autoplay videos.» (HN, 2022-02-24) | diária | baixa a média (tempo/atenção) | modo de leitura do Safari | [S11] |
| «So many "lite" sites have gone full JavaScript bloat and are lite only in name.» (HN, 2022-02-24) | semanal | baixa | procurar outro «lite» | [S11] |
| «I also use RSS for many things but I don't want that model for general news items.» (HN, 2023-03-26) | diária | baixa | páginas-instantâneo | [S12] |
| «why not curate quality news sources and access them via an rss news reader like NetNewsWire?» (HN, 2023-03-26) — **contra-prova**: a alternativa existe | diária | n/a | RSS (NetNewsWire) | [S12] |
| «I actually find it superior to the "full" version.» (HN, 2023-03-26, sobre a versão texto da NPR imposta a IPs da UE) | semanal | baixa | text.npr.org | [S12] |
| «Cut the fluff.» (designer citado pela Poynter, 2017-09-27) | n/a | baixa | texto sem imagens/anúncios | [S13] |
| «There was no good way to browse Reddit in our favorite spreadsheet platform.» (Product Hunt, REXL, 2023-07-29; 111 votos) | diária | baixa; fez uma app no Excel | REXL | [S21] |
| «Será que há forma de os veres discretamente para não arranjares problemas com o teu chefe?» (RFM, 2022-11-22, Mundial no trabalho) | pontual (eventos) | média: risco com o chefe | atalho Win+M / Cmd+M | [S14] |
| «Assistir ao Mundial no computador do trabalho é arriscado» (RFM, 2022-11-22) | pontual | média | idem | [S14] |
| «De certeza que conheces alguém especialista em task masking, a arte de se fingir que trabalha» (RFM, 2025-03-19) | diária | baixa; tema viral (TikTok) | gestos/«tarefas imaginárias» | [S15] |
| «Read the web. Look busy.» (SneakRead, slogan, 2026-07) | diária | baixa | SneakRead | [S18] |
| «Partilhar memes ou vídeos durante o dia, via WhatsApp ou Teams» listado como comportamento comum em PT (RFM, 2026-03-13; sem inquérito) | diária | baixa | WhatsApp/Teams | [S16] |

*Leitura:* a frequência de consumo é diária, a **gravidade é baixa** (conforto/risco social, não perda em € nem em horas). Falta o que a rubrica pede para pontuar alto: testemunhos em 1.ª pessoa de pessoas que já paguem ou construam gambiarras elaboradas (apenas REXL e SneakRead, ambos projetos de hobby gratuitos).

**Disposição para pagar:**
- **Notícias:** 8% pagam por notícias online em PT em 2026 (10% em 2025), uma das taxas mais baixas dos 48 mercados [FACTO] [S1][S2][S3].
- **Comparáveis diretos:** SneakRead gratuito e de código aberto (MIT) [S18]; lite.cnn.com e text.npr.org gratuitos [S11]; REXL, Looking Busy e Fake Work Tab sem preço de venda encontrado [S20][S21][S22]. Extensões «botão de pânico»: Tab Hider = 35 utilizadores, 0 avaliações (atualizada a 2025-08-28) [S23]; Look Busy ≈ 500 utilizadores [S22] — a dimensão real de procura paga por estes gadgets é de centenas, não de milhares.
- **Gigs/marketplaces:** a pesquisa por gigs Fiverr/Upwork para «ecrã falso/disfarce» devolveu apenas gigs de folhas Excel e jogos escondidos em folhas de cálculo (PT-BR); sem preços nem encomendas [S30]. Não encontrei Gumroad/Etsy pagos para o trabalho.
- **Conclusão:** evidência de classe A nula. Nota provisória de WTP baixa (ver §5).

**Canais** (6 pontuados; custo cash = 0 € por orçamento de anúncios 0 €; «tempo» = tempo do fundador)

| Canal | Alcance | Custo estimado por visita (€) | Prazo até 1.º resultado | Automatizável por agentes? | Risco de política | Evidência |
|---|---|---|---|---|---|---|
| **Reddit PT** (r/portugal e subs temáticos) | r/portugal: «mais de 70 mil» utilizadores (artigo sem data) [D]; alcance publicitário do Reddit em PT 3,50 M (fim 2025; o relatório avisa que o salto de +223% pode não ser representativo) [S6]; estimativa D: 3,2–4,0 M | 0 € (tempo) | 1–3 dias após o post | **Não**: conta e post em nome do fundador (tarefa humana); agente prepara texto | **Alto**: regra de spam; exceção para «criadores e pequenos empreendedores» em dias reservados; conta com histórico; sanção sem recurso (espelho não oficial) | [S6][S7][S8][S9] |
| **Show HN / Lobsters / Product Hunt** (camada `en`) | HN tem apetência histórica pelo tema (259/87/197 pontos em threads de sites só texto) mas o concorrente mais próximo teve 1 ponto/0 comentários; REXL teve 111 votos no PH | 0 € (tempo) | 1 dia | **Não** (conta e publicação do fundador) | **Médio**: Show HN exige que se possa experimentar sem registo e proíbe pedir votos; conteúdo pt-PT é fraco para audiência anglófona | [S10][S11][S12][S19][S21][S24] |
| **Imprensa tech PT** (Pplware, Tugatech, Shifter, Zwame) | Cobrem «botão de pânico» e truques de produtividade; tráfego não verificado (Similarweb mostra 87.398 visitas/mês para Pplware, valor duvidoso: o mesmo número aparece para o Tugatech) [D] | 0 € (tempo) | 1–4 semanas | **Parcial**: agente redige o pitch; o envio é do fundador | **Baixo** (e-mail editorial); depende de haver notícia | [S20][S26][S28] |
| **Boca-a-boca / WhatsApp / Teams** (loop de produto) | 80,5% dos internautas leem notícias online [S4]; partilha de memes por WhatsApp/Teams é comportamento comum em PT (sem inquérito) [S16] | 0 € | semanas (efeito de rede por colegas) | **Sim**: construído no produto (URL curta, sem registo, botão «partilhar») | **Baixo** | só inferência (classe D); sem medição |
| **SEO** (notícias, resultados, tempo, «agregador») | Procura enorme nos termos genéricos, mas dominada por RTP, Observador, Euronews, SAPO, Flashscore, Soccerway (§SEO) | 0 € cash; ≥ 3–6 meses | meses | **Sim** (páginas, metadados) | Baixo | [S25][S26][S27] |
| **TikTok/Instagram Reels/LinkedIn** | TikTok PT 4,11 M (18+, +15%); LinkedIn 6,10 M membros (+10,9%); X 1,74 M (−11,4%) [S6]; «task masking» foi tendência viral [S15] | 0 € (tempo de criação) | 2–6 semanas | **Parcial** (vídeos de ecrã gravados; conta e publicação do fundador) | Médio (algoritmo; conteúdo sobre «enganar o chefe») | [S6][S15] |

Excluídos: publicidade paga (orçamento 0 €); X (a descer −11,4%); extensão do Chrome como canal (35–500 utilizadores nos comparáveis, a revisão de loja é um passo adicional).

**Top 3 de canais** (ordem de valor esperado):
1. **Boca-a-boca embutido no produto** — não depende de contas nem de terceiros e é automatizável; é a única via com ciclo viral potencial (colega mostra ao colega). Sem medição prévia.
2. **Reddit PT** — maior comunidade portuguesa generalista acessível, regras permitem divulgação num dia dedicado; risco de moderação.
3. **Show HN + imprensa tech PT** (agrupados: um só lançamento «técnico») — baixo custo, cobertura de nicho; o concorrente mais próximo falhou no HN, por isso esperar resultado modesto.

**SEO** — consultas inspecionadas (top-10 por pesquisa web de 2026-12-02; amostra limitada pelo motor, sem ferramenta de SERP):

| Consulta | Quem ocupa | Dificuldade proxy | Critério |
|---|---|---|---|
| «agregador de notícias Portugal» | Pplware (artigo antigo sobre o Niiiws), GitHub OpenNews (prova de conceito), App Store (Notícias Agora), Muck Rack, tek.sapo | **Baixa** | ≥ 3 dos 10 são páginas pequenas/antigas/repositórios |
| «notícias portugal hoje última hora» | Euronews, SAPO 24, Observador (liveblogs) | **Alta** | dominada por marcas de média |
| «resultados futebol hoje portugal ao vivo» | RTP, Flashscore, Soccerway | **Alta** | produtos especializados com tempo real |
| «site para fingir que trabalha tela excel falso» | cursos de Excel, itch.io, ferramentas PT-BR | **Baixa** (mas sem procura PT) | ninguém serve a intenção |
| «ler notícias no trabalho sem o chefe ver» | artigos RFM/Pplware sobre WhatsApp e Mundial | **Baixa** (sem procura) | intenção sem produto |

Procura (Google Suggest, pt-PT/gl=PT e en, 2026-12-02): «notícias portugal» → 8 sugestões (última hora, hoje, direto…); «agregador de notícias» → 8 (inclui «agregador de noticias portugal»); «ler notícias» → 8 (sem paywall, grátis); «ver notícias no trabalho» → **0**; «esconder separador» → **0**; «notícias sem imagens» → 1 (eco da própria frase); «fingir que trabalha» → 8 (variante brasileira: «trabalhando», «sites para fingir que trabalha», «tela para fingir que trabalha»); EN: «text only news» → 8 (marcas), «look busy at work» → 8, «read news at work» → 3 [FACTO] [S25]. `allintitle:` não obtido (sem acesso ao Google): dificuldade é **proxy**. Conclusão: o termo «agregador de notícias» é o único com procura e SERP fraca; o ângulo «disfarce» não é capturável por SEO.

**Teste de 30 dias por canal (top 3)** — todos os limiares são PRESSUPOSTO a calibrar na fase de GTM; analítica sem cookies (sem banner de consentimento é também um argumento de discrição).

| Canal | Ação | Métrica | Limiar de sucesso | Limiar de paragem |
|---|---|---|---|---|
| Boca-a-boca embutido | Dias 1–30: página sem registo, URL curta, botão «partilhar com um colega» (sem imagens), atalho para «esconder»; 10 pessoas convidadas pelo fundador (tarefa humana) | visitas diretas/WhatsApp, taxa de regresso ao 7.º dia | ≥ 25% regressam ao 7.º dia; ≥ 30% das visitas via ligação direta/mensagens | < 10% regresso → o produto não é hábito (reavaliar A1) |
| Reddit PT | Semana 2: 1 publicação no dia de autopromoção permitido (verificar regras na barra lateral viva), texto honesto «mostro-vos o que fiz», sem pedir votos; resposta a comentários no mesmo dia | visitantes únicos em 48 h; comentários qualitativos | ≥ 500 visitantes únicos e ≥ 10 comentários; ≥ 20% regressam em 7 dias | post removido ou aviso → não repetir |
| Show HN + imprensa tech | Semana 3: Show HN (camada `en`, sem registo) + 3 e-mails a Pplware, Tugatech, Shifter (envio pelo fundador) | pontos/comentários; menções; visitas | ≥ 15 pontos ou ≥ 1 menção em órgão PT | 0–2 pontos e 0 menções → sem tração de lançamento |

### Lacunas desta faixa que podem mudar o veredicto
- Sem retenção medida: nenhum dado empírico de regresso diário a páginas «lite» ou ao concorrente; só se obtém com o teste acima.
- Sem testemunhos em 1.ª pessoa, em pt-PT, sobre a dor de discrição (Reddit r/portugal bloqueado).

## 4. Lacunas e limitações

- **Reddit bloqueado** (`reddit.com` não acessível por WebFetch; `.json` 403): sem contagem oficial de membros de r/portugal, sem publicações a minerar, regras apenas por **espelho não oficial** (`lr.in.psf.lt`, 503 numa segunda tentativa); contagem «70 mil» vem de um artigo de imprensa sem data. Fecha-se com leitura manual da barra lateral por parte do fundador ou acesso autenticado.
- **Pain posts em português**: nenhum encontrado nas pesquisas (`ver notícias no trabalho`, `esconder do chefe`, `site discreto`); o corpus de 16 citações é maioritariamente em inglês (HN) e os 4 sobre discrição são de imprensa ou páginas de produto, não de utilizadores. Mínimo de 15 atingido em número, não em qualidade; confiança de A1 baixa.
- **Dimensões de comunidades portuguesas não verificadas**: grupos de Facebook, canais de Telegram/Discord e fóruns (Zwame, Pplware) não dimensionados (Facebook/Discord sem acesso; Zwame não consultado).
- **Tráfego da imprensa tech PT**: Similarweb (Pplware 87.398 visitas em maio 2026) com valor idêntico para o Tugatech → classe D, não usar para decisões; Netscope/Marktest sem dados abertos.
- **Teletrabalho INE (21,2%, 1.129,4 mil)**: obtido via resultados de pesquisa agregados de imprensa (o fetch da página do `economiafinancas.com` deu 403); verificar no portal do INE na execução. Não há quebra por tipo de profissão; o universo de ~1,9 M vem de `market.md`.
- **Dispositivos (telemóvel vs. computador) em PT**: a página pública do Reuters Digital News Report 2025/2026 Portugal não os mostra; o PDF (zenodo 36 MB) não foi analisado. Isto limita a decisão «mobile first» (a decisão do fundador exige ambos).
- **Fast Company «ghostworking»** (2025, «a maioria dos empregados diz fingir que trabalha regularmente») só conhecido pelo título (403); **não usado** como prova. Dados de cyberloafing são antigos (2012, 2019) e americanos: classe D.
- **`allintitle:` e SERP completo**: 5 consultas verificadas por pesquisa web, sem SERP real do Google; dificuldade é proxy.
- **Disposição para pagar**: sem Fiverr/Upwork/Gumroad acessível; a ausência de gigs pagos é «não encontrado», não «não existe».

## 5. Contributo para o scorecard (provisório)

| Critério | Nota proposta (1–5) | Confiança (alta / média / baixa) | Evidência-chave |
|---|---|---|---|
| Problema: dor e frequência | **2** | baixa | Frequência diária de consumo mas gravidade baixa; 16 citações datadas, só 4 sobre discrição, nenhuma em 1.ª pessoa em pt-PT; nenhuma gambiarra elaborada ou paga [S10][S11][S12][S14][S15][S18][S21] |
| Distribuição | **3** | baixa | 3 canais com evidência parcial (Reddit com exceção para criadores; Show HN permitido; imprensa tech que já cobre «botão de pânico»); sem canal de captura de procura para o ângulo; SEO de topo de funil dominado por marcas; concorrente próximo falhou no HN [S8][S19][S24][S26][S27] |
| Disposição para pagar (input) | **2** | baixa | Sem evidência de classe A; 8% pagam por notícias; comparáveis gratuitos ou com 35–500 utilizadores [S1][S22][S23] |
| Procura (input) | **2** | média | 0 sugestões PT para «ver notícias no trabalho» / «esconder separador»; 1 para «notícias sem imagens»; procura PT-BR para «fingir que trabalha»; universo grande mas procura explícita pelo conceito inexistente [S25] |
| Tempo até 1.ª receita (input) | **2** | baixa | Sem audiência própria (A10), SEO demorado (3–6 meses), sem pagamento observado; receita depende de tráfego primeiro [S6][S25] |
| Ajuste ao fundador (input) | **2** | média | `FOUNDER.md` sem ativos, audiência ou marca pública; todos os canais são a frio e dependem de ações humanas |

## 6. Fontes

| ID | Fonte | Acedido em | Classe (A/B/C/D) | Suporta |
|---|---|---|---|---|
| S1 | [Digital News Report 2026 — Portugal (Reuters Institute)](https://reutersinstitute.politics.ox.ac.uk/digital-news-report/2026/portugal) | 2026-12-02 | C | 8% pagam por notícias; 37% evitam; confiança 51%; internet 88%; TV 7 em 10 |
| S2 | [51% dos portugueses confia nas notícias (ECO/Lusa, 2026-06-16)](https://eco.sapo.pt/2026/06/16/51-dos-portugueses-confia-nas-noticias/) | 2026-12-02 | C | Mesmos dados + marcas, IA 24% de confiança, redes sociais como porta de entrada |
| S3 | [Digital News Report 2025 — Portugal (Reuters Institute)](https://reutersinstitute.politics.ox.ac.uk/digital-news-report/2025/portugal) | 2026-12-02 | C | 10% pagam em 2025; 31% partilham notícias por redes/mensagens/e-mail |
| S4 | [Eurostat, isoc_ci_ac_i, I_IUNW1 (API, atualizado 2026-04-17)](https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/isoc_ci_ac_i?format=JSON&geo=PT&geo=EU27_2020&indic_is=I_IUNW1&unit=PC_IND_IU3&ind_type=IND_TOTAL&ind_type=Y25_54) | 2026-12-02 | B | PT 80,48% (2025), 25–54: 85,66%, 16–24: 79,26%, 55–74: 70,95%; UE 70,81% |
| S5 | Teletrabalho INE 4.º trim. 2025 (21,2%; 1.129,4 mil) e emprego 2025 (5.275,3 mil), via resultados de pesquisa (INE/imprensa; ver Lacunas) — pesquisa «Portugal teletrabalho INE 2025» | 2026-12-02 | B | Universo S-B |
| S6 | [Digital 2026: Portugal (DataReportal)](https://datareportal.com/reports/digital-2026-portugal) | 2026-12-02 | B | Internet 9,26 M; redes: YouTube 7,59 M, Facebook 6,30 M, Instagram 6,35 M, TikTok 4,11 M, LinkedIn 6,10 M, Reddit 3,50 M, X 1,74 M |
| S7 | [Portugal Reddit Users (Affect Group, 2025-09-22)](https://affectgroup.com/blog/portugal-reddit-users-size-reach-and-demographics/) | 2026-12-02 | D | Reddit PT 3,2–4,0 M (estimativa) |
| S8 | [r/portugal wiki «rules» (espelho não oficial)](https://lr.in.psf.lt/r/portugal/wiki/rules) | 2026-12-02 | D | Regra de spam com exceção para criadores; dias reservados; conta com histórico (via resumo de pesquisa; o fetch direto devolveu 503) |
| S9 | [Notícias ao Minuto — Reddit promoveu debates (r/portugal > 70 mil utilizadores, sem data)](https://www.noticiasaominuto.com/politica/1258681/reddit-promoveu-debates-com-candidatos-portugueses) | 2026-12-02 | D | Dimensão de r/portugal |
| S10 | [HN: Text-only news sites are slowly making a comeback (item 15997349, 2017-12-24; 259 pts / 104 coms)](https://news.ycombinator.com/item?id=15997349) | 2026-12-02 | B | Citações de preferência por sites sem anúncios |
| S11 | [HN: Tell HN: News sites may have a "lite" version (item 30454852, 2022-02-24; 87 pts)](https://news.ycombinator.com/item?id=30454852) | 2026-12-02 | B | «lite» a ficar pesado; modo de leitura |
| S12 | [HN: Text only news websites (2022) (item 35313232, 2023-03-26; 197 pts / 125 coms)](https://news.ycombinator.com/item?id=35313232) | 2026-12-02 | B | RSS como alternativa; NPR texto imposto na UE |
| S13 | [Poynter: Text-only news sites are slowly making a comeback (2017-09-27)](https://www.poynter.org/tech-tools/2017/text-only-news-sites-are-slowly-making-a-comeback-heres-why/) | 2026-12-02 | C | Motivos: largura de banda, acessibilidade, simplicidade |
| S14 | [RFM: Como ver o Mundial no trabalho sem seres apanhado pelo chefe (2022-11-22)](https://rfm.pt/atualidade/amp/14197/como-ver-o-mundial-no-trabalho-sem-seres-apanhado-pelo-chefe) | 2026-12-02 | C | Desporto no trabalho às escondidas em PT |
| S15 | [RFM: task masking, a arte de fingir que trabalhas (2025-03-19)](https://rfm.pt/atualidade/20009/e-a-nova-tendencia-no-trabalho-task-masking-a-arte-de-fingir-que-trabalha) | 2026-12-02 | C | Tendência viral; sem dados de inquérito |
| S16 | [RFM: As 10 coisas que os portugueses fazem no trabalho (2026-03-13)](https://rfm.pt/atualidade/amp/22538/quais-sao-as-10-coisas-que-os-portugueses-fazem-no-trabalho-e-admitem-que-fazem) | 2026-12-02 | D | Hábitos de pausa (citado como S16; sem inquérito) |
| S17 | [Slack/Qualtrics via CNBC: tempo em «trabalho performativo» (2023-08-13)](https://www.cnbc.com/2023/08/14/employees-in-asia-are-spending-the-most-time-looking-busy-at-work.html) | 2026-12-02 | C | 32% do tempo (média global); França 31%, RU 30%, Alemanha 29%; sem Portugal |
| S18 | [SneakRead — «Read the web. Look busy.»](https://sneakread.com/) | 2026-12-02 | B | ~15 aparências, tecla Esc, gratuito (MIT), 10 línguas incl. português |
| S19 | [Show HN: Disguise any article as VS Code, Excel or Slack (HN, 2026-07-07; 1 ponto, 0 comentários)](https://news.ycombinator.com/item?id=48815220) | 2026-12-02 | B | Tração do concorrente mais próximo |
| S20 | [Pplware: Extensão Chrome – PanicButton (sem data visível)](https://pplware.sapo.pt/google/extensao-chrome-panicbutton/) | 2026-12-02 | D | Imprensa tech PT já cobre «botão de pânico»; alternativas na Chrome Web Store/Firefox |
| S21 | [Product Hunt: REXL, Reddit for Excel (2023-07-29; 111 votos)](https://www.producthunt.com/products/rexl-reddit-for-excel/launches) | 2026-12-02 | B | Citação, tração e motivo «discreto» |
| S22 | [Chrome Web Store: Look Busy (~500 utilizadores, v1.0.3 2024-05-27) e Product Hunt: Looking Busy](https://www.producthunt.com/p/looking-busy) | 2026-12-02 | A | Dimensão de gadgets «parecer ocupado» (via resultados de pesquisa) |
| S23 | [Chrome Web Store: Tab Hider – Ocultar Abas (35 utilizadores, 2025-08-28)](https://chromewebstore.google.com/detail/tab-hider-ocultar-abas/momakjmjgaemplaiemdekbdpgdambekb) | 2026-12-02 | A | Procura paga/gratuita de ocultar separadores é minúscula |
| S24 | [Hacker News: Show HN Guidelines](https://news.ycombinator.com/showhn.html) | 2026-12-02 | A | Regras de publicação |
| S25 | Google Suggest pt-PT (gl=PT) e en, 12 consultas PT e 5 EN, 2026-12-02 (`suggestqueries.google.com`) | 2026-12-02 | B | Procura explícita nula para «ver notícias no trabalho», «esconder separador» |
| S26 | Pesquisas web: «agregador de notícias Portugal» (Niiiws PT em Pplware, OpenNews no GitHub, Notícias Agora na App Store) e «notícias portugal hoje última hora» (Euronews, SAPO, Observador) | 2026-12-02 | B | Concorrência de SERP e agregadores PT existentes |
| S27 | Pesquisa web: «resultados futebol hoje portugal ao vivo» (RTP, Flashscore, Soccerway) | 2026-12-02 | B | SERP dominada por produtos especializados |
| S28 | [Similarweb: pplware.sapo.pt (maio 2026)](https://www.similarweb.com/website/pplware.sapo.pt/competitors) | 2026-12-02 | D | Tráfego duvidoso de imprensa tech PT |
| S29 | [The Guardian (via HN): A third of UK firms using 'bossware' (2025-09-14)](https://www.theguardian.com/world/2025/sep/14/uk-firms-bossware-monitor-workers-activity) | 2026-12-02 | C | Contexto de monitorização (UK, não PT) |
| S30 | Pesquisa web «site para fingir que trabalha tela excel falso» (resultados: gigs Fiverr de Excel, jogo CLT MAN no itch.io, ferramentas PT-BR); resultado negativo para gigs pagos do conceito | 2026-12-02 | B | Ausência de gigs/vendas pagas para o conceito |
