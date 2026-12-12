<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Icon from '#lib/components/Icon.svelte';
	import InstrumentHeader from '#lib/components/InstrumentHeader.svelte';
	import InstrumentDock from '#lib/components/InstrumentDock.svelte';
	import ChordExplorer from '#lib/components/ChordExplorer.svelte';
	import ChordShape from '#lib/components/ChordShape.svelte';
	import ScopeView from '#lib/components/ScopeView.svelte';
	import HarmonyView from '#lib/components/HarmonyView.svelte';
	import ChordAtlas from '#lib/components/ChordAtlas.svelte';
	import {
		InspectionSession,
		EMPTY_INSPECTION_FRAME,
		type InspectionFrame
	} from '#lib/inspection/session.ts';
	import { tunedFrequency, clampCents } from '#lib/harmony/tuning.ts';
	import type { Workspace } from '#lib/harmony/types.ts';
	import { ChordAudio, type NoteOptions } from '#lib/audio/chord-audio.ts';
	import { scaleNotes, diatonicChords, type Chord } from '#lib/music/theory.ts';
	import {
		describe,
		pitch,
		withOctave,
		voiceColor,
		revoice,
		singleChange,
		movePitch,
		type Form
	} from '#lib/music/shape.ts';
	import type { PlotNote, SignalMode, AudioStatus } from '#lib/types.ts';

	let ready = $state(false);
	let workspace = $state<Workspace>('shape');
	const visited = new SvelteSet<Workspace>();
	let harmonicView = $state<'overtones' | 'tuning'>('overtones');
	let inspectionFrame = $state.raw<InspectionFrame>(EMPTY_INSPECTION_FRAME);
	const spectrum = $derived(inspectionFrame.spectrum);
	const captureState = $derived(inspectionFrame.captureStatus);
	const audible = $derived(inspectionFrame.transport.audible);
	let inspection: InspectionSession | null = null;
	let stopToken = $state(0);
	let root = $state(0);
	let scaleId = $state('major');
	let explorerTab = $state<'chords' | 'intervals'>('chords');
	let selectedInterval = 7;
	let mode = $state<SignalMode>('instrument');
	let instrumentEngine = $state<'sampled' | 'synth'>('sampled');
	let programs = $state({ sampled: 0, synth: 0 });
	const program = $derived(programs[instrumentEngine]);
	let volume = $state(0.55);
	let latch = $state(true);
	let keysEnabled = $state(true);
	let velocity = $state<number | null>(null);
	let base = $state(36);
	let speed = $state(0.05);
	let frozen = $state(false);
	let followSound = $state(true);
	let pianoOpen = $state(false);
	let fullscreenActive = $state(false);
	let immersive = $state(false);
	// A short gesture can end before a full measurement exists.
	let measuring = $state(false);
	let hasPerformed = $state(false);
	let scopeBackend = $state('');
	let harmonyBackend = $state('');
	const gpuStatus = $derived(
		workspace === 'scope'
			? scopeBackend
			: workspace === 'chords' || workspace === 'shape'
				? ''
				: harmonyBackend
	);
	let audioStatus = $state<AudioStatus>({ state: 'idle', message: '' });
	let notice = $state('');
	let midiLabel = $state('Connect MIDI');
	let midiConnected = $state(false);
	let audio: ChordAudio | null = null;
	let app: HTMLElement | undefined;
	let help: HTMLDialogElement | undefined;
	let midi: MIDIAccess | null = null;
	const physical = new SvelteSet<string>();
	const pedal = new SvelteSet<string>();
	const pitches = $derived(scaleNotes(root, scaleId));
	type Voice = { id: string; midi: number };
	type Selection = {
		voices: Voice[];
		preferred?: number;
		key: number;
		scale: string;
		cents: Record<number, number>;
	};
	function voicing(midis: number[], preferred?: number): Selection {
		return {
			voices: midis.slice(0, 8).map((midi, i) => ({ midi, id: 'chord:' + i })),
			preferred,
			key: root,
			scale: scaleId,
			cents: {}
		};
	}
	let selection = $state.raw<Selection>({
		voices: [48, 52, 55].map((midi, i) => ({ id: 'chord:' + i, midi })),
		preferred: 0,
		key: 0,
		scale: 'major',
		cents: {}
	});
	let previous = $state.raw<Selection | null>(null);
	let held = $state.raw<Voice[]>([]);
	let highlight = $state<number | null>(null);
	let solo = $state<number | null>(null);
	let rolling = $state(false);
	let rolledKeys = $state.raw<number[]>([]);
	let action = $state('');
	let timers: ReturnType<typeof setTimeout>[] = [];
	const midis = $derived(selection.voices.map((n) => n.midi));
	const chord = $derived(describe(midis, selection.key, selection.scale, selection.preferred));
	const previousNotes = $derived(previous?.voices.map((n) => n.midi) ?? []);
	const lastChord = $derived(
		previous ? describe(previousNotes, previous.key, previous.scale, previous.preferred) : null
	);
	const change = $derived(singleChange(previousNotes, midis));
	const title = $derived(chord.title);
	const plotNotes = $derived(
		selection.voices.map(({ id, midi }): PlotNote => ({
			id,
			midi,
			frequency: tunedFrequency(midi, selection.cents[midi] ?? 0),
			label: withOctave(chord.labelFor(midi), midi)
		}))
	);
	const sounding = $derived(held.length > 0 || solo !== null);
	const keyColors = $derived(Object.fromEntries(plotNotes.map((note, i) => [note.midi, voiceColor(i)])));
	const active = $derived(
		solo !== null ? [solo] : !hasPerformed ? midis : rolling ? rolledKeys : held.map((n) => n.midi)
	);
	function captureApp(element: HTMLElement) {
		app = element;
		return () => {
			app = undefined;
		};
	}
	function captureHelp(element: HTMLDialogElement) {
		help = element;
		return () => {
			help = undefined;
		};
	}
	function fail(error: unknown) {
		notice = error instanceof Error ? error.message : 'Sound could not start. Try playing again.';
	}
	function playVoice(note: PlotNote, strike = 96, options?: NoteOptions) {
		void audio?.noteOn(note.id, note.midi, strike, note.frequency, options).catch(fail);
	}
	function later(fn: () => void, ms: number) {
		timers.push(setTimeout(fn, ms));
	}
	function clearTimers() {
		for (const timer of timers) clearTimeout(timer);
		timers = [];
		rolling = false;
		rolledKeys = [];
		highlight = null;
		action = '';
	}
	function stopVoices() {
		clearTimers();
		audio?.allNotesOff();
		held = [];
		physical.clear();
		pedal.clear();
		solo = null;
	}
	function finishCapture() {
		if (measuring) measuring = inspection?.finish() ?? false;
	}
	function stopSound() {
		finishCapture();
		stopToken++;
		stopVoices();
	}
	function replace(next: Selection) {
		if (!next.voices.length) return;
		if (next.voices.map((n) => n.midi).join() !== midis.join()) previous = selection;
		selection = next;
	}
	function trigger(next: Selection, sequence = false, roll = false) {
		if (!sequence) stopToken++;
		stopVoices();
		inspection?.clear();
		notice = '';
		measuring = true;
		hasPerformed = true;
		replace(next);
		held = selection.voices;
		const sorted = [...plotNotes].sort((a, b) => a.midi - b.midi);
		const step = roll ? 310 : 0;
		rolling = roll;
		sorted.forEach((note, i) => {
			playVoice(note, velocity ?? 88, { delaySeconds: (step * i) / 1000 });
			if (roll)
				later(() => {
					rolledKeys = [...rolledKeys, note.midi];
					highlight = note.midi;
				}, i * step);
		});
		if (roll)
			later(() => {
				rolling = false;
				highlight = null;
			}, step * sorted.length);
		if (!latch && !sequence)
			later(
				() => {
					if (!latch) stopSound();
				},
				1400 + step * (sorted.length - 1)
			);
	}
	function playPreview() {
		trigger(selection);
	}
	function playChord(item: Chord) {
		trigger(voicing(item.notes, pitch(item.notes[0])));
	}
	function chooseKey(nextRoot: number, nextScale = scaleId) {
		root = nextRoot;
		scaleId = nextScale;
		if (explorerTab === 'intervals') playInterval(selectedInterval);
		else {
			const chord = diatonicChords(root, scaleId)[0];
			if (chord) playChord(chord);
		}
	}
	function playInterval(semitones: number) {
		selectedInterval = semitones;
		trigger(voicing([48 + root, 48 + root + semitones], root));
	}
	function playAtlas(notes: number[], label: string, sequence = false) {
		trigger(voicing(notes), sequence);
	}
	function playForm(form: Form, inversion: number) {
		const nextRoot = chord.root;
		trigger(voicing(revoice(midis, chord, form, inversion), nextRoot));
	}
	function moveNote(i: number, delta: number, continued = false) {
		const old = plotNotes[i];
		if (!old) return;
		const next = movePitch(midis, i, delta);
		if (old.midi === next[i] || next.some((m, j) => j !== i && m === next[i])) return;
		// A drag spanning several pitches is one comparison.
		const anchor = continued ? previous : selection;
		trigger(voicing(next, anchor?.preferred ?? chord.root));
		previous = anchor;
		if (!change) action = old.label + ' → ' + plotNotes[i].label;
		else {
			const distance = Math.abs(change.to - change.from);
			action =
				distance + ' semitone' + (distance === 1 ? '' : 's') + (change.to > change.from ? ' up' : ' down');
		}
	}
	function addNote(pc: number) {
		if (midis.length >= 8) return;
		const low = Math.min(...midis);
		const next = low + pitch(pc - low);
		if (next <= 127) trigger(voicing([...midis, next], chord.root));
	}
	function removeNote(i: number) {
		if (midis.length > 1)
			trigger(
				voicing(
					midis.filter((_, index) => index !== i),
					chord.root
				)
			);
	}
	function compare() {
		if (previous) {
			root = previous.key;
			scaleId = previous.scale;
			trigger(previous);
		}
	}
	function hearNote(i: number) {
		const note = plotNotes[i];
		if (!note) return;
		stopSound();
		hasPerformed = true;
		solo = note.midi;
		highlight = note.midi;
		action = note.label + ' · ' + chord.roles[i] + ' · ' + note.frequency.toFixed(1) + ' Hz';
		const id = 'listen:' + note.id;
		playVoice({ ...note, id }, velocity ?? 92);
		later(() => {
			audio?.noteOff(id);
			solo = null;
			highlight = null;
			action = '';
		}, 1000);
	}
	function tuneNotes(updates: { id: string; cents: number }[]) {
		const cents = { ...selection.cents };
		for (const update of updates) {
			const note = plotNotes.find((n) => n.id === update.id);
			if (note) cents[note.midi] = clampCents(update.cents);
		}
		if (Object.keys(cents).every((k) => cents[+k] === (selection.cents[+k] ?? 0))) return;
		selection = { ...selection, cents };
		if (held.length) inspection?.retune();
		else {
			measuring = false;
			inspection?.clear();
		}
		audio?.setFrequencies(plotNotes.map((n) => ({ id: n.id, frequency: n.frequency })));
	}
	function changeWorkspace(next: Workspace) {
		workspace = next;
		if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'instant' });
		visited.add(next);
		if (next === 'overtones' || next === 'tuning') harmonicView = next;
		if (solo !== null) stopSound();
		if (!rolling) highlight = null;
	}
	function backendLabel(status: string) {
		return status === 'webgpu' ? 'WebGPU' : status === 'webgl' ? 'WebGL fallback' : 'Renderer unavailable';
	}
	function getInspection() {
		return inspection?.frame ?? EMPTY_INSPECTION_FRAME;
	}
	function noteOn(midi: number, strike: number, id: string) {
		stopToken++;
		clearTimers();
		notice = '';
		if (solo !== null || held.some((n) => n.id.startsWith('chord:'))) stopVoices();
		const existing = held.find((n) => n.midi === midi && !physical.has(n.id));
		physical.add(id);
		if (latch && existing && !id.startsWith('midi:')) {
			audio?.noteOff(existing.id);
			held = held.filter((n) => n.id !== existing.id);
			if (held.length) {
				inspection?.clear();
				replace({ ...selection, voices: held, preferred: undefined });
				audio?.retriggerHeld();
			} else finishCapture();
			return;
		}
		if (held.length >= 8 && !held.some((n) => n.id === id)) {
			const first = held[0];
			audio?.noteOff(first.id);
			physical.delete(first.id);
			held = held.slice(1);
		}
		const cents = held.length ? selection.cents : {};
		held = [...held.filter((n) => n.id !== id), { id, midi }];
		replace({ voices: held, key: root, scale: scaleId, cents });
		const retriggerHeld = latch && !id.startsWith('midi:');
		if (retriggerHeld) inspection?.clear();
		measuring = true;
		hasPerformed = true;
		playVoice(plotNotes.at(-1)!, strike, { retriggerHeld });
	}
	function noteOff(id: string) {
		physical.delete(id);
		const group = id.startsWith('midi:') ? id.split(':').slice(0, -1).join(':') : '';
		if (latch || pedal.has(group) || !held.some((n) => n.id === id)) return;
		audio?.noteOff(id);
		held = held.filter((n) => n.id !== id);
		if (held.length) selection = { ...selection, voices: held };
		else finishCapture();
	}
	function changeLatch() {
		latch = !latch;
		if (!latch) {
			if (held.length && held.every((n) => !physical.has(n.id) && !n.id.startsWith('midi:'))) {
				stopSound();
				return;
			}
			for (const n of held) if (!physical.has(n.id)) noteOff(n.id);
		}
	}
	function recapture() {
		audio?.wakeCapture();
		inspection?.recapture();
	}
	function toggleFreeze() {
		frozen = !frozen;
	}
	function prepareChange() {
		if (solo !== null) stopSound();
		if (rolling) {
			clearTimers();
			if (!latch)
				later(() => {
					if (!latch) stopSound();
				}, 1400);
		}
		if (!held.length) measuring = false;
		inspection?.clear();
	}
	function changeMode(next: SignalMode) {
		if (next === mode) return;
		prepareChange();
		mode = next;
		audio?.setSource(mode === 'pure' ? 'pure' : instrumentEngine, program);
	}
	function changeEngine(next: 'sampled' | 'synth') {
		if (next === instrumentEngine) return;
		instrumentEngine = next;
		if (mode === 'instrument') {
			prepareChange();
			audio?.setSource(next, program);
		}
	}
	function changeProgram(next: number) {
		if (next === program) return;
		programs[instrumentEngine] = next;
		if (mode === 'instrument') {
			prepareChange();
			audio?.setProgram(next);
		}
	}
	function changeVolume(next: number) {
		volume = next;
		audio?.setVolume(next);
	}
	async function fullscreen() {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else if (app?.requestFullscreen) await app.requestFullscreen();
			else immersive = !immersive;
		} catch {
			immersive = !immersive;
		}
	}
	function globalKey(event: KeyboardEvent) {
		if ((event.ctrlKey || event.metaKey) && event.code === 'Period') {
			event.preventDefault();
			stopSound();
			return;
		}
		if (event.defaultPrevented || help?.open) return;
		if (event.key === 'Escape' && pianoOpen) {
			pianoOpen = false;
			return;
		}
		if (event.key === 'Escape' && immersive) immersive = false;
		if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
		if (
			event.target instanceof Element &&
			(event.target.closest('input,select,a,textarea,[role=button],[contenteditable],dialog') ||
				event.target.closest('button:focus-visible'))
		)
			return;
		event.preventDefault();
		if (audible || rolling || sounding) stopSound();
		else playPreview();
	}
	function handleMidi(event: MIDIMessageEvent) {
		const bytes = event.data;
		if (!bytes || bytes.length < 3) return;
		const port = event.target as MIDIInput;
		const channel = bytes[0] & 15;
		const command = bytes[0] & 240;
		const group = `midi:${port.id}:${channel}`;
		const id = `${group}:${bytes[1]}`;
		if (command === 144 && bytes[2] > 0) noteOn(bytes[1], bytes[2], id);
		else if (command === 128 || command === 144) noteOff(id);
		else if (command === 176 && bytes[1] === 64) {
			if (bytes[2] >= 64) pedal.add(group);
			else {
				pedal.delete(group);
				for (const { id: heldId } of held)
					if (heldId.startsWith(`${group}:`) && !physical.has(heldId)) noteOff(heldId);
			}
		} else if (command === 176 && (bytes[1] === 120 || bytes[1] === 123)) stopSound();
	}
	function refreshMidi() {
		const inputs = [...(midi?.inputs.values() ?? [])].filter((input) => input.state === 'connected');
		for (const input of inputs) input.onmidimessage = handleMidi;
		midiConnected = inputs.length > 0;
		midiLabel = inputs.length ? (inputs[0].name ?? 'MIDI connected') : 'No MIDI device';
	}
	async function connectMidi() {
		if (!navigator.requestMIDIAccess) {
			notice =
				'Web MIDI is unavailable in this browser. You can still play with the on-screen or computer keyboard.';
			return;
		}
		try {
			midi = await navigator.requestMIDIAccess({ sysex: false });
			midi.onstatechange = () => {
				refreshMidi();
				stopSound();
			};
			refreshMidi();
			notice = midiConnected ? '' : 'Connect a MIDI keyboard and it will appear automatically.';
		} catch {
			notice = 'MIDI access was not granted. The on-screen and computer keyboards are ready to play.';
		}
	}

	onMount(() => {
		frozen = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		inspection = new InspectionSession({
			getState: () => ({ notes: plotNotes, mode, active: measuring, frozen, followSound, speed }),
			getOutputLevel: () => audio?.getOutputLevel() ?? 0,
			onUpdate: (frame) => (inspectionFrame = frame)
		});
		audio = new ChordAudio({
			onChunk: (chunk) => inspection?.push(chunk),
			onStatus: (status) => (audioStatus = status)
		});
		audio.setVolume(volume);
		audio.setSource(instrumentEngine);
		inspection.start();
		ready = true;
		void audio.prepare();
		return () => {
			clearTimers();
			inspection?.dispose();
			audio?.dispose();
			for (const input of midi?.inputs.values() ?? []) input.onmidimessage = null;
			if (midi) midi.onstatechange = null;
		};
	});
</script>

<svelte:head
	><title>Chord — play the shape of harmony</title><meta
		name="description"
		content="Drag one note to hear a chord change. Play the keyboard, compare inversions and explore waveforms, overtones and tuning."
	/></svelte:head
>
<svelte:window onkeydown={globalKey} onblur={stopSound} />
<svelte:document
	onvisibilitychange={() => {
		if (document.hidden) stopSound();
	}}
	onfullscreenchange={() => (fullscreenActive = !!document.fullscreenElement)}
/>
<main
	data-ready={ready}
	inert={!ready}
	class={['app-shell', immersive && 'immersive']}
	{@attach captureApp}
>
	<InstrumentHeader
		{workspace}
		{changeWorkspace}
		{midiConnected}
		{midiLabel}
		{connectMidi}
		onhelp={() => help?.showModal()}
		{fullscreen}
		fullscreenActive={fullscreenActive || immersive}
		canStop={sounding || audible}
		onstop={stopSound}
		onpiano={() => (pianoOpen = !pianoOpen)}
		{pianoOpen}
	/>
	<section class="stage" aria-label="Musical visualization">
		{#if workspace === 'shape'}
			<div class="workspace-panel" id="workspace-shape" role="tabpanel" aria-labelledby="tab-shape">
				<ChordShape
					notes={plotNotes}
					{chord}
					{highlight}
					onhighlight={(v) => {
						if (!rolling && solo === null) highlight = v;
					}}
					onmove={moveNote}
					{active}
					onhear={hearNote}
					onadd={addNote}
					onremove={removeNote}
					{getInspection}
					{frozen}
					onform={playForm}
					onplay={playPreview}
					onroll={() => trigger(selection, false, true)}
					previous={lastChord?.symbol ?? ''}
					{change}
					fromLabel={change && lastChord ? withOctave(lastChord.labelFor(change.from), change.from) : ''}
					onback={compare}
					hasPlayed={hasPerformed}
					{rolling}
					{action}
				/>
			</div>
		{/if}
		<div
			class="workspace-panel scope-panel"
			id="workspace-scope"
			role="tabpanel"
			aria-labelledby="tab-scope"
			hidden={workspace !== 'scope'}
			inert={workspace !== 'scope'}
		>
			{#if visited.has('scope')}<ScopeView
					visible={workspace === 'scope'}
					notes={plotNotes}
					{title}
					{mode}
					frame={inspectionFrame}
					hasPlayed={hasPerformed}
					{frozen}
					{followSound}
					{speed}
					{getInspection}
					getOutput={() => audio?.output ?? null}
					onfreeze={toggleFreeze}
					onfollow={() => (followSound = !followSound)}
					onspeed={(value) => (speed = value)}
					onplay={playPreview}
					ontune={tuneNotes}
					canRecapture={sounding && captureState !== 'capturing'}
					onrecapture={recapture}
					onstatus={(status) => (scopeBackend = backendLabel(status))}
				/>{/if}
		</div>
		<div
			class="workspace-panel harmony-panel"
			id="workspace-harmony"
			role="tabpanel"
			aria-labelledby={`tab-${harmonicView}`}
			hidden={workspace !== 'overtones' && workspace !== 'tuning'}
			inert={workspace !== 'overtones' && workspace !== 'tuning'}
		>
			{#if visited.has('overtones') || visited.has('tuning')}<HarmonyView
					view={harmonicView}
					notes={plotNotes}
					{spectrum}
					{title}
					{frozen}
					{followSound}
					{speed}
					hasPlayed={hasPerformed}
					sounding={audible}
					{getInspection}
					ontune={tuneNotes}
					canRecapture={sounding && captureState !== 'capturing'}
					onrecapture={recapture}
					onfreeze={toggleFreeze}
					onfollow={() => (followSound = !followSound)}
					onspeed={(value) => (speed = value)}
					onplay={playPreview}
					onstatus={(status) => (harmonyBackend = backendLabel(status))}
				/>{/if}
		</div>
		<div
			class="workspace-panel atlas-panel"
			id="workspace-chords"
			role="tabpanel"
			aria-labelledby="tab-chords"
			hidden={workspace !== 'chords'}
			inert={workspace !== 'chords'}
		>
			{#if visited.has('chords')}<ChordAtlas
					notes={plotNotes}
					{title}
					{root}
					{stopToken}
					onplay={playAtlas}
					onstop={stopSound}
				/>{/if}
		</div>

		{#if workspace !== 'shape' && workspace !== 'chords'}
			{#if gpuStatus === 'WebGL fallback'}<div class="analysis-actions"><span>{gpuStatus}</span></div>{/if}
		{/if}
	</section>
	<ChordExplorer
		{root}
		{scaleId}
		{explorerTab}
		ontab={(tab) => (explorerTab = tab)}
		{chord}
		{chooseKey}
		{playChord}
		{playInterval}
		distance={midis.length === 2 ? Math.abs(midis[1] - midis[0]) : -1}
	/>
	<div class={['keyboard', pianoOpen && 'show']}>
		<InstrumentDock
			{active}
			scale={pitches}
			colors={keyColors}
			labels={Object.fromEntries(plotNotes.map((n) => [n.midi, n.label]))}
			{base}
			{keysEnabled}
			{velocity}
			{latch}
			{mode}
			{instrumentEngine}
			{program}
			{volume}
			canStop={sounding || audible}
			{highlight}
			onNoteOn={noteOn}
			onNoteOff={noteOff}
			onOctave={(v) => (base = v)}
			{changeMode}
			{changeEngine}
			{changeProgram}
			{changeVolume}
			{changeLatch}
			{stopSound}
			onVelocity={(v) => (velocity = v)}
			onKeys={(v) => (keysEnabled = v)}
		/>
	</div>
	{#if notice || audioStatus.state === 'error' || audioStatus.state === 'fallback' || (audioStatus.state === 'loading' && sounding)}
		<div class="notice" role="status">
			<Icon name="info" size={16} />{notice || audioStatus.message}{#if notice}<button
					type="button"
					aria-label="Dismiss message"
					onclick={() => (notice = '')}><Icon name="close" size={16} /></button
				>{/if}
		</div>
	{/if}
	<dialog class="help-dialog" closedby="any" aria-labelledby="help-title" {@attach captureHelp}>
		<button
			type="button"
			class="help-close icon-button"
			aria-label="Close controls"
			onclick={() => help?.close()}><Icon name="close" /></button
		>
		<h2 id="help-title">A small guide to playing</h2>
		<p>
			Play a chord, then move a colored note around the circle. Each step changes its pitch by a semitone.
			Tap a colored note to hear it alone or an empty pitch to add it.
		</p>
		<dl>
			<dt><kbd>A W S E D F…</kbd></dt>
			<dd>Play the labeled keys</dd>
			<dt><kbd>Z</kbd> / <kbd>X</kbd></dt>
			<dd>Move down / up an octave</dd>
			<dt><kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>.</kbd></dt>
			<dd>Stop all sound</dd>
			<dt><kbd>Space</kbd></dt>
			<dd>Play the selection or stop the sound</dd>
			<dt>Shape</dt>
			<dd>
				Choose a chord type or invert the voicing. Use the return arrow by the name to compare two shapes.
				Arpeggiate sounds the notes from low to high.
			</dd>
			<dt>Latch</dt>
			<dd>
				Keep a note after release. Play it again to remove it. Editing a latched chord with the computer or
				on-screen keyboard replays its notes together. A chord pad replaces the current notes.
			</dd>
			<dt>Freeze</dt>
			<dd>
				Pause the highlight, waveform probes, and automatic orbit. Sound continues. Reduced-motion
				preferences start the views paused. Resume starts motion when you choose.
			</dd>
			<dt>Stop</dt>
			<dd>
				Silence every note and keep the last capture. Use Free run to inspect its motion without sound.
			</dd>
			<dt>Follow sound</dt>
			<dd>
				Motion and glow follow audible output, including decay and volume. Turn it off for Free run to
				inspect a captured shape in silence. Freeze pauses either mode.
			</dd>
			<dt>Motion speed</dt>
			<dd>
				One visual clock across all workspaces. The multiplier changes only the picture. Scope also shows
				seconds per sweep.
			</dd>
			<dt>Zoom &amp; pan</dt>
			<dd>
				Scroll or pinch to zoom. Drag to pan in 2D and waveform views. In 3D, drag to orbit. Shift-drag or
				right-drag to pan. Fit centers the complete curve.
			</dd>
			<dt>Recapture</dt>
			<dd>
				Refresh the captured waves and measured spectrum from the sound playing now. Replay the selection to
				capture a new attack.
			</dd>
			<dt>Scope axes</dt>
			<dd>
				Waveform shows every selected note. Choose any two notes for X/Y, or three for X/Y/Z. Choosing a
				note already on another axis swaps their positions.
			</dd>
			<dt>Workspaces</dt>
			<dd>
				Overtones compares measured partials. Tuning explores estimated sensory roughness. Chords auditions
				a fifth/third lattice. Scope keeps the waveform and parametric views.
			</dd>
			<dt>Fine tuning</dt>
			<dd>
				Adjust any selected note by up to 50 cents. Equal resets offsets; Just uses simple ratios from the
				first note. A new chord selection resets tuning. Replay keeps it.
			</dd>
			<dt>Instrument / Pure tones</dt>
			<dd>Switch sound and curves together: the full instrument, or just sine waves.</dd>
		</dl>
		<p class="help-footnote">Typing inside controls never plays notes. MIDI pedal input is supported.</p>
	</dialog>
</main>

<style>
	.app-shell {
		display: grid;
		position: relative;
		min-width: 0;
		height: 100dvh;
		grid-template-rows: auto minmax(385px, 1fr) auto auto;
		grid-template-columns: minmax(0, 1fr);
		background: #090909;
		color: #f4f4f4;
	}
	.stage,
	.workspace-panel {
		position: relative;
		height: 100%;
		min-width: 0;
		min-height: 0;
	}
	.workspace-panel[hidden] {
		display: none;
	}
	.analysis-actions {
		position: absolute;
		left: clamp(16px, 3vw, 56px);
		bottom: 95px;
		display: flex;
		align-items: center;
		gap: 8px;
		z-index: 4;
		color: #aaa;
		font-size: 11px;
	}
	.notice button,
	.help-close {
		display: flex;
		align-items: center;
		gap: 7px;
		background: #191919;
		color: #ccc;
		border: 1px solid #3a3a3a;
		font-size: 12px;
		padding: 8px 12px;
		border-radius: 8px;
	}
	.notice {
		position: fixed;
		bottom: 12px;
		left: 50%;
		transform: translateX(-50%);
		max-width: 90vw;
		width: max-content;
		display: flex;
		align-items: center;
		gap: 10px;
		border: 1px solid #444;
		border-radius: 10px;
		padding: 11px 17px;
		font-size: 13px;
		background: #202020f5;
		color: #eee;
		z-index: 45;
		box-shadow: 0 10px 38px #0008;
	}
	.notice button {
		padding: 6px;
	}
	.immersive {
		position: fixed;
		inset: 0;
		z-index: 40;
		overflow: auto;
	}
	.help-dialog {
		max-height: calc(100dvh - 40px);
		overflow-y: auto;
		position: fixed;
		margin: auto;
		width: 460px;
		max-width: calc(100% - 35px);
		border: 1px solid #505050;
		border-radius: 14px;
		background: #141414;
		padding: 30px;
		color: #cacaca;
		box-shadow: 0 20px 80px #00000088;
	}
	.help-dialog::backdrop {
		background: #0a0a0aae;
		backdrop-filter: blur(6px);
	}
	.help-close {
		position: absolute;
		right: 15px;
		top: 15px;
	}
	.help-dialog h2 {
		font-size: 21px;
		font-weight: 400;
		letter-spacing: -0.5px;
		color: #ececec;
		margin: 0 0 13px;
	}
	.help-dialog p {
		font-size: 12px;
		line-height: 1.7;
		color: #a5a5a5;
		margin: 0 0 22px;
	}
	.help-dialog dl {
		display: grid;
		grid-template-columns: 140px 1fr;
		gap: 17px 15px;
		margin: 0;
		font-size: 12px;
		line-height: 1.65;
	}
	.help-dialog dt {
		color: #dbdbdb;
	}
	.help-dialog dd {
		margin: 0;
		color: #b0b0b0;
	}
	.help-dialog kbd {
		font: inherit;
		background: #393939;
		padding: 2px 5px;
		border-radius: 3px;
	}
	.help-dialog .help-footnote {
		margin: 24px 0 0;
		border-top: 1px solid #444444;
		padding-top: 15px;
		font-size: 10px;
	}
	.help-dialog {
		width: 575px;
		max-width: 94vw;
	}
	.help-dialog p,
	.help-dialog dl {
		font-size: 14px;
	}
	.help-dialog .help-footnote {
		font-size: 12px;
	}
	@media (max-width: 700px) {
		.app-shell {
			height: auto;
			min-height: 100dvh;
			grid-template-rows: auto auto auto auto;
		}
		.analysis-actions {
			position: static;
			justify-content: center;
			padding: 0 0 10px;
			background: #0b0b0b;
		}
		.analysis-actions:empty {
			display: none;
		}
		.help-dialog {
			padding: 24px 18px;
		}
		.help-dialog dl {
			grid-template-columns: 35% 1fr;
			font-size: 13px;
		}
	}
	.keyboard {
		min-width: 0;
	}
	@media (max-width: 1050px) {
		.analysis-actions {
			display: none;
		}
	}
	@media (max-width: 700px) {
		.keyboard.show {
			position: sticky;
			bottom: 0;
			z-index: 7;
			box-shadow: 0 -16px 56px #0009;
		}
		.app-shell:has(.keyboard.show) {
			scroll-padding-bottom: 225px;
		}
		.stage {
			scroll-margin-top: 94px;
		}
	}
</style>
