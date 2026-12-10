# Labyrinth

A minimalist maze game served from the edge as a Cloudflare Worker.

**Play the live game: [prj005.supertrevlig.workers.dev](https://prj005.supertrevlig.workers.dev)**

Guide the glowing dot through a procedurally generated maze and reach the pink
beacon. Every completed maze unlocks a larger one, with a new layout each time.

## How to play

- **Arrow keys** or **W A S D** to move.
- Reach the pink beacon to clear the level.
- **R** generates a fresh maze at the current level.
- On touch devices, swipe the maze or use the on-screen directional pad.

## Development

Built with TypeScript, Vite+, and the Cloudflare `cf` CLI.

```sh
npm install
npm run dev       # start the local dev server
npm run check     # format, lint, and typecheck
npm test          # run the test suite
npm run build     # produce the deployable build output
npm run deploy    # build and deploy with cf
```

## Architecture

The game itself is entirely client-side. Vite builds `index.html`, the
stylesheet, the game scripts, and the favicon as static assets. Cloudflare's
assets layer serves those files directly, and `runWorkerFirst` is disabled, so
the Worker is never invoked for a request that matches an asset. The small
TypeScript Worker in `src/index.ts` only handles unmatched routes with a 404.

Maze generation lives in `src/client/maze.ts` as a framework-free module, which
keeps it easy to unit test. Tests cover perfect-maze structure, wall symmetry,
determinism, goal placement, and the Worker fallback.
