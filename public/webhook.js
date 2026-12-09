// Discord webhook URL helpers, and the "player link" that carries a webhook to other devices.
//
// GitHub Pages can only serve static files, so there is no server to keep the webhook secret.
// Instead the webhook lives in each browser's own storage and is handed to players in a link
// like  https://you.github.io/dice/#hook=<id>.<token>
// Everything after the # is never sent to any server, and the page removes it from the address
// bar as soon as it has saved it.

const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/(\d+)\/([\w-]+)$/;
const HASH_RE = /^#hook=(\d+)\.([\w-]+)$/;

/** Returns a cleaned webhook URL, '' for blank, or throws Error with a friendly message. */
export function normalizeWebhookUrl(input) {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) return '';
  const withoutQuery = trimmed.split('?')[0].replace(/\/+$/, '');
  const m = WEBHOOK_RE.exec(withoutQuery);
  if (!m) {
    throw new Error(
      'That doesn\'t look like a Discord webhook URL. It should start with https://discord.com/api/webhooks/',
    );
  }
  // Always talk to the main Discord host, whichever variant was pasted.
  return `https://discord.com/api/webhooks/${m[1]}/${m[2]}`;
}

/** Page address + webhook -> a link to give to players. */
export function buildPlayerLink(webhookUrl, pageHref) {
  const m = WEBHOOK_RE.exec(webhookUrl);
  if (!m) throw new Error('Connect a webhook first.');
  const url = new URL(pageHref);
  url.search = '';
  url.hash = `hook=${m[1]}.${m[2]}`;
  return url.toString();
}

/** "#hook=123.abc" -> full webhook URL, or null if the hash isn't one of ours. */
export function readHookFromHash(hash) {
  const m = HASH_RE.exec(String(hash ?? ''));
  return m ? `https://discord.com/api/webhooks/${m[1]}/${m[2]}` : null;
}
