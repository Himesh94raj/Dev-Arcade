# Dev Arcade

Three projects you can try, inspect, and test. The browser projects have no accounts or external dependencies. TaskRelay is a local Java CLI.

| Project | Start here | Engineering behind it |
| --- | --- | --- |
| **Neon Orbit** | [Source and controls](neon-orbit/) | Orbital lane switching, collision detection, progression, and a local best score |
| **RouteLab** | [Source and algorithm notes](route-lab/) | Dijkstra and A* with an interactive graph, link closures, and trace playback |
| **TaskRelay** | [Source and terminal demo](task-relay/) | Durable job queue, retry limits, lease recovery, and replay protection |

The [Dev Arcade site](https://himesh94raj.github.io/Dev-Arcade/) opens both browser projects from a single menu. For local browser play, run `python -m http.server 8000` in the root and visit `http://localhost:8000`. Check each project’s README for controls, Java commands, tests, and limitations.
