import { FIFTHS, INTERVALS, NOTE_NAMES, NOTE_COLORS, scaleNames, scaleNotes } from './theory';

export const forms = [
	{ id: 'major', name: 'Major', suffix: '', steps: [0, 4, 7], degrees: [1, 3, 5] },
	{ id: 'minor', name: 'Minor', suffix: 'm', steps: [0, 3, 7], degrees: [1, 3, 5] },
	{ id: 'sus2', name: 'Sus2', suffix: 'sus2', steps: [0, 2, 7], degrees: [1, 2, 5] },
	{ id: 'sus4', name: 'Sus4', suffix: 'sus4', steps: [0, 5, 7], degrees: [1, 4, 5] },
	{ id: 'diminished', name: 'Diminished', suffix: 'dim', steps: [0, 3, 6], degrees: [1, 3, 5] },
	{ id: 'augmented', name: 'Augmented', suffix: '+', steps: [0, 4, 8], degrees: [1, 3, 5] },
	{ id: 'maj7', name: 'Major 7', suffix: 'maj7', steps: [0, 4, 7, 11], degrees: [1, 3, 5, 7] },
	{ id: 'min7', name: 'Minor 7', suffix: 'm7', steps: [0, 3, 7, 10], degrees: [1, 3, 5, 7] },
	{ id: '7', name: 'Dominant 7', suffix: '7', steps: [0, 4, 7, 10], degrees: [1, 3, 5, 7] },
	{ id: 'm7b5', name: 'Half-dim 7', suffix: 'ø7', steps: [0, 3, 6, 10], degrees: [1, 3, 5, 7] },
	{ id: 'dim7', name: 'Diminished 7', suffix: '°7', steps: [0, 3, 6, 9], degrees: [1, 3, 5, 7] },
	{ id: 'minmaj7', name: 'Minor major 7', suffix: 'm(maj7)', steps: [0, 3, 7, 11], degrees: [1, 3, 5, 7] },
	{ id: '6', name: 'Major 6', suffix: '6', steps: [0, 4, 7, 9], degrees: [1, 3, 5, 6] },
	{ id: 'min6', name: 'Minor 6', suffix: 'm6', steps: [0, 3, 7, 9], degrees: [1, 3, 5, 6] },
	{ id: 'add9', name: 'Add 9', suffix: 'add9', steps: [0, 4, 7, 14], degrees: [1, 3, 5, 9] },
	{ id: '9', name: 'Dominant 9', suffix: '9', steps: [0, 4, 7, 10, 14], degrees: [1, 3, 5, 7, 9] }
];
export type Form = (typeof forms)[number];
export const pitch = (n: number) => ((n % 12) + 12) % 12;
export const voiceColor = (index: number) => NOTE_COLORS[index % NOTE_COLORS.length];
export const keyName = (n: number) => FIFTHS.find((k) => k.root === pitch(n))!.label;
export function inKey(n: number, key: number, scale: string) {
	const i = scaleNotes(key, scale).indexOf(pitch(n));
	return i >= 0 ? scaleNames(key, scale)[i] : keyName(n);
}
const letters = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const naturals = [0, 2, 4, 5, 7, 9, 11];
export function spell(rootName: string, degree: number, midi: number) {
	const letter = (letters.indexOf(rootName[0]) + degree - 1) % 7;
	const delta = pitch(midi - naturals[letter] + 6) - 6;
	return letters[letter] + (delta > 0 ? '♯' : '♭').repeat(Math.abs(delta));
}
export function withOctave(name: string, midi: number) {
	const accidental = name
		.slice(1)
		.split('')
		.reduce((n, sign) => n + (sign === '♯' ? 1 : -1), 0);
	return name + (Math.floor((midi - accidental) / 12) - 1);
}

export function voiceForm(root: number, form: Form, inversion = 0) {
	const bass = form.steps[inversion % form.steps.length];
	const notes = form.steps
		.map((step) => {
			while (step < bass) step += 12;
			return 48 + pitch(root) + step;
		})
		.sort((a, b) => a - b);
	if (notes.at(-1)! > 72) return notes.map((n) => n - 12);
	return notes;
}

export function describe(notes: readonly number[], key = 0, scale = 'major', preferred?: number) {
	const sorted = [...notes].sort((a, b) => a - b);
	const pcs = [...new Set(sorted.map(pitch))];
	const bass = pcs[0] ?? key;
	const roots = [...new Set([...(preferred == null ? [] : [pitch(preferred)]), ...pcs])];
	const match = roots.flatMap((root) => {
		const form = forms.find(
			(f) => f.steps.length === pcs.length && f.steps.every((step) => pcs.includes(pitch(root + step)))
		);
		return form ? [{ form, root }] : [];
	})[0];
	const root = match?.root ?? bass;
	const name = inKey(root, key, scale);
	const form = match?.form;
	const inversion = form ? form.steps.findIndex((s) => pitch(root + s) === bass) : 0;
	const distance = sorted.length === 2 ? sorted[1] - sorted[0] : 0;
	const interval =
		sorted.length === 2 ? (distance > 12 ? distance + ' semitones' : INTERVALS[distance].label) : '';
	const labelFor = (midi: number) => {
		const slot = form?.steps.findIndex((s) => pitch(root + s) === pitch(midi)) ?? -1;
		if (slot >= 0 && form) return spell(name, form.degrees[slot], midi);
		if (pitch(midi) === root) return name;
		if (interval && distance <= 12)
			return spell(name, [1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 8][distance], midi);
		return inKey(midi, key, scale);
	};
	const title = form
		? name + ' ' + form.name.toLowerCase()
		: interval || (pcs.length === 1 ? withOctave(name, sorted[0]) : pcs.length + ' notes');
	const symbol = form
		? name + form.suffix + (inversion ? '/' + labelFor(bass) : '')
		: pcs.map(labelFor).join(' · ');
	return {
		name,
		root,
		form,
		inversion,
		title,
		symbol,
		labelFor,
		roles: notes.map((midi, i) => {
			const step = pitch(midi - root);
			if (!step)
				return midi === Math.min(...notes.filter((n) => pitch(n) === root)) &&
					(!i || notes.indexOf(midi) === i)
					? 'Root'
					: midi === sorted[0]
						? 'Unison'
						: 'Octave';
			if (step === 2 && form?.degrees.includes(9)) return 'Major ninth';
			if (step === 6 && form?.id.includes('dim')) return 'Diminished fifth';
			if (step === 8 && form?.id === 'augmented') return 'Augmented fifth';
			if (step === 9 && form?.id === 'dim7') return 'Diminished seventh';
			if (step === 6 && form?.id === 'm7b5') return 'Diminished fifth';
			return INTERVALS[step].label;
		})
	};
}
export type Description = ReturnType<typeof describe>;
/** A change of quality should move the affected voices, including octave doublings.
 * An inversion instead rotates the bass while keeping the original register nearby. */
export function revoice(notes: readonly number[], chord: Description, form: Form, inversion: number) {
	const { root, form: source } = chord;
	if (source && inversion === chord.inversion && source.steps.length === form.steps.length) {
		const adjusted = notes.map((n) => {
			const slot = source.steps.findIndex((s) => pitch(s) === pitch(n - root));
			return n + form.steps[slot] - source.steps[slot];
		});
		if (adjusted.every((n) => n >= 0 && n <= 127)) return adjusted;
	}
	const bass = Math.min(...notes);
	const anchor = bass - (source?.steps[chord.inversion] ?? 0);
	const result = voiceForm(root, form, inversion);
	const shift = anchor + form.steps[inversion % form.steps.length] - result[0];
	const voiced = result.map((n) => n + shift);
	while (Math.min(...voiced) < 0) voiced.forEach((n, i) => (voiced[i] = n + 12));
	while (Math.max(...voiced) > 127) voiced.forEach((n, i) => (voiced[i] = n - 12));
	return voiced;
}

/** Compare physical pitches regardless of press order. A doubled pitch is two voices. */
export function singleChange(before: readonly number[], after: readonly number[]) {
	if (before.length !== after.length || after.length < 2) return null;
	const remaining = [...before];
	const changed: number[] = [];
	const shared: number[] = [];
	after.forEach((midi, i) => {
		const at = remaining.indexOf(midi);
		if (at < 0) changed.push(i);
		else {
			remaining.splice(at, 1);
			shared.push(midi);
		}
	});
	if (changed.length !== 1) return null;
	const index = changed[0];
	return { index, from: remaining[0], to: after[index], shared };
}
export type PitchChange = NonNullable<ReturnType<typeof singleChange>>;

/** Keep each physical voice in its register when moving across the B/C seam. */
export function movePitch(notes: readonly number[], index: number, delta: number) {
	return notes.map((n, i) => (i === index ? Math.min(127, Math.max(0, n + delta)) : n));
}
export const chromaticLabels = NOTE_NAMES.map((n, i) =>
	n.length === 1 ? n : ['', 'D♭', '', 'E♭', '', '', 'F♯', '', 'A♭', '', 'B♭', ''][i]
);
