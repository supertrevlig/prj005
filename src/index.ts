/**
 * Every game file is a static asset, so Cloudflare serves the maze, styles and
 * scripts directly from the edge cache without invoking this Worker. Only
 * requests that match no asset ever reach here.
 */
export default {
	fetch(request: Request): Response {
		const { pathname } = new URL(request.url);

		return new Response(`Not found: ${pathname}`, {
			status: 404,
			headers: {
				"content-type": "text/plain; charset=utf-8",
				"cache-control": "no-store",
				"x-content-type-options": "nosniff",
			},
		});
	},
} satisfies ExportedHandler;
