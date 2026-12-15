/* ==========================================================================
   storage.js — persistência local (localStorage) de estatísticas e ajustes.
   Nunca apaga dados existentes: lê, mescla com padrões e regrava.
   ========================================================================== */
(function (global) {
  'use strict';

  var STATS_KEY = 'xadrez.stats.v1';
  var SETTINGS_KEY = 'xadrez.settings.v1';

  var DEFAULT_STATS = {
    wins: 0,
    losses: 0,
    draws: 0,
    games: 0,
    streak: 0,          // sequência atual de vitórias
    bestStreak: 0,
    totalTimeSec: 0,    // tempo total de jogo (todas as partidas)
    points: 0,
    updatedAt: null
  };

  var DEFAULT_SETTINGS = {
    difficulty: 'intermediario',
    playerColor: 'w',
    speed: 'normal',
    sound: true
  };

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;
      return parsed;
    } catch (err) {
      // Armazenamento indisponível ou JSON corrompido: usa o padrão sem apagar nada.
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function num(value, fallback) {
    return typeof value === 'number' && isFinite(value) ? value : fallback;
  }

  var Store = {
    /** Estatísticas mescladas com os padrões (preserva chaves antigas). */
    getStats: function () {
      var saved = readJSON(STATS_KEY, {});
      var out = {};
      Object.keys(DEFAULT_STATS).forEach(function (key) {
        var fallback = DEFAULT_STATS[key];
        if (key === 'updatedAt') {
          out[key] = typeof saved[key] === 'string' ? saved[key] : null;
        } else {
          out[key] = Math.max(0, num(saved[key], fallback));
        }
      });
      return out;
    },

    saveStats: function (stats) {
      var merged = this.getStats();
      Object.keys(DEFAULT_STATS).forEach(function (key) {
        if (key === 'updatedAt') {
          merged[key] = stats[key] || new Date().toISOString();
        } else if (typeof stats[key] === 'number' && isFinite(stats[key])) {
          merged[key] = Math.max(0, stats[key]);
        }
      });
      merged.updatedAt = new Date().toISOString();
      writeJSON(STATS_KEY, merged);
      return merged;
    },

    /** Ajustes do jogador (dificuldade, cor, velocidade, som). */
    getSettings: function () {
      var saved = readJSON(SETTINGS_KEY, {});
      var out = {};
      Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
        out[key] = saved[key] !== undefined && saved[key] !== null ? saved[key] : DEFAULT_SETTINGS[key];
      });
      return out;
    },

    saveSettings: function (patch) {
      var merged = this.getSettings();
      Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
        if (patch[key] !== undefined) merged[key] = patch[key];
      });
      writeJSON(SETTINGS_KEY, merged);
      return merged;
    },

    /** Reinício explícito das estatísticas, solicitado pelo próprio jogador. */
    resetStats: function () {
      var fresh = {};
      Object.keys(DEFAULT_STATS).forEach(function (key) {
        fresh[key] = key === 'updatedAt' ? new Date().toISOString() : DEFAULT_STATS[key];
      });
      writeJSON(STATS_KEY, fresh);
      return this.getStats();
    },

    keys: { stats: STATS_KEY, settings: SETTINGS_KEY }
  };

  global.Store = Store;
})(typeof window !== 'undefined' ? window : self);
