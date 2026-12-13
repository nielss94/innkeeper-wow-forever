// Discord sharing: posts the screenshots the Innkeeper addon takes (level-up, death, rare loot) to a Discord webhook.
// The addon saves its screenshots as PNG and the player's own screenshots stay JPG, so a new PNG in the
// Screenshots folder means "share this". Off unless overlay/config.json holds "discordWebhook".
// Tested in test/discord-share.test.js.
const fs = require('fs');
const path = require('path');
const { resolveChildDir } = require('./platform');

const POLL_MS = 2000;
const MAX_TRIES = 3; // a screenshot Discord refuses three times is skipped, so one bad file never blocks the rest

function isWebhookUrl(url) {
  return typeof url === 'string' && /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url);
}

// The PNG screenshots in names that are not in seen.
function newShots(names, seen) {
  return names.filter((name) => /\.png$/i.test(name) && !seen.has(name));
}

// The screenshot as it is, with no message: what is sent when the app has nothing to add.
function rawShot(file) {
  return { buffer: fs.readFileSync(file), name: path.basename(file), type: 'image/png', message: { username: 'Innkeeper' } };
}

// Sends one screenshot as an attached file. prepare(file) returns the picture to attach and the message to send
// with it; main.js passes one that reads the addon's event strip and cuts it off (event-strip.js).
// prepare returns null for a screenshot the share choices leave out: nothing is sent.
// prepared.webhook, when set, is the address this one event goes to instead of webhookUrl (a channel per event).
// Returns true when the webhook accepted it, or when there was nothing to send.
async function postShot(webhookUrl, file, prepare = rawShot) {
  const prepared = prepare(file);
  if (!prepared) return true;
  const { buffer, name, type, message } = prepared;
  const form = new FormData();
  form.append('payload_json', JSON.stringify(message));
  form.append('files[0]', new Blob([buffer], { type }), name);
  const res = await fetch(prepared.webhook || webhookUrl, { method: 'POST', body: form });
  return res.ok;
}

// Checks the Screenshots folder every POLL_MS. Screenshots already there at start are never sent.
// A file is sent once its size stayed the same between two checks, so WoW has finished writing it.
function startDiscordShare({ wowDir, discordWebhook }, log = () => {}, prepare = rawShot) {
  if (!discordWebhook) return { enabled: false };
  if (!isWebhookUrl(discordWebhook)) {
    log('discordWebhook in config.json is no https://discord.com/api/webhooks/... address; sharing is off');
    return { enabled: false };
  }
  const dir = resolveChildDir(wowDir, 'Screenshots');
  const list = () => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  };
  const seen = new Set(list());
  const sizes = new Map(); // name -> size at the last check
  const tries = new Map();
  let busy = false;

  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const name of newShots(list(), seen)) {
        const file = path.join(dir, name);
        let size;
        try {
          size = fs.statSync(file).size;
        } catch {
          continue;
        }
        if (!size || sizes.get(name) !== size) {
          sizes.set(name, size);
          continue;
        }
        let ok = false;
        try {
          ok = await postShot(discordWebhook, file, prepare);
        } catch (err) {
          log(`posting ${name} failed: ${err.message}`);
        }
        const count = (tries.get(name) || 0) + 1;
        tries.set(name, count);
        if (ok || count >= MAX_TRIES) {
          seen.add(name);
          sizes.delete(name);
          tries.delete(name);
        }
      }
    } finally {
      busy = false;
    }
  }, POLL_MS);
  return { enabled: true };
}

module.exports = { newShots, postShot, isWebhookUrl, startDiscordShare };
