/* ==========================================================================
   sound.js — efeitos sonoros sintetizados com Web Audio API
   (nenhum arquivo binário necessário; o contexto só é criado após um gesto
   do usuário, respeitando as políticas de autoplay dos navegadores)
   ========================================================================== */
(function (global) {
  'use strict';

  var ctx = null;
  var enabled = true;

  function ensureContext() {
    if (ctx) return ctx;
    var AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
    } catch (err) {
      ctx = null;
    }
    return ctx;
  }

  function tone(options) {
    if (!enabled) return;
    var audio = ensureContext();
    if (!audio) return;
    if (audio.state === 'suspended' && audio.resume) {
      audio.resume().catch(function () { /* ignora bloqueios de autoplay */ });
    }

    var now = audio.currentTime + (options.delay || 0);
    var osc = audio.createOscillator();
    var gain = audio.createGain();

    osc.type = options.type || 'sine';
    osc.frequency.setValueAtTime(options.freq, now);
    if (options.to) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, options.to), now + options.duration);
    }

    var peak = options.gain === undefined ? 0.16 : options.gain;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + options.duration + 0.02);
  }

  function noise(options) {
    if (!enabled) return;
    var audio = ensureContext();
    if (!audio) return;
    try {
      var duration = options.duration || 0.12;
      var frames = Math.floor(audio.sampleRate * duration);
      var buffer = audio.createBuffer(1, frames, audio.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < frames; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, 2.5);
      }
      var src = audio.createBufferSource();
      var filter = audio.createBiquadFilter();
      var gain = audio.createGain();
      filter.type = 'bandpass';
      filter.frequency.value = options.freq || 1200;
      filter.Q.value = 0.8;
      gain.gain.value = options.gain === undefined ? 0.2 : options.gain;
      src.buffer = buffer;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(audio.destination);
      src.start(audio.currentTime);
    } catch (err) {
      /* ignora falhas de áudio */
    }
  }

  var Sound = {
    setEnabled: function (value) {
      enabled = !!value;
      // O contexto só é criado após um gesto do usuário (unlock),
      // evitando avisos de autoplay do navegador.
    },

    isEnabled: function () { return enabled; },

    /** Desbloqueia o contexto após o primeiro clique/toque. */
    unlock: function () {
      // Não cria o contexto antes de um gesto real do usuário; apenas
      // retoma um contexto já existente que o navegador tenha suspenso.
      if (!ctx) return;
      if (ctx.state === 'suspended' && ctx.resume) {
        ctx.resume().catch(function () {});
      }
    },

    move: function () {
      tone({ type: 'triangle', freq: 320, to: 190, duration: 0.09, gain: 0.15 });
    },

    capture: function () {
      noise({ freq: 900, gain: 0.24, duration: 0.14 });
      tone({ type: 'sawtooth', freq: 180, to: 90, duration: 0.14, gain: 0.12 });
    },

    castle: function () {
      tone({ type: 'triangle', freq: 280, to: 200, duration: 0.09, gain: 0.13 });
      tone({ type: 'triangle', freq: 300, to: 215, duration: 0.1, gain: 0.12, delay: 0.09 });
    },

    check: function () {
      tone({ type: 'square', freq: 620, duration: 0.1, gain: 0.09 });
      tone({ type: 'square', freq: 830, duration: 0.14, gain: 0.08, delay: 0.1 });
    },

    promote: function () {
      [520, 660, 780, 990].forEach(function (freq, i) {
        tone({ type: 'sine', freq: freq, duration: 0.15, gain: 0.1, delay: i * 0.07 });
      });
    },

    win: function () {
      [523, 659, 784, 1047].forEach(function (freq, i) {
        tone({ type: 'sine', freq: freq, duration: 0.26, gain: 0.13, delay: i * 0.11 });
      });
    },

    lose: function () {
      [392, 330, 262, 196].forEach(function (freq, i) {
        tone({ type: 'sine', freq: freq, duration: 0.3, gain: 0.12, delay: i * 0.13 });
      });
    },

    draw: function () {
      [440, 392].forEach(function (freq, i) {
        tone({ type: 'sine', freq: freq, duration: 0.32, gain: 0.11, delay: i * 0.16 });
      });
    },

    illegal: function () {
      tone({ type: 'sine', freq: 150, to: 110, duration: 0.1, gain: 0.1 });
    },

    select: function () {
      tone({ type: 'sine', freq: 460, duration: 0.045, gain: 0.05 });
    },

    hint: function () {
      tone({ type: 'sine', freq: 700, to: 900, duration: 0.12, gain: 0.07 });
    }
  };

  global.Sound = Sound;
})(typeof window !== 'undefined' ? window : self);
