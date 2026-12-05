// Lists the streams that are live right now on each channel in data/live-channels.json
// and writes them to the file given as the first argument (default: live-streams.json).
// Run by .github/workflows/live-streams.yml; generator.js reads the result.
import { readFile, writeFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../data/live-channels.json', import.meta.url), 'utf8'));
const outFile = process.argv[2] || 'live-streams.json';

// YouTube has no keyless API for this, so read the channel's Live tab like a browser does.
async function liveStreams(channelId) {
  const res = await fetch(`https://www.youtube.com/channel/${channelId}/streams`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      'Accept-Language': 'en',
      'Cookie': 'SOCS=CAI'
    }
  });
  if (!res.ok) throw new Error(`${channelId}: HTTP ${res.status}`);
  const match = (await res.text()).match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!match) throw new Error(`${channelId}: ytInitialData not found`);

  const found = new Map();
  (function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const v = node.lockupViewModel;
    if (v && /^[\w-]{11}$/.test(v.contentId) && JSON.stringify(v.contentImage || {}).includes('"text":"LIVE"')) {
      found.set(v.contentId, v.metadata?.lockupMetadataViewModel?.title?.content || v.contentId);
    }
    Object.values(node).forEach(walk);
  })(JSON.parse(match[1]));

  return [...found].map(([videoId, title]) => ({ videoId, title }));
}

// A channel that fails (rate limit, changed page) is published as offline so the others still update;
// the run only fails, keeping the last published file, when every channel fails.
const channels = [];
let failures = 0;
for (const ch of config.channels) {
  try {
    channels.push({ ...ch, live: await liveStreams(ch.channelId) });
  } catch (err) {
    failures++;
    console.error(err.message);
    channels.push({ ...ch, live: [] });
  }
}
if (failures === channels.length) process.exit(1);

await writeFile(outFile, JSON.stringify({ updated: new Date().toISOString(), channels, chart: config.chart }, null, 2) + '\n');
for (const ch of channels) console.log(`${ch.name}: ${ch.live.map(s => s.videoId).join(', ') || 'offline'}`);
