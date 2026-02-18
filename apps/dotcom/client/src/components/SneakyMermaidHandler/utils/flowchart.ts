import dagre from '@dagrejs/dagre'
import type { FlowEdge, FlowVertex } from 'mermaid/dist/diagrams/flowchart/types.js'
import {
	createShapeId,
	Editor,
	TLArrowShapeProps,
	TLGeoShape,
	TLShapeId,
	toRichText,
	Vec,
} from 'tldraw'
import {
	mapEdgeStrokeToDash,
	mapEdgeTypeToArrowhead,
	mapFlowShapeTypeToGeo,
	mapFlowShapeTypeToSize,
} from './mappings'

export function createMermaidFlowchart(
	editor: Editor,
	vertices: Map<string, FlowVertex>,
	edges: FlowEdge[],
	direction: string | undefined
) {
	direction = direction || 'TB'
	const g = new dagre.graphlib.Graph({ multigraph: true, compound: true })
		.setGraph({
			rankdir: direction || 'TB',
			nodesep: ['LR', 'RL'].includes(direction) ? 80 : 50,
			ranksep: ['TB', 'BT'].includes(direction) ? 80 : 50,
			marginx: 10,
			marginy: 10,
		})
		.setDefaultEdgeLabel(() => ({}))

	for (const [id, v] of vertices) {
		const size = mapFlowShapeTypeToSize(v.type)
		g.setNode(id, { width: size.w, height: size.h })
	}

	for (const edge of edges) {
		g.setEdge(edge.start, edge.end, {})
	}

	dagre.layout(g)

	const offset = editor.getViewportPageBounds().center
	const vertexShapeIds = new Map<string, TLShapeId>()

	const { width, height } = g.graph() as { width: number; height: number }
	const halfWidth = width / 2
	const halfHeight = height / 2
	const isHorizontal = direction === 'LR' || direction === 'RL'

	for (const [id, v] of vertices) {
		const pos = g.node(id)
		const shapeId = createShapeId()
		vertexShapeIds.set(id, shapeId)
		const size = mapFlowShapeTypeToSize(v.type)

		editor.run(() => {
			editor.createShape<TLGeoShape>({
				id: shapeId,
				type: 'geo',
				x: isHorizontal
					? offset.x + pos.x - size.w / 2 - halfWidth
					: offset.x + halfWidth - pos.x - size.w / 2,
				y: isHorizontal
					? offset.y + halfHeight - pos.y - size.h / 2
					: offset.y + pos.y - size.h / 2 - halfHeight,
				props: {
					geo: mapFlowShapeTypeToGeo(v.type),
					w: size.w,
					h: size.h,
					richText: v.text ? toRichText(v.text) : undefined,
					align: 'middle',
					verticalAlign: 'middle',
					size: 'm',
				},
			})
		})
	}

	const edgeDataMap = new Map<
		string,
		{ index: number; edge: { points: { x: number; y: number }[] } }
	>()
	let i = 0
	for (const e of g.edges()) {
		edgeDataMap.set(`${e.v}->${e.w}`, { index: i++, edge: g.edge(e) })
	}

	edges.forEach((e) => {
		const { start, end, text, type, stroke } = e
		const edgeData = edgeDataMap.get(`${start}->${end}`)
		const startId = vertexShapeIds.get(start)!
		const endId = vertexShapeIds.get(end)!

		createArrowBetweenShapes(editor, startId, endId, {
			label: text,
			type,
			stroke,
			bend: edgeData ? -getArrowBend(edgeData.edge) : 0,
		})
	})
}

export function createArrowBetweenShapes(
	editor: Editor,
	startShapeId: TLShapeId,
	endShapeId: TLShapeId,
	options: {
		label?: string
		type?: string
		stroke?: string
		bend: number
	}
) {
	const { label, type, stroke, bend } = options

	const startShapePageBounds = editor.getShapePageBounds(startShapeId)
	const endShapePageBounds = editor.getShapePageBounds(endShapeId)

	if (!startShapePageBounds || !endShapePageBounds) return

	const startCenter = startShapePageBounds.center
	const endCenter = endShapePageBounds.center
	const arrowPoint = Vec.Min(startCenter, endCenter)

	const arrowId = createShapeId()

	let arrowProps: Partial<TLArrowShapeProps> = {
		dash: mapEdgeStrokeToDash(stroke),
		start: {
			x: startCenter.x - arrowPoint.x,
			y: startCenter.y - arrowPoint.y,
		},
		end: {
			x: endCenter.x - arrowPoint.x,
			y: endCenter.y - arrowPoint.y,
		},
		arrowheadEnd: mapEdgeTypeToArrowhead(type),
		size: stroke && stroke === 'thick' ? 'l' : 'm',
		bend,
	}

	if (type && type.includes('double_arrow')) arrowProps.arrowheadStart = arrowProps.arrowheadEnd

	if (label) arrowProps.richText = toRichText(label)

	editor.run(() => {
		editor.createShape({
			id: arrowId,
			type: 'arrow',
			x: arrowPoint.x,
			y: arrowPoint.y,
			props: arrowProps,
		})

		editor.createBindings([
			{
				fromId: arrowId,
				toId: startShapeId,
				type: 'arrow',
				props: {
					terminal: 'start',
					normalizedAnchor: { x: 0.5, y: 0.5 },
					isExact: false,
					isPrecise: false,
				},
			},
			{
				fromId: arrowId,
				toId: endShapeId,
				type: 'arrow',
				props: {
					terminal: 'end',
					normalizedAnchor: { x: 0.5, y: 0.5 },
					isExact: false,
					isPrecise: false,
				},
			},
		])
	})
}

export function getArrowBend(edgeData: { points: any[] }) {
	const pts = edgeData.points

	if (pts.length < 2) {
		return 0
	}

	const start = pts[0]
	const end = pts[pts.length - 1]
	const dx = end.x - start.x
	const dy = end.y - start.y
	const len = Math.sqrt(dx * dx + dy * dy)

	if (len === 0) return 0

	let maxDist = 0
	for (let i = 1; i < pts.length - 1; i++) {
		const dist = ((pts[i].x - start.x) * dy - (pts[i].y - start.y) * dx) / len
		if (Math.abs(dist) > Math.abs(maxDist)) {
			maxDist = dist
		}
	}

	const bend = -maxDist * 1.8
	const MAX_BEND = 200
	return Math.max(-MAX_BEND, Math.min(MAX_BEND, bend))
}
