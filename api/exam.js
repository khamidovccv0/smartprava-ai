const crypto = require("crypto");

module.exports = async function (req, res) {

  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "POST required"
    });
  }

  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const publishable = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !secret || !publishable) {
    return res.status(503).json({
      success: false,
      error: "Server sozlamalari topilmadi"
    });
  }

  const base = url.replace(/\/+$/, "");

  const token = String(
    req.headers.authorization || ""
  ).replace(/^Bearer\s+/i, "");

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Avval tizimga kiring"
    });
  }

  async function db(path, method = "GET", body) {

    const response = await fetch(
      base + "/rest/v1/" + path,
      {
        method,
        headers: {
          apikey: secret,
          "Content-Type": "application/json",
          Prefer: "return=representation"
        },
        ...(body !== undefined
          ? { body: JSON.stringify(body) }
          : {})
      }
    );

    const data = await response.json();

    if (!response.ok) {
      const error = new Error("Database error");
      error.code = data.code;
      throw error;
    }

    return data;
  }

  function publicQuestion(item) {

    if (!item) return null;

    return {
      id: item.id,
      q: item.q,
      a: item.a,
      pic: item.pic
    };
  }

  function output(session) {

    const playing = session.status === "playing";

    return {
      success: true,
      exam_id: session.id,
      status: session.status,
      total: 20,
      current: session.current_index,
      correct: session.correct_count,
      wrong: session.wrong_count,
      expires_at: session.expires_at,
      server_time: new Date().toISOString(),

      remaining_seconds: playing
        ? Math.max(
            0,
            Math.ceil(
              (
                new Date(session.expires_at).getTime()
                - Date.now()
              ) / 1000
            )
          )
        : 0,

      question: playing
        ? publicQuestion(
            session.questions[session.current_index]
          )
        : null,

      last_answer:
        session.answers?.[
          session.answers.length - 1
        ] || null
    };
  }

  try {

    // FOYDALANUVCHINI TEKSHIRISH

    const authResponse = await fetch(
      base + "/auth/v1/user",
      {
        headers: {
          apikey: publishable,
          Authorization: "Bearer " + token
        }
      }
    );

    if (!authResponse.ok) {
      return res.status(401).json({
        success: false,
        error: "Sessiya tugagan. Qayta kiring"
      });
    }

    const user = await authResponse.json();

    const body = req.body || {};
    const action = String(body.action || "");
    const userId = user.id;

    async function getSession(id) {

      const rows = await db(
        "exam_sessions?id=eq." +
        encodeURIComponent(id) +
        "&user_id=eq." +
        encodeURIComponent(userId) +
        "&limit=1"
      );

      return rows[0] || null;
    }

    async function saveResult(session) {

      if (
        session.status === "playing" ||
        session.status === "cancelled" ||
        session.result_id
      ) {
        return session;
      }

      const duration = Math.max(
        0,
        Math.min(
          1500,
          Math.floor(
            (
              new Date(session.finished_at).getTime()
              - new Date(session.started_at).getTime()
            ) / 1000
          )
        )
      );

      // Imtihon ID natija ID sifatida ishlatiladi.
      // Takroriy natija yaratilishining oldini oladi.

      try {

        await db("test_results", "POST", {
          id: session.id,
          user_id: userId,
          mode: "exam",
          total_questions: 20,
          correct_count: session.correct_count,
          wrong_count: session.wrong_count,
          duration_seconds: duration,
          passed: session.status === "passed"
        });

      } catch (error) {

        if (error.code !== "23505") {
          throw error;
        }
      }

      const updated = await db(
        "exam_sessions?id=eq." + session.id,
        "PATCH",
        {
          result_id: session.id
        }
      );

      return updated[0] || session;
    }

    async function expire(session) {

      if (
        session.status !== "playing" ||
        Date.now() <
          new Date(session.expires_at).getTime()
      ) {
        return session;
      }

      const rows = await db(
        "exam_sessions?id=eq." + session.id +
        "&status=eq.playing",
        "PATCH",
        {
          status: "timeout",
          finished_at: session.expires_at
        }
      );

      return rows[0] ||
        await getSession(session.id);
    }

    // YANGI IMTIHON BOSHLASH

    if (action === "start") {

      const language = String(
        body.lang || "uz"
      );

      if (!["uz", "cyr", "ru"].includes(language)) {
        return res.status(400).json({
          success: false,
          error: "Til noto'g'ri"
        });
      }

      const active = await db(
        "exam_sessions?user_id=eq." +
        userId +
        "&status=eq.playing&limit=1"
      );

      if (active.length) {

        let session = await expire(active[0]);

        if (session.status === "playing") {
          return res.json(output(session));
        }

        await saveResult(session);
      }

      const params = new URLSearchParams({

        select: [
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
        ].join(","),

        active: "eq.true",

        order:
          "ticket_number.asc,question_number.asc,external_id.asc",

        limit: "500"
      });

      const all = [];

      for (let offset = 0; ; offset += 500) {

        params.set("offset", String(offset));

        const rows = await db(
          "questions?" + params
        );

        all.push(...rows);

        if (rows.length < 500) break;
      }

      let questions = all.map(item => {

        const translated =
          item["question_" + language];

        const options =
          item["options_" + language];

        const valid =
          translated &&
          Array.isArray(options) &&
          options.length ===
            item.options_uz?.length;

        return {
          id: item.external_id,

          q: valid
            ? translated
            : item.question_uz,

          a: valid
            ? options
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

      // Tasodifiy savollar

      for (
        let i = questions.length - 1;
        i > 0;
        i--
      ) {

        const j = crypto.randomInt(i + 1);

        [questions[i], questions[j]] =
          [questions[j], questions[i]];
      }

      questions = questions.slice(0, 20);

      if (questions.length !== 20) {
        throw new Error("Savollar yetarli emas");
      }

      // Javob variantlarini ham aralashtiramiz

      questions = questions.map(q => {

        const options = q.a.map((text, index) => ({
          text,
          correct: index === q.c
        }));

        for (
          let i = options.length - 1;
          i > 0;
          i--
        ) {

          const j = crypto.randomInt(i + 1);

          [options[i], options[j]] =
            [options[j], options[i]];
        }

        return {
          ...q,
          a: options.map(o => o.text),
          c: options.findIndex(o => o.correct)
        };
      });

      const now = Date.now();

      let rows;

      try {

        rows = await db(
          "exam_sessions",
          "POST",
          {
            user_id: userId,
            language,
            questions,
            answers: [],
            current_index: 0,
            correct_count: 0,
            wrong_count: 0,
            status: "playing",

            started_at:
              new Date(now).toISOString(),

            expires_at:
              new Date(
                now + 25 * 60 * 1000
              ).toISOString()
          }
        );

      } catch (error) {

        if (error.code !== "23505") {
          throw error;
        }

        rows = await db(
          "exam_sessions?user_id=eq." +
          userId +
          "&status=eq.playing&limit=1"
        );
      }

      if (!rows.length) {
        throw new Error("Imtihon yaratilmadi");
      }

      return res.json(output(rows[0]));
    }

    // MAVJUD IMTIHONNI TOPISH

    const examId = String(body.exam_id || "");

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        .test(examId)
    ) {
      return res.status(400).json({
        success: false,
        error: "Imtihon ID noto'g'ri"
      });
    }

    let session = await getSession(examId);

    if (!session) {
      return res.status(404).json({
        success: false,
        error: "Imtihon topilmadi"
      });
    }

    session = await expire(session);

    // IMTIHON HOLATI

    if (action === "status") {

      session = await saveResult(session);

      return res.json(output(session));
    }

    // YAKUNLANGAN IMTIHON

    if (session.status !== "playing") {

      session = await saveResult(session);

      return res.json(output(session));
    }

    // IMTIHONNI TARK ETISH

    if (action === "cancel") {

      const rows = await db(
        "exam_sessions?id=eq." +
        examId +
        "&status=eq.playing",
        "PATCH",
        {
          status: "cancelled",
          finished_at: new Date().toISOString()
        }
      );

      session = rows[0] ||
        await getSession(examId);

      return res.json(output(session));
    }

    // JAVOBNI TEKSHIRISH

    if (action === "answer") {

      const position = body.position;
      const choice = body.choice;

      if (
        !Number.isInteger(position) ||
        position !== session.current_index
      ) {
        return res.status(409).json({
          ...output(session),
          error: "Savol holati o'zgargan"
        });
      }

      const question =
        session.questions[position];

      if (
        !Number.isInteger(choice) ||
        choice < 0 ||
        choice >= question.a.length
      ) {
        return res.status(400).json({
          success: false,
          error: "Javob noto'g'ri"
        });
      }

      const isCorrect =
        choice === question.c;

      const correct =
        session.correct_count +
        (isCorrect ? 1 : 0);

      const wrong =
        session.wrong_count +
        (isCorrect ? 0 : 1);

      const nextIndex =
        session.current_index + 1;

      let status = "playing";

      // UCHINCHI XATODA DARHOL YIQILADI

      if (wrong >= 3) {

        status = "failed";

      } else if (nextIndex >= 20) {

        status = correct >= 18
          ? "passed"
          : "failed";
      }

      const answer = {
        position,
        question_id: question.id,
        selected_index: choice,
        correct_index: question.c,
        is_correct: isCorrect
      };

      const now = new Date().toISOString();

      const rows = await db(
        "exam_sessions?id=eq." +
        examId +
        "&status=eq.playing" +
        "&current_index=eq." + position +
        "&expires_at=gt." +
        encodeURIComponent(now),

        "PATCH",

        {
          answers: [
            ...session.answers,
            answer
          ],

          current_index: nextIndex,

          correct_count: correct,

          wrong_count: wrong,

          status,

          finished_at:
            status === "playing"
              ? null
              : now
        }
      );

      if (!rows.length) {

        session = await getSession(examId);
        session = await expire(session);
        session = await saveResult(session);

        return res.status(409).json(
          output(session)
        );
      }

      session = rows[0];

      session = await saveResult(session);

      return res.json({
        ...output(session),
        answer
      });
    }

    return res.status(400).json({
      success: false,
      error: "Buyruq noto'g'ri"
    });

  } catch (error) {

    console.error(
      "Exam error:",
      error.code || error.message
    );

    return res.status(500).json({
      success: false,
      error: "Imtihon serverida xatolik"
    });
  }
};
