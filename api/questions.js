function shuffle(items) {
  const arr = [...items];

  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }

  return arr;
}

async function signTest(req, res, base, key, language) {

  const count = [10, 20, 30].includes(Number(req.query.count))
    ? Number(req.query.count)
    : 20;

  const category = String(req.query.category || "all");

  const response = await fetch(
    `${base}/rest/v1/road_signs?select=*&active=eq.true&limit=1000`,
    {
      headers: {
        apikey: key,
        Accept: "application/json"
      }
    }
  );

  if (!response.ok) {
    console.error(await response.text());
    throw new Error("Road signs database error");
  }

  const rows = await response.json();

  function title(row) {
    return row[`name_${language}`] || row.name_uz;
  }

  function description(row) {
    return row[`description_${language}`] ||
      row.description_uz;
  }

  const all = rows.filter(row =>
    row.image_url && title(row)
  );

  const categories = [...new Set(
    all.map(row => row.category)
  )].sort();

  const pool = all.filter(row =>
    category === "all" ||
    row.category === category
  );

  const questions = [];

  const texts = {
    uz: "Ushbu yo‘l belgisi nimani bildiradi?",
    cyr: "Ушбу йўл белгиси нимани билдиради?",
    ru: "Что означает данный дорожный знак?"
  };

  for (const row of shuffle(pool)) {

    if (questions.length >= count) break;

    const correct = title(row);

    const alternatives = [
      ...shuffle(all.filter(x =>
        x.category === row.category
      )),
      ...shuffle(all)
    ];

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
      q: texts[language],
      pic: row.image_url,
      a: options,
      c: options.indexOf(correct),
      explanation: description(row) || ""
    });
  }

  return res.status(200).json({
    success: true,
    mode: "signs",
    language,
    total: questions.length,
    count: questions.length,
    categories,
    questions
  });
}


module.exports = async function (req, res) {

  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      error: "GET required"
    });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    return res.status(503).json({
      error: "Configuration required"
    });
  }

  const language = String(req.query.lang || "uz");
  const ticket = String(req.query.ticket || "random");
  const mode = String(req.query.mode || "");

  const languages = ["uz", "cyr", "ru"];

  if (!languages.includes(language)) {
    return res.status(400).json({
      error: "Til noto'g'ri"
    });
  }

  const base = url.replace(/\/+$/, "");

  try {

    // YO'L BELGILARI TESTI

    if (mode === "signs" || ticket === "signs") {

      return await signTest(
        req,
        res,
        base,
        key,
        language
      );

    }

    // ODDIY TESTLAR

    const specialModes = [
      "random",
      "marathon"
    ];

    if (
      !specialModes.includes(ticket) &&
      (
        !Number.isInteger(Number(ticket)) ||
        Number(ticket) < 1 ||
        Number(ticket) > 63
      )
    ) {
      return res.status(400).json({
        error: "Bilet raqami noto'g'ri"
      });
    }

    const params = new URLSearchParams();

    params.set(
      "select",
      [
        "external_id",
        "ticket_number",
        "question_number",
        "question_uz",
        "question_cyr",
        "question_ru",
        "options_uz",
        "options_cyr",
        "options_ru",
        "correct_index",
        "image_url",
        "explanation_uz",
        "explanation_cyr",
        "explanation_ru",
        "category"
      ].join(",")
    );

    params.set("active", "eq.true");

    params.set(
      "order",
      "ticket_number.asc,question_number.asc,external_id.asc"
    );

    if (!specialModes.includes(ticket)) {
      params.set(
        "ticket_number",
        `eq.${Number(ticket)}`
      );
    }

    const all = [];
    const pageSize = 500;

    for (
      let offset = 0;
      ;
      offset += pageSize
    ) {

      params.set("limit", String(pageSize));
      params.set("offset", String(offset));

      const response = await fetch(
        `${base}/rest/v1/questions?${params}`,
        {
          headers: {
            apikey: key,
            Accept: "application/json"
          }
        }
      );

      if (!response.ok) {

        console.error(await response.text());

        throw new Error(
          `Supabase: ${response.status}`
        );

      }

      const rows = await response.json();

      if (!Array.isArray(rows)) {
        throw new Error("Invalid data");
      }

      all.push(...rows);

      if (rows.length < pageSize) break;
    }

    let questions = all.map(item => {

      const translatedQuestion =
        item[`question_${language}`];

      const translatedOptions =
        item[`options_${language}`];

      const hasTranslation =
        translatedQuestion &&
        Array.isArray(translatedOptions) &&
        translatedOptions.length ===
          item.options_uz?.length;

      const explanation =
        item[`explanation_${language}`] ||
        item.explanation_uz ||
        "";

      return {

        id: item.external_id,

        ticket: item.ticket_number,

        number: item.question_number,

        q: hasTranslation
          ? translatedQuestion
          : item.question_uz,

        a: hasTranslation
          ? translatedOptions
          : item.options_uz,

        c: item.correct_index,

        pic: item.image_url || null,

        category: item.category || "",

        explanation: explanation

      };

    });

    questions = questions.filter(q =>
      q.q &&
      Array.isArray(q.a) &&
      q.a.length >= 2 &&
      Number.isInteger(q.c) &&
      q.c >= 0 &&
      q.c < q.a.length
    );

    // TASODIFIY TEST

    if (ticket === "random") {

      questions = shuffle(questions)
        .slice(0, 20);

    }

    // MARAFON

    if (ticket === "marathon") {

      questions.sort((a, b) =>
        a.ticket - b.ticket ||
        a.number - b.number ||
        String(a.id).localeCompare(String(b.id))
      );

    }

    return res.status(200).json({

      success: true,

      ticket,

      language,

      count: questions.length,

      questions

    });

  } catch (error) {

    console.error(error.message);

    return res.status(500).json({

      success: false,

      error: "Savollarni olishda xatolik"

    });

  }

};
