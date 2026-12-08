'use strict';

const express = require('express');
const { upload } = require('../lib/upload');
const {
  listPlaces,
  createPlace,
  getPlaceImage,
  deletePlace
} = require('../controllers/placesController');

const router = express.Router();

router.get('/', listPlaces);
router.post('/', upload.single('image'), createPlace);
router.get('/:id/image', getPlaceImage);
router.delete('/:id', deletePlace);

module.exports = router;
