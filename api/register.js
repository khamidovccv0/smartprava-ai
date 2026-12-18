module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    return res.status(500).json({
      success: false,
      error: "Server sozlamalari topilmadi"
    });
  }

  try {
    const body = req.body || {};

    const firstName = String(
      body.first_name || ""
    ).trim();

    const lastName = String(
      body.last_name || ""
    ).trim();

    let phone = String(body.phone || "")
      .replace(/\D/g, "");

    const password = String(
      body.password || ""
    );

    if (phone.length === 9) {
      phone = "998" + phone;
    }

    if (!/^998\d{9}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        error: "Telefon raqamini to'g'ri kiriting"
      });
    }

    if (
      firstName.length < 2 ||
      lastName.length < 2 ||
      firstName.length > 50 ||
      lastName.length > 50
    ) {
      return res.status(400).json({
        success: false,
        error: "Ism va familiyani to'g'ri kiriting"
      });
    }

    if (
      password.length < 8 ||
      password.length > 72
    ) {
      return res.status(400).json({
        success: false,
        error: "Parol 8–72 belgidan iborat bo'lsin"
      });
    }

    // Telefon raqamidan ichki login yaratish
    const internalEmail =
      phone + "@smartprava.invalid";

    const response = await fetch(
      url.replace(/\/+$/, "") +
      "/auth/v1/admin/users",
      {
        method: "POST",
        headers: {
          "apikey": key,
          "Authorization": "Bearer " + key,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: internalEmail,
          password: password,
          email_confirm: true,
          user_metadata: {
            first_name: firstName,
            last_name: lastName,
            full_name:
              firstName + " " + lastName
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      if (
        data.code === "email_exists" ||
        data.code === "user_already_exists"
      ) {
        return res.status(409).json({
          success: false,
          error: "Bu telefon raqami band"
        });
      }

      return res.status(400).json({
        success: false,
        error: "Ro'yxatdan o'tib bo'lmadi"
      });
    }

    return res.status(201).json({
      success: true,
      message: "Ro'yxatdan muvaffaqiyatli o'tdingiz"
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Serverda xatolik yuz berdi"
    });
  }
};
