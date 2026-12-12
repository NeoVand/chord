/**
 * Chord's audio instrument. Adapted from NeoVand/midilab's master bus, GM
 * soundfont strategy, and subtractive synth. Each note has a separate mono
 * bus; one AudioWorklet captures all buses on the same sample clock. The plot
 * therefore receives actual instrument harmonics, never reconstructed sines.
 */
import { asset } from '$app/paths';
import type { AudioStatus, SignalChunk, SoundSource } from '../types';
import { SampleBank } from './sample-bank';
import { presetForProgram } from './presets';
import { GM_PROGRAMS } from './programs';
import { synthVoice, makeNoise, type SoundingVoice } from './voice';
import { sampleVoice } from './sample-voice';

const VOICES = 8;
const FADE = .005;
interface Request { id: string; note: number; velocity: number; frequency: number }
export interface NoteOptions { retriggerHeld?: boolean; delaySeconds?: number }
interface Playing {
	request: Request;
	slot: number;
	version: number;
	voice: SoundingVoice;
	gate: GainNode;
	source: SoundSource;
	start: number;
	captureAt: number;
	timer?: ReturnType<typeof setTimeout>;
}
interface AudioOptions {
	onChunk?: (chunk: SignalChunk) => void;
	onStatus?: (status: AudioStatus) => void;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const midiFrequency = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class ChordAudio {
	#context: AudioContext | null = null;
	#master: GainNode | null = null;
	#analyser: AnalyserNode | null = null;
	#levelBuffer = new Float32Array(1024);
	#capture: AudioWorkletNode | null = null;
	#merger: ChannelMergerNode | null = null;
	#buses: GainNode[] = [];
	#bank: SampleBank | null = null;
	#noise: AudioBuffer | null = null;
	#resuming: Promise<void> | null = null;
	#captureFailed = false;
	#disposed = false;
	#source: SoundSource = 'sampled';
	#program = 0;
	#volume = 0.65;
	#attack: number | null = null;
	#voiceVersion = 0;
	#held = new Map<string, Request>();
	#slots: (Playing | null)[] = Array(VOICES).fill(null);
	#loading = new Map<number, Promise<void>>();
	#failedPrograms = new Set<number>();
	#status: AudioStatus = { state: 'idle', message: 'Play a note to start audio' };
	constructor(private options: AudioOptions = {}) {}

	get context() { return this.#context; }
	/** A real master-output tap; use connectSpeakers:false in audioMotion. */
	get output(): AudioNode | null { return this.#analyser; }
	get analyser() { return this.#analyser; }
	get status() { return this.#status; }

	/** Decode piano recordings without opening a live audio device or autoplaying. */
	async prepare(): Promise<void> {
		if (this.#disposed || this.#source !== 'sampled' || typeof OfflineAudioContext === 'undefined') return;
		// Avoid speculative downloads when the browser explicitly requests data savings.
		if ('connection' in navigator && (navigator.connection as { saveData?: boolean })?.saveData) return;
		try {
			this.#bank ??= new SampleBank(new OfflineAudioContext(1, 1, 44100));
			await this.#warmProgram();
		} catch { /* Optional preloading. The first gesture can use the live context instead. */ }
	}

	/** Current post-volume, post-limiter RMS. Held keys are not evidence of audible sound. */
	getOutputLevel(): number {
		if (!this.#analyser || this.#context?.state !== 'running' || this.#disposed) return 0;
		this.#analyser.getFloatTimeDomainData(this.#levelBuffer);
		// audioMotion has its own FFT. This meter needs only the newest ~21 ms.
		let sum = 0;
		for (let i = 0; i < this.#levelBuffer.length; i++) sum += this.#levelBuffer[i] ** 2;
		return Math.sqrt(sum / this.#levelBuffer.length);
	}

	async resume(): Promise<void> {
		if (this.#disposed) return;
		if (!this.#context) {
			if (typeof window === 'undefined') return;
			this.#context = new AudioContext({ latencyHint: 'interactive' });
			// Resume synchronously inside the user's gesture, before loading code.
			this.#resuming = this.#context.resume();
			this.#initialize();
		} else if (this.#context.state !== 'running') this.#resuming ??= this.#context.resume();
		if (this.#resuming) {
			// A chord's first gesture may arrive before the context is running.
			// All of its notes must await the same resume, in their original order.
			const pending = this.#resuming;
			try { await pending; }
			finally { if (this.#resuming === pending) this.#resuming = null; }
		}
	}

	#initialize() {
		const context = this.#context!;
		const master = context.createGain();
		master.gain.value = this.#volume;
		const limiter = context.createDynamicsCompressor();
		limiter.threshold.value = -6;
		limiter.knee.value = 6;
		limiter.ratio.value = 12;
		limiter.attack.value = 0.003;
		limiter.release.value = 0.15;
		const analyser = context.createAnalyser();
		analyser.fftSize = this.#levelBuffer.length;
		master.connect(limiter).connect(analyser).connect(context.destination);
		this.#master = master;
		this.#analyser = analyser;
		this.#bank ??= new SampleBank(context);
		this.#buses = Array.from({ length: VOICES }, () => {
			const bus = context.createGain();
			bus.channelCount = 1;
			bus.channelCountMode = 'explicit';
			bus.channelInterpretation = 'speakers';
			bus.connect(master);
			return bus;
		});
		// Sound is independent of the network request for the analysis worklet.
		void this.#attachCapture().catch(() => this.#captureError());
		if (this.#source === 'sampled') this.#warmProgram();
		this.#updateStatus();
	}

	#captureError() {
		if (this.#disposed) return;
		this.#captureFailed = true;
		this.#updateStatus();
	}

	async #attachCapture() {
		const context = this.#context!;
		await context.audioWorklet.addModule(new URL(asset('worklets/voice-capture.js'), window.location.href).href);
		if (this.#disposed) return;
		const merger = context.createChannelMerger(VOICES);
		const capture = new AudioWorkletNode(context, 'chord-voice-capture', {
			numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
			channelCount: VOICES, channelCountMode: 'explicit', channelInterpretation: 'discrete',
			processorOptions: { voices: VOICES, blockSize: 512 }
		});
		capture.port.onmessage = ({ data }: MessageEvent<SignalChunk>) => {
			if (!this.#disposed) this.options.onChunk?.(data);
		};
		capture.onprocessorerror = () => this.#captureError();
		// The processor outputs zeros. This connection keeps its capture graph
		// running without adding the signal to the speakers a second time.
		merger.connect(capture).connect(context.destination);
		this.#merger = merger;
		this.#capture = capture;
		this.#buses.forEach((bus, slot) => {
			bus.connect(merger, 0, slot);
			const playing = this.#slots[slot];
			if (playing) this.#assign(slot, playing.version, playing.request.id, playing.request.frequency, playing.captureAt);
		});
	}

	async noteOn(id: string, note: number, velocity = 96, frequency = midiFrequency(note), options: NoteOptions = {}): Promise<void> {
		if (this.#disposed || !Number.isFinite(note) || !Number.isFinite(frequency) || frequency <= 0
			|| !Number.isFinite(velocity) || !Number.isFinite(options.delaySeconds ?? 0)) return;
		if (velocity <= 0) { this.noteOff(id); return; }
		this.noteOff(id);
		const request: Request = {
			id, note: clamp(Math.round(note), 0, 127), velocity: clamp(velocity, 1, 127),
			frequency: clamp(frequency, 8, 20000)
		};
		this.#held.set(id, request);
		try {
			await this.resume();
			if (!this.#isCurrent(request) || !this.#context || this.#slots.some((voice) => voice?.request === request)) return;
			if (options.retriggerHeld) this.#restart();
			else this.#start(request, this.#time() + Math.max(0, options.delaySeconds ?? 0));
		} catch (error) {
			if (this.#held.get(id) === request) this.#held.delete(id);
			if (!this.#disposed) this.#report('error', error instanceof Error ? error.message : 'Audio could not start');
		}
	}

	noteOff(id: string): void {
		this.#held.delete(id);
		const playing = this.#slots.find((voice) => voice?.request.id === id);
		if (!playing || !this.#context) return;
		if (playing.start > this.#context.currentTime) { this.#remove(playing); return; }
		const end = playing.voice.release(this.#context.currentTime);
		clearTimeout(playing.timer);
		playing.timer = setTimeout(() => {
			if (this.#slots[playing.slot] === playing) this.#remove(playing);
		}, Math.max(0, (end - this.#context.currentTime) * 1000 + 25));
	}

	allNotesOff(): void {
		this.#held.clear();
		for (const voice of this.#slots) if (voice) this.#remove(voice);
		this.#updateStatus();
	}

	/** Request another PCM window without replaying a decayed recording. */
	wakeCapture(): void {
		if (!this.#disposed) this.#capture?.port.postMessage({ type: 'wake' });
	}

	/** Editing a latched chord starts its notes together, including decayed samples. */
	retriggerHeld(): void {
		if (!this.#disposed && this.#held.size) this.#restart();
	}

	setSource(source: SoundSource, program = this.#program): void {
		const next = clamp(Math.round(program), 0, 127);
		if (!Number.isFinite(next) || this.#disposed || (source === this.#source && next === this.#program)) return;
		const revoice = source !== this.#source || source !== 'pure';
		this.#source = source;
		this.#program = next;
		if (revoice) this.#restart();
		if (source === 'sampled') this.#warmProgram();
		this.#updateStatus();
	}
	setProgram(program: number): void {
		this.setSource(this.#source, program);
	}
	setVolume(volume: number): void {
		if (!Number.isFinite(volume)) return;
		this.#volume = clamp(volume, 0, 1);
		this.#master?.gain.setTargetAtTime(this.#volume, this.#context!.currentTime, 0.02);
	}

	/** Glide every affected voice on the same audio clock without rearticulating. */
	setFrequencies(updates: { id: string; frequency: number }[]): void {
		const frequencies = new Map(updates.filter(({ frequency }) => Number.isFinite(frequency) && frequency > 0).map(({ id, frequency }) => [id, clamp(frequency, 8, 20000)]));
		if (![...this.#held.values()].some((request) => frequencies.has(request.id) && frequencies.get(request.id) !== request.frequency)) return;
		const time = this.#context?.currentTime ?? 0;
		for (const request of this.#held.values()) {
			const frequency = frequencies.get(request.id) ?? request.frequency;
			const changed = request.frequency !== frequency;
			request.frequency = frequency;
			const playing = this.#slots.find((voice) => voice?.request === request);
			if (!playing) continue;
			if (changed) playing.voice.retune(request.frequency, time);
			playing.version = ++this.#voiceVersion;
			// Start a common analysis window, including unchanged chord members.
			playing.captureAt = Math.max(playing.start, time + .06);
			this.#assign(playing.slot, playing.version, request.id, request.frequency, playing.captureAt);
		}
	}

	#isCurrent(request: Request) { return !this.#disposed && this.#held.get(request.id) === request; }
	#time() {
		// Synchronous noteOn calls form a single chord. Reuse one sample clock
		// across the microtask batch, even if a render quantum ticks between them.
		if (this.#attack !== null) return this.#attack;
		const context = this.#context!;
		this.#attack = Math.ceil((context.currentTime + .008) * context.sampleRate / 128) * 128 / context.sampleRate;
		queueMicrotask(() => { this.#attack = null; });
		return this.#attack;
	}
	#assign(slot: number, version: number, id: string | null, frequency: number, time: number) {
		this.#capture?.port.postMessage({ type: 'voice', slot, version, id, frequency, frame: Math.round(time * this.#context!.sampleRate) });
	}
	#slot(): number {
		const free = this.#slots.indexOf(null);
		if (free !== -1) return free;
		const released = this.#slots.findIndex((voice) => voice && !this.#held.has(voice.request.id));
		if (released !== -1) return released;
		return this.#slots.reduce((oldest, voice, index, slots) => voice!.version < slots[oldest]!.version ? index : oldest, 0);
	}
	#start(request: Request, time: number, elapsed = 0) {
		const existing = this.#slots.find((voice) => voice?.request.id === request.id);
		const slot = existing?.slot ?? this.#slot();
		const previous = this.#slots[slot];
		if (previous) {
			if (previous.request.id !== request.id) this.#held.delete(previous.request.id);
			this.#remove(previous);
		}
		const context = this.#context!;
		const gate = context.createGain();
		gate.connect(this.#buses[slot]);
		let source: SoundSource = this.#source === 'pure' ? 'pure' : 'synth';
		const asset = this.#source === 'sampled' && this.#bank?.get(this.#program);
		let voice: SoundingVoice | undefined;
		if (asset) {
			try {
				voice = sampleVoice(context, gate, asset, request.note, request.frequency, request.velocity, time, elapsed);
				source = 'sampled';
			} catch { this.#failedPrograms.add(this.#program); }
		}
		if (!voice) {
			const preset = presetForProgram(this.#program);
			if (source === 'synth' && preset.noise > 0) this.#noise ??= makeNoise(context);
			voice = synthVoice(context, gate, request.frequency, request.velocity, time, preset, this.#noise, source === 'pure');
		}
		const playing: Playing = { request, slot, version: ++this.#voiceVersion, voice, gate, source, start: time, captureAt: time };
		this.#slots[slot] = playing;
		this.#assign(slot, playing.version, request.id, request.frequency, time);
		if (this.#source === 'sampled' && !asset) this.#warmProgram();
		this.#updateStatus();
	}

	#remove(playing: Playing) {
		clearTimeout(playing.timer);
		const now = this.#context!.currentTime;
		const dispose = () => {
			playing.gate.disconnect();
			playing.voice.dispose();
		};
		if (playing.start > now || this.#context!.state !== 'running') dispose();
		else {
			// Never cut a live waveform mid-cycle. Free its slot immediately and
			// let the outgoing gate reach zero before the next scheduled attack.
			playing.gate.gain.setValueAtTime(1, now);
			playing.gate.gain.linearRampToValueAtTime(0, now + FADE);
			playing.voice.stop(now);
			setTimeout(dispose, 30);
		}
		if (this.#slots[playing.slot] === playing) {
			this.#slots[playing.slot] = null;
			this.#assign(playing.slot, ++this.#voiceVersion, null, 0, now);
		}
	}
	#restart() {
		const requests = [...this.#held.values()];
		for (const voice of this.#slots) if (voice) this.#remove(voice);
		if (!requests.length || !this.#context) return;
		const time = this.#time();
		for (const request of requests) this.#start(request, time);
	}
	#warmProgram() {
		if (!this.#bank || this.#disposed) return;
		const program = this.#program;
		const pending = this.#loading.get(program);
		if (pending || this.#bank.get(program)) return pending;
		const loading = this.#bank.load(program).then(() => {
			this.#loading.delete(program);
			this.#failedPrograms.delete(program);
			if (this.#disposed || this.#program !== program || this.#source !== 'sampled') return;
			// Switch only voices still held. A late download joins at the current
			// point in the performance, without a duplicate attack or flattened roll.
			for (const playing of this.#slots) {
				if (!playing || playing.source === 'sampled' || !this.#isCurrent(playing.request)) continue;
				const time = Math.max(playing.start, this.#time());
				this.#start(playing.request, time, time - playing.start);
			}
			this.#updateStatus();
		}).catch(() => {
			this.#loading.delete(program);
			this.#failedPrograms.add(program);
			if (this.#program === program && !this.#disposed) this.#updateStatus();
		});
		this.#loading.set(program, loading);
		return loading;
	}
	#updateStatus() {
		if (this.#disposed) return;
		if (this.#captureFailed) { this.#report('error', 'Audio is available. Reload to restore waveform capture.'); return; }
		if (!this.#context) { this.#report('idle', 'Play a note to start audio'); return; }
		if (this.#source === 'pure') { this.#report('ready', 'Pure sine tones'); return; }
		const name = GM_PROGRAMS[this.#program];
		if (this.#source === 'synth') { this.#report('ready', `${presetForProgram(this.#program).name} synth`); return; }
		if (this.#failedPrograms.has(this.#program)) { this.#report('fallback', `${name} unavailable · synth fallback`); return; }
		const pending = this.#slots.some((voice) => voice && this.#held.has(voice.request.id) && voice.source !== 'sampled');
		if (!this.#bank?.get(this.#program) || pending) this.#report('loading', pending ? `Loading ${name} · synth playing` : `Loading ${name}`);
		else this.#report('ready', `${name} · sampled`);
	}
	#report(state: AudioStatus['state'], message: string) {
		if (state === this.#status.state && message === this.#status.message) return;
		this.#status = { state, message };
		this.options.onStatus?.(this.#status);
	}

	dispose(): void {
		if (this.#disposed) return;
		this.allNotesOff();
		this.#disposed = true;
		this.#bank?.dispose();
		this.#capture?.port.close();
		this.#capture?.disconnect();
		this.#merger?.disconnect();
		for (const bus of this.#buses) bus.disconnect();
		void this.#context?.close();
	}
}
