# RouteLab

RouteLab is an interactive pathfinding atlas for **Juniper Campus**, a fictional 19-stop walking network. Run A* or Dijkstra one station at a time, close links, and compare the shortest travel time and the number of explored stops. Everything runs locally in the browser, with no dependencies or map service.

## Run

From this folder:

```text
python -m http.server 8000
```

Open [localhost:8000](http://localhost:8000). The files also work as-is on GitHub Pages. A local HTTP server is needed because the browser loads JavaScript modules.

- **Play search** advances through the algorithm. **Step** settles one station. The finished route lights up on the map.
- Tap a map station to set the destination, or use the two selectors and swap button.
- **Network closures** opens a list of independent link toggles and enables clicking lines on the map. **Try a detour** closes two central connections.
- **Space** plays or pauses when focus is not on another control. **Right Arrow** steps forward. All controls also work by touch. On narrow screens the map scrolls horizontally. With reduced motion enabled, Play skips to the result; Step remains available.

## Implementation

The graph has positive travel times in minutes. Dijkstra prioritizes the best known cost from the origin. A* adds a lower-bound estimate: straight-line distance to the target times the smallest minutes-per-coordinate-unit ratio among all edges. The distance triangle inequality makes that heuristic consistent, including when links are closed. Both algorithms therefore find the same minimum cost; a tie can produce different equal-cost routes. A* can settle fewer stations because its estimate points it toward the destination.

For this small educational graph, a sorted set of frontier nodes keeps the source easy to read. A larger network should use a priority queue. The replay and algorithm share the same sequence of settled nodes; the final route is reconstructed from predecessor links.

## Test

```text
node --test graph.test.mjs
```

The tests check cost and path integrity for every origin/destination pair on three closure configurations, plus disconnected stations and zero-length routes.
