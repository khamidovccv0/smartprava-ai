const VOICE_ID = "XAezqB2SuTKEhjCMe7Oy";

const phrases = {
  correct: "[excited] Ana endi gap boshqa! Barakalla, sendan zo‘r haydovchi chiqadi!",
  wrong: "[angry] Hoy, savolni yaxshilab o‘qi! Yana xato qilding-ku!"
};

let modelId = null;

const cache = new Map();
const pending = new Map();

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

    const detail = await response.text();

    throw new Error(
      "Model list: " + response.status + " — " + detail
    );

  }

  const models = await response.json();

  const model = models.find(m =>
    m.name?.trim().toLowerCase() === "eleven v4" &&
    m.can_do_text_to_speech !== false
  );

  if (!model) {
    throw new Error(
      "Eleven v4 modeli topilmadi"
    );
  }

  modelId = model.model_id;

  return modelId;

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

    const detail = await response.text();

    console.error(
      "ElevenLabs error:",
      response.status,
      detail
    );

    throw new Error(
      "ElevenLabs: " +
      response.status +
      " — " +
      detail
    );

  }

  const audio = Buffer.from(
    await response.arrayBuffer()
  );

  cache.set(type, audio);

  return audio;

}

module.exports = async function(req, res) {

  if (req.method === "GET") {

    return res.status(200).send(
      "SmartPrava Roger Voice API V2 is running"
    );

  }

  if (req.method !== "POST") {

    return res.status(405).json({
      error: "Method not allowed"
    });

  }

  const key = process.env.ELEVENLABS_API_KEY;

  if (!key) {

    return res.status(503).json({
      error: "API key topilmadi"
    });

  }

  const type = req.body?.type;

  if (!Object.hasOwn(phrases, type)) {

    return res.status(400).json({
      error: "Noto‘g‘ri ovoz turi"
    });

  }

  try {

    let audio = cache.get(type);

    if (!audio) {

      if (!pending.has(type)) {

        pending.set(
          type,
          generate(type, key).finally(() => {
            pending.delete(type);
          })
        );

      }

      audio = await pending.get(type);

    }

    res.setHeader(
      "Content-Type",
      "audio/mpeg"
    );

    res.setHeader(
      "Cache-Control",
      "no-store"
    );

    return res.status(200).send(audio);

  } catch (error) {

    console.error(error);

    return res.status(502).json({
      error: error.message
    });

  }

};
