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

  const languages = ["uz", "cyr", "ru"];

  if (!languages.includes(language)) {
    return res.status(400).json({
      error: "Til noto'g'ri"
    });
  }

  const specialModes = ["random", "marathon"];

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

  try {

    const base = url.replace(/\/+$/, "");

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
        "image_url"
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

        pic: item.image_url || null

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

      for (
        let i = questions.length - 1;
        i > 0;
        i--
      ) {

        const j = Math.floor(
          Math.random() * (i + 1)
        );

        [questions[i], questions[j]] =
          [questions[j], questions[i]];

      }

      questions = questions.slice(0, 20);
    }

    // MARAFON
    // Barcha savollar tartib bilan yuboriladi.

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
