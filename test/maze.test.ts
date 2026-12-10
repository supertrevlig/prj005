import { describe, expect, it } from "vite-plus/test";
import {
	DIRECTIONS,
	farthestCell,
	generateMaze,
	isOpen,
	neighborOf,
	oppositeDirection,
	WALL,
} from "../src/client/maze.ts";

/** Small deterministic PRNG so maze generation is reproducible in tests. */
function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
	};
}

describe("generateMaze", () => {
	it("creates a grid with a wall mask for every cell", () => {
		const maze = generateMaze(11, 7, seeded(1));

		expect(maze.cols).toBe(11);
		expect(maze.rows).toBe(7);
		expect(maze.walls).toHaveLength(77);
		for (const mask of maze.walls) {
			expect(mask).toBeGreaterThanOrEqual(0);
			expect(mask).toBeLessThanOrEqual(0b1111);
		}
		expect(maze.start).toBeGreaterThanOrEqual(0);
		expect(maze.start).toBeLessThan(77);
		expect(maze.goal).toBeGreaterThanOrEqual(0);
		expect(maze.goal).toBeLessThan(77);
	});

	it("keeps walls consistent between neighbouring cells", () => {
		const maze = generateMaze(15, 9, seeded(2));

		for (let index = 0; index < maze.walls.length; index++) {
			for (const direction of DIRECTIONS) {
				const neighbor = neighborOf(maze.cols, maze.rows, index, direction);
				if (neighbor === null) {
					expect((maze.walls[index]! & WALL[direction]) !== 0).toBe(true);
					continue;
				}
				expect(isOpen(maze, index, direction)).toBe(
					isOpen(maze, neighbor, oppositeDirection(direction)),
				);
			}
		}
	});

	it("is a perfect maze: every cell is reachable with no loops", () => {
		const maze = generateMaze(13, 13, seeded(3));
		const count = maze.cols * maze.rows;
		const distance = new Int32Array(count).fill(-1);
		const queue = [maze.start];
		distance[maze.start] = 0;

		let openEdges = 0;
		for (let index = 0; index < count; index++) {
			for (const direction of ["right", "down"] as const) {
				const neighbor = neighborOf(maze.cols, maze.rows, index, direction);
				if (neighbor !== null && isOpen(maze, index, direction)) openEdges += 1;
			}
		}

		for (let head = 0; head < queue.length; head++) {
			const current = queue[head]!;
			for (const direction of DIRECTIONS) {
				if (!isOpen(maze, current, direction)) continue;
				const neighbor = neighborOf(maze.cols, maze.rows, current, direction);
				if (neighbor !== null && distance[neighbor] === -1) {
					distance[neighbor] = distance[current]! + 1;
					queue.push(neighbor);
				}
			}
		}

		expect(queue).toHaveLength(count);
		expect(distance.includes(-1)).toBe(false);
		expect(openEdges).toBe(count - 1);
	});

	it("places the goal at the farthest cell from the start", () => {
		const maze = generateMaze(17, 11, seeded(4));

		expect(maze.goal).not.toBe(maze.start);
		expect(farthestCell(maze.cols, maze.rows, maze.walls, maze.start)).toBe(maze.goal);
	});

	it("is deterministic for a given random source", () => {
		const first = generateMaze(9, 9, seeded(5));
		const second = generateMaze(9, 9, seeded(5));

		expect(first.start).toBe(second.start);
		expect(first.goal).toBe(second.goal);
		expect(Array.from(first.walls)).toEqual(Array.from(second.walls));
	});

	it("rejects impossible dimensions", () => {
		expect(() => generateMaze(1, 5)).toThrow(RangeError);
		expect(() => generateMaze(5, 1)).toThrow(RangeError);
		expect(() => generateMaze(5.5, 5)).toThrow(RangeError);
	});
});
