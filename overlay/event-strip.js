// Reads the event message the Innkeeper addon draws into its own screenshot, and turns it into a Discord message.
//
// A WoW addon cannot write a file or reach the network while the game runs; the only file WoW writes at once is a
// screenshot. So for the one frame of its screenshot the addon (addon/Innkeeper/Innkeeper.lua, drawStrip) draws a
// thin strip of coloured cells along the bottom edge of the screen:
//   - 16 calibration cells, white and black in turn, from which the cell size in pixels is measured;
//   - then bytes, eight bits each, three bits a cell as red, green and blue (on = bright, off = dark):
//     "IK", columns per row (2 bytes), payload length (2 bytes), the payload, and a Fletcher-16 checksum (2 bytes).
// Cells fill a row left to right, rows go upwards from the bottom. The payload is UTF-8 "key=value" lines.
// The app cuts the strip off before posting. Tested in test/event-strip.test.js.

const { isWebhookUrl } = require('./discord-share');

const MAX_PAYLOAD = 4000;
const QUALITY_COLOURS = { 2: 0x1eff00, 3: 0x0070dd, 4: 0xa335ee, 5: 0xff8000 };
const KIND_COLOURS = { level: 0xffd100, death: 0xb22222, test: 0x95a5a6 };

// bitmap: { width, height, data } with four bytes a pixel in blue, green, red, alpha order (nativeImage.toBitmap()).
function decodeStrip({ width, height, data }) {
  const isOn = (v) => v > 127;
  const pixel = (x, y) => {
    const p = (Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)) * 4;
    return [isOn(data[p + 2]), isOn(data[p + 1]), isOn(data[p])];
  };
  const kind = ([r, g, b]) => (r && g && b ? 'white' : !r && !g && !b ? 'black' : 'other');

  // Calibration: measured on a pixel row two pixels above the bottom, inside the first row of cells.
  const yCal = height - 3;
  if (kind(pixel(0, yCal)) !== 'white') return null;
  let expected = 'white';
  let changes = 0;
  let x = 0;
  for (; x < width && changes < 15; x++) {
    const seen = kind(pixel(x, yCal));
    if (seen === expected) continue;
    if (seen === 'other' || x === 0) return null;
    expected = seen;
    changes++;
  }
  if (changes < 15) return null;
  const cell = (x - 1) / 15; // the 15th change starts the 16th cell
  if (cell < 2) return null;

  let cols = Math.floor(width / cell);
  let index = 16;
  const cellBits = (i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return pixel(Math.floor((col + 0.5) * cell), Math.floor(height - (row + 0.5) * cell));
  };
  let pending = [];
  const readByte = () => {
    let byte = 0;
    for (let i = 0; i < 8; i++) {
      if (!pending.length) pending = cellBits(index++);
      byte = (byte << 1) | (pending.shift() ? 1 : 0);
    }
    return byte;
  };

  if (readByte() !== 0x49 || readByte() !== 0x4b) return null;
  cols = (readByte() << 8) | readByte(); // the header sits in the first row, so the guess above read it right
  if (cols < 32 || cols > width) return null;
  const length = (readByte() << 8) | readByte();
  if (!length || length > MAX_PAYLOAD) return null;
  const body = Buffer.alloc(length);
  let a = 0;
  let b = 0;
  for (let i = 0; i < length; i++) {
    body[i] = readByte();
    a = (a + body[i]) % 255;
    b = (b + a) % 255;
  }
  if (readByte() !== b || readByte() !== a) return null;

  const rows = Math.floor((index - 1) / cols) + 1;
  const fields = {};
  for (const line of body.toString('utf8').split('\n')) {
    const at = line.indexOf('=');
    if (at > 0) fields[line.slice(0, at)] = line.slice(at + 1);
  }
  return { fields, stripHeight: Math.ceil(rows * cell) + 1 };
}

// The webhook message for one event; imageName is the attached picture, or nothing when there is none.
function discordMessage(fields, imageName) {
  const place = fields.sub && fields.sub !== fields.zone ? `${fields.sub}, ${fields.zone}` : fields.zone;
  const lines = [fields.detail, place && `📍 ${place}`].filter(Boolean);
  const embed = {
    title: fields.title || 'Innkeeper',
    description: lines.join('\n'),
    color: fields.kind === 'loot' ? QUALITY_COLOURS[fields.quality] ?? 0x0070dd : KIND_COLOURS[fields.kind] ?? 0x95a5a6,
  };
  if (fields.name) embed.footer = { text: `${fields.name}${fields.realm ? `-${fields.realm}` : ''} · level ${fields.level}` };
  if (imageName) embed.image = { url: `attachment://${imageName}` };
  return { username: 'Innkeeper', embeds: [embed] };
}

// Whether an event the addon reported goes to Discord, by the share choices of the settings window
// (saved-state.js normaliseShare). An /innkeeper test event always goes, so the route can be checked.
function shouldPost(fields, share) {
  if (fields.kind === 'test' || fields.test) return true;
  if (fields.kind === 'level') {
    const level = Number(fields.to || fields.level);
    return share.levels && level >= share.minLevel && level <= share.maxLevel;
  }
  if (fields.kind === 'death') return share.deaths;
  if (fields.kind === 'loot') return share.loot && Number(fields.quality) >= share.minQuality && (!share.gearOnly || !!fields.slot);
  return true;
}

// The webhook an event posts to: a level-up, death or loot goes to its own address (saved-state.js normaliseChannels),
// and to none when that address is empty or invalid. What is no such event, a plain /innkeeper test or a screenshot
// without a readable strip, goes to the first valid address, so the route can be checked.
function webhookFor(fields, channels) {
  const kinds = ['level', 'death', 'loot'];
  const candidates = kinds.includes(fields.kind) ? [channels[fields.kind]] : kinds.map((kind) => channels[kind]);
  return candidates.find(isWebhookUrl) || null;
}

module.exports = { decodeStrip, discordMessage, shouldPost, webhookFor };
