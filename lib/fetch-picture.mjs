// Reads a picture from a web link given in an Excel import. The link comes from a
// user, so the server only goes to public https addresses (never to itself or the
// private network), re-checks every redirect, and accepts only real pictures.
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

export class PictureError extends Error {}

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 4;

const PRIVATE4 = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]].forEach(([a, bits]) => PRIVATE4.addSubnet(a, bits));
const GLOBAL6 = new net.BlockList();
GLOBAL6.addSubnet('2000::', 3, 'ipv6');
const TUNNEL6 = new net.BlockList();
TUNNEL6.addSubnet('2002::', 16, 'ipv6'); // 6to4 carries an IPv4 address inside

export const isPublicAddress = address => {
  const family = net.isIP(address);
  if (family === 4) return !PRIVATE4.check(address, 'ipv4');
  return family === 6 && GLOBAL6.check(address, 'ipv6') && !TUNNEL6.check(address, 'ipv6');
};

// Used by the connection itself, so the address checked is the address reached.
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true }, (err, found) => {
    if (err) return callback(err);
    if (!found.length || !found.every(f => isPublicAddress(f.address))) return callback(new PictureError('That link does not lead to a public website.'));
    return options.all ? callback(null, found) : callback(null, found[0].address, found[0].family);
  });
}

// Share links of Drive and Dropbox open a web page; these forms give the picture.
export function directLink(value) {
  const link = String(value || '').trim();
  const drive = link.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc|thumbnail)\?(?:[^#]*&)?id=)([\w-]{10,})/i);
  if (drive) return `https://drive.google.com/thumbnail?id=${drive[1]}&sz=w1600`;
  if (/^https:\/\/(www\.)?dropbox\.com\//i.test(link)) return link.replace(/([?&])dl=0\b/, '$1raw=1');
  return link;
}

export function checkLink(value) {
  let url;
  try { url = new URL(value); } catch { throw new PictureError('That is not a web link.'); }
  if (url.protocol !== 'https:') throw new PictureError('The link must start with https://');
  if (url.username || url.password || url.port) throw new PictureError('That link cannot be used.');
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, ''))) throw new PictureError('Use a link with a website name, not a number address.');
  return url;
}

export function pictureType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function get(url, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: publicLookup, signal, headers: { Accept: 'image/*', 'User-Agent': 'picture-import' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve({ next: res.headers.location });
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new PictureError(`The link answered with error ${res.statusCode}. Is the file shared with everyone?`));
      }
      const parts = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) req.destroy(new PictureError('That picture is over 8 MB.'));
        else parts.push(chunk);
      });
      res.on('end', () => resolve({ buffer: Buffer.concat(parts) }));
      res.on('error', reject);
      return undefined;
    });
    req.on('error', reject);
  });
}

export async function fetchPicture(value) {
  const signal = AbortSignal.timeout(15000);
  let url = checkLink(directLink(value));
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const got = await get(url, signal);
      if (got.next) { url = checkLink(new URL(got.next, url).href); continue; }
      const mime = pictureType(got.buffer);
      if (!mime) throw new PictureError('That link is not a picture. For Google Drive, share it with “Anyone with the link”.');
      return { buffer: got.buffer, mime };
    }
    throw new PictureError('That link keeps redirecting.');
  } catch (e) {
    if (e instanceof PictureError) throw e;
    if (e?.cause instanceof PictureError) throw e.cause;
    throw new PictureError(signal.aborted ? 'The link took too long to answer.' : 'The link could not be opened.');
  }
}
