const sharp = require("sharp");

module.exports = async function (req, res) {
  try {
    const base = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;

    if (!base || !key) {
      throw new Error("Supabase sozlanmagan");
    }

    const response = await fetch(
      base.replace(/\/$/, "") +
      "/rest/v1/road_source_images?select=page_number,source_url&order=page_number",
      {
        headers: { apikey: key }
      }
    );

    if (!response.ok) {
      throw new Error(await response.text());
    }

    const rows = await response.json();

    const results = await Promise.all(
      rows.map(async row => {
        try {
          const url = new URL(row.source_url);

          if (
            url.origin !== "https://lex.uz" ||
            !url.pathname.startsWith("/files/")
          ) {
            throw new Error("Noto'g'ri manba");
          }

          const image = await fetch(url, {
            signal: AbortSignal.timeout(15000)
          });

          if (!image.ok) {
            throw new Error("HTTP " + image.status);
          }

          const buffer = Buffer.from(
            await image.arrayBuffer()
          );

          const meta = await sharp(buffer).metadata();

          return {
            page: row.page_number,
            url: row.source_url,
            width: meta.width,
            height: meta.height,
            format: meta.format
          };

        } catch (error) {
          return {
            page: row.page_number,
            error: error.message
          };
        }
      })
    );

    res.status(200).json({
      success: true,
      total: results.length,
      images: results
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
};
