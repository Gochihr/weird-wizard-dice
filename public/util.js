// Small helpers shared by the page's scripts. No framework, and user text is only ever
// inserted as text (never as HTML).

export const $ = (selector, root = document) => root.querySelector(selector);

/** Build a DOM element: h('button', { class: 'btn', onclick: fn, text: 'Hi' }, ...children) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    // ARIA states like aria-checked="false" must be written out, not skipped.
    if (key.startsWith('aria-') && typeof value === 'boolean') {
      el.setAttribute(key, String(value));
      continue;
    }
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('aria-') || key === 'role') el.setAttribute(key, value === true ? 'true' : value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  }
  return el;
}

/** localStorage that never throws (private windows, blocked storage, etc.). */
export const memory = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`sotww.${key}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`sotww.${key}`, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
};

let toastTimer;
export function toast(message, kind = 'error', ms = 5000) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast ${kind === 'error' ? '' : kind}`.trim();
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}
