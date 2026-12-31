# Drone race simulator

A simulated quadrotor flies itself through natural gaps in a desert mountain, in gusty wind, using only noisy sensors. Hitting the rock damages it, and it learns from races it fails. The app opens with every setting at its worst. The browser app and the headless tests run the same flight code. No build step and no packages to install.

**[Fly it in your browser](https://tanyaisharma.github.io/drone-race-simulator/)**

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8123

Then visit http://localhost:8123. The page works offline: three.js r128 is kept in `vendor/three-r128`, under its own MIT licence. The font, Hanken Grotesk, is in `vendor/hanken-grotesk` under the SIL Open Font License.

Run the tests (Node if installed, otherwise the JavaScript engine built into macOS):

    ./tests/run.sh

## How it works

| File | Role |
| --- | --- |
| `sim/vehicle.js` | Truth: rigid body with RK4 at 500 Hz, motor lag and mismatch, drag, wind, gusts, sensor models and their delays |
| `sim/ekf.js` | 19-state error-state Kalman filter, 250 Hz prediction, chi-square outlier rejection, late readings matched to past states |
| `sim/filters.js` | Seven other filters that can take the Kalman filter's place |
| `sim/guidance.js` | Courses and the minimum-snap racing line, with optimised segment times |
| `sim/control.js` | Geometric attitude controller, wind estimate from drag, motor mixer |
| `sim/race.js` | Clock, sensor scheduling, gate referee, logging |
| `sim/damage.js` | Contact with solid rock or ground: knocks, wear, scratches, and whether it can take off again |
| `sim/feelers.js` | Distance sensors, and the shift that keeps the path off the rock |
| `sim/learn.js` | Debrief after a failed race, and the lessons the next plan uses |
| `sim/compare.js` | Flies every filter through the same races and tabulates the results; also the app's presets |
| `sim/mountain.js` | The mountain as numbers: a density field that the drone can hit and the 3D view draws |
| `ui/app.js`, `ui/app.css`, `index.html` | Controls, charts, 40-race trials, filter comparison |
| `ui/world.js` | 3D scene, drone, damage marks and cameras |
| `mock-desert/` | An earlier desert design, kept for reference |

**Estimation.** While the drone waits on its pad, the known position and zero speed hold the estimate still. The filter tracks position, velocity, attitude, accelerometer and gyro bias, barometer bias and slow GPS drift. The gate camera measures the vector to a gate at a known position, which corrects position and attitude and exposes the GPS drift. Four radio beacons (ultra-wideband style) at surveyed positions give distances with noise, dropouts and false echoes. Each beacon's fixed offset is measured on the pad before launch.

**Other filters.** All read the same sensors and can be swapped in flight.

- *Unscented Kalman*: the same states, but sends 38 sample points through the real equations instead of using derivatives.
- *Invariant Kalman*: treats attitude, velocity and position error as one move in 3D space (the Lie group SE2(3)), so its equations depend far less on where the estimate is.
- *Ensemble Kalman*: flies 100 copies of the drone with made-up noise, and uses how far they disagree as its uncertainty.
- *LQG*: the extended Kalman filter plus its own steering. A linear quadratic regulator works out the controller's gains from what each error and each effort costs.
- *Robust Kalman*: the same as the Kalman filter, but trusts a reading less the worse it fits, where the original throws it away.
- *Complementary*: follows the motion sensor and moves a fixed share of the way toward every other reading. It keeps no measure of its own uncertainty.
- *Particle*: 1000 weighted guesses at position, velocity and acceleration error. Attitude comes from a complementary filter.

**Sensor delay.** Off by default. The `delay` setting (a slider in the app) scales how late each reading reaches the filter. The filter knows when each reading was taken: it runs its motion back to that moment, compares there, and corrects the present. The Kalman, LQG and robust filters do this inside their own equations; for the others the reading is first brought up to date by the motion since. Set `allowDelay: false` to make it treat every reading as current. The motion sensor is late too, so the controller takes the motor commands sent since its last reading and flies them through the equations of motion to work out where the drone is now. The filter errors below do not include that last step.

**Bad conditions.** Three things keep the drone flying when everything is at its worst:

- *Self-check*: still on its pad, it measures the scatter of its motion sensor. If that is far from the datasheet, it tells the filter how noisy the sensors really are. It assumes the other sensors are worse by the same factor, which is how the simulator makes them worse. Set `check: false` to switch this off.
- *Distance sensors*: 24 beams reach 8 m in every direction. Where the path ahead would pass too close to an echo, the path shifts by the least that keeps it clear, and the drone slows if it is still tight. These need the mountain, and can be switched off in the app.
- *Safe speed*: in the mountain, with sensors more than about 8 times noisier than normal, it flies the same path more slowly, at up to 160 m/s divided by the noise factor. That is about 6 m/s with everything at maximum, whatever the pace setting asks for.

**When a flight ends.** Flying into the ground is a crash, however gentle. So is going more than 15 m beyond the farthest point of the planned path, measured from the middle of the course. A drone knocked down by rock may still land and take off again, as described under Damage.

**Guidance.** Segments are 7th-order polynomials, continuous through the 6th derivative. A coordinate search shortens the segment times; a uniform slow-down then enforces thrust, speed and body-rate limits, including the thrust needed to beat drag, with some kept in reserve for corrections. If the drone falls behind, the plan waits for it.

**Learning.** After a failed race the drone works out which gate went wrong, by how much, and whether it misjudged its position or was pushed off its line. It keeps two kinds of lesson and flies again, up to six tries:

- *Aim*, per gate passage: aim off to cancel the miss, up to 2 m each way. This fits the race it came from, where the same errors come back.
- *Care*, per gate: slow down where it was pushed off its line. This is kept for new seeds on the same course and settings.

This is trial-and-error correction (iterative learning control), not a neural network. The debrief uses the true position, as a crash site would show it; in flight the drone has only its sensors. The checkbox under the seed switches learning off, and the button below it clears what was learned.

**Damage.** A race given `rock`, a function that says where solid ground is, lets the drone hit it. The app does this, using `sim/mountain.js`. Races without it, such as the ones behind the tables below, are flown through plain 2 m square gates and end when the drone clips one.

- A knock pushes the drone off its path and is felt by its motion sensor. Blades wear with contact and snap when hit hard. Worn rotors lift less and shake the motion sensor. Harder knocks can stop a motor, break the gate camera or break the frame.
- Each scrape leaves a mark on the part of the shell that touched.
- When it tips over or loses a rotor it cuts its motors and falls. Once still, it checks whether every rotor can lift a quarter of its weight with 35% to spare, whether the frame is sound, and whether there is a clear way back. If so it rolls upright, climbs back to its line and flies on. If not, the race is over.
- The drone meets the rock at the size it is drawn, twice its real size. The strengths of the parts are estimates, not measurements, and are set at the top of `sim/damage.js`.

**Control.** Position error sets a desired acceleration, which sets thrust and attitude. Planned jerk feeds the body rates forward. The accelerometer minus expected motor thrust gives drag, and drag gives the wind to lean against.

## Results

### The app's presets

Through the mountain on Paddock, with learning, up to six tries each. Seeds 201 to 206, also flown by the tests, so results can shift a little when the flight code changes.

| Preset | Finished first time | Finished after learning |
| --- | --- | --- |
| Everything maxed: pace 2.2x, wind 16, gusts 14, noise 5x, sensors 5x worse again, delay 4x | 5 of 6 | 6 of 6 |
| Storm: pace, wind, gusts and delay at maximum | 6 of 6 | 6 of 6 |
| Bad sensors: Storm with 15x noise | 6 of 6 | 6 of 6 |
| Lost signals: Storm with 6x noise, no camera or beacons | 3 of 6 | 5 of 6 |
| No GPS or camera: Storm with 3x noise | 6 of 6 | 6 of 6 |
| No position signals: no GPS, camera or beacons, no delay | 3 of 6 | 5 of 6 |
| Good conditions: normal pace, wind 2, gusts 1, half the usual noise, every sensor | 6 of 6 | 6 of 6 |

With everything at maximum, on seeds 101 to 124 shared across the four courses, LQG finished 24 of 24 races, 16 of them first time, and the extended Kalman filter 22, with 9 first time. That is why the presets steer with LQG. The complementary and particle filters fail all of these races: at 25 times normal noise their fixed settings no longer fit.

### Plain gates

The tables from here on use plain gates, not the mountain.

Clean races out of 100: 25 on each course, 2 laps, seeds 701 to 725, none of which were used for tuning.

| Case | Clean races | Filter position error (RMS) |
| --- | --- | --- |
| Default settings | 100 | 4 cm |
| Noise, pace, wind and gusts all at maximum | 95 | 19 cm |
| Gate camera off, 3x noise | 100 | 17 cm |
| Gate camera off, 5x noise | 96 | 28 cm |
| Gate camera off, everything at maximum | 88 | 28 cm |
| Gate camera and radio beacons off, 3x noise | 53 | 51 cm |

Learning from failure, on the same 100 races, by number of tries:

| Case | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- | --- |
| Gate camera off, everything at maximum | 88 | 98 | 100 | 100 | 100 | 100 |
| Gate camera and radio beacons off, 3x noise | 53 | 78 | 87 | 95 | 98 | 98 |
| Raw GPS, no filter | 0 | 0 | 0 | 0 | 0 | 0 |

A retry repeats the same seed, so most of this gain is the drone learning that one race. To see what carries over, it learned on seeds 1 to 30 of each fixed course and then flew 120 races it had never seen (seeds 701 to 740), one try each. With everything at maximum and the camera off, clean races rose from 104 to 113, and races took 4 to 6% longer. With the camera and beacons off they stayed at 61, because drift differs in every race. Raw GPS errors are different on every try, so there is nothing steady to learn.

The gate camera and the beacons back each other up. With both off, nothing corrects slow GPS drift, so with poor sensors the error approaches the size of the gate opening. Steering on raw GPS, or on the motion sensor alone, loses nearly every race. Raw GPS mode with GPS switched off has no fix to steer by, so the drone stays on its pad.

## Comparing filters

In the app, open Trials and choose "All filters" to fly them through the mountain. For plain gates, use Node with any settings from `G.defaults`:

    node tests/compare.js 25 noise=5 camera=false

Clean races out of 100, and filter position error, on the same courses and seeds as above:

| Filter | Default settings | Noise, pace, wind and gusts all at maximum | Gate camera off, 5x noise | Sensors 3x worse than the filter is told |
| --- | --- | --- | --- | --- |
| Extended Kalman | 100, 4 cm | 96, 19 cm | 96, 28 cm | 100, 11 cm |
| Unscented Kalman | 100, 4 cm | 96, 19 cm | 97, 28 cm | 100, 11 cm |
| Invariant Kalman | 100, 4 cm | 95, 19 cm | 96, 28 cm | 100, 11 cm |
| Ensemble Kalman | 100, 4 cm | 95, 21 cm | 92, 30 cm | 100, 13 cm |
| LQG | 100, 4 cm | 92, 19 cm | 96, 28 cm | 100, 12 cm |
| Robust Kalman | 100, 4 cm | 94, 19 cm | 97, 28 cm | 100, 12 cm |
| Complementary | 100, 16 cm | 62, 34 cm | 79, 38 cm | 98, 26 cm |
| Particle | 100, 6 cm | 80, 32 cm | 92, 33 cm | 100, 19 cm |

While the filter knows how noisy its sensors are, all the Kalman variants are close, and ahead of the complementary and particle filters. Sensors worse than the datasheet no longer separate them, because the self-check on the pad finds out. With `check: false`, most filters reject good readings as outliers and drift, and the robust one keeps flying.

LQG estimates position as the extended filter does. What changes is the flying: it holds the line to 5.8 cm instead of 6.8 cm at default settings, but turns harder, and loses a few more races with everything at maximum. The invariant filter's strength is recovering from a badly wrong starting attitude, which these races never have, because the drone starts from a surveyed pad.

### Sensor delay

These delays, in `G.sensorDelay`, are **guesses**, not measurements of a real drone. GPS follows the default in the PX4 autopilot; the rest are round numbers. Arrivals wait for the next 4 ms flight software tick.

| At 1x | Motion sensor | Compass | Radio beacons | Barometer | Gate camera | GPS |
| --- | --- | --- | --- | --- | --- | --- |
| Delay (guessed) | 4 ms | 10 ms | 15 ms | 20 ms | 40 ms | 110 ms |

Clean races out of 100, same seeds and courses as above, with filter position error (RMS). "Maximum" is noise, pace, wind and gusts all at maximum.

| Delay | Default, allowed for | Default, ignored | Maximum, allowed for | Maximum, ignored |
| --- | --- | --- | --- | --- |
| None | 100 (4 cm) | 100 (4 cm) | 95 (19 cm) | 95 (19 cm) |
| 0.5x | not run | 100 (17 cm) | not run | 92 (30 cm) |
| 1x | 100 (6 cm) | 94 (30 cm) | 92 (20 cm) | 73 (49 cm) |
| 1.5x | not run | 19 (53 cm) | not run | 41 (66 cm) |
| 2x | 100 (10 cm) | 3 (67 cm) | 93 (24 cm) | 13 (77 cm) |
| 3x | 100 (14 cm) | 0 (diverges) | 88 (27 cm) | 0 (98 cm) |
| 4x | 100 (19 cm) | not run | 86 (31 cm) | not run |

A filter that ignores delay reports far more confidence than it has earned. When delay is allowed for, most of the added error is the uncorrected motion sensor delay, which the controller makes up for from its own motor commands.

## Simplifications

- The drone's own model of its motors, mass and drag matches the simulated drone, apart from a 3% mismatch between motors. A real drone would know itself less well, so real results would be worse.
- The distance sensors' 8 m range, 2 cm noise and 24 beams are round numbers, not those of a real product.
- Gate and beacon positions are known, and so is which gate the camera sees; there is no image processing.
- Sensor delay is off by default. When on, it is fixed for each sensor, with no jitter, and its values are guesses. The filter is told the correct delays, and the correct noise levels unless "Sensors worse than expected" is raised, when it has to measure them on the pad.
- Drag is the same in every direction. There is no ground effect, propeller wash or battery sag.
- The drone is drawn at twice its real size. Gate contact uses the real 15 cm radius.
