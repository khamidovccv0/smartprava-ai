module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  try {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;

    if (!url || !key) {
      throw new Error("Supabase configuration missing");
    }

    const lang = ["uz", "cyr", "ru"].includes(req.query.lang)
      ? req.query.lang
      : "uz";

    const count = [10, 20, 30].includes(Number(req.query.count))
      ? Number(req.query.count)
      : 20;

    const category = String(req.query.category || "all");

    const response = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/road_signs?select=*&active=eq.true&limit=1000`,
      {
        headers: {
          apikey: key
        }
      }
    );

    if (!response.ok) {
      throw new Error("Database error");
    }

    const rows = await response.json();

    function shuffle(items) {
      const arr = [...items];

      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }

      return arr;
    }

    function title(row) {
      return row[`name_${lang}`] || row.name_uz;
    }

    function description(row) {
      return row[`description_${lang}`] ||
        row.description_uz;
    }

    const all = rows.filter(row =>
      row.image_url && title(row)
    );

    const categories = [...new Set(
      all.map(row => row.category)
    )].sort();

    const pool = all.filter(row =>
      category === "all" || row.category === category
    );

    const questions = [];

    for (const row of shuffle(pool)) {

      if (questions.length >= count) break;

      const correct = title(row);

      const alternatives = shuffle([
        ...shuffle(all.filter(x =>
          x.category === row.category
        )),
        ...shuffle(all)
      ]);

      const wrong = [];

      for (const item of alternatives) {
        const name = title(item);

        if (
          name &&
          name !== correct &&
          !wrong.includes(name)
        ) {
          wrong.push(name);
        }

        if (wrong.length === 3) break;
      }

      if (wrong.length < 3) continue;

      const options = shuffle([
        correct,
        ...wrong
      ]);

      questions.push({
        id: row.id,
        number: row.sign_number,
        category: row.category,
        pic: row.image_url,
        a: options,
        c: options.indexOf(correct),
        explanation: description(row)
      });
    }

    const texts = {
      uz: "Ushbu yo‘l belgisi nimani bildiradi?",
      cyr: "Ушбу йўл белгиси нимани билдиради?",
      ru: "Что означает данный дорожный знак?"
    };

    return res.status(200).json({
      success: true,
      total: questions.length,
      categories,
      questions: questions.map(q => ({
        ...q,
        q: texts[lang]
      }))
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      error: "Sign test error"
    });
  }
};
