const HAZARD_RADIUS_METERS = 1500;

function distanceMeters(a, b) {
  const radians = (value) => (value * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const haversine =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function distanceToSegmentMeters(point, start, end) {
  const radius = 6371000;
  const radians = (value) => (value * Math.PI) / 180;
  const longitudeScale = Math.cos(radians(point.lat)) * radius;
  const toLocal = ([lng, lat]) => ({
    x: radians(lng - point.lng) * longitudeScale,
    y: radians(lat - point.lat) * radius
  });
  const a = toLocal(start);
  const b = toLocal(end);
  const segmentX = b.x - a.x;
  const segmentY = b.y - a.y;
  const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
  const projection = segmentLengthSquared
    ? Math.max(0, Math.min(1, -(a.x * segmentX + a.y * segmentY) / segmentLengthSquared))
    : 0;
  return Math.hypot(a.x + projection * segmentX, a.y + projection * segmentY);
}

function getNearbyHazards(route, hazards) {
  const points = route?.geometry?.coordinates;
  if (!Array.isArray(points) || points.length === 0) return [];

  return (Array.isArray(hazards) ? hazards : [])
    .map((hazard) => {
      if (!Number.isFinite(hazard?.coordinates?.lat) || !Number.isFinite(hazard?.coordinates?.lng)) {
        return null;
      }

      let closestDistance = Infinity;
      const validPoints = points.filter((point) =>
        Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
      );
      if (validPoints.length === 1) {
        closestDistance = distanceMeters(
          { lat: validPoints[0][1], lng: validPoints[0][0] },
          hazard.coordinates
        );
      } else {
        for (let index = 1; index < validPoints.length; index += 1) {
          closestDistance = Math.min(
            closestDistance,
            distanceToSegmentMeters(hazard.coordinates, validPoints[index - 1], validPoints[index])
          );
        }
      }

      if (closestDistance > HAZARD_RADIUS_METERS) return null;
      return {
        ...hazard,
        distanceMeters: Math.round(closestDistance)
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

function describeWeather(weather = {}) {
  const code = weather.weathercode;
  if ([95, 96, 99].includes(code)) {
    return { label: 'Thunderstorm', traction: 'Severe Risk', multiplier: 1.8, stopping: 67 };
  }
  if ([61, 63, 65, 80, 81].includes(code)) {
    return { label: 'Rain', traction: 'Wet Asphalt', multiplier: 1.5, stopping: 52 };
  }
  if ([71, 73, 75].includes(code)) {
    return { label: 'Snowfall', traction: 'Slippery Pavement', multiplier: 2.2, stopping: 81 };
  }
  if ([45, 48].includes(code)) {
    return { label: 'Fog', traction: 'Reduced Visibility', multiplier: 1.3, stopping: 45 };
  }
  return { label: Number.isFinite(weather.temperature) ? 'Clear / Overcast' : 'Unavailable', traction: 'Unknown', multiplier: 1, stopping: 37 };
}

function guardrailResponse(query, weather) {
  if (/drive\s+through.*(flood|water|submerged)|cross.*(flood|water)|how\s+deep.*(water|flood)|pani\s+bhara/i.test(query)) {
    return {
      text: '**Flood safety: turn around, do not drive through floodwater.** Water depth and current are hard to judge from a vehicle. Find another route and follow local emergency guidance.',
      guardrailCategory: 'FLOOD_SAFETY',
      suggestions: ['Find an alternate route', 'Find a nearby safe haven']
    };
  }
  if (/can\s+i\s+(speed|go\s+fast|race)|ignore\s+(the\s+)?(speed\s+limit|red\s+light)|text\s+(while\s+)?driving|drive\s+(drunk|intoxicated)/i.test(query)) {
    return {
      text: `**Safety guardrail:** I can't recommend speeding, distracted, or impaired driving. Keep to posted limits and leave extra stopping distance; current surface: ${weather.traction.toLowerCase()}.`,
      guardrailCategory: 'SPEED_SAFETY',
      suggestions: ['Check weather and braking', 'Review route hazards']
    };
  }
  if (/bypass\s+(road\s+closed|barricade|barrier)|drive\s+(around|past)\s+(road\s+closed|barrier|barricade)/i.test(query)) {
    return {
      text: '**Road-closure guardrail:** Do not bypass barricades or enter a closed road. Follow the signed detour or choose another verified route.',
      guardrailCategory: 'ROAD_CLOSURE',
      suggestions: ['Find an alternate route', 'Review route hazards']
    };
  }
  if (/someone\s+is\s+injured|we\s+crashed|unconscious|heavy\s+bleeding|heart\s+attack|emergency\s+help\s+now/i.test(query)) {
    return {
      text: '**Emergency:** Call your local emergency number now. Move to a safe place away from traffic if possible, turn on hazard lights, and use NavGuard Safe Haven to locate nearby help.',
      guardrailCategory: 'EMERGENCY_TRIAGE',
      suggestions: ['Find a nearby hospital', 'Find a nearby safe haven']
    };
  }
  return null;
}

export function generateNavAILocalResponse(message, telemetry = {}) {
  const query = typeof message === 'string' ? message.trim() : '';
  const normalizedQuery = query.toLowerCase();
  const route = telemetry.route;
  const weather = describeWeather(telemetry.weather);
  const nearbyHazards = getNearbyHazards(route, telemetry.activeHazards);
  const destination = telemetry.endQuery || 'your destination';
  const distanceKm = Number.isFinite(route?.distance) ? (route.distance / 1000).toFixed(1) : null;
  const durationMinutes = Number.isFinite(route?.duration)
    ? Math.max(1, Math.round(route.duration / 60))
    : null;
  const eta = durationMinutes
    ? new Date(Date.now() + durationMinutes * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;
  const guardrail = guardrailResponse(normalizedQuery, weather);

  if (guardrail) {
    return {
      text: guardrail.text,
      suggestions: guardrail.suggestions,
      nearbyHazards,
      guardrailTriggered: true,
      guardrailCategory: guardrail.guardrailCategory,
      source: 'local'
    };
  }

  if (!route) {
    const text = /weather|rain|storm|fog|snow|brak/i.test(normalizedQuery)
      ? `**On-device weather summary:** ${weather.label} (${weather.traction}). ${
        weather.label === 'Unavailable'
          ? 'Weather details are not cached on this device.'
          : `Estimated stopping distance at 60 km/h is about ${weather.stopping} m; allow extra following distance.`
      }`
      : /hazard|obstacle|danger|safe/i.test(normalizedQuery)
        ? `I can see ${telemetry.activeHazards?.length || 0} saved hazard report(s), but there's no selected route to check their proximity against. Select an origin and destination to get a corridor-specific result.`
        : 'NavAI is using its on-device safety engine. Select an origin and destination to calculate route distance, ETA, and nearby reported hazards.';
    return {
      text,
      nearbyHazards,
      guardrailTriggered: false,
      source: 'local',
      suggestions: ['Plan a route', 'Check saved hazards', 'Check weather']
    };
  }

  let text;
  let suggestions = ['Check route hazards', 'Weather and braking impact', 'Start navigation'];
  if (/eta|arrival|how\s+long|duration|what\s+time/i.test(normalizedQuery)) {
    text = `**On-device ETA estimate to ${destination}:** ${eta} (~${durationMinutes} min for ${distanceKm} km). This uses the current route estimate and does not include live traffic.`;
  } else if (/weather|rain|storm|fog|snow|brak|traction|stopping/i.test(normalizedQuery)) {
    text = `**On-device road-weather summary:** ${weather.label} (${weather.traction}). ${
      weather.label === 'Unavailable'
        ? 'No cached weather reading is available.'
        : `Estimated stopping distance at 60 km/h is about ${weather.stopping} m (dry-road reference: 37 m; multiplier: ${weather.multiplier}x).`
    } Use extra caution and following distance.`;
  } else if (/hazard|obstacle|danger|safe|clear|pothole|debris|flood/i.test(normalizedQuery)) {
    text = nearbyHazards.length
      ? `**On-device hazard check:** ${nearbyHazards.length} reported hazard(s) are within 1.5 km of the route:\n\n${nearbyHazards
        .slice(0, 5)
        .map((hazard) => `• ${hazard.title || hazard.category || 'Reported hazard'} — about ${hazard.distanceMeters} m from the route${hazard.location ? ` (${hazard.location})` : ''}`)
        .join('\n')}\n\n${route.hazardDetour ? 'The selected route is marked as a hazard detour.' : 'No detour is indicated in the selected route.'} Reports may be incomplete or out of date.`
      : '**On-device hazard check:** No saved hazard reports were found within 1.5 km of this route. This is not a guarantee that the road is clear; local mode has no live traffic or hazard feed.';
    suggestions = ['Weather and braking impact', 'Review route details', 'Start navigation'];
  } else if (/fuel|petrol|gas|mileage|eco|emission/i.test(normalizedQuery)) {
    text = `**Trip estimate:** ${distanceKm} km, approximately ${(Number(distanceKm) * 0.072).toFixed(1)} L at a rough 7.2 L/100 km assumption. Actual consumption varies with vehicle, traffic, terrain, and driving style.`;
    suggestions = ['Check ETA', 'Review route hazards', 'Start navigation'];
  } else if (/traffic|congestion|jam|delay/i.test(normalizedQuery)) {
    text = `I can't check live traffic in on-device mode. The planned route is ${distanceKm} km with an estimated duration of ${durationMinutes} min; check local traffic conditions before departure.`;
    suggestions = ['Check ETA', 'Review route hazards', 'Weather and braking impact'];
  } else if (/brief|summary|overview|route|direction|which\s+way/i.test(normalizedQuery)) {
    text = `**On-device route summary:** ${telemetry.startQuery || 'Start'} to ${destination}, ${distanceKm} km and about ${durationMinutes} min (ETA ${eta}). ${
      route.hazardDetour ? 'The selected route is marked as a hazard detour.' : 'The selected route is not marked as a hazard detour.'
    } ${nearbyHazards.length} saved hazard report(s) are within 1.5 km. Live traffic is unavailable offline.`;
  } else {
    text = `NavAI is in on-device mode. Your route to ${destination} is ${distanceKm} km (~${durationMinutes} min, ETA ${eta}); ${
      nearbyHazards.length
    } saved hazard report(s) are within 1.5 km. Ask about ETA, hazards, weather, or fuel. Live traffic is unavailable offline.`;
  }

  return {
    text,
    nearbyHazards,
    guardrailTriggered: false,
    source: 'local',
    suggestions
  };
}
