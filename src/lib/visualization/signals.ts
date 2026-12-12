import type { SignalChunk } from '../types';

/** Bounded PCM history. Coordinates always come from a shared audio sample clock. */
export class SignalHistory {
	readonly duration: number;
	sampleRate = 48000;
	latestFrame = 0;
	private voices = new Map<string, { data: Float32Array; first: number; end: number; version: number; generation: number }>();
	private nextGeneration = 0;
	/** A changed voice set may require a new settled capture. Streaming PCM alone does not. */
	get generationRevision() { return this.nextGeneration; }
	private blockedVersions = new Map<string, number>();
	constructor(duration = 2) { this.duration = duration; }

	push(chunk: SignalChunk): void {
		if (chunk.sampleRate !== this.sampleRate) {
			this.voices.clear();
			this.sampleRate = chunk.sampleRate;
		}
		const capacity = Math.ceil(this.duration * this.sampleRate);
		for (const [id, voice] of this.voices) {
			if (chunk.startFrame - voice.end > this.sampleRate && !chunk.voiceIds.includes(id)) this.voices.delete(id);
		}
		chunk.channels.forEach((samples, channel) => {
			const id = chunk.voiceIds[channel];
			if (!id) return;
			let voice = this.voices.get(id);
			const version = chunk.versions?.[channel] ?? 0;
			const blocked = this.blockedVersions.get(id);
			if (blocked !== undefined && version <= blocked) return;
			this.blockedVersions.delete(id);
			if (!voice || voice.version !== version || chunk.startFrame !== voice.end) {
				voice = { data: new Float32Array(capacity), first: chunk.startFrame, end: chunk.startFrame, version, generation: ++this.nextGeneration };
				this.voices.set(id, voice);
			}
			const skip = Math.max(0, samples.length - capacity);
			const offset = (chunk.startFrame + skip) % capacity;
			const split = Math.min(samples.length, skip + capacity - offset);
			voice.data.set(skip === 0 && split === samples.length ? samples : samples.subarray(skip, split), offset);
			if (split < samples.length) voice.data.set(samples.subarray(split));
			voice.end = chunk.startFrame + samples.length;
			voice.first = Math.max(voice.first, voice.end - capacity);
			this.latestFrame = Math.max(this.latestFrame, voice.end);
		});
	}

	/** Copy an aligned integer PCM window once, even when it crosses the ring boundary. */
	copyWindow(id: string, start: number, count: number): Float32Array {
		const voice = this.voices.get(id);
		if (!voice || start < voice.first || start + count > voice.end) throw new RangeError('PCM window outside capture history');
		const { data } = voice;
		const offset = start % data.length;
		const first = Math.min(count, data.length - offset);
		const window = new Float32Array(count);
		window.set(data.subarray(offset, offset + first));
		if (first < count) window.set(data.subarray(0, count - first), first);
		return window;
	}

	/** Changes only on a new voice/source or a discontinuity, never as audio streams in. */
	generation(ids: string[]): string | null {
		if (!ids.length || ids.some((id) => !this.voices.has(id))) return null;
		return ids.map((id) => this.voices.get(id)!.generation).join('/');
	}

	range(ids: string[]): { start: number; end: number } | null {
		if (!ids.length) return null;
		let start = 0, end = Infinity;
		for (const id of ids) {
			const voice = this.voices.get(id);
			if (!voice) return null;
			start = Math.max(start, voice.first);
			end = Math.min(end, voice.end - 1);
		}
		return end > start ? { start, end } : null;
	}

	/** A sampler is allocation-free while building an entire frame of geometry. */
	sampler(id: string): (frame: number) => number {
		const voice = this.voices.get(id);
		if (!voice) return () => 0;
		const { data, first, end } = voice;
		return (frame) => {
			if (frame < first || frame > end - 1) return 0;
			const index = Math.floor(frame);
			const a = data[index % data.length];
			if (index === end - 1) return a;
			return a + (data[(index + 1) % data.length] - a) * (frame - index);
		};
	}
	invalidate(): void {
		for (const [id, voice] of this.voices) this.blockedVersions.set(id, voice.version);
		this.voices.clear();
		this.latestFrame = 0;
	}
	clear(): void { this.voices.clear(); this.blockedVersions.clear(); this.latestFrame = 0; }
}

/** Unbounded sweep clock: wrapping belongs in the shader, never in the geometry. */
export function advanceSweep(sweep: number, delta: number, speed: number, frozen = false): number {
	return frozen ? sweep : sweep + Math.max(0, delta) * Math.max(0, Math.min(.5, speed));
}
