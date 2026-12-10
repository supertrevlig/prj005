import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

it("returns a 404 for requests that match no static asset", async () => {
	const response = await exports.default.fetch("https://example.com/not-an-asset");

	expect(response.status).toBe(404);
	expect(await response.text()).toBe("Not found: /not-an-asset");
	expect(response.headers.get("x-content-type-options")).toBe("nosniff");
});
