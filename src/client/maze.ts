export type Direction = "up" | "down" | "left" | "right";

/** Bitmask for the walls of a cell. A set bit means the wall is closed. */
export const WALL = {
	up: 1,
	right: 2,
	down: 4,
	left: 8,
} as const;

export const DIRECTIONS: readonly Direction[] = ["up", "right", "down", "left"];

/** Unit vector for each direction, in cell coordinates. */
export const DELTA: Record<Direction, { x: number; y: number }> = {
	up: { x: 0, y: -1 },
	down: { x: 0, y: 1 },
	left: { x: -1, y: 0 },
	right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Direction, Direction> = {
	up: "down",
	down: "up",
	left: "right",
	right: "left",
};

export function oppositeDirection(direction: Direction): Direction {
	return OPPOSITE[direction];
}

export interface Maze {
	readonly cols: number;
	readonly rows: number;
	/** One wall bitmask per cell, row-major. */
	readonly walls: Uint8Array;
	/** Cell index where the player starts. */
	readonly start: number;
	/** Cell index of the goal, always the cell farthest from the start. */
	readonly goal: number;
}

export type RandomSource = () => number;

export function cellIndex(cols: number, x: number, y: number): number {
	return y * cols + x;
}

export function cellX(cols: number, index: number): number {
	return index % cols;
}

export function cellY(cols: number, index: number): number {
	return Math.floor(index / cols);
}

/**
 * Returns the neighbouring cell index in the given direction, or `null` when
 * the neighbour would fall outside the grid.
 */
export function neighborOf(
	cols: number,
	rows: number,
	index: number,
	direction: Direction,
): number | null {
	const x = cellX(cols, index) + DELTA[direction].x;
	const y = cellY(cols, index) + DELTA[direction].y;
	if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
	return cellIndex(cols, x, y);
}

export function isOpen(maze: Maze, index: number, direction: Direction): boolean {
	return (maze.walls[index]! & WALL[direction]) === 0;
}

/**
 * Generates a perfect maze (a spanning tree with no loops) with a randomized
 * depth-first search. The player starts in a random cell and the goal is the
 * cell farthest away from it.
 */
export function generateMaze(cols: number, rows: number, random: RandomSource = Math.random): Maze {
	if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2) {
		throw new RangeError("Maze dimensions must be integers of at least 2x2.");
	}

	const count = cols * rows;
	const walls = new Uint8Array(count).fill(0b1111);
	const visited = new Uint8Array(count);
	const carveStart = Math.floor(random() * count);
	const stack: number[] = [carveStart];
	visited[carveStart] = 1;

	while (stack.length > 0) {
		const current = stack[stack.length - 1]!;
		const options: Array<{ direction: Direction; next: number }> = [];

		for (const direction of DIRECTIONS) {
			const next = neighborOf(cols, rows, current, direction);
			if (next !== null && visited[next] === 0) {
				options.push({ direction, next });
			}
		}

		if (options.length === 0) {
			stack.pop();
			continue;
		}

		const choice = options[Math.floor(random() * options.length)]!;
		walls[current] = walls[current]! & ~WALL[choice.direction];
		walls[choice.next] = walls[choice.next]! & ~WALL[OPPOSITE[choice.direction]];
		visited[choice.next] = 1;
		stack.push(choice.next);
	}

	const start = Math.floor(random() * count);
	const goal = farthestCell(cols, rows, walls, start);

	return { cols, rows, walls, start, goal };
}

/**
 * Finds the cell with the greatest graph distance from `from` using a
 * breadth-first search. Ties resolve to the lowest cell index.
 */
export function farthestCell(cols: number, rows: number, walls: Uint8Array, from: number): number {
	const count = cols * rows;
	const distance = new Int32Array(count).fill(-1);
	const queue = new Int32Array(count);
	let head = 0;
	let tail = 0;

	distance[from] = 0;
	queue[tail++] = from;

	let best = from;
	let bestDistance = 0;

	while (head < tail) {
		const current = queue[head++]!;
		const currentDistance = distance[current]!;

		for (const direction of DIRECTIONS) {
			if ((walls[current]! & WALL[direction]) !== 0) continue;
			const next = neighborOf(cols, rows, current, direction);
			if (next === null || distance[next] !== -1) continue;

			distance[next] = currentDistance + 1;
			if (currentDistance + 1 > bestDistance) {
				best = next;
				bestDistance = currentDistance + 1;
			}
			queue[tail++] = next;
		}
	}

	return best;
}
