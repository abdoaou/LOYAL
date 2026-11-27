# Motion assets

Every file under `apps/web/public/motion/` was written for this project. Nothing is hotlinked, and none of these files are a GIF.

The JSON files are empty Lottie documents (version 5.7.4, no layers). They are placeholders so a later clip has a stable path. The animations a visitor sees are CSS and SVG in the landing components. License for each placeholder: original work, same terms as the rest of this repository.

| File | What would replace the code | License |
| --- | --- | --- |
| `/motion/hero-stamp-fill.json` | The ink ring in `Ripple` | Original |
| `/motion/notification-loop.json` | The lock-screen note loop | Original |
| `/motion/scanner-sweep.json` | The scanner sweep | Original |
| `/motion/confetti-reward.json` | The reward burst | Original |
| `/motion/lock-snap.json` | The trust lock | Original |
| `/motion/map-ping.json` | The map ping | Original |

No WebM or MP4 clip is in the repo. A finished clip would be added as a pair, for example `hero-stamp-fill.webm` and `hero-stamp-fill.mp4`, and only after its license is known.

Libraries used by the landing motion, and the license printed in each package:

- `framer-motion` — MIT
- `lenis` — MIT
- `gsap` — GSAP standard no-charge license (https://gsap.com/standard-license)
