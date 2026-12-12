import { describe, expect, it } from 'vitest';
import { StableCapture } from './capture';
import { CURVE_POINTS } from './path';
import { ScopeGeometry, selectSource } from './scope-geometry';

const notes = [130.81, 164.81, 196].map((frequency, i) => ({
	id: String(i), frequency, label: ['C3', 'E3', 'G3'][i], midi: [48, 52, 55][i]
}));

describe('retained Scope geometry', () => {
	it('resamples the assigned channels on their shared clock and refines zoom without moving the sweep', () => {
		const capture = new StableCapture();
		const channels = notes.map(({ frequency }, i) =>
			Float32Array.from({ length: 16000 }, (_, j) => (i + 1) / 4 * Math.sin(2 * Math.PI * frequency * j / 48000)));
		capture.history.push({ startFrame: 0, sampleRate: 48000, channels, voiceIds: notes.map((n) => n.id), frequencies: notes.map((n) => n.frequency) });
		const snapshot = capture.update({ notes, active: true, mode: 'instrument' })!;
		const source = structuredClone(selectSource(snapshot, '2d', ['2', '0']));
		const geometry = new ScopeGeometry();
		const request = { key: 'first', view: '2d', tolerance: .002 } as const;
		const first = geometry.prepare({ ...request, source });
		expect(first.arc).toHaveLength(CURVE_POINTS);
		expect(first.peaks[0]).toBeCloseTo(.75, 3);
		expect(first.peaks[1]).toBeCloseTo(.25, 3);
		expect(first.curves[0].positions[0]).toBeCloseTo(snapshot.sample(2, 0) / snapshot.peak);
		expect(first.curves[0].positions.at(-2)).toBeCloseTo(snapshot.sample(0, snapshot.duration) / snapshot.peak);
		const zoom = geometry.prepare({ ...request, tolerance: .0001 });
		expect(zoom.curves[0].positions.length).toBeGreaterThan(first.curves[0].positions.length);
		expect(zoom.curves[0].progress.at(-1)).toBeCloseTo(1);
		expect(zoom.arc).toBeUndefined();
		expect(() => geometry.prepare({ ...request, key: 'stale' })).toThrow('Missing curve source');
	});
	it('keeps all waveform lanes on the same time base and never invents a missing third axis', () => {
		const snapshot = new StableCapture().update({ notes, active: false, mode: 'pure' })!;
		const source = selectSource(snapshot, 'waveform', ['2', '1']);
		const geometry = new ScopeGeometry();
		const wave = geometry.prepare({ key: 'wave', view: 'waveform', tolerance: .001, source });
		expect(wave.curves).toHaveLength(3);
		for (const { positions, progress } of wave.curves) {
			expect(positions[0]).toBeCloseTo(-1.65);
			expect(positions.at(-3)).toBeCloseTo(1.65);
			expect(progress.at(-1)).toBe(1);
		}
		const pair = selectSource(snapshot, '2d');
		expect(geometry.prepare({ key: 'pair', view: '3d', tolerance: .001, source: pair }).curves).toEqual([]);
	});
});
