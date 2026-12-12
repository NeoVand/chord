import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { StableCapture } from '../visualization/capture';
import { FFT_SIZE } from '../harmony/spectrum';

interface Chunk { startFrame: number; sampleRate: number; channels: Float32Array[]; voiceIds: (string | null)[]; frequencies: number[] }
function captureHarness() {
	const chunks: Chunk[] = [];
	let Processor: new (options: object) => {
		port: { onmessage: (event: { data: object }) => void };
		process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
	};
	const context = vm.createContext({
		Float32Array, sampleRate: 48000, currentFrame: 0,
		AudioWorkletProcessor: class {
			port = { postMessage(chunk: Chunk) { chunks.push(chunk); }, onmessage: null };
		},
		registerProcessor(_name: string, type: typeof Processor) { Processor = type; }
	});
	vm.runInContext(readFileSync('static/worklets/voice-capture.js', 'utf8'), context);
	const processor = new Processor!({ processorOptions: { blockSize: 128, voices: 3 } });
	return {
		chunks,
		wake() { processor.port.onmessage({ data: { type: 'wake' } }); },
		voice(slot: number, id: string | null, frame: number, version: number) {
			processor.port.onmessage({ data: { type: 'voice', slot, id, frame, version, frequency: slot ? 660 : 440 } });
		},
		process(start: number, silent = false) {
			context.currentFrame = start;
			const inputs = [0, 1, 2].map((channel) => silent ? new Float32Array(128)
				: Float32Array.from({ length: 128 }, (_, i) => channel * 1000 + start + i));
			const output = new Float32Array(128).fill(99);
			processor.process([inputs], [[output]]);
			return output;
		}
	};
}

describe('per-voice audio capture', () => {
	it('keeps channels sample aligned and never sends audio to speakers twice', () => {
		const capture = captureHarness();
		capture.voice(0, 'C4', 0, 1);
		capture.voice(1, 'G4', 0, 2);
		const output = capture.process(0);
		expect(capture.chunks).toHaveLength(1);
		expect(capture.chunks[0].voiceIds).toEqual(['C4', 'G4', null]);
		expect(capture.chunks[0].channels[1][97] - capture.chunks[0].channels[0][97]).toBe(1000);
		expect(output.every((sample) => sample === 0)).toBe(true);
	});
	it('splits a block at the exact frame a slot changes notes', () => {
		const capture = captureHarness();
		capture.voice(0, 'old', 0, 1);
		capture.process(0);
		capture.voice(0, 'new', 192, 2);
		capture.process(128);
		capture.process(256);
		expect(capture.chunks[1].startFrame).toBe(128);
		expect(capture.chunks[1].voiceIds[0]).toBe('old');
		expect(capture.chunks[1].channels[0]).toHaveLength(64);
		expect(capture.chunks[2].startFrame).toBe(192);
		expect(capture.chunks[2].voiceIds[0]).toBe('new');
		expect(capture.chunks[2].channels[0][0]).toBe(192);
	});
	it('cancels a scheduled voice when panic arrives before its start', () => {
		const capture = captureHarness();
		capture.voice(0, 'scheduled', 128, 1);
		capture.voice(0, null, 0, 2);
		capture.process(0);
		capture.process(128);
		expect(capture.chunks).toHaveLength(0);
	});
	it('ends the old capture before a delayed replacement starts on the same slot', () => {
		const capture = captureHarness();
		capture.voice(0, 'old', 0, 1);
		capture.process(0);
		capture.voice(0, null, 160, 2);
		capture.voice(0, 'delayed', 352, 3);
		capture.process(128);
		capture.process(256);
		capture.process(384);
		expect(capture.chunks.map(({ startFrame, voiceIds, channels }) => [startFrame, voiceIds[0], channels[0].length]))
			.toEqual([[0, 'old', 128], [128, 'old', 32], [352, 'delayed', 128]]);
	});
	it('quiets a decayed latched voice and wakes immediately when its input returns', () => {
		const capture = captureHarness();
		capture.voice(0, 'latched', 0, 1);
		capture.process(0);
		for (let block = 1; block <= 400; block++) capture.process(block * 128, true);
		const lastSilent = capture.chunks.at(-1)!;
		expect(lastSilent.startFrame).toBe(48000);
		capture.process(401 * 128);
		expect(capture.chunks.at(-1)!.startFrame).toBe(401 * 128);
	});
	it('finishes a manual recapture after the piano decays, keeping the last useful recording', () => {
		const worklet = captureHarness();
		const capture = new StableCapture(undefined, FFT_SIZE);
		const state = { notes: [{ id: 'A4', midi: 69, label: 'A4', frequency: 440 }], mode: 'instrument' as const, active: true };
		let block = 0;
		const stream = (count: number, silent: boolean) => {
			for (let i = 0; i < count; i++) worklet.process(128 * block++, silent);
			for (const chunk of worklet.chunks.splice(0)) capture.history.push(chunk);
			return capture.update(state);
		};
		worklet.voice(0, 'A4', 0, 1);
		const saved = stream(180, false);
		expect(saved?.peak).toBeGreaterThan(0);
		stream(450, true);
		capture.recapture();
		stream(10, true);
		expect(capture.status).toBe('capturing');
		worklet.wake();
		expect(stream(180, true)).toBe(saved);
		expect(capture.status).toBe('ready');
	});
	it('opens each arpeggio channel at its exact attack frame, including mid-block starts', () => {
		const capture = captureHarness();
		capture.voice(0, 'C3', 17, 1);
		capture.voice(1, 'E3', 17 + .31 * 48000, 2);
		capture.voice(2, 'G3', 17 + .62 * 48000, 3);
		for (let i = 0; i < 240; i++) capture.process(i * 128);
		for (const [slot, id] of ['C3', 'E3', 'G3'].entries()) {
			const first = capture.chunks.find((chunk) => chunk.voiceIds[slot] === id)!;
			expect(first.startFrame).toBe(17 + slot * 14880);
			expect(first.channels[slot][0]).toBe(first.startFrame + slot * 1000);
		}
	});
});
