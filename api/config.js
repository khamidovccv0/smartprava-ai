module.exports = async function (req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;

  res.setHeader("Cache-Control", "no-store");

  if (!url || !key) {
    return res.status(500).json({
      success: false,
      error: "Supabase configuration missing"
    });
  }

  return res.status(200).json({
    success: true,
    supabaseUrl: url,
    supabaseKey: key
  });
};
