<script lang="ts">
	import {
		pitch,
		voiceColor,
		chromaticLabels,
		type Description,
		type PitchChange
	} from '#lib/music/shape.ts';
	import type { PlotNote } from '#lib/types.ts';
	import type { InspectionFrame } from '#lib/inspection/session.ts';

	let {
		notes,
		active,
		change,
		chord,
		highlight,
		onmove,
		onhear,
		onadd,
		getInspection,
		onhighlight,
		frozen
	}: {
		notes: readonly PlotNote[];
		active: readonly number[];
		change: PitchChange | null;
		chord: Description;
		highlight: number | null;
		frozen: boolean;
		onmove: (index: number, delta: number, continued?: boolean) => void;
		onhear: (index: number) => void;
		onadd: (pitch: number) => void;
		getInspection: () => InspectionFrame;
		onhighlight: (note: number | null) => void;
	} = $props();
	const step = Math.PI / 6;
	const positions = $derived(notes.map((n) => pitch(n.midi)));
	const ring = $derived.by(() =>
		Array.from({ length: 12 }, (_, pc) => ({ pc, index: positions.indexOf(pc) }))
	);
	const ticks = Array.from({ length: 120 }, (_, i) => i);
	function point(p: number, r: number) {
		return { x: 260 + r * Math.sin(step * p), y: 260 - r * Math.cos(step * p) };
	}
	const guide = $derived.by(() => {
		if (!change || positions.includes(pitch(change.from))) return null;
		const delta = change.to - change.from;
		const direction = Math.sign(delta);
		if (Math.abs(delta) > 6) return null;
		const start = point(change.from, 189);
		const end = point(change.to - 0.15 * direction, 189);
		const ink = voiceColor(change.index);
		const path =
			'M ' +
			start.x +
			' ' +
			start.y +
			' A 189 189 0 0 ' +
			Number(direction > 0) +
			' ' +
			end.x +
			' ' +
			end.y;
		return {
			start,
			end,
			ink,
			path,
			angle: (change.to - 0.15 * direction) * 30 + (direction < 0 ? 180 : 0)
		};
	});
	let drag = $state.raw<{
		id: number;
		index: number;
		x: number;
		y: number;
		pc: number;
		moved: boolean;
	} | null>(null);
	let dial: HTMLDivElement | undefined;
	function attachDial(node: HTMLDivElement) {
		dial = node;
		return () => {
			dial = undefined;
		};
	}
	function start(event: PointerEvent, index: number, pc: number) {
		if (event.button !== 0 || drag || index < 0 || !dial) return;
		dial.setPointerCapture(event.pointerId);
		drag = { id: event.pointerId, index, pc, x: event.clientX, y: event.clientY, moved: false };
	}
	function move(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId || !dial) return;
		if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
		const box = dial.getBoundingClientRect();
		const x = event.clientX - box.left - box.width / 2,
			y = event.clientY - box.top - box.height / 2;
		if (Math.hypot(x, y) < box.width * 0.17) return;
		const pc = pitch(Math.round(Math.atan2(x, -y) / step));
		const delta = pitch(pc - drag.pc + 6) - 6;
		if (delta && notes[drag.index] && !positions.includes(pc)) {
			onmove(drag.index, delta, drag.moved);
			drag = { ...drag, moved: true, pc };
		}
	}
	function end(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		const last = drag;
		drag = null;
		if (!last.moved && event.type === 'pointerup') onhear(last.index);
	}
	function key(event: KeyboardEvent, index: number) {
		if (index < 0 || !['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
		event.preventDefault();
		const delta = ['ArrowDown', 'ArrowLeft'].includes(event.key) ? -1 : 1;
		const next = pitch(positions[index] + delta);
		if (notes[index].midi + delta >= 0 && notes[index].midi + delta <= 127 && !positions.includes(next)) {
			onmove(index, delta);
			dial?.querySelector<HTMLButtonElement>('[data-pitch="' + next + '"]')?.focus();
		}
	}
	function paint(canvas: HTMLCanvasElement) {
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const face = document.createElement('canvas');
		const pen = face.getContext('2d')!;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		let lastLevel = 0,
			animation = 0,
			previous = '',
			lastFrame = -1;
		let target: number[] = [],
			angles: number[] = [],
			current: number[] = [];
		const draw = (force = false) => {
			const frame = getInspection().transport;
			const signature = positions.join() + ':' + highlight + ':' + frozen;
			if (previous !== signature) {
				const sameCount = angles.length === notes.length;
				target = positions.map((p, i) => (sameCount ? p + 12 * Math.round((angles[i] - p) / 12) : p));
				if (!sameCount || reduced.matches || frozen) angles = target.slice();
				previous = signature;
				force = true;
			}
			let morphing = false;
			for (let i = 0; i < angles.length; i++) {
				const d = target[i] - angles[i];
				if (Math.abs(d) > 0.002) {
					angles[i] += d * 0.26;
					morphing = true;
				} else angles[i] = target[i];
			}
			if (
				!force &&
				!morphing &&
				lastFrame === frame.time &&
				lastLevel === frame.level &&
				current.every((a, i) => a === angles[i])
			)
				return;
			lastLevel = frame.level;
			const size = canvas.width;
			if (!size) return;
			const ratio = size / 520;
			if (force || morphing || current.some((n, i) => n !== angles[i])) {
				current = angles.slice();
				pen.setTransform(ratio, 0, 0, ratio, 0, 0);
				pen.clearRect(0, 0, 520, 520);
				pen.globalCompositeOperation = 'lighter';
				const voices = angles
					.map((pc, i) => ({ pc: pitch(pc), i, color: voiceColor(i), point: point(pc, 189) }))
					.filter((v, i, a) => a.findIndex((p) => p.pc === v.pc) === i)
					.sort((a, b) => a.pc - b.pc);
				for (const v of voices) {
					const c = point(v.pc, 137);
					const light = pen.createRadialGradient(c.x, c.y, 0, c.x, c.y, 174);
					light.addColorStop(0, v.color + '27');
					light.addColorStop(0.45, v.color + '10');
					light.addColorStop(1, v.color + '00');
					pen.fillStyle = light;
					pen.fillRect(0, 0, 520, 520);
				}
				const count = voices.length;
				const lines = count > 4 ? 34 : 64;
				for (let i = 0; i < count; i++) {
					const a = voices[i],
						b = voices[(i + 1) % count],
						from = a.point,
						to = b.point;
					const hot = highlight === notes[a.i]?.midi || highlight === notes[b.i]?.midi;
					const gradient = pen.createLinearGradient(from.x, from.y, to.x, to.y);
					gradient.addColorStop(0, a.color);
					gradient.addColorStop(1, b.color);
					pen.strokeStyle = count === 1 ? a.color : gradient;
					if (count === 1) {
						// One pitch class has no interval edges. Draw its successive octave rings.
						pen.save();
						pen.translate(260, 260);
						pen.rotate(a.pc * step);
						pen.strokeStyle = a.color;
						for (let ring = 0; ring < 44; ring++) {
							const t = ring / 43;
							pen.globalAlpha = 0.12 + 0.38 * (1 - t);
							pen.lineWidth = ring % 11 === 0 ? 1.45 : 0.7;
							pen.beginPath();
							const r = 167 - 104 * t;
							pen.ellipse(0, r - 189, r * (0.62 + 0.29 * t), r, 0, 0, Math.PI * 2);
							pen.stroke();
						}
						pen.restore();
						continue;
					}
					const gap = pitch(b.pc - a.pc);
					const arc = (2 * Math.PI * gap) / 12;
					const spread = Math.min(1, Math.max(0.44, Math.sin(arc / 2)));
					const tangent = (pc: number) => ({ x: Math.cos(pc * step), y: Math.sin(pc * step) });
					const ta = tangent(a.pc),
						tb = tangent(b.pc);
					for (let k = 0; k <= lines; k++) {
						const t = k / lines;
						const f = Math.sin(t * Math.PI);
						const len = spread * (20 + 220 * t);
						const width = (count === 2 ? 130 : 165) * spread;
						const left = point(a.pc, 174 - width * (1 - t)),
							right = point(b.pc, 174 - width * (1 - t));
						const pull = spread * (27 + 130 * Math.sin((Math.PI * t) / 2));
						pen.lineWidth = k % 10 === 0 ? 1.15 : 0.68;
						pen.globalAlpha = (hot ? 0.83 : 0.61) * (count > 4 ? 0.62 : 1) * (0.55 + f * 0.43);
						pen.beginPath();
						pen.moveTo(from.x, from.y);
						pen.bezierCurveTo(
							left.x + ta.x * len,
							left.y + ta.y * len,
							right.x - tb.x * pull,
							right.y - tb.y * pull,
							to.x,
							to.y
						);
						pen.stroke();
					}
					const pointGlow = pen.createRadialGradient(from.x, from.y, 0, from.x, from.y, hot ? 58 : 31);
					pointGlow.addColorStop(0, a.color + 'ee');
					pointGlow.addColorStop(0.21, a.color + '80');
					pointGlow.addColorStop(1, a.color + '00');
					pen.globalAlpha = 0.8;
					pen.fillStyle = pointGlow;
					pen.fillRect(from.x - 60, from.y - 60, 120, 120);
				}
				pen.globalAlpha = 1;
			}
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, size, size);
			ctx.drawImage(face, 0, 0);
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			if (frame.level > 0.002 && !reduced.matches && !frozen) {
				angles.forEach((angle, i) => {
					if (!active.includes(notes[i].midi)) return;
					const c = point(angle, 189),
						r = 34 + frame.level * 32;
					const light = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
					light.addColorStop(0, voiceColor(i) + 'e0');
					light.addColorStop(1, voiceColor(i) + '00');
					ctx.globalAlpha = frame.level * 0.85;
					ctx.fillStyle = light;
					ctx.fillRect(c.x - r, c.y - r, 2 * r, 2 * r);
					ctx.globalAlpha = 1;
					const progress = (frame.time * 8 * (notes[i].frequency / notes[0].frequency)) % 1;
					ctx.strokeStyle = voiceColor(i);
					ctx.lineWidth = 1.1;
					ctx.globalAlpha = (1 - progress) * frame.level * 0.55;
					ctx.beginPath();
					ctx.arc(c.x, c.y, 4 + progress * 22, 0, Math.PI * 2);
					ctx.stroke();
					ctx.globalAlpha = 1;
				});
			}
			lastFrame = frame.time;
		};
		const resize = new ResizeObserver(([entry]) => {
			canvas.width =
				canvas.height =
				face.width =
				face.height =
					Math.round(entry.contentRect.width * Math.min(3, Math.max(2, window.devicePixelRatio)));
			draw(true);
		});
		resize.observe(canvas);
		const tick = () => {
			draw();
			animation = requestAnimationFrame(tick);
		};
		animation = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(animation);
			resize.disconnect();
		};
	}
</script>

<svelte:window onpointermove={move} onpointerup={end} onpointercancel={end} onblur={() => (drag = null)} />
<div
	class={['dial', drag && 'dragging']}
	{@attach attachDial}
	role="group"
	aria-label="Chromatic circle. Drag a colored note or use its arrow keys to change pitch."
>
	<svg viewBox="0 0 520 520" aria-hidden="true">
		<circle cx="260" cy="260" r="189" stroke="#484848" fill="none" stroke-width=".8" />
		<circle cx="260" cy="260" r="168" stroke="#ffffff21" stroke-dasharray="1 6" fill="none" />
		{#each ticks as tick (tick)}
			<path
				transform={'rotate(' + tick * 3 + ' 260 260)'}
				d={tick % 10 === 0 ? 'M260 45 V63' : tick % 5 === 0 ? 'M260 50 V61' : 'M260 54 V60'}
				stroke={tick % 10 === 0 ? '#a2a2a2' : '#484848'}
				stroke-width={tick % 10 === 0 ? 1.5 : 1}
			/>
		{/each}
		{#if guide}
			<g data-comparison stroke={guide.ink} fill="none" stroke-width="2.1" stroke-linecap="round">
				<path d={guide.path} stroke-dasharray="3 6" />
				<circle cx={guide.start.x} cy={guide.start.y} r="7.5" fill="#111" />
				<path
					d="M-7 -6 L0 0 L-7 6"
					transform={'translate(' + guide.end.x + ' ' + guide.end.y + ') rotate(' + guide.angle + ')'}
				/>
			</g>
		{/if}
	</svg>
	<canvas aria-hidden="true" {@attach paint}></canvas>
	{#each ring as item (item.pc)}
		{@const here = item.index >= 0}
		{@const color = voiceColor(item.index)}
		{@const label = here ? chord.labelFor(item.pc) : chromaticLabels[item.pc]}
		{@const p = point(item.pc, 233)}
		{@const dot = point(item.pc, 189)}
		<button
			type="button"
			class={['pitch', here && 'lit', here && notes[item.index].midi === highlight && 'lit-up']}
			style:--ink={color}
			style:left={p.x / 5.2 + '%'}
			style:top={p.y / 5.2 + '%'}
			style:--dx={(dot.x - p.x) / 5.2 + 'cqw'}
			style:--dy={(dot.y - p.y) / 5.2 + 'cqw'}
			aria-label={here ? 'Hear ' + label + ' in isolation' : 'Add ' + label}
			aria-pressed={here}
			data-pitch={item.pc}
			disabled={!here && notes.length >= 8}
			onpointerdown={(e) => start(e, item.index, item.pc)}
			onkeydown={(e) => key(e, item.index)}
			onpointerenter={() => {
				if (here && !drag) onhighlight(notes[item.index].midi);
			}}
			onpointerleave={() => onhighlight(null)}
			onclick={(e) => {
				if (e.detail === 0 && here) onhear(item.index);
				else if (!here && !drag && e.currentTarget.contains(e.target as Node)) onadd(item.pc);
			}}
		>
			{label}<span></span>
		</button>
	{/each}
</div>

<style>
	.dial {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		container-type: inline-size;
		isolation: isolate;
		user-select: none;
		-webkit-user-select: none;
	}
	svg,
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	.pitch {
		position: absolute;
		transform: translate(-50%, -50%);
		display: grid;
		place-items: center;
		min-height: 36px;
		min-width: 36px;
		width: 10cqw;
		height: 10cqw;
		border: 0;
		background: transparent;
		color: #aaa;
		font-size: clamp(13px, 3.35cqw, 22px);
		letter-spacing: -0.04em;
		font-weight: 520;
		border-radius: 50%;
		transition: color 100ms;
	}
	.pitch span {
		position: absolute;
		left: 50%;
		top: 50%;
		transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy)));
		width: 1.15cqw;
		height: 1.15cqw;
		background: #727272;
		border-radius: 100%;
		box-sizing: content-box;
	}
	.pitch span:after {
		content: '';
		position: absolute;
		inset: -2.5cqw;
	}
	.lit {
		color: var(--ink);
		font-size: clamp(18px, 4.7cqw, 32px);
		font-weight: 720;
		cursor: grab;
		touch-action: none;
	}
	.lit span {
		background: var(--ink);
		border: 0.47cqw solid #111;
		outline: 0.25cqw solid var(--ink);
		width: 3cqw;
		height: 3cqw;
		box-shadow: 0 0 3cqw color-mix(in srgb, var(--ink) 45%, transparent);
	}
	.lit-up span,
	.lit:hover span,
	.lit:focus-visible span {
		background: #fff;
		outline-width: 0.5cqw;
	}
	.pitch:hover {
		color: white;
	}
	.dragging,
	.dragging .lit {
		cursor: grabbing;
	}
	.pitch:not(.lit):hover span {
		background: #fff;
	}
	@media (prefers-reduced-motion: reduce) {
		.pitch {
			transition: none;
		}
	}
</style>
