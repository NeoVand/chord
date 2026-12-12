import { describe, it, expect } from 'vitest';
import {
	describe as analyze,
	forms,
	voiceForm,
	revoice,
	singleChange,
	movePitch,
	withOctave
} from './shape';
describe('playing by shape', () => {
	it('finds the root independently of press order and bass, including octave doublings', () => {
		const e = analyze([55, 64, 60, 52]);
		expect(e.symbol).toBe('C/E');
		expect(e.roles).toEqual(['Perfect fifth', 'Major third', 'Root', 'Major third']);
		expect(analyze([55, 48, 52]).title).toBe('C major');
		expect(analyze([60, 48, 55, 51]).labelFor(51)).toBe('E♭');
		expect(analyze([48, 55]).title).toBe('Perfect fifth');
	});
	it('spells thirds, compound pitches, flats and sharps consistently', () => {
		expect(analyze([49, 53, 56]).symbol).toBe('D♭');
		expect(analyze([54, 58, 61], 6).labelFor(58)).toBe('A♯');
		expect(withOctave('B♯', 60)).toBe('B♯3');
		expect(withOctave('C♭', 59)).toBe('C♭4');
		expect(analyze([52, 55, 59, 62]).symbol).toBe('Em7');
		expect(analyze([48, 52, 55, 58, 62]).roles.at(-1)).toBe('Major ninth');
	});
	it('keeps explicit roots for ambiguous inversions, with ordered voices in every key', () => {
		for (let key = 0; key < 12; key++)
			for (const form of forms)
				for (let inversion = 0; inversion < form.steps.length; inversion++) {
					const notes = voiceForm(key, form, inversion);
					const known = analyze(notes, key, 'major', key);
					expect(known.form?.id).toBe(form.id);
					expect(known.inversion).toBe(inversion);
					expect(notes.every((n, i) => i === 0 || n > notes[i - 1])).toBe(true);
				}
	});
	it('keeps register, order and doublings when changing a third, and cycles the bass', () => {
		const original = [67, 60, 64, 76];
		expect(revoice(original, analyze(original), forms[1], 0)).toEqual([67, 60, 63, 75]);
		const first = revoice(original, analyze(original), forms[0], 1);
		expect(first).toEqual([64, 67, 72]);
		const second = revoice(first, analyze(first), forms[0], 2);
		expect(second).toEqual([67, 72, 76]);
		expect(revoice(second, analyze(second), forms[0], 0)).toEqual([60, 64, 67]);
		expect(
			voiceForm(
				0,
				forms.find((form) => form.id === 'add9')!,
				1
			)
		).toEqual([52, 55, 60, 62]);
		expect(revoice([72], analyze([72]), forms[6], 0)).toEqual([72, 76, 79, 83]);
	});
	it('shows a single changed note independent of ordering and accounts for doublings', () => {
		expect(singleChange([48, 52, 55], [55, 51, 48])).toEqual({
			index: 1,
			from: 52,
			to: 51,
			shared: [55, 48]
		});
		expect(singleChange([48, 48, 55], [48, 55, 60])?.from).toBe(48);
		expect(singleChange([48, 52, 55], [48, 53, 57])).toBeNull();
		expect(singleChange([48, 52, 55], [52, 55])).toBeNull();
	});
	it('moves one physical note through the octave boundary without changing other voices', () => {
		expect(movePitch([48, 52, 55], 0, -1)).toEqual([47, 52, 55]);
		expect(movePitch([47, 52, 55], 0, 1)).toEqual([48, 52, 55]);
	});
});
