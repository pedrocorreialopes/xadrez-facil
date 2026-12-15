/* ==========================================================================
   app.js — controlador do jogo de xadrez
   Regras: chess.js · IA: Stockfish (js/engine.js) · Persistência: js/storage.js
   ========================================================================== */
(function (global) {
  'use strict';

  var FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  var PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  var PIECE_NAME = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' };
  var PIECE_NAME_PLURAL = { p: 'peões', n: 'cavalos', b: 'bispos', r: 'torres', q: 'damas', k: 'reis' };

  var SPEED_LABEL = { rapido: 'rápido', normal: 'normal', pensativo: 'pensativo' };

  function $(id) { return document.getElementById(id); }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function formatClock(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var m = Math.floor(total / 60);
    var s = total % 60;
    if (m >= 60) {
      var h = Math.floor(m / 60);
      return h + ':' + pad2(m % 60) + ':' + pad2(s);
    }
    return pad2(m) + ':' + pad2(s);
  }

  function formatDuration(sec) {
    return formatClock(sec * 1000);
  }

  /** Converte UCI ("e2e4", "e7e8q") em {from, to, promotion}. */
  function parseUci(uci) {
    if (!uci || uci.length < 4) return null;
    return {
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4].toLowerCase() : null
    };
  }

  function capitalise(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* ==========================================================================
     App
     ========================================================================== */
  function App() {
    this.game = new Chess();
    this.engine = new global.ChessEngine.Engine();

    this.settings = global.Store.getSettings();
    this.stats = global.Store.getStats();

    this.playerColor = this.settings.playerColor === 'b' ? 'b' : 'w';
    this.orientation = this.playerColor;
    this.difficulty = global.ChessEngine.LEVELS[this.settings.difficulty]
      ? this.settings.difficulty
      : 'intermediario';
    this.speed = ['rapido', 'normal', 'pensativo'].indexOf(this.settings.speed) >= 0
      ? this.settings.speed
      : 'normal';

    this.plies = [];          // histórico completo: {san, from, to, flags, captured, color, fen}
    this.reviewPly = 0;       // plies exibidos (0..plies.length)
    this.selected = null;
    this.legalMoves = {};
    this.hint = null;
    this.hintTimer = null;

    this.paused = false;
    this.gameOver = false;
    this.result = null;
    this.thinking = false;
    this.busy = false;        // qualquer busca em andamento
    this.searchSeq = 0;

    this.clocks = { w: 0, b: 0 };
    this.clockTimer = null;
    this.gameStartTs = null;

    this.pendingPromotion = null;
    this.lastEval = null;
    this.toastTimer = null;

    this.mounted = false;
  }

  /* ---------------------------------------------------------------- bootstrap */
  App.prototype.init = function () {
    var self = this;

    this.cacheDom();
    this.buildBoardView();
    this.bindEvents();
    this.applySettingsToInputs();
    this.renderStats();
    this.syncSounds();
    this.resetGame(true);

    global.Sound.unlock();

    this.engine.init().then(function (ok) {
      self.setStatus(ok ? 'ready' : 'warn',
        ok ? 'Stockfish pronto' : 'IA interna ativa (Stockfish indisponível)');
      if (!ok) {
        // Recomeça a partida com a IA de reserva disponível.
        self.maybeAiMove();
      } else {
        self.requestBackgroundEval();
        if (self.isAiTurn()) self.maybeAiMove();
      }
    });

    this.startClockTicker();
    this.mounted = true;
  };
  App.prototype.cacheDom = function () {
    this.el = {
      board: $('board'),
      squares: $('squares'),
      pieces: $('pieces'),
      ranks: $('ranks'),
      files: $('files'),
      overlay: $('boardOverlay'),
      overlayTitle: $('overlayTitle'),
      overlayText: $('overlayText'),
      overlayBtn: $('overlayBtn'),

      statusDot: $('statusDot'),
      statusText: $('statusText'),
      cpuLevelBadge: $('cpuLevelBadge'),
      playerColorBadge: $('playerColorBadge'),
      thinkBar: $('thinkBar'),
      clockPlayer: $('clockPlayer'),
      clockCpu: $('clockCpu'),
      cardPlayer: $('cardPlayer'),
      cardComputer: $('cardComputer'),
      capturedByPlayer: $('capturedByPlayer'),
      capturedByCpu: $('capturedByCpu'),

      evalValue: $('evalValue'),
      evalFill: $('evalFill'),
      evalCaption: $('evalCaption'),

      turnPill: $('turnPill'),
      turnText: $('turnText'),
      miniStatus: $('miniStatus'),
      liveRegion: $('liveRegion'),

      historyList: $('historyList'),
      reviewNote: $('reviewNote'),
      reviewPly: $('reviewPly'),
      analysisBody: $('analysisBody'),
      analysisTag: $('analysisTag'),

      statWins: $('statWins'),
      statLosses: $('statLosses'),
      statDraws: $('statDraws'),
      statGames: $('statGames'),
      statWinPct: $('statWinPct'),
      statStreak: $('statStreak'),
      statTime: $('statTime'),
      statScore: $('statScore'),

      btnNew: $('btnNew'),
      btnRestart: $('btnRestart'),
      btnUndo: $('btnUndo'),
      btnHint: $('btnHint'),
      btnAnalyze: $('btnAnalyze'),
      btnPause: $('btnPause'),
      btnSound: $('btnSound'),
      btnFlip: $('btnFlip'),
      btnRulesTop: $('btnRulesTop'),
      btnResetStats: $('btnResetStats'),
      btnPrevMove: $('btnPrevMove'),
      btnNextMove: $('btnNextMove'),
      btnLive: $('btnLive'),
      btnBackLive: $('btnBackLive'),
      btnPlayAgain: $('btnPlayAgain'),
      selDifficulty: $('selDifficulty'),
      selColor: $('selColor'),
      selSpeed: $('selSpeed'),
      chkSound: $('chkSound'),

      promoModal: $('modalPromotion'),
      promoGrid: $('promoGrid'),
      rulesModal: $('modalRules'),
      gameOverModal: $('modalGameOver'),
      gameOverTitle: $('gameOverTitle'),
      gameOverReason: $('gameOverReason'),
      gameOverStats: $('gameOverStats'),
      resultIcon: $('resultIcon')
    };
  };

  App.prototype.buildBoardView = function () {
    var self = this;
    this.view = new global.BoardView({
      board: this.el.board,
      squares: this.el.squares,
      pieces: this.el.pieces,
      ranks: this.el.ranks,
      files: this.el.files,
      canInteract: function () { return self.canInteract(); },
      isDraggable: function (square) { return self.isDraggable(square); },
      onSquareActivate: function (square) { self.onSquareActivate(square); },
      onMoveAttempt: function (from, to) { self.attemptMove(from, to); }
    });
    this.view.setOrientation(this.orientation);
  };

  /* ------------------------------------------------------------- bind events */
  App.prototype.bindEvents = function () {
    var self = this;

    // Gestos que desbloqueiam o áudio.
    ['pointerdown', 'keydown'].forEach(function (evt) {
      document.addEventListener(evt, function () { global.Sound.unlock(); }, { once: true });
    });

    this.el.btnNew.addEventListener('click', function () { self.newGame(); });
    this.el.btnRestart.addEventListener('click', function () { self.restartGame(); });
    this.el.btnUndo.addEventListener('click', function () { self.undo(); });
    this.el.btnHint.addEventListener('click', function () { self.showHint(); });
    this.el.btnAnalyze.addEventListener('click', function () { self.analysePosition(); });
    this.el.btnPause.addEventListener('click', function () { self.togglePause(); });
    this.el.overlayBtn.addEventListener('click', function () {
      if (self.paused) self.togglePause();
      else if (self.gameOver) self.newGame();
    });

    this.el.selDifficulty.addEventListener('change', function () {
      self.difficulty = global.ChessEngine.LEVELS[this.value] ? this.value : 'intermediario';
      global.Store.saveSettings({ difficulty: self.difficulty });
      self.updateBadges();
      self.setMiniStatus('Dificuldade: ' + global.ChessEngine.getLevel(self.difficulty).label);
    });

    this.el.selSpeed.addEventListener('change', function () {
      self.speed = ['rapido', 'normal', 'pensativo'].indexOf(this.value) >= 0 ? this.value : 'normal';
      global.Store.saveSettings({ speed: self.speed });
      self.setMiniStatus('Tempo de resposta: ' + SPEED_LABEL[self.speed]);
    });

    this.el.selColor.addEventListener('change', function () {
      var color = this.value === 'b' ? 'b' : 'w';
      self.playerColor = color;
      self.orientation = color;
      global.Store.saveSettings({ playerColor: color });
      self.view.setOrientation(color);
      self.newGame();
      self.announce('Você joga com as ' + (color === 'w' ? 'brancas' : 'pretas') + '.');
    });

    this.el.chkSound.addEventListener('change', function () {
      self.settings.sound = this.checked;
      global.Store.saveSettings({ sound: this.checked });
      self.syncSounds();
    });

    this.el.btnSound.addEventListener('click', function () {
      var next = !self.settings.sound;
      self.settings.sound = next;
      global.Store.saveSettings({ sound: next });
      self.applySettingsToInputs();
      self.syncSounds();
      if (next && global.Sound) global.Sound.select();
      self.setMiniStatus(next ? 'Sons ativados' : 'Sons desativados');
    });

    this.el.btnFlip.addEventListener('click', function () {
      self.orientation = self.orientation === 'w' ? 'b' : 'w';
      self.view.setOrientation(self.orientation);
      self.refresh(false);
    });

    [this.el.btnRulesTop].forEach(function (btn) {
      btn.addEventListener('click', function () { self.openModal(self.el.rulesModal); });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (btn) {
      btn.addEventListener('click', function () {
        var modal = $(btn.getAttribute('data-close'));
        if (modal) self.closeModal(modal);
      });
    });

    [this.el.rulesModal, this.el.gameOverModal].forEach(function (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) self.closeModal(modal);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (!self.el.promoModal.hidden) return self.cancelPromotion();
        if (!self.el.rulesModal.hidden) return self.closeModal(self.el.rulesModal);
        if (!self.el.gameOverModal.hidden) return self.closeModal(self.el.gameOverModal);
      }
    });

    this.el.btnResetStats.addEventListener('click', function () {
      var ok = global.confirm('Zerar todas as estatísticas acumuladas? Esta ação não pode ser desfeita.');
      if (!ok) return;
      self.stats = global.Store.resetStats();
      self.renderStats();
      self.setMiniStatus('Estatísticas zeradas');
    });

    this.el.btnPlayAgain.addEventListener('click', function () {
      self.closeModal(self.el.gameOverModal);
      self.newGame();
    });

    this.el.btnPrevMove.addEventListener('click', function () {
      self.setReview(self.reviewPly - 1);
    });
    this.el.btnNextMove.addEventListener('click', function () {
      self.setReview(self.reviewPly + 1);
    });
    this.el.btnLive.addEventListener('click', function () { self.setReview(self.plies.length); });
    this.el.btnBackLive.addEventListener('click', function () { self.setReview(self.plies.length); });

    this.el.historyList.addEventListener('click', function (event) {
      var btn = event.target.closest('.mv');
      if (!btn) return;
      var ply = parseInt(btn.getAttribute('data-ply'), 10);
      if (isNaN(ply)) return;
      self.setReview(ply);
    });

    // Recalcula a orientação visual ao redimensionar (sem mudar o estado).
    global.addEventListener('resize', function () {
      if (self.view.drag) self.view.cancelDrag();
    });
  };

  App.prototype.applySettingsToInputs = function () {
    this.el.selDifficulty.value = this.difficulty;
    this.el.selColor.value = this.playerColor;
    this.el.selSpeed.value = this.speed;
    this.el.chkSound.checked = !!this.settings.sound;
    this.el.btnSound.setAttribute('aria-pressed', this.settings.sound ? 'true' : 'false');
    this.el.btnSound.querySelector('.icon').textContent = this.settings.sound ? '🔊' : '🔇';
  };

  App.prototype.syncSounds = function () {
    global.Sound.setEnabled(!!this.settings.sound);
  };

  /* ----------------------------------------------------------------- helpers */
  App.prototype.announce = function (text) {
    this.el.liveRegion.textContent = text;
  };

  App.prototype.setStatus = function (kind, text) {
    this.el.statusDot.className = 'dot' + (kind === 'ready' ? ' is-ready' : kind === 'busy' ? ' is-busy' : kind === 'warn' ? ' is-warn' : '');
    this.el.statusText.textContent = text;
  };

  App.prototype.setMiniStatus = function (text) {
    this.el.miniStatus.textContent = text;
  };

  App.prototype.isAiTurn = function () {
    return !this.gameOver && this.game.turn() !== this.playerColor;
  };

  App.prototype.isReviewing = function () {
    return this.reviewPly < this.plies.length;
  };

  App.prototype.canInteract = function () {
    return !this.paused && !this.gameOver && !this.busy && !this.isReviewing() &&
      this.game.turn() === this.playerColor;
  };

  App.prototype.isDraggable = function (square) {
    if (!this.canInteract()) return false;
    var piece = this.game.get(square);
    return !!(piece && piece.color === this.playerColor);
  };

  App.prototype.updateBadges = function () {
    var level = global.ChessEngine.getLevel(this.difficulty);
    this.el.cpuLevelBadge.textContent = level.label;
    this.el.playerColorBadge.textContent = this.playerColor === 'w' ? 'Brancas' : 'Pretas';
  };

  /* -------------------------------------------------------------- modal utils */
  App.prototype.openModal = function (modal) {
    if (!modal) return;
    modal.hidden = false;
    var focusable = modal.querySelector('button');
    if (focusable) focusable.focus({ preventScroll: true });
  };

  App.prototype.closeModal = function (modal) {
    if (!modal) return;
    modal.hidden = true;
  };

  /* ------------------------------------------------------------- state resets */
  App.prototype.resetGame = function (isInitial) {
    this.searchSeq += 1;
    this.game = new Chess();
    this.plies = [];
    this.reviewPly = 0;
    this.selected = null;
    this.legalMoves = {};
    this.hint = null;
    this.gameOver = false;
    this.result = null;
    this.busy = false;
    this.thinking = false;
    this.paused = false;
    this.clocks = { w: 0, b: 0 };
    this.gameStartTs = Date.now();
    this.pendingPromotion = null;
    this.closeModal(this.el.promoModal);
    this.closeModal(this.el.gameOverModal);
    this.el.overlay.hidden = true;
    this.el.thinkBar.hidden = true;

    this.engine.newGame();
    this.updateBadges();
    this.resetEval();
    this.setAnalysisPlaceholder('Use <strong>Dica de jogada</strong> ou <strong>Analisar posição</strong> para receber orientações do motor.');
    this.renderStats();
    this.refresh(true);
    this.updatePauseButton();

    if (!isInitial) {
      this.announce('Nova partida iniciada. Você joga com as ' + (this.playerColor === 'w' ? 'brancas' : 'pretas') + '.');
      this.maybeAiMove();
    }
  };

  App.prototype.newGame = function () {
    this.resetGame(false);
  };

  App.prototype.restartGame = function () {
    this.resetGame(false);
    this.setMiniStatus('Partida reiniciada');
  };

  /* --------------------------------------------------------------- rendering */
  /** Posição a ser desenhada (respeita o modo de consulta do histórico). */
  App.prototype.currentView = function () {
    if (this.isReviewing()) {
      var record = this.plies[this.reviewPly - 1];
      var fen = record ? record.fen : new Chess().fen();
      var probe = new Chess(fen);
      return { fen: fen, probe: probe, lastMove: record || null, live: false };
    }
    return { fen: this.game.fen(), probe: this.game, lastMove: this.lastLiveMove(), live: true };
  };

  App.prototype.lastLiveMove = function () {
    return this.plies.length ? this.plies[this.plies.length - 1] : null;
  };

  /** Mapa casa -> {type, color} a partir de uma posição chess.js. */
  App.prototype.piecesFromBoard = function (board) {
    var out = {};
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sq = board[r][c];
        if (!sq) continue;
        // board() do chess.js não informa a casa: derivamos de linha/coluna.
        out[FILES[c] + (8 - r)] = { type: sq.type, color: sq.color };
      }
    }
    return out;
  };

  App.prototype.refresh = function (instant) {
    var view = this.currentView();
    var pieces = this.piecesFromBoard(view.probe.board());

    // Destaque de xeque: rei do lado a jogar.
    var checkSquare = null;
    if (view.probe.in_check && view.probe.in_check()) {
      var turnColor = view.probe.turn();
      checkSquare = this.findKing(view.probe, turnColor);
    }

    this.view.render(pieces, {
      instant: !!instant,
      moved: (!instant && view.lastMove) ? {
        from: view.lastMove.from,
        to: view.lastMove.to,
        captured: view.lastMove.captured,
        flags: view.lastMove.flags,
        promotion: view.lastMove.promotion,
        color: view.lastMove.color
      } : null
    });

    this.view.applyHighlights({
      legal: this.legalMoves,
      selected: this.selected,
      lastMove: view.lastMove,
      checkSquare: checkSquare,
      hint: this.hint
    });

    this.renderTurnState(view);
    this.renderHistory();
    this.renderCaptured();
    this.updateButtons();
    this.renderEval();
  };

  App.prototype.findKing = function (game, color) {
    var board = game.board();
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sq = board[r][c];
        if (sq && sq.type === 'k' && sq.color === color) return FILES[c] + (8 - r);
      }
    }
    return null;
  };

  App.prototype.renderTurnState = function (view) {
    var turn = view.probe.turn();
    var isWhite = turn === 'w';
    var live = view.live ? this.game : view.probe;

    this.el.turnPill.classList.toggle('is-black', !isWhite);
    this.el.turnPill.classList.toggle('is-over', this.gameOver);

    if (this.gameOver && this.result) {
      this.el.turnText.textContent = 'Partida encerrada';
    } else if (this.isReviewing()) {
      this.el.turnText.textContent = 'Consulta de posição';
    } else {
      this.el.turnText.textContent = 'Vez das ' + (isWhite ? 'brancas' : 'pretas') +
        (turn === this.playerColor ? ' (você)' : ' (computador)');
    }

    this.el.cardPlayer.classList.toggle('is-turn', !this.gameOver && !this.paused && this.game.turn() === this.playerColor);
    this.el.cardComputer.classList.toggle('is-turn', !this.gameOver && !this.paused && this.game.turn() !== this.playerColor);

    // Statos
    if (this.paused) {
      this.setMiniStatus('Jogo pausado');
      this.setStatus('warn', 'Pausado');
    } else if (this.gameOver) {
      this.setMiniStatus('Partida encerrada');
      this.setStatus('ready', 'Partida encerrada');
    } else if (this.isReviewing()) {
      this.setMiniStatus('Consultando o lance ' + this.reviewPly);
    } else if (this.thinking) {
      this.setMiniStatus('Computador pensando…');
      this.setStatus('busy', 'Stockfish pensando…');
    } else if (this.busy) {
      this.setMiniStatus('Analisando…');
      this.setStatus('busy', 'Analisando…');
    } else if (this.game.turn() === this.playerColor) {
      this.setMiniStatus(live.in_check && live.in_check() ? 'Você está em xeque!' : 'Seu movimento');
      if (this.engine.ready || this.engine.failed) {
        this.setStatus(this.engine.ready ? 'ready' : 'warn',
          this.engine.ready ? 'Stockfish pronto' : 'IA interna ativa');
      }
    }

    this.el.thinkBar.hidden = !this.thinking;
    this.el.clockPlayer.textContent = formatClock(this.clocks[this.playerColor]);
    this.el.clockCpu.textContent = formatClock(this.clocks[this.playerColor === 'w' ? 'b' : 'w']);
  };

  App.prototype.renderCaptured = function () {
    var upTo = this.isReviewing() ? this.reviewPly : this.plies.length;
    var lostBy = { w: [], b: [] };
    var material = { w: 0, b: 0 };

    for (var i = 0; i < upTo; i++) {
      var p = this.plies[i];
      if (p.captured) {
        var victimColor = p.color === 'w' ? 'b' : 'w';
        lostBy[victimColor].push(p.captured);
        material[p.color] += PIECE_VALUE[p.captured] || 0;
      }
    }

    var opponentColor = this.playerColor === 'w' ? 'b' : 'w';
    var playerGain = material[this.playerColor] - material[opponentColor];
    // Peças capturadas por você são da cor do adversário (e vice-versa).
    this.buildCapturedList(this.el.capturedByPlayer, lostBy[opponentColor], playerGain > 0 ? playerGain : 0, opponentColor);
    this.buildCapturedList(this.el.capturedByCpu, lostBy[this.playerColor], playerGain < 0 ? -playerGain : 0, this.playerColor);
  };

  App.prototype.buildCapturedList = function (container, types, advantage, color) {
    var order = { q: 0, r: 1, b: 2, n: 3, p: 4 };
    container.innerHTML = '';
    var sorted = types.slice().sort(function (a, b) { return (order[a] || 9) - (order[b] || 9); });
    sorted.forEach(function (type) {
      var img = document.createElement('img');
      img.src = 'assets/pieces/' + (color || 'b') + type.toUpperCase() + '.svg';
      img.alt = PIECE_NAME[type] || type;
      img.title = PIECE_NAME_PLURAL[type] || type;
      container.appendChild(img);
    });
    if (advantage > 0) {
      var span = document.createElement('span');
      span.className = 'adv';
      span.textContent = '+' + advantage;
      container.appendChild(span);
    }
  };

  App.prototype.renderHistory = function () {
    var list = this.el.historyList;
    list.innerHTML = '';

    if (!this.plies.length) {
      var empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = 'Nenhum movimento ainda.';
      list.appendChild(empty);
      this.el.reviewNote.hidden = true;
      return;
    }

    var activePly = this.isReviewing() ? this.reviewPly : this.plies.length;

    for (var i = 0; i < this.plies.length; i += 2) {
      var li = document.createElement('li');
      var num = document.createElement('span');
      num.className = 'num';
      num.textContent = (i / 2 + 1) + '.';
      li.appendChild(num);

      for (var k = 0; k < 2; k++) {
        var idx = i + k;
        var record = this.plies[idx];
        if (!record) {
          var filler = document.createElement('span');
          li.appendChild(filler);
          continue;
        }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mv' + (activePly === idx + 1 ? ' current' : '');
        btn.setAttribute('data-ply', String(idx + 1));
        btn.textContent = record.san;
        btn.title = 'Ver a posição após ' + record.san;
        li.appendChild(btn);
      }
      list.appendChild(li);
    }

    this.el.reviewNote.hidden = !this.isReviewing();
    this.el.reviewPly.textContent = String(this.reviewPly);

    var current = list.querySelector('.mv.current');
    if (current) {
      var parent = current.parentElement;
      var top = parent.offsetTop;
      if (top < list.scrollTop || top + parent.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = Math.max(0, top - list.clientHeight / 2);
      }
    }
  };

  App.prototype.updateButtons = function () {
    var noHistory = this.plies.length === 0;
    this.el.btnUndo.disabled = noHistory;
    this.el.btnHint.disabled = this.gameOver || this.paused || this.busy || this.isReviewing();
    this.el.btnAnalyze.disabled = this.paused || this.busy || this.isReviewing();
    this.el.btnPrevMove.disabled = this.reviewPly <= 0;
    this.el.btnNextMove.disabled = this.reviewPly >= this.plies.length;
    this.el.btnLive.disabled = !this.isReviewing();
    this.el.btnRestart.disabled = false;
  };

  App.prototype.updatePauseButton = function () {
    this.el.btnPause.innerHTML = this.paused
      ? '<span aria-hidden="true">▶</span> Continuar'
      : '<span aria-hidden="true">⏸</span> Pausar';
    this.el.btnPause.setAttribute('aria-pressed', this.paused ? 'true' : 'false');
  };

  /* --------------------------------------------------------------- avaliação */
  App.prototype.resetEval = function () {
    this.lastEval = null;
    this.el.evalValue.textContent = '0,00';
    this.el.evalFill.style.width = '50%';
    this.el.evalCaption.textContent = 'Posição equilibrada';
  };

  App.prototype.renderEval = function () {
    var ev = this.lastEval;
    if (!ev) return;
    var percent;
    var caption;
    var valueText;

    if (ev.mate !== null && ev.mate !== undefined) {
      var mate = ev.mate;
      valueText = '#' + Math.abs(mate);
      percent = mate > 0 ? 100 : 0;
      caption = mate > 0
        ? 'Mate em ' + Math.abs(mate) + ' para as brancas'
        : 'Mate em ' + Math.abs(mate) + ' para as pretas';
    } else {
      var cp = ev.cp || 0;
      valueText = (cp >= 0 ? '+' : '') + (cp / 100).toFixed(2).replace('.', ',');
      // Curva suave: ±300 centipawns já ocupa boa parte da barra.
      var ratio = 1 / (1 + Math.exp(-cp / 280));
      percent = Math.max(2, Math.min(98, ratio * 100));
      var absCp = Math.abs(cp);
      var side = cp >= 0 ? 'brancas' : 'pretas';
      if (absCp < 30) caption = 'Posição equilibrada';
      else if (absCp < 90) caption = 'Leve vantagem das ' + side;
      else if (absCp < 200) caption = 'Vantagem clara das ' + side;
      else if (absCp < 450) caption = 'Grande vantagem das ' + side;
      else caption = 'Vantagem decisiva das ' + side;
    }

    this.el.evalValue.textContent = valueText;
    this.el.evalFill.style.width = percent + '%';
    this.el.evalCaption.textContent = caption;
  };

  App.prototype.setEval = function (line) {
    if (!line) return;
    this.lastEval = { cp: line.cp, mate: line.mate };
    this.renderEval();
  };

  /** Avaliação leve em segundo plano (usada só quando é a vez do jogador). */
  App.prototype.requestBackgroundEval = function () {
    var self = this;
    if (!this.engine.ready || this.gameOver || this.busy) return;
    if (this.game.turn() !== this.playerColor) return;
    var fen = this.game.fen();
    var seq = this.searchSeq;
    this.engine.analyse(fen, { depth: 9, movetime: 420, multipv: 1 }).then(function (res) {
      if (seq !== self.searchSeq) return;
      if (res.lines && res.lines.length) self.setEval(res.lines[0]);
    }).catch(function () { /* silencioso */ });
  };

  /* ------------------------------------------------------------------ jogadas */
  App.prototype.onSquareActivate = function (square) {
    if (!this.canInteract()) {
      // Consulta de histórico: apenas ignora cliques.
      return;
    }

    // 1) Casa de destino de um lance legal já selecionado.
    if (this.selected && Object.prototype.hasOwnProperty.call(this.legalMoves, square)) {
      this.attemptMove(this.selected, square);
      return;
    }

    var piece = this.game.get(square);

    // 2) Selecionar peça própria.
    if (piece && piece.color === this.playerColor && this.game.turn() === this.playerColor) {
      if (this.selected === square) {
        this.clearSelection();
        return;
      }
      this.select(square);
      return;
    }

    // 3) Clicou fora: limpa a seleção.
    this.clearSelection();
  };

  App.prototype.select = function (square) {
    this.selected = square;
    this.legalMoves = this.collectLegal(square);
    this.hint = null;
    if (global.Sound.isEnabled()) global.Sound.select();
    this.applyHintHighlight();
  };

  App.prototype.clearSelection = function () {
    if (!this.selected && !Object.keys(this.legalMoves).length) return;
    this.selected = null;
    this.legalMoves = {};
    this.refresh(false);
  };

  App.prototype.collectLegal = function (square) {
    var out = {};
    var moves = this.game.moves({ square: square, verbose: true });
    moves.forEach(function (mv) {
      var prev = out[mv.to];
      var capture = !!mv.captured;
      if (!prev || (!prev.capture && capture)) out[mv.to] = { capture: capture, promotion: !!mv.promotion };
      else if (prev && prev.promotion !== !!mv.promotion) prev.promotion = true;
    });
    return out;
  };

  App.prototype.attemptMove = function (from, to, promotion) {
    if (!this.canInteract()) return;

    var candidates = this.game.moves({ square: from, verbose: true }).filter(function (mv) {
      return mv.to === to;
    });

    if (!candidates.length) {
      if (global.Sound.isEnabled()) global.Sound.illegal();
      this.setMiniStatus('Movimento ilegal');
      this.clearSelection();
      return;
    }

    // Promoção: precisa da escolha do jogador.
    if (candidates.length > 1 && candidates[0].promotion) {
      this.openPromotion(from, to);
      return;
    }

    var request = { from: from, to: to };
    if (promotion) request.promotion = promotion;
    else if (candidates[0].promotion) request.promotion = 'q';

    var move = this.game.move(request);
    if (!move) {
      if (global.Sound.isEnabled()) global.Sound.illegal();
      this.clearSelection();
      return;
    }

    this.selected = null;
    this.legalMoves = {};
    this.hint = null;
    this.commitMove(move);
  };

  /** Registra um lance concluído, toca som e continua o fluxo. */
  App.prototype.commitMove = function (move) {
    var record = {
      san: move.san,
      from: move.from,
      to: move.to,
      flags: move.flags,
      captured: move.captured || null,
      promotion: move.promotion || null,
      color: move.color,
      fen: this.game.fen(),
      piece: move.piece
    };
    this.plies.push(record);
    this.reviewPly = this.plies.length;

    this.playMoveSound(record);
    this.refresh(false);

    var outcome = this.detectOutcome();
    if (outcome) {
      this.finishGame(outcome);
      return;
    }

    this.maybeAiMove();
  };

  App.prototype.playMoveSound = function (record) {
    if (!global.Sound.isEnabled()) return;
    var flags = record.flags || '';
    var inCheck = this.game.in_check && this.game.in_check();

    if (flags.indexOf('k') >= 0 || flags.indexOf('q') >= 0) global.Sound.castle();
    else if (record.promotion) global.Sound.promote();
    else if (record.captured) global.Sound.capture();
    else global.Sound.move();

    if (inCheck && !this.game.game_over()) {
      setTimeout(function () { global.Sound.check(); }, 130);
    }
  };

  /* ------------------------------------------------------------------ turno IA */
  App.prototype.maybeAiMove = function () {
    var self = this;
    if (this.gameOver || this.paused) return;
    if (this.game.turn() === this.playerColor) {
      this.requestBackgroundEval();
      return;
    }
    if (this.busy) return;

    var fen = this.game.fen();
    var seq = this.searchSeq;
    this.busy = true;
    this.thinking = true;
    this.refresh(false);

    this.engine.getMove(fen, this.difficulty, this.speed).then(function (result) {
      if (seq !== self.searchSeq) return;   // estado mudou (nova partida, desfazer, pausa)
      self.thinking = false;
      self.busy = false;

      if (!result || !result.uci) {
        self.refresh(false);
        self.setMiniStatus('O computador não encontrou jogadas legais');
        return;
      }

      if (result.lines && result.lines.length) self.setEval(result.lines[0]);

      var parsed = parseUci(result.uci);
      if (!parsed) {
        self.refresh(false);
        return;
      }
      var request = { from: parsed.from, to: parsed.to };
      if (parsed.promotion) request.promotion = parsed.promotion;

      var move = self.game.move(request);
      if (!move) {
        // Fallback: primeira jogada legal disponível.
        var legal = self.game.moves({ verbose: true });
        if (!legal.length) {
          self.refresh(false);
          return;
        }
        move = self.game.move(legal[0]);
      }

      if (!move) {
        self.refresh(false);
        return;
      }
      self.commitMove(move);
    }).catch(function () {
      if (seq !== self.searchSeq) return;
      self.thinking = false;
      self.busy = false;
      self.refresh(false);
      self.setMiniStatus('Falha ao calcular a jogada do computador');
      self.setStatus('warn', 'Motor indisponível');
    });
  };

  /* -------------------------------------------------------------- fim de jogo */
  App.prototype.detectOutcome = function () {
    var game = this.game;
    var turn = game.turn();

    if (game.in_checkmate()) {
      return { type: 'checkmate', winner: turn === 'w' ? 'b' : 'w' };
    }
    if (game.in_stalemate()) {
      return { type: 'stalemate', winner: null };
    }
    if (game.insufficient_material && game.insufficient_material()) {
      return { type: 'insufficient', winner: null };
    }
    if (game.in_threefold_repetition && game.in_threefold_repetition()) {
      return { type: 'threefold', winner: null };
    }
    var fenParts = game.fen().split(' ');
    if (parseInt(fenParts[4], 10) >= 100) {
      return { type: 'fifty', winner: null };
    }
    if (game.game_over()) {
      return { type: 'draw', winner: null };
    }
    return null;
  };

  App.prototype.finishGame = function (outcome) {
    this.gameOver = true;
    this.thinking = false;
    this.busy = false;
    this.searchSeq += 1;

    var playerWon = outcome.winner === this.playerColor;
    var isDraw = !outcome.winner;
    var kind = isDraw ? 'draw' : (playerWon ? 'win' : 'loss');

    var elapsedSec = Math.round((this.clocks.w + this.clocks.b) / 1000);
    this.stats = global.Store.saveStats({
      games: this.stats.games + 1,
      wins: this.stats.wins + (kind === 'win' ? 1 : 0),
      losses: this.stats.losses + (kind === 'loss' ? 1 : 0),
      draws: this.stats.draws + (kind === 'draw' ? 1 : 0),
      streak: kind === 'win' ? this.stats.streak + 1 : 0,
      bestStreak: kind === 'win' ? Math.max(this.stats.bestStreak, this.stats.streak + 1) : this.stats.bestStreak,
      points: this.stats.points + (kind === 'win' ? 3 : kind === 'draw' ? 1 : 0),
      totalTimeSec: this.stats.totalTimeSec + elapsedSec
    });

    this.result = { kind: kind, outcome: outcome, elapsedSec: elapsedSec, points: kind === 'win' ? 3 : kind === 'draw' ? 1 : 0 };

    if (global.Sound.isEnabled()) {
      if (kind === 'win') global.Sound.win();
      else if (kind === 'loss') global.Sound.lose();
      else global.Sound.draw();
    }

    this.renderStats();
    this.refresh(false);
    this.showGameOver(kind, outcome, elapsedSec);
    this.announce(this.outcomeText(kind, outcome));
  };

  App.prototype.outcomeText = function (kind, outcome) {
    if (kind === 'draw') return 'Empate: ' + this.reasonText(outcome.type) + '.';
    if (kind === 'win') return 'Você venceu por ' + this.reasonText(outcome.type).toLowerCase() + '.';
    return 'O computador venceu por ' + this.reasonText(outcome.type).toLowerCase() + '.';
  };

  App.prototype.reasonText = function (type) {
    switch (type) {
      case 'checkmate': return 'Xeque-mate';
      case 'stalemate': return 'Afogamento (rei sem lances legais)';
      case 'insufficient': return 'Material insuficiente para xeque-mate';
      case 'threefold': return 'Repetição tripla da posição';
      case 'fifty': return 'Regra dos 50 movimentos';
      default: return 'Empate';
    }
  };

  App.prototype.showGameOver = function (kind, outcome, elapsedSec) {
    var titles = { win: 'Você venceu!', loss: 'O computador venceu', draw: 'Empate' };
    var icons = { win: '🏆', loss: '🤖', draw: '🤝' };

    this.el.gameOverTitle.textContent = titles[kind];
    this.el.resultIcon.textContent = icons[kind];
    this.el.gameOverReason.textContent = kind === 'draw'
      ? this.reasonText(outcome.type)
      : this.reasonText(outcome.type) + ' · ' + (outcome.winner === 'w' ? 'brancas' : 'pretas') + ' venceram';

    var points = kind === 'win' ? 3 : kind === 'draw' ? 1 : 0;
    this.el.gameOverStats.innerHTML = '';
    var rows = [
      ['Pontos ganhos', '+' + points],
      ['Sequência de vitórias', String(this.stats.streak)],
      ['Tempo da partida', formatClock(elapsedSec * 1000)],
      ['Aproveitamento', this.winPercent() + '%']
    ];
    rows.forEach(function (row) {
      var box = document.createElement('div');
      box.className = 'stat';
      var value = document.createElement('span');
      value.className = 'stat-value';
      value.textContent = row[1];
      var label = document.createElement('span');
      label.className = 'stat-label';
      label.textContent = row[0];
      box.appendChild(value);
      box.appendChild(label);
      this.el.gameOverStats.appendChild(box);
    }, this);

    this.el.overlayTitle.textContent = titles[kind];
    this.el.overlayText.textContent = this.reasonText(outcome.type) + '.';
    this.el.overlayBtn.textContent = 'Nova partida';
    this.el.overlay.hidden = false;
    this.openModal(this.el.gameOverModal);
  };

  /* ------------------------------------------------------------------ controle */
  App.prototype.undo = function () {
    if (!this.plies.length) return;

    this.searchSeq += 1;      // invalida buscas em andamento
    this.engine.stop();
    this.busy = false;
    this.thinking = false;
    this.gameOver = false;
    this.result = null;
    this.paused = false;
    this.el.overlay.hidden = true;
    this.updatePauseButton();
    this.closeModal(this.el.gameOverModal);

    var undone = 0;
    while (this.game.history().length && undone < 2) {
      this.game.undo();
      this.plies.pop();
      undone += 1;
      if (this.game.turn() === this.playerColor) break;
    }

    // Caso especial: se o jogador é quem começa, garante pelo menos 1 lance removido.
    if (!undone) return;

    this.selected = null;
    this.legalMoves = {};
    this.hint = null;
    this.reviewPly = this.plies.length;
    this.refresh(true);
    this.setMiniStatus('Jogada desfeita');
    this.announce('Jogada desfeita. ' + (this.game.turn() === this.playerColor ? 'Sua vez.' : ''));

    if (this.isAiTurn() && !this.gameOver) {
      // Se o computador abre a partida, ele joga novamente.
      this.maybeAiMove();
    } else {
      this.requestBackgroundEval();
    }
  };

  App.prototype.togglePause = function () {
    if (this.gameOver) return;
    this.paused = !this.paused;
    this.updatePauseButton();

    if (this.paused) {
      this.searchSeq += 1;
      this.engine.stop();
      this.busy = false;
      this.thinking = false;
      this.view.cancelDrag();
      this.el.overlayTitle.textContent = 'Jogo pausado';
      this.el.overlayText.textContent = 'A partida está pausada. Clique em continuar para retomar.';
      this.el.overlayBtn.textContent = 'Continuar';
      this.el.overlay.hidden = false;
      this.closeModal(this.el.gameOverModal);
      // Reinicia o contador relativo desde o início desta partida.
      if (!this.gameStartTs) this.gameStartTs = Date.now();
      this.announce('Jogo pausado.');
    } else {
      this.el.overlay.hidden = true;
      this.announce('Jogo retomado.');
      if (this.isAiTurn()) this.maybeAiMove();
    }
    this.refresh(false);
  };

  App.prototype.setReview = function (ply) {
    var target = Math.max(0, Math.min(this.plies.length, ply));
    if (target === this.reviewPly) return;
    this.reviewPly = target;
    this.selected = null;
    this.legalMoves = {};
    this.hint = null;
    this.refresh(true);
  };

  /* --------------------------------------------------------------------- relógio */
  App.prototype.startClockTicker = function () {
    var self = this;
    var last = Date.now();
    this.clockTimer = setInterval(function () {
      var now = Date.now();
      var delta = now - last;
      last = now;

      var running = !self.paused && !self.gameOver && !self.isReviewing();
      if (running) {
        self.clocks[self.game.turn()] += delta;
        self.el.clockPlayer.textContent = formatClock(self.clocks[self.playerColor]);
        self.el.clockCpu.textContent = formatClock(self.clocks[self.playerColor === 'w' ? 'b' : 'w']);
      }
    }, 200);
  };

  /* ------------------------------------------------------------------- estatísticas */
  App.prototype.winPercent = function () {
    if (!this.stats.games) return 0;
    return Math.round((this.stats.wins / this.stats.games) * 100);
  };

  App.prototype.renderStats = function () {
    this.el.statWins.textContent = String(this.stats.wins);
    this.el.statLosses.textContent = String(this.stats.losses);
    this.el.statDraws.textContent = String(this.stats.draws);
    this.el.statGames.textContent = String(this.stats.games);
    this.el.statWinPct.textContent = this.winPercent() + '%';
    this.el.statStreak.textContent = String(this.stats.streak);
    var current = Math.round((this.clocks.w + this.clocks.b) / 1000);
    this.el.statTime.textContent = formatDuration(this.stats.totalTimeSec + current);
    this.el.statScore.textContent = String(this.stats.points);
  };

  /* ------------------------------------------------------------------ dica / análise */
  App.prototype.runAnalysis = function (onDone, opts) {
    var self = this;
    if (this.busy) return null;

    var fen = this.currentView().fen;
    this.busy = true;
    this.refresh(false);
    this.setStatus('busy', 'Analisando…');

    var seq = this.searchSeq;
    return this.engine.analyse(fen, opts).then(function (res) {
      self.busy = false;
      if (seq !== self.searchSeq) return null;
      if (res.lines && res.lines.length && self.isReviewing() === false) self.setEval(res.lines[0]);
      self.refresh(false);
      onDone(res, fen);
      return res;
    }).catch(function (err) {
      self.busy = false;
      self.refresh(false);
      self.setStatus('warn', 'Análise indisponível');
      return null;
    });
  };

  App.prototype.showHint = function () {
    var self = this;
    if (this.gameOver) return;
    if (this.paused) {
      this.setMiniStatus('Retome o jogo para receber uma dica');
      return;
    }
    if (this.isReviewing()) {
      this.setMiniStatus('Volte ao jogo para pedir uma dica');
      return;
    }

    this.clearHint();
    this.setTag('analisando', '');
    var accepted = this.runAnalysis(function (res, fen) {
      if (!res || !res.lines.length) {
        self.setAnalysisPlaceholder('Não foi possível calcular uma dica agora.');
        return;
      }
      self.presentHint(res.lines[0], fen, res);
    }, { depth: 14, movetime: 1200, multipv: 3 });

    if (!accepted) this.setMiniStatus('Aguarde: já existe uma análise em andamento');
  };

  App.prototype.clearHint = function () {
    if (this.hintTimer) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    if (!this.hint) return;
    this.hint = null;
    this.applyHintHighlight();
  };

  App.prototype.applyHintHighlight = function () {
    var view = this.currentView();
    var checkSquare = null;
    if (view.probe.in_check && view.probe.in_check()) {
      checkSquare = this.findKing(view.probe, view.probe.turn());
    }
    this.view.applyHighlights({
      legal: this.legalMoves,
      selected: this.selected,
      lastMove: view.lastMove,
      checkSquare: checkSquare,
      hint: this.hint
    });
  };

  App.prototype.presentHint = function (line, fen, res) {
    var probe = new Chess(fen);
    var move = this.uciToMove(probe, line.uci);
    if (!move) {
      this.setAnalysisPlaceholder('O motor não retornou uma jogada válida.');
      return;
    }

    this.hint = { from: move.from, to: move.to };
    this.applyHintHighlight();
    this.setTag('Dica', 'is-good');
    if (global.Sound.isEnabled()) global.Sound.hint();

    var explanation = this.explainHint(fen, move, line);
    var sanLine = this.sanSequence(fen, line.pv, 4);

    this.el.analysisBody.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'hint-move';
    head.textContent = move.san;
    this.el.analysisBody.appendChild(head);

    var sub = document.createElement('p');
    sub.className = 'muted';
    sub.textContent = this.describeMoveSquare(move);
    this.el.analysisBody.appendChild(sub);

    var list = document.createElement('ul');
    list.className = 'analysis-list';
    explanation.forEach(function (text) {
      var li = document.createElement('li');
      var bullet = document.createElement('span');
      bullet.className = 'bullet';
      bullet.textContent = '◆';
      var span = document.createElement('span');
      span.textContent = text;
      li.appendChild(bullet);
      li.appendChild(span);
      list.appendChild(li);
    });
    this.el.analysisBody.appendChild(list);

    var scoreRow = document.createElement('div');
    scoreRow.className = 'analysis-kv';
    scoreRow.innerHTML = '<span>Avaliação após a jogada</span><span>' + this.formatScore(line) + '</span>';
    this.el.analysisBody.appendChild(scoreRow);

    if (sanLine) {
      var lineRow = document.createElement('div');
      lineRow.className = 'analysis-kv';
      lineRow.innerHTML = '<span>Linha sugerida</span><span>' + sanLine + '</span>';
      this.el.analysisBody.appendChild(lineRow);
    }

    var engineRow = document.createElement('div');
    engineRow.className = 'analysis-kv';
    engineRow.innerHTML = '<span>Motor</span><span>' + (res.engine === 'internal' ? 'IA interna' : 'Stockfish') + ' · profundidade ' + (line.depth || '—') + '</span>';
    this.el.analysisBody.appendChild(engineRow);

    this.setMiniStatus('Dica: ' + move.san);
    this.announce('Dica de jogada: ' + move.san + '. ' + explanation[0]);

    var self = this;
    this.hintTimer = setTimeout(function () {
      self.hint = null;
      self.applyHintHighlight();
    }, 9000);
  };

  App.prototype.uciToMove = function (probe, uci) {
    var parsed = parseUci(uci);
    if (!parsed) return null;
    var request = { from: parsed.from, to: parsed.to };
    if (parsed.promotion) request.promotion = parsed.promotion;
    else {
      var candidates = probe.moves({ square: parsed.from, verbose: true }).filter(function (m) {
        return m.to === parsed.to;
      });
      if (candidates.length && candidates[0].promotion) request.promotion = 'q';
    }
    var moved = probe.move(request);
    if (!moved) return null;
    return {
      from: moved.from,
      to: moved.to,
      san: moved.san,
      flags: moved.flags,
      piece: moved.piece,
      captured: moved.captured || null,
      color: moved.color,
      promotion: moved.promotion || null
    };
  };

  App.prototype.sanSequence = function (fen, pv, maxPlies) {
    if (!pv || !pv.length) return '';
    var probe = new Chess(fen);
    var out = [];
    var limit = Math.min(pv.length, maxPlies || 6);
    for (var i = 0; i < limit; i++) {
      var moved = this.uciToMove(probe, pv[i]);
      if (!moved) break;
      out.push(moved.san);
    }
    return out.join(' ');
  };

  App.prototype.describeMoveSquare = function (move) {
    var fromFile = move.from[0].toUpperCase();
    var pieceName = PIECE_NAME[move.piece] || 'peça';
    return capitalise(pieceName) + ' de ' + move.from.toUpperCase() + ' para ' + move.to.toUpperCase() +
      (move.captured ? ' capturando ' + (PIECE_NAME[move.captured] || 'peça') : '') +
      ' (arquivo ' + fromFile + ').';
  };

  App.prototype.explainHint = function (fen, move, line) {
    var probe = new Chess(fen);
    var out = [];

    // 1) Mate disponível.
    if (line.mate !== null && line.mate !== undefined && line.mate > 0) {
      out.push('Existe xeque-mate forçado em até ' + Math.abs(line.mate) + ' lances. Priorize esta sequência.');
      return out;
    }

    // 2) Captura imediata.
    if (move.captured) {
      out.push('Aproveite uma oportunidade de captura: você elimina um ' + (PIECE_NAME[move.captured] || 'peça') +
        ' adversário sem perda imediata de material.');
    }

    // 3) Roque → segurança do rei.
    var isCastle = move.flags && (move.flags.indexOf('k') >= 0 || move.flags.indexOf('q') >= 0);
    if (isCastle) {
      out.push(move.flags.indexOf('k') >= 0
        ? 'Prepare o roque pequeno: coloque o rei em segurança e ative a torre.'
        : 'Faça o roque grande: proteja o rei e conecte as torres no centro.');
    }

    // 4) Xeque: aplica o lance numa cópia para checar a ameaça criada.
    var probeAfter = new Chess(fen);
    var applied = this.uciToMove(probeAfter, move.from + move.to + (move.promotion || ''));
    if (applied && probeAfter.in_check && probeAfter.in_check()) {
      out.push('Dê xeque: ganhe tempo e obrigue o adversário a responder.');
    }

    // 5) Desenvolvimento: peça sai da fileira inicial.
    var homeRanks = move.color === 'w' ? '1' : '8';
    if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === homeRanks) {
      out.push('Desenvolva uma peça: tire cavalos e bispos da posição inicial para aumentar a atividade.');
    }

    // 6) Controle do centro.
    var centerSquares = ['d4', 'e4', 'd5', 'e5'];
    if (centerSquares.indexOf(move.to) >= 0) {
      out.push('Controle o centro do tabuleiro: as casas d4, e4, d5 e e5 dão mais espaço e mobilidade.');
    }

    // 7) Rei em risco / defesa.
    var ownColor = move.color;
    var kingSquare = this.findKing(probe, ownColor);
    var kingProbe = new Chess(fen);
    if (kingProbe.in_check && kingProbe.in_check()) {
      out.push('Proteja seu rei: você está em xeque e precisa resolver a ameaça imediatamente.');
    } else if (kingSquare && this.kingIsExposed(kingSquare, ownColor)) {
      out.push('Proteja seu rei: ele ainda está no centro e exposto a ataques.');
    }

    // 8) Peão avançando (promoção).
    if (move.piece === 'p' && move.promotion) {
      out.push('Promova seu peão: a nova dama costuma decidir a partida.');
    }

    // 9) Situação geral.
    var cp = line.cp;
    if (cp !== null && cp !== undefined) {
      if (cp <= -120) {
        out.push('A posição está difícil: procure manter a estrutura de peões e evitar novas perdas de material.');
      } else if (cp >= 120) {
        out.push('Você está com vantagem: simplifique a posição trocando peças sem perder material.');
      }
    }

    // 10) Reforço genérico de proteção.
    if (this.isPieceUnderThreat(fen, move.to)) {
      out.push('Atenção: a casa de destino está atacada. Confirme que a troca é favorável antes de jogar.');
    }

    if (!out.length) {
      out.push('Melhore a coordenação das suas peças: aumente a atividade e evite criar fraquezas.');
    }

    // Remove duplicatas e limita a 4 mensagens.
    var seen = {};
    return out.filter(function (text) {
      if (seen[text]) return false;
      seen[text] = true;
      return true;
    }).slice(0, 4);
  };

  App.prototype.kingIsExposed = function (square, color) {
    var homeRank = color === 'w' ? '1' : '8';
    return square[1] === homeRank && (square[0] === 'e');
  };

  App.prototype.isPieceUnderThreat = function (fen, square) {
    // Após a jogada é a vez do adversário: verifica se a casa é atacada por ele.
    var probe = new Chess(fen);
    var piece = probe.get(square);
    if (!piece) return false;
    var enemy = piece.color === 'w' ? 'b' : 'w';
    // Truque simples: troca o lado a jogar e verifica ataques às casas legais.
    var parts = probe.fen().split(' ');
    parts[1] = enemy;
    parts[3] = '-';
    var test;
    try {
      test = new Chess(parts.join(' '));
    } catch (err) {
      return false;
    }
    var attacks = test.moves({ verbose: true }).filter(function (mv) { return mv.to === square; });
    return attacks.length > 0;
  };

  App.prototype.formatScore = function (line) {
    if (!line) return '—';
    if (line.mate !== null && line.mate !== undefined) {
      var prefix = line.mate > 0 ? '+' : '-';
      return prefix + 'M' + Math.abs(line.mate);
    }
    if (line.cp === null || line.cp === undefined) return '—';
    var value = line.cp / 100;
    return (value >= 0 ? '+' : '') + value.toFixed(2).replace('.', ',');
  };

  App.prototype.setTag = function (text, className) {
    this.el.analysisTag.className = 'tag' + (className ? ' ' + className : '');
    this.el.analysisTag.textContent = text;
  };

  App.prototype.setAnalysisPlaceholder = function (html) {
    this.el.analysisBody.innerHTML = '<p class="muted">' + html + '</p>';
    if (this.el.analysisTag.textContent === 'Dica') this.setTag('—', '');
  };

  App.prototype.analysePosition = function () {
    var self = this;
    if (this.paused) {
      this.setMiniStatus('Retome o jogo para analisar a posição');
      return;
    }

    this.setTag('analisando', '');
    var accepted = this.runAnalysis(function (res, fen) {
      self.presentAnalysis(res, fen);
    }, { depth: 15, movetime: 1400, multipv: 3 });

    if (!accepted) this.setMiniStatus('Aguarde: já existe uma análise em andamento');
  };

  App.prototype.presentAnalysis = function (res, fen) {
    if (!res) return;
    var self = this;
    var lines = res.lines || [];
    var probe = new Chess(fen);
    var body = this.el.analysisBody;
    body.innerHTML = '';

    var best = lines[0];
    var tagClass = 'is-good';
    var tagText = 'Equilibrado';

    if (best) {
      if (best.mate !== null && best.mate !== undefined) {
        tagText = best.mate > 0 ? 'Mate a favor das brancas' : 'Mate a favor das pretas';
        tagClass = 'is-mate';
      } else if (best.cp !== null && best.cp !== undefined) {
        if (best.cp > 120) { tagText = 'Brancas melhores'; tagClass = 'is-good'; }
        else if (best.cp < -120) { tagText = 'Pretas melhores'; tagClass = 'is-bad'; }
        else { tagText = 'Equilibrado'; tagClass = ''; }
      }
    }
    this.setTag(tagText, tagClass);

    var scoreBox = document.createElement('div');
    scoreBox.className = 'analysis-kv';
    scoreBox.innerHTML = '<span>Avaliação</span><span>' + (best ? this.formatScore(best) : '—') + '</span>';
    body.appendChild(scoreBox);

    // Material.
    var material = this.materialBalance(probe);
    var matRow = document.createElement('div');
    matRow.className = 'analysis-kv';
    var diff = material.w - material.b;
    matRow.innerHTML = '<span>Material (brancas − pretas)</span><span>' + (diff > 0 ? '+' : '') + diff + '</span>';
    body.appendChild(matRow);

    // Melhores lances.
    if (lines.length) {
      var title = document.createElement('p');
      title.className = 'muted';
      title.innerHTML = '<strong>Melhores lances</strong>';
      body.appendChild(title);

      var list = document.createElement('ul');
      list.className = 'analysis-list';
      lines.slice(0, 3).forEach(function (line, index) {
        var san = self.sanSequence(fen, line.pv, 3);
        if (!san) return;
        var li = document.createElement('li');
        var bullet = document.createElement('span');
        bullet.className = 'bullet';
        bullet.textContent = (index + 1) + '.';
        var span = document.createElement('span');
        span.innerHTML = '<strong>' + san + '</strong> · ' + self.formatScore(line);
        li.appendChild(bullet);
        li.appendChild(span);
        list.appendChild(li);
      });
      body.appendChild(list);
    }

    // Observações estratégicas.
    var notes = this.strategicNotes(probe, material);
    if (notes.length) {
      var notesTitle = document.createElement('p');
      notesTitle.className = 'muted';
      notesTitle.innerHTML = '<strong>Observações</strong>';
      body.appendChild(notesTitle);

      var notesList = document.createElement('ul');
      notesList.className = 'analysis-list';
      notes.forEach(function (text) {
        var li = document.createElement('li');
        var bullet = document.createElement('span');
        bullet.className = 'bullet';
        bullet.textContent = '◆';
        var span = document.createElement('span');
        span.textContent = text;
        li.appendChild(bullet);
        li.appendChild(span);
        notesList.appendChild(li);
      });
      body.appendChild(notesList);
    }

    var engineRow = document.createElement('div');
    engineRow.className = 'analysis-kv';
    engineRow.innerHTML = '<span>Motor</span><span>' + (res.engine === 'internal' ? 'IA interna' : 'Stockfish') +
      ' · profundidade ' + (best ? best.depth : '—') + '</span>';
    body.appendChild(engineRow);

    this.setMiniStatus(best ? 'Melhor lance: ' + this.sanSequence(fen, best.pv, 1) : 'Análise concluída');
    this.announce('Análise da posição: ' + tagText + '.');
  };

  App.prototype.materialBalance = function (probe) {
    var board = probe.board();
    var out = { w: 0, b: 0 };
    board.forEach(function (row) {
      row.forEach(function (sq) {
        if (!sq) return;
        out[sq.color] += PIECE_VALUE[sq.type] || 0;
      });
    });
    return out;
  };

  App.prototype.strategicNotes = function (probe, material) {
    var notes = [];
    var turn = probe.turn();

    if (probe.in_check && probe.in_check()) {
      notes.push('O rei das ' + (turn === 'w' ? 'brancas' : 'pretas') + ' está em xeque: a prioridade é resolver a ameaça.');
    }

    var diff = material.w - material.b;
    if (Math.abs(diff) >= 3) {
      notes.push('Diferença material de ' + Math.abs(diff) + ' ponto(s) a favor das ' + (diff > 0 ? 'brancas' : 'pretas') + '.');
    }

    // Peões centrais.
    var centerPawns = { w: 0, b: 0 };
    ['d4', 'e4'].forEach(function (sq) {
      var p = probe.get(sq);
      if (p && p.type === 'p') centerPawns[p.color] += 1;
    });
    ['d5', 'e5'].forEach(function (sq) {
      var p = probe.get(sq);
      if (p && p.type === 'p') centerPawns[p.color] += 1;
    });
    if (centerPawns.w > centerPawns.b) notes.push('As brancas controlam mais casas centrais — tente contestar com peões ou peças.');
    else if (centerPawns.b > centerPawns.w) notes.push('As pretas ocupam mais o centro — busque contrajogo nas alas.');

    // Desenvolvimento.
    var developed = { w: 0, b: 0 };
    probe.board().forEach(function (row, r) {
      row.forEach(function (sq) {
        if (!sq) return;
        if (sq.type !== 'n' && sq.type !== 'b') return;
        var homeRow = sq.color === 'w' ? 7 : 0;
        if (r !== homeRow) developed[sq.color] += 1;
      });
    });
    var sideToMove = turn;
    var mine = developed[sideToMove];
    if (mine < 2) notes.push('Ainda há peças menores na posição inicial: desenvolver cavalos e bispos ganha tempo e atividade.');

    // Segurança do rei.
    var kingSq = this.findKing(probe, turn);
    if (kingSq && this.kingIsExposed(kingSq, turn)) {
      notes.push('O rei no centro é um alvo: considere o roque assim que possível.');
    }

    // Peões isolados/dobrados é análise avançada; aqui priorizamos o essencial.
    if (!notes.length) notes.push('A posição está equilibrada: melhore a peça menos ativa e evite criar fraquezas permanentes.');

    return notes.slice(0, 4);
  };

  /* ------------------------------------------------------------- promoção de peão */
  App.prototype.openPromotion = function (from, to) {
    var self = this;
    var color = this.playerColor;
    this.pendingPromotion = { from: from, to: to };

    this.el.promoModal.hidden = false;
    var grid = this.el.promoGrid;
    grid.innerHTML = '';
    ['q', 'r', 'b', 'n'].forEach(function (type) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      var img = document.createElement('img');
      img.src = 'assets/pieces/' + color + type.toUpperCase() + '.svg';
      img.alt = PIECE_NAME[type];
      var label = document.createElement('span');
      label.textContent = capitalise(PIECE_NAME[type]);
      btn.appendChild(img);
      btn.appendChild(label);
      btn.addEventListener('click', function () {
        var pending = self.pendingPromotion;
        self.pendingPromotion = null;
        self.el.promoModal.hidden = true;
        if (!pending) return;
        self.attemptMove(pending.from, pending.to, type);
      });
      grid.appendChild(btn);
    });

    var first = grid.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  };

  App.prototype.cancelPromotion = function () {
    this.pendingPromotion = null;
    this.el.promoModal.hidden = true;
    this.clearSelection();
  };

  /* ------------------------------------------------------------------- inicialização */
  function boot() {
    var app = new App();
    global.chessApp = app;
    app.init();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : self);
