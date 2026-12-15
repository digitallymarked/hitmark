export const ownerStyles = `
.owner { font-size:13px; }
.owner button { font-size:13px; min-height:30px; padding:4px 9px; }
.owner a { color:inherit; text-underline-offset:3px; overflow-wrap:anywhere; }
.owner .line, .toolbar, .toast, .swatches { display:flex; align-items:center; gap:8px; }
.owner .grow { flex:1; min-width:0; overflow-wrap:anywhere; }
.owner .toolbar { min-height:38px; padding:2px 4px; gap:0; border-radius:14px; }
.toolbar button, .owner .byline button { border:0; background:transparent; }
.toolbar button:first-child::before { content:''; display:inline-block; border-radius:50%; width:7px; height:7px; margin-right:8px; background:var(--muted); }
.toolbar[data-open] button:first-child::before { background:#ef4444; }
.toolbar button + button { font-size:17px; padding:0 7px 5px; line-height:20px; }
.owner .rows, .notices { bottom:max(64px, calc(env(safe-area-inset-bottom) + 48px)); width:min(312px, calc(100vw - 32px)); }
.owner .rows { padding:12px; max-height:min(70dvh, calc(100dvh - 80px)); }
.rows h3 { margin:4px 3px; }
.owner .option { width:100%; display:flex; align-items:center; text-align:left; border:none; border-radius:8px; margin-top:5px; min-height:34px; padding:6px 9px; background:var(--row); cursor:pointer; overflow-wrap:anywhere; }
.option:hover { background:var(--hover); }
.device { padding:3px 0 0 38px; }
.swatches { justify-content:space-between; margin:12px 0; gap:2px; }
.swatches input { appearance:none; border-radius:50%; width:22px; height:22px; margin:0; border:2px solid white; cursor:pointer; }
.swatches input:checked { box-shadow:0 0 0 2px var(--ink); }
.notices { position:absolute; right:16px; max-height:50dvh; overflow:auto; border-radius:12px; box-shadow:0 6px 18px var(--shadow); }
.toast { pointer-events:auto; background:var(--surface); padding:12px; border:1px solid var(--line); border-radius:12px; justify-content:space-between; flex-wrap:wrap; }
.owner .pop { width:min(320px, calc(100vw - 20px)); max-height:calc(100dvh - 24px); inset:auto; padding:14px; }
.owner .pop:focus { outline:none; }
.pop .note { font-size:14px; margin:12px 0 6px; }
.pop dl { padding:8px 10px; background:var(--row); border-radius:8px; margin-top:8px; }
.pop dt:not(:first-child) { margin-top:6px; }
.pop .actions { gap:5px; padding-top:10px; border-top:1px solid var(--line); }
.pop .actions button { padding:4px 8px; }
.pop .actions button[aria-label] { font-size:18px; line-height:18px; width:30px; }
.pop .actions button[aria-label="Previous note"] { margin-left:auto; }
.avatar, .owner button.pin { display:grid; place-items:center; width:24px; height:24px; border-radius:50%; font-size:10px; font-weight:650; color:white; flex:none; }
.annotation { position:absolute; inset:0; overflow:clip; }
.pins[data-reading] .annotation:not([data-active]) { opacity:.35; }
.annotation[data-active] { isolation:isolate; }
.owner button.pin, .owner button.pin:hover:not(:disabled) { position:absolute; pointer-events:auto; padding:0; min-height:24px; border:2px solid white; box-shadow:0 2px 6px #0004; }
.owner button.pin:focus-visible, .owner button.pin:hover, .annotation[data-active] button.pin { outline:2px solid var(--ink); outline-offset:2px; }
.tip { position:absolute; width:7px; height:7px; border-radius:50%; background:currentColor; border:1px solid white; transform:translate(-50%,-50%); }
.outline { position:absolute; border:2px dashed currentColor; border-radius:5px; }
.badge { position:absolute; white-space:nowrap; left:13px; top:15px; background:#171717; color:white; padding:1px 5px; font-size:10px; border-radius:12px; box-shadow:0 1px 4px #0003; }
.fresh .pin::after { content:''; position:absolute; inset:-5px; border:2px solid white; border-radius:50%; box-shadow:0 0 0 1px #0004; animation:arrival 1s ease-out forwards; }
@keyframes arrival { to { transform:scale(1.7); opacity:0; } }
@media (prefers-reduced-motion:reduce) { .fresh .pin::after { animation:none; } }
.reactions { position:relative; margin-top:10px; }
.owner .chips, .owner .quick { gap:4px; flex-wrap:wrap; }
.owner .quick { margin-top:6px; }
.owner .quick button { padding:3px 5px; }
.reactions button[aria-pressed=true] { border-color:var(--ink); background:var(--hover); }
.who { position:absolute; bottom:100%; padding:5px 8px; background:var(--ink); color:var(--surface); border-radius:8px; }
.attachments video, .attachments iframe { display:block; margin-top:8px; width:100%; max-height:190px; border:none; border-radius:6px; }
.attachments pre { max-height:220px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
.owner .thumbnail { padding:0; overflow:hidden; }
.owner .viewer { width:fit-content; max-width:96vw; }
.viewer img { max-height:none; max-width:none; }
.drop { position:absolute; inset:10px; display:grid; place-content:center; text-align:center; background:color-mix(in srgb,var(--surface) 92%,transparent); border:2px dashed var(--muted); border-radius:14px; z-index:3; }
`;
