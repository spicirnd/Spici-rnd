const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');

const prefix = '[spici-file:1]';
const upload = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, fieldSize: 16384 } }).single('file');

function receive(req, res, next) {
  upload(req, res, err => {
    if (!err) return next();
    const large = err.code === 'LIMIT_FILE_SIZE';
    res.status(large ? 413 : 400).json({ success: false, error: large ? 'File must be under 5 MB.' : 'Invalid attachment.' });
  });
}

// Public media lookups always strip directories. Bind private keys to both participants.
function privateKey(user, peer, id) {
  return 'dm/' + JSON.stringify([user, peer].sort()) + '/' + id;
}

async function prepare(file, user, peer, caption) {
  const { buffer, mimetype } = file;
  const name = file.originalname.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(-140);
  if (!buffer.length) return null;
  if (mimetype === 'application/pdf' && /\.pdf$/i.test(name)) {
    if (!/^%PDF-\d\.\d/.test(buffer.subarray(0, 8).toString()) || !/%%EOF\s*$/.test(buffer.subarray(-1024).toString())) return null;
  } else if (mimetype === 'text/plain' && /\.txt$/i.test(name)) {
    if (buffer.includes(0) || !require('buffer').isUtf8(buffer)) return null;
  } else {
    const format = /\.jpe?g$/i.test(name) ? 'jpeg' : /\.png$/i.test(name) ? 'png' : /\.webp$/i.test(name) ? 'webp' : '';
    if (!format || mimetype !== 'image/' + format) return null;
    try {
      const image = sharp(buffer, { limitInputPixels: 25000000 });
      if ((await image.metadata()).format !== format) return null;
      await image.resize(1, 1).toBuffer();
    } catch { return null; }
  }
  const id = crypto.randomUUID();
  file.key = privateKey(user, peer, id);
  return prefix + JSON.stringify({ id, name, type: mimetype, caption });
}

function download(db) {
  return async (req, res, next) => {
    const { peer, id } = req.params;
    res.set('Cache-Control', 'private, no-store');
    if (!/^[a-f0-9-]{36}$/.test(id)) return res.sendStatus(404);
    try {
      const file = await db.getDmFile(privateKey(req.currentUser.uuid, peer, id));
      if (!file) return res.sendStatus(404);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      res.set('Content-Disposition', file.mime_type.startsWith('image/') ? 'inline' : 'attachment');
      res.type(file.mime_type).send(file.data);
    } catch (err) { next(err); }
  };
}

module.exports = { prefix, receive, prepare, download };
