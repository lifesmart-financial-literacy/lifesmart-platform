// LifeSmart accounts UI: mobile-first stylesheet.
// Tokens follow packages/tokens (Marketing-Site palette, type, radii, motion).
// Components follow the shadcn vocabulary (sheet, badge, switch, card, chip)
// with tasteful Magic UI / Motion-style motion. No horizontal scroll.

export const CSS = `
@font-face{font-family:"Hanken Grotesk";src:url(/assets/fonts/hanken-grotesk-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Schibsted Grotesk";src:url(/assets/fonts/schibsted-grotesk-700.woff2) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:"Boldonse";src:url(/assets/fonts/boldonse-400.woff2) format("woff2");font-weight:400;font-display:swap}
:root{color-scheme:light dark;
  --bg:#faf7f3;--surface:#ffffff;--ink:#06081a;--muted:#4f5368;--line:#ddd8d0;
  --primary:#1fcb6a;--primary-ink:#06081a;--link:#14616e;--focus:#14616e;
  --ok:#08783a;--ok-bg:#e9f7f0;--warn:#a63f1c;--warn-bg:#fdeee8;--error:#a63f1c;--note-bg:#e9f7f0;
  --shadow:0 1px 2px rgb(9 18 35 / .04),0 8px 24px -12px rgb(9 18 35 / .12);
  --shadow-sheet:0 -12px 40px rgb(9 18 35 / .18);
  --radius:1.375rem;--radius-sm:14px;--pill:999px;
  --ease-out:cubic-bezier(.22,1,.36,1);--ease-quick:cubic-bezier(.16,1,.3,1);
  --duration-fast:180ms;--duration-base:420ms;
  --sans:"Hanken Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;
  --ui:"Schibsted Grotesk","Hanken Grotesk",system-ui,sans-serif;
  --display:"Boldonse",Impact,sans-serif;
  --tap:44px;--dock:64px;
  --safe-top:env(safe-area-inset-top,0px);
  --safe-bottom:env(safe-area-inset-bottom,0px);
  --safe-left:env(safe-area-inset-left,0px);
  --safe-right:env(safe-area-inset-right,0px)}
@media (prefers-color-scheme:dark){:root{
  --bg:#06081a;--surface:#0d1130;--ink:#faf7f3;--muted:#a9bcc6;--line:#24324a;
  --primary:#27df79;--primary-ink:#06081a;--link:#86d0ac;--focus:#27df79;
  --ok:#86d0ac;--ok-bg:#10301f;--warn:#ff8a6b;--warn-bg:#3a1a12;--error:#ff8a6b;--note-bg:#161b45;
  --shadow:0 18px 40px -24px rgb(0 0 0 / .8);
  --shadow-sheet:0 -16px 48px rgb(0 0 0 / .55)}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
html,body{overflow-x:clip;max-width:100%}
body{margin:0;min-height:100vh;min-height:100dvh;background:var(--bg);color:var(--ink);font:17px/1.55 var(--sans);display:flex;flex-direction:column;align-items:center;
  padding-left:var(--safe-left);padding-right:var(--safe-right);
  background-image:radial-gradient(ellipse 90% 42% at 50% -8%, color-mix(in srgb, var(--primary) 20%, transparent), transparent 62%)}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:calc(12px + var(--safe-top));background:var(--surface);padding:8px 12px;border-radius:8px;z-index:9}
header.top{width:min(100%,1120px);padding:calc(16px + var(--safe-top)) 20px 0;display:flex;align-items:center;justify-content:space-between}
.wordmark{font-family:var(--display);font-size:1.25rem;letter-spacing:-.01em;color:var(--ink);text-decoration:none;line-height:1}
.wordmark span{font-family:var(--ui);font-size:.72rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-left:.55rem;vertical-align:middle}
@keyframes ls-page-enter{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
@keyframes ls-fade-in{from{opacity:0}to{opacity:1}}
@keyframes ls-sheet-in{from{transform:translateY(28px)}to{transform:translateY(0)}}
@keyframes ls-skeleton{50%{opacity:.45}}
@keyframes ls-toast-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
main{width:min(460px,calc(100% - 32px));margin:20px 0 32px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:clamp(22px,5vw,36px);box-shadow:var(--shadow);animation:ls-page-enter var(--duration-base) var(--ease-out) both}
main.wide,main.wide-ish{width:min(1080px,calc(100% - 32px))}
main.wide-ish{width:min(640px,calc(100% - 32px))}
h1{font-family:var(--ui);font-weight:700;font-size:clamp(1.4rem,1.15rem + 1.1vw,1.85rem);line-height:1.15;letter-spacing:-.02em;margin:0 0 8px}
h2{font-family:var(--ui);font-size:1.1rem;margin:0 0 12px}
.lead{color:var(--muted);margin:0 0 20px}
.field{margin:0 0 16px}
label{display:block;font-family:var(--ui);font-weight:700;font-size:.95rem;margin-bottom:6px}
input[type=text],input[type=email],input[type=password],input[type=search],input:not([type]),select,textarea{display:block;width:100%;min-height:var(--tap);padding:12px 14px;font:inherit;font-size:16px;color:var(--ink);background:var(--surface);border:1.5px solid var(--line);border-radius:12px}
input[readonly]{background:var(--bg);color:var(--muted)}
input[aria-invalid=true]{border-color:var(--error)}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px;border-radius:6px}
input:focus-visible,select:focus-visible,textarea:focus-visible{outline-offset:0}
.pw{position:relative}.pw input{padding-right:92px}
.reveal{position:absolute;right:6px;top:50%;transform:translateY(-50%);min-height:var(--tap);min-width:var(--tap);padding:4px 12px;border-radius:var(--pill);border:1px solid var(--line);background:var(--bg);color:var(--ink);font:700 .85rem var(--ui);cursor:pointer}
.hint{color:var(--muted);font-size:.88rem;margin:6px 0 0}.hint:empty{display:none}
.hint.small{margin-top:14px}
.meter{margin:8px 0 0}.meter .bar{display:block;height:6px;background:var(--line);border-radius:var(--pill);overflow:hidden}
.meter .bar i{display:block;height:100%;width:0;background:var(--primary);border-radius:inherit;transition:width var(--duration-fast) var(--ease-out)}
.meter .label{display:block;font-size:.8rem;color:var(--muted);margin-top:4px}
.field-error,.form-error{color:var(--error);font-size:.9rem;margin:6px 0 0;font-weight:600}
.form-error{margin-top:14px}
.check{display:grid;grid-template-columns:var(--tap) 1fr;gap:10px;align-items:center;min-height:var(--tap)}
.check input{width:22px;height:22px;margin:0 auto;accent-color:var(--primary)}
.check label{font-family:var(--sans);font-weight:400;margin:0}
.check .field-error{grid-column:2}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:48px;padding:12px 22px;margin-top:8px;font:800 1rem var(--ui);border-radius:var(--pill);border:2px solid transparent;cursor:pointer;text-decoration:none;transition:transform var(--duration-fast) var(--ease-out)}
.btn:hover{transform:translateY(-2px)}
.btn:active{transform:scale(.98)}
.btn-primary{background:var(--primary);color:var(--primary-ink)}
.btn-secondary{background:var(--ink);color:var(--surface)}
.btn-outline{background:transparent;color:var(--ink);border-color:var(--line)}
.btn-danger{background:var(--warn);color:#fff}
.btn-small{width:auto;min-height:var(--tap);padding:8px 16px;font-size:.9rem;margin:0}
.btn[disabled]{opacity:.6;cursor:progress;transform:none}
.icon-btn{display:inline-flex;align-items:center;justify-content:center;min-width:var(--tap);min-height:var(--tap);padding:0 10px;border:1px solid var(--line);border-radius:var(--pill);background:var(--surface);color:var(--ink);font:700 .85rem var(--ui);cursor:pointer}
button.link{background:none;border:0;padding:0;min-height:var(--tap);font:inherit;color:var(--link);text-decoration:underline;cursor:pointer}
a{color:var(--link);text-underline-offset:3px}
.or{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:.85rem;margin:18px 0}
.or::before,.or::after{content:"";flex:1;border-top:1px solid var(--line)}
.switch{color:var(--muted);font-size:.95rem;margin:20px 0 0;text-align:center}
.aside{margin:-6px 0 12px;font-size:.92rem;text-align:right}
.aside a{display:inline-flex;align-items:center;min-height:var(--tap)}
.notice{background:var(--note-bg);border-radius:14px;padding:12px 14px;margin:0 0 18px;font-size:.95rem}
.tips{color:var(--muted);padding-left:20px;margin:0 0 16px}
.badge{display:inline-flex;align-items:center;font:700 .72rem var(--ui);padding:4px 10px;border-radius:var(--pill);vertical-align:middle;letter-spacing:.02em;text-transform:capitalize}
.badge.ok,.badge.delivered,.badge.opened,.badge.clicked{background:var(--ok-bg);color:var(--ok)}
.badge.warn,.badge.bounced,.badge.complained,.badge.failed,.badge.suppressed{background:var(--warn-bg);color:var(--warn)}
.badge.sent,.badge.queued,.badge.scheduled,.badge.pending{background:color-mix(in srgb, var(--link) 14%, var(--surface));color:var(--link)}
.badge.expired,.badge.revoked,.badge.disabled{background:var(--bg);color:var(--muted);border:1px solid var(--line)}
.badge.accepted,.badge.active{background:var(--ok-bg);color:var(--ok)}
.card-section{border-top:1px solid var(--line);padding:20px 0 4px}
.card-section:first-of-type{border-top:0;padding-top:4px}
.danger h2{color:var(--warn)}
details summary{cursor:pointer;color:var(--link);font-weight:700;font-family:var(--ui);margin:4px 0 10px;min-height:var(--tap);display:flex;align-items:center}
.inline-form .btn{width:auto}
.form-status{font-size:.9rem;color:var(--muted);margin:8px 0 0}.form-status:empty{display:none}
.list{list-style:none;padding:0;margin:0 0 8px}
.list li{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:12px 0;min-height:var(--tap);border-bottom:1px solid var(--line)}
.list li:last-child{border-bottom:0}
.muted{color:var(--muted)}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.row>span:first-child{font-weight:700;min-width:80px}
.tabs{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 18px;font-family:var(--ui);font-weight:700}
.skeleton{display:block;height:14px;border-radius:var(--pill);background:var(--line);animation:ls-skeleton 1.2s ease-in-out infinite}
.grid-form{display:grid;grid-template-columns:1fr;gap:0;align-items:end}
.grid-form .btn{margin-bottom:8px}
.table-wrap{display:none}
table{width:100%;border-collapse:collapse;font-size:.92rem}
.role-checks{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.role-checks label{display:flex;gap:8px;align-items:center;font-family:var(--ui);font-weight:600;min-height:var(--tap);padding:0 12px;border:1px solid var(--line);border-radius:var(--pill);background:var(--bg)}
.role-checks input{width:18px;height:18px;accent-color:var(--primary)}
.perm-groups{display:grid;gap:8px;margin:8px 0}
.perm-group{border:1px solid var(--line);border-radius:var(--radius-sm);padding:0;background:var(--bg);overflow:hidden}
.perm-group summary,.perm-group h3{margin:0;padding:12px 14px;font-size:.95rem;font-family:var(--ui);min-height:var(--tap);display:flex;align-items:center}
.perm-group .perm-rows{padding:0 12px 10px}
.perm-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:var(--tap);padding:6px 0;border-top:1px solid var(--line);font-size:.95rem}
.perm-switch input{appearance:none;width:48px;height:28px;flex:0 0 48px;border-radius:var(--pill);background:var(--line);position:relative;cursor:pointer;transition:background var(--duration-fast) var(--ease-quick)}
.perm-switch input::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--surface);box-shadow:0 1px 3px rgb(0 0 0 / .2);transition:transform var(--duration-fast) var(--ease-out)}
.perm-switch input:checked{background:var(--primary)}
.perm-switch input:checked::after{transform:translateX(20px)}
.perm-switch input:disabled{opacity:.45;cursor:not-allowed}
.perm-list{margin:6px 0 0;padding-left:1.2em;overflow-wrap:anywhere}
.role-card{border:1px solid var(--line);border-radius:var(--radius-sm);padding:16px;margin:0 0 12px;background:var(--surface)}
.role-card header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.role-card h3{margin:0 0 8px;font-family:var(--ui)}
.role-card .btn{width:auto}
.user-perms{margin:8px 0 0;font-size:.9rem}
.hidden-section,[hidden]{display:none !important}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
th{font-family:var(--ui);color:var(--muted);font-size:.8rem;text-transform:uppercase;letter-spacing:.06em}
td .btn-small{margin-right:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
footer{color:var(--muted);font-size:.85rem;padding:0 16px calc(20px + var(--safe-bottom));text-align:center}
footer a{color:var(--muted)}
@media (max-width:400px){.wordmark span{display:none}}

/* ---- Auth: full-bleed on phones, card on desktop ---- */
body.auth{align-items:stretch}
body.auth header.top{width:100%;padding:calc(14px + var(--safe-top)) 20px 0}
body.auth main{width:100%;margin:8px 0 0;background:transparent;border:0;box-shadow:none;border-radius:0;padding:8px 20px 32px;flex:1}
body.auth footer{padding-bottom:calc(24px + var(--safe-bottom))}

/* ---- Account & admin shells ---- */
body.account,body.admin{align-items:stretch}
body.account header.top,body.admin header.top{display:none}
body.admin h1.page-title,body.account main > h1{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.app-bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:10px;width:100%;min-height:calc(52px + var(--safe-top));padding:var(--safe-top) 12px 8px;background:color-mix(in srgb, var(--bg) 86%, transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-bottom:1px solid var(--line)}
.app-bar .wordmark{flex:0 0 auto}
.app-bar .app-title{flex:1;min-width:0;margin:0;font-family:var(--ui);font-size:1rem;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
body.account main,body.admin main{width:100%;max-width:100%;margin:0;background:transparent;border:0;box-shadow:none;border-radius:0;padding:12px 16px calc(var(--dock) + var(--safe-bottom) + 28px);animation:ls-fade-in var(--duration-base) var(--ease-out) both}
body.account .card-section,body.admin .panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-sm);padding:16px;margin:0 0 12px;box-shadow:var(--shadow)}
body.account .card-section:first-of-type{padding-top:16px;border-top:1px solid var(--line)}
body.account footer,body.admin footer{padding-bottom:calc(var(--dock) + var(--safe-bottom) + 16px)}

/* Dock */
.dock{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;justify-content:space-around;align-items:stretch;min-height:calc(var(--dock) + var(--safe-bottom));padding:4px 8px var(--safe-bottom);background:color-mix(in srgb, var(--surface) 92%, transparent);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border-top:1px solid var(--line);box-shadow:0 -8px 24px rgb(9 18 35 / .06)}
.dock a,.dock button{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:var(--tap);margin:0;padding:6px 4px;border:0;background:none;color:var(--muted);font:700 .68rem var(--ui);letter-spacing:.02em;text-decoration:none;cursor:pointer;border-radius:12px}
.dock a.is-active,.dock button.is-active{color:var(--ink)}
.dock a.is-active::before,.dock button.is-active::before{content:"";display:block;width:16px;height:3px;border-radius:var(--pill);background:var(--primary);margin-bottom:2px}
.dock .hidden-section,[hidden]{display:none !important}

/* FAB */
.fab{position:fixed;right:calc(16px + var(--safe-right));bottom:calc(var(--dock) + var(--safe-bottom) + 16px);z-index:35;width:auto;min-width:56px;min-height:56px;padding:0 20px;margin:0;border:0;border-radius:var(--pill);background:var(--primary);color:var(--primary-ink);font:800 1rem var(--ui);box-shadow:0 10px 24px color-mix(in srgb, var(--primary) 45%, transparent);cursor:pointer}
.fab.hidden-section,[hidden]{display:none !important}

/* Cards, chips, toolbar */
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px}
.toolbar .field{flex:1 1 160px;margin:0}
.chips{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;padding:0 0 8px;margin:0 0 8px;scrollbar-width:none}
.chips::-webkit-scrollbar{display:none}
.chip{flex:0 0 auto;min-height:var(--tap);padding:0 14px;border:1px solid var(--line);border-radius:var(--pill);background:var(--bg);color:var(--ink);font:700 .85rem var(--ui);cursor:pointer}
.chip[aria-pressed=true],.chip.is-on{background:var(--ink);color:var(--surface);border-color:var(--ink)}
.card-list{display:flex;flex-direction:column;gap:10px}
.item-card{display:block;width:100%;text-align:left;padding:14px 16px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--surface);color:inherit;font:inherit;cursor:pointer;text-decoration:none;box-shadow:none;transition:transform var(--duration-fast) var(--ease-out),box-shadow var(--duration-fast) var(--ease-out)}
.item-card:hover{transform:translateY(-1px);box-shadow:var(--shadow)}
.item-card:active{transform:scale(.99)}
.item-card .item-title{font-family:var(--ui);font-weight:700;font-size:1rem;margin:0 0 2px;overflow-wrap:anywhere}
.item-card .item-meta{color:var(--muted);font-size:.88rem;overflow-wrap:anywhere}
.item-card .item-row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;margin-top:8px}
.item-card .item-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.empty{color:var(--muted);padding:20px 8px;text-align:center}

/* Sheets / drawers */
.backdrop{position:fixed;inset:0;z-index:70;background:rgb(6 8 26 / .55);animation:ls-fade-in var(--duration-fast) var(--ease-quick) both}
.sheet{position:fixed;left:0;right:0;bottom:0;z-index:80;max-height:min(92dvh,920px);overflow:auto;-webkit-overflow-scrolling:touch;background:var(--surface);color:var(--ink);border-radius:24px 24px 0 0;box-shadow:var(--shadow-sheet);padding:10px 16px calc(24px + var(--safe-bottom));animation:ls-sheet-in var(--duration-base) var(--ease-out) both}
.backdrop{z-index:70}
body.sheet-open .fab,body.sheet-open .dock,body.sheet-open .app-bar{visibility:hidden;pointer-events:none}
.sheet-handle{width:40px;height:5px;border-radius:var(--pill);background:var(--line);margin:6px auto 12px}
.sheet h2{margin:0 24px 12px 0}
.sheet-close{position:absolute;top:10px;right:10px}
body.sheet-open{overflow:hidden}
.toast{position:sticky;top:calc(52px + var(--safe-top));z-index:25;background:var(--note-bg);border-radius:14px;padding:12px 14px;margin:0 0 12px;font-size:.95rem;animation:ls-toast-in var(--duration-fast) var(--ease-out) both}

/* Pull-to-refresh cue */
.ptr{height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;color:var(--muted);font:700 .8rem var(--ui);transition:height var(--duration-fast) var(--ease-out)}
.ptr.is-shown{height:36px}

/* Admin panels: one section at a time on small screens */
body.admin main > .panel{display:none}
body.admin main > .panel.is-current{display:block}
body.admin .panel-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 8px}
body.admin .panel-head h2{margin:0}

@media (min-width:600px){
  body.auth{align-items:center}
  body.auth main{width:min(420px,calc(100% - 32px));margin:24px auto 32px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:36px;box-shadow:var(--shadow);flex:none}
  .grid-form{grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 14px}
  .grid-form .btn{margin-bottom:16px}
}
@media (min-width:880px){
  body.admin,body.account{align-items:stretch}
  .app-bar{padding-left:24px;padding-right:24px}
  body.admin .dock,body.account .dock{left:0;right:auto;top:0;bottom:0;width:220px;min-height:100%;flex-direction:column;justify-content:flex-start;gap:4px;padding:calc(72px + var(--safe-top)) 12px 16px;border-top:0;border-right:1px solid var(--line);box-shadow:none;background:color-mix(in srgb, var(--surface) 80%, transparent)}
  .dock a,.dock button{flex-direction:row;justify-content:flex-start;gap:10px;padding:10px 14px;font-size:.9rem}
  .dock a.is-active::before,.dock button.is-active::before{width:6px;height:16px;margin:0 2px 0 0}
  body.admin main,body.account main{padding:20px 28px 48px 244px;max-width:1280px}
  body.admin footer,body.account footer{padding-left:244px}
  .fab{right:28px;bottom:28px}
  .sheet{left:auto;right:0;top:0;bottom:0;width:min(480px,100%);max-height:100dvh;border-radius:0;animation:ls-page-enter var(--duration-base) var(--ease-out) both}
  /* Tables appear alongside cards on large admin lists? Keep cards — they scale. */
  .item-card{padding:16px 18px}
  body.admin .card-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
  body.admin #email-rows,body.admin #audit-rows{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){
  :root{--duration-fast:0ms;--duration-base:0ms}
  html{scroll-behavior:auto}
  *,*::before,*::after{animation:none!important}
  .btn:hover,.btn:active,.item-card:hover,.item-card:active{transform:none}
}
`;
