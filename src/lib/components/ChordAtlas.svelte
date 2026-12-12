<script lang="ts">
	import { onDestroy } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import Icon from './Icon.svelte';
	import { describe, keyName, voiceColor, withOctave } from '#lib/music/shape.ts';
	import {
		atlasChord, identifyTriad, nearestVoicing, pitchClass, tonnetz, transformTriad, voicePaths,
		type AtlasChord, type LatticeNode, type LatticeTriangle
	} from '#lib/harmony/atlas.ts';
	import type { PlotNote } from '#lib/types.ts';

	let { notes, title, root, stopToken, onplay, onstop }: {
		notes: readonly PlotNote[];
		title: string;
		root: number;
		stopToken: number;
		onplay: (notes: number[], label: string, sequence?: boolean) => void;
		onstop: () => void;
	} = $props();

	const transformations = [
		{ id: 'parallel', name: 'Parallel' },
		{ id: 'relative', name: 'Relative' },
		{ id: 'leading', name: 'Leading-tone' }
	] as const;
	let previous = $state<number[]>([]);
	let destination = $state<number[]>([]);
	let selectedStep = $state(0);
	let progression = $state<AtlasChord[]>([atlasChord(0), atlasChord(9, 'minor'), atlasChord(5), atlasChord(7)]);
	let running = $state(false);
	let sequenceToken = $state(-1);
	let currentStep = $state(-1);
	let tempo = $state(100);
	let showPaths = $state(true);
	let focused = $state('0:0');
	let focusedTriad = $state<string | null>(null);
	let keyboardFocus = $state(false);
	let latticeFocused = $state(false);
	let hovered = $state<string | null>(null);
	let selectedCell = $state<string | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const compact = $derived((innerWidth.current ?? 1200) <= 880);
	const playing = $derived(running && sequenceToken === stopToken);
	const lattice = $derived(tonnetz(root));
	const midi = $derived(notes.map((note) => note.midi));
	const chord = $derived(identifyTriad(midi));
	const previousChord = $derived(identifyTriad(previous));
	const previousName = $derived(describe(previous, root));
	const currentName = $derived(describe(midi, root));
	const paths = $derived(voicePaths(previous, midi));
	const shared = $derived(paths.filter((path) => path.common).length);
	const comparable = $derived(previous.length === 3 && midi.length === 3 &&
		midi.every((note, i) => note === destination[i]));
	const activeTriangle = $derived.by(() => {
		const choices = lattice.triangles.filter((t) => t.chord.root === chord?.root && t.chord.quality === chord.quality);
		const clicked = choices.find((t) => t.id === selectedCell);
		return clicked ?? choices.sort((a, b) => distance(a) - distance(b))[0];
	});
	const focusedTriangle = $derived(keyboardFocus && latticeFocused
		? lattice.triangles.find((t) => t.id === focusedTriad) : undefined);
	const hoveredTriangle = $derived(focusedTriangle ?? lattice.triangles.find((t) => t.id === hovered));
	const chartCenter = $derived(latticeFocused && keyboardFocus
		? focusedTriangle ? center(focusedTriangle) : (lattice.nodes.find((node) => node.id === focused) ?? { x: 400, y: 250 })
		: activeTriangle ? center(activeTriangle) : { x: 400, y: 250 });

	function name(item: AtlasChord) {
		return keyName(item.root) + (item.quality === 'minor' ? 'm' : '');
	}
	function center(triangle: LatticeTriangle) {
		const [a, b, c] = triangle.nodes;
		return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
	}
	function distance(triangle: LatticeTriangle) {
		const { x, y } = center(triangle);
		return Math.hypot(x - 400, y - 250);
	}
	function points(triangle: LatticeTriangle) {
		return triangle.nodes.map((node) => `${node.x},${node.y}`).join(' ');
	}
	function audition(next: AtlasChord, sequence = false, cell: string | null = null) {
		selectedCell = cell;
		previous = [...midi];
		destination = nearestVoicing(midi, next.notes);
		onplay([...destination], `${keyName(next.root)} ${next.quality}`, sequence);
	}
	function playNode(node: LatticeNode) {
		previous = [];
		selectedCell = null;
		onplay([48 + node.pitch], withOctave(keyName(node.pitch), 48 + node.pitch));
	}
	function navigateTriad(event: KeyboardEvent, triangle: LatticeTriangle) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			if (!event.repeat) audition(triangle.chord, false, triangle.id);
			return;
		}
		const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
		if (!horizontal && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		keyboardFocus = true;
		// Follow the closest triangle in the requested direction. Horizontal
		// moves cross a diagonal edge and vertical moves cross a horizontal one.
		const origin = center(triangle);
		const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
		const target = lattice.triangles.filter((candidate) => {
			const { x, y } = center(candidate);
			return horizontal ? (x - origin.x) * direction > 1 && Math.abs(y - origin.y) < 40
				: (y - origin.y) * direction > 1 && Math.abs(x - origin.x) < 1;
		}).sort((a, b) => {
			const from = center(a), to = center(b);
			return Math.hypot(from.x - origin.x, from.y - origin.y) - Math.hypot(to.x - origin.x, to.y - origin.y);
		})[0];
		if (!target) return;
		(event.currentTarget as SVGElement).ownerSVGElement?.querySelector<SVGElement>(`[data-triad="${target.id}"]`)?.focus();
	}
	function navigate(event: KeyboardEvent, node: LatticeNode) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			if (!event.repeat) playNode(node);
			return;
		}
		const shift = event.key === 'ArrowRight' ? [1, 0] : event.key === 'ArrowLeft' ? [-1, 0]
			: event.key === 'ArrowUp' ? [0, 1] : event.key === 'ArrowDown' ? [0, -1] : null;
		if (!shift) return;
		event.preventDefault();
		keyboardFocus = true;
		const target = lattice.nodes.find((item) => item.q === node.q + shift[0] && item.r === node.r + shift[1]);
		if (!target) return;
		focused = target.id;
		(event.currentTarget as SVGElement).ownerSVGElement?.querySelector<SVGElement>(`[data-node="${target.id}"]`)?.focus();
	}
	function stopSequence() {
		clearTimeout(timer);
		running = false;
		currentStep = -1;
	}
	function playSequence() {
		stopSequence();
		sequenceToken = stopToken;
		running = true;
		let step = 0;
		let deadline = performance.now();
		const token = stopToken;
		const next = () => {
			if (token !== stopToken) { stopSequence(); return; }
			if (step >= progression.length) { stopSequence(); onstop(); return; }
			currentStep = selectedStep = step;
			audition(progression[step++], true);
			// Schedule against a common timeline so drawing or audio work doesn't accumulate drift.
			deadline += 240000 / tempo;
			timer = setTimeout(next, Math.max(0, deadline - performance.now()));
		};
		next();
	}
	function replaceStep() {
		if (!chord) return;
		progression[selectedStep] = { ...chord, notes: [...midi] };
	}
	function moveLabel(next: AtlasChord) {
		const to = nearestVoicing(midi, next.notes);
		const move = voicePaths(midi, to).find((p) => !p.common);
		if (!move) return name(next);
		const after = describe(to, root);
		return `${currentName.labelFor(move.from)} → ${after.labelFor(move.to)}`;
	}
	onDestroy(stopSequence);
</script>

<svelte:window onpointerdown={() => keyboardFocus = false} onkeydown={(event) => { if (event.key === 'Tab') keyboardFocus = true; }} />

<div class="atlas-view">
	<div class="atlas-main">
		<header>
			<h1>{title}</h1>
			<p>{hoveredTriangle ? `Play ${keyName(hoveredTriangle.chord.root)} ${hoveredTriangle.chord.quality}` : 'Play a dot for one note or a triangle for all three.'}</p>
		</header>
		<svg class={['tonnetz', keyboardFocus && 'keyboard-focus']}
			viewBox={compact ? `${chartCenter.x - 236} ${chartCenter.y - 172} 472 344` : '0 48 800 404'}
			onfocusin={() => latticeFocused = true}
			onfocusout={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) latticeFocused = false; }}
			role="group" aria-label="Playable Tonnetz. Horizontal neighbors are fifths, diagonal neighbors are thirds. Select a triangle to play a triad.">
			<defs>
				<linearGradient id="active-triangle" x1="0" x2="1" y1="0" y2="1">
					<stop stop-color={voiceColor(0)} stop-opacity=".29" />
					<stop offset="1" stop-color={voiceColor(2)} stop-opacity=".24" />
				</linearGradient>
			</defs>
			{#each lattice.triangles as triangle (triangle.id)}
				{@const selected = triangle.id === activeTriangle?.id}
				<polygon points={points(triangle)} class={['triad', selected && 'selected']} role="button" data-triad={triangle.id}
					tabindex={triangle.id === (focusedTriangle?.id ?? activeTriangle?.id ?? 'major:0:0') ? 0 : -1}
					onfocus={() => focusedTriad = triangle.id} onblur={() => focusedTriad = null}
					aria-label={`Play ${keyName(triangle.chord.root)} ${triangle.chord.quality} triad`}
					aria-pressed={selected}
					onpointerenter={(event) => { if (event.pointerType === 'mouse') hovered = triangle.id; }}
					onpointerleave={() => hovered = null}
					onclick={(event) => {
						audition(triangle.chord, false, triangle.id);
						if (event.detail > 0) event.currentTarget.blur();
					}}
					onkeydown={(event) => navigateTriad(event, triangle)} />
			{/each}
			{#if activeTriangle}
				{#each activeTriangle.nodes as node, i (node.id)}
					{@const next = activeTriangle.nodes[(i + 1) % 3]}
					<line class="active-edge" x1={node.x} y1={node.y} x2={next.x} y2={next.y} stroke={voiceColor(i)} />
				{/each}
			{/if}
			{#each lattice.nodes as node (node.id)}
				{@const index = notes.findIndex((note) => pitchClass(note.midi) === node.pitch)}
				{@const active = activeTriangle ? activeTriangle.nodes.some((item) => item.id === node.id) : index >= 0}
				{@const highlighted = hoveredTriangle?.nodes.some((item) => item.id === node.id)}
				<g role="button" tabindex={node.id === focused ? 0 : -1} data-node={node.id}
					aria-label={`Play ${keyName(node.pitch)}`} class={['node', active && 'active', highlighted && 'highlighted']}
					style:--note-color={voiceColor(Math.max(0, index))}
					onclick={(event) => { playNode(node); if (event.detail > 0) event.currentTarget.blur(); }}
					onkeydown={(event) => navigate(event, node)}>
					<circle cx={node.x} cy={node.y} r={active ? 25 : 22} />
					<text x={node.x} y={node.y + 5} text-anchor="middle" aria-hidden="true">{keyName(node.pitch)}</text>
				</g>
			{/each}
		</svg>
		<div class="transforms" role="group" aria-label="Chord transformations">
			<span>{chord ? 'Move one note' : 'Select a triangle'}</span>
			{#each transformations as item (item.id)}
				{@const next = chord && transformTriad(chord, item.id)}
				<button type="button" disabled={!next} onclick={() => { if (next) audition(next); }}>
					<span>{item.name} {#if next}<b>{name(next)}</b>{/if}</span>
					{#if next}<small>{moveLabel(next)}</small>{/if}
				</button>
			{/each}
		</div>
	</div>
	<aside class="inspector atlas-inspector" aria-label="Chord relationships and progression">
		<div class="relationship">
			<h2>{comparable && previousChord && chord ? `${name(previousChord)} → ${name(chord)}` : 'Between chords'}</h2>
			{#if comparable}<span class="shared">{shared} {shared === 1 ? 'shared note' : 'shared notes'}</span>{/if}
		</div>
		{#if !comparable}
			<p>Move across an edge to keep two notes. The third moves to the opposite corner.</p>
		{/if}
		<div class="section">
			<div class="row"><h3>Progression</h3><span>4 beats each</span></div>
			<div class="progression" aria-label="Four-step progression">
				{#each progression as step, i (i)}
					<button type="button" class={['progression-step', playing && currentStep === i && 'playing']}
						aria-label={`Progression step ${i + 1}: ${name(step)}`} aria-pressed={selectedStep === i}
						onclick={() => { selectedStep = i; audition(step); }}>
						<small>{i + 1}</small>{name(step)}
					</button>
				{/each}
			</div>
			<button type="button" class="replace" disabled={!chord || playing} onclick={replaceStep}>Use current chord in step {selectedStep + 1}</button>
			<div class="progression-transport">
				<button type="button" class="play-progression" aria-label={playing ? 'Stop progression' : 'Play progression'}
					onclick={() => { if (playing) { stopSequence(); onstop(); } else playSequence(); }}>
					<Icon name={playing ? 'stop' : 'play'} size={14}/>{playing ? 'Stop progression' : 'Play progression'}
				</button>
				<label><input type="number" aria-label="Progression tempo" min="40" max="200" step="1" value={tempo}
					onchange={(event) => tempo = Math.max(40, Math.min(200, Number(event.currentTarget.value) || 100))}/> BPM</label>
			</div>
		</div>
		<div class="section">
			<div class="row"><h3>Voice leading</h3><button type="button" aria-pressed={showPaths} onclick={() => showPaths = !showPaths}>{showPaths ? 'Hide' : 'Show'} paths</button></div>
			{#if showPaths && comparable}
				<div class="voice-paths">
					{#each paths as path, i (i)}
						{@const y = 15 - Math.max(-12, Math.min(12, path.semitones * 4))}
						<div class="voice-path" style:color={voiceColor(i)}>
							<span>{withOctave(previousName.labelFor(path.from), path.from)}</span>
							<svg viewBox="0 0 100 30" aria-hidden="true">
								<path d={`M 4 15 C 46 15 54 ${y} 96 ${y}`} stroke="currentColor" fill="none" stroke-width="1.5" />
								<circle cx="4" cy="15" r="2.5" fill="currentColor" />
								<circle cx="96" cy={y} r="2.5" fill="currentColor" />
							</svg>
							<span>{withOctave(currentName.labelFor(path.to), path.to)}</span>
							<small>{path.common ? 'Same' : (path.semitones > 0 ? '+' : '') + path.semitones}</small>
						</div>
					{/each}
				</div>
				<p>Changes are in semitones.</p>
			{:else if showPaths}
				<p>Choose another triangle to see which notes move and which stay.</p>
			{/if}
		</div>
	</aside>
</div>

<style>
	.atlas-view {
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
	.atlas-main { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
	header { padding: clamp(18px, 3dvh, 32px) var(--gutter) 0; }
	h1 { margin: 0; font-size: clamp(24px, 2.6vw, 42px); font-weight: 550; line-height: 1.12; letter-spacing: -.045em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	header p { margin: 8px 0 0; color: #b5b5b5; font-size: 13px; }
	.tonnetz { display: block; width: 100%; min-height: 0; flex: 1; margin-block: 4px 10px; user-select: none; }
	.triad, .node { outline: none; cursor: pointer; }
	.triad { fill: transparent; stroke: #383838; stroke-width: 1.2; }
	.triad.selected { fill: url(#active-triangle); }
	.triad:hover { fill: #fff1; stroke: #999; }
	.active-edge { pointer-events: none; stroke-width: 2; }
	.node circle { fill: #121212; stroke: #434343; stroke-width: 1.2; }
	.node text { fill: #d5d5d5; font-size: 16px; font-weight: 600; pointer-events: none; }
	.node.highlighted circle, .node:hover circle { fill: #333; stroke: #bababa; }
	.node.active circle { fill: var(--note-color); stroke: var(--note-color); filter: drop-shadow(0 0 13px color-mix(in srgb, var(--note-color) 29%, transparent)); }
	.node.active text { fill: #101010; font-weight: 750; }
	.keyboard-focus .node:focus circle, .keyboard-focus .triad:focus { stroke: white; stroke-width: 3; }
	.transforms {
		display: flex; align-items: center; justify-content: center; gap: 10px; padding: 10px var(--gutter);
		border-top: 1px solid #252525; background: #090909; font-size: 12px; color: #b5b5b5;
	}
	.transforms > span { margin-right: 8px; }
	button { background: none; color: #ccc; font-size: 12px; border: 0; padding: 0; }
	.transforms button {
		display: flex; align-items: center; justify-content: center; gap: 16px; min-height: 40px;
		border: 1px solid #333; border-radius: 8px; padding: 6px 14px; background: #171717; color: white; font-weight: 550;
	}
	.transforms button:hover:not(:disabled), .progression-step:hover { background: #292929; border-color: #555; }
	.transforms b { margin-left: 3px; color: var(--cyan); }
	.transforms small { color: #bbb; font-size: 12px; white-space: nowrap; }
	.relationship, .row, .progression-transport, .play-progression, .voice-path, label { display: flex; align-items: center; }
	.relationship, .row, .progression-transport { justify-content: space-between; gap: 8px; }
	.shared { color: var(--cyan); font-size: 12px; }
	.row h3 { font-size: 15px; margin: 0; font-weight: 600; }
	.row > span, .row button { font-size: 12px; color: #aaa; }
	.row button { min-height: 30px; }
	.progression { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-top: 12px; }
	.progression-step {
		display: grid; place-content: center; gap: 2px; border: 1px solid #373737; background: #181818;
		border-radius: 8px; color: #f0f0f0; font-weight: 650; min-height: 56px; font-size: 16px;
	}
	.progression-step small { font-weight: 500; font-size: 11px; color: #aaa; }
	.progression-step[aria-pressed=true] { background: #262626; border-color: #777; }
	.progression-step.playing { color: var(--cyan); border-color: var(--cyan); background: #65edcb11; }
	.replace { min-height: 38px; text-decoration: underline; text-decoration-color: #777; text-underline-offset: 3px; }
	.replace:hover, .row button:hover { color: white; }
	.progression-transport { margin-top: 5px; }
	.play-progression { justify-content: center; gap: 7px; min-height: 38px; padding-inline: 12px; color: #101010; font-weight: 700; border-radius: 8px; background: #efefef; }
	.play-progression :global(svg) { fill: currentColor; }
	label { gap: 6px; font-size: 12px; color: #bbb; }
	input { background: #191919; border: 1px solid #343434; border-radius: 6px; padding: 0 5px; min-height: 36px; width: 51px; color: white; font-size: 13px; text-align: center; appearance: textfield; }
	input::-webkit-inner-spin-button { appearance: none; }
	.voice-paths { margin-top: 5px; }
	.voice-path { gap: 10px; font-size: 13px; }
	.voice-path span { min-width: 36px; }
	.voice-path svg { height: 31px; flex: 1; }
	.voice-path small { color: #ccc; width: 39px; text-align: right; font-size: 12px; }
	@media (max-width: 700px) {
		.inspector { border-left: none; border-top: 1px solid #292929; padding: 16px var(--gutter); }
		.inspector h2 { font-size: 18px; }
		.section { margin-top: 12px; padding-top: 12px; }
	}
	@media (max-width: 1180px) {
		.transforms > span { display: none; }
		.transforms button { flex-direction: column; gap: 2px; flex: 1; min-width: 0; white-space: nowrap; }
	}
	@media (max-width: 880px) {
		.transforms { padding-inline: 12px; gap: 6px; }
		.transforms button { padding-inline: 5px; }
		.tonnetz { margin-block: 8px; }
	}
	@media (max-width: 700px) {
		.atlas-view { display: block; height: auto; }
		.tonnetz { height: clamp(235px, 65vw, 320px); flex: none; }
		.transforms { gap: 5px; padding: 8px; }
		.transforms button { white-space: normal; padding: 6px 2px; min-height: 58px; }
		.transforms button > span { line-height: 1.35; }
		.node text { font-size: 17px; }
		.play-progression { min-height: 42px; }
		.relationship h2 { font-size: 18px; }
	}
</style>
