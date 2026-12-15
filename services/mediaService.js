const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const fsp = require("fs/promises");

const UPLOADS_DIR = path.join(__dirname, "..", "uploads");

function escapeXml(str) {
  return String(str).replace(
    /[&<>'"]/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&apos;",
        '"': "&quot;",
      })[ch],
  );
}

function createWatermarkSvg(text, imgWidth, imgHeight) {
  const safe = escapeXml(text);
  const w = Math.min(400, Math.max(80, Math.floor(imgWidth * 0.6)), imgWidth);
  const h = Math.min(48, imgHeight);
  const fontSize = Math.max(10, Math.floor(h * 0.4));
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="rgba(0,0,0,0.45)" />
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
          font-family="Arial, sans-serif" font-size="${fontSize}" fill="rgba(255,255,255,0.9)">
      ${safe}
    </text>
  </svg>`;
  return Buffer.from(svg);
}

async function processImage(buffer, options = {}) {
  const { watermarkText = "", quality = 80, format = "unknown" } = options;
  const id = crypto.randomUUID();

  try {
    await sharp(buffer).rotate().metadata();
  } catch {
    const e = new Error("Broken image");
    e.statusCode = 400;
    throw e;
  }

  const thumbPath = path.join(UPLOADS_DIR, `${id}-thumb.webp`);
  const fullPath = path.join(UPLOADS_DIR, `${id}-full.webp`);

  await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: "cover" })
    .webp({ quality: 75 })
    .toFile(thumbPath);

  const q = Math.min(95, Math.max(30, Number(quality) || 80));
  let pipeline = sharp(buffer)
    .rotate()
    .resize({ width: 1200, withoutEnlargement: true });
  const m = await pipeline.clone().metadata();

  const wm = String(watermarkText || "")
    .trim()
    .slice(0, 30);
  if (wm.length > 0) {
    const svgBuf = createWatermarkSvg(wm, m.width, m.height);
    pipeline = pipeline.composite([{ input: svgBuf, gravity: "southeast" }]);
  }

  await pipeline.webp({ quality: q }).toFile(fullPath);

  const finalStat = await fsp.stat(fullPath);
  const thumbStat = await fsp.stat(thumbPath);
  const outMeta = await sharp(fullPath).metadata();

  const originalSize = buffer.length;
  const finalSize = finalStat.size;
  const savedPercent =
    originalSize > 0 ? Math.round((1 - finalSize / originalSize) * 100) : 0;

  return {
    id,
    originalFormat: format,
    originalSize,
    finalSize,
    savedPercent,
    width: outMeta.width,
    height: outMeta.height,
    thumbUrl: `/uploads/${id}-thumb.webp`,
    fullUrl: `/uploads/${id}-full.webp`,
    thumbSize: thumbStat.size,
  };
}

module.exports = { processImage };
