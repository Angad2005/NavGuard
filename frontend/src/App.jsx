import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { MapView } from './components/MapView';
import { SidebarDock } from './components/SidebarDock';
import { HazardModal } from './components/HazardModal';
import { RouteSafetyInspectorModal } from './components/RouteSafetyInspectorModal';
import { NavAIChatModal } from './components/NavAIChatModal';
import { AlternateRoutePromptModal } from './components/AlternateRoutePromptModal';
import { Toast } from './components/Toast';
import { useHazards } from './context/HazardContext';
import { useAuth } from './context/AuthContext';
import {
  geocodeAddress,
  reverseGeocodePoint,
  getDeviceLocation,
  isPointInIndia,
  routeTouchesHazard
} from './utils/geo';
import { playSound, speakNavAI } from './utils/audio';
import { apiFetch } from './utils/api';
import { fetchWeatherForPoint } from './utils/weather';
import { useEmergencyPlaces } from './hooks/useEmergencyPlaces';
import { useSavedPlaces } from './hooks/useSavedPlaces';
import { readAccountList, writeAccountList } from './utils/localStore';

function mergeRouteSegments(segments) {
  const coordinates = [];
  segments.forEach((route) => {
    const points = route.geometry?.coordinates || [];
    coordinates.push(...(coordinates.length ? points.slice(1) : points));
  });
  return {
    ...segments[0],
    geometry: { type: 'LineString', coordinates },
    distance: segments.reduce((total, route) => total + Number(route.distance || 0), 0),
    duration: segments.reduce((total, route) => total + Number(route.duration || 0), 0),
    hazardDetour: segments.some((route) => route.hazardDetour === true),
    hazardExposure: segments.some((route) => route.hazardExposure === true),
    hazardCount: segments.reduce((total, route) => total + Number(route.hazardCount || 0), 0)
  };
}

export function App() {
  const { hazards, activeHazardsList } = useHazards();
  const { user, sessionError } = useAuth();

  // Navigation & Dock Tab State
  const [activeTab, setActiveTab] = useState('routes');
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);

  // Address Inputs & Coordinates
  const [startQuery, setStartQuery] = useState('');
  const [endQuery, setEndQuery] = useState('');
  const [startCoords, setStartCoords] = useState(null);
  const [endCoords, setEndCoords] = useState(null);

  // Autocomplete Suggestions
  const [startSuggestions, setStartSuggestions] = useState([]);
  const [routeWaypoints, setRouteWaypoints] = useState([]);
  const [savedRoutes, setSavedRoutes] = useState(() => readAccountList(user?.id, 'routes'));

  // Routing State
  const [routing, setRouting] = useState(false);
  const [routeResults, setRouteResults] = useState([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [routingError, setRoutingError] = useState('');
  const [navigationMode, setNavigationMode] = useState(false);

  // GPS Locating
  const [locatingGps, setLocatingGps] = useState(false);
  const [userLocation, setUserLocation] = useState(null);

  // Weather & Atmosphere Telemetry State
  const [weatherData, setWeatherData] = useState(null);
  const [weatherMode, setWeatherMode] = useState('auto');
  const [rainSoundEnabled, setRainSoundEnabled] = useState(false);
  const [windshieldGlass, setWindshieldGlass] = useState(false);

  // Emergency Haven State
  const [selectedHavenType, setSelectedHavenType] = useState('hospital');
  // Emergency Haven search (nearest hospitals / police / fire stations)
  const {
    places: emergencyPlaces,
    loading: emergencyLoading,
    error: emergencyError
  } = useEmergencyPlaces({
    enabled: activeTab === 'emergency',
    havenType: selectedHavenType,
    origin: userLocation
  });

  // Modals
  const [hazardModalOpen, setHazardModalOpen] = useState(false);
  const [modalCoords, setModalCoords] = useState(null);

  const [safetyAuditOpen, setSafetyAuditOpen] = useState(false);
  const [navAIOpen, setNavAIOpen] = useState(false);
  const [navAiApiKey, setNavAiApiKey] = useState('');
  const [alternateRoutePrompt, setAlternateRoutePrompt] = useState(null);
  const [safetyAuditData, setSafetyAuditData] = useState(null);

  const [toasts, setToasts] = useState([]);

  // Toast Helper
  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random().toString(36).substring(2, 6);
    setToasts((prev) => [...prev, { id, message, type }]);

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Saved places (API-backed, with localStorage migration for legacy data)
  const { savedPlaces, setSavedPlaces, deleteSavedPlace } = useSavedPlaces({
    userId: user?.id,
    onToast: addToast
  });

  useEffect(() => {
    if (sessionError) addToast(sessionError, 'error');
  }, [sessionError, addToast]);

  // Initial user location and weather fetch
  const loadWeatherForPoint = useCallback(async (point) => {
    try {
      setWeatherData(await fetchWeatherForPoint(point));
    } catch (error) {
      console.warn('Live weather unavailable:', error);
      addToast(error.message || 'Could not load live weather.', 'error');
    }
  }, [addToast]);


  useEffect(() => {
    if (!user?.id) return;
    if (!writeAccountList(user.id, 'routes', savedRoutes)) {
      addToast('Could not save routes on this device.', 'error');
    }
  }, [savedRoutes, user?.id, addToast]);

  useEffect(() => {
    getDeviceLocation()
      .then((loc) => {
        if (!isPointInIndia(loc)) {
          setUserLocation(null);
          addToast('NavGuard supports navigation only within India.', 'info');
          return;
        }
        setUserLocation(loc);
        loadWeatherForPoint(loc);
      })
      .catch((error) => {
        console.warn('Could not access device location; using default-area weather:', error);
        addToast('Could not access device location. Showing weather for the default area.', 'info');
        const defaultPt = { lat: 28.6139, lng: 77.209 };
        loadWeatherForPoint(defaultPt);
      });
  }, [loadWeatherForPoint, addToast]);

  // Autocomplete debouncers
  useEffect(() => {
    if (!startQuery || startQuery.length < 3 || startCoords) {
      setStartSuggestions([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&addressdetails=1&countrycodes=in&q=${encodeURIComponent(startQuery)}`
        );
        if (!res.ok) {
          console.warn(`Address suggestions returned HTTP ${res.status}.`);
          return;
        }
        const suggestions = await res.json();
        setStartSuggestions(suggestions.filter((suggestion) => (
          suggestion.address?.country_code?.toLowerCase() === 'in'
          && isPointInIndia({ lat: Number(suggestion.lat), lng: Number(suggestion.lon) })
        )));
      } catch (error) {
        console.warn('Could not load address suggestions:', error);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [startQuery, startCoords]);


  // Handle GPS button click
  const handleUseGps = async () => {
    setLocatingGps(true);
    playSound('click');
    try {
      const pos = await getDeviceLocation();
      if (!isPointInIndia(pos)) {
        setUserLocation(null);
        addToast('Your GPS location is outside India. NavGuard supports navigation only within India.', 'error');
        return;
      }
      setStartCoords(pos);
      setUserLocation(pos);
      loadWeatherForPoint(pos);
      if (window.__naviguard_focus) window.__naviguard_focus(pos);
      const name = await reverseGeocodePoint(pos);
      setStartQuery(name ? name.split(',').slice(0, 2).join(',') : 'Current GPS Location');
      addToast('Start point set to your GPS location.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not fetch GPS location', 'error');
    } finally {
      setLocatingGps(false);
    }
  };

  const handleSwap = () => {
    playSound('click');
    setStartQuery(endQuery);
    setEndQuery(startQuery);
    setStartCoords(endCoords);
    setEndCoords(startCoords);
    setRouteWaypoints((previous) => [...previous].reverse());
  };

  const handleSelectSuggestion = (sug) => {
    playSound('click');
    const coords = { lat: Number(sug.lat), lng: Number(sug.lon) };
    if (!isPointInIndia(coords)) {
      addToast('Choose a location within India.', 'error');
      return;
    }
    const label = sug.display_name.split(',').slice(0, 2).join(',');

    setStartCoords(coords);
    setStartQuery(label);
    setStartSuggestions([]);
  };

  const requestRoutesForPlan = async (currentStart, currentEnd, stops, hazards) => {
    const points = [currentStart, ...stops, currentEnd];
    if (!points.every(isPointInIndia)) {
      throw new Error('NavGuard only supports routes entirely within India.');
    }

    if (!stops.length) {
      const response = await apiFetch('/api/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start: currentStart, end: currentEnd, hazards })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Failed to compute route.');
      return Array.isArray(payload.data) ? payload.data : [];
    }

    const segmentRoutes = [];
    for (let index = 0; index < points.length - 1; index += 1) {
      const response = await apiFetch('/api/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start: points[index], end: points[index + 1], hazards })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Failed to compute route.');
      const routes = Array.isArray(payload.data) ? payload.data : [];
      if (!routes.length) return [];
      segmentRoutes.push(routes[0]);
    }
    return [mergeRouteSegments(segmentRoutes)];
  };

  const calculateRoutePlan = async (currentStart, currentEnd, stops = routeWaypoints, hazards = activeHazardsList) => {
    setRoutingError('');
    setRouting(true);
    try {
      const routes = await requestRoutesForPlan(
        currentStart,
        currentEnd,
        stops.map((point) => point.coordinates || point),
        hazards
      );
      if (routes.length === 0) {
        setRoutingError('No passable route found between all selected stops while avoiding hazards.');
        setRouteResults([]);
        playSound('warning');
      } else {
        setRouteResults(routes);
        setSelectedRouteIndex(0);
        playSound('route');
        const hasSafeOption = routes.some((r) => r.hazardExposure !== true);
        const exposure = !hasSafeOption;
        const detour = routes.some((r) => r.hazardDetour === true);
        if (exposure) {
          addToast(
            'No fully hazard-free route exists. Showing the route with the fewest hazard conflicts — proceed with caution.',
            'warn'
          );
          speakNavAI('Warning: no completely hazard-free route was found. The displayed route has the fewest reported hazards. Please drive carefully.');
        } else {
          addToast(
            detour
              ? `Safe detour corridor calculated! Avoiding ${hazards.length || 'active'} road hazards.`
              : stops.length
                ? `Safe route calculated through ${stops.length} saved stop${stops.length === 1 ? '' : 's'}.`
                : 'Fastest safe route calculated successfully.',
            'success'
          );
        }
      }
    } catch (err) {
      setRoutingError(err.message || 'Routing calculation failed.');
      playSound('warning');
      addToast(err.message || 'Routing failed.', 'error');
    } finally {
      setRouting(false);
    }
  };

  // Resolve free-text addresses near the current origin, then calculate every route leg.
  const handleResolveRoute = async (e) => {
    if (e) e.preventDefault();
    setRoutingError('');

    let currentStart = startCoords;
    let currentEnd = endCoords;
    if (!currentStart && startQuery.trim()) {
      const result = await geocodeAddress(startQuery, userLocation);
      if (result) {
        currentStart = { lat: result.lat, lng: result.lng };
        setStartCoords(currentStart);
      } else {
        setRoutingError(`Could not find "${startQuery}" near your current location.`);
        playSound('warning');
        return;
      }
    }
    if (!currentEnd && endQuery.trim()) {
      const result = await geocodeAddress(endQuery, currentStart || userLocation);
      if (result) {
        currentEnd = { lat: result.lat, lng: result.lng };
        setEndCoords(currentEnd);
      } else {
        setRoutingError(`Could not find "${endQuery}" near your origin.`);
        playSound('warning');
        return;
      }
    }
    if (!currentStart || !currentEnd) {
      setRoutingError('Please select both origin and destination.');
      playSound('warning');
      return;
    }
    await calculateRoutePlan(currentStart, currentEnd);
  };

  const handleSaveLocation = async (name, coordinates, imageFile = null) => {
    if (!coordinates || !user?.id) return;
    if (imageFile && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(imageFile.type)) {
      addToast('Choose a JPEG, PNG, WebP, or GIF image.', 'error');
      return;
    }
    if (imageFile && imageFile.size > 5 * 1024 * 1024) {
      addToast('Images must be 5 MB or smaller.', 'error');
      return;
    }

    const request = imageFile ? new FormData() : null;
    if (request) {
      request.append('name', name.trim() || 'Saved place');
      request.append('coordinates', JSON.stringify(coordinates));
      request.append('image', imageFile);
    }

    try {
      const response = await apiFetch('/api/places', {
        method: 'POST',
        headers: request ? undefined : { 'Content-Type': 'application/json' },
        body: request || JSON.stringify({
          name: name.trim() || 'Saved place',
          coordinates
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save this place.');
      setSavedPlaces((places) => [payload.data, ...places]);
      addToast(`Saved ${payload.data.name}${imageFile ? ' with photo' : ''}.`, 'success');
    } catch (error) {
      console.warn('Could not save place:', error);
      addToast(error.message || 'Could not save this place.', 'error');
    }
  };

  const handleAddWaypoint = (place) => {
    setRouteWaypoints((previous) => (
      previous.some((waypoint) => waypoint.id === place.id) ? previous : [...previous, place]
    ));
    addToast(`${place.name} added as a route stop.`, 'info');
  };

  const handleRemoveWaypoint = (placeId) => {
    setRouteWaypoints((previous) => previous.filter((waypoint) => waypoint.id !== placeId));
  };

  const handleDeleteSavedPlace = async (placeId) => {
    try {
      await deleteSavedPlace(placeId);
      setRouteWaypoints((previous) => previous.filter((waypoint) => waypoint.id !== placeId));
    } catch (error) {
      addToast(error.message || 'Could not delete saved place.', 'error');
    }
  };

  const handleDeleteSavedRoute = (routeId) => {
    setSavedRoutes((routes) => routes.filter((route) => route.id !== routeId));
  };

  const handleSelectSavedPlace = (place) => {
    setEndQuery(place.name);
    setEndCoords(place.coordinates);
    setActiveTab('routes');
    setIsDockCollapsed(false);
  };

  const handleSaveRoute = () => {
    if (!startCoords || !endCoords || !user?.id) return;
    const route = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${startQuery || 'Origin'} → ${endQuery || 'Destination'}`,
      start: { ...startCoords },
      end: { ...endCoords },
      startName: startQuery || 'Origin',
      endName: endQuery || 'Destination',
      waypoints: routeWaypoints.map((waypoint) => ({
        id: waypoint.id,
        name: waypoint.name,
        coordinates: { ...waypoint.coordinates }
      }))
    };
    setSavedRoutes((routes) => [route, ...routes]);
    addToast('Route saved on this device.', 'success');
  };

  const handleLoadSavedRoute = async (route) => {
    setStartCoords(route.start);
    setEndCoords(route.end);
    setStartQuery(route.startName);
    setEndQuery(route.endName);
    setRouteWaypoints(route.waypoints || []);
    setActiveTab('routes');
    setIsDockCollapsed(false);
    await calculateRoutePlan(route.start, route.end, route.waypoints || []);
  };

  // Handler when user adds a hazard - checks if it intersects active corridor and asks driver first!
  const handleHazardCreated = async (createdHazard) => {
    const currentRoute = routeResults[selectedRouteIndex];
    if (!currentRoute || !startCoords || !endCoords) return;

    const touches = routeTouchesHazard(currentRoute, createdHazard, 200);
    if (!touches) return;

    try {
      const routes = await requestRoutesForPlan(
        startCoords,
        endCoords,
        routeWaypoints.map((waypoint) => waypoint.coordinates),
        [...activeHazardsList, createdHazard]
      );
      if (routes.length > 0) {
        const altRoute = routes[0];
        setAlternateRoutePrompt({
          hazard: createdHazard,
          currentRoute,
          alternateRoute: altRoute,
          alternateRoutes: routes
        });
        playSound('warning');
        speakNavAI(
          `Caution: ${createdHazard.title || 'Obstacle'} reported on your path. An alternate safe detour has been calculated. Would you like to switch to the alternate route?`
        );
      }
    } catch (err) {
      console.warn('Detour route calculation error:', err);
    }
  };

  const handleAcceptAlternateDetour = () => {
    if (!alternateRoutePrompt) return;
    setRouteResults(alternateRoutePrompt.alternateRoutes);
    setSelectedRouteIndex(0);
    setAlternateRoutePrompt(null);
    playSound('route');
    addToast('Switched to safe alternate detour! Obstacle safely bypassed.', 'success');
    speakNavAI('Alternate safe detour engaged. Safe travels.');
  };

  const handleKeepCurrentRoute = () => {
    if (!alternateRoutePrompt) return;
    const hTitle = alternateRoutePrompt.hazard?.title || 'obstacle';
    setAlternateRoutePrompt(null);
    playSound('click');
    addToast(`Proceeding on current route. Caution advised near ${hTitle}.`, 'info');
  };

  const handleClearRoute = () => {
    playSound('click');
    setRouteResults([]);
    setStartCoords(null);
    setEndCoords(null);
    setStartQuery('');
    setEndQuery('');
    setRouteWaypoints([]);
    setRoutingError('');
    setNavigationMode(false);
  };

  const handleSelectEmergencyDestination = async (place) => {
    const destination = place.coordinates || place.coords || { lat: place.lat, lng: place.lng };
    if (!userLocation) {
      addToast('A current GPS location is required to route to emergency services.', 'error');
      return;
    }
    if (!isPointInIndia(destination)) {
      addToast('Emergency destinations must be within India.', 'error');
      return;
    }
    setStartCoords(userLocation);
    setStartQuery('Your location');
    setEndCoords(destination);
    setEndQuery(place.name);
    setActiveTab('routes');
    setIsDockCollapsed(false);
    setRouteWaypoints([]);
    addToast(`Calculating an emergency route to ${place.name}...`, 'info');
    await calculateRoutePlan(userLocation, destination, []);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 antialiased selection:bg-blue-500 selection:text-white">
      {/* Top Floating Dynamic Island HUD */}
      <Navbar
        onToast={addToast}
        onOpenNavAI={() => setNavAIOpen(true)}
        onOpenReport={() => {
          setModalCoords(null);
          setHazardModalOpen(true);
        }}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setIsDockCollapsed(false);
        }}
        weatherData={weatherData}
      />

      {/* Main Map Viewport */}
      <main className="w-full h-full relative">
        <MapView
          startCoords={startCoords}
          setStartCoords={setStartCoords}
          setStartQuery={setStartQuery}
          endCoords={endCoords}
          setEndCoords={setEndCoords}
          setEndQuery={setEndQuery}
          routeWaypoints={routeWaypoints}
          routeResults={routeResults}
          selectedRouteIndex={selectedRouteIndex}
          setSelectedRouteIndex={setSelectedRouteIndex}
          navigationMode={navigationMode}
          setNavigationMode={setNavigationMode}
          onOpenReportWithCoords={(pt) => {
            setModalCoords(pt);
            setHazardModalOpen(true);
          }}
          onOpenNavAI={() => setNavAIOpen(true)}
          weatherCode={weatherData?.weathercode}
          manualWeatherMode={weatherMode}
          rainSoundEnabled={rainSoundEnabled}
          windshieldGlass={windshieldGlass}
          onToast={addToast}
          previewAlternateRoute={alternateRoutePrompt?.alternateRoute}
        />
      </main>

      {/* Unified Left Command Dock */}
      {!navigationMode && (
        <SidebarDock
          navAiApiKey={navAiApiKey}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isCollapsed={isDockCollapsed}
          setIsCollapsed={setIsDockCollapsed}
          // Route Props
          startQuery={startQuery}
          setStartQuery={setStartQuery}
          endQuery={endQuery}
          setEndQuery={setEndQuery}
          startCoords={startCoords}
          setStartCoords={setStartCoords}
          endCoords={endCoords}
          setEndCoords={setEndCoords}
          routeWaypoints={routeWaypoints}
          onRemoveWaypoint={handleRemoveWaypoint}
          onUseGps={handleUseGps}
          locatingGps={locatingGps}
          onSwap={handleSwap}
          startSuggestions={startSuggestions}
          onSelectSuggestion={handleSelectSuggestion}
          onResolveRoute={handleResolveRoute}
          routing={routing}
          routingError={routingError}
          routeResults={routeResults}
          selectedRouteIndex={selectedRouteIndex}
          setSelectedRouteIndex={setSelectedRouteIndex}
          onClearRoute={handleClearRoute}
          savedPlaces={savedPlaces}
          savedRoutes={savedRoutes}
          onSaveLocation={handleSaveLocation}
          onAddWaypoint={handleAddWaypoint}
          onSelectSavedPlace={handleSelectSavedPlace}
          onDeleteSavedPlace={handleDeleteSavedPlace}
          onSaveRoute={handleSaveRoute}
          onLoadSavedRoute={handleLoadSavedRoute}
          onDeleteSavedRoute={handleDeleteSavedRoute}
          onStartNavigation={() => setNavigationMode(true)}
          onOpenSafetyAudit={(route, s, e) => {
            setSafetyAuditData({ route, startName: s, endName: e });
            setSafetyAuditOpen(true);
            playSound('click');
          }}
          // Hazard Feed Props
          onFocusHazard={(coords) => {
            if (window.__naviguard_focus) window.__naviguard_focus(coords);
          }}
          onOpenReport={() => {
            setModalCoords(null);
            setHazardModalOpen(true);
          }}
          // Weather Props
          weatherData={weatherData}
          weatherMode={weatherMode}
          setWeatherMode={setWeatherMode}
          rainSoundEnabled={rainSoundEnabled}
          setRainSoundEnabled={setRainSoundEnabled}
          windshieldGlass={windshieldGlass}
          setWindshieldGlass={setWindshieldGlass}
          // Emergency Haven Props
          userCoords={userLocation}
          emergencyPlaces={emergencyPlaces}
          emergencyLoading={emergencyLoading}
          emergencyError={emergencyError}
          selectedHavenType={selectedHavenType}
          setSelectedHavenType={setSelectedHavenType}
          onSelectEmergencyDestination={handleSelectEmergencyDestination}
          onToast={addToast}
          onOpenNavAIModal={() => setNavAIOpen(true)}
        />
      )}

      {/* Hazard Reporting Modal */}
      <HazardModal
        isOpen={hazardModalOpen}
        onClose={() => setHazardModalOpen(false)}
        initialCoords={modalCoords}
        onToast={addToast}
        onHazardCreated={handleHazardCreated}
      />

      {/* Route Safety & Environmental Inspector Modal */}
      <RouteSafetyInspectorModal
        isOpen={safetyAuditOpen}
        onClose={() => setSafetyAuditOpen(false)}
        route={safetyAuditData?.route}
        startName={safetyAuditData?.startName}
        endName={safetyAuditData?.endName}
        hazards={hazards}
        onToast={addToast}
      />


      {/* NavAI Dedicated Real-Time Route Copilot */}
      <NavAIChatModal
        geminiKey={navAiApiKey}
        onGeminiKeyChange={setNavAiApiKey}
        isOpen={navAIOpen}
        onClose={() => setNavAIOpen(false)}
        route={routeResults[selectedRouteIndex]}
        startQuery={startQuery}
        endQuery={endQuery}
        weatherData={weatherData}
        activeHazardsList={hazards}
        onStartNavigation={() => {
          setNavigationMode(true);
          setNavAIOpen(false);
        }}
        onOpenSafetyAudit={(route, s, e) => {
          setSafetyAuditData({ route, startName: s, endName: e });
          setSafetyAuditOpen(true);
        }}
        onFocusHazard={(coords) => {
          if (window.__naviguard_focus) window.__naviguard_focus(coords);
        }}
      />


      {/* Alternate Route Detour Prompt Modal */}
      <AlternateRoutePromptModal
        isOpen={Boolean(alternateRoutePrompt)}
        hazard={alternateRoutePrompt?.hazard}
        currentRoute={alternateRoutePrompt?.currentRoute}
        alternateRoute={alternateRoutePrompt?.alternateRoute}
        onAcceptDetour={handleAcceptAlternateDetour}
        onKeepCurrentRoute={handleKeepCurrentRoute}
      />

      {/* Toast System */}
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
