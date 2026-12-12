<script lang="ts">
	import { voiceColor } from '#lib/music/shape.ts';
	import { selectSource } from '#lib/visualization/scope-geometry.ts';
	import type { InspectionFrame } from '#lib/inspection/session.ts';
	import type { PlotNote, PlotView } from '#lib/types.ts';

	let { notes, view, getInspection, getProgress }: {
		notes: readonly PlotNote[];
		view: PlotView;
		getInspection: () => InspectionFrame;
		getProgress?: () => number;
	} = $props();

	const rows = $derived(notes.slice(0, 8));
	const rowHeight = 30;

	function draw(element: HTMLCanvasElement) {
		const ctx = element.getContext('2d');
		if (!ctx) return;

		let frame = 0;
		let lastDraw = -Infinity;
		let lastProgress = -1;
		let lastActivity = -1;
		let signal: InspectionFrame['signal'] = null;
		let sourceView: PlotView | undefined;
		let previousRows: readonly PlotNote[] | undefined;
		let duration = 0;
		let gains: number[] = [];
		let dirty = true;
		void document.fonts.ready.then(() => { dirty = true; });

		function tick(now: number) {
			frame = requestAnimationFrame(tick);
			if (document.hidden || now - lastDraw < 1000 / 30) return;
			lastDraw = now;

			const width = element.clientWidth;
			const height = element.clientHeight;
			if (!width || !height || !ctx) return;
			const dpr = Math.min(2, window.devicePixelRatio || 1);
			if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) {
				element.width = Math.round(width * dpr);
				element.height = Math.round(height * dpr);
				dirty = true;
			}

			const inspection = getInspection();
			const progress = Math.max(0, Math.min(1, getProgress?.() ?? inspection.transport.progress));
			const activity = Math.max(0, Math.min(1, inspection.transport.level));
			if (inspection.signal !== signal || view !== sourceView) {
				signal = inspection.signal;
				sourceView = view;
				// Raw PCM can be longer than the plot for FFT analysis. Keep the same
				// source-time window as the large scope, including for high pitches.
				duration = signal ? selectSource(signal, view).duration : 0;
				if (signal) {
					const length = Math.ceil(signal.sampleRate * duration) + 1;
					gains = signal.channels.map((channel) => {
						let peak = .001;
						for (let i = 0; i < Math.min(channel.length, length); i++) peak = Math.max(peak, Math.abs(channel[i]));
						return 9 / peak;
					});
				}
				dirty = true;
			}
			if (!dirty && rows === previousRows && progress === lastProgress && activity === lastActivity) return;
			dirty = false;
			previousRows = rows;
			lastProgress = progress;
			lastActivity = activity;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, width, height);
			ctx.font = '600 12px "Manrope Variable", sans-serif';

			const left = 38;
			const span = width - left - 3;
			for (const [i, note] of rows.entries()) {
				const y = (i + .5) * rowHeight;
				const color = voiceColor(i);
				ctx.fillStyle = color;
				ctx.fillText(note.label, 0, y + 4, left - 4);
				ctx.strokeStyle = '#2d2d2d';
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.moveTo(left, y);
				ctx.lineTo(width - 3, y);
				ctx.stroke();
				if (!signal || span <= 0 || !duration) continue;
				const lane = signal.notes.findIndex((item) => item.id === note.id);
				if (lane < 0) continue;

				const window = Math.min(.85, 2 / (signal.notes[lane].frequency * duration));
				const start = Math.max(0, Math.min(1 - window, progress - window / 2));
				const gain = gains[lane] ?? 9;
				// The trace describes an immutable capture. Activity only controls the
				// highlight, so a piano decay never flattens the captured shape.
				ctx.strokeStyle = color;
				ctx.globalAlpha = .61 + .29 * activity;
				ctx.lineWidth = 1.3;
				ctx.beginPath();
				for (let x = 0; x <= span; x++) {
					const value = signal.sample(lane, (start + x / span * window) * duration);
					const py = y - value * gain;
					if (x === 0) ctx.moveTo(left, py);
					else ctx.lineTo(left + x, py);
				}
				ctx.stroke();
				ctx.globalAlpha = 1;
				if (activity <= .001) continue;
				const probe = left + (progress - start) / window * span;
				ctx.globalAlpha = .48 * activity;
				ctx.beginPath();
				ctx.moveTo(probe, y - 12);
				ctx.lineTo(probe, y + 12);
				ctx.stroke();
				ctx.globalAlpha = activity;
				ctx.shadowColor = color;
				ctx.shadowBlur = 7 * activity;
				ctx.beginPath();
				ctx.arc(probe, y - signal.sample(lane, progress * duration) * gain, 2.25, 0, Math.PI * 2);
				ctx.fill();
				ctx.shadowBlur = 0;
				ctx.globalAlpha = 1;
			}
		}
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}
</script>

<div class="trace-caption"><span>Signal detail</span><span>Follow sweep</span></div>
<canvas class="signal-traces" style:height={`${Math.max(1, rows.length) * rowHeight}px`} {@attach draw}
	aria-label="Individual captured waveforms with a probe synchronized to the main sweep"></canvas>

<style>
	.trace-caption { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 5px; font-size: 12px; color: #ccc; }
	.trace-caption span:last-child { color: #aaa; }
	.signal-traces { display: block; width: 100%; pointer-events: none; }
</style>
