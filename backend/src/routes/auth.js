'use strict';

const express = require('express');
const { requireAuth } = require('../auth');
const {
  register,
  login,
  logout,
  me,
  forgotPassword,
  resetPassword
} = require('../controllers/authController');

const router = express.Router();

// Public endpoints
router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

// Protected endpoints
router.use(requireAuth);
router.get('/me', me);

module.exports = router;
