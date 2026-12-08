'use strict';

const express = require('express');
const { chat } = require('../controllers/navaiController');

const router = express.Router();

router.post('/chat', chat);

module.exports = router;
