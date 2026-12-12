<script lang="ts">
	// MIDI Lab's physical key mapping, pointer-height dynamics and octave strip.
	import { onDestroy } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { innerWidth } from 'svelte/reactivity/window';
	import { noteName } from '#lib/music/theory.ts';

	let {
		active, scale, colors, labels = {}, base, keysEnabled, velocity, highlight = null,
		onNoteOn, onNoteOff, onOctave
	}: {
		active: number[];
		scale: number[];
		colors: Record<number, string>;
		labels?: Record<number, string>;
		base: number;
		keysEnabled: boolean;
		velocity: number | null;
		highlight?: number | null;
		onNoteOn: (note: number, velocity: number, id: string) => void;
		onNoteOff: (id: string) => void;
		onOctave: (base: number) => void;
	} = $props();

	const codes = [
		'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY',
		'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'
	];
	const caps = "AWSEDFTGYHUJKOLP;'";
	const accidentalOffset: Record<number, number> = { 1: -.08, 3: .08, 6: -.12, 8: 0, 10: .12 };
	const naturals = Array.from({ length: 109 }, (_, midi) => midi)
		.filter((note) => accidentalOffset[note % 12] === undefined);
	const typed = new SvelteMap<string, number>();
	const pointers = new SvelteMap<number, number>();
	const accessible = new SvelteSet<number>();
	let focused = $state(48);
	let bed: HTMLDivElement | undefined;
	let keyboardNavigation = false;

	// Keep the physical targets still throughout a drag or multi-touch chord.
	let pointerWindow = $state.raw<{ start: number; count: number } | null>(null);
	const viewport = $derived(innerWidth.current ?? 1440);
	const range = $derived.by(() => {
		if (pointerWindow) return pointerWindow;
		const start = naturals.indexOf(base + (viewport >= 800 ? 0 : 12));
		if (viewport >= 800) return { start, count: 22 };
		if (viewport >= 490) return { start, count: 15 };
		// In the home octave, follow inversions beyond the usual C3–F4 window.
		// A manually shifted keyboard always stays on the octave the player chose.
		if (base !== 36 || !active.length) return { start, count: 11 };
		const lowest = Math.min(...active);
		const highest = Math.max(...active);
		const left = naturals.findLastIndex((midi) => midi <= lowest);
		const right = naturals.findIndex((midi) => midi >= highest);
		if (left < 0 || right < 0 || right - left >= 15) return { start, count: 11 };
		const count = Math.max(11, right - left + 1);
		return { start: Math.max(right - count + 1, Math.min(start, left)), count };
	});
	const count = $derived(range.count);
	const first = $derived(naturals[range.start]);
	const last = $derived(naturals[range.start + count - 1]);
	const focusNote = $derived(Math.max(first, Math.min(last, focused)));
	const keys = $derived.by(() => {
		let whiteIndex = 0;
		return Array.from({ length: last - first + 1 }, (_, i) => {
			const note = first + i;
			const offset = accidentalOffset[note % 12];
			const black = offset !== undefined;
			const left = black ? whiteIndex + offset - .302 : whiteIndex++;
			return { note, black, left: left * 100 / count, width: (black ? .604 : 1) * 100 / count };
		});
	});

	function captureBed(element: HTMLDivElement) {
		bed = element;
		return () => { bed = undefined; };
	}
	function hitVelocity(event: PointerEvent, element: HTMLElement) {
		if (velocity !== null) return velocity;
		const rect = element.getBoundingClientRect();
		const t = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
		return Math.round(24 + Math.pow(t, .85) * 103);
	}
	function pointerDown(note: number, event: PointerEvent) {
		if (event.button !== 0 || !bed) return;
		event.preventDefault();
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		bed.setPointerCapture(event.pointerId);
		pointerWindow = range;
		pointers.set(event.pointerId, note);
		onNoteOn(note, hitVelocity(event, event.currentTarget as HTMLButtonElement), `pointer:${event.pointerId}:${note}`);
	}
	function pointerMove(event: PointerEvent) {
		const previous = pointers.get(event.pointerId);
		if (previous === undefined) return;
		const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('[data-note]');
		const note = key && bed?.contains(key) ? Number(key.dataset.note) : -1;
		if (note === previous) return;
		if (previous >= 0) onNoteOff(`pointer:${event.pointerId}:${previous}`);
		pointers.set(event.pointerId, note);
		if (note >= 0 && key) onNoteOn(note, hitVelocity(event, key), `pointer:${event.pointerId}:${note}`);
	}
	function pointerUp(event: PointerEvent) {
		const note = pointers.get(event.pointerId);
		if (note !== undefined && note >= 0) onNoteOff(`pointer:${event.pointerId}:${note}`);
		pointers.delete(event.pointerId);
		if (!pointers.size) pointerWindow = null;
	}
	function releaseAll() {
		for (const [code, note] of typed) onNoteOff(`typing:${code}:${note}`);
		for (const [id, note] of pointers) if (note >= 0) onNoteOff(`pointer:${id}:${note}`);
		for (const note of accessible) onNoteOff(`accessible:${note}`);
		typed.clear();
		pointers.clear();
		pointerWindow = null;
		accessible.clear();
	}
	function typingBlocked(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented) return true;
		const target = event.target;
		if (!(target instanceof Element)) return false;
		return !!target.closest('input, select, textarea, dialog, [contenteditable="true"], [role="dialog"], [role="button"]:focus')
			|| (keyboardNavigation && !!target.closest('button:focus-visible'));
	}
	function keyDown(event: KeyboardEvent) {
		if (['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key)) {
			keyboardNavigation = true;
		}
		if (!keysEnabled || event.repeat || typingBlocked(event)) return;
		if (event.code === 'KeyZ' || event.code === 'KeyX') {
			event.preventDefault();
			releaseAll();
			onOctave(Math.max(0, Math.min(72, base + (event.code === 'KeyX' ? 12 : -12))));
			return;
		}
		const semitones = codes.indexOf(event.code);
		if (semitones < 0 || typed.has(event.code)) return;
		event.preventDefault();
		const note = base + 12 + semitones;
		typed.set(event.code, note);
		onNoteOn(note, velocity ?? 96, `typing:${event.code}:${note}`);
	}
	function keyUp(event: KeyboardEvent) {
		const note = typed.get(event.code);
		if (note === undefined) return;
		onNoteOff(`typing:${event.code}:${note}`);
		typed.delete(event.code);
	}
	function keyboardKey(event: KeyboardEvent, note: number) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			if (event.repeat || accessible.has(note)) return;
			accessible.add(note);
			onNoteOn(note, velocity ?? 96, `accessible:${note}`);
			return;
		}
		const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (!delta) return;
		event.preventDefault();
		focused = Math.max(first, Math.min(last, note + delta));
		bed?.querySelector<HTMLButtonElement>(`[data-note="${focused}"]`)?.focus();
	}
	function accessibleOff(note: number) {
		if (accessible.delete(note)) onNoteOff(`accessible:${note}`);
	}
	onDestroy(releaseAll);
</script>

<svelte:window
	onpointerdown={() => keyboardNavigation = false} onkeydown={keyDown} onkeyup={keyUp}
	onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp} onblur={releaseAll}
/>
<svelte:document onvisibilitychange={() => { if (document.hidden) releaseAll(); }} />

<div class="keybed" {@attach captureBed} role="group" aria-label="Musical keyboard. A through apostrophe play notes. Z and X change octave.">
	{#each keys as key (key.note)}
		{@const note = key.note}
		{@const label = labels[note] ?? noteName(note)}
		{@const selected = active.includes(note)}
		{@const cap = keysEnabled ? caps[note - base - 12] : ''}
		<button
			type="button"
			class={[key.black ? 'black-key' : 'white-key', selected && 'sounding', highlight === note && 'accented']}
			data-note={note} aria-label={label} aria-pressed={selected} tabindex={note === focusNote ? 0 : -1}
			style:left={`${key.left}%`} style:width={`${key.width}%`}
			style:--note-color={colors[note] ?? 'var(--cyan)'}
			onpointerdown={(event) => pointerDown(note, event)}
			onkeydown={(event) => keyboardKey(event, note)}
			onkeyup={(event) => { if (event.key === ' ' || event.key === 'Enter') accessibleOff(note); }}
			onblur={() => accessibleOff(note)}
			onclick={(event) => {
				if (event.detail !== 0 || (event instanceof PointerEvent && event.pointerType) || accessible.has(note)) return;
				onNoteOn(note, velocity ?? 96, `accessible:${note}`);
				onNoteOff(`accessible:${note}`);
			}}
		>
			{#if selected || note % 12 === 0 || highlight === note}
				<span class="note-label">{key.black && viewport < 490 ? label.replace(/-?\d+$/, '') : label}</span>
			{:else if scale.includes(note % 12)}
				<span class="scale-dot"></span>
			{/if}
			{#if cap}<span class="key-cap">{cap}</span>{/if}
		</button>
	{/each}
</div>

<style>
	.keybed {
		position: relative;
		isolation: isolate;
		height: clamp(108px, 15dvh, 165px);
		overflow: hidden;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		border-radius: 5px;
	}
	button {
		position: absolute;
		top: 0;
		min-width: 0;
		padding: 0;
		background-clip: padding-box;
		border: 1px solid transparent;
		touch-action: none;
		font-size: 12px;
		line-height: 1;
		font-weight: 600;
		transition: filter 90ms, transform 90ms;
	}
	.white-key {
		height: 100%;
		border-radius: 4px 4px 6px 6px;
		color: #55544f;
		background-image: linear-gradient(#dad8d2, #f2f1ed 13%, #eae9e5);
		box-shadow: inset 0 -3px 0 #0002;
	}
	.black-key {
		height: 60%;
		z-index: 1;
		border-radius: 2px 2px 5px 5px;
		color: #bcbab6;
		background-image: linear-gradient(102deg, #272727, #131313 78%, #212121);
		box-shadow: inset 0 -3px 0 #323232, 0 2px 4px #0006;
		border-color: #0b0b0b;
	}
	.sounding, .accented {
		color: #161616;
		background-image: linear-gradient(color-mix(in srgb, var(--note-color) 76%, #fff), var(--note-color) 85%);
		box-shadow: inset 0 -3px 0 #0003;
	}
	.black-key.sounding, .black-key.accented { box-shadow: inset 0 -3px 0 #0003, 0 2px 4px #0005; }
	.accented { filter: brightness(1.15); transform: translateY(2px); }
	.accented::before {
		content: '';
		position: absolute;
		height: 3px;
		width: 40%;
		border-radius: 4px;
		background: white;
		bottom: 6px;
		left: 30%;
	}
	button:active { transform: translateY(2px); filter: brightness(1.07); }
	.note-label, .scale-dot, .key-cap { position: absolute; left: 0; right: 0; pointer-events: none; }
	.key-cap { bottom: 10%; font-weight: 650; }
	.note-label { bottom: 24%; font-size: 12px; font-weight: 700; }
	.black-key .note-label { bottom: 41%; font-size: min(11px, 1.2vw); }
	.black-key .key-cap { bottom: 14%; font-size: 11px; }
	.scale-dot { bottom: 27%; width: 4px; height: 4px; margin: auto; border-radius: 50%; background: #8b8983; opacity: .6; }
	.black-key .scale-dot { bottom: 43%; background: #ccc; }
	.white-key:focus-visible { outline: 2px solid #373737; outline-offset: -5px; }
	.black-key:focus-visible { outline: 2px solid white; outline-offset: -4px; }
	@media (hover: hover) {
		button:hover:not(.accented) { filter: brightness(1.05); }
		.black-key:hover:not(.sounding,.accented) { filter: brightness(1.5); }
	}
	@media (max-width: 799px) {
		.keybed { height: 112px; }
		.black-key .note-label { font-size: 9px; }
	}
	@media (max-width: 489px) {
		.keybed { height: clamp(92px, 13dvh, 107px); }
		.white-key .note-label { font-size: 11px; bottom: 25%; }
		.black-key .note-label { font-size: 10px; letter-spacing: -.5px; }
		.key-cap { font-size: 11px; bottom: 9%; }
	}
	@media (pointer: coarse) and (max-width: 799px) {
		.key-cap { display: none; }
		.white-key .note-label { bottom: 15%; }
		.black-key .note-label { bottom: 22%; }
	}
	@media (prefers-reduced-motion: reduce) { button { transition: none; } }
</style>
