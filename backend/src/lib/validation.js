'use strict';

const MAX_JSON_BYTES = '100kb';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_FIELD_BYTES = 100 * 1024;
const MAX_TITLE_LENGTH = 160;
const MAX_CATEGORY_LENGTH = 80;
const MAX_SEVERITY_LENGTH = 40;
const MAX_LOCATION_LENGTH = 300;
const MAX_DESCRIPTION_LENGTH = 2000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseCoordinate(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizePoint(point) {
  if (!isPlainObject(point)) return null;

  const lat = parseCoordinate(point.lat);
  const lng = parseCoordinate(point.lng);
  if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat, lng };
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

// Returns an error message, or null when the password is acceptable.
function getPasswordError(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`;
  }
  // bcrypt silently ignores everything after the first 72 bytes.
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return 'Password must not exceed 72 UTF-8 bytes.';
  }
  return null;
}

module.exports = {
  MAX_JSON_BYTES,
  MAX_IMAGE_BYTES,
  MAX_MULTIPART_FIELD_BYTES,
  MAX_TITLE_LENGTH,
  MAX_CATEGORY_LENGTH,
  MAX_SEVERITY_LENGTH,
  MAX_LOCATION_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  isPlainObject,
  parseCoordinate,
  normalizePoint,
  cleanText,
  getPasswordError
};
