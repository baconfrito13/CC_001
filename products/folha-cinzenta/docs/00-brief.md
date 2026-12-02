# Brief — Folha Cinzenta

> **Slug:** `folha-cinzenta` · **Tipo:** `web-static` · **Criado em:** 2026-12-02 · **Origem:** chat (`/ideia --aqui --slug folha-cinzenta`) · **Profundidade:** standard (definida pelo fundador: não)

## 1. Ideia original (palavras do fundador)

~~~~text
um website de agregação notícias de Portugal, europeias e internacionais, dados sobre economia, resultados de desportos, meteorologia e outras coisas úteis que as pessoas mais gostam de ver, mas num estilo brutalidade, sem qualquer imagem, plain text, mas bem organizado, e que pode ser aberto em qualquer computador ou telemóvel durante o trabalho, e que qualquer pessoa que olhe para o ecrã do utilizador não percebe que está a "nao produzir".
~~~~

## 2. Resumo numa frase

Notícias, economia, desporto e meteorologia num ecrã de texto simples que parece trabalho.

## 3. Problema

«Durante o dia de trabalho quero ver as notícias, os mercados, o resultado do jogo e o tempo, mas os sites habituais são cheios de imagens, vídeos e cores que dão logo nas vistas a quem passa atrás de mim.»

## 4. Público-alvo

| | |
|---|---|
| **Segmento primário** | Trabalhadores de escritório e remotos em Portugal (B2C, pt-PT), em computador ou telemóvel, que consultam notícias e desporto várias vezes por dia |
| **Segmento secundário** | Lusófonos e europeus no mesmo contexto; curiosos do minimalismo/plain text (estilo Hacker News, Lite CNN) |
| **Quem paga** | Ninguém diretamente à partida: anunciantes/afiliados em texto, ou uma pequena subscrição opcional |
| **Alternativa atual** | Sites de notícias normais (Público, Expresso, ojogo, IPMA), agregadores RSS, Hacker News/Lite CNN, separadores abertos «escondidos» |

## 5. Trabalho a realizar (JTBD)

Quando estou no trabalho e quero espreitar o que se passa no mundo, quero ver tudo o que me interessa numa única página de texto discreta, para me manter informado sem parecer distraído nem chamar a atenção de colegas ou chefias.

## 6. Proposta de valor

Uma só página de texto simples, rápida e organizada com notícias (PT, Europa, mundo), economia, desporto e meteorologia, que se confunde com um documento de trabalho — mais discreta e leve do que qualquer portal de notícias.

## 7. Tipo de produto

**`web-static`** — conteúdo agregado (títulos e ligações às fontes) gerado em tempo de construção/atualização periódica, sem contas nem estado de utilizador; funciona em qualquer navegador e em telemóvel (PWA possível). Alternativas descartadas: `content` (a audiência vem depois do produto, não antes), `web-saas` (não há contas nem dados do utilizador no MVP), `mobile` (nenhuma capacidade nativa essencial; as lojas acrescentam comissões e revisão).

## 8. Hipótese de monetização

| | |
|---|---|
| **Modelo** | Anúncios de texto/afiliados discretos (hipótese) + opcional «Apoiar»/versão sem anúncios |
| **Pagador** | Anunciantes e programas de afiliação; opcionalmente o utilizador |
| **Preço indicativo** | Gratuito para ler; apoio opcional 2–3 €/mês (hipótese, IVA incluído) |
| **Meio de pagamento provável** | Merchant of Record para o apoio opcional (ver `factory/playbooks/monetization.md`); redes de anúncios de texto |
| **Primeiro euro** | Afiliados/patrocínio de texto após as primeiras semanas de tráfego orgânico — hipótese, a testar na pesquisa |

## 9. Porquê agora e diferenciação provável

- **Porquê agora:** (não verificado) trabalho remoto/híbrido e fadiga de notícias com sites pesados em anúncios e vídeo; interesse recorrente por interfaces minimalistas em texto.
- **Diferenciação provável:** (não verificado) o «disfarce» como proposta central — aspeto de documento/terminal de trabalho, sem imagens, atalho para esconder, cobertura PT + Europa + mundo + desporto + meteorologia numa só página, em pt-PT.

## 10. Interpretação escolhida

A ideia era suficientemente concreta (público, problema e forma do produto claros); sem interpretações alternativas. Pivots possíveis para a pesquisa: agregador de texto sem a vertente «disfarce»; um site focado só em desporto + tempo; newsletter de texto simples.

## 11. Restrições e preferências

- **Orçamento / tempo do fundador:** teto de 50 €/mês de custos recorrentes (`FOUNDER.md`); sem orçamento de anúncios pagos.
- **Idiomas / mercados:** `en` + `pt-PT` por omissão, com pt-PT como principal (conteúdo centrado em Portugal).
- **Tom ou marca pretendidos:** «brutalidade» visual — sem qualquer imagem, só texto simples, bem organizado, discreto, que pareça trabalho.
- **Decisões do fundador (a respeitar):** sem imagens (nem ícones, logótipos raster, fotos ou miniaturas); texto simples; secções de notícias de Portugal, Europa e mundo, economia, desporto, meteorologia e «outras coisas úteis»; funciona em computador e telemóvel; aspeto que não revele a quem olha que o utilizador «não está a produzir».

## 12. Pressupostos

| ID | Pressuposto | Se for falso… | Testado em | Confiança |
|---|---|---|---|---|
| A1 | Há procura recorrente de um leitor de notícias discreto no trabalho, e os utilizadores voltam todos os dias | Sem retenção não há tráfego nem receita; pivot para newsletter | mercado / público | baixa |
| A2 | Mostrar apenas título + ligação (e talvez uma linha) das fontes é legalmente aceitável na UE/PT e pelas fontes | Teríamos de licenciar ou limitar fontes; risco de direitos conexos (Diretiva DSM, art. 15.º) | riscos | média |
| A3 | Existem fontes gratuitas fiáveis: RSS de órgãos de comunicação, IPMA (meteorologia), dados de mercado, resultados de desporto, com termos que permitem reutilização | Faltam secções ou é preciso pagar APIs acima do teto de 50 €/mês | riscos / mercado | média |
| A4 | A monetização por anúncios de texto/afiliados ou apoio opcional rende mais do que os custos | Sem receita; manter como ativo de baixo custo ou arquivar | mercado / concorrentes | baixa |
| A5 | O canal inicial é orgânico (partilha entre colegas, Reddit/Hacker News/redes sociais pt-PT, SEO de nicho) | Sem aquisição o produto fica sem utilizadores | público | baixa |
| A6 | Uma única página estática atualizada de forma periódica (build/ISR/cron) basta; tempo real não é necessário | Obriga a arquitetura com servidor e custo maior | concorrentes | média |
| A7 | Pt-PT como idioma principal; a camada `en` é secundária | Mercado português é pequeno; precisa de expansão (ES/BR/EN) | mercado | média |
| A8 | Construção viável por um agente: agregação de RSS/APIs, sem contas, sem dados pessoais | Complexidade maior que o previsto | riscos | média |
| A9 | O «disfarce» é uma proposta de valor aceitável e não incentiva nada ilegal ou prejudicial; é apenas uma interface sóbria | Reputação ou restrições de plataformas/anunciantes | riscos | média |
| A10 | O fundador não tem audiência própria a aproveitar (campo vazio em `FOUNDER.md`) | — sem efeito, apenas orienta o canal | público | média |

## 13. Fora do âmbito (por agora)

- Nome final, identidade visual e domínio → fase `brand` (restrição: sem imagens).
- Pilha tecnológica e arquitetura → fase `architecture`.
- Preços finais, anúncios e âmbito do MVP → fase `strategy`.
- Contas de utilizador, personalização guardada no servidor, aplicações nativas.

## 14. Alertas

Nenhum bloqueio previsto. Pontos a verificar na pesquisa: direitos de autor e direitos conexos ao agregar títulos de órgãos de comunicação (A2); termos de uso de RSS/APIs desportivas e de mercados (A3); acessibilidade — «sem imagens» é compatível, mas o contraste e a leitura em ecrã pequeno têm de ser garantidos.

## 15. Registo de alterações

| Data | Fase | Alteração | Motivo |
|---|---|---|---|
| 2026-12-02 | intake | Brief criado | — |
