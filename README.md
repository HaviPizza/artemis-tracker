# Artemis II Tracker

A browser-based tracker for the Artemis II mission built with HTML, JavaScript, and the Canvas API. It shows Orion's current position by interpolating against a pre-processed NASA ephemeris dataset using the current system time. There are no live APIs, the position is only as accurate as the trajectory data on file.

![Screenshot](images/screenshot01.png)

## Overview

- **Position interpolation** - Orion's location is computed by linear interpolation between state vectors from the NASA OEM ephemeris file, using the current time as input.
- **3D to 2D projection** - The trajectory vectors are in Earth-centered EME2000 coordinates (km). The orbital plane is derived from two points on the trajectory and everything is projected down to 2D. The view is then rotated so the Moon appears on the right side of the screen.
- **Moon position** - Calculated in real time using the Meeus Chapter 47 algorithm.
- **True-scale bodies** - Earth and Moon are rendered at their correct relative sizes based on the pixel-per-km scale of the current view. Tunable via `BODY_SCALE` in `renderer.js` where `1.0` is true scale.
- **HUD** - Shows MET (Mission Elapsed Time), current mission phase, distance to Earth/Moon, and speed (all Earth-centered inertial).
- **Trajectory** - Full path drawn from the ephemeris data, with the travelled portion highlighted. A dashed line connects Earth to the first data point to indicate the ascent gap.
- **Moon arc** - The Moon's orbital path across the mission window is pre-computed hourly and shown as a reference.

## Project structure

```
index.html               - Main page and HUD layout
js/
  renderer.js            - Canvas drawing, HUD updates, body scaling
  ephemeris.js           - Trajectory interpolation, moon position (Meeus), projection
scripts/
  process-ephemeris.js   - Converts a NASA OEM .asc file into JSON
data/
  orion.json             - Processed trajectory data
```
## Data
The trajectory data (data/orion.json) has been processed from the ephemeris file found [here](https://www.nasa.gov/missions/artemis/artemis-2/track-nasas-artemis-ii-mission-in-real-time/) using the script in this project:

```
node scripts/process-ephemeris.js path/to/ephemeris.asc data/orion.json
```

The script downsamples to ~10-minute intervals and outputs the state vectors as compact JSON.

## Running locally

1. Serve the project from its root directory:
   ```
   python3 -m http.server 8080 --directory /path/to/artemis
   ```
2. Open `http://localhost:8080`
