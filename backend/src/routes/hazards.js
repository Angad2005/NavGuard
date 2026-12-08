'use strict';

const express = require('express');
const { upload } = require('../lib/upload');
const {
  listHazards,
  createHazard,
  getHazardImage,
  clearHazards,
  deleteHazard,
  confirmHazard
} = require('../controllers/hazardsController');

const router = express.Router();

router.get('/', listHazards);
router.post('/', upload.single('image'), createHazard);
router.get('/:id/image', getHazardImage);
router.delete('/', clearHazards);
router.delete('/:id', deleteHazard);
router.post('/:id/confirm', confirmHazard);

module.exports = router;
