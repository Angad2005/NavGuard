'use strict';

const { generateNavAIResponse } = require('../navai-engine');

async function chat(req, res, next) {
  try {
    const { message, telemetry, apiKey } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'message string is required.' });
    }
    const response = await generateNavAIResponse({
      message,
      telemetry: telemetry || {},
      apiKey: typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : undefined
    });
    return res.json({ data: response });
  } catch (error) {
    return next(error);
  }
}

module.exports = { chat };
