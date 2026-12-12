<script lang="ts">
	import { tick } from 'svelte';
	import { GM_PROGRAMS, GM_FAMILIES } from '#lib/audio/programs.ts';
	import Icon from './Icon.svelte';

	let { value, disabled = false, synth, onchange }: {
		value: number;
		disabled?: boolean;
		synth: boolean;
		onchange: (program: number) => void;
	} = $props();

	const id = $props.id();
	let open = $state(false);
	let query = $state('');
	let host: HTMLDivElement | undefined;
	let search: HTMLInputElement | undefined;
	const selected = $derived(synth ? (value >> 3) * 8 : value);
	const words = $derived(query.toLowerCase().trim().split(/\s+/).filter(Boolean));
	const entries = $derived.by(() => {
		const names = synth ? GM_FAMILIES : GM_PROGRAMS;
		return names.flatMap((name, index) => {
			const program = synth ? index * 8 : index;
			const family = GM_FAMILIES[program >> 3];
			const keywords = (synth ? `${name} synth` : `${name} ${family}`).toLowerCase();
			const matches = words.every((word) => keywords.includes(word) || Number(word) === index + 1);
			return matches ? [{ name, program, family, number: String(index + 1).padStart(synth ? 2 : 3, '0') }] : [];
		});
	});
	const label = $derived(synth ? GM_FAMILIES[value >> 3] : GM_PROGRAMS[value]);
	const shortLabel = $derived(label === 'Acoustic Grand Piano' ? 'Grand Piano' : label);
	function attachHost(element: HTMLDivElement) {
		host = element;
		return () => { host = undefined; };
	}
	function attachSearch(element: HTMLInputElement) {
		search = element;
		return () => { search = undefined; };
	}
	async function toggle() {
		open = !open;
		query = '';
		if (!open) return;
		await tick();
		search?.focus({ preventScroll: true });
		const current = host?.querySelector<HTMLButtonElement>('[data-voice-option][aria-pressed=true]');
		if (current?.parentElement) {
			const list = current.parentElement;
			list.scrollTop = current.offsetTop - list.clientHeight / 2 + current.offsetHeight / 2;
		}
	}
	function close() {
		open = false;
		host?.querySelector<HTMLButtonElement>('.voice-trigger')?.focus({ preventScroll: true });
	}
	function choose(program: number, event: MouseEvent) {
		onchange(program);
		if (event.detail === 0) close();
		else {
			open = false;
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		}
	}
	function outside(event: Event) {
		if (open && event.target instanceof Node && !host?.contains(event.target)) open = false;
	}
	function options() {
		return [...host?.querySelectorAll<HTMLButtonElement>('[data-voice-option]') ?? []];
	}
	function searchKey(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			options().at(event.key === 'ArrowDown' ? 0 : -1)?.focus();
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			options()[0]?.click();
		}
	}
	function optionKey(event: KeyboardEvent) {
		if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
		event.preventDefault();
		const buttons = options();
		const index = buttons.indexOf(event.currentTarget as HTMLButtonElement);
		if (event.key === 'Home') buttons[0]?.focus();
		else if (event.key === 'End') buttons.at(-1)?.focus();
		else if (event.key === 'ArrowUp' && index === 0) search?.focus();
		else buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
	}
</script>

<svelte:window
	onpointerdown={outside} onfocusin={outside}
	onkeydown={(event) => { if (open && event.key === 'Escape') { event.preventDefault(); close(); } }}
/>
<div class="voice-picker" {@attach attachHost}>
	<button type="button" class="voice-trigger" {disabled} aria-haspopup="dialog" aria-expanded={open}
		aria-controls={open ? id : undefined} aria-label="Choose instrument" title={label} onclick={toggle}>
		<Icon name={synth ? 'wave' : 'keyboard'} size={17} />
		<span class="full">{label}</span><span class="short">{shortLabel}</span>
		<Icon name="chevron" size={16} />
	</button>
	{#if open}
		<div class="voice-menu" {id} role="dialog" aria-label="Choose an instrument" tabindex="-1">
			<div class="search-row">
				<Icon name="search" size={17} />
				<input {@attach attachSearch} type="search" bind:value={query}
					placeholder={synth ? 'Search synth sounds' : 'Search instruments or families'}
					aria-label="Search instruments" onkeydown={searchKey} autocomplete="off" />
				<button type="button" class="close-picker" aria-label="Close instrument picker" onclick={close}><Icon name="close" size={16} /></button>
			</div>
			<div class="voice-results">
				{#each entries as entry, i (entry.program)}
					{#if !synth && entries[i - 1]?.family !== entry.family}
						<p class="family-name">{entry.family}</p>
					{/if}
					<button type="button" data-voice-option class="voice-option" aria-pressed={selected === entry.program}
						onclick={(event) => choose(entry.program, event)} onkeydown={optionKey}>
						<span class="program-number">{entry.number}</span>
						<span>{entry.name}</span>
						{#if selected === entry.program}<Icon name="check" size={16} />{/if}
					</button>
				{:else}
					<p class="no-results">No instruments found.</p>
				{/each}
			</div>
			<div class="picker-footer">
				<span aria-live="polite">{entries.length} {synth ? 'synth sounds' : 'sampled instruments'}</span>
				<span>↑ ↓ browse · Enter select</span>
			</div>
		</div>
	{/if}
</div>

<style>
	.voice-picker { position: relative; width: var(--voice-width, 220px); min-width: 0; }
	.voice-trigger, .voice-option, .search-row, .picker-footer, .close-picker {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	button { background: transparent; color: inherit; border: 0; }
	.voice-trigger {
		width: 100%;
		min-height: 37px;
		padding: 0 12px;
		background: #191919;
		border: 1px solid #353535;
		border-radius: 8px;
		color: #e9e9e9;
	}
	.voice-trigger > span { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.voice-trigger .short { display: none; }
	.voice-trigger[aria-expanded=true], .voice-trigger:hover { border-color: #626262; background: #222; }
	.voice-menu {
		position: absolute;
		bottom: calc(100% + 10px);
		left: 0;
		z-index: 30;
		width: 350px;
		max-width: calc(100vw - 24px);
		overflow: hidden;
		border: 1px solid #424242;
		border-radius: 14px;
		background: #191919;
		box-shadow: 0 14px 85px #000c;
	}
	.search-row { padding: 5px 8px 5px 16px; border-bottom: 1px solid #343434; color: #ccc; }
	.search-row input {
		flex: 1;
		min-width: 0;
		padding: 9px 0;
		color: #f5f5f5;
		background: none;
		border: 0;
		outline: none;
		box-shadow: none;
		font: inherit;
		font-size: 14px;
	}
	.search-row:focus-within { border-color: #777; }
	.close-picker { width: 36px; height: 36px; justify-content: center; border-radius: 6px; }
	.voice-results {
		position: relative;
		padding: 6px;
		overflow-y: auto;
		overscroll-behavior: contain;
		max-height: min(390px, 45dvh, calc(100dvh - 320px));
		min-height: 98px;
		scrollbar-width: thin;
		scrollbar-color: #505050 transparent;
	}
	.family-name { margin: 16px 12px 6px; font-size: 12px; font-weight: 600; color: #bcbcbc; }
	.family-name:first-child { margin-top: 8px; }
	.voice-option {
		width: 100%;
		gap: 14px;
		padding: 10px 12px;
		min-height: 37px;
		text-align: left;
		font-size: 13px;
		color: #eee;
		border-radius: 6px;
	}
	.voice-option:focus-visible { outline-offset: -2px; }
	.voice-option:hover, .voice-option:focus-visible, .close-picker:hover { background: #333; }
	.voice-option[aria-pressed=true] { color: var(--cyan); background: color-mix(in srgb, var(--cyan) 9%, #171717); }
	.voice-option :global(svg) { margin-left: auto; }
	.program-number { color: #a5a5a5; font-size: 12px; font-variant-numeric: tabular-nums; }
	.picker-footer {
		justify-content: space-between;
		padding: 12px 15px;
		border-top: 1px solid #353535;
		color: #b0b0b0;
		font-size: 11px;
	}
	.no-results { padding: 22px 12px; font-size: 13px; color: #c8c8c8; }
	@media (max-width: 700px), (max-height: 490px) {
		.voice-menu { position: fixed; inset: auto 12px max(12px, env(safe-area-inset-bottom)); width: auto; max-width: 420px; margin-inline: auto; }
		.voice-results { max-height: min(410px, 46dvh); }
		.search-row input { font-size: 16px; }
		.voice-option { min-height: 42px; font-size: 14px; }
		.voice-trigger { gap: 6px; min-height: 40px; padding-inline: 9px; }
	}
	@media (min-width: 701px) and (max-width: 1210px), (max-width: 389px) {
		.voice-trigger .short { display: block; }
		.voice-trigger .full { display: none; }
		.voice-trigger { gap: 6px; padding-inline: 9px; }
	}
	@media (max-width: 365px) {
		.picker-footer span:last-child { display: none; }
	}
</style>
