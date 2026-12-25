const fs = require('fs');
const path = require('path');

/**
 * Generate a Windows-compatible 256x256 PNG-wrapped ICO file from a source PNG
 */
function createIcoFromPng(pngPath, icoPath) {
  if (!fs.existsSync(pngPath)) {
    console.error(`Source PNG not found at: ${pngPath}`);
    process.exit(1);
  }

  const pngBuffer = fs.readFileSync(pngPath);

  // 1. ICONDIR Header (6 bytes)
  const icoHeader = Buffer.alloc(6);
  icoHeader.writeUInt16LE(0, 0); // Reserved: must always be 0
  icoHeader.writeUInt16LE(1, 2); // Image type: 1 for icon (.ICO)
  icoHeader.writeUInt16LE(1, 4); // Number of images in file: 1

  // 2. ICONDIRENTRY (16 bytes per image)
  const icoEntry = Buffer.alloc(16);
  icoEntry.writeUInt8(0, 0); // Width: 0 indicates 256 pixels
  icoEntry.writeUInt8(0, 1); // Height: 0 indicates 256 pixels
  icoEntry.writeUInt8(0, 2); // Color count: 0 if >= 8bpp
  icoEntry.writeUInt8(0, 3); // Reserved: must be 0
  icoEntry.writeUInt16LE(1, 4); // Color planes: 1
  icoEntry.writeUInt16LE(32, 6); // Bits per pixel: 32 (RGBA)
  icoEntry.writeUInt32LE(pngBuffer.length, 8); // Size of image data in bytes
  icoEntry.writeUInt32LE(22, 12); // Offset to image data (6 header + 16 entry = 22)

  // 3. Combine header, entry, and raw PNG data
  const finalIcoBuffer = Buffer.concat([icoHeader, icoEntry, pngBuffer]);

  const outDir = path.dirname(icoPath);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  fs.writeFileSync(icoPath, finalIcoBuffer);
  console.log(`[generate-ico] Successfully generated ${icoPath} (${finalIcoBuffer.length} bytes) from ${pngPath}`);
}

const inputPng = path.join(__dirname, '..', 'public', 'app-logo.png');
const outputIco = path.join(__dirname, '..', 'build', 'app-logo.ico');

createIcoFromPng(inputPng, outputIco);
