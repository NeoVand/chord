import type { PlotNote, SignalMode } from '../types';
import { SignalHistory } from './signals';

export interface CaptureState { notes: readonly PlotNote[]; mode: SignalMode; active: boolean }
export type CaptureStatus = 'capturing' | 'ready' | 'preview' | 'idle';
export interface SignalSnapshot {
	revision: number;
	notes: PlotNote[];
	mode: SignalMode;
	duration: number;
	peak: number;
	preview: boolean;
	sampleRate: number;
	startFrame: number;
	/** Owned, immutable aligned PCM. Workers receive copies, never these buffers. */
	channels: readonly Float32Array[];
	/** Seconds relative to this immutable capture's start. */
	sample(lane: number, seconds: number): number;
}

/** A complete finite trajectory, not an assertion that equal-tempered pitches close. */
export function captureDuration(notes: readonly PlotNote[]): number {
	return Math.min(.75, Math.max(.02, 24 / Math.max(25, Math.min(...notes.map((note) => note.frequency)))));
}

/** Publish only complete, aligned windows. Streaming blocks never mutate a published snapshot. */
export class StableCapture {
	status: CaptureStatus = 'idle';
	private selection: (CaptureState & { notes: PlotNote[] }) | null = null;
	private historyRevision = -1;
	private generation: string | null = null;
	private start: number | null = null;
	private revision = 0;
	private pending = true;
	private snapshot: SignalSnapshot | null = null;
	private retainPending = false;
	constructor(readonly history = new SignalHistory(), private minimumFrames = 0) {}

	update<T extends CaptureState>(state: T): SignalSnapshot | null {
		let notes = this.selection?.notes;
		if (!notes || this.selection?.active !== state.active || this.selection.mode !== state.mode || notes.length !== Math.min(state.notes.length, 8)
			|| notes.some((note, i) => note.id !== state.notes[i].id || note.frequency !== state.notes[i].frequency)) {
			notes = state.notes.slice(0, 8).map(({ id, midi, frequency, label }) => ({ id, midi, frequency, label }));
			this.selection = { notes, active: state.active, mode: state.mode };
			this.generation = null;
			this.start = null;
			const previous = this.snapshot;
			const compatible = this.retainPending && state.active && previous && !previous.preview && previous.mode === state.mode
				&& notes.length === previous.notes.length && notes.every((note, index) => note.id === previous.notes[index].id);
			if (!compatible) this.snapshot = null;
			this.retainPending = false;
			this.pending = true;
		}
		// A held note can supply hundreds of blocks after its one settled window.
		// Skip range/ID arrays, duration and generation strings until a new voice arrives.
		if (!this.pending && this.historyRevision === this.history.generationRevision) return this.snapshot;
		this.historyRevision = this.history.generationRevision;
		if (!notes.length) { this.status = 'idle'; return null; }
		const duration = captureDuration(notes);
		if (!state.active) {
			this.status = 'preview';
			this.pending = false;
			this.snapshot ??= {
				revision: ++this.revision, notes, mode: state.mode, duration, peak: 1, preview: true,
				sampleRate: this.history.sampleRate, startFrame: 0, channels: [],
				sample: (lane, seconds) => Math.sin(2 * Math.PI * notes[lane].frequency * seconds)
			};
			return this.snapshot;
		}
		const ids = notes.map((n) => n.id);
		const matches = this.snapshot && this.snapshot.mode === state.mode && this.snapshot.notes.length === notes.length
			&& notes.every((note, index) => this.snapshot!.notes[index].id === note.id && this.snapshot!.notes[index].frequency === note.frequency);
		const generation = this.history.generation(ids);
		const range = this.history.range(ids);
		if (!range || !generation) {
			// A frozen selection can outlive its released voices and input history.
			this.status = matches && !this.pending ? 'ready' : 'capturing';
			return this.snapshot;
		}
		if (generation !== this.generation) {
			this.generation = generation;
			// Leave the attack intact in the audio. Inspect a settled window after 45 ms.
			this.start = range.start + Math.round(.045 * this.history.sampleRate);
			this.pending = true;
		}
		if (!this.pending) { this.status = matches ? 'ready' : 'capturing'; return this.snapshot; }
		this.status = 'capturing';
		const sampleRate = this.history.sampleRate;
		// The same settled window supplies both geometry and spectral analysis.
		const count = Math.max(this.minimumFrames, Math.ceil(duration * sampleRate) + 1);
		this.start = Math.max(range.start, this.start ?? range.start);
		if (range.end < this.start + count - 1) return this.snapshot;
		const start = this.start;
		let peak = 0;
		const channels = ids.map((id) => {
			const window = this.history.copyWindow(id, start, count);
			for (let i = 0; i < window.length; i++) peak = Math.max(peak, Math.abs(window[i]));
			return window;
		});
		if (peak < 1e-6 && this.snapshot) {
			// Explicit recapture after a piano decay should not replace a useful
			// shape with an empty point. A new audible generation can replace it.
			this.pending = false;
			this.status = matches ? 'ready' : 'capturing';
			return this.snapshot;
		}
		this.snapshot = {
			revision: ++this.revision, notes, mode: state.mode, duration, peak, preview: false,
			sampleRate, startFrame: start, channels,
			sample(lane, seconds) {
				const data = channels[lane];
				const frame = Math.min(data.length - 1, Math.max(0, seconds * sampleRate));
				const index = Math.floor(frame);
				return data[index] + (data[Math.min(index + 1, data.length - 1)] - data[index]) * (frame - index);
			}
		};
		this.pending = false;
		this.status = 'ready';
		return this.snapshot;
	}

	/** Settle a released selection without waiting for audio that can no longer arrive. */
	finish({ notes, mode }: Pick<CaptureState, 'notes' | 'mode'>): boolean {
		const saved = this.snapshot;
		if (!saved || saved.preview || saved.mode !== mode || saved.notes.length !== notes.length ||
			!notes.every((n, i) => saved.notes[i].id === n.id && saved.notes[i].frequency === n.frequency)) {
			this.clear();
			return false;
		}
		this.history.invalidate();
		this.historyRevision = this.history.generationRevision;
		this.pending = false;
		this.status = 'ready';
		return true;
	}

	recapture(): void {
		this.pending = true;
		this.start = this.history.latestFrame;
	}

	clear(retainSnapshot = false): void {
		this.history.invalidate(); this.selection = null;
		if (!retainSnapshot) this.snapshot = null;
		this.retainPending = retainSnapshot;
		this.generation = null; this.start = null; this.pending = true;
	}
}
