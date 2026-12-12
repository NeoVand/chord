import type { PlotView } from '../types';
import type { SignalSnapshot } from './capture';
import { resolveAxisIds } from '../inspection/axes';
import { CURVE_POINTS, WAVE_POINTS, pathDistances, simplifyPath } from './path';

/** Small structured-clone input. Shared PCM stays owned by the inspection session. */
export interface Source {
	ids: string[];
	indices: number[];
	frequencies: number[];
	channels: Float32Array[];
	duration: number;
	sampleRate: number;
	peak: number;
}

export function selectSource(signal: SignalSnapshot, view: PlotView, axes?: readonly string[]): Source {
	const ids = view === 'waveform' ? signal.notes.map((note) => note.id)
		: resolveAxisIds(signal.notes, axes).slice(0, view === '2d' ? 2 : 3);
	const indices = ids.map((id) => signal.notes.findIndex((note) => note.id === id));
	const frequencies = indices.map((index) => signal.notes[index].frequency);
	const duration = view === 'waveform' ? Math.min(signal.duration, 4 / Math.min(...frequencies)) : signal.duration;
	return {
		ids, indices, frequencies, duration, sampleRate: signal.sampleRate, peak: signal.peak,
		channels: signal.preview ? [] : indices.map((index) => signal.channels[index])
	};
}

export interface GeometryRequest {
	key: string;
	view: PlotView;
	tolerance: number;
	source?: Source;
}

export interface Curve {
	positions: Float32Array;
	progress: Float32Array;
}

export interface GeometryResult {
	key: string;
	tolerance: number;
	curves: Curve[];
	/** Only needed for a new parametric curve. Zoom retains the same sweep clock. */
	arc?: Float32Array;
	peaks: number[];
}

function sample(source: Source, lane: number, seconds: number) {
	const data = source.channels[lane];
	if (!data) return Math.sin(2 * Math.PI * source.frequencies[lane] * seconds);
	const frame = Math.min(data.length - 1, seconds * source.sampleRate);
	const index = Math.floor(frame);
	return data[index] + (data[Math.min(index + 1, data.length - 1)] - data[index]) * (frame - index);
}

function build(source: Source, view: PlotView) {
	const waveform = view === 'waveform';
	const count = waveform ? WAVE_POINTS : CURVE_POINTS;
	const gain = Math.min(30, 1 / Math.max(.025, source.peak));
	const voices = source.ids.length;
	const lanes = waveform ? voices : voices >= (view === '2d' ? 2 : 3) ? 1 : 0;
	const positions = Array.from({ length: lanes }, () => new Float32Array(count * 3));
	const peaks = Array<number>(voices).fill(0);
	const spacing = 2.2 / voices;
	for (let lane = 0; lane < voices; lane++) {
		const path = positions[waveform ? lane : 0];
		const height = gain * Math.min(.75, spacing * .4);
		const baseline = ((voices - 1) / 2 - lane) * spacing;
		let peak = 0;
		for (let i = 0; i < count; i++) {
			const t = i / (count - 1);
			const value = sample(source, lane, t * source.duration);
			peak = Math.max(peak, Math.abs(value));
			if (waveform) {
				path[i * 3] = (t * 2 - 1) * 1.65;
				path[i * 3 + 1] = value * height + baseline;
			} else if (path) path[i * 3 + lane] = value * gain;
		}
		peaks[lane] = peak;
	}
	const arc = !waveform && positions.length ? pathDistances(positions[0]) : undefined;
	return { positions, arc, peaks };
}

/** One retained, full-resolution capture per Scope. Zoom only retessellates it. */
export class ScopeGeometry {
	private full: ReturnType<typeof build> | undefined;
	private key = '';

	prepare({ key, view, source, tolerance }: GeometryRequest): GeometryResult {
		if (source) {
			this.full = build(source, view);
			this.key = key;
		}
		if (!this.full || this.key !== key) throw new Error('Missing curve source');
		const { arc, peaks } = this.full;
		const curves = this.full.positions.map((points) => {
			const indices = simplifyPath(points, tolerance);
			const positions = new Float32Array(indices.length * 3);
			const progress = new Float32Array(indices.length);
			for (let i = 0; i < indices.length; i++) {
				const index = indices[i];
				positions[i * 3] = points[index * 3];
				positions[i * 3 + 1] = points[index * 3 + 1];
				positions[i * 3 + 2] = points[index * 3 + 2];
				progress[i] = arc ? arc[index] : index / (points.length / 3 - 1);
			}
			return { positions, progress };
		});
		return { key, tolerance, curves, peaks, arc: source && arc ? arc.slice() : undefined };
	}
}
