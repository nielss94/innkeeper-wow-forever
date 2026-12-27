const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { newShots, postShot, isWebhookUrl } = require('../discord-share');

test('only PNG screenshots the folder did not hold before are shared; the player\'s own JPG screenshots are not', () => {
  const seen = new Set(['WoWScrnShot_120526_090805.png']);
  const names = ['WoWScrnShot_120526_090805.png', 'WoWScrnShot_120626_101500.png', 'WoWScrnShot_120626_101501.jpg', 'notes.txt'];
  assert.deepEqual(newShots(names, seen), ['WoWScrnShot_120626_101500.png']);
});

test('only a Discord webhook address is accepted, so the screenshot never goes anywhere else', () => {
  assert.ok(isWebhookUrl('https://discord.com/api/webhooks/123/abc-DEF_9'));
  assert.ok(isWebhookUrl('https://discordapp.com/api/webhooks/123/abc'));
  assert.ok(!isWebhookUrl('http://discord.com/api/webhooks/123/abc'), 'plain http would send the secret unencrypted');
  assert.ok(!isWebhookUrl('https://example.com/api/webhooks/123/abc'));
  assert.ok(!isWebhookUrl(undefined));
});

test('a prepared screenshot is sent with its message, so the Discord post shows the event text above the picture', async () => {
  const body = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(204).end();
        server.close();
        resolve(Buffer.concat(chunks).toString('latin1'));
      });
    });
    server.listen(0, '127.0.0.1', async () => {
      const prepare = () => ({
        buffer: Buffer.from('JPEGDATA'),
        name: 'shot.jpg',
        type: 'image/jpeg',
        message: { username: 'Innkeeper', embeds: [{ title: 'RIP Temp.' }] },
        webhook: `http://127.0.0.1:${server.address().port}/x`,
      });
      try {
        assert.equal(await postShot('unused.png', prepare), true);
      } catch (err) {
        server.close(); // an open server would keep the test run waiting
        reject(err);
      }
    });
  });
  assert.match(body, /"username":"Innkeeper"/);
  assert.match(body, /"title":"RIP Temp\."/);
  assert.match(body, /filename="shot\.jpg"/);
  assert.match(body, /Content-Type: image\/jpeg/i);
  assert.match(body, /JPEGDATA/);
});

test('a screenshot the share choices leave out is not sent, and counts as handled', async () => {
  assert.equal(await postShot('unused.png', () => null), true);
});

test('a screenshot of an event with no address is not sent, and counts as handled', async () => {
  const prepare = () => ({ buffer: Buffer.from('J'), name: 'a.jpg', type: 'image/jpeg', message: { username: 'Innkeeper' }, webhook: null });
  assert.equal(await postShot('unused.png', prepare), true);
});
