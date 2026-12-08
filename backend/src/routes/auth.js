'use strict';

const express = require('express');
const { requireAuth } = require('../auth');
const {
  register,
  login,
  logout,
  me
} = require('../controllers/authController');

const router = express.Router();

// Public endpoints
router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);

// Protected endpoints
router.use(requireAuth);
router.get('/me', me);

module.exports = router;
