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
  const dbUrl = process.env.SUPABASE_URL;
  const dbKey = process.env.SUPABASE_SECRET_KEY;

  if (!key || !dbUrl || !dbKey) {
    return res.status(503).json({
      success: false,
      error: "Sozlamalar yetishmayapti"
    });
  }

  const a = Buffer.from(
    String(req.headers["x-admin-key"] || "")
  );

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
      signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) {
      throw new Error("Lex.uz HTTP " + response.status);
    }

    const html = await response.text();

    const images = [...new Set(
      [...html.matchAll(
        /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
      )].map(item => {
        try {
          return new URL(
            item[1].replace(/&amp;/g, "&"),
            source
          ).href;
        } catch {
          return null;
        }
      }).filter(url =>
        url && url.startsWith("https://lex.uz/files/")
      )
    )];

    const rows = images.map((url, index) => ({
      source_url: url,
      document_url: source,
      page_number: index + 1
    }));

    if (!rows.length) {
      throw new Error("Rasmlar topilmadi");
    }

    const saved = await fetch(
      dbUrl.replace(/\/$/, "") +
      "/rest/v1/road_source_images?on_conflict=source_url",
      {
        method: "POST",
        headers: {
          "apikey": dbKey,
          "Content-Type": "application/json",
          "Prefer": "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify(rows)
      }
    );

    if (!saved.ok) {
      throw new Error(await saved.text());
    }

    return res.status(200).json({
      success: true,
      imported_images: rows.length,
      image_samples: images,
      message: "Rasmiy rasm manzillari bazaga saqlandi"
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};
