const files = [
  "7050636.jpg", "7050641.jpg", "7050646.jpg",
  "7253447.jpg", "7050653.jpg", "7050656.jpg",
  "7050662.jpg", "7249303.jpg", "5958445",
  "5958448", "5958452", "7873440.jpg",
  "7249304.jpg", "7249305.jpg", "7249306.jpg",
  "5958458", "5985576", "5985590"
];

function crc32(buffer) {
  let crc = 0xffffffff;

  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^
        ((crc & 1) ? 0xedb88320 : 0);
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

module.exports = async function (req, res) {
  try {
    if (req.method !== "GET") {
      return res.status(405).end();
    }

    const entries = await Promise.all(
      files.map(async (file, i) => {
        const response = await fetch(
          "https://lex.uz/files/" + file,
          { signal: AbortSignal.timeout(20000) }
        );

        if (!response.ok) {
          throw new Error("Rasm yuklanmadi: " + file);
        }

        return {
          name: Buffer.from(
            String(i + 1).padStart(2, "0") + ".jpg"
          ),
          data: Buffer.from(await response.arrayBuffer())
        };
      })
    );

    const parts = [];
    const central = [];
    let offset = 0;

    for (const entry of entries) {
      const { name, data } = entry;
      const crc = crc32(data);

      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);

      parts.push(local, name, data);

      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt32LE(crc, 16);
      header.writeUInt32LE(data.length, 20);
      header.writeUInt32LE(data.length, 24);
      header.writeUInt16LE(name.length, 28);
      header.writeUInt32LE(offset, 42);

      central.push(header, name);

      offset += local.length + name.length + data.length;
    }

    const directory = Buffer.concat(central);

    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);

    const zip = Buffer.concat([
      ...parts, directory, end
    ]);

    res.setHeader("Content-Type", "application/zip");

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="road-signs.zip"'
    );

    return res.status(200).send(zip);

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};
