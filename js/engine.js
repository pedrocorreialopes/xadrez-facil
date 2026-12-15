/* ==========================================================================
   engine.js — gerenciamento da IA (Stockfish em Web Worker) com fallback
   Protocolo UCI; a força de jogo varia por nível (Skill Level + profundidade
   + escolha ponderada entre linhas para os níveis mais fracos).
   ========================================================================== */
(function (global) {
  'use strict';

  var WORKER_URL = 'js/vendor/stockfish.js';

  /** Perfis de dificuldade. */
  var LEVELS = {
    iniciante:     { index: 1, label: 'Iniciante',     skill: 0,  depth: 2,  movetime: 220,  multipv: 3, weakPick: 0.55 },
    facil:         { index: 2, label: 'Fácil',         skill: 4,  depth: 3,  movetime: 320,  multipv: 3, weakPick: 0.34 },
    intermediario: { index: 3, label: 'Intermediário', skill: 9,  depth: 6,  movetime: 520,  multipv: 2, weakPick: 0.14 },
    avancado:      { index: 4, label: 'Avançado',      skill: 15, depth: 10, movetime: 950,  multipv: 1, weakPick: 0.04 },
    especialista:  { index: 5, label: 'Especialista',  skill: 20, depth: 15, movetime: 1500, multipv: 1, weakPick: 0 }
  };

  var SPEED_SCALE = { rapido: 0.55, normal: 1, pensativo: 1.9 };

  function getLevel(key) {
    return LEVELS[key] || LEVELS.intermediario;
  }

  /* ---------------------------------------------------------------------- */
  /* Motor interno de reserva (JS puro). Usado apenas se o Worker não puder  */
  /* ser carregado, garantindo que o jogo continue funcional.               */
  /* ---------------------------------------------------------------------- */
  var PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  var PST = {
    p: [[0, 0, 0, 0, 0, 0, 0, 0],
        [50, 50, 50, 50, 50, 50, 50, 50],
        [10, 10, 20, 30, 30, 20, 10, 10],
        [5, 5, 10, 25, 25, 10, 5, 5],
        [0, 0, 0, 20, 20, 0, 0, 0],
        [5, -5, -10, 0, 0, -10, -5, 5],
        [5, 10, 10, -20, -20, 10, 10, 5],
        [0, 0, 0, 0, 0, 0, 0, 0]],
    n: [[-50, -40, -30, -30, -30, -30, -40, -50],
        [-40, -20, 0, 0, 0, 0, -20, -40],
        [-30, 0, 10, 15, 15, 10, 0, -30],
        [-30, 5, 15, 20, 20, 15, 5, -30],
        [-30, 0, 15, 20, 20, 15, 0, -30],
        [-30, 5, 10, 15, 15, 10, 5, -30],
        [-40, -20, 0, 5, 5, 0, -20, -40],
        [-50, -40, -30, -30, -30, -30, -40, -50]],
    b: [[-20, -10, -10, -10, -10, -10, -10, -20],
        [-10, 0, 0, 0, 0, 0, 0, -10],
        [-10, 0, 5, 10, 10, 5, 0, -10],
        [-10, 5, 5, 10, 10, 5, 5, -10],
        [-10, 0, 10, 10, 10, 10, 0, -10],
        [-10, 10, 10, 10, 10, 10, 10, -10],
        [-10, 5, 0, 0, 0, 0, 5, -10],
        [-20, -10, -10, -10, -10, -10, -10, -20]],
    r: [[0, 0, 0, 0, 0, 0, 0, 0],
        [5, 10, 10, 10, 10, 10, 10, 5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [0, 0, 0, 5, 5, 0, 0, 0]],
    q: [[-20, -10, -10, -5, -5, -10, -10, -20],
        [-10, 0, 0, 0, 0, 0, 0, -10],
        [-10, 0, 5, 5, 5, 5, 0, -10],
        [-5, 0, 5, 5, 5, 5, 0, -5],
        [0, 0, 5, 5, 5, 5, 0, -5],
        [-10, 5, 5, 5, 5, 5, 0, -10],
        [-10, 0, 5, 0, 0, 0, 0, -10],
        [-20, -10, -10, -5, -5, -10, -10, -20]],
    k: [[-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-20, -30, -30, -40, -40, -30, -30, -20],
        [-10, -20, -20, -20, -20, -20, -20, -10],
        [20, 20, 0, 0, 0, 0, 20, 20],
        [20, 30, 10, 0, 0, 10, 30, 20]]
  };

  function evaluateBoard(board) {
    var score = 0;
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var piece = board[r][c];
        if (!piece) continue;
        var row = piece.color === 'w' ? r : 7 - r;
        var table = PST[piece.type] || PST.p;
        var pst = table[row] ? table[row][c] : 0;
        var value = PIECE_VALUE[piece.type] + pst;
        score += piece.color === 'w' ? value : -value;
      }
    }
    return score;
  }

  function InternalEngine() {
    this.name = 'internal';
  }

  InternalEngine.prototype.search = function (fen, opts) {
    opts = opts || {};
    var depth = Math.max(1, Math.min(4, opts.depth || 2));
    var game = new global.Chess(fen);
    var self = this;

    return new Promise(function (resolve) {
      // Executa de forma assíncrona para não bloquear a interface.
      setTimeout(function () {
        var best = self._root(game, depth);
        resolve({
          bestmove: best.move ? best.move.from + best.move.to + (best.move.promotion || '') : null,
          score: best.score,
          mate: null,
          depth: depth,
          lines: best.lines || [],
          engine: 'internal'
        });
      }, 30);
    });
  };

  InternalEngine.prototype._root = function (game, depth) {
    var moves = game.moves({ verbose: true });
    if (!moves.length) return { move: null, score: 0, lines: [] };
    var sign = game.turn() === 'w' ? 1 : -1;
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
      var mv = moves[i];
      game.move(mv);
      var score = -this._negamax(game, depth - 1, -100000, 100000, game.turn() === 'w' ? 1 : -1);
      game.undo();
      scored.push({ move: mv, score: score * sign });
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    return { move: scored[0].move, score: scored[0].score, lines: scored.slice(0, 3) };
  };

  InternalEngine.prototype._negamax = function (game, depth, alpha, beta, sign) {
    if (game.game_over()) {
      if (game.in_checkmate()) return -90000 + (3 - depth);
      return 0;
    }
    if (depth === 0) return evaluateBoard(game.board()) * sign;

    var moves = game.moves({ verbose: true });
    // Ordena capturas primeiro para melhorar a poda alfa-beta.
    moves.sort(function (a, b) {
      var av = a.captured ? PIECE_VALUE[a.captured] : 0;
      var bv = b.captured ? PIECE_VALUE[b.captured] : 0;
      return bv - av;
    });

    var best = -100000;
    for (var i = 0; i < moves.length; i++) {
      game.move(moves[i]);
      var score = -this._negamax(game, depth - 1, -beta, -alpha, game.turn() === 'w' ? 1 : -1);
      game.undo();
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  };

  /* ---------------------------------------------------------------------- */
  /* Stockfish                                                              */
  /* ---------------------------------------------------------------------- */
  function Engine() {
    this.worker = null;
    this.ready = false;
    this.failed = false;
    this.fallback = new InternalEngine();
    this.pending = null;
    this.queue = Promise.resolve();
    this.lastInfo = null;
    this._initPromise = null;
  }

  Engine.prototype.init = function () {
    if (this._initPromise) return this._initPromise;
    var self = this;

    this._initPromise = new Promise(function (resolve) {
      if (typeof Worker === 'undefined') {
        self.failed = true;
        resolve(false);
        return;
      }

      var url;
      try {
        url = new URL(WORKER_URL, document.baseURI).href;
      } catch (err) {
        url = WORKER_URL;
      }

      var settled = false;
      var worker;
      try {
        worker = new Worker(url);
      } catch (err) {
        self.failed = true;
        resolve(false);
        return;
      }
      self.worker = worker;

      function finish(ok) {
        if (settled) return;
        settled = true;
        self.ready = ok;
        self.failed = !ok;
        resolve(ok);
      }

      var timeout = setTimeout(function () { finish(false); }, 12000);

      worker.onerror = function () {
        clearTimeout(timeout);
        finish(false);
      };

      worker.onmessage = function (event) {
        var line = String(event.data == null ? '' : event.data).replace(/\0/g, '').trim();
        if (!line) return;

        if (line === 'uciok') {
          // Este build (single-thread, multi-variant) trava se Hash/Threads
          // forem reenviados no handshake: apenas confirmamos a prontidão.
          self._send('isready');
          return;
        }
        if (line === 'readyok') {
          clearTimeout(timeout);
          finish(true);
          return;
        }
        self._handleLine(line);
      };

      self._send('uci');
    });

    return this._initPromise;
  };

  Engine.prototype._send = function (cmd) {
    if (!this.worker) return;
    try {
      this.worker.postMessage(cmd);
    } catch (err) {
      /* ignora */
    }
  };

  Engine.prototype._handleLine = function (line) {
    var pending = this.pending;
    if (!pending) return;

    if (line.indexOf('info ') === 0) {
      if (line.indexOf(' score ') < 0 || line.indexOf(' pv ') < 0) return;
      var parsed = parseInfo(line);
      if (!parsed) return;
      if (!pending.lines[parsed.multipv] || parsed.depth >= pending.lines[parsed.multipv].depth) {
        pending.lines[parsed.multipv] = parsed;
      }
      if (pending.onInfo) pending.onInfo(parsed);
      return;
    }

    if (line.indexOf('bestmove') === 0) {
      var bestmove = line.split(/\s+/)[1];
      this.pending = null;
      var lines = [];
      Object.keys(pending.lines).forEach(function (k) { lines.push(pending.lines[k]); });
      lines.sort(function (a, b) {
        if (a.multipv !== b.multipv) return a.multipv - b.multipv;
        return b.depth - a.depth;
      });
      pending.resolve({
        bestmove: bestmove && bestmove !== '(none)' ? bestmove : null,
        lines: lines,
        engine: 'stockfish'
      });
    }
  };

  function parseInfo(line) {
    var depthMatch = /depth (\d+)/.exec(line);
    var multipvMatch = /multipv (\d+)/.exec(line);
    var cpMatch = /score cp (-?\d+)/.exec(line);
    var mateMatch = /score mate (-?\d+)/.exec(line);
    var pvMatch = / pv (.+)$/.exec(line);
    if (!pvMatch) return null;
    var moves = pvMatch[1].trim().split(/\s+/).filter(Boolean);
    return {
      depth: depthMatch ? parseInt(depthMatch[1], 10) : 0,
      multipv: multipvMatch ? parseInt(multipvMatch[1], 10) : 1,
      cp: cpMatch ? parseInt(cpMatch[1], 10) : null,
      mate: mateMatch ? parseInt(mateMatch[1], 10) : null,
      pv: moves
    };
  }

  /** Executa uma busca serializada no Worker. */
  Engine.prototype._search = function (fen, opts) {
    var self = this;
    var run = function () {
      return new Promise(function (resolve, reject) {
        if (self.failed || !self.ready || !self.worker) {
          reject(new Error('engine-unavailable'));
          return;
        }

        var finished = false;
        var timer = setTimeout(function () {
          if (finished) return;
          finished = true;
          self._send('stop');
          self.pending = null;
          reject(new Error('engine-timeout'));
        }, opts.hardTimeout || 20000);

        self.pending = {
          lines: {},
          onInfo: opts.onInfo,
          resolve: function (result) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            resolve(result);
          }
        };

        self._send('position fen ' + fen);
        if (opts.multipv > 1) {
          self._send('setoption name MultiPV value ' + opts.multipv);
        } else {
          self._send('setoption name MultiPV value 1');
        }
        if (opts.skill !== undefined) {
          self._send('setoption name Skill Level value ' + opts.skill);
        }
        var go = 'go';
        if (opts.depth) go += ' depth ' + opts.depth;
        if (opts.movetime) go += ' movetime ' + opts.movetime;
        self._send(go);
      });
    };

    // Serializa: cada busca espera a anterior terminar.
    var next = this.queue.then(run, run);
    this.queue = next.catch(function () {});
    return next;
  };

  Engine.prototype.newGame = function () {
    this._send('ucinewgame');
    this._send('isready');
  };

  /**
   * Jogada do computador para um nível.
   * @returns {Promise<{uci, score, mate, depth, lines}>}
   */
  Engine.prototype.getMove = function (fen, levelKey, speedKey) {
    var level = getLevel(levelKey);
    var scale = SPEED_SCALE[speedKey] || 1;
    var opts = {
      skill: level.skill,
      depth: level.depth,
      movetime: Math.round(level.movetime * scale),
      multipv: level.multipv,
      hardTimeout: 25000
    };
    var sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    var self = this;

    return this._search(fen, opts).then(function (result) {
      var lines = result.lines.filter(function (l) { return l.pv && l.pv.length; });
      var chosen = lines[0] || null;

      // Níveis fracos: às vezes escolhe uma linha inferior, simulando erro humano.
      if (level.weakPick > 0 && lines.length > 1 && Math.random() < level.weakPick) {
        var pool = lines.slice(1);
        chosen = pool[Math.floor(Math.random() * pool.length)];
      }

      return {
        uci: chosen ? chosen.pv[0] : result.bestmove,
        score: chosen ? (chosen.cp !== null ? chosen.cp * sign : null) : null,
        mate: chosen ? (chosen.mate !== null ? chosen.mate * sign : null) : null,
        depth: chosen ? chosen.depth : 0,
        lines: lines.map(function (l) {
          return {
            uci: l.pv[0],
            cp: l.cp !== null ? l.cp * sign : null,
            mate: l.mate !== null ? l.mate * sign : null,
            depth: l.depth,
            pv: l.pv
          };
        }),
        engine: result.engine
      };
    }).catch(function () {
      // Reserva: motor interno em JS.
      return self.fallback.search(fen, { depth: Math.min(3, Math.max(1, level.depth - 2)) }).then(function (res) {
        return {
          uci: res.bestmove,
          score: res.score,
          mate: null,
          depth: res.depth,
          lines: [{ uci: res.bestmove, cp: res.score, mate: null, depth: res.depth, pv: [res.bestmove] }],
          engine: 'internal'
        };
      });
    });
  };

  /** Análise completa (dica e "Analisar posição"), sempre em força máxima. */
  Engine.prototype.analyse = function (fen, opts) {
    opts = opts || {};
    var sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    var self = this;
    var request = {
      skill: 20,
      depth: opts.depth || 13,
      movetime: opts.movetime || 1100,
      multipv: opts.multipv || 3,
      hardTimeout: 25000,
      onInfo: opts.onInfo
    };

    return this._search(fen, request).then(function (result) {
      var lines = result.lines.filter(function (l) { return l.pv && l.pv.length; }).map(function (l) {
        return {
          uci: l.pv[0],
          cp: l.cp !== null ? l.cp * sign : null,
          mate: l.mate !== null ? l.mate * sign : null,
          depth: l.depth,
          pv: l.pv
        };
      });
      return { lines: lines, engine: result.engine };
    }).catch(function () {
      return self.fallback.search(fen, { depth: 3 }).then(function (res) {
        var lines = (res.lines || []).map(function (l) {
          return {
            uci: l.move.from + l.move.to + (l.move.promotion || ''),
            cp: l.score,
            mate: null,
            depth: res.depth,
            pv: [l.move.from + l.move.to]
          };
        });
        if (!lines.length && res.bestmove) {
          lines = [{ uci: res.bestmove, cp: res.score, mate: null, depth: res.depth, pv: [res.bestmove] }];
        }
        return { lines: lines, engine: 'internal' };
      });
    });
  };

  Engine.prototype.stop = function () {
    if (this.pending) {
      this._send('stop');
    }
  };

  Engine.prototype.destroy = function () {
    if (this.worker) {
      try { this.worker.terminate(); } catch (err) { /* ignora */ }
      this.worker = null;
    }
    this.ready = false;
  };

  global.ChessEngine = {
    Engine: Engine,
    InternalEngine: InternalEngine,
    LEVELS: LEVELS,
    getLevel: getLevel
  };
})(typeof window !== 'undefined' ? window : self);
