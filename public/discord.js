// Turns a roll result into a Discord webhook message and sends it from the browser.
// Shadow of the Weird Wizard and D&D 5e rolls show only the total (the DM reads it); Savage Worlds
// rolls also show success and raises when a target number was given.

const DEFAULT_COLOR = 0x8e6bd8;
const TYPE_NAMES = { d20: 'd20', trait: 'Trait', damage: 'Damage', custom: 'Roll' };

const signed = (n) => (n < 0 ? `− ${Math.abs(n)}` : `+ ${n}`);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function boonBaneText(r) {
  const bb = r.boonBane;
  if (!bb) return null;
  const word = bb.kind === 'boon' ? 'boon' : 'bane';
  const sign = bb.kind === 'boon' ? '+' : '−';
  const detail = bb.dice.length > 1 ? ` (highest of ${bb.dice.join(', ')})` : '';
  return `${sign} **${bb.kept}** ${word}${detail}`;
}

const modifierText = (m) => `${signed(m.value).replace(/(\d+)$/, '**$1**')}${m.label ? ` ${m.label}` : ''}`;

/** Savage Worlds: "Trait d8 **9** (6+3) · Wild d6 ~~4~~", the kept die in bold and the other struck out. */
function traitDiceText(r) {
  const die = (d, name, kept) =>
    `${name} d${d.sides} ${kept ? `**${d.total}**` : `~~${d.total}~~`}${d.rolls.length > 1 ? ` (${d.rolls.join('+')})` : ''}`;
  const parts = [die(r.trait, 'Trait', r.kept === 'trait')];
  if (r.wild) parts.push(die(r.wild, 'Wild', r.kept === 'wild'));
  return parts.join(' · ');
}

/** "Success", "Success with 2 raises", "Failure", "Critical failure!" (empty when there was no target number). */
export function describeOutcome(r) {
  if (!r.outcome) return '';
  if (r.outcome === 'critical failure') return 'Critical failure!';
  const vs = r.target ? ` (target ${r.target})` : '';
  if (r.outcome === 'failure') return `Failure${vs}`;
  return r.raises ? `Success with ${plural(r.raises, 'raise')}${vs}` : `Success${vs}`;
}

/** Savage Worlds damage against a known Toughness: "No effect", "Shaken" or "2 Wounds" (empty if no Toughness was given). */
export function describeEffect(r) {
  if (!r.effect) return '';
  const vs = ` (Toughness ${r.toughness})`;
  if (r.effect === 'no effect') return `No effect${vs}`;
  if (r.effect === 'shaken') return `Shaken${vs}`;
  return `${plural(r.wounds, 'Wound')}${vs}`;
}

/** Human-readable "how we got that number" line. */
export function describeBreakdown(r) {
  const parts = [];
  if (r.trait) {
    parts.push(traitDiceText(r));
    for (const m of r.modifiers) if (m.value) parts.push(modifierText(m));
  } else if (r.d20 !== undefined) {
    const both = r.rolled ? ` (rolled ${r.rolled.join(' and ')}, ${r.advantage})` : '';
    parts.push(`d20 **${r.d20}**${both}`);
    for (const m of r.modifiers) {
      if (!m.value && !m.label) continue;
      parts.push(modifierText(m));
    }
  } else {
    r.groups.forEach((g, i) => {
      const body = g.rolls ? `${g.count}d${g.sides} [${g.rolls.join(', ')}]` : String(g.flat);
      if (i === 0) parts.push(g.sign < 0 ? `− ${body}` : body);
      else parts.push(`${g.sign < 0 ? '−' : '+'} ${body}`);
    });
  }
  const bb = boonBaneText(r);
  if (bb) parts.push(bb);
  let text = parts.join(' ');
  if (r.boons && r.banes) {
    const left = r.boons - r.banes;
    const outcome = left === 0 ? 'cancel out' : `cancel — ${plural(Math.abs(left), left > 0 ? 'boon' : 'bane')} left`;
    text += `\n*${plural(r.boons, 'boon')} and ${plural(r.banes, 'bane')} ${outcome}.*`;
  }
  if (r.advantageCancelled && !r.advantage) text += '\n*Advantage and disadvantage cancel out.*';
  if (r.natural) text += `\n**${r.natural === 'critical hit' ? 'Natural 20 — critical hit!' : 'Natural 1'}**`;
  const verdict = describeOutcome(r);
  if (verdict) text += `\n**${verdict}**`;
  const effect = describeEffect(r);
  if (effect) text += `\n**${effect}**`;
  return text;
}

/** The damage that was rolled together with an attack, as its own block under the main roll. */
function damageText(result) {
  if (!result.damage) return '';
  const crit = result.damage.critical ? ' (critical hit: dice doubled)' : '';
  return `\n### Damage ${result.damage.total}${crit}\n${describeBreakdown(result.damage)}`;
}

export function buildPayload(result, character = null) {
  // A roll with damage rolled together reads "Sword · d20 + Damage"; everything else is "d20 · Sword".
  const title = result.damage
    ? [result.label, `${TYPE_NAMES[result.type]} + Damage`].filter(Boolean).join(' · ')
    : [TYPE_NAMES[result.type], result.label].filter(Boolean).join(' · ');
  // Tint the card with the character's colour so the DM can spot who rolled at a glance.
  const color = /^#[0-9a-f]{6}$/i.test(result.color ?? '') ? parseInt(result.color.slice(1), 16) : DEFAULT_COLOR;

  const payload = {
    username: result.name.slice(0, 80) || 'Someone',
    embeds: [
      {
        title: title || 'Roll',
        // With damage rolled together, the d20 is the attack: "To Hit 22".
        description: `# ${result.damage ? 'To Hit ' : ''}${result.total}\n${describeBreakdown(result)}${damageText(result)}`,
        color,
        timestamp: result.at,
      },
    ],
    // Never let a name or label ping anyone.
    allowed_mentions: { parse: [] },
  };
  if (character?.avatarUrl) payload.avatar_url = character.avatarUrl;
  return payload;
}

export function buildTestPayload() {
  return {
    username: 'Tabletop Companion',
    embeds: [{ title: 'Test message', description: 'Tabletop Companion is connected to this channel. 🎲', color: DEFAULT_COLOR }],
    allowed_mentions: { parse: [] },
  };
}

/**
 * POST to the webhook. Never throws; returns { ok: true } or { ok: false, error }.
 * Retries once if Discord says we're rate limited for a few seconds.
 */
export async function postToDiscord(webhookUrl, payload, fetchImpl = (...args) => fetch(...args)) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(`${webhookUrl}?wait=false`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return { ok: true };
      if (res.status === 429 && attempt === 0) {
        const body = await res.json().catch(() => ({}));
        const wait = Math.min(Number(body.retry_after) || 1, 5);
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
      if (res.status === 404 || res.status === 401) {
        return { ok: false, error: 'Discord says this webhook no longer exists. Ask your GM for a fresh link.' };
      }
      return { ok: false, error: `Discord returned an error (${res.status}).` };
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return {
        ok: false,
        error: timedOut ? 'Discord took too long to answer.' : 'Could not reach Discord. Check your internet connection.',
      };
    }
  }
  return { ok: false, error: 'Discord is busy right now. Try again in a moment.' };
}
