# Xadrez Stockfish — jogo de xadrez completo no navegador

Jogo de xadrez HTML5 profissional e responsivo. Você joga contra o computador
(Stockfish real via Web Worker), com regras oficiais, dicas de jogada, análise de
posição, histórico em notação SAN e estatísticas persistentes.

Aplicação 100% estática — funciona abrindo `index.html` ou hospedada em qualquer
servidor de arquivos. Nenhum build, nenhum backend.

## Como executar

- **Local:** abra `index.html` no navegador. Alguns navegadores bloqueiam
  Web Workers via `file://`; nesse caso sirva a pasta com qualquer servidor
  estático (ex.: `python -m http.server`).
- **Hospedado:** publique a raiz do projeto. O motor precisa que
  `js/vendor/stockfish.js` seja servido com sucesso para ativar o Stockfish;
  caso contrário o jogo continua funcionando com a IA interna de reserva.

## Estrutura

```
index.html              interface completa (tabuleiro, painéis, modais)
css/styles.css          design responsivo (desktop, tablet, celular)
js/app.js               controlador: turnos, regras, dicas, análise, estatísticas
js/board-view.js        renderização do tabuleiro, destaques, arrastar e soltar
js/engine.js            IA: Stockfish (UCI/Worker) + motor interno de reserva
js/storage.js           persistência das estatísticas e ajustes (localStorage)
js/sound.js             efeitos sonoros sintetizados (Web Audio API)
js/vendor/chess-umd.js  chess.js 0.10.3 (validação oficial das regras)
js/vendor/stockfish.js  Stockfish 10 (WASM, build multi-variant, single-thread)
assets/pieces/*.svg     peças tradicionais (estilo Cburnett, 12 arquivos)
assets/favicon.svg      ícone do site
```

## Funcionalidades implementadas

### Regras oficiais (FIDE)
Movimentação de todas as peças, capturas, xeque, xeque-mate, afogamento,
roque pequeno e grande, *en passant*, promoção de peão (com escolha de peça),
empate por repetição tripla, regra dos 50 movimentos e material insuficiente.
Movimentos ilegais são impossíveis: toda jogada passa pela validação do chess.js.

### Interface
Tabuleiro 8×8 com casas alternadas, coordenadas A–H / 1–8, movimentação por
clique **ou** arrastar e soltar, peça selecionada destacada, casas legais
indicadas (ponto para casa livre, anel para captura), animação suave nos
movimentos, destaque do último movimento, rei em xeque em vermelho, botão para
girar o tabuleiro e layout adaptado para celular, tablet e desktop.

### Inteligência artificial
- Stockfish real em Web Worker (não trava a interface).
- 5 níveis que alteram de fato a força: **Skill Level**, profundidade, tempo de
  busca e escolha ponderada entre linhas (níveis fracos "erram" de propósito).
- Tempo de resposta configurável (Rápido / Normal / Pensativo).
- Escolha de cor (brancas ou pretas) — quem começa é definido pela cor.
- Resposta automática após cada jogada; barra de avaliação em tempo real.
- **Rede de segurança:** se o Worker não puder ser carregado, um motor interno
  em JavaScript (negamax com alfa-beta + tabelas posicionais) assume, e o jogo
  segue jogável.

### Sugestão e análise
- **Dica de jogada:** destaca a peça de origem e a casa de destino, mostra o
  lance em SAN, a linha sugerida, a avaliação e explicações em português
  ("proteja seu rei", "controle o centro", "desenvolva uma peça",
  "aproveite uma oportunidade de captura", "prepare o roque", etc.).
- **Analisar posição:** avaliação numérica, equilíbrio material, três melhores
  lances e observações estratégicas (centro, desenvolvimento, segurança do rei).

### Placar e estatísticas
Vitórias, derrotas, empates, partidas disputadas, aproveitamento, sequência
atual de vitórias, tempo total de jogo e pontuação acumulada (3 por vitória,
1 por empate). Tudo salvo em `localStorage` e preservado entre sessões.
O botão *Zerar estatísticas* só age após confirmação explícita.

### Controles
Nova partida · Reiniciar · Desfazer (remove sua jogada **e** a resposta do
computador) · Dica de jogada · Analisar posição · Pausar/Continuar · Alterar
dificuldade · Alterar cor das peças · Ativar/desativar sons · Ver regras ·
Navegar pelo histórico (‹ › ⏭).

### Histórico
Numeração dos lances, notação algébrica oficial, colunas de brancas e pretas,
destaque do lance atual e consulta de qualquer posição anterior com o tabuleiro
em modo somente leitura (o jogo real não é afetado).

## Armazenamento local

| Chave | Conteúdo |
| --- | --- |
| `xadrez.stats.v1` | vitórias, derrotas, empates, partidas, sequência, melhor sequência, tempo total, pontos |
| `xadrez.settings.v1` | dificuldade, cor do jogador, velocidade de resposta, som |

Nenhuma chave existente é apagada durante a leitura: os dados salvos são
mesclados com os padrões, preservando registros de versões anteriores.

## Notas técnicas

- `setoption name Hash/Threads` **não** é enviado a este build do Stockfish:
  ele trava o handshake UCI e nunca devolve `readyok`. Apenas `isready` é usado.
- O áudio é criado só após um gesto do usuário (política de autoplay).
- Promoção, roque e *en passant* são animados corretamente (a torre se move no
  roque; a peça capturada em *en passant* é removida da casa certa).
- Acessibilidade: `aria-live` para anúncios, `role="grid"` no tabuleiro,
  foco visível e suporte a `prefers-reduced-motion`.

## Trabalho futuro sugerido

- Relógio com controle de tempo (partidas cronometradas e incremento).
- Exportação da partida em PGN e importação de posições FEN.
- Modo de dois jogadores no mesmo dispositivo.
- Livro de aberturas e detecção automática de erros/brilhantismos por lance.
