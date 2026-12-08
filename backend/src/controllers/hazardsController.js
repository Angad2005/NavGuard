'use strict';

const { randomUUID } = require('crypto');
const Hazard = require('../models/Hazard');
const {
  isPlainObject,
  normalizePoint,
  cleanText,
  MAX_TITLE_LENGTH,
  MAX_CATEGORY_LENGTH,
  MAX_SEVERITY_LENGTH,
  MAX_LOCATION_LENGTH,
  MAX_DESCRIPTION_LENGTH
} = require('../lib/validation');
const {
  MAX_IMAGE_BYTES,
  imageTypes,
  sanitizeImageBuffer
} = require('../lib/upload');
const { serializeHazardDocument } = require('../lib/serialize');

async function listHazards(req, res, next) {
  try {
    const hazards = await Hazard.find({ ownerId: req.user._id }).sort({ createdAt: -1 }).lean();
    return res.json({ data: hazards.map(serializeHazardDocument) });
  } catch (error) {
    return next(error);
  }
}

async function createHazard(req, res, next) {
  try {
    let body = req.body;
    if (typeof req.body?.hazard === 'string') {
      try {
        body = JSON.parse(req.body.hazard);
      } catch {
        return res.status(400).json({ error: 'Hazard details must contain valid JSON.' });
      }
    }
    if (!isPlainObject(body)) body = {};

    const title = cleanText(body.title, MAX_TITLE_LENGTH);
    const category = cleanText(body.category, MAX_CATEGORY_LENGTH);
    const severity = cleanText(body.severity, MAX_SEVERITY_LENGTH);
    const location = cleanText(body.location, MAX_LOCATION_LENGTH);
    const description = cleanText(body.description || '', MAX_DESCRIPTION_LENGTH);

    if (!title || !category || !severity || !location) {
      return res.status(400).json({
        error: 'title, category, severity, and location are required.'
      });
    }

    let coordinates = null;
    if (body.coordinates !== null && body.coordinates !== undefined) {
      coordinates = normalizePoint(body.coordinates);
      if (!coordinates) {
        return res.status(400).json({
          error: 'coordinates.lat and coordinates.lng must be valid latitude/longitude values.'
        });
      }
    }

    const submittedWindow = isPlainObject(body.window) ? body.window : {};
    const scheduled = submittedWindow.scheduled === true;
    let start = null;
    let end = null;

    if (scheduled) {
      start = typeof submittedWindow.start === 'string' ? submittedWindow.start : '';
      end = typeof submittedWindow.end === 'string' ? submittedWindow.end : '';
      const startTime = Date.parse(start);
      const endTime = Date.parse(end);

      if (!start || !end || !Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) {
        return res.status(400).json({
          error: 'A scheduled hazard requires valid start and end times, with start before end.'
        });
      }

      start = new Date(startTime).toISOString();
      end = new Date(endTime).toISOString();
    }

    let imageData = null;
    let imageMimeType = null;
    if (req.file) {
      const imageType = imageTypes.get(req.file.mimetype);
      const sanitizedImage = await sanitizeImageBuffer(req.file.buffer, req.file.mimetype);
      if (!imageType || !sanitizedImage) {
        return res.status(400).json({ error: 'The uploaded file is not a valid supported image.' });
      }
      if (sanitizedImage.length > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: 'The processed image must be 5 MB or smaller.' });
      }
      imageData = sanitizedImage;
      imageMimeType = req.file.mimetype;
    }

    const hazard = await Hazard.create({
      id: `hz_${randomUUID()}`,
      ownerId: req.user._id,
      title,
      category,
      severity,
      location,
      description,
      coordinates,
      hasImage: Boolean(imageData),
      imageData,
      imageMimeType,
      window: { scheduled, start, end },
      confirmations: 1
    });

    return res.status(201).json({ data: serializeHazardDocument(hazard.toObject()) });
  } catch (error) {
    return next(error);
  }
}

async function getHazardImage(req, res, next) {
  try {
    const hazard = await Hazard.collection.findOne({
      id: req.params.id,
      ownerId: req.user._id
    });
    if (!hazard || !hazard.imageData) {
      return res.status(404).json({ error: 'Hazard image not found.' });
    }
    res.set('Cache-Control', 'private, no-store');
    return res.type(hazard.imageMimeType).send(hazard.imageData.value());
  } catch (error) {
    return next(error);
  }
}

async function clearHazards(req, res, next) {
  try {
    const result = await Hazard.deleteMany({ ownerId: req.user._id });
    return res.json({ data: { deleted: result.deletedCount } });
  } catch (error) {
    return next(error);
  }
}

async function deleteHazard(req, res, next) {
  try {
    const hazard = await Hazard.findOneAndDelete({
      id: req.params.id,
      ownerId: req.user._id
    });
    if (!hazard) {
      return res.status(404).json({ error: 'Hazard not found.' });
    }
    return res.json({ data: serializeHazardDocument(hazard.toObject()) });
  } catch (error) {
    return next(error);
  }
}

async function confirmHazard(req, res, next) {
  try {
    const hazard = await Hazard.findOneAndUpdate(
      { id: req.params.id, ownerId: req.user._id },
      { $inc: { confirmations: 1 } },
      { new: true }
    );
    if (!hazard) {
      return res.status(404).json({ error: 'Hazard not found.' });
    }
    return res.json({ data: serializeHazardDocument(hazard.toObject()) });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listHazards,
  createHazard,
  getHazardImage,
  clearHazards,
  deleteHazard,
  confirmHazard
};
