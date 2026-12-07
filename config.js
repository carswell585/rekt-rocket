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
  // LEVERAGE starts at 0x. A normal green adds GREEN_UNIT (0.1x; ten greens = 1x, twenty = 2x, times streak gain).
  // 3x / 10x / 100x boost candles add BOOST_3 / BOOST_10 / BOOST_100 (full 3x / 10x / 100x), independent of GREEN_UNIT.
  // Small effects (whale, rug, drain, close-call, bull start, red floor) scale with GREEN_UNIT. Traps use the boost sizes: max(3, 50%), max(10, 70%), or all.
  // LEV_UNIT is kept at 1 for compatibility; greens and boosts no longer use it.
  LEV_UNIT: 1,
  GREEN_UNIT: 0.1,
  BOOST_3: 3,
  BOOST_10: 10,
  BOOST_100: 100,
};
// Alias so any older bookmark or embed still finds the config.
window.PUMPDODGE_CONFIG = window.REKTROCKET_CONFIG;
