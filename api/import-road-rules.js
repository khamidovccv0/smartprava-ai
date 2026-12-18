const crypto = require("crypto");

module.exports = async function(req, res) {

  res.setHeader("Cache-Control", "no-store");

  if(req.method !== "POST"){
    return res.status(405).json({
      success:false,
      error:"POST required"
    });
  }

  const key = process.env.IMPORT_ADMIN_KEY;

  if(!key){
    return res.status(503).json({
      success:false,
      error:"Admin key missing"
    });
  }

  const a = Buffer.from(
    String(req.headers["x-admin-key"] || "")
  );

  const b = Buffer.from(key);

  if(
    a.length !== b.length ||
    !crypto.timingSafeEqual(a,b)
  ){
    return res.status(403).json({
      success:false,
      error:"Ruxsat yo'q"
    });
  }

  try{

    const source =
      "https://lex.uz/docs/-5953883";

    const response = await fetch(source,{
      signal:AbortSignal.timeout(20000)
    });

    if(!response.ok){
      throw new Error(
        "Lex.uz HTTP "+response.status
      );
    }

    const html = await response.text();

    const classes = {};

    for(const match of html.matchAll(
      /class\s*=\s*["']([^"']+)["']/gi
    )){
      for(const name of match[1].split(/\s+/)){
        classes[name]=(classes[name]||0)+1;
      }
    }

    const samples = [];

    for(const match of html.matchAll(
      /<div\b[^>]*>[^<>]{10,1500}<\/div>/gi
    )){

      if(
        /Umumiy qoidalar|Ushbu Yo|Haydovchilarning|Harakatlanish tezligi/i
        .test(match[0])
      ){
        samples.push(match[0]);
      }

      if(samples.length>=20)break;
    }

    const languages = [
      ...html.matchAll(
        /<a\b[^>]*>[^<]*(?:Рус|Ўзб|O. zb|O.zb)[^<]*<\/a>/gi
      )
    ].map(x=>x[0]).slice(0,20);

    return res.status(200).json({
      success:true,
      html_length:html.length,
      classes,
      samples,
      languages
    });

  }catch(error){

    return res.status(500).json({
      success:false,
      error:error.message
    });

  }

};
