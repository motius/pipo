// Package brand holds the shared Monochrome Lab styling (hosting repo's
// DESIGN.md, Brand Book III) used by every local webview page the project
// ships â€” the sidecar's connect shell, token form, settings, logs, account
// loading shell, and the installer's wizard. One source for the token set and
// the Pebble so the pages can't drift from each other or from the hosted
// dashboard, which ports the same vocabulary from the design system of record.
//
// Tokens mirror the dashboard's tokens.css: neutrals carry the UI, the four
// state hues are the only chroma (AA `-tx` variants for colored text), dark
// follows the OS. There is no data-theme toggle on these pages â€” the OS
// preference is the only input, hence plain @media blocks.
//
// --rule-hi is a local extension (hover borders; not in the dashboard's token
// set â€” light value inherited from the old settings CSS, dark value chosen
// between --rule and --faint). If the dashboard ever grows its own --rule-hi,
// adopt its values.
package brand

// TokensCSS is the token set + page base. Every local page opens its
// <style> with this.
const TokensCSS = `
  :root {
    color-scheme: light dark;
    --bg:#090B10; --raise:#141824; --panel:#0E121B; --panel2:#1B2232;
    --rule:#232B3E; --rule2:#181E2C; --rule-hi:#3B4764;
    --ink:#F8FAFC; --ink2:#94A3B8; --ink3:#64748B; --faint:#475569;
    --listen:#6366F1; --speak:#06B6D4; --hold:#F59E0B; --ok:#10B981;
    --listen-tx:#818CF8; --speak-tx:#38BDF8; --hold-tx:#FBBF24; --ok-tx:#34D399;
    --sh-sm:0 1px 3px rgba(0,0,0,.45);
    --sh-md:0 10px 24px -10px rgba(0,0,0,.65);
    --sans:-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
    --mono:'IBM Plex Mono', ui-monospace, "SF Mono", Menlo, monospace;
    --corner:14px; --corner-sm:9px;
    --ease:cubic-bezier(.2,.7,.2,1);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg:#090B10; --raise:#141824; --panel:#0E121B; --panel2:#1B2232;
      --rule:#232B3E; --rule2:#181E2C; --rule-hi:#3B4764;
      --ink:#F8FAFC; --ink2:#94A3B8; --ink3:#64748B; --faint:#475569;
      --listen-tx:#818CF8; --speak-tx:#38BDF8; --hold-tx:#FBBF24; --ok-tx:#34D399;
      --sh-sm:0 1px 3px rgba(0,0,0,.45);
      --sh-md:0 10px 24px -10px rgba(0,0,0,.65);
    }
  }
  * { box-sizing: border-box; }
  ::selection { background: rgba(99,102,241,.28); }
  body {
    margin: 0; font-family: var(--sans);
    background: var(--bg); color: var(--ink);
    -webkit-font-smoothing: antialiased;
  }
`

// PebbleCSS is the Pebble (the brand's circular signal lens â€” one per screen),
// its bloom, and the wordmark. Markup contract:
//
//	<span class="bdrop"><span class="in"></span><span class="ring"></span></span>
//
// states via s-think / s-done / s-err on .bdrop; size via inline width/height.
//
//	<span class="word">Pipo</span>
const PebbleCSS = `
  .bdrop {
    display: block; position: relative;
    border-radius: 50% !important; aspect-ratio: 1 / 1; transform: none;
    background: rgba(99,102,241,.18); border: .5px solid rgba(99,102,241,.55);
    box-shadow: inset 1.5px 1.5px 1.5px rgba(255,255,255,.9), 0 6px 18px -4px rgba(20,30,45,.3);
  }
  @media (prefers-color-scheme: dark) {
    .bdrop {
      border-color: rgba(99,102,241,.6);
      box-shadow: inset 1.5px 1.5px 1.5px rgba(255,255,255,.55), 0 8px 22px -4px rgba(0,0,0,.6);
    }
  }
  .bdrop .in {
    position: absolute; inset: 0; border-radius: 50% !important;
    background: radial-gradient(circle at 35% 25%, #A5B4FC, #6366F1 48%, #312E81);
    animation: brS 2.6s var(--ease) infinite;
  }
  .bdrop .ring {
    position: absolute; inset: -2px; border-radius: 50% !important; opacity: 0;
    background: conic-gradient(from 0deg, transparent 0 200deg, rgba(255,255,255,.98) 300deg, transparent 360deg);
    -webkit-mask: radial-gradient(circle, transparent 38%, #000 46%, #000 56%, transparent 64%);
    mask: radial-gradient(circle, transparent 38%, #000 46%, #000 56%, transparent 64%);
  }
  .bdrop.s-think .in { background: radial-gradient(circle at 50% 40%, #fff, #38bdf8 70%); animation: none; }
  .bdrop.s-think .ring { opacity: .95; animation: spin 3.4s linear infinite; }
  .bdrop.s-done .in { background: radial-gradient(circle at 50% 40%, #34d399, #10b981 60%, #065f46); }
  .bdrop.s-err .in { animation: brS 1.2s var(--ease) infinite; }
  @keyframes brS { 0%,100% { opacity:.62; transform: scale(.96); } 50% { opacity:1; transform: scale(1.05); } }
  @keyframes spin { to { transform: rotate(360deg); } }
  .bbloom {
    position: absolute; border-radius: 50% !important;
    background: radial-gradient(circle, rgba(99,102,241,.24), transparent 66%);
    filter: blur(10px); pointer-events: none;
  }
  .bbloom.ok { background: radial-gradient(circle, rgba(16,185,129,.26), transparent 66%); }
  .word { font-weight: 700; letter-spacing: -.045em; color: var(--ink); }
  .word .u { color: var(--ink3); }
  @media (prefers-reduced-motion: reduce) {
    .bdrop .in, .bdrop.s-think .ring { animation: none; }
  }
`
