const sharp = require("sharp");

const sources = [
  "7050636.jpg",
  "7050641.jpg",
  "7050646.jpg",
  "7253447.jpg",
  "7050653.jpg",
  "7050656.jpg",
  "7050662.jpg",
  "7249303.jpg",
  "5958445",
  "5958448",
  "5958452",
  "7873440.jpg",
  "7249304.jpg",
  "7249305.jpg",
  "7249306.jpg",
  "5958458",
  "5985576",
  "5985590"
];

module.exports = async function (req, res) {
  try {
    if (req.method !== "GET") {
      return res.status(405).end();
    }

    const page = Number(req.query.page);
    const x = Number(req.query.x);
    const y = Number(req.query.y);
    const w = Number(req.query.w);
    const h = Number(req.query.h);

    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > sources.length ||
      ![x, y, w, h].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      w < 1 ||
      h < 1
    ) {
      return res.status(400).json({
        success: false,
        error: "Koordinatalar noto'g'ri"
      });
    }

    const url =
      "https://lex.uz/files/" + sources[page - 1];

    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      throw new Error("Rasm yuklanmadi");
    }

    const buffer = Buffer.from(
      await response.arrayBuffer()
    );

    const image = sharp(buffer);
    const meta = await image.metadata();

    if (
      x + w > meta.width ||
      y + h > meta.height
    ) {
      return res.status(400).json({
        success: false,
        error: "Koordinatalar rasm chegarasidan tashqarida"
      });
    }

    const output = await image
      .extract({
        left: x,
        top: y,
        width: w,
        height: h
      })
      .resize(300, 300, {
        fit: "contain",
        background: "#ffffff"
      })
      .png()
      .toBuffer();

    res.setHeader("Content-Type", "image/png");

    res.setHeader(
      "Cache-Control",
      "public, max-age=86400, s-maxage=604800"
    );

    return res.status(200).send(output);

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};
