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

  return modelId;
}

async function getSavedAudio(base, key, filename) {

  const response = await fetch(
    `${base}/storage/v1/object/authenticated/${BUCKET}/${filename}`,
    {
      headers: storageHeaders(key)
    }
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(
      "Storage read error: " + response.status
    );
  }

  return Buffer.from(
    await response.arrayBuffer()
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
    throw new Error(
      "Storage save error: " + response.status
    );
  }
}

async function generate(type, key) {

  const model = await getModel(key);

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

    console.error(await response.text());

    throw new Error(
      "ElevenLabs error: " + response.status
    );
  }

  return Buffer.from(
    await response.arrayBuffer()
  );
}

async function getAudio(type, base, dbKey) {

  if (cache.has(type)) {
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
    throw new Error("ElevenLabs API key topilmadi");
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
      "SmartPrava Instructor Voice V3 is running"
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

  const type = req.body?.type;

  if (
    typeof type !== "string" ||
    !Object.hasOwn(phrases, type)
  ) {

    return res.status(400).json({
      error: "Noto‘g‘ri ovoz turi"
    });
  }

  try {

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
      "private, max-age=86400"
    );

    return res.status(200).send(audio);

  } catch (error) {

    console.error(error);

    return res.status(502).json({
      error: "Ovoz olishda xatolik"
    });
  }
};
