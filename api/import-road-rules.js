const crypto = require("crypto");

function cleanText(html) {
  return html
    .replace(/<sup[^>]*>(\d+)<\/sup>/gi, ".$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&laquo;/g, "«")
    .replace(/&raquo;/g, "»")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) =>
      String.fromCodePoint(Number(n))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    )
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeNumber(value) {
  const digits = "⁰¹²³⁴⁵⁶⁷⁸⁹";

  return value.replace(
    /[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,
    text => "." + [...text]
      .map(c => digits.indexOf(c))
      .join("")
  );
}

module.exports = async function(req, res) {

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

    const source =
      "https://lex.uz/docs/5953887";

    const response = await fetch(source, {
      signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) {
      throw new Error(
        "Lex.uz HTTP " + response.status
      );
    }

    const html = await response.text();

    const rows = [];

    let chapter = null;
    let chapterTitle = "";
    let currentRule = null;
    let started = false;

    function saveCurrent() {

      if (!currentRule) return;

      rows.push({
        chapter_number: chapter,
        rule_number: currentRule.number,
        title_ru: chapterTitle,
        content_ru: currentRule.parts.join("\n\n")
      });

      currentRule = null;
    }

    const matches = html.matchAll(
      /<div\b[^>]*\bname\s*=\s*["'](-?\d+)["'][^>]*>([\s\S]*?)<\/div>/gi
    );

    for (const match of matches) {

      const text = cleanText(match[2]);

      if (!text) continue;

      const chapterMatch = text.match(
        /^Глава\s+(\d+(?:\.\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?)\s*\.\s*(.+)$/i
      );

      if (chapterMatch) {

        const chapterNumber = Number(
          normalizeNumber(chapterMatch[1])
        );

        if (!started && chapterNumber !== 1) {
          continue;
        }

        saveCurrent();

        started = true;
        chapter = chapterNumber;
        chapterTitle = chapterMatch[2];

        continue;
      }

      if (!started) continue;

      if (
        /^(ПРИЛОЖЕНИЕ\s*№?\s*1\b|Дорожные знаки$)/i
          .test(text) &&
        currentRule?.number === "186"
      ) {
        saveCurrent();
        break;
      }

      if (
        /^(См\.\s*предыдущую редакцию|Комментарий LexUZ|См\. также)/i
          .test(text)
      ) {
        continue;
      }

      const ruleMatch = text.match(
        /^(\d+(?:\.\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?)\.\s*(.+)$/
      );

      if (ruleMatch) {

        saveCurrent();

        currentRule = {
          number: normalizeNumber(ruleMatch[1]),
          parts: [text]
        };

      } else if (currentRule) {

        currentRule.parts.push(text);

      }

    }

    saveCurrent();

    const base = dbUrl.replace(/\/$/, "");

    const existingResponse = await fetch(
      base +
      "/rest/v1/traffic_rules?select=rule_number,chapter_number,title_uz,content_uz,title_cyr,content_cyr,active&limit=1000",
      {
        headers: {
          apikey: dbKey
        }
      }
    );

    if (!existingResponse.ok) {
      throw new Error(
        await existingResponse.text()
      );
    }

    const existing = await existingResponse.json();

    const numbers = rows.map(
      row => row.rule_number
    );

    const chapters = [...new Set(
      rows.map(row => row.chapter_number)
    )];

    const duplicates = numbers.filter(
      (n, i) => numbers.indexOf(n) !== i
    );

    const missing = existing
      .map(r => r.rule_number)
      .filter(n => !numbers.includes(n));

    const unexpected = numbers.filter(
      n => !existing.some(
        r => r.rule_number === n
      )
    );

    const chapterMismatch = rows.filter(row => {
      const old = existing.find(
        r => r.rule_number === row.rule_number
      );

      return old &&
        Number(old.chapter_number) !==
        Number(row.chapter_number);
    }).map(r => r.rule_number);

    if (
      existing.length !== 191 ||
      rows.length !== 191 ||
      chapters.length !== 30 ||
      duplicates.length ||
      missing.length ||
      unexpected.length ||
      chapterMismatch.length
    ) {
      return res.status(422).json({
        success: false,
        error: "Ruscha bandlar mos kelmadi",
        total_rules: rows.length,
        total_chapters: chapters.length,
        duplicates,
        missing,
        unexpected,
        chapterMismatch,
        first_rules: rows.slice(0, 3),
        last_rules: rows.slice(-3)
      });
    }

    const merged = existing.map(old => {

      const russian = rows.find(
        r => r.rule_number === old.rule_number
      );

      return {
        ...old,
        title_ru: russian.title_ru,
        content_ru: russian.content_ru
      };

    });

    const saved = await fetch(
      base +
      "/rest/v1/traffic_rules?on_conflict=rule_number",
      {
        method: "POST",
        headers: {
          apikey: dbKey,
          "Content-Type": "application/json",
          Prefer:
            "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify(merged),
        signal: AbortSignal.timeout(20000)
      }
    );

    if (!saved.ok) {
      throw new Error(await saved.text());
    }

    return res.status(200).json({
      success: true,
      imported_rules: rows.length,
      total_chapters: chapters.length,
      language: "ru",
      missing,
      duplicates,
      chapterMismatch,
      source,
      message: "191 ta ruscha qoida saqlandi"
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      error: error.message
    });

  }

};
