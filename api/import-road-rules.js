const crypto = require("crypto");

function cleanText(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&apos;/g, "'")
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

    const matches = html.matchAll(
      /<div\b[^>]*\bname\s*=\s*["'](-\d+)["'][^>]*>([\s\S]*?)<\/div>/gi
    );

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

    for (const match of matches) {

      const text = cleanText(
        match[2].replace(
          /<sup[^>]*>(\d+)<\/sup>/gi,
          ".$1"
        )
      );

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

    const chapters = [...new Set(
      rows.map(row => row.chapter_number)
    )];

    const numbers = rows.map(
      row => row.rule_number
    );

    const duplicates = numbers.filter(
      (n, i) => numbers.indexOf(n) !== i
    );

    const chapterSummary = chapters.map(n => {

      const items = rows.filter(
        row => row.chapter_number === n
      );

      return {
        chapter: n,
        title: items[0].title_uz,
        rules: items.length,
        first_rule: items[0].rule_number,
        last_rule:
          items[items.length - 1].rule_number
      };

    });

    const valid =
      rows.length >= 100 &&
      chapters.length >= 20 &&
      duplicates.length === 0 &&
      rows[0]?.rule_number === "1";

    return res.status(200).json({
      success: true,
      ready_for_import: valid,
      total_rules: rows.length,
      total_chapters: chapters.length,
      duplicates,
      all_rule_numbers: numbers,

missing_numbers: Array.from(
  {length:186},
  (_,i)=>String(i+1)
).filter(n=>!numbers.includes(n)),

chapter_18_rules: rows.filter(
  row=>row.chapter_number===18
),
      chapters: chapterSummary,
      first_rules: rows.slice(0, 3),
      last_rules: rows.slice(-3),
      message:
        "Qoidalar ajratildi. Bazaga hali yozilmadi."
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      error: error.message
    });

  }

};

const originalImport = module.exports;

module.exports = async function(req, res) {

  const originalJson = res.json.bind(res);

  res.json = async function(data) {

    if (!data.success || !data.ready_for_import) {
      return originalJson(data);
    }

    return originalJson(data);

  };

  return originalImport(req, res);

};
