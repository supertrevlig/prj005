import { MazeGame } from "./game";
import type { Direction } from "./maze";
import "./style.css";

function requireElement<T extends Element>(selector: string): T {
	const element = document.querySelector<T>(selector);
	if (element === null) {
		throw new Error(`Missing required element: ${selector}`);
	}
	return element;
}

const game = new MazeGame({
	canvas: requireElement<HTMLCanvasElement>("#maze"),
	level: requireElement("#stat-level"),
	moves: requireElement("#stat-moves"),
	time: requireElement("#stat-time"),
	banner: requireElement("#banner"),
	bannerKicker: requireElement("#banner-kicker"),
	bannerDetail: requireElement("#banner-detail"),
	live: requireElement("#live"),
});

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-dir]")) {
	button.addEventListener("click", () => {
		const direction = button.dataset.dir;
		if (direction !== undefined) {
			game.enqueue(direction as Direction);
		}
	});
}

requireElement<HTMLButtonElement>("#restart").addEventListener("click", () => {
	game.restart();
});

game.start();
