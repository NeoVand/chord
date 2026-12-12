<script lang="ts">
	import { FIFTHS, SCALES, INTERVALS, scaleNames, diatonicChords, type Chord } from '#lib/music/theory.ts';
	import type { Description } from '#lib/music/shape.ts';
	import CircleOfFifths from './CircleOfFifths.svelte';
	import Icon from './Icon.svelte';
	import CircleFadingPlus from '@lucide/svelte/icons/circle-fading-plus';
	let {
		root,
		scaleId,
		explorerTab,
		ontab,
		chord,
		chooseKey,
		playChord,
		playInterval,
		distance
	}: {
		root: number;
		scaleId: string;
		explorerTab: 'chords' | 'intervals';
		ontab: (t: 'chords' | 'intervals') => void;
		chord: Description;
		chooseKey: (root: number, scale?: string) => void;
		playChord: (c: Chord) => void;
		playInterval: (distance: number) => void;
		distance: number;
	} = $props();
	const scale = $derived(SCALES.find((s) => s.id === scaleId) ?? SCALES[0]);
	const names = $derived(scaleNames(root, scaleId));
	const tonic = $derived(names[0]);
	const chords = $derived(diatonicChords(root, scaleId));
	const chromatic = [...FIFTHS].sort((a, b) => a.root - b.root);
	let open = $state(false);
	let host: HTMLElement | undefined;
	let trigger: HTMLButtonElement | undefined;
	function attachHost(e: HTMLElement) {
		host = e;
		return () => (host = undefined);
	}
	function attachTrigger(e: HTMLButtonElement) {
		trigger = e;
		return () => (trigger = undefined);
	}
	function close(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			e.preventDefault();
			open = false;
			trigger?.focus();
		}
	}
	function outside(e: Event) {
		if (open && e.target instanceof Node && !host?.contains(e.target)) open = false;
	}
</script>

<svelte:window onkeydown={close} onpointerdown={outside} onfocusin={outside} />
<section aria-label="Chord explorer" class="explorer">
	<div class="key" {@attach attachHost}>
		<button
			type="button"
			{@attach attachTrigger}
			class="choose-key"
			aria-expanded={open}
			aria-label={'Circle of fifths, key of ' + tonic + ' ' + scale.label}
			onclick={() => (open = !open)}
		>
			<CircleFadingPlus size={18} strokeWidth={1.7} /><span
				><b>Key · </b>{tonic} {scale.id === 'minor' ? 'minor' : scale.label.toLowerCase()}</span
			><Icon name="chevron" size={15} />
		</button>
		{#if open}
			<div class="wheel">
				<div class="cap">
					<h2>Circle of fifths</h2>
					<button
						type="button"
						aria-label="Close circle"
						onclick={() => {
							open = false;
							trigger?.focus();
						}}><Icon name="close" /></button
					>
				</div>
				<div class="choices">
					<label
						>Key<select
							aria-label="Key"
							value={root}
							onchange={(e) => chooseKey(Number(e.currentTarget.value))}
							>{#each chromatic as item (item.root)}<option value={item.root}
									>{scaleNames(item.root, scaleId)[0]}</option
								>{/each}</select
						></label
					>
					<label
						>Scale<select
							aria-label="Scale"
							value={scaleId}
							onchange={(e) => chooseKey(root, e.currentTarget.value)}
							>{#each SCALES as item (item.id)}<option value={item.id}>{item.label}</option>{/each}</select
						></label
					>
				</div>
				<CircleOfFifths
					{root}
					{scaleId}
					{tonic}
					scaleLabel={scaleId === 'minor' ? 'Minor' : scale.label}
					onselect={chooseKey}
				/>
				<div class="names">
					{#each names as name (name)}<span>{name}</span>{/each}
				</div>
			</div>
		{/if}
	</div>
	<div class="separator"></div>
	<div class="tabs">
		<button type="button" aria-pressed={explorerTab === 'chords'} onclick={() => ontab('chords')}
			>Chords</button
		>
		<button type="button" aria-pressed={explorerTab === 'intervals'} onclick={() => ontab('intervals')}
			>Intervals</button
		>
	</div>
	{#if explorerTab === 'chords'}
		<div class="pads">
			{#each chords as item (item.name)}
				<button
					type="button"
					aria-pressed={chord.root === item.notes[0] % 12 && chord.form?.id === item.quality}
					aria-label={'Play ' + item.name + ' chord'}
					onclick={() => playChord(item)}><small>{item.roman}</small><span>{item.name}</span></button
				>
			{/each}
		</div>
	{:else}
		<div class="pads intervals">
			{#each INTERVALS as item (item.semitones)}
				<button
					type="button"
					aria-pressed={distance === item.semitones}
					aria-label={'Play ' + item.label}
					title={item.label + ' · ' + item.semitones + ' semitones'}
					onclick={() => playInterval(item.semitones)}><span>{item.short}</span></button
				>
			{/each}
		</div>
	{/if}
</section>

<style>
	.explorer {
		position: relative;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: clamp(15px, 2vw, 40px);
		border-top: 1px solid #2c2c2c;
		background: #0e0e0e;
		padding: 13px clamp(16px, 3vw, 56px);
		min-width: 0;
	}
	.explorer:has(.wheel) {
		z-index: 10;
	}
	.key {
		position: relative;
		min-width: 0;
		flex: none;
	}
	.choose-key,
	.tabs button,
	.pads button,
	.cap button {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 14px;
		font-weight: 540;
		color: #c6c6c6;
		border: 0;
		background: none;
		border-radius: 8px;
		white-space: nowrap;
	}
	.choose-key {
		gap: 10px;
		padding: 0 14px;
		height: 46px;
		border: 1px solid #353535;
		color: #eee;
		min-width: 145px;
		justify-content: space-between;
	}
	.choose-key b {
		font-weight: inherit;
	}
	.choose-key > span {
		text-overflow: ellipsis;
		overflow: hidden;
		max-width: 13ch;
	}
	.choose-key :global(svg:first-child) {
		color: var(--cyan);
	}
	.choose-key:hover,
	.choose-key[aria-expanded='true'] {
		background: #202020;
		border-color: #535353;
	}
	.separator {
		height: 26px;
		width: 1px;
		background: #343434;
	}
	.tabs {
		display: flex;
		gap: 18px;
	}
	.tabs button {
		color: #999;
		height: 40px;
		position: relative;
		padding: 0;
	}
	.tabs button[aria-pressed='true'],
	.tabs button:hover {
		color: #fff;
	}
	.tabs button[aria-pressed='true']::after {
		content: '';
		height: 2px;
		border-radius: 3px;
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		background: #eee;
	}
	.pads {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: clamp(5px, 0.7vw, 13px);
		flex: 1;
		min-width: 0;
	}
	.pads button {
		flex-direction: row-reverse;
		height: 46px;
		color: #ededed;
		gap: 10px;
		border: 1px solid #303030;
		background: #191919;
		transition:
			background 120ms,
			border-color 120ms;
	}
	.pads button span {
		font-size: 16px;
		letter-spacing: -0.025em;
		font-weight: 610;
	}
	.pads button small {
		color: #999;
		font-size: 12px;
	}
	.pads button:hover {
		background: #262626;
		border-color: #505050;
	}
	.pads button[aria-pressed='true'] {
		color: var(--cyan);
		background: #14312b;
		border-color: #3c8978;
	}
	.pads button[aria-pressed='true'] small {
		color: #87c2b3;
	}
	.pads.intervals button span {
		font-size: 14px;
	}
	.wheel {
		position: absolute;
		bottom: calc(100% + 20px);
		left: 0;
		background: #151515;
		box-shadow: 0 16px 50px #0009;
		border: 1px solid #414141;
		border-radius: 18px;
		padding: 14px 20px 19px;
		width: clamp(290px, calc(100dvh - 450px), 350px);
		max-width: calc(100vw - 28px);
		max-height: calc(100dvh - 320px);
		overflow: auto;
		scrollbar-width: thin;
	}
	.cap {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 12px;
	}
	h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 600;
	}
	.cap button {
		width: 32px;
		height: 32px;
		color: #ccc;
	}
	.cap button:hover {
		background: #333;
	}
	.choices,
	.names,
	.choices label {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.choices {
		margin-bottom: 10px;
	}
	.choices label {
		font-size: 12px;
		background: #212121;
		border: 1px solid #393939;
		border-radius: 7px;
		color: #aaa;
		min-width: 0;
		padding: 0 10px;
	}
	.choices label:last-child {
		flex: 1;
	}
	.choices select {
		font-weight: 550;
		font-size: 13px;
		flex: 1;
		min-width: 0;
		padding: 9px 4px;
		appearance: auto;
		box-shadow: none;
		border: 0;
		color: #eee;
		background: none;
	}
	.names {
		justify-content: space-evenly;
		font-size: 13px;
		color: #ccc;
		margin-top: 10px;
	}
	@media (max-width: 1060px) {
		.pads button {
			gap: 5px;
		}
		.pads button span {
			font-size: 14px;
		}
		.pads button small {
			font-size: 11px;
		}
		.tabs {
			gap: 11px;
		}
		.explorer {
			gap: 14px;
		}
		.choose-key {
			min-width: 0;
			padding: 0 9px;
			gap: 6px;
		}
		.separator {
			display: none;
		}
	}
	@media (max-width: 930px) {
		.pads:not(.intervals) button {
			flex-direction: column-reverse;
			gap: 1px;
			line-height: 1.25;
		}
		.tabs button,
		.choose-key,
		.pads.intervals button span {
			font-size: 12px;
		}
		.choose-key b {
			display: none;
		}
		.choose-key > span {
			max-width: 12ch;
		}
		.pads.intervals {
			gap: 3px;
		}
		.explorer {
			gap: 10px;
		}
		.wheel {
			max-height: calc(100dvh - 290px);
		}
	}
	@media (max-width: 700px) {
		.explorer {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 8px;
			padding: 9px 12px;
		}
		.choose-key {
			height: 35px;
			max-width: 100%;
		}
		.choose-key > span {
			max-width: 100%;
		}
		.pads {
			grid-column: 1/-1;
			gap: 4px;
		}
		.tabs button {
			height: 34px;
		}
		.tabs {
			gap: 14px;
		}
		.pads:not(.intervals) button {
			height: 45px;
			border-radius: 6px;
			gap: 1px;
		}
		.pads button span {
			font-size: 13px;
		}
		.pads button small {
			font-size: 10px;
		}
		.pads.intervals {
			grid-template-columns: repeat(7, minmax(0, 1fr));
			grid-auto-flow: row;
			gap: 4px;
		}
		.pads.intervals button {
			height: 36px;
		}
		.wheel {
			position: fixed;
			left: 50%;
			bottom: auto;
			top: 50%;
			transform: translate(-50%, -50%);
			width: 350px;
			max-height: 90dvh;
			box-shadow: 0 0 0 100vmax #0008;
		}
	}
	@media (max-height: 670px) and (min-width: 701px) {
		.wheel {
			position: fixed;
			left: 3vw;
			top: 12px;
			bottom: auto;
			max-height: calc(100dvh - 24px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pads button {
			transition: none;
		}
	}
</style>
