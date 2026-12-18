const crypto = require("crypto");

module.exports = async function (req, res) {

  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "POST required"
    });
  }

  const key = process.env.IMPORT_ADMIN_KEY;

  if (!key) {
    return res.status(503).json({
      success: false,
      error: "IMPORT_ADMIN_KEY mavjud emas"
    });
  }

  const supplied = String(
    req.headers["x-admin-key"] || ""
  );

  const a = Buffer.from(supplied);
  const b = Buffer.from(key);

  if (
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return res.status(403).json({
      success: false,
      error: "Ruxsat yo'q"
    });
  }

  try {

    const source = "https://lex.uz/docs/-5953883";

    const response = await fetch(source, {
      headers: {
        "User-Agent": "SmartPrava AI",
        "Accept": "text/html"
      },
      signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) {
      throw new Error("Lex.uz HTTP " + response.status);
    }

    const html = await response.text();

    const images = [
      ...html.matchAll(
        /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
      )
    ].map(item => {

      try {
        return new URL(
          item[1].replace(/&amp;/g, "&"),
          source
        ).href;
      } catch {
        return null;
      }

    }).filter(Boolean);

    const uniqueImages = [...new Set(images)];

    return res.status(200).json({
      success: true,
      source,
      html_length: html.length,
      images_found: uniqueImages.length,
      image_samples: uniqueImages.slice(0, 30),
      message: "Rasmiy manbaga ulanish muvaffaqiyatli"
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      error: error.message
    });

  }

};
