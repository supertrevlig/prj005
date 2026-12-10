import { DELTA, generateMaze, isOpen, neighborOf, type Direction, type Maze } from "./maze";

const BASE_SIZE = 9;
const LEVEL_STEP = 2;
const MAX_SIZE = 23;
const MOVE_MS = 115;
const BUMP_MS = 220;
const CLEAR_DELAY_MS = 1250;
const QUEUE_LIMIT = 4;

const COLOR = {
	wallTop: "rgba(125, 211, 252, 0.85)",
	wallBottom: "rgba(167, 139, 250, 0.85)",
	wallGlow: "rgba(99, 102, 241, 0.11)",
	wallShadow: "rgba(124, 108, 255, 0.5)",
	wallHighlight: "rgba(240, 249, 255, 0.32)",
	floorGlow: "rgba(56, 189, 248, 0.05)",
	trail: "34, 211, 238",
	player: "34, 211, 238",
	goal: "251, 113, 133",
} as const;

const PARTICLE_COLORS = ["251, 113, 133", "34, 211, 238", "167, 139, 250", "253, 224, 71"] as const;

const KEY_DIRECTIONS: Readonly<Record<string, Direction>> = {
	ArrowUp: "up",
	ArrowDown: "down",
	ArrowLeft: "left",
	ArrowRight: "right",
	w: "up",
	a: "left",
	s: "down",
	d: "right",
};

export interface GameElements {
	canvas: HTMLCanvasElement;
	level: HTMLElement;
	moves: HTMLElement;
	time: HTMLElement;
	banner: HTMLElement;
	bannerKicker: HTMLElement;
	bannerDetail: HTMLElement;
	live: HTMLElement;
}

interface View {
	width: number;
	height: number;
	dpr: number;
}

interface Geometry {
	cell: number;
	originX: number;
	originY: number;
}

interface Point {
	x: number;
	y: number;
}

interface MoveAnimation {
	from: number;
	to: number;
	startedAt: number;
	duration: number;
}

interface TrailMark {
	index: number;
	at: number;
}

interface Bump {
	index: number;
	direction: Direction;
	until: number;
}

interface Particle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	bornAt: number;
	life: number;
	radius: number;
	color: string;
}

type Segment = readonly [number, number, number, number];

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

function formatTime(seconds: number): string {
	const tenths = Math.max(0, Math.floor(seconds * 10) / 10);
	if (tenths < 60) return `${tenths.toFixed(1)}s`;
	const minutes = Math.floor(tenths / 60);
	const rest = Math.floor(tenths % 60);
	return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export class MazeGame {
	private readonly canvas: HTMLCanvasElement;
	private readonly ctx: CanvasRenderingContext2D;
	private readonly elements: GameElements;
	private readonly reducedMotion: boolean;
	private readonly resizeObserver: ResizeObserver;

	private maze: Maze;
	private level = 1;
	private moves = 0;
	private player = 0;
	private queue: Direction[] = [];
	private animation: MoveAnimation | null = null;
	private trail: TrailMark[] = [];
	private particles: Particle[] = [];
	private bump: Bump | null = null;
	private startedAt: number | null = null;
	private finishedAt: number | null = null;
	private clearing = false;
	private clearTimer: number | null = null;
	private hiddenAt: number | null = null;
	private wallLayer: HTMLCanvasElement | null = null;
	private view: View = { width: 0, height: 0, dpr: 1 };
	private lastTimeText = "";
	private pointerStart: Point | null = null;

	constructor(elements: GameElements) {
		const context = elements.canvas.getContext("2d");
		if (context === null) {
			throw new Error("The 2D canvas context is not available.");
		}

		this.elements = elements;
		this.canvas = elements.canvas;
		this.ctx = context;
		this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		this.maze = generateMaze(BASE_SIZE, BASE_SIZE);

		this.resizeObserver = new ResizeObserver(() => this.resize());
		this.resizeObserver.observe(this.canvas);

		window.addEventListener("keydown", this.onKeyDown);
		this.canvas.addEventListener("pointerdown", this.onPointerDown);
		window.addEventListener("pointerup", this.onPointerUp);
		window.addEventListener("pointercancel", this.onPointerCancel);
		document.addEventListener("visibilitychange", this.onVisibilityChange);
	}

	start(): void {
		this.loadLevel(1);
		requestAnimationFrame(this.frame);
	}

	enqueue(direction: Direction): void {
		if (this.clearing) return;
		if (this.queue.length >= QUEUE_LIMIT) return;

		this.queue.push(direction);
		if (this.startedAt === null) {
			this.startedAt = performance.now();
		}
	}

	restart(): void {
		this.cancelClearTimer();
		this.loadLevel(this.level);
	}

	private loadLevel(level: number): void {
		this.level = level;
		const size = Math.min(BASE_SIZE + (level - 1) * LEVEL_STEP, MAX_SIZE);

		this.maze = generateMaze(size, size);
		this.player = this.maze.start;
		this.moves = 0;
		this.queue = [];
		this.animation = null;
		this.trail = [{ index: this.maze.start, at: performance.now() }];
		this.particles = [];
		this.bump = null;
		this.startedAt = null;
		this.finishedAt = null;
		this.clearing = false;
		this.lastTimeText = "";

		this.cancelClearTimer();
		this.hideBanner();
		this.elements.level.textContent = String(this.level);
		this.elements.moves.textContent = "0";
		this.syncTime(performance.now(), true);
		this.buildWalls();
		this.announce(
			`Level ${this.level}. A ${this.maze.cols} by ${this.maze.rows} maze. Use the arrow keys to reach the beacon.`,
		);
	}

	private startMove(direction: Direction, now: number): boolean {
		const target = neighborOf(this.maze.cols, this.maze.rows, this.player, direction);

		if (target === null || !isOpen(this.maze, this.player, direction)) {
			this.bump = { index: this.player, direction, until: now + BUMP_MS };
			return false;
		}

		this.bump = null;
		this.animation = {
			from: this.player,
			to: target,
			startedAt: now,
			duration: this.reducedMotion ? 45 : MOVE_MS,
		};
		this.moves += 1;
		this.elements.moves.textContent = String(this.moves);
		this.trail.push({ index: target, at: now });
		if (this.trail.length > this.maze.cols * this.maze.rows * 2) {
			this.trail.splice(0, this.trail.length - this.maze.cols * this.maze.rows * 2);
		}
		return true;
	}

	private completeLevel(now: number): void {
		if (this.clearing) return;

		this.clearing = true;
		this.finishedAt = now;
		this.queue = [];
		this.bump = null;

		const elapsed = this.elapsedSeconds(now);
		this.spawnBurst(now);
		this.syncTime(now, true);

		this.elements.bannerKicker.textContent = `Level ${this.level}`;
		this.elements.bannerDetail.textContent = `${formatTime(elapsed)} · ${this.moves} ${
			this.moves === 1 ? "move" : "moves"
		}`;
		this.elements.banner.dataset.visible = "true";
		this.elements.banner.setAttribute("aria-hidden", "false");
		this.announce(
			`Beacon reached. Level ${this.level} cleared in ${formatTime(elapsed)} with ${this.moves} moves. Next maze loading.`,
		);

		this.clearTimer = window.setTimeout(
			() => {
				this.clearTimer = null;
				if (this.clearing) this.loadLevel(this.level + 1);
			},
			this.reducedMotion ? 800 : CLEAR_DELAY_MS,
		);
	}

	private cancelClearTimer(): void {
		if (this.clearTimer !== null) {
			window.clearTimeout(this.clearTimer);
			this.clearTimer = null;
		}
	}

	private elapsedSeconds(now: number): number {
		if (this.startedAt === null) return 0;
		return Math.max(0, ((this.finishedAt ?? now) - this.startedAt) / 1000);
	}

	private syncTime(now: number, force = false): void {
		const text = formatTime(this.elapsedSeconds(now));
		if (force || text !== this.lastTimeText) {
			this.lastTimeText = text;
			this.elements.time.textContent = text;
		}
	}

	private announce(message: string): void {
		this.elements.live.textContent = message;
	}

	private hideBanner(): void {
		this.elements.banner.dataset.visible = "false";
		this.elements.banner.setAttribute("aria-hidden", "true");
	}

	private resize(): void {
		const rect = this.canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;

		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.view = { width: rect.width, height: rect.height, dpr };

		const pixelWidth = Math.round(rect.width * dpr);
		const pixelHeight = Math.round(rect.height * dpr);
		if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
		if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;

		this.buildWalls();
	}

	private geometry(): Geometry {
		const { width, height } = this.view;
		const padding = Math.max(10, Math.min(width, height) * 0.042);
		const cell = Math.min(
			(width - padding * 2) / this.maze.cols,
			(height - padding * 2) / this.maze.rows,
		);
		const originX = (width - cell * this.maze.cols) / 2;
		const originY = (height - cell * this.maze.rows) / 2;
		return { cell, originX, originY };
	}

	private cellCenter(index: number, geometry: Geometry): Point {
		const x = index % this.maze.cols;
		const y = Math.floor(index / this.maze.cols);
		return {
			x: geometry.originX + (x + 0.5) * geometry.cell,
			y: geometry.originY + (y + 0.5) * geometry.cell,
		};
	}

	private playerPosition(now: number, geometry: Geometry): Point {
		if (this.animation === null) {
			const center = this.cellCenter(this.player, geometry);
			if (this.bump !== null && now < this.bump.until) {
				const progress = 1 - (this.bump.until - now) / BUMP_MS;
				const nudge = Math.sin(clamp01(progress) * Math.PI) * geometry.cell * 0.13;
				const delta = DELTA[this.bump.direction];
				return { x: center.x + delta.x * nudge, y: center.y + delta.y * nudge };
			}
			return center;
		}

		const from = this.cellCenter(this.animation.from, geometry);
		const to = this.cellCenter(this.animation.to, geometry);
		const progress = clamp01((now - this.animation.startedAt) / this.animation.duration);
		const eased = 1 - Math.pow(1 - progress, 3);
		return {
			x: from.x + (to.x - from.x) * eased,
			y: from.y + (to.y - from.y) * eased,
		};
	}

	private wallSegments(geometry: Geometry): Segment[] {
		const segments: Segment[] = [];
		const { cell, originX, originY } = geometry;

		for (let y = 0; y < this.maze.rows; y++) {
			for (let x = 0; x < this.maze.cols; x++) {
				const walls = this.maze.walls[y * this.maze.cols + x]!;
				const left = originX + x * cell;
				const top = originY + y * cell;

				if ((walls & 0b0001) !== 0) segments.push([left, top, left + cell, top]);
				if ((walls & 0b1000) !== 0) segments.push([left, top, left, top + cell]);

				if (x === this.maze.cols - 1 && (walls & 0b0010) !== 0) {
					segments.push([left + cell, top, left + cell, top + cell]);
				}
				if (y === this.maze.rows - 1 && (walls & 0b0100) !== 0) {
					segments.push([left, top + cell, left + cell, top + cell]);
				}
			}
		}

		return segments;
	}

	private buildWalls(): void {
		const { width, height, dpr } = this.view;
		if (width <= 0 || height <= 0) {
			this.wallLayer = null;
			return;
		}

		const layer = document.createElement("canvas");
		layer.width = Math.max(1, Math.round(width * dpr));
		layer.height = Math.max(1, Math.round(height * dpr));

		const context = layer.getContext("2d");
		if (context === null) return;

		context.scale(dpr, dpr);
		context.lineCap = "round";
		context.lineJoin = "round";

		const geometry = this.geometry();
		const segments = this.wallSegments(geometry);
		const gradient = context.createLinearGradient(
			0,
			geometry.originY,
			0,
			geometry.originY + geometry.cell * this.maze.rows,
		);
		gradient.addColorStop(0, COLOR.wallTop);
		gradient.addColorStop(1, COLOR.wallBottom);

		const passes = [
			{
				width: geometry.cell * 0.3,
				color: COLOR.wallGlow as string | CanvasGradient,
				blur: geometry.cell * 0.6,
				shadow: COLOR.wallShadow,
			},
			{
				width: geometry.cell * 0.095,
				color: gradient as string | CanvasGradient,
				blur: geometry.cell * 0.15,
				shadow: COLOR.wallShadow,
			},
			{
				width: Math.max(1, geometry.cell * 0.02),
				color: COLOR.wallHighlight as string | CanvasGradient,
				blur: 0,
				shadow: "transparent",
			},
		];

		for (const pass of passes) {
			context.beginPath();
			for (const [x1, y1, x2, y2] of segments) {
				context.moveTo(x1, y1);
				context.lineTo(x2, y2);
			}
			context.strokeStyle = pass.color;
			context.lineWidth = pass.width;
			context.shadowColor = pass.shadow;
			context.shadowBlur = pass.blur;
			context.stroke();
		}

		this.wallLayer = layer;
	}

	private spawnBurst(now: number): void {
		const geometry = this.geometry();
		if (geometry.cell <= 0) return;

		const center = this.cellCenter(this.maze.goal, geometry);
		const count = this.reducedMotion ? 14 : 42;

		for (let index = 0; index < count; index++) {
			const angle = Math.random() * Math.PI * 2;
			const speed = geometry.cell * (1.4 + Math.random() * 4.6);
			this.particles.push({
				x: center.x,
				y: center.y,
				vx: Math.cos(angle) * speed,
				vy: Math.sin(angle) * speed,
				bornAt: now,
				life: 550 + Math.random() * 750,
				radius: geometry.cell * (0.025 + Math.random() * 0.05),
				color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)]!,
			});
		}
	}

	private drawTrail(now: number, geometry: Geometry): void {
		const context = this.ctx;

		for (const mark of this.trail) {
			const age = Math.max(0, now - mark.at);
			const recent = Math.exp(-age / 650);
			const alpha = 0.13 + 0.55 * recent;
			const radius = geometry.cell * (0.065 + 0.04 * recent);
			const center = this.cellCenter(mark.index, geometry);

			context.beginPath();
			context.arc(center.x, center.y, radius, 0, Math.PI * 2);
			context.fillStyle = `rgba(${COLOR.trail}, ${alpha.toFixed(3)})`;
			context.fill();
		}
	}

	private drawGoal(now: number, geometry: Geometry): void {
		const context = this.ctx;
		const center = this.cellCenter(this.maze.goal, geometry);
		const pulse = this.reducedMotion ? 0.4 : 0.5 + 0.5 * Math.sin(now / 430);
		const { cell } = geometry;

		const halo = context.createRadialGradient(
			center.x,
			center.y,
			0,
			center.x,
			center.y,
			cell * (1.05 + pulse * 0.15),
		);
		halo.addColorStop(0, `rgba(${COLOR.goal}, ${(0.28 + pulse * 0.12).toFixed(3)})`);
		halo.addColorStop(0.5, `rgba(${COLOR.goal}, ${(0.09 + pulse * 0.04).toFixed(3)})`);
		halo.addColorStop(1, `rgba(${COLOR.goal}, 0)`);
		context.fillStyle = halo;
		context.beginPath();
		context.arc(center.x, center.y, cell * (1.05 + pulse * 0.15), 0, Math.PI * 2);
		context.fill();

		context.beginPath();
		context.arc(center.x, center.y, cell * (0.32 + pulse * 0.09), 0, Math.PI * 2);
		context.strokeStyle = `rgba(${COLOR.goal}, ${(0.5 + pulse * 0.3).toFixed(3)})`;
		context.lineWidth = Math.max(1.2, cell * 0.04);
		context.stroke();

		const core = context.createRadialGradient(
			center.x,
			center.y,
			0,
			center.x,
			center.y,
			cell * 0.2,
		);
		core.addColorStop(0, "#fff5f7");
		core.addColorStop(0.45, "#fb7185");
		core.addColorStop(1, "#e11d48");
		context.beginPath();
		context.arc(center.x, center.y, cell * 0.19, 0, Math.PI * 2);
		context.fillStyle = core;
		context.fill();
	}

	private drawBump(now: number): void {
		const bump = this.bump;
		if (bump === null || this.animation !== null || now >= bump.until) return;

		const geometry = this.geometry();
		const progress = 1 - (bump.until - now) / BUMP_MS;
		const alpha = Math.max(0, 1 - progress);
		const center = this.cellCenter(bump.index, geometry);
		const delta = DELTA[bump.direction];
		const tangent = { x: -delta.y, y: delta.x };
		const x = center.x + delta.x * geometry.cell * 0.5;
		const y = center.y + delta.y * geometry.cell * 0.5;
		const half = geometry.cell * 0.24;

		const context = this.ctx;
		context.save();
		context.beginPath();
		context.moveTo(x - tangent.x * half, y - tangent.y * half);
		context.lineTo(x + tangent.x * half, y + tangent.y * half);
		context.strokeStyle = `rgba(${COLOR.goal}, ${(0.8 * alpha).toFixed(3)})`;
		context.lineWidth = Math.max(2, geometry.cell * 0.07);
		context.lineCap = "round";
		context.shadowColor = `rgba(${COLOR.goal}, 0.9)`;
		context.shadowBlur = geometry.cell * 0.55;
		context.stroke();
		context.restore();
	}

	private drawPlayer(now: number, geometry: Geometry): void {
		const context = this.ctx;
		const position = this.playerPosition(now, geometry);
		const { cell } = geometry;

		const halo = context.createRadialGradient(
			position.x,
			position.y,
			0,
			position.x,
			position.y,
			cell * 0.95,
		);
		halo.addColorStop(0, `rgba(${COLOR.player}, 0.34)`);
		halo.addColorStop(0.55, `rgba(${COLOR.player}, 0.12)`);
		halo.addColorStop(1, `rgba(${COLOR.player}, 0)`);
		context.fillStyle = halo;
		context.beginPath();
		context.arc(position.x, position.y, cell * 0.95, 0, Math.PI * 2);
		context.fill();

		const core = context.createRadialGradient(
			position.x,
			position.y,
			0,
			position.x,
			position.y,
			cell * 0.2,
		);
		core.addColorStop(0, "#ffffff");
		core.addColorStop(0.45, "#a5f3fc");
		core.addColorStop(1, "#0891b2");
		context.beginPath();
		context.arc(position.x, position.y, cell * 0.19, 0, Math.PI * 2);
		context.fillStyle = core;
		context.fill();

		context.beginPath();
		context.arc(position.x - cell * 0.055, position.y - cell * 0.055, cell * 0.045, 0, Math.PI * 2);
		context.fillStyle = "rgba(255, 255, 255, 0.9)";
		context.fill();
	}

	private drawParticles(now: number): void {
		const context = this.ctx;

		for (let index = this.particles.length - 1; index >= 0; index--) {
			const particle = this.particles[index]!;
			const age = now - particle.bornAt;
			if (age >= particle.life) {
				this.particles.splice(index, 1);
				continue;
			}

			const seconds = age / 1000;
			const travel = (1 - Math.exp(-2.2 * seconds)) / 2.2;
			const alpha = 1 - age / particle.life;
			const radius = particle.radius * (0.5 + alpha * 0.8);

			context.beginPath();
			context.arc(
				particle.x + particle.vx * travel,
				particle.y + particle.vy * travel,
				Math.max(0.5, radius),
				0,
				Math.PI * 2,
			);
			context.fillStyle = `rgba(${particle.color}, ${alpha.toFixed(3)})`;
			context.fill();
		}
	}

	private render(now: number): void {
		const { width, height, dpr } = this.view;
		if (width <= 0 || height <= 0) return;

		const context = this.ctx;
		context.setTransform(dpr, 0, 0, dpr, 0, 0);
		context.clearRect(0, 0, width, height);

		const floor = context.createRadialGradient(
			width / 2,
			height / 2,
			0,
			width / 2,
			height / 2,
			Math.max(width, height) * 0.55,
		);
		floor.addColorStop(0, COLOR.floorGlow);
		floor.addColorStop(1, "rgba(56, 189, 248, 0)");
		context.fillStyle = floor;
		context.fillRect(0, 0, width, height);

		if (this.wallLayer !== null) {
			context.drawImage(this.wallLayer, 0, 0, width, height);
		}

		const geometry = this.geometry();
		this.drawTrail(now, geometry);
		this.drawGoal(now, geometry);
		this.drawBump(now);
		this.drawPlayer(now, geometry);
		this.drawParticles(now);
	}

	private update(now: number): void {
		if (this.animation !== null) {
			const animation = this.animation;
			if (now >= animation.startedAt + animation.duration) {
				this.player = animation.to;
				this.animation = null;

				if (this.player === this.maze.goal) {
					this.completeLevel(now);
					return;
				}
			}
		}

		if (this.animation === null && !this.clearing) {
			while (this.queue.length > 0) {
				const direction = this.queue.shift()!;
				if (this.startMove(direction, now)) break;
			}
		}

		this.syncTime(now);
	}

	private readonly frame = (now: number): void => {
		this.update(now);
		this.render(now);
		requestAnimationFrame(this.frame);
	};

	private readonly onKeyDown = (event: KeyboardEvent): void => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;

		const direction = KEY_DIRECTIONS[event.key] ?? KEY_DIRECTIONS[event.key.toLowerCase()];
		if (direction !== undefined) {
			event.preventDefault();
			this.enqueue(direction);
			return;
		}

		if (event.key === "r" || event.key === "R") {
			event.preventDefault();
			this.restart();
		}
	};

	private readonly onPointerDown = (event: PointerEvent): void => {
		this.pointerStart = { x: event.clientX, y: event.clientY };
	};

	private readonly onPointerUp = (event: PointerEvent): void => {
		const start = this.pointerStart;
		this.pointerStart = null;
		if (start === null) return;

		const deltaX = event.clientX - start.x;
		const deltaY = event.clientY - start.y;
		if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 24) return;

		if (Math.abs(deltaX) > Math.abs(deltaY)) {
			this.enqueue(deltaX > 0 ? "right" : "left");
		} else {
			this.enqueue(deltaY > 0 ? "down" : "up");
		}
	};

	private readonly onPointerCancel = (): void => {
		this.pointerStart = null;
	};

	private readonly onVisibilityChange = (): void => {
		if (document.hidden) {
			this.hiddenAt = performance.now();
			return;
		}

		if (this.hiddenAt === null) return;
		const now = performance.now();
		const away = now - this.hiddenAt;
		this.hiddenAt = null;

		if (this.animation !== null) {
			this.player = this.animation.to;
			this.animation = null;
			if (this.player === this.maze.goal && !this.clearing) {
				this.completeLevel(now);
			}
		}

		if (this.startedAt !== null && this.finishedAt === null) {
			this.startedAt += away;
		}
	};
}
