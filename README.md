# Tabletop Companion

A tap-friendly dice roller and character sheet for the table. Players tap buttons on a web page; the result
appears on the page *and* in your Discord channel, under the character's name.

Pick the game from the menu at the top left. It supports:

- **Shadow of the Weird Wizard**
- **D&D 5th Edition**
- **Savage Worlds**

It is a plain static website (everything runs in the browser), so it can be hosted free on **GitHub Pages**
at an address like `https://your-name.github.io/tabletop-companion/`.

## How it works (and what that means)

- The **dice are rolled in each player's browser** and posted straight to your Discord channel through a webhook.
- GitHub Pages can't keep secrets, so the **webhook is not in the code**. The GM connects it once, then hands
  players a **link** that connects their browser in one tap (details below).
- **Characters are saved in each player's own browser.** There is no shared server. Players make their own
  character once on their own device. Use *Settings → Download backup* to move them to another device.
- Everyone's rolls show up in Discord (that's the shared record). The page only lists *your* recent rolls.

## Publish it on GitHub Pages (GM, once)

You need a free GitHub account. Free Pages sites need a **public** repository. That's fine: the code
contains no secrets (see "Keep your webhook private").

1. On GitHub click **New repository**. Name it (e.g. `tabletop-companion`), choose **Public**, create it.
2. Upload this folder's contents to it. Easiest: on the new repo page click **uploading an existing file**
   and drag in everything in this folder **except** `config.json`, `data` and `.claude`
   (the folder named `.github` must go up too, since it publishes the site).
   Or from a terminal in this folder:

   ```bash
   git init -b main
   git add .
   git commit -m "Tabletop Companion"
   git remote add origin https://github.com/YOUR-NAME/tabletop-companion.git
   git push -u origin main
   ```

   (`.gitignore` already keeps `config.json` out. Check `git status` before committing if unsure.)
3. In the repo go to **Settings → Pages**, and under **Build and deployment → Source** choose **GitHub Actions**.
4. Open the **Actions** tab. When *Deploy to GitHub Pages* finishes (a minute or two) your site is live at
   `https://YOUR-NAME.github.io/tabletop-companion/`. Later changes publish automatically whenever you push.

**Already published under an older name?** Rename the repository in **Settings → General → Repository name**.
The site moves to the new address, so send your players the new link. Characters and Discord settings are kept,
because a browser saves them for `YOUR-NAME.github.io` as a whole, not for one repository's address.

## Connect Discord and invite players (GM, once)

1. Open your site and click **Connect Discord** (top right).
2. In Discord: channel gear → **Integrations → Webhooks → New Webhook → Copy Webhook URL**. Paste it in and click
   **Save & send a test**. A test message should appear in your channel.
3. Still in Settings, click **Copy link for players** and send that link to each player **privately**
   (text or direct message). Opening it connects their browser to your channel and tidies the address bar.
   They can bookmark the page or add it to their phone's home screen.

### Keep your webhook private

- Anyone who has the webhook (or the player link) can post in that channel. Share it only with your players,
  never in a public channel and never by committing it to GitHub.
- If it leaks, delete the webhook in Discord (Integrations → Webhooks) and make a new one. Then connect again and
  send out a fresh link.
- Your old `config.json` (from the earlier local-server version) is no longer used. Don't upload it.

## For players

1. Open the link your GM sent. You should see **Discord connected**.
2. **Pick your game** from the menu at the top left. The page changes to fit it (see "The three games" below).
   Each game keeps its own characters, and the page remembers which game and character you used last.
3. **Who's rolling?** Tap **+ New character** the first time. (Or tap **Someone else**, which asks for your name,
   and roll as a guest.)
   Every card has a **▾** button in its top-right corner that folds it up to save scrolling. The page remembers which
   cards you folded.
4. **Stats:** three short boxes at the top (their names depend on the game), then your hit points or, in Savage Worlds,
   your Wounds, Fatigue and Bennies. This is for your own tracking; it isn't posted to Discord.
5. **My quick rolls** sit right under Stats: one tap rolls a saved setup.
6. **The roll card** is where you pick what to roll, add an **Other bonus**, and roll.
7. **Damage & other dice** — type dice like `1d8+2`, then **Roll Damage**.
8. **★ Save** stores a roll setup (and damage rolls) as a one-tap button under **My quick rolls**. You can edit
   quick rolls under *Edit this character*. For a d20 or trait quick roll, tick **Roll damage together** and type the
   damage dice (like `1d8+2`): one tap then rolls the attack and the damage and posts both in a single Discord
   message (the damage is shown separately and isn't added into the attack total).
9. **Abilities** (called Features & Spells in 5e, Edges & Powers in Savage Worlds): tap **+ Add**, type a title and a
   description, and save. Each one shows just its title; tap it to read the description, where an **Edit** button
   lets you change or delete it.
10. **Equipment** (Gear in Savage Worlds): tap **+ Add Item** for a new line, type the item's name, and use **− / +**
    (or type) for how many you have. **✕** removes a line, and **Sort A–Z** puts the list in alphabetical order.
11. **Notes** works just like Abilities. Use it for anything you want to jot down.

Everything on a character is saved in this browser and included in *Download backup*.

## The three games

### Shadow of the Weird Wizard
- **Stats:** Defense, Speed, Size; then Health, Damage and what's Left, with **Take damage** and **Heal**.
- **d20 roll:** optionally pick an attribute chip (Str, Agi, Int, Wil; tap it again to un-pick it), set an **Other
  bonus**, and tap **+** for **Boons** or **Banes** (max 3 of each). Boons and banes cancel one-for-one; if any are left,
  roll that many d6, keep only the **highest**, and add it (boons) or subtract it (banes).
- No target numbers, success/failure or critical rules: the DM reads the total.

### D&D 5th Edition
- **Character:** six ability scores (the modifiers are worked out), level (which sets the proficiency bonus),
  spellcasting ability, and proficiencies (saving throws, plus skills with Proficient or Expertise).
- **Stats:** AC, Speed, Hit Dice; then Max HP, Damage and HP, with **Take damage** and **Heal**.
- **Roll buttons:** ability checks, saving throws, all 18 skills, weapon attacks (Str or Dex), spell attacks and
  initiative, each a button showing its total. Tap one to pick it (tap it again to un-pick it); only one can be picked
  at a time. Proficiency is added for you and shown as its own line in Discord.
- **Advantage / Disadvantage** replace boons and banes, as two buttons that work the same way: pick one (or neither).
  The roll uses two d20s and keeps the higher or lower.
- **Spell Slots:** a card with one row for each spell level 1 to 9. Type how many **Slots** you have, and tick a box for
  each one you **Spend**. **Reset** unticks everything, for a long rest.
- A **natural 20** is announced as a critical hit, and when damage is rolled together with the attack the damage dice
  are doubled. A natural 1 is noted too. The d20 total is still just a number: the DM decides if it hits.

### Savage Worlds
- **Character:** five attributes and any number of skills, each with a die (d4 to d12), and whether they are a
  Wild Card. Anything not listed can be rolled as **Unskilled** (d4, −2).
- **Stats:** Parry, Toughness, Pace; then **Wounds**, **Fatigue** and **Bennies** counters.
- **Trait roll:** pick the attribute or skill from the buttons (tap again to un-pick it), set an **Other bonus**, and roll.
  The trait die and the d6 **Wild Die** (untick it for Extras) are rolled, and the higher one is kept. Dice **ace**: a
  maximum roll is rolled again and added, as many times as it comes up. Snake eyes (both dice show a 1) is a
  critical failure.
- The result says **Failure**, **Success** or **Success with N raises** (one per 4 over). The target number is **4**
  unless you type a different **Target number**.
- **Wound and Fatigue penalties** (−1 each, up to −3 and −2) are added automatically and shown in the roll. Untick the
  box on the roll card if an Edge ignores them.
- **Roll Damage** aces every die as well. Type the target's **Toughness** on the damage card (optional) and the result
  says **No effect**, **Shaken** (damage equals or beats Toughness) or **N Wounds** (one per full 4 over). It also
  works on damage rolled together with a quick roll. It doesn't know if the target was already Shaken.
- **Power Points & Ammo:** a card with a − / + counter and a maximum for each. **Recharge** and **Reload** fill them
  back up to the maximum.

## Names and Discord

Names and labels can't ping `@everyone` or anyone else. Each Discord message is tinted with the character's colour.

## Try it on your own computer

Double-click **`start.bat`** (needs [Node.js](https://nodejs.org), LTS) or run:

```bash
npm start     # http://localhost:3000, a tiny static file server for previewing public/
npm test      # 78 tests, no dependencies to install
```

## Files

- `public/` is the whole website (this is what gets published): `index.html`, `style.css`, and the scripts
  `app.js` (page), `systems.js` (the three games), `dice.js` (rules), `discord.js` (messages), `webhook.js` (webhook links),
  `characters.js` (browser storage), `editor.js`, `abilities.js` and `setup.js` (dialogs).
- `.github/workflows/pages.yml` runs the tests and publishes `public/` to GitHub Pages.
- `src/server.js` is the local preview server only; `test/` holds the tests.
- To add another game, describe it in `public/systems.js` and add its rules to `public/dice.js`.
