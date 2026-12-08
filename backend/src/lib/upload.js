'use strict';

const multer = require('multer');
const sharp = require('sharp');
const { MAX_IMAGE_BYTES, MAX_MULTIPART_FIELD_BYTES } = require('./validation');

const MAX_IMAGE_PIXELS = 25_000_000;
const imageTypes = new Map([
  ['image/jpeg', { format: 'jpeg' }],
  ['image/png', { format: 'png' }],
  ['image/webp', { format: 'webp' }],
  ['image/gif', { format: 'gif' }]
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
    fields: 2,
    fieldSize: MAX_MULTIPART_FIELD_BYTES
  },
  fileFilter: (_req, file, callback) => {
    if (!imageTypes.has(file.mimetype)) {
      const error = new Error('Upload a JPEG, PNG, WebP, or GIF image.');
      error.status = 400;
      return callback(error);
    }
    return callback(null, true);
  }
});

async function sanitizeImageBuffer(buffer, mimeType) {
  const expectedImage = imageTypes.get(mimeType);
  if (!expectedImage) return null;

  try {
    const image = sharp(buffer, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS
    });
    const metadata = await image.metadata();
    if (metadata.format !== expectedImage.format || !metadata.width || !metadata.height) {
      return null;
    }

    return await image.rotate().toFormat(expectedImage.format).toBuffer();
  } catch {
    return null;
  }
}

module.exports = {
  MAX_IMAGE_BYTES,
  imageTypes,
  upload,
  sanitizeImageBuffer
};
