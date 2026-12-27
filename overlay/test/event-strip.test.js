const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeStrip, discordMessage } = require('../event-strip');

// Draws a strip the way addon/Innkeeper/Innkeeper.lua does: 16 calibration cells (white, black, ...), then the
// bytes "IK", columns, length, payload and Fletcher-16 checksum, three bits a cell as red, green and blue,
// filled from the bottom-left, row by row upwards. Returns a BGRA bitmap like Electron's nativeImage.toBitmap().
function drawStrip(payload, { width = 1920, height = 1080, cell = 6, corrupt = false } = {}) {
  const data = Buffer.alloc(width * height * 4, 90); // a grey game scene
  const body = Buffer.from(payload, 'utf8');
  const cols = Math.floor(width / cell);
  let a = 0;
  let b = 0;
  for (const byte of body) {
    a = (a + byte) % 255;
    b = (b + a) % 255;
  }
  const bytes = [0x49, 0x4b, cols >> 8, cols & 255, body.length >> 8, body.length & 255, ...body, b, a];
  if (corrupt) bytes[10] ^= 0xff;
  const bits = [];
  for (const byte of bytes) for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  const cells = [];
  for (let i = 0; i < 16; i++) cells.push(i % 2 === 0 ? [1, 1, 1] : [0, 0, 0]);
  for (let i = 0; i < bits.length; i += 3) cells.push([bits[i] || 0, bits[i + 1] || 0, bits[i + 2] || 0]);
  cells.forEach(([r, g, bl], index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    for (let y = height - (row + 1) * cell; y < height - row * cell; y++) {
      for (let x = col * cell; x < (col + 1) * cell; x++) {
        const p = (y * width + x) * 4;
        data[p] = bl ? 250 : 8; // slightly off pure black and white, as a screenshot's gamma may give
        data[p + 1] = g ? 250 : 8;
        data[p + 2] = r ? 250 : 8;
        data[p + 3] = 255;
      }
    }
  });
  return { width, height, data, rows: Math.ceil(cells.length / cols) };
}

const DEATH = [
  'v=1', 'id=1733450000-1', 'kind=death', 'name=Temp', 'realm=Ura', 'level=50', 'zone=Tanaris', 'sub=Zul\'Farrak',
  'title=RIP Temp.', 'detail=Killed by Sandfury Axe Thrower\'s Strike (342 damage)', 'killer=Sandfury Axe Thrower',
  'ability=Strike', 'amount=342',
].join('\n');

test('the message the addon drew into the screenshot is read back with every field, accents included', () => {
  const shot = drawStrip(DEATH.replace('Tanaris', 'Tanaris Été'));
  const result = decodeStrip(shot);
  assert.equal(result.fields.kind, 'death');
  assert.equal(result.fields.zone, 'Tanaris Été');
  assert.equal(result.fields.detail, "Killed by Sandfury Axe Thrower's Strike (342 damage)");
  assert.equal(result.fields.amount, '342');
});

test('the strip height to cut off covers every row of cells and no more than one extra pixel row', () => {
  const shot = drawStrip(DEATH);
  const { stripHeight } = decodeStrip(shot);
  assert.ok(stripHeight >= shot.rows * 6 && stripHeight <= shot.rows * 6 + 2, `stripHeight ${stripHeight}`);
});

test('a strip with larger cells, as on a 4K screen, is read the same way', () => {
  assert.equal(decodeStrip(drawStrip(DEATH, { width: 3840, height: 2160, cell: 9 })).fields.killer, 'Sandfury Axe Thrower');
});

test('a screenshot without a strip, or with a damaged one, gives no message', () => {
  const plain = { width: 800, height: 600, data: Buffer.alloc(800 * 600 * 4, 90) };
  assert.equal(decodeStrip(plain), null);
  assert.equal(decodeStrip(drawStrip(DEATH, { corrupt: true })), null);
});

test('the Discord message carries the fun title, the details and where it happened', () => {
  const message = discordMessage(decodeStrip(drawStrip(DEATH)).fields, 'shot.jpg');
  const embed = message.embeds[0];
  assert.equal(message.username, 'Innkeeper');
  assert.equal(embed.title, 'RIP Temp.');
  assert.match(embed.description, /Sandfury Axe Thrower's Strike \(342 damage\)/);
  assert.match(embed.description, /Zul'Farrak, Tanaris/);
  assert.equal(embed.image.url, 'attachment://shot.jpg');
});

test('loot is coloured by item quality: purple for epic', () => {
  const embed = discordMessage({ kind: 'loot', title: 'Shiny!', detail: 'Epic Two-Hand', quality: '4', zone: 'Tanaris' }).embeds[0];
  assert.equal(embed.color, 0xa335ee);
});

const { shouldPost } = require('../event-strip');
const SHARE = { levels: true, deaths: true, loot: true, minQuality: 3, gearOnly: true, minLevel: 1, maxLevel: 999 };

test('a drop is posted only when its quality and kind match the share choices', () => {
  const epicSword = { kind: 'loot', quality: '4', slot: 'INVTYPE_WEAPON' };
  const blueRecipe = { kind: 'loot', quality: '3' };
  assert.equal(shouldPost(epicSword, SHARE), true);
  assert.equal(shouldPost(epicSword, { ...SHARE, minQuality: 5 }), false, 'orange only');
  assert.equal(shouldPost(blueRecipe, SHARE), false, 'gear only');
  assert.equal(shouldPost(blueRecipe, { ...SHARE, gearOnly: false }), true);
  assert.equal(shouldPost(epicSword, { ...SHARE, loot: false }), false);
});

test('a level-up is posted only inside the chosen level range, and a death only when deaths are on', () => {
  assert.equal(shouldPost({ kind: 'level', to: '55' }, { ...SHARE, minLevel: 10, maxLevel: 60 }), true);
  assert.equal(shouldPost({ kind: 'level', to: '8' }, { ...SHARE, minLevel: 10, maxLevel: 60 }), false);
  assert.equal(shouldPost({ kind: 'level', to: '55' }, { ...SHARE, levels: false }), false);
  assert.equal(shouldPost({ kind: 'death' }, { ...SHARE, deaths: false }), false);
});

test('an /innkeeper test event is always posted, so the route can be checked whatever the choices', () => {
  assert.equal(shouldPost({ kind: 'death', test: '1' }, { ...SHARE, deaths: false }), true);
  assert.equal(shouldPost({ kind: 'test' }, { ...SHARE, levels: false, deaths: false, loot: false }), true);
});

const { webhookFor } = require('../event-strip');
const CHANNELS = {
  level: 'https://discord.com/api/webhooks/2/levels',
  death: 'https://discord.com/api/webhooks/3/deaths',
  loot: 'https://discord.com/api/webhooks/4/loot',
};

test('level-ups, deaths and loot each go to their own address', () => {
  for (const kind of ['level', 'death', 'loot']) assert.equal(webhookFor({ kind }, CHANNELS), CHANNELS[kind]);
  assert.equal(webhookFor({ kind: 'death', test: '1' }, CHANNELS), CHANNELS.death, '/innkeeper test death checks the deaths channel');
});

test('an event whose address is empty or invalid goes nowhere, not to the channel of another event', () => {
  assert.equal(webhookFor({ kind: 'loot' }, { ...CHANNELS, loot: '' }), null);
  assert.equal(webhookFor({ kind: 'loot' }, { ...CHANNELS, loot: 'https://example.com/x' }), null);
});

test('a plain test and a screenshot without a readable strip go to the first valid address', () => {
  assert.equal(webhookFor({ kind: 'test' }, CHANNELS), CHANNELS.level);
  assert.equal(webhookFor({}, { ...CHANNELS, level: '' }), CHANNELS.death);
  assert.equal(webhookFor({}, { level: '', death: '', loot: '' }), null);
});
