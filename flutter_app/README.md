# BharatPulse for Android and web

This client runs alongside the React project. Both use the FastAPI backend.
Follow the backend setup in [the repository guide](../README.md), then run
`uvicorn main:app --reload` from backend/.

From flutter_app/ run `flutter pub get`, then choose a target.

- Web — `flutter run -d chrome --web-port 5173`. If React already occupies this port, choose another port and allow its origin in the backend.
- Android emulator — `flutter run -d <device-id>`. Find the ID with `flutter devices`. The emulator uses 10.0.2.2 on port 8000.
- Physical phone or production — append `--dart-define=API_BASE_URL=https://your-api-host` to the run or build command. Use HTTPS for release builds. Allow the web origin on the API.

OpenStreetMap is the default. Optionally pass `--dart-define=CARTO_KEY=...` for CARTO tiles. Client keys are visible to users.

## Checks

Run `flutter analyze`, `flutter test`, `flutter build web` and `flutter build apk --debug`.
The Android package ID is a development placeholder. Set a permanent ID and configure signing before publishing.

## First migration increment

Submit a locality search or tap a point to request a footfall estimate. The map shows a 1.5 km circle and nearby places. The results panel shows warnings, counts and IST time.

District selection and outlines, detailed breakdowns, history and typical-day charts, bundled typography, a draggable mobile sheet and release deployment are still pending.
