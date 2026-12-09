const fs = require('fs');
const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand
} = require('@aws-sdk/client-s3');

const MAX_R2_BYTES = Math.floor(9.5 * 1024 * 1024 * 1024);

let cachedClient = null;
let cachedConfigKey = '';

function getConfig() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = String(process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
}

function isConfigured() {
  const { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl } = getConfig();
  return Boolean(accountId && accessKeyId && secretAccessKey && bucketName && publicUrl);
}

function getClient() {
  const { accountId, accessKeyId, secretAccessKey } = getConfig();
  const key = `${accountId}:${accessKeyId}`;
  if (!cachedClient || cachedConfigKey !== key) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey }
    });
    cachedConfigKey = key;
  }
  return cachedClient;
}

async function uploadBuffer({ key, buffer, contentType, cacheControl = 'public, max-age=31536000, immutable' }) {
  if (!isConfigured()) {
    throw new Error('Cloudflare R2 is not configured.');
  }
  const { bucketName, publicUrl } = getConfig();
  const cleanKey = String(key || '').replace(/^\/+/, '');
  await getClient().send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: cleanKey,
      Body: buffer,
      ContentType: contentType || 'application/octet-stream',
      CacheControl: cacheControl
    })
  );
  return {
    key: cleanKey,
    url: `${publicUrl}/${cleanKey}`
  };
}

function clearLocalUploadsCache(uploadsDir) {
  if (!isConfigured() || !uploadsDir || !fs.existsSync(uploadsDir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(uploadsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    try {
      fs.unlinkSync(path.join(uploadsDir, entry.name));
      removed += 1;
    } catch {}
  }
  return removed;
}

function extractKeyFromUrl(url) {
  const raw = String(url || '').trim();
  const { publicUrl } = getConfig();
  if (!raw || !publicUrl) return '';
  const prefix = `${publicUrl}/`;
  if (!raw.startsWith(prefix)) return '';
  return raw.slice(prefix.length).split('?')[0].split('#')[0];
}

async function deleteByUrl(url) {
  if (!isConfigured()) return 0;
  const key = extractKeyFromUrl(url);
  if (!key) return 0;
  const { bucketName } = getConfig();
  const client = getClient();
  let sizeBytes = 0;
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucketName, Key: key }));
    sizeBytes = Number(head.ContentLength || 0);
  } catch {
    return 0;
  }
  await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }));
  return sizeBytes;
}

module.exports = {
  MAX_R2_BYTES,
  isConfigured,
  uploadBuffer,
  extractKeyFromUrl,
  deleteByUrl,
  clearLocalUploadsCache
};
