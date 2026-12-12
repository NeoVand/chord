<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	let { frozen, followSound, speed, hasNotes, hasPlayed, showSweepDuration = false,
		onfreeze, onfollow, onspeed, onreplay, canRecapture = false, onrecapture, children }: {
		frozen: boolean;
		followSound: boolean;
		speed: number;
		hasNotes: boolean;
		hasPlayed: boolean;
		showSweepDuration?: boolean;
		onfreeze: () => void;
		onfollow: () => void;
		onspeed: (value: number) => void;
		onreplay: () => void;
		canRecapture?: boolean;
		onrecapture?: () => void;
		children?: Snippet;
	} = $props();

	const seconds = $derived(Number((1 / speed).toFixed(speed > .1 ? 1 : 0)));
	const multiplier = $derived(Number(speed.toFixed(3)));
</script>

<div class="visual-transport" role="group" aria-label="Visual transport">
	<div class="transport-buttons">
		{#if hasNotes}
			<button type="button" class="play" aria-label={hasPlayed ? 'Replay selection' : 'Play this chord'}
				title={hasPlayed ? 'Replay these notes with their current tuning' : 'Play this chord'} onclick={onreplay}>
				<Icon name="play" size={14} /><span>{hasPlayed ? 'Replay' : 'Play'}</span>
			</button>
		{/if}
		{#if hasPlayed && onrecapture}
			<button type="button" class="recapture" aria-label="Recapture" disabled={!canRecapture}
				title={canRecapture ? 'Capture a new slice of this sound' : 'Play the notes again to recapture'} onclick={onrecapture}>
				<Icon name="capture" size={17} />
			</button>
		{/if}
		<button type="button" aria-pressed={frozen} disabled={!hasNotes && !frozen}
			title={frozen ? 'Resume visual motion' : 'Pause visual motion and keep the sound playing'} onclick={onfreeze}>
			<Icon name={frozen ? 'play' : 'freeze'} size={15} />{frozen ? 'Resume' : 'Freeze'}
		</button>
		<button type="button" class="follow" aria-label="Follow sound" aria-pressed={followSound}
			title={followSound ? 'Switch to Free run for motion during silence' : 'Stop motion when the sound fades'} onclick={onfollow}>
			<Icon name="wave" size={16} />{followSound ? 'Follow sound' : 'Free run'}
		</button>
	</div>
	<label class="speed">
		<span class="speed-label">Motion speed</span>
		<input type="range" aria-label="Motion speed"
			aria-valuetext={`${multiplier} times visual speed${showSweepDuration ? `, ${seconds} seconds per sweep` : ''}`}
			min="0.005" max="0.5" step="0.001" value={speed} style:--level={`${(speed - .005) / .495 * 100}%`}
			oninput={(event) => onspeed(Number(event.currentTarget.value))} />
		<span class="readout">{multiplier}×{#if showSweepDuration}<small>{seconds}s / sweep</small>{/if}</span>
	</label>
	{#if children}<div class="view-controls">{@render children()}</div>{/if}
</div>

<style>
	.visual-transport, .transport-buttons, .speed, button, .view-controls { display: flex; align-items: center; }
	.visual-transport {
		padding: 10px clamp(16px, 3vw, 56px);
		padding-right: clamp(14px, 2vw, 32px);
		gap: clamp(12px, 1.5vw, 25px);
		justify-content: space-between;
		min-width: 0;
		background: #090909;
		border-top: 1px solid #252525;
		font-size: 12px;
		font-weight: 550;
		line-height: 1.2;
	}
	.transport-buttons { gap: 6px; }
	button {
		justify-content: center;
		gap: 7px;
		border: 1px solid #333;
		border-radius: 8px;
		background: #171717;
		color: #ddd;
		padding: 0 11px;
		min-height: 36px;
		white-space: nowrap;
	}
	button[aria-pressed=true] { color: #fafafa; background: #252525; }
	.follow[aria-pressed=true] :global(svg) { color: var(--cyan); }
	button:hover:not(:disabled) { background: #323232; }
	.play { color: #101010; background: #eee; border-color: transparent; font-weight: 700; }
	.play:hover:not(:disabled) { background: white; }
	.play :global(svg) { fill: currentColor; }
	.recapture { min-width: 36px; padding: 0; }
	.speed { flex: 1 1 235px; max-width: 380px; gap: 10px; min-width: 0; color: #bbb; white-space: nowrap; }
	.speed input {
		flex: 1;
		width: 100%;
		min-width: 40px;
		height: 30px;
		background: linear-gradient(to right, #ddd var(--level), #444 var(--level)) center / 100% 3px no-repeat;
	}
	.readout { color: #ececec; font-size: 12px; min-width: 45px; text-align: right; font-variant-numeric: tabular-nums; }
	.speed small { display: block; color: #aaa; font-size: 11px; margin-top: 2px; min-width: 70px; }
	.view-controls { justify-content: flex-end; gap: 6px; }
	@media (min-width: 701px) and (max-width: 1280px) {
		.visual-transport { padding-inline: 15px; gap: 10px; }
		.transport-buttons { gap: 4px; }
		button { padding-inline: 9px; }
		.speed-label { display: none; }
		.play span { display: none; }
	}
	@media (max-width: 1050px) {
		.visual-transport { display: grid; grid-template-columns: auto 1fr; row-gap: 6px; padding-block: 8px; }
		.speed { max-width: none; }
		.speed-label { display: inline; }
		.speed small { display: inline; margin-left: 9px; }
		.view-controls { grid-row: 1; grid-column: 2; }
		.speed { grid-column: 1 / -1; }
	}
	@media (max-width: 870px) {
		.visual-transport { display: flex; flex-wrap: wrap; gap: 5px 14px; justify-content: center; }
		.speed { min-width: 0; flex: 1 0 100%; order: 3; }
	}
	@media (max-width: 700px) {
		.visual-transport { padding: 8px 14px; gap: 5px 14px; }
		button { min-height: 40px; }
		.speed { max-width: 460px; }
	}
	@media (max-width: 530px) {
		.transport-buttons, .view-controls { width: 100%; justify-content: center; }
		.transport-buttons button { flex: 1; }
		.transport-buttons .recapture { flex: 0 0 40px; }
	}
	@media (max-width: 395px) {
		.transport-buttons:has(.recapture) .play { flex: 0 0 40px; }
		.transport-buttons:has(.recapture) .play span { display: none; }
	}
	@media (max-width: 375px) {
		.visual-transport { padding-inline: 10px; }
		button { padding: 0 7px; gap: 5px; }
		.speed { gap: 8px; }
	}
</style>
