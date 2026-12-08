'use strict';

const express = require('express');
const { computeRoutes } = require('../controllers/routeController');

const router = express.Router();

router.post('/', computeRoutes);

module.exports = router;
