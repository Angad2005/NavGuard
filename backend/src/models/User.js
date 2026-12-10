'use strict';

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    minlength: 3,
    maxlength: 30
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 254
  },
  passwordHash: {
    type: String,
    // Accounts created through Google sign-in have no password.
    required() {
      return !this.googleId;
    },
    select: false
  },
  // No default: "sparse" only skips documents where the field is absent.
  googleId: {
    type: String,
    unique: true,
    sparse: true
  },
  // True only after the user has proved they can read this inbox.
  emailVerified: {
    type: Boolean,
    default: false
  },
  // Raised on password reset; JWTs carrying an older number are rejected.
  tokenVersion: {
    type: Number,
    default: 0
  },
  resetPasswordToken: {
    type: String,
    select: false
  },
  resetPasswordExpires: {
    type: Date,
    select: false
  }
}, { timestamps: true });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
