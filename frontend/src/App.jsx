import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import Home from "./components/Home.jsx";
import Sidebar from "./components/Sidebar.jsx";

// The map library is large, so the start page does not wait for it.
const MapView = lazy(() => import("./components/MapView.jsx"));

/** The map has its own address, so the browser's Back button returns to the start page. */
function useOnMap() {
  const [onMap, setOnMap] = useState(() => window.location.hash === "#map");
  useEffect(() => {
    const update = () => setOnMap(window.location.hash === "#map");
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return onMap;
}

export default function App() {
  const onMap = useOnMap();
  const [trip, setTrip] = useState("today"); // when the visitor is going
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState(null);
  const [stateName, setStateName] = useState(null);
  const [districtId, setDistrictId] = useState(null);
  const [boundary, setBoundary] = useState(null);
  const [point, setPoint] = useState(null); // { lat, lon, name? }
  const [result, setResult] = useState(null);
  const [hours, setHours] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const request = useRef(null); // the running analysis, so a newer one can cancel it

  const loadCatalog = useCallback(() => {
    const controller = new AbortController();
    setCatalogError(null);
    api
      .districts(controller.signal)
      .then(setCatalog)
      .catch((e) => e.name !== "AbortError" && setCatalogError(e.message));
    return () => controller.abort();
  }, []);
  useEffect(loadCatalog, [loadCatalog]);

  // Draw the outline whenever the district changes, however it was chosen.
  useEffect(() => {
    setBoundary(null);
    if (!districtId) return undefined;
    const controller = new AbortController();
    api
      .boundary(districtId, controller.signal)
      .then(setBoundary)
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => controller.abort();
  }, [districtId]);

  const clearPoint = useCallback(() => {
    request.current?.abort();
    setPoint(null);
    setResult(null);
    setHours(null);
    setError(null);
    setLoading(false);
  }, []);

  const analyze = useCallback(
    async (lat, lon, name) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setPoint({ lat, lon, name });
      setResult(null);
      setHours(null);
      setError(null);
      setLoading(true);
      try {
        const analysis = await api.analyze(lat, lon, districtId, controller.signal);
        if (controller.signal.aborted) return;
        setResult(analysis);
        if (analysis.district) {
          // A click in a neighbouring district moves the selection there.
          setStateName(analysis.district.state);
          setDistrictId(analysis.district.id);
        }
        const past = await api.history(lat, lon, controller.signal).catch(() => null);
        if (!controller.signal.aborted) setHours(past);
      } catch (e) {
        if (e.name !== "AbortError") setError(e.message);
      } finally {
        if (request.current === controller) setLoading(false);
      }
    },
    [districtId],
  );

  const chooseState = (name) => {
    clearPoint();
    setStateName(name);
    setDistrictId(null);
  };
  const chooseDistrict = (id) => {
    clearPoint();
    setDistrictId(id);
  };

  const pickDistrict = ({ id, state }) => {
    clearPoint();
    setStateName(state);
    setDistrictId(id);
    window.location.hash = "map";
  };

  if (!onMap) {
    return (
      <Home
        count={catalog && !catalog.is_sample ? catalog.count : null}
        trip={trip}
        onTrip={setTrip}
        onSelect={(lat, lon, name) => {
          analyze(lat, lon, name);
          window.location.hash = "map";
        }}
        onDistrict={pickDistrict}
        onMap={() => {
          chooseState(null);
          window.location.hash = "map";
        }}
      />
    );
  }

  return (
    <div className="relative h-full overflow-hidden">
      <main className="absolute inset-0">
        <Suspense fallback={null}>
          <MapView
            boundary={boundary}
            point={point}
            result={result}
            loading={loading}
            onPick={analyze}
          />
        </Suspense>
      </main>
      <Sidebar
        catalog={catalog}
        catalogError={catalogError}
        onRetryCatalog={loadCatalog}
        stateName={stateName}
        districtId={districtId}
        boundary={boundary}
        trip={trip}
        point={point}
        result={result}
        hours={hours}
        loading={loading}
        error={error}
        onState={chooseState}
        onDistrict={chooseDistrict}
        onPickDistrict={pickDistrict}
        onAnalyze={analyze}
        onClear={clearPoint}
      />
    </div>
  );
}
