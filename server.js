const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const fsp = require("fs/promises");

const { detectImageFormat } = require("./utils/magicBytes");
const { processImage } = require("./services/mediaService");

const app = express();
const PORT = 3000;
const UPLOADS_DIR = path.join(__dirname, "uploads");
const PUBLIC_DIR = path.join(__dirname, "public");
const MANIFEST = path.join(UPLOADS_DIR, "manifest.json");

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.use(express.static(PUBLIC_DIR));
app.use("/uploads", express.static(UPLOADS_DIR));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

async function readManifest() {
  try {
    return JSON.parse(await fsp.readFile(MANIFEST, "utf8"));
  } catch {
    return [];
  }
}
async function writeManifest(list) {
  await fsp.writeFile(MANIFEST, JSON.stringify(list, null, 2), "utf8");
}

app.post("/api/images", upload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Файл не передан" });
    const format = detectImageFormat(req.file.buffer);
    if (!format)
      return res
        .status(400)
        .json({
          error: "Файл не является допустимым изображением (JPEG/PNG/WebP)",
        });

    const watermarkText = req.body.watermark || "";
    const quality = req.body.quality ? Number(req.body.quality) : 80;
    const meta = await processImage(req.file.buffer, {
      watermarkText,
      quality,
      format,
    });

    const list = await readManifest();
    list.unshift({ ...meta, createdAt: new Date().toISOString() });
    await writeManifest(list);
    res.status(201).json(meta);
  } catch (err) {
    next(err);
  }
});

app.get("/api/images", async (req, res, next) => {
  try {
    res.json(await readManifest());
  } catch (e) {
    next(e);
  }
});

app.delete("/api/images/:id", async (req, res, next) => {
  try {
    const list = await readManifest();
    const idx = list.findIndex((x) => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Not found" });
    const item = list[idx];
    for (const p of [
      path.join(UPLOADS_DIR, `${item.id}-thumb.webp`),
      path.join(UPLOADS_DIR, `${item.id}-full.webp`),
    ]) {
      try {
        await fsp.unlink(p);
      } catch {}
    }
    list.splice(idx, 1);
    await writeManifest(list);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE")
      return res.status(413).json({ error: "Файл превышает лимит 5 МБ" });
    return res.status(400).json({ error: "Ошибка загрузки: " + err.code });
  }
  const status = err.statusCode || 500;
  console.error(err);
  res
    .status(status)
    .json({ error: err.message || "Внутренняя ошибка сервера" });
});

app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`));
