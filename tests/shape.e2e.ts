import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const key = (page: Page, n: number) => page.locator('[data-note="' + n + '"]');
const active = (page: Page) => page.locator('[data-note][aria-pressed=true]');
const pitch = (page: Page, n: number) => page.locator('.pitch[data-pitch="' + n + '"]');
async function open(page: Page) {
	await page.goto('/');
	await expect(page.locator('main[data-ready=true]')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C major');
}
test('drag one third, compare, audition the note in isolation and cancel a roll', async ({ page }) => {
	await open(page);
	await expect(page.locator('.scope-canvas')).toHaveCount(0);
	await expect(button(page, 'Stop all sound')).toBeDisabled();
	await button(page, 'Pure tones').click();
	const from = await pitch(page, 4).locator('span').boundingBox();
	const to = await pitch(page, 3).locator('span').boundingBox();
	await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
	await page.mouse.down();
	await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 10 });
	await page.mouse.up();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C minor');
	await expect(button(page, 'Hear E♭3')).toBeVisible();
	await expect(page.locator('.difference')).toHaveText(/E3 → E♭3.*C \+ G stay/);
	await expect(page.locator('[data-comparison]')).toBeVisible();
	await expect(key(page, 51)).toHaveAttribute('aria-pressed', 'true');
	await expect(active(page)).toHaveCount(3);
	await button(page, 'Compare with C').click();
	await expect(button(page, 'Hear E3')).toBeVisible();
	await button(page, 'Compare with Cm').click();
	await pitch(page, 3).click();
	await expect(active(page)).toHaveCount(1);
	await button(page, 'Arpeggiate').click();
	await expect(button(page, 'Arpeggiate')).toHaveAttribute('aria-pressed', 'true');
	await button(page, 'Stop all sound').click();
	await expect(button(page, 'Arpeggiate')).toHaveAttribute('aria-pressed', 'false');
	await expect(active(page)).toHaveCount(0);
	await button(page, 'Replay selection').click();
	await expect(active(page)).toHaveCount(3);
	await button(page, 'Stop all sound').click();
});

test('recognize a chord played out of order, keep the register and cycle inversions', async ({ page }) => {
	await open(page);
	for (const key of ['x', 'g', 'a', 'd']) await page.keyboard.press(key);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C major');
	await button(page, 'Minor').click();
	await expect(button(page, 'Hear E♭4')).toBeVisible();
	await button(page, 'Invert chord').click();
	await expect(button(page, 'Invert chord')).toHaveText('First inversion');
	await expect(button(page, 'Hear C5')).toBeVisible();
	await page.getByLabel('More chord types').selectOption('min7');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C minor 7');
	await button(page, 'Remove B♭4').click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C minor');
	await pitch(page, 3).press('ArrowUp');
	await expect(pitch(page, 4)).toBeFocused();
	await expect(button(page, 'Hear E4')).toBeVisible();
	await button(page, 'Stop all sound').click();
});

test('stopping mid-switch shows a playable preview until a complete take is available', async ({
	page
}) => {
	await open(page);
	await button(page, 'Synth').click();
	await button(page, 'Play this chord').click();
	await page.getByRole('tab', { name: 'Scope' }).click();
	const canvas = page.locator('.scope-canvas');
	await expect(canvas).toHaveAttribute('data-sample-source', 'captured', { timeout: 20000 });
	// Change and stop within a single frame, before any new source can deliver a complete window.
	await page.evaluate(() => {
		document.querySelector<HTMLButtonElement>('button[aria-label="Pure tones"]')!.click();
		document.querySelector<HTMLButtonElement>('button[aria-label="Stop all sound"]')!.click();
	});
	await expect(canvas).toHaveAttribute('data-sample-source', 'preview');
	await expect(page.locator('.canvas-status')).toHaveText(/Silent.*preview/);
	await expect(active(page)).toHaveCount(0);
	await page.getByRole('tab', { name: 'Shape' }).click();
	await button(page, 'Replay selection').click();
	await expect(active(page)).toHaveCount(3);
	await button(page, 'Stop all sound').click();
});

test('the mobile keyboard and Stop stay reachable from the top of Shape', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 650 });
	await open(page);
	await button(page, 'Minor').click();
	await expect(button(page, 'Silence notes')).toBeInViewport();
	await button(page, 'Show piano').click();
	await expect(key(page, 51)).toBeInViewport({ ratio: 0.95 });
	await button(page, 'Silence notes').click();
	await expect(active(page)).toHaveCount(0);
	await button(page, 'Hide piano').click();
	await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await button(page, 'Remove E♭3').click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Perfect fifth');
	await button(page, 'Remove G3').click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('C3');
	await pitch(page, 7).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Perfect fifth');
});

test('MIDI releases deferred by a pedal are released together when it comes up', async ({ page }) => {
	await page.addInitScript(() => {
		const port = new EventTarget() as EventTarget & {
			id: string;
			name: string;
			state: string;
			onmidimessage?: (event: Event) => void;
		};
		Object.assign(port, { id: 'keyboard', name: 'Test keys', state: 'connected' });
		port.addEventListener('midimessage', (e) => port.onmidimessage?.(e));
		Object.defineProperty(navigator, 'requestMIDIAccess', {
			value: async () => ({ inputs: new Map([[port.id, port]]) })
		});
		window.addEventListener('test-midi', (e) =>
			port.dispatchEvent(Object.assign(new Event('midimessage'), { data: (e as CustomEvent).detail }))
		);
	});
	await open(page);
	await button(page, 'Connect MIDI').click();
	await button(page, 'Latch').click();
	const send = (data: number[]) =>
		page.evaluate((d) => window.dispatchEvent(new CustomEvent('test-midi', { detail: d })), data);
	await send([176, 64, 127]);
	for (const n of [48, 52, 55]) {
		await send([144, n, 100]);
		await send([128, n, 0]);
	}
	await expect(active(page)).toHaveCount(3);
	await send([176, 64, 0]);
	await expect(active(page)).toHaveCount(0);
});
