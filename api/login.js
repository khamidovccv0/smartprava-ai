module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return res.status(500).json({
      success: false,
      error: "Server sozlamalarida xatolik"
    });
  }

  try {
    const body = req.body || {};

    let phone = String(body.phone || "")
      .replace(/\D/g, "");

    const password = String(body.password || "");

    if (phone.length === 9) {
      phone = "998" + phone;
    }

    if (!/^998\d{9}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        error: "Telefon raqamini to'g'ri kiriting"
      });
    }

    if (!password || password.length > 72) {
      return res.status(400).json({
        success: false,
        error: "Parolni to'g'ri kiriting"
      });
    }

    const email = phone + "@smartprava.invalid";

    const response = await fetch(
      url.replace(/\/+$/, "") +
      "/auth/v1/token?grant_type=password",
      {
        method: "POST",
        headers: {
          "apikey": key,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: email,
          password: password
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {

      if (response.status === 429) {
        return res.status(429).json({
          success: false,
          error: "Urinishlar ko'payib ketdi. Keyinroq urinib ko'ring"
        });
      }

      return res.status(401).json({
        success: false,
        error: "Telefon raqami yoki parol noto'g'ri"
      });
    }

    return res.status(200).json({
      success: true,
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in,
      user: {
        id: data.user.id,
        first_name:
          data.user.user_metadata?.first_name || "",
        last_name:
          data.user.user_metadata?.last_name || ""
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Server bilan bog'lanishda xatolik"
    });
  }
};
