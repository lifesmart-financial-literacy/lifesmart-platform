// LifeSmart accounts UI: mobile-first stylesheet.
// Tokens follow packages/tokens (Marketing-Site palette, type, radii, motion).
// Components follow the shadcn vocabulary (sheet, badge, switch, card, chip)
// with tasteful Magic UI / Motion-style motion. No horizontal scroll.
// Pass 2: denser type and compact list rows at 360–412px.

export const CSS = `
@font-face{font-family:"Hanken Grotesk";src:url(/assets/fonts/hanken-grotesk-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Schibsted Grotesk";src:url(/assets/fonts/schibsted-grotesk-700.woff2) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:"Boldonse";src:url(/assets/fonts/boldonse-400.woff2) format("woff2");font-weight:400;font-display:optional}
:root{color-scheme:light dark;
  --bg:#dfe6ea;--surface:#f6f8fa;--ink:#142028;--muted:#3d5160;--line:#c5d0d8;
  --primary:#0e6b4a;--primary-ink:#f3fff8;--link:#0c5c40;--focus:#0e6b4a;
  --rail:#10242c;--rail-ink:#e7eef2;--rail-muted:#9eb0bc;--paper:#f6f8fa;
  --ok:#0c5c40;--ok-bg:#e5f4ec;--warn:#9a3412;--warn-bg:#fde8df;--error:#9a3412;--note-bg:#e5f4ec;--amber:#8a5a00;--amber-bg:#fbf1d3;
  --shadow:0 1px 2px rgb(19 38 28 / .06);
  --shadow-sheet:-16px 0 40px rgb(12 40 28 / .16);
  --radius:.625rem;--radius-sm:calc(var(--radius) * .6);--radius-md:calc(var(--radius) * .8);--radius-lg:var(--radius);--radius-xl:calc(var(--radius) * 1.4);--pill:999px;
  --ease-out:cubic-bezier(.22,1,.36,1);--ease-quick:cubic-bezier(.16,1,.3,1);
  --duration-fast:180ms;--duration-base:420ms;
  --sans:"Hanken Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;
  --ui:"Schibsted Grotesk","Hanken Grotesk",system-ui,sans-serif;
  --display:"Boldonse",Impact,sans-serif;
  --tap:2.75rem;--dock:3.5rem;--bar:2.75rem;--text:.875rem;
  --safe-top:env(safe-area-inset-top,0px);
  --safe-bottom:env(safe-area-inset-bottom,0px);
  --safe-left:env(safe-area-inset-left,0px);
  --safe-right:env(safe-area-inset-right,0px)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){
  --bg:#0c1612;--surface:#13211a;--ink:#e8f6ee;--muted:#a8c4b4;--line:#24382c;
  --primary:#3dcea0;--primary-ink:#062116;--link:#8ee0bc;--focus:#3dcea0;
  --rail:#0a1216;--rail-ink:#e7eef2;--rail-muted:#8fa3b0;--paper:#172026;
  --ok:#8ee0bc;--ok-bg:#123226;--warn:#ffb199;--warn-bg:#3a1c14;--error:#ffb199;--note-bg:#123226;--amber:#f5c56a;--amber-bg:#3a2a10;
  --shadow:0 18px 40px -24px rgb(0 0 0 / .8);
  --shadow-sheet:0 -16px 48px rgb(0 0 0 / .55)}}
:root[data-theme="dark"]{color-scheme:dark;
  --bg:#0c1612;--surface:#13211a;--ink:#e8f6ee;--muted:#a8c4b4;--line:#24382c;
  --primary:#3dcea0;--primary-ink:#062116;--link:#8ee0bc;--focus:#3dcea0;
  --rail:#071910;--rail-ink:#e8f6ee;--rail-muted:#8fbfa8;--paper:#13211a;
  --ok:#8ee0bc;--ok-bg:#123226;--warn:#ffb199;--warn-bg:#3a1c14;--error:#ffb199;--note-bg:#123226;--amber:#f5c56a;--amber-bg:#3a2a10;
  --shadow:0 18px 40px -24px rgb(0 0 0 / .8);
  --shadow-sheet:0 -16px 48px rgb(0 0 0 / .55)}
:root[data-theme="light"]{color-scheme:light}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;font-size:100%;scroll-behavior:smooth;scroll-padding-top:calc(var(--bar) + var(--safe-top) + 8px)}
html,body{overflow-x:clip;max-width:100%}
body{margin:0;min-height:100vh;min-height:100dvh;background:var(--bg);color:var(--ink);font:var(--text)/1.45 var(--sans);display:flex;flex-direction:column;align-items:center;
  padding-left:var(--safe-left);padding-right:var(--safe-right)}
::selection{background:#b7e4cf;color:#10281c}
input,textarea{caret-color:var(--primary)}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:calc(12px + var(--safe-top));background:var(--surface);padding:8px 12px;border-radius:8px;z-index:9}
header.top{width:min(100%,1120px);padding:calc(12px + var(--safe-top)) 20px 0;display:flex;align-items:center;gap:10px}
.wordmark{display:inline-flex;align-items:baseline;gap:.45rem;font-family:var(--display);font-size:1.15rem;letter-spacing:-.01em;color:var(--ink);text-decoration:none;line-height:1}
.wordmark .mark{width:22px;height:22px;flex:0 0 22px;align-self:center}
.wordmark span{font-family:var(--ui);font-size:.875rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0;vertical-align:middle}
@keyframes ls-page-enter{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@keyframes ls-fade-in{from{opacity:0}to{opacity:1}}
@keyframes ls-rise-in{from{opacity:0;transform:translate3d(0,8px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
@keyframes ls-sheet-in{from{transform:translateY(28px)}to{transform:translateY(0)}}
@keyframes ls-skeleton{50%{opacity:.45}}
@keyframes ls-toast-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
main{width:min(460px,calc(100% - 32px));margin:16px 0 28px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:clamp(18px,4.5vw,28px);box-shadow:var(--shadow);animation:ls-page-enter var(--duration-base) var(--ease-out) both}
main.wide,main.wide-ish{width:min(1080px,calc(100% - 32px))}
main.wide-ish{width:min(640px,calc(100% - 32px))}
h1{font-family:var(--ui);font-weight:700;font-size:clamp(1.25rem,1.1rem + .7vw,1.5rem);line-height:1.15;letter-spacing:-.02em;margin:0 0 6px}
h2{font-family:var(--ui);font-size:1rem;margin:0 0 8px}
h3{font-family:var(--ui);font-size:.92rem;margin:0 0 6px}
.lead{color:var(--muted);margin:0 0 16px;font-size:.95rem}
.field{margin:0 0 12px;min-width:0}
label,.label{display:block;font-family:var(--ui);font-weight:600;font-size:.875rem;margin-bottom:6px;white-space:normal;overflow-wrap:anywhere}
input,select,textarea{max-width:100%;min-width:0}
input[type=text],input[type=email],input[type=password],input[type=search],input[type=url],input[type=number],input:not([type]),select,textarea{display:block;width:100%;min-height:var(--tap);padding:8px 12px;font:inherit;font-size:1rem;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-md);box-shadow:var(--shadow);transition:border-color var(--duration-fast) var(--ease-quick),box-shadow var(--duration-fast) var(--ease-quick)}
input[readonly]{background:var(--bg);color:var(--muted)}
input[aria-invalid=true],select[aria-invalid=true],textarea[aria-invalid=true]{border-color:var(--error)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
input:focus-visible,select:focus-visible,textarea:focus-visible{border-color:var(--focus);box-shadow:0 0 0 3px color-mix(in srgb, var(--focus) 28%, transparent)}
.pw{position:relative}.pw input{padding-right:92px}
.reveal{position:absolute;right:2px;top:2px;bottom:2px;min-height:var(--tap);min-width:var(--tap);padding:0 10px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--bg);color:var(--ink);font:600 .875rem var(--ui);cursor:pointer}
.hint{color:var(--muted);font-size:.875rem;margin:4px 0 0}.hint:empty{display:none}
.hint.small{margin-top:12px;font-size:.875rem}
.meter{margin:6px 0 0}.meter .bar{display:block;height:5px;background:var(--line);border-radius:var(--pill);overflow:hidden}
.meter .bar i{display:block;height:100%;width:0;background:var(--primary);border-radius:inherit;transition:width var(--duration-fast) var(--ease-out)}
.meter .label{display:block;font-size:.875rem;color:var(--muted);margin-top:3px}
.field-ok{color:var(--ok);font-size:.875rem;margin:4px 0 0;font-weight:600}
.field-ok[hidden]{display:none !important}
.field-error,.form-error{color:var(--error);font-size:.875rem;margin:4px 0 0;font-weight:600}
.form-error{margin-top:12px}
.check{margin:0 0 12px;min-height:var(--tap)}
.check-row{display:flex;align-items:center;gap:10px;min-height:var(--tap);cursor:pointer;font-family:var(--sans);font-weight:400;margin:0;font-size:var(--text)}
.check input[type=checkbox]{width:var(--tap);height:var(--tap);min-width:var(--tap);min-height:var(--tap);margin:0;flex:0 0 var(--tap);accent-color:var(--primary)}
.check label{font-family:var(--sans);font-weight:400;margin:0;font-size:var(--text)}
.nowrap{white-space:nowrap}
.invite-note{background:var(--note-bg);border:1px solid color-mix(in srgb, var(--ok) 25%, var(--line));border-radius:var(--radius-md);padding:8px 12px;margin:0 0 10px;font-size:.95rem;font-weight:600;color:var(--ink)}
.helper{color:var(--ink);font-size:.95rem;line-height:1.4;margin:12px 0 0;padding:10px 12px;background:var(--ok-bg);border:1px solid color-mix(in srgb, var(--ok) 25%, var(--line));border-radius:var(--radius-md)}
.mail-apps-label{font:600 .875rem var(--ui);margin:0 0 6px;color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:var(--tap);padding:8px 16px;margin-top:6px;font:600 .875rem var(--ui);border-radius:var(--radius-md);border:1px solid transparent;cursor:pointer;text-decoration:none;transition:background-color 160ms var(--ease-quick),border-color 160ms var(--ease-quick),color 160ms var(--ease-quick),box-shadow 160ms var(--ease-quick),transform var(--duration-fast) var(--ease-out)}
.btn:hover{transform:translateY(-2px)}
.btn:active{transform:scale(.98)}
[data-tip]{position:relative}
[data-tip]::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%) translateY(4px);z-index:90;max-width:min(220px,70vw);padding:6px 8px;border-radius:var(--radius-sm);background:var(--ink);color:var(--surface);font:600 .7rem var(--ui);line-height:1.3;white-space:normal;text-align:center;opacity:0;pointer-events:none;transition:opacity var(--duration-fast) var(--ease-out),transform var(--duration-fast) var(--ease-out)}
[data-tip]:hover::after{opacity:1;transform:translateX(-50%) translateY(0);transition-delay:1.5s,1.5s}
[data-tip]:focus-visible::after{opacity:1;transform:translateX(-50%) translateY(0);transition-delay:0s}
.consent-actions{display:flex;flex-direction:column;gap:12px;margin-top:14px}
.consent-actions .btn{margin-top:0}
.consent-app{display:flex;justify-content:flex-start;margin:4px 0 12px}
.consent-mark{display:grid;place-items:center;width:48px;height:48px;border-radius:14px;background:color-mix(in srgb, var(--primary) 16%, var(--surface));color:var(--primary);font:700 1.1rem var(--ui)}
.auth-help{margin-top:auto;padding:16px 0 0}
.auth-help-title{margin:0 0 6px;font:700 .95rem var(--ui)}
.auth-help p{margin:0 0 8px;color:var(--muted);font-size:.95rem}
body.auth main{display:flex;flex-direction:column}
body.auth .auth-card{display:flex;flex-direction:column;flex:1;min-height:0}
.mail-shortcuts{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 12px}
.mail-shortcuts .btn{flex:1 1 130px;margin-top:0}
.btn-primary{background:var(--primary);color:var(--primary-ink);min-height:3rem}
.btn-primary:hover{background:color-mix(in srgb, var(--primary) 88%, #000)}
.btn-secondary{background:var(--bg);color:var(--ink);border-color:transparent}
.btn-secondary:hover{background:color-mix(in srgb, var(--ink) 8%, var(--bg))}
.btn-outline{background:var(--surface);color:var(--ink);border-color:var(--line)}
.btn-outline:hover{background:var(--bg)}
.btn-danger{background:var(--warn);color:#fff;border-color:transparent;min-height:3rem}
.btn-danger:hover{background:color-mix(in srgb, var(--warn) 88%, #000)}
.btn-small{position:relative;width:auto;min-height:var(--tap);padding:0 12px;font-size:.875rem;margin:0;border-radius:var(--radius-sm)}
.btn[disabled]{opacity:.55;cursor:progress}
.icon-btn{display:inline-flex;align-items:center;justify-content:center;min-width:var(--tap);min-height:var(--tap);padding:0;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);color:var(--ink);font:600 .875rem var(--ui);cursor:pointer;box-shadow:var(--shadow)}
.icon-btn svg{width:18px;height:18px;display:block}
button.link{background:none;border:0;padding:0;min-height:var(--tap);font:inherit;color:var(--link);text-decoration:underline;cursor:pointer}
a{color:var(--link);text-underline-offset:3px}
.or{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:.875rem;margin:14px 0}
.or::before,.or::after{content:"";flex:1;border-top:1px solid var(--line)}
.switch{color:var(--muted);font-size:.875rem;margin:16px 0 0;text-align:center}
.aside{margin:-4px 0 10px;font-size:.875rem;text-align:right}
.aside a{display:inline-flex;align-items:center;min-height:var(--tap)}
.notice{background:var(--note-bg);border:1px solid color-mix(in srgb, var(--ok) 25%, var(--line));border-radius:var(--radius-lg);padding:10px 12px;margin:0 0 14px;font-size:.875rem}
.notice-warn{background:var(--warn-bg);border-color:color-mix(in srgb, var(--warn) 35%, var(--line))}
.sub{font-size:1rem;margin:18px 0 4px}
.qr{width:min(240px,100%);margin:8px 0}.qr svg{display:block;width:100%;height:auto;border-radius:var(--radius-sm)}
.codes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;margin:8px 0 12px;padding-left:1.4em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9rem}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
.tips{color:var(--muted);padding-left:18px;margin:0 0 12px}
.switch a,.check label a,.hint a{position:relative;display:inline-flex;align-items:center;min-height:24px;padding:4px 2px;margin:0 2px}
.check-row a{white-space:nowrap}
.badge{display:inline-flex;align-items:center;font:600 .75rem var(--ui);padding:2px 8px;border-radius:var(--radius-sm);border:1px solid transparent;vertical-align:middle;letter-spacing:.01em;line-height:1.45;white-space:nowrap}
.badge.ok,.badge.delivered,.badge.opened,.badge.clicked,.badge.accepted,.badge.active{background:var(--ok-bg);color:var(--ok)}
.badge.delayed,.badge.delivery_delayed,.badge.delivery-delayed{background:var(--amber-bg);color:var(--amber)}
.badge.warn,.badge.bounced,.badge.complained,.badge.failed,.badge.suppressed{background:var(--warn-bg);color:var(--warn)}
.badge.sent,.badge.queued,.badge.scheduled{background:var(--bg);color:var(--muted);border:1px solid var(--line)}
.badge.pending{background:color-mix(in srgb, var(--link) 14%, var(--surface));color:var(--link)}
.badge.expired,.badge.revoked,.badge.disabled{background:var(--bg);color:var(--muted);border:1px solid var(--line)}
.badge.owner{background:color-mix(in srgb, var(--primary) 22%, var(--surface));color:var(--ink);border:1px solid color-mix(in srgb, var(--primary) 55%, var(--line));letter-spacing:.04em;text-transform:uppercase}
.card-section{border-top:1px solid var(--line);padding:16px 0 4px}
.card-section:first-of-type{border-top:0;padding-top:4px}
.danger h2{color:var(--warn)}
details summary{cursor:pointer;color:var(--link);font-weight:700;font-family:var(--ui);margin:2px 0 8px;min-height:var(--tap);display:flex;align-items:center}
.inline-form .btn{width:auto}
.form-status{font-size:.875rem;color:var(--muted);margin:6px 0 0}.form-status:empty{display:none}
.list{list-style:none;padding:0;margin:0 0 8px}
.list li{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;min-height:var(--tap);border-bottom:1px solid var(--line)}
.list li:last-child{border-bottom:0}
.muted{color:var(--muted)}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.row>span:first-child{font-weight:700;min-width:72px}
.tabs{display:flex;flex-wrap:wrap;gap:8px 16px;margin:0 0 14px;font-family:var(--ui);font-size:.875rem;font-weight:700}
.skeleton{display:block;height:12px;border-radius:var(--pill);background:var(--line);animation:ls-skeleton 1.2s ease-in-out infinite}
.grid-form{display:grid;grid-template-columns:minmax(0,1fr);gap:0;align-items:start}
.grid-form .btn{margin-bottom:8px}
.grid-2{display:grid;grid-template-columns:1fr;gap:0 12px}
.invite-form .pair{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
.table-wrap{display:none}
table{width:100%;border-collapse:collapse;font-size:.875rem}
.role-checks,.role-chips{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0}
.role-checks label,.role-chip{position:relative;display:flex;gap:6px;align-items:center;font-family:var(--ui);font-weight:600;font-size:.875rem;min-height:var(--tap);padding:0 10px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);cursor:pointer;box-shadow:var(--shadow)}
.role-checks input,.role-chip input{width:16px;height:16px;accent-color:var(--primary);margin:0}
.role-chip:has(input:checked){background:var(--primary);color:var(--primary-ink);border-color:var(--primary)}
.role-chip:has(input:checked) input{accent-color:var(--primary)}
.perm-groups{display:grid;gap:6px;margin:6px 0}
.perm-group{border:1px solid var(--line);border-radius:10px;padding:0;background:var(--surface);overflow:hidden}
.perm-group summary,.perm-group h3{margin:0;padding:8px 12px;font-size:.875rem;font-family:var(--ui);min-height:var(--tap);display:flex;align-items:center}
.perm-group .perm-rows{padding:0 12px 6px}
.perm-switch{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:var(--tap);padding:4px 0;border-top:1px solid var(--line);font-size:.875rem}
.perm-switch input{appearance:none;width:var(--tap);height:var(--tap);min-width:var(--tap);min-height:var(--tap);flex:0 0 var(--tap);border-radius:var(--pill);background:var(--line);position:relative;cursor:pointer;transition:background var(--duration-fast) var(--ease-quick)}
.perm-switch input::after{content:"";position:absolute;top:50%;left:3px;width:20px;height:20px;margin-top:-10px;border-radius:50%;background:var(--surface);box-shadow:0 1px 3px rgb(0 0 0 / .2);transition:transform var(--duration-fast) var(--ease-out)}
.perm-switch input:checked{background:var(--primary)}
.perm-switch input:checked::after{transform:translateX(18px)}
.perm-switch input:disabled{opacity:.45;cursor:not-allowed}
.perm-list{margin:6px 0 0;padding-left:1.2em;overflow-wrap:anywhere}
#role-cards{display:grid;gap:10px}
.role-card{display:grid;grid-template-columns:40px minmax(0,1fr) 16px;align-items:center;column-gap:12px;width:100%;margin:0;padding:14px;text-align:left;color:inherit;font:inherit;cursor:pointer;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);box-shadow:var(--shadow)}
.role-card:hover{background:color-mix(in srgb, var(--ink) 4%, var(--surface))}
.role-card:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.role-mark{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:color-mix(in srgb, var(--primary) 16%, var(--surface));color:var(--primary);font:700 .75rem var(--ui);letter-spacing:.02em}
.role-main{display:flex;flex-direction:column;gap:2px;min-width:0}
.role-name{font:700 .95rem var(--ui);letter-spacing:-.02em}
.role-desc{color:var(--muted);font-size:.875rem;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.role-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px}
.role-count{color:var(--muted);font:600 .875rem var(--ui)}
.role-chevron{width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(-45deg);justify-self:end}
.user-perms{margin:8px 0 0;font-size:.875rem}
.hidden-section,[hidden]{display:none !important}
th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:middle}
th{font-family:var(--ui);color:var(--muted);font-size:.875rem;text-transform:uppercase;letter-spacing:.06em}
td .btn-small{margin-right:8px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
footer{color:var(--muted);font-size:.875rem;padding:0 16px calc(16px + var(--safe-bottom));text-align:center;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:8px}
footer a{color:var(--muted);display:inline-flex;align-items:center;min-height:var(--tap);padding:0 6px}

/* ---- Auth: full-bleed on phones, card on desktop ---- */
body.auth{--text:1rem;align-items:stretch;padding-bottom:var(--kb,0px)}
body.auth header.top{width:100%;padding:calc(10px + var(--safe-top)) 20px 0}
body.auth main{width:100%;margin:4px 0 0;background:transparent;border:0;box-shadow:none;border-radius:0;padding:4px 20px calc(28px + var(--kb,0px));flex:1}
body.auth footer{padding-bottom:calc(20px + var(--safe-bottom) + var(--kb,0px))}
body.auth h1{margin-bottom:4px}
body.auth .auth-card .btn-primary{position:sticky;bottom:calc(8px + var(--kb,0px) + var(--safe-bottom));z-index:3}

/* ---- Account & admin shells ---- */
body.account,body.admin{align-items:stretch}
body.account{--text:1rem}
body.account header.top,body.admin header.top{display:none}
body.admin h1.page-title,body.account main > h1{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.app-bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:8px;width:100%;min-height:calc(var(--bar) + var(--safe-top));padding:var(--safe-top) 10px 0;background:color-mix(in srgb, var(--bg) 88%, transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-bottom:1px solid var(--line)}
.app-bar .wordmark{flex:0 0 auto;font-size:1.05rem}
.app-bar .app-title{flex:1;min-width:0;margin:0;font-family:var(--ui);font-size:.9rem;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.app-bar .icon-btn{border-color:transparent;background:transparent}
.app-who{display:inline-flex;align-items:center;gap:8px;margin-left:auto;min-height:var(--tap);padding:0 4px;color:inherit;text-decoration:none;border-radius:var(--radius-md)}
.app-who-avatar{width:32px;height:32px;border-radius:50%;object-fit:cover;background:var(--surface);flex:0 0 32px}
.app-who-name{font:700 .875rem var(--ui);max-width:10ch;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.app-org{width:auto;max-width:10rem;min-height:var(--tap);margin:0;padding:4px 8px;font-size:.875rem}
body.account main,body.admin main{width:100%;max-width:100%;margin:0;background:transparent;border:0;box-shadow:none;border-radius:0;padding:8px 14px calc(var(--dock) + var(--safe-bottom) + 20px);animation:ls-fade-in var(--duration-base) var(--ease-out) both}
body.account .card-section{padding:14px 0 4px;margin:0;background:transparent;border:0;border-top:1px solid var(--line);border-radius:0;box-shadow:none}
body.account .card-section:first-of-type{padding-top:8px;border-top:0}
.profile-hero{margin-bottom:10px}
.profile-avatar-row{display:flex;align-items:center;gap:14px}
.profile-avatar{width:72px;height:72px;border-radius:50%;object-fit:cover;box-shadow:0 4px 14px rgb(9 18 35 / .12);background:var(--surface)}
@media (prefers-reduced-motion: no-preference){
  .motion-safe-enter{animation:ls-fade-in var(--duration-base) var(--ease-out) both, ls-rise-in var(--duration-base) var(--ease-out) both}
  .profile-avatar{transition:transform var(--duration-fast) var(--ease-out),opacity var(--duration-fast) var(--ease-out)}
  .profile-avatar-row:hover .profile-avatar{transform:translateY(-2px)}
}
@media (prefers-reduced-motion: reduce){
  .motion-safe-enter{animation:ls-fade-in var(--duration-fast) var(--ease-out) both}
}
body.admin .panel{background:transparent;border:0;box-shadow:none;border-radius:0;padding:0;margin:0}
body.account footer,body.admin footer{padding-bottom:calc(var(--dock) + var(--safe-bottom) + 12px)}

/* Dock */
.dock{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;justify-content:space-around;align-items:stretch;min-height:calc(var(--dock) + var(--safe-bottom));padding:2px 4px var(--safe-bottom);background:color-mix(in srgb, var(--surface) 92%, transparent);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border-top:1px solid var(--line);box-shadow:0 -8px 24px rgb(9 18 35 / .06)}
.dock a,.dock button{position:relative;flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:var(--tap);margin:0;padding:4px 2px;border:0;background:none;color:var(--muted);font:700 .875rem/1.15 var(--ui);letter-spacing:.01em;text-decoration:none;text-align:center;cursor:pointer;border-radius:10px;overflow-wrap:anywhere}
.nav-badge{display:inline-flex;align-items:center;justify-content:center;min-width:1.25rem;height:1.25rem;padding:0 5px;border-radius:var(--pill);background:var(--warn);color:#fff;font:700 .75rem var(--ui);line-height:1}
.dock .nav-badge{position:absolute;top:2px;right:calc(50% - 18px)}
.more-nav{display:flex;flex-direction:column;gap:0;padding:0 0 16px}
.more-heading{margin:14px 0 4px;font:700 .875rem var(--ui);color:var(--muted);letter-spacing:.04em;text-transform:uppercase}
.more-heading:first-child{margin-top:0}
.more-link{grid-template-columns:32px minmax(0,1fr) auto}
.more-ico{color:var(--primary)}
.more-ico svg{width:16px;height:16px;display:block}
.dock a svg,.dock button svg{width:20px;height:20px;display:block}
.dock a.is-active,.dock button.is-active{color:var(--ink)}
.dock a.is-active svg,.dock button.is-active svg{color:var(--primary)}
.dock .hidden-section,[hidden]{display:none !important}

/* FAB - icon-led, compact */
.fab{position:fixed;right:calc(12px + var(--safe-right));bottom:calc(var(--dock) + var(--safe-bottom) + 12px);z-index:35;display:inline-flex;align-items:center;justify-content:center;gap:0;width:48px;height:48px;min-width:48px;min-height:48px;padding:0;margin:0;border:0;border-radius:var(--pill);background:var(--primary);color:var(--primary-ink);font:700 .8rem var(--ui);box-shadow:0 8px 18px color-mix(in srgb, var(--primary) 45%, transparent);cursor:pointer}
.fab svg{width:22px;height:22px;display:block}
.fab .fab-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.fab.hidden-section,[hidden]{display:none !important}

/* Filters: search inline with chips */
.filters{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 6px}
.search-inline{display:flex;align-items:center;flex:1 1 140px;min-width:0;min-height:var(--tap);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);overflow:hidden;box-shadow:var(--shadow)}
.search-inline input{border:0;min-height:var(--tap);padding:8px 4px 8px 12px;border-radius:0;background:transparent;font-size:1rem}
.search-inline .icon-btn{border:0;background:transparent;flex:0 0 var(--tap);border-radius:0}
.filters .chips{flex:1 1 auto;min-width:0;margin:0;padding:0}
.user-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1 1 100%}
.sort-select,.filter-select{flex:1 1 120px;width:auto;min-width:112px;min-height:var(--tap);padding:6px 32px 6px 10px;font-size:.875rem}
.search-clear{font-size:1.15rem;line-height:1}
.user-count{margin:0 0 6px}
.user-extra-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%}
.filter-chips{margin:0 0 8px}
.filter-chips .chip {background:var(--bg)}
.users-bulk{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px;padding:8px 0;border-bottom:1px solid var(--line)}
.users-bulk .hint{margin:0;flex:1 1 100%}
.users-bulk .btn{width:auto;margin:0}
.scroll-sentinel{height:1px}
.users-foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0 0}
.users-foot .btn{width:auto;margin:0}
.users-foot #users-top{position:sticky;bottom:calc(var(--dock) + var(--safe-bottom) + 12px);z-index:12}
.chips{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;padding:4px 0;margin:0 0 6px;scrollbar-width:none}
.chips::-webkit-scrollbar{display:none}
.chip{position:relative;flex:0 0 auto;min-height:var(--tap);padding:0 12px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);color:var(--ink);font:600 .875rem var(--ui);cursor:pointer;box-shadow:var(--shadow)}
.chip:hover{background:var(--bg)}
.chip[aria-pressed=true],.chip.is-on{background:var(--primary);color:var(--primary-ink);border-color:var(--primary)}

/* Compact list rows - full width, no wrapping card */
.card-list{display:flex;flex-direction:column;gap:0}
.item-card,.item-row-compact{display:grid;grid-template-columns:32px minmax(0,1fr);align-items:center;column-gap:10px;row-gap:2px;width:100%;text-align:left;padding:8px 0;min-height:var(--tap);border:0;border-bottom:1px solid var(--line);border-radius:0;background:transparent;color:inherit;font:inherit;cursor:pointer;text-decoration:none;box-shadow:none;transition:background var(--duration-fast) var(--ease-out),transform var(--duration-fast) var(--ease-out)}
.item-card:hover,.item-row-compact:hover{transform:translateY(-2px)}
.item-card:active,.item-row-compact:active{transform:scale(.98)}
.user-swipe{position:relative;overflow:hidden;border-bottom:1px solid var(--line)}
.user-swipe .item-card{border-bottom:0;background:var(--surface);transition:transform var(--duration-fast) var(--ease-out),background var(--duration-fast) var(--ease-out)}
.user-swipe-actions{position:absolute;inset:0 0 0 auto;display:flex;align-items:stretch;z-index:0}
.user-swipe-actions .btn{width:auto;min-width:88px;margin:0;border-radius:0;height:100%}
.user-row-select{display:flex;align-items:center;gap:8px}
.user-row-select input{width:var(--tap);height:var(--tap);flex:0 0 var(--tap);accent-color:var(--primary)}
.user-row-select .item-card{flex:1;min-width:0}
.stacked-actions{display:flex;flex-direction:column;gap:8px;padding-bottom:16px}
.stacked-actions .btn{width:100%;margin:0}
.item-card > .avatar{grid-row:1 / span 2}
.item-card:hover,.item-row-compact:hover{background:color-mix(in srgb, var(--ink) 4%, var(--surface));box-shadow:none}
.item-card:active,.item-row-compact:active{background:color-mix(in srgb, var(--ink) 7%, transparent)}
.avatar{display:inline-flex;align-items:center;justify-content:center;flex:0 0 32px;width:32px;height:32px;border-radius:50%;background:color-mix(in srgb, var(--primary) 22%, var(--surface));color:var(--ink);font:700 .75rem var(--ui);letter-spacing:.02em}
.item-main{flex:1;min-width:0}
.item-line{display:flex;flex-direction:column;align-items:stretch;gap:0;min-width:0}
.item-card .item-title,.item-row-compact .item-title{font-family:var(--ui);font-weight:700;font-size:.9rem;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.item-card .item-email,.item-card .item-meta,.item-row-compact .item-email,.item-row-compact .item-meta{color:var(--muted);font-size:.875rem;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;margin:0}
.item-chips{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-start;align-items:center;max-width:none;grid-column:2;margin-top:2px}
.badge.role-admin{background:color-mix(in srgb, var(--link) 14%, var(--surface));color:var(--link)}
.badge.role-lead{background:var(--ok-bg);color:var(--ok)}
.badge.role-more{background:var(--bg);color:var(--muted);border:1px solid var(--line)}
.item-card .item-row{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;justify-content:space-between;margin-top:0}
.item-card .item-actions{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 2px;grid-column:2 / -1}
.log-row,.key-row{grid-template-columns:minmax(0,1fr) auto}
.key-row{align-items:center;cursor:default}
.key-row .item-title,.key-row .item-meta{grid-column:1;white-space:normal}
.key-row .item-actions{grid-column:2;grid-row:1 / span 2;margin:0;align-self:center}
.log-row .item-main{grid-column:1}
.log-row .log-time{grid-column:2}
.empty{color:var(--muted);padding:16px 8px;text-align:center;font-size:.875rem}
.empty-state{padding:18px 8px;text-align:center}
.empty-title{margin:0;font-family:var(--ui);font-weight:700;font-size:.9rem}
.empty-hint{margin:4px 0 0;color:var(--muted);font-size:.875rem;line-height:1.4}
.skeleton-row{display:grid;grid-template-columns:32px minmax(0,1fr) 72px;align-items:center;gap:10px;min-height:var(--tap);padding:8px 0;border-bottom:1px solid var(--line)}
.skeleton-row .avatar-sk{width:32px;height:32px;border-radius:50%}
.skeleton-lines{display:flex;flex-direction:column;gap:6px;min-width:0}
.skeleton-row .line{height:8px;width:100%}
.skeleton-row .line.short{width:55%}
.skeleton-row .line.chip{height:16px;width:72px;border-radius:var(--pill)}
.log-time[data-exact]{text-decoration:underline;text-decoration-style:dotted;text-underline-offset:2px}
.day-head{position:sticky;top:0;z-index:4;margin:0;padding:8px 0 6px;background:color-mix(in srgb, var(--surface) 92%, transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font:700 .875rem var(--ui);color:var(--muted);letter-spacing:.02em}
.log-detail{display:flex;flex-direction:column;gap:10px;padding-bottom:calc(16px + var(--safe-bottom))}
.log-detail dt{margin:0;color:var(--muted);font:700 .875rem var(--ui)}
.log-detail dd{margin:2px 0 8px;overflow-wrap:anywhere}
.log-detail pre{margin:0;padding:10px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg);overflow:auto;font:600 .8rem ui-monospace,monospace;white-space:pre-wrap}
.log-retention{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
.log-retention label{font:600 .875rem var(--ui)}
.log-retention input{min-height:var(--tap);width:5.5rem;padding:0 8px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);color:var(--ink);font:inherit}
.log-retention .btn{width:auto;margin:0}
@media (prefers-reduced-motion:reduce){
  .day-head{backdrop-filter:none;-webkit-backdrop-filter:none}
}

/* Log rows: timestamp on the right */
.log-row{align-items:flex-start;cursor:pointer;padding:8px 0}
.log-row .item-main{padding-right:8px}
.log-row .item-line{flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px}
.log-row .badge{flex:0 0 auto;width:auto;align-self:center}
.log-time{flex:0 0 auto;margin-left:auto;color:var(--muted);font-size:.875rem;font-variant-numeric:tabular-nums;white-space:nowrap;padding-top:2px}

/* Admin home */
.stat-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 14px}
.stat-card{display:block;min-width:0;padding:10px 8px 8px;border:1px solid var(--line);border-radius:12px;background:var(--surface);text-decoration:none;color:inherit;min-height:var(--tap);overflow:hidden}
.stat-card .stat-value{display:block;font-family:var(--ui);font-weight:700;font-size:1.05rem;letter-spacing:-.02em;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stat-card .stat-label{display:block;color:var(--muted);font-size:.875rem;margin-top:2px;line-height:1.3;overflow-wrap:anywhere}
.home-block{margin:0 0 14px}
.home-block .panel-head{margin-bottom:0}
.home-block .panel-head a{font:700 .875rem var(--ui);color:var(--link);min-height:var(--tap);display:inline-flex;align-items:center}

/* Sheets / drawers */
.backdrop{position:fixed;inset:0;z-index:70;background:rgb(12 40 28 / .45);animation:ls-fade-in var(--duration-fast) var(--ease-quick) both}
.sheet{position:fixed;left:0;right:0;bottom:0;z-index:80;max-height:min(92dvh,920px);overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius-xl) var(--radius-xl) 0 0;box-shadow:var(--shadow-sheet);padding:8px 16px 0;animation:ls-sheet-in var(--duration-base) var(--ease-out) both;padding-bottom:var(--kb,0px)}
body.sheet-open .fab,body.sheet-open .dock,body.sheet-open .app-bar{visibility:hidden;pointer-events:none}
.sheet-handle{width:36px;height:4px;border-radius:var(--pill);background:var(--line);margin:4px auto 10px;position:relative;touch-action:none}
.sheet-handle::before{content:"";position:absolute;left:-32px;right:-32px;top:-14px;bottom:-14px}
.sheet h2{margin:0 40px 10px 0;font-size:1.125rem;font-weight:600;letter-spacing:-.02em}
.sheet-close{position:absolute;top:8px;right:8px}
html.sheet-open,body.sheet-open{overflow:hidden;overscroll-behavior:none}
.sheet.is-dragging{animation:none;transition:none}
.sheet .invite-form,.sheet .org-form,.sheet #user-sheet-body{padding-bottom:calc(16px + var(--safe-bottom))}
.sheet-actions{position:sticky;bottom:0;z-index:2;margin:8px -16px 0;padding:10px 16px calc(12px + var(--safe-bottom) + var(--kb,0px));background:color-mix(in srgb, var(--surface) 94%, transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-top:1px solid var(--line)}
.sheet-actions .btn{margin:0}
.confirm-actions{display:flex;gap:8px;flex-wrap:wrap}
.confirm-actions .btn{flex:1 1 120px}
#confirm-reason{width:100%;min-height:72px;resize:vertical;font:inherit;padding:8px 12px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--surface);color:var(--ink);box-shadow:var(--shadow)}
#confirm-reason:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.toast{position:sticky;top:calc(var(--bar) + var(--safe-top));z-index:25;background:var(--note-bg);border:1px solid color-mix(in srgb, var(--ok) 25%, var(--line));border-radius:var(--radius-lg);padding:8px 12px;margin:0 0 8px;font-size:.875rem;animation:ls-toast-in var(--duration-fast) var(--ease-out) both}
.toast[hidden],.form-error[hidden]{display:none}
.session-icon svg{width:18px;height:18px}
#sessions .item-card{grid-template-columns:32px minmax(0,1fr) auto}
#sessions .item-card .badge{width:auto;justify-self:end}

/* Pull-to-refresh cue */
.ptr{height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;color:var(--muted);font:700 .875rem var(--ui);transition:height var(--duration-fast) var(--ease-out)}
.ptr.is-shown{height:32px}
.list-fresh{margin:0 0 8px;color:var(--muted);font-size:.8125rem}
.list-pad{display:block;width:100%;pointer-events:none}

/* Admin panels: one section at a time on small screens */
body.admin main > .panel{display:none}
body.admin main > .panel.is-current{display:block}
body.admin .panel-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;margin:0 0 4px}
body.admin .panel-head h2,body.admin .panel-title{margin:0;font-size:.95rem}
body.admin .panel-hint{margin:0 0 8px}
.auth-panel{display:none}
.colhead{display:none}
.dock .rail-brand,.dock a.rail-only,.dock p.rail-only{display:none}
.dock .nav-group{margin:12px 12px 4px;font:700 .7rem var(--ui);letter-spacing:.08em;text-transform:uppercase;color:var(--rail-muted)}
.dock a.nav-sub{padding-left:22px}
.wizard-step[hidden]{display:none}
.org-tabs{margin:8px 0 12px}
.identity-name{font-family:var(--ui);font-weight:700;font-size:1.35rem;letter-spacing:-.03em;line-height:1.12;margin:10px 0 6px}
.identity-email{margin:0 0 6px}
.identity-photo{display:block}
@media (max-width:959px){
  .fab{display:none !important}
}
@media (orientation:landscape) and (max-width:959px) and (max-height:500px){
  :root{--dock:2.75rem;--bar:2.25rem}
  .dock a > span:not(.nav-badge),.dock button > span:not(.nav-badge){position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .app-who-name,.app-bar .wordmark span,.app-org{display:none}
  .app-bar .wordmark{font-size:0}
  .app-bar .wordmark .mark{width:22px;height:22px}
}

@media (min-width:600px){
  body.auth{align-items:center}
  body.auth main{width:min(400px,calc(100% - 32px));margin:24px auto 32px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:28px;box-shadow:var(--shadow);flex:none}
  .grid-form .btn{margin-bottom:14px}
  .invite-form .grid-2,.invite-form .grid-2 .pair{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
  .fab{width:auto;padding:0 16px 0 14px;gap:8px}
  .fab .fab-label{position:static;width:auto;height:auto;clip:auto;overflow:visible}
  .stat-grid{gap:12px}
}
@keyframes ls-auth-in{from{clip-path:inset(0 0 0 8%)}to{clip-path:inset(0)}}
@property --beam{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes ls-beam{to{--beam:360deg}}
@media (min-width:960px){
  *{scrollbar-width:thin;scrollbar-color:#8fb39f transparent}
  body.auth{display:grid;grid-template-columns:minmax(300px,38vw) minmax(0,1fr);grid-template-rows:1fr auto;align-items:stretch;min-height:100dvh;background:var(--rail)}
  body.auth .auth-panel{display:flex;flex-direction:column;justify-content:space-between;gap:16px;grid-column:1;grid-row:1 / -1;padding:40px 40px 48px;color:var(--rail-ink)}
  body.auth .auth-panel .wordmark{color:var(--rail-ink);font-size:1.55rem}
  body.auth .auth-panel .wordmark span{color:var(--rail-muted)}
  body.auth .auth-panel .mark{width:28px;height:28px}
  .auth-panel-title{margin:12px 0 0;max-width:11ch;font-family:var(--ui);font-weight:700;font-size:clamp(2rem,3vw,2.75rem);letter-spacing:-.04em;line-height:1.02}
  .auth-points{list-style:none;margin:8px 0 0;padding:0;max-width:28ch;color:var(--rail-muted);font-size:.98rem}
  .auth-points li{padding:8px 0;border-top:1px solid color-mix(in srgb, var(--rail-ink) 22%, transparent)}
  body.auth header.top{display:none}
  body.auth main{grid-column:2;grid-row:1;width:100%;max-width:none;margin:0;min-height:0;align-self:stretch;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;border:0;border-radius:36px 0 0 0;box-shadow:none;padding:48px clamp(36px,5vw,84px);background:var(--surface);color:var(--ink)}
  body.auth footer{grid-column:2;grid-row:2;margin:0;background:var(--surface);color:var(--muted);text-align:left;padding:4px clamp(36px,5vw,84px) 22px}
  body.auth footer a{color:var(--muted)}
  body.auth main > *{width:min(420px,100%)}
  body.auth .lead-generic{display:none}
  body.auth .auth-help{display:none}
  body.account,body.admin{align-items:stretch}
  body.account{--text:1rem}
  body.account .app-bar,body.admin .app-bar{display:none}
  body.account h1.page-title{position:static;width:auto;height:auto;overflow:visible;clip:auto;font-family:var(--ui);font-weight:700;font-size:1.85rem;letter-spacing:-.04em;line-height:1.1;margin:0 0 20px}
  #h-users{position:static;width:auto;height:auto;overflow:visible;clip:auto;font-family:var(--ui);font-weight:700;font-size:1.35rem;margin:0 0 14px}
  .dock .rail-brand{display:flex;align-items:center;margin:2px 8px 16px;color:var(--rail-ink);font-size:1.2rem}
  .dock .rail-brand span{color:var(--rail-muted)}
  .dock .rail-brand .mark{width:26px;height:26px;flex-basis:26px}
  body.admin .dock,body.account .dock{left:0;right:auto;top:0;bottom:0;width:248px;min-height:100%;flex-direction:column;justify-content:flex-start;align-items:stretch;gap:2px;padding:22px 12px 18px;border:0;box-shadow:none;background:var(--rail);overflow:auto}
  .dock a,.dock button{flex:0 0 auto;flex-direction:row;justify-content:flex-start;gap:10px;min-height:var(--tap);padding:9px 12px;font-size:.88rem;color:var(--rail-muted);border-radius:12px}
  .dock a svg,.dock button svg{width:18px;height:18px;color:inherit}
  .dock a:hover,.dock button:hover{background:color-mix(in srgb, #fff 8%, transparent);color:var(--rail-ink)}
  .dock a.is-active,.dock button.is-active{background:var(--paper);color:var(--ink)}
  .dock a.is-active svg,.dock button.is-active svg{color:var(--primary)}
  .dock a.rail-only{display:flex}
  .dock p.rail-only{display:block}
  #dock-more{display:none}
  body.admin main,body.account main{width:auto;max-width:1180px;margin:0 0 0 248px;padding:28px 36px 48px;background:transparent}
  body.admin footer,body.account footer{margin-left:248px;padding:4px 36px 28px;text-align:left}
  body.account main > .switch{display:none}
  .account-layout{display:grid;grid-template-columns:minmax(280px,340px) minmax(0,1fr);gap:22px;align-items:start}
  .account-side{position:sticky;top:24px}
  .identity{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);padding:26px 22px 18px;box-shadow:var(--shadow)}
  .identity-photo{width:84px;height:84px;border-radius:22px;margin:0 0 14px}
  .identity-name{font-size:1.75rem;margin:0 0 8px}
  .identity .btn,.account-work .btn,.account-security .btn,body.account .danger .btn{width:auto}
  .account-work{display:flex;flex-direction:column;gap:16px}
  .account-work .plate,.account-security .plate{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);padding:18px 18px 12px;box-shadow:var(--shadow)}
  .account-security{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-top:16px}
  body.account .danger{margin-top:22px}
  body.account main:has(.profile-stage){max-width:980px}
  .profile-stage{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);padding:26px 26px 18px;box-shadow:var(--shadow)}
  .profile-hero{display:grid;grid-template-columns:112px minmax(0,1fr);gap:8px 18px;align-items:center}
  .profile-stage .profile-avatar{width:112px;height:112px;border-radius:28px;grid-row:1 / span 2}
  #profile-form{grid-template-columns:1fr 1fr}
  #profile-form .form-block,#profile-form .appearance,#profile-form fieldset.field,#profile-form .profile-save-bar,#profile-form .form-status{grid-column:1 / -1}
  #profile-form .btn-primary{justify-self:start}
  body.admin main > #home.is-current{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px 20px;align-items:start}
  body.admin #home .stat-grid,body.admin #home > .panel-title{grid-column:1 / -1}
  body.admin #home .home-block:last-child{grid-column:1 / -1}
  .stat-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);overflow:hidden;box-shadow:var(--shadow)}
  .stat-card{display:flex;flex-direction:column;gap:2px;border:0;border-radius:0;border-right:1px solid var(--line);background:transparent;padding:16px 18px 18px;min-height:0}
  .stat-card:last-child{border-right:0}
  .stat-card:hover{background:color-mix(in srgb, var(--primary) 8%, var(--surface))}
  .stat-card .stat-label{order:-1;margin:0 0 4px;font-size:.875rem;color:var(--muted);white-space:normal}
  .stat-card .stat-value{font-size:1.65rem;letter-spacing:-.04em}
  .card-list{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-xl);overflow:hidden;box-shadow:var(--shadow)}
  .item-card,.item-row-compact{padding:13px 16px;min-height:62px;column-gap:14px}
  .card-list > .item-card:last-child,.card-list > .item-row-compact:last-child{border-bottom:0}
  .avatar{width:40px;height:40px;flex-basis:40px;border-radius:12px}
  .item-chips{max-width:none}
  .search-inline{flex:0 1 340px;background:var(--surface)}
  #role-cards{grid-template-columns:1fr 1fr;gap:12px}
  .sheet{left:auto;right:0;top:0;bottom:0;width:min(460px,100%);max-height:100dvh;border-radius:0;box-shadow:-22px 0 48px rgb(8 24 16 / .2);animation:ls-page-enter var(--duration-base) var(--ease-out) both}
  #role-sheet.sheet,#org-sheet.sheet{width:min(640px,100%)}
  .sheet-handle{display:none}
  .fab{right:28px;bottom:28px}
  code{font-family:ui-monospace,"Cascadia Mono","Segoe UI Mono",monospace;font-size:.84em}
}
@media (min-width:960px) and (prefers-reduced-motion:no-preference){
  body.auth main{animation:ls-auth-in 680ms var(--ease-out) both}
}
@media (min-width:960px){
  body.auth main{align-items:center;justify-content:center;padding:56px clamp(40px,6vw,96px) 28px;border-radius:36px 0 0 36px}
  body.auth .auth-card{width:min(420px,100%);padding:0;background:transparent;border:0;box-shadow:none}
  body.auth main > *{width:auto}
  body.auth footer{justify-content:center;text-align:center}
  #h-users,body.admin #home > .panel-title{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);font-size:1rem}
  body.admin main,body.account main{max-width:none;min-height:calc(100dvh - 48px)}
  .account-work{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(260px,.85fr);align-items:start}
  .account-work #apps-directory{grid-column:1 / -1}
  .account-security .plate{min-height:148px}
  .list li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}
  .profile-stage{display:grid;grid-template-columns:240px minmax(0,1fr);gap:12px 36px;align-items:start}
  .profile-hero{grid-column:1;grid-row:1;display:flex;flex-direction:column;align-items:flex-start;gap:12px}
  .profile-stage .profile-avatar{width:120px;height:120px;grid-row:auto}
  #profile-form{grid-column:2;grid-row:1 / span 2}
  body.admin main > #home.is-current{grid-template-columns:repeat(3,minmax(0,1fr))}
  body.admin #home .home-block:last-child{grid-column:auto}
  body.admin .panel.is-current > .panel-head h2,
  body.admin .panel.is-current > .panel-title,
  #h-users{font-size:1.65rem;letter-spacing:-.035em;line-height:1.1;margin:0 0 8px}
  .colhead{display:none}
  .colhead,.item-row-compact{grid-template-columns:44px minmax(0,1fr) auto}
  .colhead{display:grid;align-items:center;gap:14px;padding:0 16px 8px;color:var(--muted);font:700 .875rem var(--ui);letter-spacing:.04em;text-transform:uppercase}
  .colhead-log{grid-template-columns:minmax(0,1fr) auto}
  .item-row-compact .item-line{flex-direction:row;align-items:baseline;gap:16px}
  .item-row-compact .item-email{margin-left:auto}
  body.admin #users.is-current,
  body.admin #invites.is-current,
  body.admin #emails.is-current,
  body.admin #audit.is-current,
  body.admin #overrides.is-current{display:flex;flex-direction:column;gap:10px}
  body.admin #domains.is-current{display:grid;grid-template-columns:minmax(280px,380px) minmax(0,1fr);gap:8px 28px;align-items:start}
  body.admin #domains.is-current .panel-head,
  body.admin #domains.is-current .panel-hint{grid-column:1 / -1}
  body.admin #onboarding.is-current .onboarding-form{display:grid;grid-template-columns:1fr 1fr;column-gap:28px;align-items:start}
  body.admin #onboarding.is-current .onboarding-form .field,
  body.admin #onboarding.is-current .onboarding-form .sheet-actions,
  body.admin #onboarding.is-current .onboarding-form .form-status{grid-column:1 / -1}
  body.admin #keys.is-current{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(260px,.75fr);gap:12px 22px;align-items:start}
  body.admin #keys.is-current .panel-head,
  body.admin #keys.is-current .panel-hint,
  body.admin #keys.is-current .chips,
  body.admin #keys.is-current .colhead{grid-column:1 / -1}
  body.admin #keys.is-current .home-block{grid-column:2;grid-row:5;margin:0}
}
/* Onboarding checklist + apps directory (account) and admin toggles */
.onboarding-card{animation:ls-page-enter var(--duration-base) var(--ease-out) both}
.checklist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.checklist li{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:14px;background:var(--bg)}
.checklist li.is-done{opacity:.72}
.checklist .check-mark{flex:0 0 22px;width:22px;height:22px;border-radius:999px;border:2px solid var(--line);display:inline-flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:800;margin-top:1px}
.checklist li.is-done .check-mark{background:var(--primary);border-color:var(--primary);color:var(--primary-ink)}
.checklist .check-body{flex:1;min-width:0}
.checklist .check-title{font:700 .9rem var(--ui);margin:0 0 2px}
.checklist .check-meta{margin:0;color:var(--muted);font-size:.875rem}
.checklist .check-actions{margin-top:6px;display:flex;flex-wrap:wrap;gap:8px}
.checklist .check-actions .btn{width:auto;margin:0;min-height:var(--tap);padding:8px 14px}
.app-dir-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.app-dir-list a{display:block;padding:12px 14px;border:1px solid var(--line);border-radius:14px;text-decoration:none;color:inherit;background:var(--bg);transition:transform var(--duration-fast) var(--ease-out)}
.app-dir-list a:hover{border-color:var(--primary)}
.app-dir-list a:active{transform:scale(.98)}
.app-dir-list .app-name{font:700 .92rem var(--ui);color:var(--link)}
.app-dir-list .app-blurb{margin:2px 0 0;color:var(--muted);font-size:.875rem}
.app-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.app-grid > li{position:relative}
.app-grid.is-list{grid-template-columns:1fr}
.app-grid.is-list .app-tile{flex-direction:row;align-items:center;min-height:60px;padding:10px 12px}
.apps-toolbar{display:flex;gap:8px;align-items:center;margin:8px 0 12px}
.apps-toolbar input[type=search]{flex:1;min-width:0}
.apps-toolbar .btn{flex:0 0 auto;width:auto;margin:0}
.app-tile{display:flex;flex-direction:column;gap:8px;min-height:112px;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--surface);color:inherit;text-decoration:none;box-shadow:var(--shadow);transition:border-color var(--duration-fast) var(--ease-out),transform var(--duration-fast) var(--ease-out);position:relative}
.app-tile:hover{border-color:var(--primary)}
.app-tile:active{transform:scale(.98)}
.app-tile.is-locked{opacity:.88}
.app-tile-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:color-mix(in srgb, var(--primary) 16%, var(--surface));color:var(--primary);font:700 1rem var(--ui)}
.app-tile-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.app-tile-name{font:700 .92rem var(--ui);color:var(--ink)}
.app-tile-blurb{color:var(--muted);font-size:.875rem;line-height:1.35}
.app-tile-sk{height:112px;border-radius:14px}
.app-grid > li .pin{position:absolute;top:6px;right:6px;z-index:1;width:40px;min-height:40px;padding:0;border:0;border-radius:10px;background:transparent;color:var(--muted);cursor:pointer}
.app-grid > li .pin.is-on{color:var(--primary)}
.app-tile .badge{align-self:flex-start}
.a2hs{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.a2hs .btn{width:auto;margin:0}
.ls-tip{position:fixed;top:0;left:0;z-index:40;max-width:min(240px,calc(100vw - 24px));padding:6px 10px;border-radius:8px;background:var(--ink);color:var(--surface);font:600 .75rem var(--ui);box-shadow:var(--shadow);pointer-events:none;transform:translate(-9999px,-9999px)}
@media (prefers-reduced-motion:reduce){
  .app-tile:active{transform:none}
  .app-tile{transition:border-color var(--duration-fast) linear}
}
.group-list{display:flex;flex-direction:column;padding:0;border:1px solid var(--line);border-radius:var(--radius-xl);background:var(--surface);overflow:hidden;box-shadow:var(--shadow)}
.group-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 12px;min-height:56px;padding:12px 16px;text-decoration:none;color:inherit;border-bottom:1px solid var(--line)}
.group-row:last-child{border-bottom:0}
.group-row:hover{background:color-mix(in srgb, var(--ink) 4%, var(--surface))}
.group-title{grid-column:1;font:700 .95rem var(--ui);color:var(--ink)}
.group-meta{grid-column:1;font-size:.875rem;color:var(--muted)}
.group-row .role-chevron{grid-column:2;grid-row:1 / span 2}
.greeting .identity-name{margin:0;font:700 1.2rem/1.2 var(--ui);letter-spacing:-.03em}
.greeting .hint{margin:4px 0 0}
.perm-keys code{font-size:.82rem}
#2fa-details summary{font:700 1.05rem var(--ui);color:var(--ink)}
.resource-links{margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
.resource-links a{display:inline-flex;align-items:center;min-height:var(--tap);margin:0 10px 6px 0;padding:0 4px;color:var(--link);font-weight:700;font-size:.875rem}
.onboarding-form .check{margin:0 0 6px}
.onboarding-form textarea{min-height:96px;resize:vertical}
#ob-expiry-days-wrap{max-width:220px}

@view-transition { navigation: auto; }
::view-transition-old(ls-stage){animation:320ms var(--ease-out) both vt-leave}
::view-transition-new(ls-stage){animation:480ms var(--ease-out) both vt-arrive}
header .wordmark{view-transition-name:ls-mark}
nav.dock{view-transition-name:ls-dock}
main{view-transition-name:ls-stage}
@keyframes vt-leave{to{opacity:0;transform:translateY(-8px)}}
@keyframes vt-arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
::selection{background:color-mix(in srgb, var(--primary) 28%, var(--surface));color:var(--ink)}
*{scrollbar-color:var(--line) transparent}
.slot{display:flex;align-items:center;gap:10px;min-height:3rem;padding:0 12px 0 14px;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:0 1px 0 rgb(20 32 40 / .04)}
.slot:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px color-mix(in srgb, var(--focus) 28%, transparent)}
.slot .pw{flex:1;min-width:0}
.slot input,.slot select,.slot textarea{border:0;background:transparent;box-shadow:none;min-height:var(--tap);padding:8px 0;border-radius:0}
.slot input:focus-visible,.slot select:focus-visible,.slot textarea:focus-visible{border:0;box-shadow:none}
.slot-icon{display:flex;flex:0 0 20px;color:var(--primary)}
.slot-icon svg{width:20px;height:20px;display:block}
select{appearance:none;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%233d5160' stroke-width='2' stroke-linecap='round'><path d='m6 9 6 6 6-6'/></svg>");background-repeat:no-repeat;background-position:right 12px center;background-size:16px;padding-right:36px}
.slot select{background-position:right 0 center;padding-right:28px}
.check input[type=checkbox]{position:relative;appearance:none;width:var(--tap);height:var(--tap);min-width:var(--tap);min-height:var(--tap);border:0;border-radius:0;background:transparent;display:grid;place-items:center;accent-color:auto}
.check input[type=checkbox]::before{content:"";width:22px;height:22px;border:1.5px solid var(--line);border-radius:7px;background:var(--surface)}
.check input[type=checkbox]:checked::before{background:var(--primary);border-color:var(--primary)}
.check input[type=checkbox]:checked::after{content:"";position:absolute;width:5px;height:9px;border:solid var(--primary-ink);border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px)}
.choice-set{border:0;margin:0 0 16px;padding:0;min-width:0}
.choice-set legend{font-family:var(--ui);font-weight:600;font-size:.875rem;margin:0 0 8px;padding:0}
.choices{display:flex;flex-wrap:wrap;gap:8px}
.choice{position:relative;flex:1 1 140px}
.choice input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.choice-face{display:flex;align-items:center;gap:8px;min-height:3rem;padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface);font:600 .875rem var(--ui);color:var(--ink)}
.choice input:checked + .choice-face{border-color:var(--primary);background:color-mix(in srgb, var(--primary) 12%, var(--surface));box-shadow:inset 0 0 0 1px var(--primary)}
.choice input:focus-visible + .choice-face{box-shadow:0 0 0 3px color-mix(in srgb, var(--focus) 28%, transparent)}
.swatch{width:28px;height:18px;border-radius:5px;border:1px solid var(--line);flex:0 0 auto}
.swatch-system{background:linear-gradient(90deg, var(--surface) 50%, var(--rail) 50%)}
.swatch-light{background:var(--surface)}
.swatch-dark{background:var(--rail)}
.file-slot{position:relative;display:flex;align-items:center;gap:10px;min-height:64px;padding:12px 14px;border:1px dashed var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:600 .875rem var(--ui)}
.file-slot input[type=file]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.file-slot:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px color-mix(in srgb, var(--focus) 28%, transparent)}
#profile-form .choice-set,#profile-form .file-slot,#profile-form .photo-actions,#profile-form .advanced-photo,#profile-form .tz-picker,#profile-form .profile-save-bar{grid-column:1 / -1;min-width:0}
.photo-actions{display:flex;flex-direction:column;gap:8px;min-width:0}
.photo-actions .file-slot{width:100%;max-width:100%;box-sizing:border-box}
.advanced-photo{margin:4px 0 8px}
.advanced-photo summary{min-height:var(--tap);cursor:pointer;font:700 .875rem var(--ui);color:var(--link)}
.tz-picker{display:flex;flex-direction:column;gap:8px;min-width:0;max-width:100%}
.tz-picker .tz-select,.tz-picker .slot,#tz-search{width:100%;max-width:100%;min-width:0;box-sizing:border-box}
.tz-picker #tz-device{width:auto;align-self:flex-start;margin:0}
.profile-save-bar{position:sticky;bottom:calc(var(--dock) + var(--safe-bottom));z-index:16;display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0;padding:10px 0 calc(8px + var(--safe-bottom));background:color-mix(in srgb, var(--surface) 94%, transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-top:1px solid var(--line)}
.profile-save-bar .btn{flex:1 1 140px;margin:0;width:auto}
body.account .profile-stage,#profile-form,.form-block,.choices,.choice{min-width:0;overflow-x:clip}
body.account main{min-width:0}
.form-block{display:grid;grid-template-columns:minmax(0,1fr);gap:0 16px;padding:16px 0 4px;border-top:1px solid var(--line)}
.form-block:first-child{border-top:0;padding-top:0}
.form-block h3{margin:0 0 10px;font:700 1rem var(--ui);letter-spacing:-.02em}
.form-block > .hint{margin:0 0 10px}
@media (min-width:560px){
  .form-block{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  .form-block h3,.form-block > .hint,.form-block .span-all{grid-column:1 / -1}
}
html[data-ls-consent-banner="open"] body.auth main,
html[data-ls-consent-banner="open"] body.auth footer{padding-bottom:calc(var(--ls-consent-reserve,80px) + var(--safe-bottom))}
#ls-consent-settings{left:calc(12px + var(--safe-left))!important;right:auto!important;bottom:calc(12px + var(--safe-bottom))!important;z-index:32!important;max-width:calc(100vw - 80px)}
@media (max-width:959px){
  html[data-ls-consent-banner="open"] body.account #ls-consent-banner,
  html[data-ls-consent-banner="open"] body.admin #ls-consent-banner{bottom:calc(var(--dock) + var(--safe-bottom) + 8px)!important}
  html[data-ls-consent-banner="open"] body.account main,
  html[data-ls-consent-banner="open"] body.admin main{padding-bottom:calc(var(--dock) + var(--safe-bottom) + var(--ls-consent-reserve,80px))}
  html[data-ls-consent-banner="open"] body.account .fab,
  html[data-ls-consent-banner="open"] body.admin .fab{bottom:calc(var(--dock) + var(--safe-bottom) + var(--ls-consent-reserve,80px))}
  body.account #ls-consent-settings,
  body.admin #ls-consent-settings{left:calc(12px + var(--safe-left))!important;right:auto!important;bottom:calc(var(--dock) + var(--safe-bottom) + 12px)!important;max-width:calc(100vw - 84px)}
}
@media (min-width:960px){
  .profile-save-bar{bottom:0;padding-bottom:10px}
  body.account #ls-consent-settings,
  body.admin #ls-consent-settings{left:260px!important;right:auto!important;bottom:12px!important;max-width:220px}
  html[data-ls-consent-banner="open"] body.account .fab,
  html[data-ls-consent-banner="open"] body.admin .fab{bottom:calc(var(--ls-consent-reserve,80px) + 12px)}
}
summary{list-style:none}
summary::-webkit-details-marker{display:none}
input,textarea{caret-color:var(--primary)}
@media (forced-colors:active){
  .badge,.chip,.perm-switch input,.btn{border:1px solid ButtonText}
  .dock a.is-active,.dock button.is-active{outline:2px solid Highlight}
}
@media (prefers-reduced-motion:reduce){
  :root{--duration-fast:0ms;--duration-base:0ms}
  html{scroll-behavior:auto}
  *,*::before,*::after{animation:none!important}
  .backdrop,.sheet{animation:ls-fade-in 180ms linear both!important}
  .btn:hover,.btn:active,.item-card:hover,.item-card:active,.item-row-compact:hover,.item-row-compact:active,.app-dir-list a:hover,.app-dir-list a:active{transform:none}
  [data-tip]::after{transition:none}
  .user-swipe .item-card{transition:none}
}
`;
