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
| `sim/vehicle.js` | Truth: rigid body with RK4 at 500 Hz, motor lag and mismatch, drag, wind, gusts, sensor models and their delays |
| `sim/ekf.js` | 19-state error-state Kalman filter, 250 Hz prediction, chi-square outlier rejection, late readings matched to past states |
| `sim/guidance.js` | Courses and the minimum-snap racing line, with optimised segment times |
| `sim/control.js` | Geometric attitude controller, wind estimate from drag, motor mixer |
| `sim/race.js` | Clock, sensor scheduling, gate referee, logging |
| `viewer.js`, `index.html` | 3D view, controls, charts, 40-race batch |

**Estimation.** While the drone waits on its pad, the known position and zero speed hold the estimate still. The filter tracks position, velocity, attitude, accelerometer and gyro bias, barometer bias and slow GPS drift. The gate camera measures the vector to a gate at a known position, which corrects position and attitude and exposes the GPS drift. Four radio beacons (ultra-wideband style) at surveyed positions give distances with noise, dropouts and false echoes. Each beacon's fixed offset is measured on the pad before launch.

**Sensor delay.** Off by default. The `delay` setting (a slider in the viewer) scales how late each reading reaches the filter. The filter knows when each reading was taken: it runs its motion back to that moment, compares there, and corrects the present. Set `allowDelay: false` to make it treat every reading as current. The motion sensor's own delay is not corrected, so the estimate trails the drone by that much.

**Guidance.** Segments are 7th-order polynomials, continuous through the 6th derivative. A coordinate search shortens the segment times; a uniform slow-down then enforces thrust, speed and body-rate limits, including the thrust needed to beat drag, with some kept in reserve for corrections. If the drone falls behind, the plan waits for it.

**Control.** Position error sets a desired acceleration, which sets thrust and attitude. Planned jerk feeds the body rates forward. The accelerometer minus expected motor thrust gives drag, and drag gives the wind to lean against.

## Results

Clean races out of 100: 25 on each course, 2 laps, seeds 701 to 725, none of which were used for tuning.

| Case | Clean races | Filter position error (RMS) |
| --- | --- | --- |
| Default settings | 100 | 4 cm |
| Noise, pace, wind and gusts all at maximum | 96 | 19 cm |
| Gate camera off, 3x noise | 100 | 17 cm |
| Gate camera off, 5x noise | 96 | 28 cm |
| Gate camera off, everything at maximum | 88 | 27 cm |
| Gate camera and radio beacons off, 3x noise | 53 | 50 cm |

The gate camera and the beacons back each other up. With both off, nothing corrects slow GPS drift, so with poor sensors the error approaches the size of the gate opening. Steering on raw GPS, or on the motion sensor alone, loses nearly every race.

### Sensor delay

These delays, in `G.sensorDelay`, are **guesses**, not measurements of a real drone. GPS follows the default in the PX4 autopilot; the rest are round numbers. Arrivals wait for the next 4 ms flight software tick.

| At 1x | Motion sensor | Compass | Radio beacons | Barometer | Gate camera | GPS |
| --- | --- | --- | --- | --- | --- | --- |
| Delay (guessed) | 4 ms | 10 ms | 15 ms | 20 ms | 40 ms | 110 ms |

Clean races out of 100, same seeds and courses as above, with filter position error (RMS). "Maximum" is noise, pace, wind and gusts all at maximum.

| Delay | Default, allowed for | Default, ignored | Maximum, allowed for | Maximum, ignored |
| --- | --- | --- | --- | --- |
| None | 100 (4 cm) | 100 (4 cm) | 96 (19 cm) | 96 (19 cm) |
| 0.5x | not run | 100 (17 cm) | not run | 92 (30 cm) |
| 1x | 100 (6 cm) | 94 (30 cm) | 93 (21 cm) | 73 (49 cm) |
| 1.5x | not run | 19 (53 cm) | not run | 41 (66 cm) |
| 2x | 100 (10 cm) | 3 (67 cm) | 92 (23 cm) | 13 (77 cm) |
| 3x | 100 (14 cm) | 0 (diverges) | 92 (27 cm) | 0 (98 cm) |
| 4x | 80 (19 cm) | not run | 7 (30 cm) | not run |

A filter that ignores delay reports far more confidence than it has earned. When delay is allowed for, most of the added error is the uncorrected motion sensor delay, and at 4x (16 ms) the default-settings losses are all on the paddock course.

## Simplifications

- Gate and beacon positions are known, and so is which gate the camera sees; there is no image processing.
- Sensor delay is off by default. When on, it is fixed for each sensor, with no jitter, and its values are guesses. The filter is told the correct delays and noise levels.
- Drag is the same in every direction. There is no ground effect, propeller wash or battery sag.
- The drone is drawn at twice its real size. Gate contact uses the real 15 cm radius.
