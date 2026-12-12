/** Sample-aligned, per-voice PCM tap. Audio is heard through the separate master bus. */
class VoiceCapture extends AudioWorkletProcessor {
	constructor(options) {
		super();
		this.size = options.processorOptions?.blockSize ?? 512;
		this.count = options.processorOptions?.voices ?? 8;
		this.ids = Array(this.count).fill(null);
		this.frequencies = Array(this.count).fill(0);
		this.versions = Array(this.count).fill(-1);
		this.events = [];
		this.active = 0;
		this.silentFrames = 0;
		this.fill = 0;
		this.buffers = Array.from({ length: this.count }, () => new Float32Array(this.size));
		this.startFrame = 0;
		this.port.onmessage = ({ data }) => {
			// A manual recapture must finish even after every sample has faded.
			// Keep the voice generation and any scheduled attacks intact.
			if (data.type === 'wake') { this.silentFrames = 0; return; }
			if (data.type !== 'voice' || data.slot < 0 || data.slot >= this.count) return;
			// Keep earlier slot changes (especially a mute before a delayed note).
			// An immediate Stop still cancels all scheduled attacks for this slot.
			this.events = this.events.filter((event) => event.slot !== data.slot || event.version > data.version || event.frame < data.frame);
			this.events.push(data);
			this.events.sort((a, b) => a.frame - b.frame);
		};
	}
	flush() {
		if (!this.fill) return;
		if (this.active) {
			// A latched piano can remain selected for hours after its last sample.
			// Retain a full second of silence for captures, then sleep until a new
			// assignment or a nonzero input. A muted output still has live input.
			this.silentFrames = this.hasSignal() ? 0 : this.silentFrames + this.fill;
			if (this.silentFrames <= sampleRate) {
				const channels = this.buffers.map((buffer) => buffer.slice(0, this.fill));
				this.port.postMessage({
					startFrame: this.startFrame,
					sampleRate,
					channels,
					voiceIds: this.ids.slice(),
					frequencies: this.frequencies.slice(),
					versions: this.versions.slice()
				}, channels.map((channel) => channel.buffer));
			}
		}
		this.fill = 0;
	}
	hasSignal() {
		for (let channel = 0; channel < this.count; channel++) {
			if (this.ids[channel] === null) continue;
			const buffer = this.buffers[channel];
			for (let i = 0; i < this.fill; i++) if (buffer[i] !== 0) return true;
		}
		return false;
	}
	process(inputs, outputs) {
		const input = inputs[0] ?? [];
		const output = outputs[0]?.[0];
		const length = output?.length ?? input[0]?.length ?? 128;
		if (output) output.fill(0);
		let i = 0;
		while (i < length) {
			const frame = currentFrame + i;
			while (this.events.length && this.events[0].frame <= frame) {
				const event = this.events.shift();
				if (event.version < this.versions[event.slot]) continue;
				this.flush();
				this.silentFrames = 0;
				if (this.ids[event.slot] !== null) this.active--;
				if (event.id !== null) this.active++;
				this.versions[event.slot] = event.version;
				this.ids[event.slot] = event.id;
				this.frequencies[event.slot] = event.frequency;
			}
			const boundary = this.events.length ? Math.min(length, this.events[0].frame - currentFrame) : length;
			if (!this.active) { i = boundary; continue; }
			const count = Math.min(this.size - this.fill, boundary - i);
			if (!this.fill) this.startFrame = frame;
			for (let channel = 0; channel < this.count; channel++) {
				const samples = input[channel];
				const buffer = this.buffers[channel];
				if (!samples || this.ids[channel] === null) buffer.fill(0, this.fill, this.fill + count);
				else if (i === 0 && count === samples.length) buffer.set(samples, this.fill);
				else for (let k = 0; k < count; k++) buffer[this.fill + k] = samples[i + k];
			}
			i += count;
			this.fill += count;
			if (this.fill === this.size) this.flush();
		}
		return true;
	}
}
registerProcessor('chord-voice-capture', VoiceCapture);
