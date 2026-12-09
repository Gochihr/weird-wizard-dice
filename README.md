# Weird Wizard Dice

A tap-friendly dice roller for **Shadow of the Weird Wizard**. Players tap buttons on a web page; the
result appears on the page *and* in your Discord channel, under the character's name.

It is a plain static website (everything runs in the browser), so it can be hosted free on **GitHub Pages**
at an address like `https://your-name.github.io/weird-wizard-dice/`.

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

1. On GitHub click **New repository**. Name it (e.g. `weird-wizard-dice`), choose **Public**, create it.
2. Upload this folder's contents to it. Easiest: on the new repo page click **uploading an existing file**
   and drag in everything in this folder **except** `config.json`, `data` and `.claude`
   (the folder named `.github` must go up too, since it publishes the site).
   Or from a terminal in this folder:

   ```bash
   git init -b main
   git add .
   git commit -m "Weird Wizard Dice"
   git remote add origin https://github.com/YOUR-NAME/weird-wizard-dice.git
   git push -u origin main
   ```

   (`.gitignore` already keeps `config.json` out. Check `git status` before committing if unsure.)
3. In the repo go to **Settings → Pages**, and under **Build and deployment → Source** choose **GitHub Actions**.
4. Open the **Actions** tab. When *Deploy to GitHub Pages* finishes (a minute or two) your site is live at
   `https://YOUR-NAME.github.io/weird-wizard-dice/`. Later changes publish automatically whenever you push.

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
2. **Who's rolling?** Tap **+ New character** the first time and fill in your name and attribute modifiers
   (or tap **Someone else**, which asks for your name, and roll as a guest).
   Every card has a **▾** button in its top-right corner that folds it up to save scrolling. The page remembers which
   cards you folded.
3. **Stats** (appears once a character is selected): a row of **Defense**, **Speed** and **Size** boxes sits
   on top, so type those in once (short text, so a Size like `1/2` works). Below them, **Health** is your maximum and **Damage** is what
   you've taken, and they're tracked separately. **Left** is worked out for you, with a bar that turns amber and then
   red. Set the amount with − / +, then tap **Take damage** or **Heal**. You can also type straight into the Health or
   Damage boxes.
   Set your Health when you make your character (or any time via *Edit this character*).
   This is for your own tracking; it isn't posted to Discord.
4. **My quick rolls** sit right under Stats: one tap rolls a saved setup.
5. **d20 roll** — optionally pick an attribute (tap it again to un-pick it), set an **Other bonus**, and tap **+** for any **Boons** or **Banes**
   (max 3 of each), then **Roll d20**. Discord shows the d20, each modifier, any boon/bane die and the total. The DM
   decides what it means. After each d20 roll the attribute goes back to **None** and the bonus, boons and banes reset.
6. **Damage & other dice** — type dice like `1d8+2`, then **Roll Damage**. (Boons and banes
   only apply to d20 rolls.)
7. **★ Save** stores a d20 setup (attribute, bonus, boons and banes) or a damage roll as a one-tap button under
   **My quick rolls**. Tapping a saved d20 roll also adds any boons or banes you've set on the page. You can edit a
   quick roll under *Edit this character*. For a d20 quick roll, tick **Roll damage together** and type the damage
   dice (like `1d8+2`): one tap then rolls the d20 and the damage and posts both in a single Discord message
   (the damage is shown separately and isn't added into the d20 total).

8. **Abilities** (under the roll cards, once a character is selected): tap **+ Add Ability**, type a title and a
   description, and save. Each ability shows just its title; tap it to open and read the description, where an
   **Edit** button lets you change or delete it.
9. **Equipment:** tap **+ Add Item** for a new line, type the item's name, and use **− / +** (or type) for how many
   you have. **✕** removes a line, and **Sort A–Z** puts the list in alphabetical order by name.
10. **Notes** (below Equipment) works just like Abilities: **+ Add Note**, a title and some text, tap a title to read it,
   **Edit** to change or delete it. Use it for anything you want to jot down about your character or the story.

Abilities, equipment and notes belong to the character, are saved in this browser like everything else, and are included
in *Download backup*. They aren't posted to Discord.

## Rules used

- d20 + modifiers (an attribute and/or a flat bonus). No target numbers and no success/failure shown.
- Boons and banes cancel one-for-one. If any are left (max 3), roll that many d6, keep only the **highest**,
  and add it (boons) or subtract it (banes). Applies to d20 rolls.
- No critical hit/miss rules.
- Names and labels can't ping `@everyone` or anyone else. Each Discord message is tinted with the character's colour.

## Try it on your own computer

Double-click **`start.bat`** (needs [Node.js](https://nodejs.org), LTS) or run:

```bash
npm start     # http://localhost:3000, a tiny static file server for previewing public/
npm test      # 56 tests, no dependencies to install
```

## Files

- `public/` is the whole website (this is what gets published): `index.html`, `style.css`, and the scripts
  `app.js` (page), `dice.js` (rules), `discord.js` (messages), `webhook.js` (webhook links),
  `characters.js` (browser storage), `editor.js`, `abilities.js` and `setup.js` (dialogs).
- `.github/workflows/pages.yml` runs the tests and publishes `public/` to GitHub Pages.
- `src/server.js` is the local preview server only; `test/` holds the tests.
