// Minimal stand-in for https://sdk.play.fun used ONLY by tests (records calls, never touches the network).
window.__sdkCalls = [];
window.OpenGameSDK = class {
  constructor(o) { this.h = {}; window.__sdkCalls.push(['new', o]); this.pts = 0; this.session = 0; this.playerId = 'player_test_1'; }
  on(n, f) { (this.h[n] = this.h[n] || []).push(f); window.__sdkCalls.push(['on', n]); }
  emit(n) { (this.h[n] || []).forEach(f => f()); }
  init(o) { window.__sdkCalls.push(['init', o]); setTimeout(() => this.emit('OnReady'), 10); return Promise.resolve(); }
  async getPoints() { window.__sdkCalls.push(['getPoints']); return { points: String(this.pts), activeMultiplier: 1 }; }
  async addPoints(n) { window.__sdkCalls.push(['addPoints', n]); this.session += n; }
  async endGame() { window.__sdkCalls.push(['endGame']); this.pts += this.session; this.session = 0; this.emit('SavePointsSuccess'); }
};
