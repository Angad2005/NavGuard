'use strict';

const { randomUUID } = require('crypto');
const SavedPlace = require('../models/SavedPlace');
const { isPlainObject, normalizePoint, cleanText } = require('../lib/validation');
const { MAX_IMAGE_BYTES, sanitizeImageBuffer } = require('../lib/upload');
const { serializeSavedPlace } = require('../lib/serialize');

async function listPlaces(req, res, next) {
  try {
    const places = await SavedPlace.find({ ownerId: req.user._id }).sort({ createdAt: -1 }).lean();
    return res.json({ data: places.map(serializeSavedPlace) });
  } catch (error) {
    return next(error);
  }
}

async function createPlace(req, res, next) {
  try {
    const body = isPlainObject(req.body) ? req.body : {};
    let submittedCoordinates = body.coordinates;
    if (typeof submittedCoordinates === 'string') {
      try {
        submittedCoordinates = JSON.parse(submittedCoordinates);
      } catch {
        return res.status(400).json({ error: 'Place coordinates must contain valid JSON.' });
      }
    }

    const name = cleanText(body.name, 160);
    const coordinates = normalizePoint(submittedCoordinates);
    if (!name || !coordinates) {
      return res.status(400).json({
        error: 'A place name and valid coordinates are required.'
      });
    }

    let imageData = null;
    let imageMimeType = null;
    if (req.file) {
      const sanitizedImage = await sanitizeImageBuffer(req.file.buffer, req.file.mimetype);
      if (!sanitizedImage) {
        return res.status(400).json({ error: 'The uploaded file is not a valid supported image.' });
      }
      if (sanitizedImage.length > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: 'The processed image must be 5 MB or smaller.' });
      }
      imageData = sanitizedImage;
      imageMimeType = req.file.mimetype;
    }

    const place = await SavedPlace.create({
      id: `place_${randomUUID()}`,
      ownerId: req.user._id,
      name,
      coordinates,
      hasImage: Boolean(imageData),
      imageData,
      imageMimeType
    });
    return res.status(201).json({ data: serializeSavedPlace(place.toObject()) });
  } catch (error) {
    return next(error);
  }
}

async function getPlaceImage(req, res, next) {
  try {
    const place = await SavedPlace.findOne({
      id: req.params.id,
      ownerId: req.user._id
    }).select('+imageData +imageMimeType').lean();
    if (!place || !place.imageData) {
      return res.status(404).json({ error: 'Saved place image not found.' });
    }
    res.set('Cache-Control', 'private, no-store');
    return res.type(place.imageMimeType).send(place.imageData.value());
  } catch (error) {
    return next(error);
  }
}

async function deletePlace(req, res, next) {
  try {
    const place = await SavedPlace.findOneAndDelete({
      id: req.params.id,
      ownerId: req.user._id
    });
    if (!place) {
      return res.status(404).json({ error: 'Saved place not found.' });
    }
    return res.json({ data: serializeSavedPlace(place.toObject()) });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listPlaces,
  createPlace,
  getPlaceImage,
  deletePlace
};
