const crypto = require("crypto");

function cleanText(html) {
  return html
    .replace(/<sup[^>]*>(\d+)<\/sup>/gi, ".$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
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
      "https://lex.uz/docs/-5953883";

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
        title_uz: chapterTitle,
        content_uz: currentRule.parts.join("\n\n"),
        active: true
      });

      currentRule = null;
    }

    const matches = html.matchAll(
      /<div\b[^>]*\bname\s*=\s*["'](-\d+)["'][^>]*>([\s\S]*?)<\/div>/gi
    );

    for (const match of matches) {

      const text = cleanText(match[2]);

      if (!text) continue;

      const chapterMatch = text.match(
        /^(\d+(?:[.⁰¹²³⁴⁵⁶⁷⁸⁹]\d*)*)\s*[-–—]\s*bob\.\s*(.+)$/i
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
        /Yo.{0,3}l harakati qoidalariga\s+\d+\s*[-–—]?\s*ilova/i
          .test(text)
      ) {
        saveCurrent();
        break;
      }

      if (
        /^(Oldingi tahrirga qarang|LexUZ sharhi|Qarang:)/i
          .test(text)
      ) {
        continue;
      }

      const ruleMatch = text.match(
        /^(\d+(?:\.\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?)\.\s+(.+)$/
      );

      const special117 =
        chapter === 18 &&
        currentRule?.number === "116" &&
        /^117\.\S/.test(text);

      if (ruleMatch || special117) {

        saveCurrent();

        currentRule = {
          number: special117
            ? "117"
            : normalizeNumber(ruleMatch[1]),

          parts: [
            special117
              ? text.replace(/^117\.\s*/, "117. ")
              : text
          ]
        };

      } else if (currentRule) {

        currentRule.parts.push(text);

      }

    }

    saveCurrent();

    const numbers = rows.map(
      row => row.rule_number
    );

    const chapters = [...new Set(
      rows.map(row => row.chapter_number)
    )];

    const duplicates = numbers.filter(
      (n, i) => numbers.indexOf(n) !== i
    );

    const expectedNumbers = Array.from(
      {length: 186},
      (_, i) => String(i + 1)
    ).concat([
      "12.1",
      "12.2",
      "12.3",
      "115.1",
      "115.2"
    ]);

    const missing = expectedNumbers.filter(
      n => !numbers.includes(n)
    );

    const unexpected = numbers.filter(
      n => !expectedNumbers.includes(n)
    );

    if (
      rows.length !== 191 ||
      chapters.length !== 30 ||
      duplicates.length ||
      missing.length ||
      unexpected.length
    ) {

      return res.status(422).json({
        success: false,
        error: "Bandlar tekshiruvdan o'tmadi",
        total_rules: rows.length,
        total_chapters: chapters.length,
        duplicates,
        missing,
        unexpected
      });

    }

    const saved = await fetch(
      dbUrl.replace(/\/$/, "") +
      "/rest/v1/traffic_rules?on_conflict=rule_number",
      {
        method: "POST",
        headers: {
          "apikey": dbKey,
          "Content-Type": "application/json",
          "Prefer":
            "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify(rows),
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
      language: "uz",
      missing,
      duplicates,
      rule_117: rows.find(
        r => r.rule_number === "117"
      ),
      source,
      message:
        "191 ta qoida Supabase bazasiga saqlandi"
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      error: error.message
    });

  }

};
