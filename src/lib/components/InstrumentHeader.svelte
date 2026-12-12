<script lang="ts">
	import Orbit from '@lucide/svelte/icons/orbit';
	import Triangle from '@lucide/svelte/icons/triangle';
	import Sliders from '@lucide/svelte/icons/sliders-horizontal';
	import Activity from '@lucide/svelte/icons/activity';
	import Hexagon from '@lucide/svelte/icons/hexagon';
	import Icon from './Icon.svelte';
	import mark from '#lib/assets/favicon.svg';
	import type { Workspace } from '#lib/harmony/types.ts';
	let {
		workspace,
		changeWorkspace,
		midiConnected,
		midiLabel,
		connectMidi,
		onhelp,
		fullscreen,
		fullscreenActive,
		canStop,
		onstop,
		onpiano,
		pianoOpen
	}: {
		workspace: Workspace;
		changeWorkspace: (w: Workspace) => void;
		midiConnected: boolean;
		midiLabel: string;
		connectMidi: () => void;
		onhelp: () => void;
		fullscreen: () => void;
		fullscreenActive: boolean;
		canStop: boolean;
		onstop: () => void;
		onpiano: () => void;
		pianoOpen: boolean;
	} = $props();
	const tabs = [
		{ id: 'shape', label: 'Shape', icon: Triangle },
		{ id: 'chords', label: 'Chords', icon: Hexagon },
		{ id: 'scope', label: 'Scope', icon: Activity },
		{ id: 'overtones', label: 'Overtones', icon: Orbit },
		{ id: 'tuning', label: 'Tuning', icon: Sliders }
	] as const;
	function navigate(event: KeyboardEvent) {
		const index = tabs.findIndex((tab) => tab.id === workspace);
		const next =
			event.key === 'ArrowRight'
				? index + 1
				: event.key === 'ArrowLeft'
					? index - 1
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? tabs.length - 1
							: null;
		if (next === null) return;
		event.preventDefault();
		const tab = tabs[(next + tabs.length) % tabs.length];
		changeWorkspace(tab.id);
		document.getElementById('tab-' + tab.id)?.focus();
	}
</script>

<header>
	<div class="brand"><img src={mark} alt="" width="38" height="38" />chord</div>
	<div class="nav" role="tablist" aria-label="Workspace">
		{#each tabs as tab (tab.id)}
			<button
				type="button"
				role="tab"
				id={'tab-' + tab.id}
				aria-controls={'workspace-' + (['overtones', 'tuning'].includes(tab.id) ? 'harmony' : tab.id)}
				aria-selected={workspace === tab.id}
				tabindex={workspace === tab.id ? 0 : -1}
				onclick={() => changeWorkspace(tab.id)}
				onkeydown={navigate}
			>
				<tab.icon size={17} strokeWidth={1.8} />{tab.label}
			</button>
		{/each}
	</div>
	<div class="tools">
		<button
			type="button"
			class="mobile"
			aria-label={pianoOpen ? 'Hide piano' : 'Show piano'}
			aria-pressed={pianoOpen}
			title={pianoOpen ? 'Hide piano' : 'Show piano'}
			onclick={onpiano}><Icon name="keyboard" size={20} /></button
		>
		<button
			type="button"
			class="mobile stop"
			aria-label="Silence notes"
			disabled={!canStop}
			title="Silence notes"
			onclick={onstop}><Icon name="stop" size={17} /></button
		>
		<button type="button" class="midi" aria-label={midiLabel} onclick={connectMidi} title={midiLabel}
			><Icon name="midi" size={17} /><span>{midiConnected ? 'Connected' : 'MIDI'}</span
			>{#if midiConnected}<i></i>{/if}</button
		>
		<button
			type="button"
			title="Keyboard shortcuts and controls"
			aria-label="Keyboard shortcuts and controls"
			onclick={onhelp}><Icon name="info" size={19} /></button
		>
		<button
			type="button"
			class="full"
			title={fullscreenActive ? 'Exit fullscreen' : 'Fullscreen visualization'}
			aria-label={fullscreenActive ? 'Exit fullscreen' : 'Fullscreen visualization'}
			onclick={fullscreen}><Icon name={fullscreenActive ? 'collapse' : 'expand'} size={17} /></button
		>
		<a
			href="https://github.com/NeoVand/chord"
			target="_blank"
			rel="noopener noreferrer"
			aria-label="View source on GitHub"
			title="View source on GitHub"><Icon name="github" size={19} /></a
		>
	</div>
</header>

<style>
	header {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		background: #0b0b0b;
		border-bottom: 1px solid #282828;
		height: 72px;
		padding: 0 clamp(16px, 3vw, 56px);
		gap: 20px;
	}
	.brand,
	.tools,
	button,
	a,
	.nav {
		display: flex;
		align-items: center;
	}
	.brand {
		font-size: 29px;
		letter-spacing: -1.6px;
		font-weight: 660;
		gap: 10px;
	}
	.nav {
		height: 100%;
		gap: clamp(10px, 1.8vw, 34px);
	}
	button,
	a {
		justify-content: center;
		gap: 8px;
		background: none;
		border: 0;
		color: #a8a8a8;
		padding: 0 6px;
		position: relative;
		font-weight: 540;
		font-size: 14px;
		text-decoration: none;
	}
	.nav button {
		height: 100%;
	}
	button[aria-selected='true'],
	button:hover,
	a:hover {
		color: #fff;
	}
	button[aria-selected='true']::after {
		content: '';
		position: absolute;
		bottom: -1px;
		left: 2px;
		right: 2px;
		height: 2px;
		border-radius: 2px;
		background: var(--cyan);
	}
	button[aria-selected='true'] :global(svg) {
		color: var(--cyan);
	}
	.tools {
		gap: 4px;
		justify-self: end;
	}
	.tools button,
	a {
		height: 38px;
		min-width: 36px;
		border-radius: 8px;
	}
	.tools button:hover,
	a:hover {
		background: #212121;
	}
	.tools .midi {
		gap: 7px;
		padding-inline: 9px;
		font-size: 13px;
	}
	.midi i {
		background: var(--cyan);
		width: 5px;
		height: 5px;
		border-radius: 50%;
	}
	@media (max-width: 1100px) {
		header {
			height: 62px;
			gap: 10px;
			padding-inline: 2.4vw;
		}
		.nav {
			gap: 10px;
		}
		.tools {
			gap: 1px;
		}
		.brand {
			font-size: 25px;
		}
		.brand img {
			width: 33px;
		}
		.nav button {
			font-size: 13px;
			gap: 6px;
		}
	}
	@media (min-width: 701px) and (max-width: 925px) {
		.midi span,
		.nav :global(svg) {
			display: none;
		}
		.nav {
			gap: 9px;
		}
		.tools button,
		.tools a {
			min-width: 30px;
			padding: 4px;
		}
		.tools .midi {
			padding: 2px;
		}
		.brand {
			gap: 6px;
		}
		.brand img {
			width: 29px;
		}
	}
	@media (max-width: 700px) {
		header {
			height: 94px;
			grid-template-columns: 1fr auto;
			grid-template-rows: 50px 44px;
			padding: 0 14px;
			gap: 0;
		}
		.brand {
			font-size: 24px;
			gap: 6px;
		}
		.brand img {
			width: 30px;
		}
		.tools {
			gap: 2px;
		}
		.tools button,
		.tools a {
			min-width: 34px;
		}
		.tools .midi {
			padding-inline: 5px;
		}
		.nav {
			grid-row: 2;
			grid-column: 1/-1;
			justify-content: space-between;
			gap: 4px;
		}
		.nav button {
			padding: 0 4px;
			font-size: 13px;
		}
		.nav :global(svg) {
			display: none;
		}
	}
	@media (max-width: 370px) {
		header {
			padding-inline: 9px;
		}
		.nav button {
			font-size: 12px;
			padding: 0 2px;
		}
		.midi span {
			display: none;
		}
	}
	.tools .mobile {
		display: none;
	}
	@media (max-width: 700px) {
		header {
			position: sticky;
			top: 0;
			z-index: 8;
		}
		.tools .mobile {
			display: flex;
		}
		.tools .mobile[aria-pressed='true'] {
			color: var(--cyan);
			background: #16332d;
		}
		.tools .stop:not(:disabled) {
			color: var(--coral);
		}
		.tools .stop :global(svg) {
			fill: currentColor;
		}
		.tools .full,
		.midi span {
			display: none;
		}
		.tools button,
		.tools a {
			min-width: 36px;
		}
	}
</style>
