import { ScopeGeometry, type GeometryRequest } from './scope-geometry';

const geometry = new ScopeGeometry();
self.onmessage = ({ data }: MessageEvent<GeometryRequest>) => {
	const result = geometry.prepare(data);
	const transfer = result.curves.flatMap((curve) => [curve.positions.buffer, curve.progress.buffer]);
	if (result.arc) transfer.push(result.arc.buffer);
	self.postMessage(result, { transfer });
};
