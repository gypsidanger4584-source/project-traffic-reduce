import { distanceMeters } from '../gridMeters'
import { roadsUrl } from './roadLayer'
import type { GeoPoint, RoadProperties } from '../types'

const TURN_SPLIT_DEG = 35
const JOIN_METERS = 20

type Piece = {
  edgeIds: string[]
  name: string
  coords: number[][]
  length: number
  a: string
  b: string
  props: RoadProperties
}

export type RoadBranch = {
  edgeIds: string[]
  name: string
  coords: number[][]
  lengthM: number
  cum: number[]
  /** Meters where the branch meets a junction. The event span cannot cross these. */
  stopsM: number[]
  numLanes: number[]
  roadClass: RoadProperties['roadClass']
  /** Centroid stub at the start, meters. Display roads do not kink into this. */
  stubStartM: number
  stubEndM: number
}

export type RouteBox = { west: number; south: number; east: number; north: number }

export type PathMask = { box?: RouteBox; avoid?: Set<string> }

export type RoadPath = {
  edgeIds: string[]
  coords: number[][]
  origin: GeoPoint
  destination: GeoPoint
  lengthM: number
}

type RoadIndex = {
  pieces: Piece[]
  branches: RoadBranch[]
  byEdge: Map<string, RoadBranch>
  at: Map<string, number[]>
}

let cache: Promise<RoadIndex> | null = null
let ready: RoadIndex | null = null

export function loadRoadIndex(): Promise<RoadIndex> {
  if (!cache) {
    cache = fetch(roadsUrl)
      .then((res) => res.json())
      .then((data: { features: { properties: RoadProperties; geometry: { type: string; coordinates: number[][] } }[] }) => {
        ready = buildRoadIndex(data.features)
        return ready
      })
  }
  return cache
}

export function peekRoadIndex() {
  return ready
}

export function roadByEdge(edgeIds: string[]) {
  const index = ready
  if (!index) return null
  const key = edgeIds.join('|')
  const piece = index.pieces.find((item) => item.edgeIds.join('|') === key || item.edgeIds.some((id) => edgeIds.includes(id)))
  return piece?.props ?? null
}

export function buildRoadIndex(
  features: { properties: RoadProperties; geometry: { type: string; coordinates: number[][] } }[],
): RoadIndex {
  const pieces: Piece[] = []
  features.forEach((feature) => {
    if (feature.geometry.type !== 'LineString' || feature.geometry.coordinates.length < 2) return
    const coords = feature.geometry.coordinates
    const props = feature.properties
    const edgeIds = asIds(props.edge_id)
    pieces.push({
      edgeIds,
      name: props.name || '',
      coords,
      length: lengthOf(coords),
      a: '',
      b: '',
      props: { ...props, edge_id: edgeIds, numLanes: asNums(props.numLanes), speed: asNums(props.speed) },
    })
  })
  const at = joinEnds(pieces)
  const branches = chainBranches(pieces, at, clusterCentroids(pieces))
  const byEdge = new Map<string, RoadBranch>()
  for (const branch of branches) {
    for (const id of branch.edgeIds) byEdge.set(id, branch)
  }
  const index = { pieces, branches, byEdge, at }
  ready = index
  return index
}

export function expandRoad(road: RoadProperties, point: GeoPoint) {
  const index = ready
  const branch = index?.byEdge.get(road.edge_id[0])
  if (!index || !branch) return { road, point, name: road.name || '' }
  const hit = project(branch, point)
  return {
    road: { ...road, edge_id: branch.edgeIds, name: branch.name || road.name },
    point: hit.point,
    name: branch.name || road.name,
  }
}

export function branchOf(edgeIds: string[]) {
  return ready?.byEdge.get(edgeIds[0]) ?? null
}

export function shortestPath(origin: GeoPoint, destination: GeoPoint, mask?: PathMask): RoadPath | null {
  const index = ready
  if (!index) return null
  const inBox = mask?.box ? (piece: Piece) => pieceHitsBox(piece, mask.box as RouteBox) : undefined
  const from = closestPiece(index, origin, inBox)
  const to = closestPiece(index, destination, inBox)
  if (!from || !to) return null
  if (from.piece === to.piece) {
    const piece = index.pieces[from.piece]
    if (mask?.avoid && piece.edgeIds.some((id) => mask.avoid?.has(id))) return null
    const coords = slicePiece(piece.coords, from.along, to.along)
    return {
      edgeIds: index.pieces[from.piece].edgeIds,
      coords,
      origin: pointOf(coords[0]),
      destination: pointOf(coords[coords.length - 1]),
      lengthM: lengthOf(coords),
    }
  }
  const start = '::s'
  const goal = '::t'
  const dist = new Map<string, number>([[start, 0]])
  const prev = new Map<string, { node: string; piece: number; forward: boolean }>()
  const heap = new Heap()
  heap.push(start, 0)
  linkEnds(heap, dist, prev, start, from, index, false)
  const destPiece = index.pieces[to.piece]
  let found = false
  while (heap.size() > 0) {
    const node = heap.pop()
    if (node === goal) {
      found = true
      break
    }
    const base = dist.get(node) ?? Infinity
    for (const pieceIndex of index.at.get(node) ?? []) {
      const piece = index.pieces[pieceIndex]
      if (mask?.box && !pieceHitsBox(piece, mask.box)) continue
      if (
        mask?.avoid &&
        pieceIndex !== from.piece &&
        pieceIndex !== to.piece &&
        piece.edgeIds.some((id) => mask.avoid?.has(id))
      ) {
        continue
      }
      const forward = piece.a === node
      const next = forward ? piece.b : piece.a
      const cost = base + piece.length
      if (cost >= (dist.get(next) ?? Infinity)) continue
      dist.set(next, cost)
      prev.set(next, { node, piece: pieceIndex, forward })
      heap.push(next, cost)
    }
    if (node === destPiece.a || node === destPiece.b) {
      const remain = node === destPiece.a ? to.along : destPiece.length - to.along
      const cost = base + remain
      if (cost < (dist.get(goal) ?? Infinity)) {
        dist.set(goal, cost)
        prev.set(goal, { node, piece: to.piece, forward: node === destPiece.a })
        heap.push(goal, cost)
      }
    }
  }
  if (!found) return null
  const hops: { piece: number; forward: boolean }[] = []
  let cursor = goal
  while (cursor !== start) {
    const link = prev.get(cursor)
    if (!link) return null
    hops.push({ piece: link.piece, forward: link.forward })
    cursor = link.node
  }
  hops.reverse()
  const coords: number[][] = []
  const edgeIds: string[] = []
  hops.forEach((hop, hopIndex) => {
    const piece = index.pieces[hop.piece]
    const oriented = hop.forward ? piece.coords : [...piece.coords].reverse()
    let cut = oriented
    if (hopIndex === 0 && hop.piece === from.piece) {
      cut = sliceFrom(piece.coords, from.along, hop.forward)
    } else if (hop.piece === to.piece) {
      const along = hop.forward ? to.along : piece.length - to.along
      cut = sliceBy(oriented, cumul(oriented), 0, along)
    }
    append(coords, cut)
    for (const id of piece.edgeIds) {
      if (!edgeIds.includes(id)) edgeIds.push(id)
    }
  })
  if (coords.length < 2) return null
  return {
    edgeIds,
    coords,
    origin: pointOf(coords[0]),
    destination: pointOf(coords[coords.length - 1]),
    lengthM: lengthOf(coords),
  }
}

export function paintSpan(edgeIds: string[], fromM: number | null, toM: number | null) {
  const clip = clipBranch(edgeIds, fromM, toM)
  const branch = branchOf(edgeIds)
  if (!clip || !branch) return clip
  let coords = clip.coords.map((coord) => [coord[0], coord[1]])
  const touchesStart = clip.fromM <= branch.stubStartM + 0.5 && branch.stubStartM > 0.5
  const touchesEnd = clip.toM >= branch.lengthM - branch.stubEndM - 0.5 && branch.stubEndM > 0.5
  if (touchesStart && coords.length > 2) coords = coords.slice(1)
  if (touchesEnd && coords.length > 2) coords = coords.slice(0, -1)
  if (coords.length < 2) return clip
  if (touchesStart) coords = growStraight(coords, true, Math.min(branch.stubStartM, 6))
  if (touchesEnd) coords = growStraight(coords, false, Math.min(branch.stubEndM, 6))
  return { ...clip, coords }
}

export function clipBranch(edgeIds: string[], fromM: number | null, toM: number | null) {
  const branch = branchOf(edgeIds)
  if (!branch) return null
  const from = clamp(fromM ?? 0, 0, branch.lengthM)
  const to = clamp(toM ?? branch.lengthM, 0, branch.lengthM)
  const startM = Math.min(from, to)
  const endM = Math.max(from, to)
  const coords = sliceMeters(branch.coords, branch.cum, startM, endM)
  if (coords.length < 2) return null
  return {
    name: branch.name,
    lengthM: branch.lengthM,
    fromM: startM,
    toM: endM,
    coords,
    start: pointOf(coords[0]),
    end: pointOf(coords[coords.length - 1]),
    mid: pointAt(branch, (startM + endM) / 2),
  }
}

export function projectOnto(edgeIds: string[], point: GeoPoint) {
  const branch = branchOf(edgeIds)
  if (!branch) return null
  return project(branch, point)
}

export function bearingNear(coords: number[][], point: GeoPoint, maxMeters: number) {
  let best = Infinity
  let bearing = 0
  for (let index = 0; index < coords.length - 1; index++) {
    const start = pointOf(coords[index])
    const end = pointOf(coords[index + 1])
    const mid = { lon: (start.lon + end.lon) / 2, lat: (start.lat + end.lat) / 2 }
    const away = distanceMeters(point, mid)
    if (away >= best) continue
    best = away
    bearing = (Math.atan2(end.lon - start.lon, end.lat - start.lat) * 180) / Math.PI
  }
  return best <= maxMeters ? bearing : null
}

function classRank(value: RoadProperties['roadClass']) {
  if (value === 'arterial') return 2
  if (value === 'local') return 1
  return 0
}

function laneSum(values: number[]) {
  return values.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0)
}

function clusterCentroids(pieces: Piece[]) {
  const sum = new Map<string, { lon: number; lat: number; n: number }>()
  for (const piece of pieces) {
    add(piece.a, piece.coords[0])
    add(piece.b, piece.coords[piece.coords.length - 1])
  }
  const out = new Map<string, number[]>()
  for (const [key, value] of sum) out.set(key, [value.lon / value.n, value.lat / value.n])
  return out

  function add(key: string, coord: number[]) {
    const current = sum.get(key) ?? { lon: 0, lat: 0, n: 0 }
    current.lon += coord[0]
    current.lat += coord[1]
    current.n += 1
    sum.set(key, current)
  }
}

function attachEnds(coords: number[][], centers: Map<string, number[]>) {
  const next = coords.map((coord) => [coord[0], coord[1]])
  const startKey = clusterKey(next[0])
  const endKey = clusterKey(next[next.length - 1])
  let startAdd = 0
  let endAdd = 0
  const start = centers.get(startKey)
  if (start) {
    const gap = gapMeters(next[0], start)
    if (gap >= 0.8 && gap <= 40) {
      startAdd = gap
      next.unshift([start[0], start[1]])
    }
  }
  const end = centers.get(endKey)
  if (end && endKey !== startKey) {
    const gap = gapMeters(next[next.length - 1], end)
    if (gap >= 0.8 && gap <= 40) {
      endAdd = gap
      next.push([end[0], end[1]])
    }
  }
  return { coords: next, startAdd, endAdd }
}

function chainBranches(pieces: Piece[], at: Map<string, number[]>, centers: Map<string, number[]>): RoadBranch[] {
  const used = new Set<number>()
  const branches: RoadBranch[] = []
  pieces.forEach((piece, seed) => {
    if (used.has(seed)) return
    used.add(seed)
    const edgeIds = [...piece.edgeIds]
    const names = [piece.name]
    const coords = piece.coords.map((coord) => [coord[0], coord[1]])
    let numLanes = piece.props.numLanes
    let roadClass = piece.props.roadClass
    const joints: number[][] = []
    extend(1)
    extend(-1)
    const joined = attachEnds(coords, centers)
    const cum = cumul(joined.coords)
    const lengthM = cum[cum.length - 1] ?? 0
    const stops: number[] = []
    if (joined.startAdd >= 8) stops.push(joined.startAdd)
    if (joined.endAdd >= 8) stops.push(Math.max(joined.startAdd, lengthM - joined.endAdd))
    for (const joint of joints) {
      const hit = projectCoords(joined.coords, pointOf(joint))
      if (hit.dist <= JOIN_METERS) stops.push(hit.along)
    }
    branches.push({
      edgeIds,
      name: names.filter(Boolean).sort((a, b) => b.length - a.length)[0] ?? '',
      coords: joined.coords,
      lengthM,
      cum,
      stopsM: mergeStops(stops, lengthM),
      numLanes,
      roadClass,
      stubStartM: joined.startAdd,
      stubEndM: joined.endAdd,
    })

    function extend(dir: 1 | -1) {
      let current = seed
      while (true) {
        const end = dir === 1 ? coords[coords.length - 1] : coords[0]
        const prev = dir === 1 ? coords[coords.length - 2] : coords[1]
        if (!prev) return
        const arrival = approachBearing(dir === 1 ? coords : [...coords].reverse())
        const currentName = pieces[current].name
        const straight: { next: number; turn: number; name: string }[] = []
        for (const next of at.get(clusterKey(end)) ?? []) {
          if (next === current || used.has(next)) continue
          const oriented = nodeKey(pieces[next].coords[0]) === nodeKey(end) ? pieces[next].coords : [...pieces[next].coords].reverse()
          const turn = angleBetween(arrival, leaveBearing(oriented))
          if (turn > TURN_SPLIT_DEG) continue
          straight.push({ next, turn, name: pieces[next].name })
        }
        const same = currentName ? straight.filter((item) => item.name === currentName) : []
        const tight = straight.filter((item) => item.turn <= 20)
        const chosen = same.length === 1 ? same[0] : same.length === 0 && tight.length === 1 ? tight[0] : null
        if (!chosen) return
        const degree = at.get(clusterKey(end))?.length ?? 0
        if (degree >= 3) joints.push([end[0], end[1]])
        const next = chosen.next
        const oriented = nodeKey(pieces[next].coords[0]) === nodeKey(end) ? pieces[next].coords : [...pieces[next].coords].reverse()
        used.add(next)
        current = next
        names.push(pieces[next].name)
        if (classRank(pieces[next].props.roadClass) > classRank(roadClass)) roadClass = pieces[next].props.roadClass
        if (laneSum(pieces[next].props.numLanes) > laneSum(numLanes)) numLanes = pieces[next].props.numLanes
        for (const id of pieces[next].edgeIds) edgeIds.push(id)
        const extra = oriented.slice(1).map((coord) => [coord[0], coord[1]])
        if (dir === 1) coords.push(...extra)
        else coords.unshift(...[...extra].reverse())
      }
    }
  })
  return branches
}

function linkEnds(
  heap: Heap,
  dist: Map<string, number>,
  prev: Map<string, { node: string; piece: number; forward: boolean }>,
  start: string,
  hit: { piece: number; along: number },
  index: RoadIndex,
  towardStart: boolean,
) {
  const piece = index.pieces[hit.piece]
  const options = [
    { node: piece.a, cost: hit.along, forward: false },
    { node: piece.b, cost: piece.length - hit.along, forward: true },
  ]
  for (const option of options) {
    if (towardStart) continue
    if (option.cost >= (dist.get(option.node) ?? Infinity)) continue
    dist.set(option.node, option.cost)
    prev.set(option.node, { node: start, piece: hit.piece, forward: option.forward })
    heap.push(option.node, option.cost)
  }
}

function closestPiece(
  index: RoadIndex,
  point: GeoPoint,
  allow?: (piece: Piece) => boolean,
): { piece: number; along: number; dist: number } | null {
  let best: { piece: number; along: number; dist: number } | null = null
  index.pieces.forEach((piece, pieceIndex) => {
    if (allow && !allow(piece)) return
    const hit = projectCoords(piece.coords, point)
    if (!best || hit.dist < best.dist) best = { piece: pieceIndex, along: hit.along, dist: hit.dist }
  })
  return best
}

function project(branch: RoadBranch, point: GeoPoint) {
  return projectCoords(branch.coords, point)
}

function projectCoords(coords: number[][], point: GeoPoint) {
  const cum = cumul(coords)
  let best = { along: 0, dist: Infinity, point: pointOf(coords[0]) }
  for (let index = 0; index < coords.length - 1; index++) {
    const start = coords[index]
    const end = coords[index + 1]
    const hit = projectSegment(start, end, point)
    const dist = distanceMeters(point, hit.point)
    if (dist >= best.dist) continue
    const span = cum[index + 1] - cum[index]
    best = { along: cum[index] + span * hit.t, dist, point: hit.point }
  }
  return best
}

function projectSegment(start: number[], end: number[], point: GeoPoint) {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const len = dx * dx + dy * dy
  const t = len === 0 ? 0 : clamp(((point.lon - start[0]) * dx + (point.lat - start[1]) * dy) / len, 0, 1)
  return { t, point: { lon: start[0] + dx * t, lat: start[1] + dy * t } }
}

function sliceMeters(coords: number[][], cum: number[], fromM: number, toM: number) {
  return sliceBy(coords, cum, fromM, toM)
}

function slicePiece(coords: number[][], fromM: number, toM: number) {
  return sliceBy(coords, cumul(coords), fromM, toM)
}

function sliceFrom(coords: number[][], along: number, towardEnd: boolean) {
  const cum = cumul(coords)
  const end = cum[cum.length - 1] ?? 0
  return towardEnd ? sliceBy(coords, cum, along, end) : sliceBy(coords, cum, 0, along).reverse()
}

function sliceBy(coords: number[][], cum: number[], fromM: number, toM: number) {
  const startM = Math.min(fromM, toM)
  const endM = Math.max(fromM, toM)
  const out: number[][] = [coordAt(coords, cum, startM)]
  for (let index = 0; index < coords.length; index++) {
    if (cum[index] > startM && cum[index] < endM) out.push([coords[index][0], coords[index][1]])
  }
  out.push(coordAt(coords, cum, endM))
  return out
}

function coordAt(coords: number[][], cum: number[], meters: number) {
  const target = clamp(meters, 0, cum[cum.length - 1] ?? 0)
  for (let index = 0; index < coords.length - 1; index++) {
    if (cum[index + 1] < target) continue
    const span = cum[index + 1] - cum[index] || 1
    const t = (target - cum[index]) / span
    return [coords[index][0] + (coords[index + 1][0] - coords[index][0]) * t, coords[index][1] + (coords[index + 1][1] - coords[index][1]) * t]
  }
  return [coords[coords.length - 1][0], coords[coords.length - 1][1]]
}

function pointAt(branch: RoadBranch, meters: number): GeoPoint {
  return pointOf(coordAt(branch.coords, branch.cum, meters))
}

function append(target: number[][], extra: number[][]) {
  extra.forEach((coord, index) => {
    if (index === 0 && target.length > 0 && sameCoord(target[target.length - 1], coord)) return
    target.push([coord[0], coord[1]])
  })
}

function lengthOf(coords: number[][]) {
  return cumul(coords).at(-1) ?? 0
}

function cumul(coords: number[][]) {
  const out = [0]
  for (let index = 1; index < coords.length; index++) {
    out.push(out[index - 1] + distanceMeters(pointOf(coords[index - 1]), pointOf(coords[index])))
  }
  return out
}

function approachBearing(coords: number[][]) {
  const cum = cumul(coords)
  const total = cum[cum.length - 1] ?? 0
  const back = Math.min(20, total)
  return bearing(coordAt(coords, cum, Math.max(0, total - back)), coords[coords.length - 1])
}

function leaveBearing(coords: number[][]) {
  const cum = cumul(coords)
  const total = cum[cum.length - 1] ?? 0
  return bearing(coords[0], coordAt(coords, cum, Math.min(20, total)))
}

function bearing(a: number[], b: number[]) {
  return (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI
}

function angleBetween(a: number, b: number) {
  const turn = Math.abs(a - b) % 360
  return turn > 180 ? 360 - turn : turn
}

const clusterOf = new Map<string, string>()

function joinEnds(pieces: Piece[]) {
  clusterOf.clear()
  const parent = pieces.flatMap((_, index) => [index * 2, index * 2 + 1])
  const find = (index: number): number => {
    if (parent[index] !== index) parent[index] = find(parent[index])
    return parent[index]
  }
  const unite = (left: number, right: number) => {
    const a = find(left)
    const b = find(right)
    if (a !== b) parent[b] = a
  }
  const cell = 0.0003
  const grid = new Map<string, number[]>()
  const coords = pieces.flatMap((piece) => [piece.coords[0], piece.coords[piece.coords.length - 1]])
  coords.forEach((coord, index) => {
    const key = `${Math.floor(coord[0] / cell)},${Math.floor(coord[1] / cell)}`
    const list = grid.get(key) ?? []
    list.push(index)
    grid.set(key, list)
  })
  coords.forEach((coord, index) => {
    const cx = Math.floor(coord[0] / cell)
    const cy = Math.floor(coord[1] / cell)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (Math.floor(other / 2) === Math.floor(index / 2)) continue
          if (gapMeters(coord, coords[other]) > JOIN_METERS) continue
          unite(index, other)
        }
      }
    }
  })
  const at = new Map<string, number[]>()
  pieces.forEach((piece, index) => {
    piece.a = `c${find(index * 2)}`
    piece.b = `c${find(index * 2 + 1)}`
    clusterOf.set(nodeKey(piece.coords[0]), piece.a)
    clusterOf.set(nodeKey(piece.coords[piece.coords.length - 1]), piece.b)
    pushAt(at, piece.a, index)
    if (piece.a !== piece.b) pushAt(at, piece.b, index)
  })
  return at
}

function clusterKey(coord: number[]) {
  return clusterOf.get(nodeKey(coord)) ?? nodeKey(coord)
}

function gapMeters(a: number[], b: number[]) {
  return distanceMeters(pointOf(a), pointOf(b))
}

function nodeKey(coord: number[]) {
  return `${coord[0].toFixed(6)},${coord[1].toFixed(6)}`
}

function pointOf(coord: number[]): GeoPoint {
  return { lon: coord[0], lat: coord[1] }
}

function sameCoord(a: number[], b: number[]) {
  return a[0] === b[0] && a[1] === b[1]
}

function pushAt(at: Map<string, number[]>, key: string, index: number) {
  const list = at.get(key)
  if (list) list.push(index)
  else at.set(key, [index])
}

function asIds(value: RoadProperties['edge_id'] | string) {
  if (Array.isArray(value)) return value.map(String)
  return [String(value)]
}

function asNums(value: number[] | string | number) {
  if (Array.isArray(value)) return value.map(Number)
  return [Number(value)]
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function blockOf(edgeIds: string[], meters: number) {
  const branch = branchOf(edgeIds)
  if (!branch) return null
  const stops = branch.stopsM.length >= 2 ? branch.stopsM : [0, branch.lengthM]
  let fromM = stops[0]
  let toM = stops[stops.length - 1]
  for (let index = 0; index < stops.length - 1; index++) {
    const end = stops[index + 1]
    if (meters < stops[index] || meters > end) continue
    if (meters === end && index + 1 < stops.length - 1) continue
    fromM = stops[index]
    toM = end
    break
  }
  return { fromM, toM, name: branch.name, lengthM: branch.lengthM }
}

export function clampSpan(
  edgeIds: string[],
  point: GeoPoint | null,
  fromM: number | null,
  toM: number | null,
  limitFromM: number | null,
  limitToM: number | null,
) {
  const anchor = point ? projectOnto(edgeIds, point)?.along : null
  const block = blockOf(edgeIds, anchor ?? fromM ?? 0)
  if (!block) return null
  const lo = limitFromM ?? block.fromM
  const hi = limitToM ?? block.toM
  let from = clamp(fromM ?? lo, lo, hi)
  let to = clamp(toM ?? hi, lo, hi)
  if (to < from) {
    const swap = from
    from = to
    to = swap
  }
  if (to - from < 5 && hi - lo >= 5) {
    if (from + 5 <= hi) to = from + 5
    else from = hi - 5
  }
  return { fromM: from, toM: to, limitFromM: lo, limitToM: hi, name: block.name }
}

export function nearestRoad(point: GeoPoint) {
  const index = ready
  if (!index) return null
  const hit = closestPiece(index, point)
  if (!hit) return null
  const piece = index.pieces[hit.piece]
  return { name: piece.name, dist: hit.dist, point: projectCoords(piece.coords, point).point }
}

export function searchRoads(query: string, limit = 6) {
  const index = ready
  const q = query.trim()
  if (!index || q.length < 1) return []
  const best = new Map<string, RoadBranch>()
  for (const branch of index.branches) {
    if (!branch.name.includes(q)) continue
    const prev = best.get(branch.name)
    if (!prev || branch.lengthM > prev.lengthM) best.set(branch.name, branch)
  }
  return [...best.values()]
    .sort((a, b) => b.lengthM - a.lengthM)
    .slice(0, limit)
    .map((branch) => ({ label: branch.name, point: pointAt(branch, branch.lengthM / 2) }))
}

export function networkBounds(): RouteBox | null {
  const index = ready
  if (!index || index.pieces.length === 0) return null
  let west = Infinity
  let east = -Infinity
  let south = Infinity
  let north = -Infinity
  for (const piece of index.pieces) {
    for (const coord of piece.coords) {
      if (coord[0] < west) west = coord[0]
      if (coord[0] > east) east = coord[0]
      if (coord[1] < south) south = coord[1]
      if (coord[1] > north) north = coord[1]
    }
  }
  return { west, east, south, north }
}

export function visibleRoads(box: RouteBox, alleys: boolean) {
  const index = ready
  if (!index) return []
  const out: { coords: number[][]; numLanes: number[]; edgeIds: string[] }[] = []
  for (const branch of index.branches) {
    if (!alleys && branch.roadClass === 'alley') continue
    if (!pieceHitsBox({ coords: branch.coords }, box)) continue
    out.push({ coords: displayLine(branch), numLanes: branch.numLanes, edgeIds: branch.edgeIds })
  }
  return out
}

export function streetSegments() {
  const index = ready
  if (!index) return []
  return index.pieces.map((piece) => {
    const lanes = piece.props.numLanes.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0)
    const mid = piece.coords[Math.floor(piece.coords.length / 2)] ?? piece.coords[0]
    return {
      id: piece.edgeIds.join('|'),
      coords: piece.coords,
      lanes,
      dirLanes: piece.props.numLanes,
      bidirectional: piece.props.isBidirectional,
      roadClass: piece.props.roadClass,
      cosLat: Math.cos((((mid?.[1] ?? 37.5) * Math.PI) / 180)),
    }
  })
}

export function shapeOf(edgeIds: string[]) {
  const branch = branchOf(edgeIds)
  if (!branch) return null
  return { coords: displayLine(branch), numLanes: branch.numLanes, edgeIds: branch.edgeIds }
}

function displayLine(branch: RoadBranch) {
  const overlap = 4
  const start = Math.max(0, branch.stubStartM - overlap)
  const end = Math.min(branch.lengthM, branch.lengthM - branch.stubEndM + overlap)
  if (end - start < 2) return branch.coords
  return sliceMeters(branch.coords, branch.cum, start, end)
}

function growStraight(coords: number[][], atStart: boolean, meters: number) {
  const head = atStart ? 0 : coords.length - 1
  const tail = atStart ? 1 : coords.length - 2
  const lat = coords[head][1]
  const lonScale = 111320 * Math.cos((lat * Math.PI) / 180)
  const dx = (coords[head][0] - coords[tail][0]) * lonScale
  const dy = (coords[head][1] - coords[tail][1]) * 111320
  const len = Math.hypot(dx, dy) || 1
  const point = [coords[head][0] + ((dx / len) * meters) / lonScale, coords[head][1] + ((dy / len) * meters) / 111320]
  return atStart ? [point, ...coords] : [...coords, point]
}

export function directionMarks(coords: number[][], stepM: number) {
  const cum = cumul(coords)
  const total = cum[cum.length - 1] ?? 0
  if (total < 12) return []
  const step = Math.max(stepM, total / 8)
  const marks: { coord: number[]; bearing: number }[] = []
  for (let meter = step / 2; meter < total; meter += step) {
    const coord = coordAt(coords, cum, meter)
    const ahead = coordAt(coords, cum, Math.min(total, meter + 6))
    const bearing = (Math.atan2(ahead[0] - coord[0], ahead[1] - coord[1]) * 180) / Math.PI
    marks.push({ coord, bearing: bearing - 90 })
  }
  return marks
}

function mergeStops(values: number[], length: number) {
  const sorted = values.map((value) => clamp(value, 0, length)).sort((a, b) => a - b)
  const out: number[] = []
  for (const value of sorted) {
    if (out.length === 0 || value - out[out.length - 1] >= 8) out.push(value)
  }
  if (out.length === 0 || out[0] > 0) out.unshift(0)
  if (out[out.length - 1] !== length) {
    if (length - out[out.length - 1] < 8) out[out.length - 1] = length
    else out.push(length)
  }
  return out
}

function pieceHitsBox(piece: { coords: number[][] }, box: RouteBox) {
  const coords = piece.coords
  let minLon = Infinity
  let maxLon = -Infinity
  let minLat = Infinity
  let maxLat = -Infinity
  for (const coord of coords) {
    if (coord[0] < minLon) minLon = coord[0]
    if (coord[0] > maxLon) maxLon = coord[0]
    if (coord[1] < minLat) minLat = coord[1]
    if (coord[1] > maxLat) maxLat = coord[1]
    if (insideBox(coord, box)) return true
  }
  if (maxLon < box.west || minLon > box.east || maxLat < box.south || minLat > box.north) return false
  for (let index = 1; index < coords.length; index++) {
    if (segmentHitsBox(coords[index - 1], coords[index], box)) return true
  }
  return false
}

function insideBox(coord: number[], box: RouteBox) {
  return coord[0] >= box.west && coord[0] <= box.east && coord[1] >= box.south && coord[1] <= box.north
}

function segmentHitsBox(a: number[], b: number[], box: RouteBox) {
  const code = (coord: number[]) => {
    let bits = 0
    if (coord[0] < box.west) bits |= 1
    else if (coord[0] > box.east) bits |= 2
    if (coord[1] < box.south) bits |= 4
    else if (coord[1] > box.north) bits |= 8
    return bits
  }
  let ca = code(a)
  let cb = code(b)
  let x1 = a[0]
  let y1 = a[1]
  let x2 = b[0]
  let y2 = b[1]
  for (let guard = 0; guard < 12; guard++) {
    if ((ca | cb) === 0) return true
    if ((ca & cb) !== 0) return false
    const edge = ca || cb
    let x = 0
    let y = 0
    if (edge & 8) {
      x = x1 + ((x2 - x1) * (box.north - y1)) / (y2 - y1 || 1)
      y = box.north
    } else if (edge & 4) {
      x = x1 + ((x2 - x1) * (box.south - y1)) / (y2 - y1 || 1)
      y = box.south
    } else if (edge & 2) {
      y = y1 + ((y2 - y1) * (box.east - x1)) / (x2 - x1 || 1)
      x = box.east
    } else {
      y = y1 + ((y2 - y1) * (box.west - x1)) / (x2 - x1 || 1)
      x = box.west
    }
    if (edge === ca) {
      x1 = x
      y1 = y
      ca = code([x1, y1])
    } else {
      x2 = x
      y2 = y
      cb = code([x2, y2])
    }
  }
  return false
}

class Heap {
  private items: { id: string; cost: number }[] = []

  size() {
    return this.items.length
  }

  push(id: string, cost: number) {
    this.items.push({ id, cost })
    this.up(this.items.length - 1)
  }

  pop() {
    const top = this.items[0]
    const last = this.items.pop()
    if (this.items.length > 0 && last) {
      this.items[0] = last
      this.down(0)
    }
    return top.id
  }

  private up(index: number) {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (this.items[parent].cost <= this.items[index].cost) return
      this.swap(parent, index)
      index = parent
    }
  }

  private down(index: number) {
    for (;;) {
      const left = index * 2 + 1
      const right = left + 1
      let smallest = index
      if (left < this.items.length && this.items[left].cost < this.items[smallest].cost) smallest = left
      if (right < this.items.length && this.items[right].cost < this.items[smallest].cost) smallest = right
      if (smallest === index) return
      this.swap(smallest, index)
      index = smallest
    }
  }

  private swap(a: number, b: number) {
    const hold = this.items[a]
    this.items[a] = this.items[b]
    this.items[b] = hold
  }
}
