<script lang="ts">
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import { innerWidth } from 'svelte/reactivity/window';
	import { GM_PROGRAMS, GM_FAMILIES } from '#lib/audio/programs.ts';
	import type { SignalMode } from '#lib/types.ts';
	import PianoKeyboard from './PianoKeyboard.svelte';
	import VoicePicker from './VoicePicker.svelte';
	import Icon from './Icon.svelte';

	let {
		active, scale, colors, labels = {}, base, keysEnabled, velocity, latch, mode, instrumentEngine,
		program, volume, canStop, highlight = null, onNoteOn, onNoteOff, onOctave,
		changeMode, changeEngine, changeProgram, changeVolume, changeLatch, stopSound, onVelocity, onKeys
	}: {
		active: number[];
		scale: number[];
		colors: Record<number, string>;
		labels?: Record<number, string>;
		base: number;
		keysEnabled: boolean;
		velocity: number | null;
		latch: boolean;
		mode: SignalMode;
		instrumentEngine: 'sampled' | 'synth';
		program: number;
		volume: number;
		canStop: boolean;
		highlight?: number | null;
		onNoteOn: (note: number, velocity: number, id: string) => void;
		onNoteOff: (id: string) => void;
		onOctave: (base: number) => void;
		changeMode: (mode: SignalMode) => void;
		changeEngine: (engine: 'sampled' | 'synth') => void;
		changeProgram: (program: number) => void;
		changeVolume: (volume: number) => void;
		changeLatch: () => void;
		stopSound: () => void;
		onVelocity: (velocity: number | null) => void;
		onKeys: (enabled: boolean) => void;
	} = $props();

	const small = $derived((innerWidth.current ?? 1440) < 1020);
	const soundName = $derived(instrumentEngine === 'synth' ? GM_FAMILIES[program >> 3] : GM_PROGRAMS[program]);
	const id = $props.id();
	let lastVolume = .55;
	function mute() {
		if (volume > 0) lastVolume = volume;
		changeVolume(volume > 0 ? 0 : lastVolume);
	}
	function instrument(source: 'sampled' | 'synth') {
		changeEngine(source);
		if (mode === 'pure') changeMode('instrument');
	}
</script>

{#snippet playingOptions()}
	<button type="button" class="keys-control" aria-pressed={keysEnabled} title={keysEnabled ? 'Disable computer keyboard' : 'Play with the computer keyboard'} onclick={() => onKeys(!keysEnabled)}>
		<Icon name="typing" size={17} /><span>Keys</span><i></i>
	</button>
	<label class="velocity-control">
		<span>Velocity</span>
		<select aria-label="Velocity" value={velocity ?? 'touch'} onchange={(event) => onVelocity(event.currentTarget.value === 'touch' ? null : Number(event.currentTarget.value))}>
			<option value="touch">Touch</option>
			<option value={48}>Soft</option>
			<option value={96}>Medium</option>
			<option value={127}>Hard</option>
		</select>
	</label>
{/snippet}

<section class="instrument-dock" aria-label="Sound and keyboard">
	<div class="instrument-toolbar">
		<div class="voices">
			<div class="source-switch" role="group" aria-label="Sound source">
				<button type="button" aria-pressed={mode === 'instrument' && instrumentEngine === 'sampled'} onclick={() => instrument('sampled')}>Sampled</button>
				<button type="button" aria-pressed={mode === 'instrument' && instrumentEngine === 'synth'} onclick={() => instrument('synth')}>Synth</button>
				<button type="button" aria-label="Pure tones" title="Pure sine waves" aria-pressed={mode === 'pure'} onclick={() => changeMode('pure')}>
					<Icon name="wave" size={16} /><span>Pure tones</span>
				</button>
			</div>
			{#if mode === 'pure'}
				<button type="button" class="return-to-voice" aria-label="Instrument" title={`Return to ${soundName}`} onclick={() => changeMode('instrument')}>
					<Icon name="keyboard" size={16} /><span>{soundName}</span><Icon name="reset" size={14} />
				</button>
			{:else}
				<VoicePicker value={program} synth={instrumentEngine === 'synth'} onchange={changeProgram} />
			{/if}
		</div>
		<div class="performance">
			<button class="latch" type="button" title="Keep notes after release. Play a key again to release it." aria-pressed={latch} onclick={changeLatch}>
				<span class="switch"></span>Latch
			</button>
			<button type="button" class="stop" disabled={!canStop} onclick={stopSound} aria-label="Stop all sound" title="Stop all sound (⌘ or Ctrl + .)">
				<Icon name="stop" size={14} /><span>Stop</span>
			</button>
			<div class="level">
				<button type="button" aria-label={volume === 0 ? 'Unmute' : 'Mute'} title={volume === 0 ? 'Unmute' : 'Mute'} onclick={mute}>
					{#if volume === 0}<VolumeX size={17} aria-hidden="true" />{:else}<Icon name="volume" size={17} />{/if}
				</button>
				<input type="range" aria-label="Volume" min="0" max="1" step="0.01" value={volume} aria-valuetext={`${Math.round(volume * 100)}%`} style:--level={`${volume * 100}%`} oninput={(event) => changeVolume(Number(event.currentTarget.value))} />
			</div>
			{#if small}
				<button type="button" class="options-button" popovertarget={id} aria-label="Keyboard settings" title="Keyboard settings">
					<SlidersHorizontal size={16} aria-hidden="true" />
				</button>
				<div popover="auto" id={id} role="group" aria-label="Keyboard settings" class="settings">{@render playingOptions()}</div>
			{:else}
				{@render playingOptions()}
			{/if}
			<div class="octave-controls" role="group" aria-label="Keyboard octave">
				<button type="button" aria-label="Down an octave" title="Down an octave (Z)" disabled={base <= 0} onclick={() => onOctave(base - 12)}><Icon name="left" size={17} /></button>
				<span title="Computer keyboard octave">C{base / 12}</span>
				<button type="button" aria-label="Up an octave" title="Up an octave (X)" disabled={base >= 72} onclick={() => onOctave(base + 12)}><Icon name="right" size={17} /></button>
			</div>
		</div>
	</div>
	<PianoKeyboard {active} {scale} {colors} {labels} {base} {keysEnabled} {velocity} {highlight} {onNoteOn} {onNoteOff} {onOctave} />
</section>

<style>
	.instrument-dock {
		--voice-width: clamp(174px, 18vw, 252px);
		--control-width: 34px;
		--control-gap: clamp(12px, 1.6vw, 28px);
		position: relative;
		z-index: 6;
		min-width: 0;
		border-top: 1px solid #292929;
		background: #0d0d0d;
		padding: 0 clamp(16px, 3vw, 56px) max(18px, env(safe-area-inset-bottom));
	}
	.instrument-toolbar, .voices, .performance, .octave-controls, .source-switch, .level, .velocity-control, button {
		display: flex;
		align-items: center;
	}
	.instrument-toolbar {
		min-height: 60px;
		justify-content: space-between;
		gap: 16px;
		font-size: 13px;
		font-weight: 550;
		line-height: 1.2;
		color: #cdcdcd;
	}
	.voices { gap: 12px; min-width: 0; }
	.performance { flex-shrink: 0; gap: var(--control-gap); }
	button {
		justify-content: center;
		flex: none;
		gap: 7px;
		padding: 0;
		min-height: var(--control-width);
		color: inherit;
		white-space: nowrap;
		background: transparent;
		border: none;
		border-radius: 6px;
		transition: color 100ms, background 100ms;
	}
	button:hover:not(:disabled) { color: #fff; }
	.source-switch {
		padding: 3px;
		background: #1a1a1a;
		border: 1px solid #303030;
		border-radius: 9px;
		gap: 1px;
	}
	.source-switch button { padding: 0 12px; min-height: 29px; font-size: 12px; color: #b4b4b4; }
	.source-switch button:hover { background: #292929; }
	.source-switch button[aria-pressed=true] { background: #373737; color: #fff; box-shadow: 0 1px 3px #0004; }
	.return-to-voice {
		height: 37px;
		width: var(--voice-width);
		min-width: 0;
		flex-shrink: 1;
		color: #bcbcbc;
		padding: 0 12px;
		border: 1px dashed #484848;
		border-radius: 8px;
	}
	.return-to-voice span { flex: 1; overflow: hidden; text-overflow: ellipsis; text-align: left; }
	.switch { position: relative; width: 28px; height: 16px; background: #444; border-radius: 10px; transition: background 130ms; }
	.switch::after {
		content: ''; position: absolute; inset: 3px auto 3px 3px; width: 10px; border-radius: 50%;
		background: #ddd; transition: transform 130ms;
	}
	.latch[aria-pressed=true] .switch { background: var(--cyan); }
	.latch[aria-pressed=true] .switch::after { background: #111; transform: translateX(12px); }
	.stop { padding: 0 11px; background: #202020; color: #ededed; }
	.stop :global(svg) { fill: currentColor; width: 11px; }
	.stop:hover:not(:disabled), .octave-controls button:hover:not(:disabled), .options-button:hover { background: #333; }
	.stop:disabled { opacity: .56; }
	.level { gap: 6px; }
	.level button { min-width: 24px; }
	.level input {
		width: clamp(66px, 6.5vw, 120px);
		height: 32px;
		background: linear-gradient(to right, #ddd var(--level), #444 var(--level)) center / 100% 4px no-repeat;
	}
	.level input::-webkit-slider-thumb { width: 12px; height: 12px; }
	.level input::-moz-range-progress { background: transparent; }
	.keys-control i { width: 5px; height: 5px; border-radius: 50%; background: #666; }
	.keys-control[aria-pressed=true] i { background: var(--cyan); }
	.velocity-control { gap: 8px; color: #adadad; }
	.velocity-control select {
		appearance: auto;
		background: transparent;
		color: #e0e0e0;
		cursor: pointer;
		border: none;
		padding: 0;
		min-height: 34px;
		width: 77px;
		font-size: 13px;
	}
	.octave-controls { gap: 3px; }
	.octave-controls button, .options-button { width: var(--control-width); border: 1px solid #333; background: #1b1b1b; }
	.octave-controls span { text-align: center; min-width: 31px; font-size: 12px; font-weight: 650; }
	.settings {
		position: fixed;
		margin: 0;
		inset: auto clamp(12px, 3vw, 56px) min(30dvh, 195px) auto;
		width: 193px;
		border-radius: 12px;
		border: 1px solid #444;
		padding: 10px 16px;
		color: #ddd;
		background: #1a1a1a;
		box-shadow: 0 12px 52px #000a;
	}
	.settings .velocity-control, .settings .keys-control { min-height: 42px; justify-content: space-between; }
	@media (max-width: 1190px) {
		.instrument-dock { --control-gap: 12px; --voice-width: 178px; }
		.source-switch button { padding: 0 9px; }
		.level { gap: 3px; }
		.velocity-control span { display: none; }
		.instrument-toolbar { font-size: 12px; }
	}
	@media (max-width: 1019px) {
		.instrument-dock { --voice-width: 204px; }
		.velocity-control span { display: inline; }
		.source-switch span { display: none; }
		.voices { gap: 8px; }
	}
	@media (max-width: 840px) {
		.instrument-dock { --control-gap: 10px; --voice-width: 165px; }
		.stop { width: var(--control-width); }
		.stop span { display: none; }
		.octave-controls span { display: none; }
		.level input { width: 56px; }
	}
	@media (max-width: 700px) {
		.instrument-dock { --control-width: 40px; --voice-width: 100%; padding: 8px 12px max(12px, env(safe-area-inset-bottom)); }
		.instrument-toolbar { gap: 4px; flex-direction: column; align-items: stretch; margin-bottom: 6px; }
		.performance { gap: 6px; justify-content: space-between; }
		.source-switch button { min-height: 32px; padding-inline: 9px; }
		.level input { width: clamp(49px, 14vw, 86px); }
		.octave-controls span { display: inline; }
		.stop { width: auto; }
		.stop span { display: inline; }
		.return-to-voice { min-height: 40px; }
	}
	@media (max-width: 415px) {
		.stop { width: var(--control-width); }
		.stop span { display: none; }
		.octave-controls span { display: none; }
	}
	@media (max-width: 355px) {
		.instrument-dock { --control-width: 38px; padding-inline: 8px; }
		.source-switch button { font-size: 11px; padding-inline: 7px; }
		.level input { width: 44px; }
		.performance { gap: 4px; }
	}
	@media (min-width: 701px) and (max-height: 820px) {
		.instrument-toolbar { min-height: 54px; }
		.instrument-dock { padding-bottom: 14px; }
	}
	@media (prefers-reduced-motion: reduce) { button, .switch, .switch::after { transition: none; } }
</style>
