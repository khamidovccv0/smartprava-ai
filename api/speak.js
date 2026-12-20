const VOICE_ID = "XAezqB2SuTKEhjCMe7Oy";
const BUCKET = "instructor-audio";

const phrases = {
  correct: "[excited] Ana endi gap boshqa! Barakalla, sendan zo‘r haydovchi chiqadi!",
  wrong: "[angry] Hoy, savolni yaxshilab o‘qi! Yana xato qilding-ku!"
};

let modelId = null;

const cache = new Map();
const pending = new Map();

function storageHeaders(key) {
  return {
    apikey: key,
    ...(key.startsWith("sb_secret_")
      ? {}
      : { Authorization: `Bearer ${key}` })
  };
}

async function checkPremium(req, base, key) {

  const auth = req.headers.authorization || "";

  if (!auth.startsWith("Bearer ")) {
    return false;
  }

  const userResponse = await fetch(
    `${base}/auth/v1/user`,
    {
      headers: {
        apikey: key,
        Authorization: auth
      }
    }
  );

  if (
    userResponse.status === 401 ||
    userResponse.status === 403
  ) {
    return false;
  }

  if (!userResponse.ok) {
    throw new Error(
      "Auth error: " + userResponse.status
    );
  }

  const user = await userResponse.json();

  if (!user.id) return false;

  const now = new Date().toISOString();

  const params = new URLSearchParams({
    select: "id",
    user_id: "eq." + user.id,
    plan: "eq.premium",
    status: "eq.active",
    starts_at: "lte." + now,
    expires_at: "gt." + now,
    limit: "1"
  });

  const response = await fetch(
    `${base}/rest/v1/subscriptions?${params}`,
    {
      headers: storageHeaders(key)
    }
  );

  if (!response.ok) {
    throw new Error(
      "Premium check error: " + response.status
    );
  }

  const data = await response.json();

  return Array.isArray(data) && data.length > 0;
}

async function getModel(key) {

  if (modelId) return modelId;

  const response = await fetch(
    "https://api.elevenlabs.io/v1/models",
    {
      headers: {
        "xi-api-key": key
      }
    }
  );

  if (!response.ok) {

    console.error(
      "ElevenLabs models:",
      response.status,
      await response.text()
    );

    throw new Error(
      "ElevenLabs model error: " + response.status
    );
  }

  const models = await response.json();

  const model = models.find(m =>
    m.name?.trim().toLowerCase() === "eleven v4" &&
    m.can_do_text_to_speech !== false
  );

  if (!model) {
    throw new Error("Eleven v4 modeli topilmadi");
  }

  modelId = model.model_id;

  console.log("Voice model:", modelId);

  return modelId;
}

async function getSavedAudio(base, key, filename) {

  const response = await fetch(
    `${base}/storage/v1/object/authenticated/${BUCKET}/${filename}`,
    {
      headers: storageHeaders(key)
    }
  );

  if (response.ok) {

    console.log("Saved audio found:", filename);

    return Buffer.from(
      await response.arrayBuffer()
    );
  }

  const body = await response.text();

  let details = {};

  try {
    details = JSON.parse(body);
  } catch {}

  const message = String(
    details.message || details.error || ""
  ).toLowerCase();

  const missing =
    response.status === 404 ||
    (
      response.status === 400 &&
      (
        String(details.statusCode) === "404" ||
        details.code === "NoSuchKey" ||
        message.includes("object not found") ||
        message.includes("no such key")
      )
    );

  if (missing) {

    console.log("Audio not created yet:", filename);

    return null;
  }

  console.error(
    "Storage read:",
    response.status,
    body
  );

  throw new Error(
    "Storage read error: " + response.status
  );
}

async function saveAudio(base, key, filename, audio) {

  const response = await fetch(
    `${base}/storage/v1/object/${BUCKET}/${filename}`,
    {
      method: "POST",

      headers: {
        ...storageHeaders(key),
        "Content-Type": "audio/mpeg",
        "x-upsert": "true"
      },

      body: audio
    }
  );

  if (!response.ok) {

    console.error(
      "Storage save:",
      response.status,
      await response.text()
    );

    throw new Error(
      "Storage save error: " + response.status
    );
  }

  console.log("Audio saved:", filename);
}

async function generate(type, key) {

  const model = await getModel(key);

  console.log("Generating voice:", type);
  console.log("Selected model:", model);

  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`,
    {
      method: "POST",

      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg"
      },

      body: JSON.stringify({
        text: phrases[type],
        model_id: model
      })
    }
  );

  if (!response.ok) {

    const raw = await response.text();

    let body = {};

    try {
      body = JSON.parse(raw);
    } catch {}

    const detail = body.detail;

    const message =
      typeof detail === "string"
        ? detail
        : detail?.message ||
          body.message ||
          "Unknown error";

    console.error(
      "ElevenLabs generation:",
      response.status,
      raw
    );

    throw new Error(
      "ElevenLabs " +
      response.status +
      ": " +
      message
    );
  }

  const audio = Buffer.from(
    await response.arrayBuffer()
  );

  if (!audio.length) {
    throw new Error("Audio empty");
  }

  console.log("Audio generated:", audio.length);

  return audio;
}

async function getAudio(type, base, dbKey) {

  if (cache.has(type)) {

    console.log("Memory cache:", type);

    return cache.get(type);
  }

  const filename =
    `${VOICE_ID}-${type}-v1.mp3`;

  let audio = await getSavedAudio(
    base,
    dbKey,
    filename
  );

  if (audio) {

    cache.set(type, audio);

    return audio;
  }

  const elevenKey =
    process.env.ELEVENLABS_API_KEY;

  if (!elevenKey) {
    throw new Error(
      "ELEVENLABS_API_KEY missing"
    );
  }

  audio = await generate(
    type,
    elevenKey
  );

  await saveAudio(
    base,
    dbKey,
    filename,
    audio
  );

  cache.set(type, audio);

  return audio;
}

module.exports = async function(req, res) {

  if (req.method === "GET") {

    return res.status(200).send(
      "SmartPrava Instructor Voice V5 is running"
    );
  }

  if (req.method !== "POST") {

    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const url = process.env.SUPABASE_URL;

  const dbKey =
    process.env.SUPABASE_SECRET_KEY;

  if (!url || !dbKey) {

    return res.status(503).json({
      error: "Supabase configuration required"
    });
  }

  const base = url.replace(/\/+$/, "");

  let body = req.body;

  if (typeof body === "string") {

    try {
      body = JSON.parse(body);
    } catch {

      return res.status(400).json({
        error: "Invalid JSON"
      });
    }
  }

  const type = body?.type;

  if (
    typeof type !== "string" ||
    !Object.hasOwn(phrases, type)
  ) {

    return res.status(400).json({
      error: "Noto‘g‘ri ovoz turi"
    });
  }

  let premium = false;

  try {

    premium = await checkPremium(
      req,
      base,
      dbKey
    );

    if (!premium) {

      return res.status(403).json({
        error: "Premium obuna talab qilinadi"
      });
    }

    if (!pending.has(type)) {

      pending.set(
        type,
        getAudio(type, base, dbKey)
          .finally(() => {
            pending.delete(type);
          })
      );
    }

    const audio = await pending.get(type);

    res.setHeader(
      "Content-Type",
      "audio/mpeg"
    );

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    return res.status(200).send(audio);

  } catch (error) {

    console.error(
      "INSTRUCTOR ERROR:",
      error.message
    );

    const message = String(error.message || "");

    return res.status(502).json({
      error: premium && message.startsWith("ElevenLabs ")
        ? message.slice(0, 300)
        : "Ovoz olishda xatolik"
    });
  }
};
