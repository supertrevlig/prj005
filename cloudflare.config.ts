import { defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "prj005",
		compatibilityDate: "2026-12-07",
		entrypoint,
		assets: {
			// Assets are always matched before the Worker, so only unmatched
			// paths invoke it. The game is entirely client-side.
			runWorkerFirst: false,
		},
	},
});
