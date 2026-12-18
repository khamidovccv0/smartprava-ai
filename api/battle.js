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
  ).replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Avval tizimga kiring"
    });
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
        error: "Qayta tizimga kiring"
      });
    }

    const user = await authResponse.json();

    const body = req.body || {};
    const action = String(body.action || "");
    const language = String(body.lang || "uz");

    if (!["uz", "cyr", "ru"].includes(language)) {
      return res.status(400).json({
        success: false,
        error: "Til noto'g'ri"
      });
    }

    // SUPABASE FUNKSIYALARINI ISHLATISH

    async function rpc(name, params) {

      const response = await fetch(
        base + "/rest/v1/rpc/" + name,
        {
          method: "POST",
          headers: {
            apikey: secret,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(params)
        }
      );

      const data = await response.json();

      if (!response.ok) {

        console.error(
          "Battle RPC:",
          name,
          data.code,
          data.message
        );

        throw new Error("Battle database error");
      }

      return data;
    }

    function validId(id) {

      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        .test(String(id || ""));

    }

    // RAQIB QIDIRISH

    if (action === "join") {

      const data = await rpc(
        "battle_join_v3",
        {
          p_user_id: user.id,
          p_language: language
        }
      );

      return res.json(data);
    }

    // QIDIRUV HOLATINI TEKSHIRISH

    if (action === "search") {

      const data = await rpc(
        "battle_search_v3",
        {
          p_user_id: user.id
        }
      );

      return res.json(data);
    }

    // QIDIRUVNI BEKOR QILISH

    if (action === "cancel_search") {

      const data = await rpc(
        "battle_cancel_search_v3",
        {
          p_user_id: user.id
        }
      );

      return res.json(data);
    }

    // BATTLE ID

    const battleId = String(
      body.battle_id || ""
    );

    if (!validId(battleId)) {
      return res.status(400).json({
        success: false,
        error: "Battle ID noto'g'ri"
      });
    }

    // BATTLE HOLATI

    if (action === "status") {

      const data = await rpc(
        "battle_status_v3",
        {
          p_user_id: user.id,
          p_battle_id: battleId
        }
      );

      return res.json(data);
    }

    // JAVOB BERISH

    if (action === "answer") {

      const position = body.position;
      const choice = body.choice;

      if (
        !Number.isInteger(position) ||
        position < 1 ||
        position > 10
      ) {
        return res.status(400).json({
          success: false,
          error: "Savol raqami noto'g'ri"
        });
      }

      if (
        !Number.isInteger(choice) ||
        choice < 0 ||
        choice > 19
      ) {
        return res.status(400).json({
          success: false,
          error: "Javob noto'g'ri"
        });
      }

      const data = await rpc(
        "battle_answer_v3",
        {
          p_user_id: user.id,
          p_battle_id: battleId,
          p_position: position,
          p_choice: choice
        }
      );

      return res.json(data);
    }

    // SAVOL VAQTI TUGAGANDA

    if (action === "timeout") {

      const data = await rpc(
        "battle_timeout_v3",
        {
          p_user_id: user.id,
          p_battle_id: battleId
        }
      );

      return res.json(data);
    }

    // BATTLE TARK ETILGANDA

    if (action === "quit") {

      const data = await rpc(
        "battle_quit_v3",
        {
          p_user_id: user.id,
          p_battle_id: battleId
        }
      );

      return res.json(data);
    }

    return res.status(400).json({
      success: false,
      error: "Buyruq topilmadi"
    });

  } catch (error) {

    console.error(
      "Battle error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      error: "Battle serverida xatolik"
    });

  }
};
