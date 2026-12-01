/*
 * Small synthesized sounds. Nothing loads; everything is made with WebAudio
 * after the first click, and all of it is off when sound is muted.
 */
(function (root) {
  'use strict';
  var ctx = null;
  var on = true;

  function audio() {
    if (!on) return null;
    try {
      if (!ctx) {
        var AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }

  function tone(freq, start, dur, type, vol) {
    var c = audio();
    if (!c) return;
    try {
      var t0 = c.currentTime + (start || 0);
      var o = c.createOscillator();
      var g = c.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.05, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) { /* ignore */ }
  }

  // C major pentatonic, climbing one step per tier.
  var STEPS = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];

  var api = {
    get on() { return on; },
    set: function (v) { on = !!v; if (on) audio(); },
    unlock: function () { audio(); },
    tick: function () { tone(1318.5, 0, 0.05, 'square', 0.018); },
    go: function () { tone(659.25, 0, 0.09, 'square', 0.03); tone(987.77, 0.09, 0.14, 'square', 0.03); },
    nope: function () { tone(185, 0, 0.16, 'sawtooth', 0.03); },
    hint: function () { tone(587.33, 0, 0.08, 'triangle', 0.05); tone(783.99, 0.08, 0.12, 'triangle', 0.05); },
    step: function (i) { tone(STEPS[Math.min(i, STEPS.length - 1)], 0, 0.14, 'triangle', 0.05); },
    land: function (i) {
      var f = STEPS[Math.min(i, STEPS.length - 1)];
      tone(f, 0, 0.35, 'triangle', 0.06); tone(f * 1.5, 0.04, 0.35, 'sine', 0.035);
    },
    record: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, k) { tone(f, k * 0.09, 0.45, 'triangle', 0.055); });
    },
    wall: function () { tone(220, 0, 0.22, 'sawtooth', 0.03); tone(164.81, 0.18, 0.4, 'sawtooth', 0.03); }
  };

  root.HB = root.HB || {};
  root.HB.sound = api;
})(typeof self !== 'undefined' ? self : this);
