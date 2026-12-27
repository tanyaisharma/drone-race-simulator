# Drone race simulator

A simulated quadrotor flies itself through race gates in gusty wind, using only noisy sensors. The browser viewer and the headless tests run the same flight code. No build step and no packages to install.

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8123

Then visit http://localhost:8123. The page loads three.js and a font from the web.

Run the tests (Node if installed, otherwise the JavaScript engine built into macOS):

    ./tests/run.sh

## How it works

| File | Role |
| --- | --- |
| `sim/vehicle.js` | Truth: rigid body with RK4 at 500 Hz, motor lag and mismatch, drag, wind, gusts, sensor models |
| `sim/ekf.js` | 19-state error-state Kalman filter, 250 Hz prediction, chi-square outlier rejection |
| `sim/guidance.js` | Courses and the minimum-snap racing line, with optimised segment times |
| `sim/control.js` | Geometric attitude controller, wind estimate from drag, motor mixer |
| `sim/race.js` | Clock, sensor scheduling, gate referee, logging |
| `viewer.js`, `index.html` | 3D view, controls, charts, 40-race batch |

**Estimation.** While the drone waits on its pad, the known position and zero speed hold the estimate still. The filter tracks position, velocity, attitude, accelerometer and gyro bias, barometer bias and slow GPS drift. The gate camera measures the vector to a gate at a known position, which corrects position and attitude and exposes the GPS drift.

**Guidance.** Segments are 7th-order polynomials, continuous through the 6th derivative. A coordinate search shortens the segment times; a uniform slow-down then enforces thrust, speed and body-rate limits, including the thrust needed to beat drag, with some kept in reserve for corrections. If the drone falls behind, the plan waits for it.

**Control.** Position error sets a desired acceleration, which sets thrust and attitude. Planned jerk feeds the body rates forward. The accelerometer minus expected motor thrust gives drag, and drag gives the wind to lean against.

## Results

Clean races out of 100: 25 on each course, 2 laps, seeds 501 to 525, none of which were used for tuning.

| Case | Clean races | Filter position error (RMS) |
| --- | --- | --- |
| Default settings | 100 | 5 cm |
| 5x sensor noise | 100 | 24 cm |
| 2.2x pace | 100 | 5 cm |
| Noise, pace, wind and gusts all at maximum | 95 | 24 cm |
| Gate camera off with 3x noise | 48 | 49 cm |

Without the camera nothing corrects slow GPS drift, so with poor sensors the error approaches the size of the gate opening. Steering on raw GPS or on the motion sensor alone fails every race in the test suite.

## Simplifications

- Gate positions and which gate the camera sees are known; there is no image processing.
- Sensors have no delay, and the filter is told the correct noise levels.
- Drag is the same in every direction. There is no ground effect, propeller wash or battery sag.
- The drone is drawn at twice its real size. Gate contact uses the real 15 cm radius.
