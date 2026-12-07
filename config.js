// ─── play.fun configuration ──────────────────────────────────────────────────
// Leave PLAYFUN_GAME_ID empty to run in standalone "practice" mode (no SDK is loaded,
// nothing is sent anywhere). After registering the game on https://play.fun
// (Create Game), paste the Game ID (UUID) here — or leave it empty and the game will pick up
// ?gameId=... when play.fun embeds it — and put your public creator API key in the
// <meta name="x-ogp-key"> tag in index.html (or in PLAYFUN_API_KEY below).
window.REKTROCKET_CONFIG = {
  PLAYFUN_GAME_ID: "",          // <-- e.g. "550e8400-e29b-41d4-a716-446655440000"
  PLAYFUN_API_KEY: "",          // optional alternative to the meta tag (public creator key, never a secret key)
  PLAYFUN_SDK_URL: "https://sdk.play.fun",
  SDK_THEME: "dark",
  // LEVERAGE is collected in units of one "bip" (1 unit = 0.1%-style step; the game just counts units as "x LEV").
  // A normal green candle adds LEV_UNIT; 3x / 10x / 100x boost candles add 3 / 10 / 100 times that. Reds and traps take units away.
  // Round result (points only):  LEVERAGE × % MOVE (signed by your LONG/SHORT call) = LEVERAGED %;  LEVERAGED % × WAGER = POINTS.
  // A loss is capped at -100% of the wager. Keep this at 1 unless you want to scale the whole leverage economy up or down.
  LEV_UNIT: 1,
};
// Alias so any older bookmark or embed still finds the config.
window.PUMPDODGE_CONFIG = window.REKTROCKET_CONFIG;
