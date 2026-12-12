<script lang="ts">
	import HarmonyCanvas from './HarmonyCanvas.svelte';
	import TuningControls from './TuningControls.svelte';
	import Icon from './Icon.svelte';
	import VisualTransport from './VisualTransport.svelte';
	import type { InspectionFrame } from '#lib/inspection/session.ts';
	import { voiceColor } from '#lib/music/shape.ts';
	import { partialPairs } from '#lib/harmony/pairs.ts';
	import { centsOffset, MAX_CENTS } from '#lib/harmony/tuning.ts';
	import type { PlotNote } from '#lib/types.ts';
	import type { HarmonicSnapshot, HarmonySceneController, Partial } from '#lib/harmony/types.ts';
	let { view, notes, spectrum, title, frozen, followSound, speed, hasPlayed, sounding,
		getInspection, ontune, onfreeze, onfollow, onspeed, onplay, onstatus, canRecapture, onrecapture }: {
		view: 'overtones' | 'tuning';
		notes: readonly PlotNote[];
		spectrum: HarmonicSnapshot;
		title: string;
		frozen: boolean;
		followSound: boolean;
		speed: number;
		hasPlayed: boolean;
		sounding: boolean;
		getInspection: () => InspectionFrame;
		ontune: (updates: { id: string; cents: number }[]) => void;
		onfreeze: () => void;
		onfollow: () => void;
		onspeed: (value: number) => void;
		onplay: () => void;
		onstatus: (status: string) => void;
		canRecapture?: boolean;
		onrecapture?: () => void;
	} = $props();

	let controller = $state.raw<HarmonySceneController | null>(null);
	let selectedPair = $state<string | null>(null);
	let busy = $state(false);
	let unavailable = $state(false);
	let rendererReady = $state(false);
	const pairs = $derived(partialPairs(spectrum));
	const pair = $derived(pairs.find((item) => item.id === selectedPair) ?? pairs[0]);
	const destination = $derived(pair ? notes.find((note) => note.id === pair.b.voiceId) : undefined);
	const alignment = $derived(destination && pair ? centsOffset(destination) + pair.cents : 0);
	const canAlign = $derived(!!destination && Math.abs(alignment) <= MAX_CENTS);
	const sourceLabel = $derived.by(() => {
		if (!notes.length) return 'Ready to play';
		if (spectrum.projected) return 'Tuning projection';
		if (spectrum.source === 'preview') return 'Modeled preview · Silent';
		if (spectrum.source === 'waiting') return 'Listening for a capture…';
		return sounding ? 'Measured spectrum' : 'Measured spectrum · Sound stopped';
	});

	const samePitch = $derived(pair && Math.abs(pair.cents) < .05);
	const pairIndex = $derived(pair ? pairs.indexOf(pair) : -1);
	function label(partial: Partial) {
		return notes.find((note) => note.id === partial.voiceId)?.label ?? 'Note';
	}
	function color(id: string) {
		return voiceColor(Math.max(0, notes.findIndex((note) => note.id === id)));
	}
	function align() {
		if (pair && destination && canAlign) ontune([{ id: destination.id, cents: alignment }]);
	}
	function nextPair(direction: number) {
		selectedPair = pairs[(pairIndex + direction + pairs.length) % pairs.length]?.id ?? null;
	}
</script>

<div class="harmony-view">
	<div class="scene-column">
		<div class="scene-plot">
			<header>
				<div class="scene-heading">
					<h1>{title}</h1>
					<span class="source-state">{sourceLabel}</span>
				</div>
				<div class="note-chips">
					{#each notes as note, i (note.id)}
						<span style:color={voiceColor(i)}>
							<i></i>{note.label}<small>{note.frequency.toFixed(1)} Hz</small>
						</span>
					{/each}
				</div>
			</header>
			<div class="scene-canvas">
				<HarmonyCanvas options={{
					getState: () => ({ view, notes, spectrum, frozen, followSound, speed, selectedPair: pair?.id ?? null }),
					getInspection, onPickPair: (id) => selectedPair = id, onTune: ontune,
					onBusy: (value) => busy = value,
					onStatus: (status) => {
						unavailable = status === 'unavailable';
						rendererReady = true;
						onstatus(status);
					}
				}} oncontroller={(value) => controller = value} />
				{#if unavailable}
					<div class="scene-message"><p>The visualization is unavailable.</p><span>You can still play and tune each note.</span></div>
				{:else if view === 'tuning' && notes.length < 3}
					<div class="scene-message"><p>Play three notes to see the surface.</p><span>Its two axes tune the second and third notes.</span></div>
				{:else if !notes.length}
					<div class="scene-message"><p>Choose a chord or play a note.</p><button type="button" onclick={onplay}>Play a chord</button></div>
				{:else if !rendererReady}
					<div class="scene-message pending" role="status">Preparing the {view === 'overtones' ? 'spiral' : 'surface'}…</div>
				{/if}
			</div>
			<p class="scene-footnote">
				{#if view === 'overtones'}One octave per turn. Select a pair of peaks.
				{:else if busy}Calculating the surface…
				{:else}Drag the surface to tune. Drag outside it to rotate.{/if}
			</p>
		</div>
		<VisualTransport {frozen} {followSound} {speed} hasNotes={notes.length > 0} {hasPlayed}
			{onfreeze} {onfollow} {onspeed} onreplay={onplay} {canRecapture} {onrecapture}>
			<div class="camera">
				<button type="button" aria-label="Zoom out" onclick={() => controller?.zoom(.8)}><Icon name="zoom-out" size={16}/></button>
				<button type="button" aria-label="Zoom in" onclick={() => controller?.zoom(1.25)}><Icon name="zoom-in" size={16}/></button>
				<button type="button" aria-label="Fit visualization" onclick={() => controller?.fit()}><Icon name="fit" size={16}/>Fit</button>
			</div>
		</VisualTransport>
	</div>
	<aside class="inspector" aria-label={view === 'overtones' ? 'Overtone pair inspector' : 'Tuning inspector'}>
		{#if view === 'overtones'}
			<div class="pair-heading">
				<h2>Overtone pair</h2>
				{#if pairs.length > 1}
					<div class="pair-switch">
						<button type="button" aria-label="Previous pair" onclick={() => nextPair(-1)}><Icon name="left" size={16}/></button>
						<span>{pairIndex + 1} / {pairs.length}</span>
						<button type="button" aria-label="Next pair" onclick={() => nextPair(1)}><Icon name="right" size={16}/></button>
					</div>
				{/if}
			</div>
			{#if pair}
				<div class="pair-notes">
					{#each [pair.a, pair.b] as partial (partial.id)}
						<div>
							<span style:color={color(partial.voiceId)}><i></i>{label(partial)} · Partial {partial.order}</span>
							<strong>{partial.frequency.toFixed(1)} Hz</strong>
						</div>
					{/each}
				</div>
				<div class="difference">
					<div>
						<small>Frequency gap</small>
						<strong>{pair.beatHz.toFixed(2)} <small>Hz</small></strong>
					</div>
					<button type="button" class="align-button" disabled={!canAlign || samePitch} onclick={align}
						title={canAlign ? `Tune ${destination?.label} to ${alignment.toFixed(1)} cents` : 'Alignment is outside the ±50-cent range'}>
						<Icon name="fit" size={16}/>{samePitch ? 'Aligned' : 'Align partials'}
					</button>
				</div>
				<p>
					{#if !samePitch && pair.beatHz >= .01 && pair.beatHz <= 8}
						One beat every {Number((1 / pair.beatHz).toFixed(2))} s.
					{/if}
					{#if samePitch}These two peaks align within 0.05 cents.
					{:else if canAlign}{pair.cents > 0 ? 'Raise' : 'Lower'} {label(pair.b)} by {Math.abs(pair.cents).toFixed(1)} cents to bring these peaks together.
					{:else}These peaks are {Math.abs(pair.cents).toFixed(1)} cents apart. Try another pair for a closer match.{/if}
				</p>
			{:else}
				<p>{notes.length < 2 ? 'Play two notes to compare their overtones.' : spectrum.source === 'waiting' ? 'Listening for the new chord…' : 'No peaks are within 120 cents. Choose a sampled or synth sound for more overtones.'}</p>
			{/if}
			<div class="section"><TuningControls {notes} {ontune} presets /></div>
		{:else}
			<h2>Tuning terrain</h2>
			<p>Lower valleys predict less roughness between the notes. Their shape changes with the instrument.</p>
			<div class="terrain-axes">
				<span style:color={voiceColor(1)}><i></i>Note 2 <b>{notes[1]?.label ?? '—'}</b></span>
				<span style:color={voiceColor(2)}><i></i>Note 3 <b>{notes[2]?.label ?? '—'}</b></span>
			</div>
			<div class="section"><TuningControls {notes} {ontune} presets /></div>
			{#if notes.length >= 3}
				<p>Compare equal temperament with simple ratios from {notes[0].label} using Just. The white dot follows your tuning.</p>
			{/if}
		{/if}
	</aside>
</div>

<style>
	.harmony-view {
		--gutter: clamp(16px, 3vw, 56px);
		display: grid;
		grid-template-columns: minmax(0, 1fr) clamp(296px, 25vw, 380px);
		height: 100%;
		min-height: 0;
		background: #000;
		color: #efefef;
	}
	.inspector {
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		background: #0b0b0b;
		border-left: 1px solid #282828;
		padding: clamp(20px, 3dvh, 34px) clamp(18px, 2vw, 32px);
		scrollbar-width: thin;
		scrollbar-color: #484848 transparent;
	}
	.inspector h2 { font-size: 20px; font-weight: 550; line-height: 1.3; letter-spacing: -.5px; margin: 0; }
	.inspector p { color: #aaa; font-size: 12px; line-height: 1.55; margin: 10px 0 0; }
	.section { border-top: 1px solid #2b2b2b; margin-top: 18px; padding-top: 18px; }
	.scene-column { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
	.scene-plot { flex: 1; min-height: 0; position: relative; isolation: isolate; }
	header { position: absolute; top: clamp(18px, 3dvh, 32px); left: var(--gutter); right: var(--gutter); z-index: 1; pointer-events: none; }
	.scene-heading, .pair-heading, .difference, .pair-notes > div { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.scene-heading { align-items: baseline; }
	h1 { margin: 0; font-size: clamp(24px, 2.6vw, 42px); font-weight: 550; line-height: 1.12; letter-spacing: -.045em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.source-state { color: #aaa; font-size: 12px; white-space: nowrap; }
	.note-chips { display: flex; flex-wrap: wrap; gap: 6px 19px; margin-top: 12px; }
	.note-chips span, .pair-notes span, .terrain-axes span { display: inline-flex; gap: 7px; align-items: center; font-weight: 600; font-size: 14px; }
	.note-chips small { color: #aaa; font-size: 12px; font-weight: 500; }
	i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
	.scene-canvas { position: absolute; inset: 32px 0 21px; }
	.scene-message { position: absolute; inset: 0; display: grid; justify-items: center; align-content: center; gap: 12px; text-align: center; padding: 24px; font-size: 17px; background: #000d; }
	.scene-message span, .pending { color: #b0b0b0; font-size: 13px; }
	.pending { pointer-events: none; }
	.scene-message button { border-radius: 8px; background: #eee; color: #111; padding: 10px 14px; font-weight: 650; font-size: 13px; }
	.scene-footnote { margin: 0; position: absolute; bottom: 13px; left: var(--gutter); right: var(--gutter); pointer-events: none; font-size: 12px; color: #aaa; }
	.pair-switch, .pair-switch button, .align-button { display: flex; align-items: center; justify-content: center; }
	.pair-switch { gap: 2px; }
	.pair-switch span { color: #b6b6b6; text-align: center; white-space: nowrap; font-size: 12px; min-width: 41px; font-variant-numeric: tabular-nums; }
	.pair-switch button { width: 30px; height: 32px; background: none; border: none; border-radius: 6px; }
	.pair-switch button:hover, .align-button:hover:not(:disabled) { background: #333; }
	.pair-notes { margin: 10px 0; }
	.pair-notes > div { padding-block: 5px; }
	.pair-notes strong { font-size: 14px; font-weight: 500; font-variant-numeric: tabular-nums; }
	.difference { margin-top: 16px; }
	.difference strong { display: block; font-size: 26px; line-height: 1.3; font-weight: 550; font-variant-numeric: tabular-nums; }
	.difference small { font-size: 12px; color: #aaa; }
	.align-button { padding: 0 11px; height: 36px; gap: 6px; border: 1px solid #3a3a3a; color: #eee; background: #1a1a1a; border-radius: 8px; font-size: 12px; white-space: nowrap; }
	.terrain-axes { display: flex; justify-content: space-between; gap: 12px; margin-top: 16px; }
	.terrain-axes span { font-size: 12px; }
	.terrain-axes b { font-size: 15px; }
	.camera { display: flex; align-items: center; gap: 4px; }
	.camera button {
		display: flex; gap: 6px; align-items: center; justify-content: center; min-width: 35px; height: 36px;
		color: #ddd; border-radius: 7px; border: 1px solid #323232; background: #171717;
	}
	.camera button:hover:not(:disabled) { color: white; background: #2f2f2f; }
	.camera button:last-child { padding-inline: 10px; }
	@media (max-width: 1060px) {
		.note-chips small { display: none; }
		.scene-canvas { top: 76px; bottom: 34px; }
		.scene-heading { gap: 8px; }
		.source-state { white-space: normal; text-align: right; max-width: 45%; }
	}
	@media (max-width: 700px) {
		.camera button { min-height: 40px; min-width: 40px; }
		.inspector { border-left: none; border-top: 1px solid #292929; padding: 16px var(--gutter); }
		.inspector h2 { font-size: 18px; }
		.section { margin-top: 12px; padding-top: 12px; }
		.harmony-view { display: block; height: auto; }
		.scene-plot { flex: none; height: clamp(320px, 47dvh, 430px); }
		.scene-footnote { font-size: 12px; bottom: 9px; line-height: 1.35; }
		.scene-canvas { top: 82px; bottom: 41px; }
		.note-chips { gap: 9px; margin-top: 8px; }
		.note-chips span { font-size: 12px; }
		.pair-switch button { width: 38px; height: 38px; }
	}
</style>
