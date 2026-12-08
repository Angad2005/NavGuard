'use strict';

const { parseCoordinate } = require('../lib/validation');

const DEFAULT_WEATHER_API_URL = 'https://api.open-meteo.com/v1/forecast';
const WEATHER_API_TIMEOUT_MS = Number.parseInt(process.env.WEATHER_API_TIMEOUT_MS, 10) || 10000;

async function getWeather(req, res, next) {
  const lat = parseCoordinate(req.query.lat);
  const lng = parseCoordinate(req.query.lng);
  if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'lat and lng must be valid latitude/longitude values.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEATHER_API_TIMEOUT_MS);
  try {
    const endpoint = new URL(process.env.WEATHER_API_URL || DEFAULT_WEATHER_API_URL);
    endpoint.searchParams.set('latitude', String(lat));
    endpoint.searchParams.set('longitude', String(lng));
    endpoint.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m'
    );
    endpoint.searchParams.set('wind_speed_unit', 'kmh');
    endpoint.searchParams.set('timezone', 'auto');

    const weatherResponse = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!weatherResponse.ok) {
      const error = new Error(`Weather provider returned HTTP ${weatherResponse.status}.`);
      error.status = 502;
      return next(error);
    }
    const weatherPayload = await weatherResponse.json();
    const current = weatherPayload.current;
    if (!current || !Number.isFinite(current.weather_code) || !Number.isFinite(current.temperature_2m)) {
      const error = new Error('Weather provider returned an invalid current-conditions response.');
      error.status = 502;
      return next(error);
    }

    return res.json({
      data: {
        temperature: current.temperature_2m,
        apparentTemperature: current.apparent_temperature,
        relativeHumidity: current.relative_humidity_2m,
        precipitation: current.precipitation,
        rain: current.rain,
        showers: current.showers,
        snowfall: current.snowfall,
        weathercode: current.weather_code,
        windspeed: current.wind_speed_10m,
        windDirection: current.wind_direction_10m,
        cloudCover: current.cloud_cover,
        isDay: current.is_day,
        time: current.time,
        timezone: weatherPayload.timezone,
        source: 'Open-Meteo'
      }
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      error.message = 'Weather provider timed out. Please try again.';
      error.status = 504;
    } else if (!error.status) {
      error.message = 'Could not reach the weather provider.';
      error.status = 502;
    }
    return next(error);
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { getWeather };
