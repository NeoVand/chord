<script lang="ts">
	import ShapeDial from './ShapeDial.svelte';
	import Icon from './Icon.svelte';
	import {
		forms,
		voiceColor,
		pitch,
		spell,
		withOctave,
		type PitchChange,
		type Description,
		type Form
	} from '#lib/music/shape.ts';
	import type { PlotNote } from '#lib/types.ts';
	import type { InspectionFrame } from '#lib/inspection/session.ts';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Undo from '@lucide/svelte/icons/undo-2';
	import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
	import Hand from '@lucide/svelte/icons/hand';
	let {
		notes,
		active,
		chord,
		highlight,
		onhighlight,
		onmove,
		onhear,
		onadd,
		onremove,
		getInspection,
		frozen,
		onform,
		onplay,
		onroll,
		previous,
		change,
		fromLabel,
		onback,
		hasPlayed,
		rolling,
		action
	}: {
		notes: readonly PlotNote[];
		active: readonly number[];
		chord: Description;
		highlight: number | null;
		onhighlight: (midi: number | null) => void;
		onmove: (i: number, delta: number, continued?: boolean) => void;
		onhear: (i: number) => void;
		onadd: (pc: number) => void;
		onremove: (index: number) => void;
		getInspection: () => InspectionFrame;
		frozen: boolean;
		onform: (form: Form, inversion: number) => void;
		onplay: () => void;
		onroll: () => void;
		previous: string;
		change: PitchChange | null;
		fromLabel: string;
		onback: () => void;
		hasPlayed: boolean;
		rolling: boolean;
		action: string;
	} = $props();
	const inversionNames = [
		'Root position',
		'First inversion',
		'Second inversion',
		'Third inversion',
		'Fourth inversion'
	];
	const comparison = $derived(chord.form?.id === 'minor' ? forms[0] : forms[1]);

	const third = $derived(notes.find((n) => [3, 4].includes(pitch(n.midi - chord.root))));
	const intonation = $derived.by(() => {
		if (third && (chord.form?.id === 'major' || chord.form?.id === 'minor')) {
			const delta = chord.form?.id === 'minor' ? 1 : -1;
			const nextName = chord.labelFor(third.midi);
			const target = spell(chord.name, 3, third.midi + delta);
			return (
				(delta === 1 ? 'Raise ' : 'Lower ') +
				nextName +
				' to ' +
				target +
				' for ' +
				chord.name +
				' ' +
				comparison.name.toLowerCase() +
				'.'
			);
		}
		if (notes.length === 1) return 'Add another note to hear an interval.';
		if (notes.length === 2) {
			const distance = Math.abs(notes[1].midi - notes[0].midi);
			return distance + (distance === 1 ? ' semitone' : ' semitones') + ' between the notes.';
		}
		if (!chord.form) return 'Move a note by one semitone to try a different shape.';
		const at = (degree: number) => chord.labelFor(chord.root + chord.form!.steps[degree]);
		const thirdName = spell(chord.name, 3, chord.root + 4);
		switch (chord.form.id) {
			case 'sus2':
			case 'sus4':
				return 'Move ' + at(1) + ' to ' + thirdName + ' to resolve to ' + chord.name + ' major.';
			case 'diminished':
			case 'augmented':
				return 'Move ' + at(2) + ' to ' + spell(chord.name, 5, chord.root + 7) + ' for a perfect fifth.';
			case 'min7':
			case 'maj7':
				return (
					'Remove ' +
					at(3) +
					' to hear the ' +
					(chord.form.id === 'maj7' ? 'major' : 'minor') +
					' triad underneath.'
				);
			case '7':
			case '9':
				return at(1) + ' and ' + at(3) + ' are six semitones apart. Listen for the tension.';
			case 'dim7':
				return 'Each note sits a minor third from its neighbors.';
			case 'm7b5':
				return 'Remove ' + at(3) + ' to hear a diminished triad.';
			case '6':
			case 'min6':
				return at(3) + ' is a major sixth above ' + chord.name + '. Remove it to hear just the triad.';
			case 'add9':
				return at(3) + ' adds a ninth. There’s no seventh in this chord.';
			default:
				return 'Listen to the minor third against the major seventh.';
		}
	});
	function toggle(i: number, delta: number) {
		if (!notes.some((n) => n.midi === notes[i].midi + delta)) onmove(i, delta);
	}
	function flip() {
		if (chord.form) onform(chord.form, (chord.inversion + 1) % chord.form.steps.length);
	}
</script>

<div class="shape">
	<div class="identity">
		<div class="title">
			<h1 class={{ long: chord.title.length > 10 }}>{chord.title}</h1>
			{#if previous}<button
					type="button"
					class="back"
					aria-label={'Compare with ' + previous}
					title={'Play ' + previous + ' again'}
					onclick={onback}><Undo size={15} /><span>Compare</span>{previous}</button
				>{/if}
		</div>
		<div class="quality">
			{#each forms.slice(0, 2) as form (form.id)}
				<button
					type="button"
					aria-pressed={form.id === chord.form?.id}
					onclick={() => onform(form, chord.inversion)}>{form.name}</button
				>
			{/each}
			<label class={{ selected: chord.form && !['major', 'minor'].includes(chord.form.id) }}>
				<span>{chord.form && !['major', 'minor'].includes(chord.form.id) ? chord.form.name : 'More'}</span
				><Icon name="chevron" size={14} />
				<select
					aria-label="More chord types"
					value={chord.form?.id ?? ''}
					onchange={(e) => {
						const form = forms.find((f) => f.id === e.currentTarget.value);
						if (form) onform(form, chord.inversion);
					}}
				>
					<option value="" disabled>Choose a chord type</option>
					{#each forms as form (form.id)}<option value={form.id}>{form.name}</option>{/each}
				</select>
			</label>
		</div>
		<div class="audition">
			<button
				type="button"
				class="listen"
				aria-label={hasPlayed ? 'Replay selection' : 'Play this chord'}
				onclick={onplay}
				><Icon name="play" size={18} />{hasPlayed
					? 'Replay'
					: notes.length === 1
						? 'Play note'
						: notes.length === 2
							? 'Play interval'
							: 'Play chord'}</button
			>
			<button
				type="button"
				class="roll"
				disabled={notes.length < 2}
				aria-label="Arpeggiate"
				aria-pressed={rolling}
				title="Play the notes one at a time"
				onclick={onroll}><ListMusic size={19} strokeWidth={1.7} />Arpeggiate</button
			>
		</div>
		<div class="listen-hint" aria-live="polite">{action || intonation}</div>
	</div>
	<div class="center">
		<div class="art">
			<ShapeDial
				{notes}
				{active}
				{change}
				{chord}
				{highlight}
				{onhighlight}
				{onmove}
				{onhear}
				{onadd}
				{getInspection}
				{frozen}
			/>
		</div>
		{#if change}
			<p class="difference" aria-live="polite">
				<strong style:color={voiceColor(change.index)}>{fromLabel} → {notes[change.index].label}</strong>
				<span>·</span>
				{#if change.shared.length <= 3}
					{change.shared.map(chord.labelFor).join(' + ')} {change.shared.length === 1 ? 'stays' : 'stay'}
				{:else}
					{change.shared.length} notes stay
				{/if}
			</p>
		{:else}
			<p><Hand size={15} strokeWidth={1.65} />Drag a note to change it · Tap to listen</p>
		{/if}
	</div>
	<div class="voices">
		<div class="summary">
			<h2>{notes.length === 1 ? 'Note' : notes.length === 2 ? 'Interval' : 'Chord tones'}</h2>
			{#if chord.form}<button
					type="button"
					class="voicing"
					aria-label="Invert chord"
					title="Cycle through the inversions"
					onclick={flip}
					>{inversionNames[chord.inversion]}<ArrowRightLeft size={15} strokeWidth={1.7} /></button
				>{/if}
		</div>
		<div class={['list', notes.length > 4 && 'many']}>
			{#each notes as note, i (note.id)}
				{@const color = voiceColor(i)}
				{@const name = withOctave(chord.labelFor(note.midi), note.midi)}
				<div class={['voice', highlight === note.midi && 'hot']} style:--tint={color}>
					<button
						type="button"
						aria-label={'Hear ' + name}
						class="solo"
						title="Listen to this note alone"
						onclick={() => onhear(i)}
						onpointerenter={() => onhighlight(note.midi)}
						onpointerleave={() => onhighlight(null)}
					>
						<i></i><b>{name}</b><span>{chord.roles[i]}</span>
					</button>
					<div class="adjust">
						{#each [-1, 1] as delta (delta)}
							<button
								type="button"
								aria-label={(delta < 0 ? 'Lower ' : 'Raise ') + name + ' a semitone'}
								disabled={note.midi + delta < 0 ||
									note.midi + delta > 127 ||
									notes.some((n) => n.midi === note.midi + delta)}
								onclick={() => toggle(i, delta)}
								><Icon name={delta < 0 ? 'zoom-out' : 'zoom-in'} size={16} /></button
							>
						{/each}
						{#if notes.length > 1}<button
								type="button"
								class="remove"
								title={'Remove ' + name}
								aria-label={'Remove ' + name}
								onclick={() => onremove(i)}><Icon name="close" size={14} /></button
							>{/if}
					</div>
				</div>
			{/each}
		</div>
		<p class="hint">Use − / + to move a semitone. Tap an empty pitch to add it.</p>
	</div>
</div>

<style>
	.shape {
		--pad: clamp(22px, 4.6vw, 105px);
		background: #090909;
		height: 100%;
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.47fr) minmax(0, 1fr);
		align-items: center;
		padding: 0 var(--pad);
		gap: clamp(20px, 3.4vw, 80px);
		container-type: size;
	}
	.identity,
	.voices,
	.center {
		min-width: 0;
	}
	.identity {
		justify-self: start;
		width: 100%;
		max-width: 420px;
	}
	.title {
		position: relative;
	}
	h1 {
		font-size: clamp(38px, 5vw, 94px);
		line-height: 1.07;
		font-weight: 510;
		letter-spacing: -0.062em;
		word-spacing: 0.045em;
		margin: 0 0 24px;
		white-space: nowrap;
	}
	h1.long {
		font-size: clamp(30px, 3.6vw, 65px);
		white-space: normal;
		line-height: 1.1;
	}
	.back {
		position: absolute;
		left: 0;
		bottom: calc(100% + 8px);
		font-size: 13px;
		display: flex;
		align-items: center;
		gap: 7px;
		background: none;
		color: #aaa;
		padding: 6px 2px;
		border: 0;
	}
	.back:hover {
		color: #fff;
	}
	.quality,
	.audition {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.quality {
		gap: 4px;
		width: fit-content;
		max-width: 100%;
		background: #171717;
		border-radius: 10px;
		padding: 4px;
		border: 1px solid #2b2b2b;
	}
	.quality button,
	.quality label {
		position: relative;
		display: flex;
		gap: 6px;
		justify-content: center;
		align-items: center;
		font-size: 14px;
		white-space: nowrap;
		font-weight: 550;
		color: #bababa;
		padding: 9px clamp(9px, 1.08vw, 21px);
		border: 0;
		border-radius: 6px;
		background: transparent;
		cursor: pointer;
		min-width: 0;
	}
	.quality span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.quality button[aria-pressed='true'],
	.quality label.selected {
		background: #343434;
		color: #fff;
		box-shadow: 0 1px 3px #0004;
	}
	.quality button:hover,
	.quality label:hover {
		color: #fff;
		background: #303030;
	}
	.quality select {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}
	.quality label:focus-within {
		outline: 2px solid #fff;
	}
	.audition {
		margin-top: clamp(24px, 5cqh, 46px);
		gap: 18px;
		white-space: nowrap;
	}
	.listen,
	.roll {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 9px;
		font-weight: 630;
		line-height: 1;
		background: none;
		border: 0;
		font-size: 14px;
		height: 46px;
		border-radius: 24px;
		transition:
			transform 120ms,
			background 120ms;
	}
	.listen {
		background: #f3f2ee;
		color: #101010;
		padding: 0 clamp(14px, 1.55vw, 27px);
	}
	.listen :global(svg) {
		fill: currentColor;
	}
	.listen:hover {
		background: var(--cyan);
		transform: translateY(-1px);
	}
	.listen:active {
		transform: scale(0.97);
	}
	.roll {
		color: #c9c9c9;
	}
	.roll:hover,
	.roll[aria-pressed='true'] {
		color: var(--cyan);
	}
	.listen-hint,
	.hint,
	.center p {
		font-size: 13px;
		line-height: 1.65;
		color: #999;
	}
	.listen-hint {
		margin-top: 18px;
		min-height: 3.3em;
		max-width: 29ch;
	}
	.center {
		display: grid;
		justify-items: center;
		align-content: center;
		row-gap: clamp(6px, 2.4cqh, 18px);
		height: 100%;
		padding-bottom: 5px;
	}
	.center p {
		display: flex;
		align-items: center;
		gap: 9px;
		margin: 0;
		color: #aaa;
		text-align: center;
	}
	.difference strong {
		font-weight: 650;
	}
	.art {
		width: min(100%, 89cqh, 780px);
		aspect-ratio: 1;
	}
	.center {
		grid-template-columns: 100%;
	}
	.voices {
		justify-self: end;
		width: 100%;
		max-width: 355px;
	}
	.summary,
	.voicing,
	.voice,
	.solo,
	.adjust {
		display: flex;
		align-items: center;
	}
	.summary {
		justify-content: space-between;
		padding-bottom: 17px;
		gap: 6px;
	}
	h2 {
		font-size: 16px;
		font-weight: 620;
		letter-spacing: -0.03em;
	}
	.voicing {
		gap: 7px;
		background: none;
		color: #bbb;
		font-size: 13px;
		border: 0;
		padding: 6px 0;
	}
	.voicing:hover {
		color: #fff;
	}
	.voice {
		border-top: 1px solid #2e2e2e;
		justify-content: space-between;
		gap: 5px;
		position: relative;
		min-height: clamp(60px, 12cqh, 80px);
	}
	.voice:last-child {
		border-bottom: 1px solid #2e2e2e;
	}
	.voice.hot {
		background: linear-gradient(
			90deg,
			transparent,
			color-mix(in srgb, var(--tint) 7%, transparent),
			transparent
		);
	}
	.solo {
		border: 0;
		padding: 13px 0;
		flex: 1;
		background: none;
		gap: clamp(9px, 1vw, 19px);
		text-align: left;
	}
	.solo i {
		width: 9px;
		height: 9px;
		background: var(--tint);
		border-radius: 50%;
	}
	.solo b {
		font-size: 21px;
		letter-spacing: -0.035em;
		font-weight: 620;
		color: var(--tint);
		min-width: 2em;
	}
	.solo span {
		color: #ccc;
		font-size: 14px;
		line-height: 1.3;
	}
	.solo:hover span {
		color: #fff;
	}
	.adjust {
		gap: 4px;
	}
	.adjust button {
		background: transparent;
		display: grid;
		place-items: center;
		border: 1px solid #353535;
		border-radius: 50%;
		width: 32px;
		height: 32px;
		color: #c6c6c6;
	}
	.adjust button:enabled:hover {
		color: var(--tint);
		border-color: var(--tint);
	}
	.hint {
		max-width: 33ch;
		margin: 20px 0 0;
	}
	.list.many {
		max-height: 59cqh;
		overflow-y: auto;
		scrollbar-width: thin;
	}
	.many .voice {
		min-height: 50px;
	}
	.many .solo {
		padding: 7px 0;
	}
	@media (max-width: 1140px) {
		.shape {
			--pad: 3vw;
			gap: 2vw;
			grid-template-columns: 1fr 1.36fr 1fr;
		}
		.quality button,
		.quality label {
			padding: 8px 10px;
			font-size: 13px;
		}
		.solo {
			gap: 8px;
		}
		.solo b {
			font-size: 19px;
			min-width: 1.7em;
		}
		.solo span {
			font-size: 13px;
		}
		.adjust button {
			width: 30px;
			height: 30px;
		}
		.audition {
			gap: 13px;
		}
		.listen,
		.roll {
			font-size: 13px;
		}
		.listen-hint,
		.hint,
		.center p {
			font-size: 12px;
		}
	}
	@media (min-width: 701px) and (max-width: 930px) {
		.shape {
			--pad: 2.4vw;
			gap: 1.6vw;
			grid-template-columns: 1fr 1.3fr 1.07fr;
		}
		.quality button,
		.quality label {
			padding: 7px;
			font-size: 12px;
		}
		.solo {
			display: grid;
			grid-template-columns: auto 1fr;
			gap: 0 8px;
			padding: 9px 0;
		}
		.solo span {
			grid-column: 2;
			font-size: 12px;
		}
		h1 {
			font-size: 4.7vw;
		}
		.audition {
			align-items: start;
			gap: 6px;
			flex-direction: column;
		}
		.roll,
		.listen {
			height: 39px;
		}
		.roll {
			padding: 0 11px;
		}
		.summary {
			align-items: start;
			flex-direction: column;
			gap: 4px;
			padding-bottom: 8px;
		}
		.center p {
			font-size: 11px;
		}
		.center p :global(svg) {
			display: none;
		}
		.hint {
			margin-top: 12px;
		}
		.adjust {
			gap: 2px;
		}
	}
	@media (max-width: 700px) {
		.shape {
			display: grid;
			height: auto;
			grid-template-columns: minmax(0, 1fr);
			padding: 15px 16px 14px;
			gap: 10px;
			container-type: inline-size;
		}
		.identity {
			display: grid;
			max-width: none;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: 13px 10px;
		}
		h1,
		h1.long {
			font-size: clamp(26px, 8.6vw, 43px);
			margin: 0;
			white-space: normal;
		}
		h1.long {
			font-size: 25px;
		}
		.quality {
			grid-row: 2;
			grid-column: 1;
			gap: 0;
			padding: 2px;
		}
		.quality button,
		.quality label {
			font-size: 12px;
			padding: 8px 9px;
		}
		.audition {
			margin: 0;
			display: contents;
		}
		.listen,
		.roll {
			justify-self: end;
			min-width: 106px;
			gap: 6px;
			font-size: 13px;
			height: 39px;
		}
		.listen {
			grid-column: 2;
			grid-row: 1;
		}
		.roll {
			grid-column: 2;
			grid-row: 2;
		}
		.listen-hint {
			display: none;
		}
		.center {
			row-gap: 0;
			padding: 0;
		}
		.art {
			width: min(92cqw, 39dvh, 370px);
		}
		.center p {
			font-size: 12px;
		}
		.back {
			position: static;
			display: inline-flex;
			margin-top: 2px;
			padding: 2px 0;
			font-size: 12px;
		}
		.voices {
			max-width: none;
		}
		.summary {
			padding-bottom: 5px;
		}
		h2 {
			font-size: 14px;
		}
		.voicing {
			font-size: 12px;
		}
		.list {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 6px;
		}
		.list:has(> .voice:nth-child(4)) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.voice,
		.voice:last-child {
			display: flex;
			flex-direction: column;
			border: 0;
			min-height: 0;
			gap: 4px;
			background: #151515;
			border-radius: 10px;
			padding: 5px 2px;
		}
		.solo,
		.many .solo {
			flex-direction: column;
			gap: 1px;
			padding: 0 2px;
			text-align: center;
		}
		.solo b {
			min-width: 0;
			font-size: 17px;
		}
		.solo i,
		.hint {
			display: none;
		}
		.solo span {
			font-size: 11px;
			white-space: nowrap;
		}
		.adjust {
			gap: 6px;
		}
		.adjust button {
			width: 36px;
			height: 32px;
			border: 0;
			background: #242424;
			border-radius: 6px;
		}
		.list.many {
			max-height: none;
		}
	}
	@media (max-width: 360px) {
		.shape {
			padding-inline: 10px;
		}
		.listen,
		.roll {
			min-width: 92px;
			font-size: 12px;
		}
		.quality button,
		.quality label {
			padding-inline: 6px;
		}
		.solo span {
			font-size: 10px;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.listen,
		.roll {
			transition: none;
		}
	}
	.adjust .remove {
		border: 0;
		color: #999;
		width: 24px;
	}
	.adjust .remove:hover {
		color: #fff;
		background: #333;
	}
	.voice {
		gap: 2px;
	}
	.solo {
		min-width: 0;
	}
	.voice .solo span {
		overflow-wrap: anywhere;
	}
	.back {
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
	}
	@media (max-width: 700px) {
		.adjust {
			gap: 3px;
		}
		.adjust button {
			width: 30px;
			height: 32px;
		}
		.adjust .remove {
			width: 27px;
		}
		.solo span {
			white-space: normal;
		}
		.title {
			display: flex;
			align-items: center;
			gap: 8px;
		}
		.back {
			max-width: 22vw;
			flex-shrink: 0;
			gap: 3px;
		}
		.back span {
			display: none;
		}
		.title:has(.back) h1 {
			font-size: clamp(23px, 7.1vw, 34px);
		}
		.title:has(.back) h1.long {
			font-size: 22px;
		}
		.back :global(svg) {
			flex-shrink: 0;
		}
		.shape {
			gap: 8px;
		}
	}
	@media (max-width: 360px) {
		.adjust button,
		.adjust .remove {
			width: 26px;
		}
	}
</style>
