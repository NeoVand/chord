<script lang="ts">
	import type { PlotNote } from '#lib/types.ts';
	import { voiceColor } from '#lib/music/shape.ts';
	import { centsOffset, justCents } from '#lib/harmony/tuning.ts';

	let { notes, ontune, presets = false }: {
		notes: readonly PlotNote[];
		ontune: (updates: { id: string; cents: number }[]) => void;
		presets?: boolean;
	} = $props();

	const editable = $derived(notes.flatMap((note, i) => {
		if (notes.findIndex((other) => other.midi === note.midi) !== i) return [];
		const cents = centsOffset(note);
		const just = justCents(note.midi, notes[0].midi);
		return [{ note, cents, just, color: voiceColor(i) }];
	}));
	const equal = $derived(editable.length > 0 && editable.every(({ cents }) => Math.abs(cents) < .05));
	const just = $derived(editable.length > 1 && !equal &&
		editable.every((row) => Math.abs(row.cents - row.just) < .05));

	function reference(useJust: boolean) {
		ontune(editable.map((row) => ({ id: row.note.id, cents: useJust ? row.just : 0 })));
	}

	function format(cents: number) {
		if (Math.abs(cents) < .05) return '0.0';
		return `${cents > 0 ? '+' : ''}${cents.toFixed(1)}`;
	}
</script>

<div class="tuning-controls">
	<div class="heading">
		<h3>Fine tuning</h3>
		{#if presets}
			<div class="references" role="group" aria-label="Tuning references">
				<button type="button" disabled={!notes.length} aria-pressed={equal} onclick={() => reference(false)}
					title="Reset all notes to equal temperament">Equal</button>
				<button type="button" disabled={editable.length < 2} aria-pressed={just} onclick={() => reference(true)}
					title={`Tune the intervals to simple ratios from ${notes[0]?.label ?? 'the first note'}`}>Just</button>
			</div>
		{:else}
			<span>±50 cents</span>
		{/if}
	</div>
	{#each editable as row (row.note.id)}
		{@const { note, cents, color } = row}
		<div class="tune-row" style:--note-color={color}>
			<label>
				<span>{note.label}<small>{note.frequency.toFixed(1)} Hz</small></span>
				<input type="range" aria-label={`Tune ${note.label}`} aria-valuetext={`${format(cents)} cents from equal temperament`}
					min="-50" max="50" step="0.1" value={cents}
					style:--position={`${50 + cents}%`}
					oninput={(event) => ontune([{ id: note.id, cents: Number(event.currentTarget.value) }])} />
			</label>
			<button type="button" class="offset" title="Reset this note to equal temperament"
				aria-label={`Reset tuning for ${note.label}`} onclick={() => ontune([{ id: note.id, cents: 0 }])}>{format(cents)} ¢</button>
		</div>
	{:else}
		<p>Play a note to begin tuning.</p>
	{/each}
</div>

<style>
	.tuning-controls { min-width: 0; }
	.heading, .tune-row, label, .references { display: flex; align-items: center; }
	.heading { justify-content: space-between; gap: 8px; margin: 0 0 7px; }
	.heading h3 { color: #f3f3f3; font-size: 15px; font-weight: 600; margin: 0; }
	.heading > span, p { color: #a3a3a3; font-size: 12px; }
	button { cursor: pointer; padding: 0; background: none; border: 0; color: #cecece; font-size: 12px; }
	.references { padding: 2px; gap: 2px; background: #181818; border: 1px solid #303030; border-radius: 8px; }
	.references button { border-radius: 5px; padding: 0 10px; min-height: 26px; font-weight: 600; }
	.references button[aria-pressed=true] { background: #343434; color: white; }
	.references button:hover:not(:disabled) { background: #414141; }
	.tune-row { min-height: 42px; font-variant-numeric: tabular-nums; gap: 6px; }
	label { flex: 1; min-width: 0; gap: 10px; cursor: pointer; }
	label > span { min-width: 65px; font-size: 13px; line-height: 1.25; font-weight: 650; color: var(--note-color); }
	label small { display: block; margin-top: 1px; font-weight: 500; font-size: 11px; color: #aaa; }
	.offset { width: 56px; text-align: right; color: var(--note-color); height: 34px; font-weight: 600; }
	.offset:hover { text-decoration: underline; text-underline-offset: 4px; }
	input[type=range] {
		min-width: 40px;
		width: 100%;
		height: 36px;
		background:
			linear-gradient(#777, #777) center / 1px 11px no-repeat,
			linear-gradient(90deg, #383838 min(50%,var(--position)), var(--note-color) min(50%,var(--position)), var(--note-color) max(50%,var(--position)), #383838 max(50%,var(--position))) center / 100% 3px no-repeat;
	}
	input[type=range]::-webkit-slider-thumb { background: var(--note-color); border: none; }
	input[type=range]::-moz-range-thumb { background: var(--note-color); border: none; }
	input[type=range]::-moz-range-progress { background: transparent; }
	input:focus-visible { outline-color: var(--note-color); }
	p { margin: 8px 0 0; line-height: 1.45; }
	@media (max-width: 700px) {
		.references button { min-height: 32px; }
	}
</style>
