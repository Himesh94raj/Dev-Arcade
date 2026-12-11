# Neon Orbit

An offline-friendly orbital courier arcade game. Your ship flies clockwise automatically. Switch between three rings to catch cyan transmitters, dodge orange debris, and keep your clock alive.

- **↑ / W** moves one ring inward; **↓ / S** moves one ring outward.
- **Space** activates a short pulse shield when charged. It adds 50 points to a delivery during the pulse or saves your ship from debris.
- **P / Esc** pauses or resumes. All controls have touch buttons below the arena.
- Deliveries add time. Four deliveries recharge one pulse. Every three consecutive deliveries increases the point multiplier, up to ×5. Every eight encounters increases orbit speed.
- Three debris strikes or a depleted clock end the run. Sound starts muted; best score is kept in that browser only.

## Run locally

From this directory, run a local static server:

    python -m http.server 8000

Open http://localhost:8000. No install, account, assets or network APIs are needed. Use a recent Canvas-capable browser.

## Checks

    node --test engine.test.mjs smoke.test.mjs
    node --check game.mjs

The browser-independent tests use deterministic routes to check lane bounds, delivery and collision outcomes, charge and shield behavior, difficulty progression, pause and timer expiration. The renderer uses a Canvas animation loop and semantic DOM controls so scoring rules can be tested independently of graphics.
