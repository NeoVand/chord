import * as THREE from 'three/webgpu';
import { Fn, attribute, color, mix, positionGeometry, positionLocal, screenUV, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/webgpu/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import type { PlotView, ScopeController, ScopeOptions } from '../types';
import { NOTE_COLORS } from '../music/theory';
import { ScopeGeometry, selectSource, type GeometryRequest, type GeometryResult, type Source } from './scope-geometry';
import { CURVE_POINTS, WAVE_POINTS, sourceProgress } from './path';

interface Path {
	positions: Float32Array;
	geometry: LineGeometry;
	lines: Line2[];
}

/** Immutable full paths, adaptive tessellation, and a uniform-only GPU sweep. */
export async function createScope(canvas: HTMLCanvasElement, options: ScopeOptions): Promise<ScopeController> {
	const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: true });
	// The scope is entirely unlit. Supply display-space pigments directly so
	// Three needn't convert an entire floating-point framebuffer every sweep.
	renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);
	try { await renderer.init(); }
	catch (error) { renderer.dispose(); options.onStatus?.('unavailable'); throw error; }
	const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean };
	options.onStatus?.(backend.isWebGPUBackend ? 'webgpu' : 'webgl');
	const scene = new THREE.Scene(), overlay = new THREE.Scene();
	// Keep static strokes at the exact output resolution. A moving head only
	// composites this cached image and the illuminated part of the path.
	const base = new THREE.RenderTarget(1, 1, { depthBuffer: false });
	const backdrop = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
	backdrop.vertexNode = vec4(positionGeometry.xy, 0, 1);
	backdrop.fragmentNode = texture(base.texture, screenUV);
	const background = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), backdrop);
	background.frustumCulled = false;
	overlay.add(background);
	let dirty = true;
	const invalidate = () => { dirty = true; };
	const home = new THREE.Vector3(3.2, 1.95, 3.9);
	// Orthographic inspection keeps zoom from flying through/clipping the shape.
	const camera = new THREE.OrthographicCamera(-2, 2, 1.7, -1.7, .001, 100);
	camera.position.copy(home);
	const flatCameras = {
		'2d': new THREE.OrthographicCamera(-2, 2, 1.6, -1.6, .001, 100),
		waveform: new THREE.OrthographicCamera(-2, 2, 1.6, -1.6, .001, 100)
	};
	const cameras = { '3d': camera, ...flatCameras };
	const fitZoom = { '3d': 1, '2d': 1, waveform: 1 };
	const initializedViews = new Set<PlotView>();
	const touchedViews = new Set<PlotView>();
	const controls = {} as Record<PlotView, OrbitControls>;
	for (const view of ['3d', '2d', 'waveform'] as const) {
		const current = cameras[view];
		if (view !== '3d') current.position.set(0, 0, 8);
		const control = new OrbitControls(current, canvas);
		control.enabled = false;
		control.enableDamping = false;
		control.enablePan = true;
		control.enableRotate = view === '3d';
		control.minDistance = .07; control.maxDistance = 30;
		control.minZoom = .4; control.maxZoom = 128;
		control.zoomToCursor = true;
		control.zoomSpeed = .6;
		control.rotateSpeed = .65;
		control.panSpeed = .8;
		control.autoRotateSpeed = .25;
		control.addEventListener('change', invalidate);
		control.addEventListener('start', () => touchedViews.add(view));
		if (view !== '3d') {
			control.mouseButtons.LEFT = THREE.MOUSE.PAN;
			control.touches.ONE = THREE.TOUCH.PAN;
		}
		controls[view] = control;
	}
	const grid = new THREE.GridHelper(18, 36, 0x4a4a4a, 0x262626);
	grid.position.y = -1.25;
	const flatGrid = new THREE.GridHelper(12, 36, 0x3b3b3b, 0x222222);
	flatGrid.rotation.x = Math.PI / 2; flatGrid.position.z = -.05;
	for (const object of [grid, flatGrid]) {
		for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
			material.transparent = true; material.opacity = object === grid ? .1 : .16; material.depthWrite = false;
		}
		scene.add(object);
	}

	const head = uniform(.2);
	const tail = uniform(.12);
	const waveformColor = uniform(0);
	const activity = uniform(0);
	const endpoint = positionGeometry.y.lessThan(.5);
	const range = attribute('instanceProgress', 'vec2');
	const progress = varying(endpoint.select(range.x, range.y));
	const pigment = varying(endpoint.select(attribute('instanceColorStart', 'vec3'), attribute('instanceColorEnd', 'vec3')));
	const behind = head.sub(progress).add(1).fract();
	const fade = smoothstep(0, tail, behind).oneMinus();
	const tip = smoothstep(0, .006, behind).oneMinus();
	// Antialiased round caps in Line2's screen-space quad coordinates.
	const capDistance = vec2(uv().x, uv().y.abs().sub(1).max(0)).length();
	const edge = capDistance.fwidth().max(.001);
	const coverage = smoothstep(edge.oneMinus(), edge.add(1), capDistance).oneMinus();
	const makeMaterial = (layer: 'base' | 'snake') => {
		const material = new THREE.Line2NodeMaterial({
			linewidth: layer === 'base' ? 1.6 : 5,
			transparent: true, blending: THREE.NormalBlending,
			depthWrite: false, depthTest: false, alphaToCoverage: false
		});
		if (layer === 'snake') {
			// Collapse quads outside the tail before rasterization. Include both
			// ends of the path when the moving highlight wraps through zero.
			const afterHead = range.x.greaterThan(head);
			const beforeTail = range.y.lessThan(head.sub(tail));
			const wrapped = range.y.greaterThanEqual(head.sub(tail).add(1));
			const hidden = afterHead.or(beforeTail).and(wrapped.not());
			material.positionNode = hidden.select(vec3(0), positionLocal);
		}
		// Custom fragments avoid Line2's opaque-viewport transparency approximation.
		// Normal blending bounds brightness at dense self-intersections.
		material.fragmentNode = layer === 'base'
			? vec4(mix(vec3(.63), pigment.mul(.95), waveformColor), smoothstep(edge.mul(.5).negate().add(.65), edge.mul(.5).add(.65), capDistance).oneMinus().mul(.8))
			: Fn(() => {
				behind.greaterThan(tail).discard();
				const stroke = smoothstep(edge.mul(.5).negate().add(.36), edge.mul(.5).add(.36), capDistance).oneMinus();
				const glow = coverage.mul(fade.pow(2)).mul(.13);
				const opacity = stroke.mul(fade.mul(.85).add(tip.mul(.15))).add(glow).min(1).mul(activity);
				return vec4(mix(pigment, color('#ffffff'), tip.mul(.3)), opacity);
			})();
		return material;
	};
	const materials = [makeMaterial('base'), makeMaterial('snake')];
	const palette = NOTE_COLORS.map((value) => new THREE.Color(value).convertLinearToSRGB());
	const colorValue = new THREE.Color();
	let paths: Path[] = [];
	let disposed = false, frame = 0, visible = false;
	let traceProgress = .2;
	let lastView: PlotView | '' = '';
	let geometryRevision = 0, lastZoom = -1;
	let width = 1, height = 1;
	let needsResizeFit = false;
	let renderedKey = '', workerKey = '', sourceKey = '', tolerance = -1;
	let source: Source | undefined, arc: Float32Array | undefined;
	let result: GeometryResult | undefined, inFlight = false;
	let worker: Worker | undefined;
	let fallback: ScopeGeometry | undefined;
	const magnification = (view = options.getState().view) => cameras[view].zoom / fitZoom[view];

	function clearPaths() {
		for (const path of paths) {
			for (const line of path.lines) line.removeFromParent();
			path.geometry.dispose();
		}
		paths = [];
		arc = undefined;
		renderedKey = ''; tolerance = -1;
		dirty = true;
	}

	function geometryReady(data: GeometryResult) {
		inFlight = false;
		result = data;
		dirty = true;
	}

	function disableWorker() {
		worker?.terminate();
		worker = undefined;
		fallback = new ScopeGeometry();
		workerKey = '';
		inFlight = false;
		dirty = true;
	}

	// At most one job runs at once. The next frame requests only the newest
	// selection and zoom, coalescing trackpad and rapid keyboard changes.
	function requestGeometry(view: PlotView, key: string, tolerance: number) {
		if (inFlight || !source) return;
		const retained = key === workerKey && key === renderedKey;
		const request: GeometryRequest = { key, view, tolerance, source: retained ? undefined : source };
		workerKey = key;
		inFlight = true;
		if (!worker && !fallback) {
			try {
				worker = new Worker(new URL('./scope.worker.ts', import.meta.url), { type: 'module' });
				worker.onmessage = ({ data }: MessageEvent<GeometryResult>) => geometryReady(data);
				worker.onerror = disableWorker;
			} catch { disableWorker(); }
		}
		if (worker) worker.postMessage(request);
		else if (fallback) geometryReady(fallback.prepare(request));
	}

	function fitView(view = options.getState().view) {
		const current = cameras[view], control = controls[view];
		if (!paths.length) return;
		dirty = true;
		current.updateMatrixWorld();
		const point = new THREE.Vector3();
		const bounds = new THREE.Box3();
		for (const path of paths) for (let i = 0; i < path.positions.length; i += 3) {
			point.fromArray(path.positions, i).applyMatrix4(current.matrixWorldInverse);
			bounds.expandByPoint(point);
		}
		const center = bounds.getCenter(new THREE.Vector3());
		const size = bounds.getSize(new THREE.Vector3());
		const top = width < 600 ? 76 : 40, bottom = width < 600 ? 34 : 40;
		const availableWidth = Math.max(.3, (width - 72) / width);
		const availableHeight = Math.max(.3, (height - top - bottom) / height);
		current.zoom = THREE.MathUtils.clamp(.94 * Math.min(
			(current.right - current.left) * availableWidth / Math.max(.08, size.x),
			(current.top - current.bottom) * availableHeight / Math.max(.08, size.y)
		), .4, 16);
		// Center inside the usable plot region, leaving room for the mobile heading.
		center.y += (top - bottom) / height * (current.top - current.bottom) / (2 * current.zoom);
		const shift = new THREE.Vector3(center.x, center.y, 0).applyQuaternion(current.quaternion);
		current.position.add(shift); control.target.add(shift);
		fitZoom[view] = current.zoom;
		control.minZoom = current.zoom * .4; control.maxZoom = current.zoom * 128;
		current.updateProjectionMatrix(); control.update();
		initializedViews.add(view); touchedViews.delete(view); lastZoom = -1;
	}
	const handleDoubleClick = () => fitView();
	canvas.addEventListener('dblclick', handleDoubleClick);

	function installGeometry(data: GeometryResult, selected: Source, view: PlotView) {
		if (renderedKey !== data.key) {
			clearPaths();
			canvas.dataset.geometryRevision = String(++geometryRevision);
			canvas.dataset.sourcePoints = String(view === 'waveform' ? WAVE_POINTS : CURVE_POINTS);
			canvas.dataset.signalPeak = selected.peak.toFixed(5);
			canvas.dataset.axisPeaks = data.peaks.slice(0, 3).map((peak) => peak.toFixed(5)).join(',');
			canvas.dataset.axisIds = selected.ids.join(',');
		}
		if (data.arc) arc = data.arc;
		const indices = selected.indices;
		const pigments = [indices[0] ?? 0, indices[2] ?? indices[1] ?? 0, indices[1] ?? 0].map((i) => palette[i % palette.length]);
		let segments = 0;
		for (const [lane, { positions, progress }] of data.curves.entries()) {
			const colors = new Float32Array(positions.length);
			const parameters = new Float32Array((progress.length - 1) * 2);
			for (let i = 0; i < progress.length; i++) {
				const t = progress[i];
				if (view === 'waveform') colorValue.copy(palette[lane % palette.length]);
				else {
					const segment = Math.min(1, Math.floor(t * 2));
					colorValue.copy(pigments[segment]).lerp(pigments[segment + 1], t * 2 - segment);
				}
				colorValue.toArray(colors, i * 3);
				if (i < progress.length - 1) { parameters[i * 2] = t; parameters[i * 2 + 1] = progress[i + 1]; }
			}
			const geometry = new LineGeometry();
			geometry.setPositions(positions); geometry.setColors(colors);
			geometry.setAttribute('instanceProgress', new THREE.InstancedBufferAttribute(parameters, 2));
			const previous = paths[lane];
			if (previous) {
				previous.geometry.dispose();
				for (const line of previous.lines) line.geometry = geometry;
				paths[lane] = { positions, geometry, lines: previous.lines };
			} else {
				const lines = materials.map((material, i) => {
					const line = new Line2(geometry, material);
					line.frustumCulled = false; line.renderOrder = i + 1; (i ? overlay : scene).add(line);
					return line;
				});
				paths.push({ positions, geometry, lines });
			}
			segments += progress.length - 1;
		}
		renderedKey = data.key;
		tolerance = data.tolerance;
		canvas.dataset.renderSegments = String(segments);
		dirty = true;
	}

	function resize() {
		const rect = canvas.getBoundingClientRect();
		visible = rect.width > 0 && rect.height > 0;
		dirty = true;
		if (!visible || rect.width === width && rect.height === height) return;
		width = rect.width; height = rect.height;
		renderer.setSize(width, height, false);
		base.setSize(canvas.width, canvas.height);
		const aspect = width / height;
		for (const current of Object.values(cameras)) {
			const halfHeight = aspect < 1.2 ? 1.9 / aspect : current === camera ? 1.7 : 1.55;
			current.left = -halfHeight * aspect; current.right = halfHeight * aspect;
			current.top = halfHeight; current.bottom = -halfHeight; current.updateProjectionMatrix();
		}
		needsResizeFit = true;
	}
	const observer = new ResizeObserver(resize); observer.observe(canvas); resize();

	let lastInspection: ReturnType<ScopeOptions['getInspection']> | undefined;
	let lastTrail = -1, lastOrbit = false, lastRotating = false;
	let lastAxes: readonly string[] = [];
	function animate() {
		if (disposed) return;
		frame = requestAnimationFrame(animate);
		if (document.hidden || !visible || options.isVisible?.() === false) return;
		const state = options.getState();
		const inspection = options.getInspection();
		const { signal, captureStatus, transport } = inspection;
		const axes = state.axisIds;
		const axesChanged = (axes?.length ?? 0) !== lastAxes.length || axes?.some((axis, i) => axis !== lastAxes[i]);
		if (!dirty && inspection === lastInspection && state.view === lastView && !axesChanged
			&& state.trail === lastTrail && state.autoRotate === lastOrbit) return;
		const changed = signal !== lastInspection?.signal || state.view !== lastView || axesChanged;
		lastInspection = inspection; lastTrail = state.trail; lastOrbit = state.autoRotate;
		if (axesChanged) lastAxes = axes?.slice() ?? [];
		if (changed) {
			source = signal ? selectSource(signal, state.view, axes) : undefined;
			sourceKey = source && signal ? `${signal.revision}/${state.view}/${source.ids.join('/')}` : '';
			if (!source || state.view !== lastView) clearPaths();
		}
		if (state.view !== lastView) {
			for (const view of ['3d', '2d', 'waveform'] as const) controls[view].enabled = view === state.view;
			lastView = state.view; lastZoom = -1;
		}
		if (result) {
			if (source && result.key === sourceKey) installGeometry(result, source, state.view);
			result = undefined;
		}
		if (paths.length && (!initializedViews.has(state.view) || needsResizeFit && !touchedViews.has(state.view))) {
			fitView(state.view);
			needsResizeFit = false;
		}
		grid.visible = state.view === '3d'; flatGrid.visible = state.view !== '3d';
		waveformColor.value = state.view === 'waveform' ? 1 : 0;
		controls['3d'].autoRotate = state.autoRotate && transport.moving && state.view === '3d';
		if (controls['3d'].autoRotate) controls['3d'].update(transport.delta);
		const zoom = magnification(state.view);
		const lod = Math.max(0, Math.ceil(Math.log2(Math.max(1, cameras[state.view].zoom))));
		const targetTolerance = .6 / Math.max(400, height) / 2 ** lod;
		const pending = renderedKey !== sourceKey;
		if (source && (pending || tolerance !== targetTolerance)) requestGeometry(state.view, sourceKey, targetTolerance);
		if (Math.abs(zoom - lastZoom) > .005) { lastZoom = zoom; options.onZoom?.(zoom); }
		head.value = transport.progress; tail.value = Math.max(.02, Math.min(.35, state.trail));
		activity.value = transport.level;
		traceProgress = arc ? sourceProgress(arc, head.value) : head.value;
		canvas.dataset.sampleSource = captureStatus === 'idle' ? 'idle' : captureStatus === 'capturing' || pending ? 'waiting' : signal ? signal.preview ? 'preview' : 'captured' : 'waiting';
		if (!pending) canvas.dataset.captureRevision = String(signal?.revision ?? 0);
		canvas.dataset.visualFrame = transport.time.toFixed(6);
		canvas.dataset.zoom = zoom.toFixed(3);
		canvas.dataset.traceProgress = traceProgress.toFixed(6);
		canvas.dataset.signalActivity = activity.value.toFixed(5);
		canvas.dataset.motionState = transport.motion;
		for (const path of paths) path.lines[1].visible = activity.value > 0;
		const camera = cameras[state.view];
		if (controls['3d'].autoRotate) {
			renderer.render(scene, camera);
			background.visible = false;
			renderer.autoClear = false;
			renderer.render(overlay, camera);
			renderer.autoClear = background.visible = true;
		} else {
			if (dirty || lastRotating) {
				renderer.setRenderTarget(base);
				renderer.render(scene, camera);
				renderer.setRenderTarget(null);
			}
			renderer.render(overlay, camera);
		}
		lastRotating = controls['3d'].autoRotate;
		dirty = !!result;
	}
	frame = requestAnimationFrame(animate);
	return {
		getTraceProgress() { return traceProgress; },
		fitView,
		zoom(factor) {
			if (!Number.isFinite(factor) || factor <= 0) return;
			const view = options.getState().view;
			dirty = true;
			touchedViews.add(view);
			cameras[view].zoom = THREE.MathUtils.clamp(cameras[view].zoom * factor, fitZoom[view] * .4, fitZoom[view] * 128);
			cameras[view].updateProjectionMatrix();
			controls[view].update();
		},
		resetView() {
			const view = options.getState().view;
			if (view !== '3d') { fitView(view); return; }
			camera.position.copy(controls[view].target).add(home);
			touchedViews.add(view);
			controls[view].update();
		},
		dispose() {
			disposed = true; cancelAnimationFrame(frame); observer.disconnect(); worker?.terminate();
			canvas.removeEventListener('dblclick', handleDoubleClick);
			for (const control of Object.values(controls)) control.dispose();
			clearPaths();
			base.dispose(); background.geometry.dispose(); backdrop.dispose();
			for (const material of materials) material.dispose();
			for (const object of [grid, flatGrid]) {
				object.geometry.dispose();
				for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
			}
			renderer.dispose();
		}
	};
}
