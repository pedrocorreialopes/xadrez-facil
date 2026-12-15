/* ==========================================================================
   board-view.js — renderização do tabuleiro, destaques e arrastar/soltar
   Responsabilidade exclusiva de DOM: recebe posições e emite eventos.
   ========================================================================== */
(function (global) {
  'use strict';

  var FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  function pieceSrc(type, color) {
    return 'assets/pieces/' + color + type.toUpperCase() + '.svg';
  }

  function BoardView(options) {
    this.boardEl = options.board;
    this.squaresEl = options.squares;
    this.piecesEl = options.pieces;
    this.ranksEl = options.ranks;
    this.filesEl = options.files;

    this.orientation = 'w';
    this.pieceEls = new Map();
    this.squareEls = Object.create(null);

    this.onSquareActivate = options.onSquareActivate || function () {};
    this.onMoveAttempt = options.onMoveAttempt || function () {};
    this.isDraggable = options.isDraggable || function () { return false; };
    this.canInteract = options.canInteract || function () { return false; };

    this.drag = null;
    this._timeouts = [];

    this.buildCoords();
    this.buildSquares();
    this.bindPointer();
  }

  BoardView.prototype.buildCoords = function () {
    var self = this;
    this.ranksEl.innerHTML = '';
    this.filesEl.innerHTML = '';
    for (var i = 0; i < 8; i++) {
      var r = document.createElement('span');
      r.textContent = String(8 - i);
      r.dataset.rank = String(8 - i);
      this.ranksEl.appendChild(r);

      var f = document.createElement('span');
      f.textContent = FILES[i].toUpperCase();
      f.dataset.file = FILES[i];
      this.filesEl.appendChild(f);
    }
    this.coordRanks = Array.prototype.slice.call(this.ranksEl.children);
    this.coordFiles = Array.prototype.slice.call(this.filesEl.children);
    this.updateCoords();
  };

  BoardView.prototype.updateCoords = function () {
    var white = this.orientation === 'w';
    this.coordRanks.forEach(function (el, i) {
      el.textContent = String(white ? 8 - i : i + 1);
    });
    this.coordFiles.forEach(function (el, i) {
      el.textContent = (white ? FILES[i] : FILES[7 - i]).toUpperCase();
    });
  };

  BoardView.prototype.squareOrder = function () {
    // Ordem de leitura do grid (8x8), começando no canto superior esquerdo.
    var order = [];
    var white = this.orientation === 'w';
    for (var row = 0; row < 8; row++) {
      for (var col = 0; col < 8; col++) {
        var file = white ? col : 7 - col;
        var rank = white ? 8 - row : row + 1;
        order.push(FILES[file] + rank);
      }
    }
    return order;
  };

  BoardView.prototype.buildSquares = function () {
    var self = this;
    this.squaresEl.innerHTML = '';
    this.squareEls = Object.create(null);
    this.squareOrder().forEach(function (sq) {
      var el = document.createElement('div');
      var fileIdx = FILES.indexOf(sq[0]);
      var rank = parseInt(sq[1], 10);
      var isLight = (fileIdx + rank) % 2 === 1;
      el.className = 'sq ' + (isLight ? 'light' : 'dark');
      el.dataset.square = sq;
      el.setAttribute('role', 'gridcell');
      el.setAttribute('aria-label', sq.toUpperCase());
      var dot = document.createElement('span');
      dot.className = 'target-dot';
      el.appendChild(dot);
      self.squaresEl.appendChild(el);
      self.squareEls[sq] = el;
    });
  };

  BoardView.prototype.setOrientation = function (orientation) {
    if (orientation !== 'w' && orientation !== 'b') return;
    if (orientation === this.orientation) return;
    this.orientation = orientation;
    this.piecesEl.classList.add('no-anim');
    this.buildSquares();
    this.updateCoords();
    var self = this;
    // Reposiciona as peças existentes para a nova orientação.
    this.pieceEls.forEach(function (el, sq) {
      self.positionPiece(el, sq, true);
    });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        self.piecesEl.classList.remove('no-anim');
      });
    });
  };

  /** Percentuais de posição para uma casa, respeitando a orientação. */
  BoardView.prototype.coordsFor = function (square) {
    var file = FILES.indexOf(square[0]);
    var rank = parseInt(square[1], 10);
    var col = this.orientation === 'w' ? file : 7 - file;
    var row = this.orientation === 'w' ? 8 - rank : rank - 1;
    return { left: col * 12.5, top: row * 12.5 };
  };

  BoardView.prototype.positionPiece = function (el, square, instant) {
    var pos = this.coordsFor(square);
    if (instant) {
      var prev = el.style.transition;
      el.style.transition = 'none';
      el.style.left = pos.left + '%';
      el.style.top = pos.top + '%';
      void el.offsetWidth;
      el.style.transition = prev;
      return;
    }
    el.style.left = pos.left + '%';
    el.style.top = pos.top + '%';
  };

  BoardView.prototype.createPiece = function (type, color, square) {
    var el = document.createElement('div');
    el.className = 'piece';
    el.dataset.square = square;
    el.dataset.type = type;
    el.dataset.color = color;
    var img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.src = pieceSrc(type, color);
    el.appendChild(img);
    el._type = type;
    el._color = color;
    el._sq = square;
    var pos = this.coordsFor(square);
    el.style.left = pos.left + '%';
    el.style.top = pos.top + '%';
    this.piecesEl.appendChild(el);
    this.pieceEls.set(square, el);
    return el;
  };

  BoardView.prototype.setPieceVisual = function (el, type, color) {
    if (el._type === type && el._color === color) return;
    el._type = type;
    el._color = color;
    el.dataset.type = type;
    el.dataset.color = color;
    var img = el.firstElementChild;
    if (img) img.src = pieceSrc(type, color);
  };

  BoardView.prototype.removeLater = function (el, delay) {
    var self = this;
    var t = setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      self._timeouts = self._timeouts.filter(function (id) { return id !== t; });
    }, delay || 160);
    this._timeouts.push(t);
  };

  /**
   * Renderiza uma posição.
   * @param {Object} pieces  mapa casa -> {type, color}
   * @param {Object} opts    {moved, instant}
   */
  BoardView.prototype.render = function (pieces, opts) {
    opts = opts || {};
    var self = this;
    var instant = !!opts.instant;

    if (instant) {
      this.piecesEl.classList.add('no-anim');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { self.piecesEl.classList.remove('no-anim'); });
      });
    }

    if (opts.moved) this.animateMove(pieces, opts.moved, instant);

    var seen = Object.create(null);

    Object.keys(pieces).forEach(function (sq) {
      var p = pieces[sq];
      if (!p) return;
      var el = self.pieceEls.get(sq);
      if (el) {
        self.setPieceVisual(el, p.type, p.color);
        seen[sq] = true;
        return;
      }
      self.createPiece(p.type, p.color, sq);
      seen[sq] = true;
    });

    Array.from(this.pieceEls.keys()).forEach(function (sq) {
      if (seen[sq]) return;
      var el = self.pieceEls.get(sq);
      self.pieceEls.delete(sq);
      if (!el) return;
      el.classList.add('captured-out');
      self.removeLater(el, instant ? 40 : 170);
    });

    // Sincroniza as atribuições casa/peça nos elementos restantes.
    this.pieceEls.forEach(function (el, sq) { el.dataset.square = sq; });
  };

  BoardView.prototype.animateMove = function (pieces, mv, instant) {
    var self = this;
    var el = this.pieceEls.get(mv.from);
    if (!el) return;

    this.pieceEls.delete(mv.from);

    // Captura: remove a peça do destino (ou do peão en passant).
    if (mv.captured) {
      var capSquare = mv.flags && mv.flags.indexOf('e') >= 0
        ? mv.to[0] + mv.from[1]
        : mv.to;
      var capEl = this.pieceEls.get(capSquare);
      if (capEl) {
        this.pieceEls.delete(capSquare);
        capEl.classList.add('captured-out');
        this.removeLater(capEl, instant ? 40 : 170);
      }
    }

    // Roque: move também a torre.
    if (mv.flags && (mv.flags.indexOf('k') >= 0 || mv.flags.indexOf('q') >= 0)) {
      var kingSide = mv.flags.indexOf('k') >= 0;
      var rank = mv.from[1];
      var rookFrom = (kingSide ? 'h' : 'a') + rank;
      var rookTo = (kingSide ? 'f' : 'd') + rank;
      var rookEl = this.pieceEls.get(rookFrom);
      if (rookEl) {
        this.pieceEls.delete(rookFrom);
        this.pieceEls.set(rookTo, rookEl);
        rookEl._sq = rookTo;
        this.positionPiece(rookEl, rookTo, instant);
      }
    }

    var target = pieces[mv.to];
    if (target) this.setPieceVisual(el, target.type, target.color);

    this.pieceEls.set(mv.to, el);
    el._sq = mv.to;
    // Se for promoção, a imagem é trocada após a animação de deslocamento.
    if (mv.promotion) {
      var img = el.firstElementChild;
      var src = pieceSrc(mv.promotion, mv.color);
      if (img) img.src = src;
    }
    this.positionPiece(el, mv.to, instant);
  };

  BoardView.prototype.applyHighlights = function (state) {
    var self = this;
    state = state || {};
    var legal = state.legal || {};
    var selected = state.selected || null;
    var lastMove = state.lastMove || null;
    var checkSquare = state.checkSquare || null;
    var hint = state.hint || null;

    Object.keys(this.squareEls).forEach(function (sq) {
      var el = self.squareEls[sq];
      el.classList.remove('selected', 'last-move', 'check', 'capture-hint', 'hint-from', 'hint-to');
      el.classList.remove('legal');
    });

    if (lastMove) {
      if (this.squareEls[lastMove.from]) this.squareEls[lastMove.from].classList.add('last-move');
      if (this.squareEls[lastMove.to]) this.squareEls[lastMove.to].classList.add('last-move');
    }

    if (selected && this.squareEls[selected]) {
      this.squareEls[selected].classList.add('selected');
    }

    if (checkSquare && this.squareEls[checkSquare]) {
      this.squareEls[checkSquare].classList.add('check');
    }

    Object.keys(legal).forEach(function (sq) {
      var el = self.squareEls[sq];
      if (!el) return;
      el.classList.add('legal');
      if (legal[sq] && legal[sq].capture) el.classList.add('capture-hint');
    });

    if (hint) {
      if (this.squareEls[hint.from]) this.squareEls[hint.from].classList.add('hint-from');
      if (this.squareEls[hint.to]) this.squareEls[hint.to].classList.add('hint-to');
    }
  };

  BoardView.prototype.squareFromPoint = function (clientX, clientY) {
    var rect = this.boardEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var x = (clientX - rect.left) / rect.width;
    var y = (clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    var col = Math.min(7, Math.floor(x * 8));
    var row = Math.min(7, Math.floor(y * 8));
    var white = this.orientation === 'w';
    var file = white ? col : 7 - col;
    var rank = white ? 8 - row : row + 1;
    return FILES[file] + rank;
  };

  BoardView.prototype.bindPointer = function () {
    var self = this;

    this.boardEl.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      var square = self.squareFromPoint(event.clientX, event.clientY);
      if (!square) return;
      if (!self.canInteract()) return;
      event.preventDefault();

      var draggable = self.isDraggable(square);
      self.onSquareActivate(square, { fromPointer: true });

      if (!draggable) return;

      var el = self.pieceEls.get(square);
      if (!el) return;

      var rect = self.boardEl.getBoundingClientRect();
      self.drag = {
        pointerId: event.pointerId,
        from: square,
        el: el,
        rect: rect,
        startX: event.clientX,
        startY: event.clientY,
        moved: false
      };
      try { self.boardEl.setPointerCapture(event.pointerId); } catch (err) { /* ignora */ }
    });

    this.boardEl.addEventListener('pointermove', function (event) {
      var drag = self.drag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      var dx = event.clientX - drag.startX;
      var dy = event.clientY - drag.startY;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.el.classList.add('dragging', 'lifted');
        drag.el.style.transition = 'none';
        self.boardEl.classList.add('dragging');
        drag.el.style.zIndex = 30;
      }
      var size = drag.rect.width / 8;
      var left = event.clientX - drag.rect.left - size / 2;
      var top = event.clientY - drag.rect.top - size / 2;
      drag.el.style.left = left + 'px';
      drag.el.style.top = top + 'px';
    });

    function endDrag(event) {
      var drag = self.drag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      self.drag = null;
      self.boardEl.classList.remove('dragging');
      drag.el.classList.remove('dragging', 'lifted');
      drag.el.style.zIndex = '';
      drag.el.style.transition = '';

      var target = self.squareFromPoint(event.clientX, event.clientY);
      if (drag.moved && target && target !== drag.from) {
        drag.el.classList.add('no-anim');
        self.positionPiece(drag.el, drag.from, true);
        drag.el.classList.remove('no-anim');
        self.onMoveAttempt(drag.from, target);
      } else {
        self.positionPiece(drag.el, drag.from, false);
      }
      try { self.boardEl.releasePointerCapture(event.pointerId); } catch (err) { /* ignora */ }
    }

    this.boardEl.addEventListener('pointerup', endDrag);
    this.boardEl.addEventListener('pointercancel', function (event) {
      var drag = self.drag;
      if (!drag) return;
      self.drag = null;
      self.boardEl.classList.remove('dragging');
      drag.el.classList.remove('dragging', 'lifted');
      drag.el.style.zIndex = '';
      drag.el.style.transition = '';
      self.positionPiece(drag.el, drag.from, false);
    });
  };

  /** Cancela visualmente um arraste pendente (ex.: ao pausar). */
  BoardView.prototype.cancelDrag = function () {
    var drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.boardEl.classList.remove('dragging');
    drag.el.classList.remove('dragging', 'lifted');
    drag.el.style.zIndex = '';
    drag.el.style.transition = '';
    this.positionPiece(drag.el, drag.from, false);
  };

  global.BoardView = BoardView;
})(typeof window !== 'undefined' ? window : self);
