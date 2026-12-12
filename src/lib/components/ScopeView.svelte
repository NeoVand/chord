<script lang="ts">
	import Icon from './Icon.svelte';
	import VisualTransport from './VisualTransport.svelte';
	import TuningControls from './TuningControls.svelte';
	import SignalTraces from './SignalTraces.svelte';
	import Spectrum from './Spectrum.svelte';
	import { voiceColor } from '#lib/music/shape.ts';
	import { resolveAxisIds } from '#lib/inspection/axes.ts';
	import type { InspectionFrame } from '#lib/inspection/session.ts';
	import type { PlotNote, PlotView, ScopeController, SignalMode } from '#lib/types.ts';
	let { visible, notes, title, mode, frame, hasPlayed, frozen, followSound, speed,
		getInspection, getOutput, onfreeze, onfollow, onspeed, onplay, ontune, onstatus, canRecapture, onrecapture }: {
		visible: boolean;
		notes: PlotNote[];
		title: string;
		mode: SignalMode;
		frame: InspectionFrame;
		hasPlayed: boolean;
		frozen: boolean;
		followSound: boolean;
		speed: number;
		getInspection: () => InspectionFrame;
		getOutput: () => AudioNode | null;
		onfreeze: () => void;
		onfollow: () => void;
		onspeed: (value: number) => void;
		onplay: () => void;
		ontune: (updates: { id: string; cents: number }[]) => void;
		onstatus: (status: string) => void;
		canRecapture?: boolean;
		onrecapture?: () => void;
	} = $props();

	const projections = [
		{ id: 'waveform', label: 'Waveform' }, { id: '2d', label: '2D' }, { id: '3d', label: '3D' }
	] as const;
	let view = $state<PlotView>('3d');
	let requestedAxes = $state<string[]>([]);
	let trail = $state(.12);
	let autoRotate = $state(false);
	let magnification = $state(1);
	let unavailable = $state(false);
	let controller: ScopeController | null = null;
	const axisIds = $derived(resolveAxisIds(notes, requestedAxes));
	const axisCount = $derived(view === '2d' ? 2 : view === '3d' ? 3 : 0);
	const displayedNotes = $derived(view === 'waveform' ? notes :
		axisIds.slice(0, axisCount).flatMap((id) => notes.find((note) => note.id === id) ?? []));
	const missingNotes = $derived(Math.max(0, (axisCount || 1) - displayedNotes.length));
	const fallbackView = $derived(notes.length > 1 ? '2d' : 'waveform');
	const captureLabel = $derived.by(() => {
		if (!notes.length) return 'Ready to play';
		if (frame.signal?.preview) return 'Silent sine preview';
		if (frame.captureStatus === 'capturing') return frame.signal ? 'Previous capture · Updating' : 'Capturing…';
		return frame.signal ? 'Captured signal' : 'No capture yet';
	});

	function noteColor(id: string) {
		return voiceColor(Math.max(0, notes.findIndex((note) => note.id === id)));
	}
	function chooseAxis(index: number, id: string) {
		const next = [...axisIds];
		const other = next.indexOf(id);
		if (other !== -1 && other !== index) next[other] = next[index];
		next[index] = id;
		requestedAxes = next;
	}
	function attachCanvas(canvas: HTMLCanvasElement) {
		let disposed = false;
		void import('#lib/visualization/scope.ts').then(async ({ createScope }) => {
			if (disposed) return;
			const scope = await createScope(canvas, {
				getState: () => ({ view, mode, notes, axisIds, speed, frozen, followSound, trail, autoRotate, active: hasPlayed && !frame.signal?.preview }),
				getInspection,
				isVisible: () => visible,
				onZoom: (zoom) => magnification = zoom,
				onStatus: (status) => {
					unavailable = status === 'unavailable';
					onstatus(status);
				}
			});
			if (disposed) scope.dispose();
			else controller = scope;
		}).catch(() => {
			if (!disposed) {
				unavailable = true;
				onstatus('unavailable');
			}
		});
		return () => {
			disposed = true;
			controller?.dispose();
			controller = null;
		};
	}
</script>

<div class="scope-view">
	<div class="scope-main">
		<div class="plot-stage">
			<canvas class="scope-canvas" {@attach attachCanvas}
				aria-label={`${view.toUpperCase()} visualization of ${displayedNotes.map((note) => note.label).join(', ') || 'no active notes'}`}></canvas>
			<header>
				<div class="plot-heading">
					<h1>{title}</h1>
					<div class="axis-notes">
						{#each displayedNotes as note, i (note.id)}
							<span style:color={noteColor(note.id)}>
								{#if view !== 'waveform'}<b>{['X','Y','Z'][i]}</b>{/if}{note.label}<small>{note.frequency.toFixed(1)} Hz</small>
							</span>
						{/each}
					</div>
				</div>
				<div class="view-tabs" role="group" aria-label="Visualization view">
					{#each projections as tab (tab.id)}
						<button type="button" aria-pressed={view === tab.id} onclick={() => view = tab.id}>{tab.label}</button>
					{/each}
				</div>
			</header>
			<div class="canvas-status">
				<i class={{ audible: frame.transport.audible }}></i>{captureLabel}
				{#if hasPlayed && notes.length && !frame.signal?.preview}<span>{frame.transport.audible ? 'Audible' : 'Silent'}</span>{/if}
			</div>
			{#if unavailable}
				<div class="empty-stage"><p>The visualization is unavailable.</p><small>You can still play notes and inspect the individual waves.</small></div>
			{:else if !notes.length}
				<div class="empty-stage"><p>Choose a chord or play a note.</p><button type="button" onclick={onplay}>Play a chord</button></div>
			{:else if missingNotes}
				<div class="empty-stage">
					<p>Play {missingNotes === 1 ? 'one more note' : `${missingNotes} more notes`} for a {view.toUpperCase()} curve.</p>
					<button type="button" onclick={() => view = fallbackView}>{fallbackView === '2d' ? 'See this pair in 2D' : 'See the waveform'}</button>
				</div>
			{/if}
			{#if !missingNotes && notes.length}
				<p class="canvas-hint">{view === '3d' ? 'Drag to orbit · Shift-drag to pan' : 'Drag to pan'} · Scroll to zoom</p>
			{/if}
		</div>
		<VisualTransport {frozen} {followSound} {speed} hasNotes={notes.length > 0} {hasPlayed}
			showSweepDuration {onfreeze} {onfollow} {onspeed} onreplay={onplay} {canRecapture} {onrecapture}>
			<div class="camera">
				{#if view === '3d'}
					<button type="button" class="orbit" aria-label="Automatically orbit the shape"
						aria-pressed={autoRotate} title="Orbit automatically while the visual clock runs" onclick={() => autoRotate = !autoRotate}>
						<Icon name="orbit" size={16}/><span>Orbit</span>
					</button>
					<button type="button" aria-label="Reset rotation" title="Reset 3D rotation" onclick={() => controller?.resetView()}><Icon name="reset" size={15}/></button>
				{/if}
				<button type="button" aria-label="Zoom out" title="Zoom out" onclick={() => controller?.zoom(.8)}><Icon name="zoom-out" size={16}/></button>
				<output aria-label="Current magnification">{magnification.toFixed(magnification >= 10 ? 0 : 1)}×</output>
				<button type="button" aria-label="Zoom in" title="Zoom in" onclick={() => controller?.zoom(1.25)}><Icon name="zoom-in" size={16}/></button>
				<button type="button" aria-label="Fit curve" title="Fit the complete curve" onclick={() => controller?.fitView()}><Icon name="fit" size={16}/>Fit</button>
			</div>
		</VisualTransport>
	</div>
	<aside class="inspector scope-inspector" aria-label="Scope inspector">
		<h2>{view === 'waveform' ? 'Individual waves' : 'Shape axes'}</h2>
		{#if view !== 'waveform'}
			<div class="axis-selectors">
				{#each ['X','Y','Z'].slice(0, axisCount) as axis, i (axis)}
					<label style:color={noteColor(axisIds[i])}>
						<span>{axis}</span>
						<select aria-label={`${axis} axis note`} value={axisIds[i] ?? ''} disabled={notes.length <= i}
							onchange={(event) => chooseAxis(i, event.currentTarget.value)}>
							{#if !axisIds[i]}<option value="" disabled>—</option>{/if}
							{#each notes as note (note.id)}
								<option value={note.id}>{note.label}</option>
							{/each}
						</select>
					</label>
				{/each}
			</div>
		{/if}
		<div class="scope-traces">
			{#if visible}
				<SignalTraces {notes} {view} {getInspection} getProgress={() => controller?.getTraceProgress() ?? getInspection().transport.progress}/>
			{/if}
		</div>
		<label class="tail-control">
			<span>Tail length</span>
			<input type="range" aria-label="Tail length" aria-valuetext={`${Math.round(trail * 100)} percent of the curve`}
				min="0.02" max="0.35" step="0.005" bind:value={trail} style:--level={`${(trail - .02) / .33 * 100}%`} />
			<span class="tail-value">{Math.round(trail * 100)}%</span>
		</label>
		<div class="section"><TuningControls {notes} {ontune} presets /></div>
		<div class="section output-spectrum" title="Live output follows the volume. Captured waves remain after the sound fades.">
			{#if visible}<Spectrum getSource={getOutput}/>{/if}
		</div>
	</aside>
</div>

<style>
	.scope-view {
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
		padding: clamp(14px, 2dvh, 24px) clamp(18px, 2vw, 32px);
		scrollbar-width: thin;
		scrollbar-color: #484848 transparent;
	}
	.inspector h2 { font-size: 20px; font-weight: 550; line-height: 1.3; letter-spacing: -.5px; margin: 0; }
	.section { border-top: 1px solid #2b2b2b; margin-top: 12px; padding-top: 12px; }
	.scope-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
	.plot-stage { flex: 1; min-height: 0; position: relative; overflow: hidden; }
	.scope-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
	header { position: absolute; inset: clamp(18px, 3dvh, 32px) var(--gutter) auto; display: flex; justify-content: space-between; gap: 12px; pointer-events: none; }
	.plot-heading { min-width: 0; }
	h1 { margin: 0; font-size: clamp(24px, 2.6vw, 42px); font-weight: 550; line-height: 1.12; letter-spacing: -.045em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.axis-notes, .axis-notes span, .view-tabs, .canvas-status, .axis-selectors, .axis-selectors label, .tail-control { display: flex; align-items: center; }
	.axis-notes { flex-wrap: wrap; margin-top: 12px; gap: 7px 16px; }
	.axis-notes span { gap: 6px; font-size: 14px; font-weight: 600; }
	.axis-notes b { font-size: 11px; font-weight: 700; opacity: .8; }
	.axis-notes small { color: #aaa; font-weight: 500; font-size: 12px; }
	.view-tabs { align-self: flex-start; padding: 3px; gap: 2px; border: 1px solid #303030; border-radius: 10px; background: #151515ef; pointer-events: auto; }
	.view-tabs button { background: none; padding: 0 13px; height: 31px; border: none; border-radius: 6px; font-size: 12px; font-weight: 600; color: #bbb; }
	.view-tabs button:hover { background: #292929; }
	.view-tabs button[aria-pressed=true] { background: #383838; color: white; }
	.canvas-status, .canvas-hint { position: absolute; bottom: 14px; margin: 0; color: #aaa; font-size: 12px; line-height: 1.4; pointer-events: none; }
	.canvas-status { left: var(--gutter); gap: 8px; }
	.canvas-status i { height: 6px; width: 6px; border-radius: 50%; background: #777; }
	.canvas-status .audible { background: var(--cyan); box-shadow: 0 0 8px var(--cyan); }
	.canvas-status span { color: #ddd; }
	.canvas-hint { right: var(--gutter); }
	.empty-stage { position: absolute; inset: 70px 0 40px; display: grid; justify-items: center; align-content: center; text-align: center; padding: 20px; gap: 16px; font-size: 16px; pointer-events: none; }
	.empty-stage small { color: #bbb; }
	.empty-stage button { border: 0; padding: 10px 14px; background: #eee; color: #111; border-radius: 8px; font-size: 13px; font-weight: 650; pointer-events: auto; }
	.axis-selectors { gap: 7px; margin-top: 14px; }
	.axis-selectors label { flex: 1; min-width: 0; height: 36px; padding: 0 5px 0 9px; border-radius: 7px; border: 1px solid #323232; background: #181818; font-size: 12px; font-weight: 700; }
	.axis-selectors select { min-width: 0; width: 100%; height: 100%; border: 0; appearance: auto; padding: 0 0 0 5px; background: transparent; color: #eee; font-size: 13px; font-weight: 550; cursor: pointer; }
	.axis-selectors select:disabled { color: #aaa; cursor: default; }
	.scope-traces { margin-top: 14px; }
	.output-spectrum :global(.spectrum-caption) { font-size: 12px; color: #ccc; }
	.output-spectrum :global(.spectrum-caption span:last-child) { color: #aaa; }
	.tail-control { justify-content: space-between; gap: 12px; font-size: 12px; color: #ccc; margin-top: 6px; }
	.tail-control input { flex: 1; min-width: 0; width: 100%; height: 32px; background: linear-gradient(to right, #ddd var(--level), #444 var(--level)) center / 100% 3px no-repeat; }
	.tail-value { min-width: 34px; text-align: right; font-variant-numeric: tabular-nums; }
	.output-spectrum :global(.spectrum-plot) { height: clamp(38px, 5dvh, 64px); }
	.camera output { width: 43px; text-align: center; font-variant-numeric: tabular-nums; }
	.camera .orbit { padding: 0 10px; }
	.camera .orbit[aria-pressed=true] { color: var(--cyan); border-color: var(--cyan); }
	.camera { display: flex; align-items: center; gap: 4px; }
	.camera button {
		display: flex; gap: 6px; align-items: center; justify-content: center; min-width: 35px; height: 36px;
		color: #ddd; border-radius: 7px; border: 1px solid #323232; background: #171717;
	}
	.camera button:hover:not(:disabled) { color: white; background: #2f2f2f; }
	.camera button:last-child { padding-inline: 10px; }
	@media (min-width: 701px) {
		.scope-view { container: scope / size; }
	}
	@container scope (max-height: 585px) {
		.inspector { padding-block: 13px; }
		.section { margin-top: 8px; padding-top: 8px; }
		.axis-selectors, .scope-traces { margin-top: 8px; }
		.output-spectrum :global(.spectrum-plot) { height: 36px; }
	}
	@container scope (max-height: 535px) {
		.inspector h2, .scope-traces :global(.trace-caption) { display: none; }
		.inspector { padding-block: 11px; }
		.axis-selectors { margin-top: 0; }
	}
	@media (max-width: 1130px) {
		.camera .orbit span { display: none; }
		.camera .orbit { padding: 0; }
		.canvas-hint { display: none; }
		.axis-notes small { display: none; }
	}
	@media (max-width: 920px) {
		.view-tabs button { padding: 0 9px; }
		.axis-notes { gap: 5px 10px; }
		.axis-notes span { font-size: 12px; }
		.axis-notes b { display: none; }
	}
	@media (max-width: 700px) {
		.camera button { min-height: 40px; min-width: 40px; }
		.inspector { border-left: none; border-top: 1px solid #292929; padding: 16px var(--gutter); }
		.inspector h2 { font-size: 18px; }
		.scope-view { display: block; height: auto; }
		.plot-stage { flex: none; height: clamp(310px, 43dvh, 420px); }
		header { top: 16px; gap: 8px; }
		h1 { font-size: 21px; }
		.view-tabs button { padding: 0 10px; min-height: 34px; }
		.axis-selectors label { min-height: 40px; }
		.camera .orbit span { display: inline; }
		.camera .orbit { padding-inline: 8px; }
		.canvas-status { bottom: 9px; }
		.scope-traces { margin-top: 12px; }
		.output-spectrum :global(.spectrum-plot) { height: 44px; }
	}
	@media (max-width: 370px) {
		.camera .orbit span { display: none; }
		.camera .orbit { padding-inline: 0; }
		.view-tabs button { padding: 0 7px; }
	}
</style>
