const BASE = "https://www.avtotestu.uz";

module.exports = async function (req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "POST required"
    });
  }

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;
  const ADMIN_KEY = process.env.IMPORT_ADMIN_KEY;

  if (!SUPABASE_URL || !SUPABASE_KEY || !ADMIN_KEY) {
    return res.status(503).json({
      error: "Configuration required"
    });
  }

  if (
    req.headers.authorization !== `Bearer ${ADMIN_KEY}`
  ) {
    return res.status(403).json({
      error: "Access denied"
    });
  }

  const ticket = Number(req.query.ticket);

  if (
    !Number.isInteger(ticket) ||
    ticket < 1 ||
    ticket > 63
  ) {
    return res.status(400).json({
      error: "Bilet raqami 1-63 oralig'ida bo'lishi kerak"
    });
  }

  try {
    const response = await fetch(
      `${BASE}/data/variants/v${ticket}.json`,
      {
        headers: {
          Accept: "application/json"
        }
      }
    );

    if (!response.ok) {
      throw new Error(
        `Manba xatosi: ${response.status}`
      );
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
      throw new Error("Savollar topilmadi");
    }

    const questions = [];
    let skipped = 0;

    for (const item of data) {
      const uz = item.content?.uz_lat;
      const cyr = item.content?.uz_cyr;
      const ru = item.content?.ru;

      const options = uz?.options || [];

      const correct = options.findIndex(
        option => option.is_correct === true
      );

      const externalId = item.task_info?.global_id;

      if (
        !externalId ||
        !uz?.text?.trim() ||
        options.length < 2 ||
        options.length > 10 ||
        correct < 0 ||
        options.filter(o => o.is_correct === true).length !== 1 ||
        options.some(o => !o.text?.trim())
      ) {
        skipped++;
        continue;
      }

      function translatedOptions(content) {
        if (!content?.options) return null;

        const result = options.map(option =>
          content.options.find(o => o.id === option.id)?.text
        );

        return result.every(t =>
          typeof t === "string" && t.trim()
        ) ? result : null;
      }

      let image = null;

      if (item.media_url) {
        image = /^https?:\/\//i.test(item.media_url)
          ? item.media_url
          : `${BASE}/images/${item.media_url.replace(/^\/+/, "")}`;
      }

      questions.push({
        source: "avtotestu",
        external_id: String(externalId),

        ticket_number: ticket,

        question_number:
          item.task_info?.order || null,

        question_uz: uz.text,
        question_cyr: cyr?.text || null,
        question_ru: ru?.text || null,

        options_uz: options.map(o => o.text),
        options_cyr: translatedOptions(cyr),
        options_ru: translatedOptions(ru),

        correct_index: correct,

        image_url: image,

        explanation_uz:
          typeof item.izoh === "string"
            ? item.izoh
            : item.izoh?.uz_lat || null,

        explanation_cyr:
          item.izoh?.uz_cyr || null,

        explanation_ru:
          item.izoh?.ru || null,

        category: `Bilet ${ticket}`,

        active: true
      });
    }

    const unique = Array.from(
      new Map(
        questions.map(q => [q.external_id, q])
      ).values()
    );

    if (!unique.length) {
      throw new Error("Yaroqli savollar topilmadi");
    }

    const save = await fetch(
      `${SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/questions?on_conflict=source,external_id`,
      {
        method: "POST",

        headers: {
          apikey: SUPABASE_KEY,

          "Content-Type": "application/json",

          Prefer:
            "resolution=merge-duplicates,return=minimal"
        },

        body: JSON.stringify(unique)
      }
    );

    if (!save.ok) {
      console.error(await save.text());
      throw new Error(
        `Supabase xatosi: ${save.status}`
      );
    }

    return res.status(200).json({
      success: true,
      ticket,
      imported: unique.length,
      skipped
    });

  } catch (error) {
    console.error(error.message);

    return res.status(500).json({
      success: false,
      error: "Savollarni yuklashda xatolik",
      ticket
    });
  }
};



const originalHandler = module.exports;

module.exports = async function (req, res) {
  const required = [
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "IMPORT_ADMIN_KEY"
  ];

  const missing = required.filter(
    key => !process.env[key]?.trim()
  );

  if (missing.length > 0) {
    return res.status(503).json({
      success: false,
      error: "Yetishmayotgan sozlama: " + missing.join(", ")
    });
  }

  return originalHandler(req, res);
};
