/** Static stylesheet for the card (lives in a Shadow DOM, so host CSS cannot leak in or out). */
export const CSS = `
:host{all:initial;display:block;max-width:420px;contain:content}
*{box-sizing:border-box}
.card{--bg:#0c0b10;--s1:#14131a;--line:#2a2833;--text:#f5f2ec;--dim:#8d889a;--proof:#8a8cff;--proof-d:#5b5ee8;--ok:#4be3a0;--red:#ff5c61;--btn-fg:#0c0b10;
font:14px/1.45 "Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text);background:var(--bg);
border:1px solid var(--line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;-webkit-font-smoothing:antialiased}
.card[data-theme=light]{--bg:#faf8f4;--s1:#ffffff;--line:#e3dfd6;--text:#17151c;--dim:#6b6677;--proof:#4f52d6;--proof-d:#3c3fc4;--ok:#0f8f5c;--red:#c9363b;--btn-fg:#ffffff}
.top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.brand{font-weight:700;letter-spacing:.14em;font-size:11px;color:var(--proof)}
.badge{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--dim)}
.badge[data-s=open]{color:var(--ok);border-color:var(--ok)}
.badge[data-s=expired],.badge[data-s=closed],.badge[data-s=claimed-out]{color:var(--red);border-color:var(--red)}
.q{margin:0;font-size:16px;font-weight:600;line-height:1.35;overflow-wrap:anywhere;white-space:pre-wrap}
.meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;background:var(--s1);border:1px solid var(--line);border-radius:10px;padding:10px}
.lbl{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--dim)}
.val{display:block;font-weight:600;font-size:13px;overflow-wrap:anywhere}
button{all:unset;box-sizing:border-box;text-align:center;cursor:pointer;font:600 14px/1 "Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:12px 16px;border-radius:10px;background:var(--proof);color:var(--btn-fg);min-height:44px;display:flex;align-items:center;justify-content:center}
button:hover:not([disabled]){background:var(--proof-d);color:#fff}
button:focus-visible,a:focus-visible{outline:2px solid var(--proof);outline-offset:2px}
button[disabled]{opacity:.45;cursor:not-allowed}
.note{margin:0;font-size:12px;color:var(--dim);overflow-wrap:anywhere}
.note[data-k=ok]{color:var(--ok)}.note[data-k=err]{color:var(--red)}
a{color:var(--proof)}
`;
