"""Configurable Multi-Intersection Urban Road Network Model (1x1, 1x3, 2x2, LHT/RHT)."""

from __future__ import annotations

import heapq
from typing import Dict, List, Optional, Tuple

from .geo import TopologyType, TrafficSide
from .models import Direction, IntersectionState, PedestrianCrosswalk, RoadLink, TurnIntent

try:
    import networkx as nx  # type: ignore
    HAS_NETWORKX = True
except ImportError:
    nx = None
    HAS_NETWORKX = False


INTERSECTION_COORDS_2X2: Dict[str, Tuple[str, float, float]] = {
    "I1": ("MG Road & Central Ave", 200.0, 200.0),
    "I2": ("Central Ave & Tech Park", 500.0, 200.0),
    "I3": ("MG Road & Civic Plaza", 200.0, 500.0),
    "I4": ("Civic Plaza & Tech Park", 500.0, 500.0),
}

INTERSECTION_COORDS_1X3: Dict[str, Tuple[str, float, float]] = {
    "I1": ("West Gate Junction", 150.0, 350.0),
    "I2": ("Central Arterial Plaza", 350.0, 350.0),
    "I3": ("East Terminal Junction", 550.0, 350.0),
}

INTERSECTION_COORDS_1X1: Dict[str, Tuple[str, float, float]] = {
    "I1": ("Primary Civic Crossing", 350.0, 350.0),
}

BOX_HALF = 18.0
WORLD_SIZE = 700.0
LANE_WIDTH = 3.6


class RoadNetwork:
    """Directed graph supporting 1x1, 1x3, or 2x2 interconnected intersections with RHT or LHT geometry."""

    def __init__(
        self,
        topology: TopologyType = TopologyType.GRID_2X2,
        traffic_side: TrafficSide = TrafficSide.RHT,
        lanes_per_direction: int = 2,
        custom_names: Optional[List[str]] = None,
    ) -> None:
        self.topology = topology
        self.traffic_side = traffic_side
        self.lanes_per_direction = max(1, min(3, lanes_per_direction))
        self.custom_names = custom_names or []

        self.intersections: Dict[str, IntersectionState] = {}
        self.links: Dict[str, RoadLink] = {}
        self.incoming_by_node_dir: Dict[Tuple[str, Direction], RoadLink] = {}
        self.outgoing_by_node_dir: Dict[Tuple[str, Direction], RoadLink] = {}
        self.entry_links: List[RoadLink] = []
        self.exit_links: List[RoadLink] = []
        self.internal_links: List[RoadLink] = []
        self.adjacency: Dict[str, List[Tuple[str, str, float]]] = {}
        self.nx_graph = nx.DiGraph() if HAS_NETWORKX else None

        self._build_network()

    def _build_network(self) -> None:
        if self.topology == TopologyType.SINGLE_1X1:
            coord_map = INTERSECTION_COORDS_1X1
        elif self.topology == TopologyType.CORRIDOR_1X3:
            coord_map = INTERSECTION_COORDS_1X3
        else:
            coord_map = INTERSECTION_COORDS_2X2

        box_h = BOX_HALF + (3.0 if self.lanes_per_direction == 3 else 0.0)

        for idx, (iid, (default_name, x, y)) in enumerate(coord_map.items()):
            name = self.custom_names[idx] if idx < len(self.custom_names) and self.custom_names[idx] else default_name
            crosswalks = {d: PedestrianCrosswalk(direction=d) for d in Direction}
            self.intersections[iid] = IntersectionState(
                id=iid,
                name=name,
                x=x,
                y=y,
                box_half_size=box_h,
                crosswalks=crosswalks,
            )
            self.adjacency[iid] = []
            if self.nx_graph is not None:
                self.nx_graph.add_node(iid, x=x, y=y, name=name)

        if self.topology == TopologyType.GRID_2X2:
            self._add_internal_bidirectional("I1", Direction.EAST, "I2", Direction.WEST, box_h)
            self._add_internal_bidirectional("I3", Direction.EAST, "I4", Direction.WEST, box_h)
            self._add_internal_bidirectional("I1", Direction.SOUTH, "I3", Direction.NORTH, box_h)
            self._add_internal_bidirectional("I2", Direction.SOUTH, "I4", Direction.NORTH, box_h)
        elif self.topology == TopologyType.CORRIDOR_1X3:
            self._add_internal_bidirectional("I1", Direction.EAST, "I2", Direction.WEST, box_h)
            self._add_internal_bidirectional("I2", Direction.EAST, "I3", Direction.WEST, box_h)

        for iid, inst in self.intersections.items():
            for d in Direction:
                if (iid, d) not in self.incoming_by_node_dir:
                    self._add_external_entry(inst, d, box_h)
                if (iid, d) not in self.outgoing_by_node_dir:
                    self._add_external_exit(inst, d, box_h)

    @staticmethod
    def _dir_unit(d: Direction) -> Tuple[float, float]:
        return {
            Direction.NORTH: (0.0, -1.0),
            Direction.SOUTH: (0.0, 1.0),
            Direction.EAST: (1.0, 0.0),
            Direction.WEST: (-1.0, 0.0),
        }[d]

    def _register_link(self, link: RoadLink) -> None:
        self.links[link.id] = link
        if link.direction_at_to is not None and link.to_node in self.intersections:
            self.incoming_by_node_dir[(link.to_node, link.direction_at_to)] = link
        if link.from_node in self.intersections:
            fn = self.intersections[link.from_node]
            dx = link.start_pos[0] - fn.x
            dy = link.start_pos[1] - fn.y
            if abs(dx) > abs(dy):
                out_dir = Direction.EAST if dx > 0 else Direction.WEST
            else:
                out_dir = Direction.SOUTH if dy > 0 else Direction.NORTH
            self.outgoing_by_node_dir[(link.from_node, out_dir)] = link

        if link.is_internal:
            self.internal_links.append(link)
            self.adjacency[link.from_node].append((link.to_node, link.id, link.length))
            if self.nx_graph is not None:
                self.nx_graph.add_edge(link.from_node, link.to_node, link_id=link.id, weight=link.length)
        elif link.is_entry:
            self.entry_links.append(link)
        elif link.is_exit:
            self.exit_links.append(link)

    def _add_internal_bidirectional(
        self, a_id: str, a_side: Direction, b_id: str, b_side: Direction, box_h: float
    ) -> None:
        a = self.intersections[a_id]
        b = self.intersections[b_id]
        ux, uy = self._dir_unit(a_side)
        start_ab = (a.x + ux * box_h, a.y + uy * box_h)
        end_ab = (b.x - ux * box_h, b.y - uy * box_h)
        dist = ((end_ab[0] - start_ab[0]) ** 2 + (end_ab[1] - start_ab[1]) ** 2) ** 0.5
        self._register_link(
            RoadLink(
                id=f"{a_id}_to_{b_id}",
                from_node=a_id,
                to_node=b_id,
                direction_at_to=b_side,
                heading_vec=(ux, uy),
                start_pos=start_ab,
                end_pos=end_ab,
                length=dist,
                lanes=self.lanes_per_direction,
                is_internal=True,
            )
        )
        self._register_link(
            RoadLink(
                id=f"{b_id}_to_{a_id}",
                from_node=b_id,
                to_node=a_id,
                direction_at_to=a_side,
                heading_vec=(-ux, -uy),
                start_pos=end_ab,
                end_pos=start_ab,
                length=dist,
                lanes=self.lanes_per_direction,
                is_internal=True,
            )
        )

    def _add_external_entry(self, inst: IntersectionState, side: Direction, box_h: float) -> None:
        ux, uy = self._dir_unit(side)
        if side == Direction.NORTH:
            start = (inst.x, 0.0)
        elif side == Direction.SOUTH:
            start = (inst.x, WORLD_SIZE)
        elif side == Direction.WEST:
            start = (0.0, inst.y)
        else:
            start = (WORLD_SIZE, inst.y)
        end = (inst.x + ux * box_h, inst.y + uy * box_h)
        dist = ((end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2) ** 0.5
        self._register_link(
            RoadLink(
                id=f"EXT_{side.value}_to_{inst.id}",
                from_node=f"EXT_{inst.id}_{side.value}",
                to_node=inst.id,
                direction_at_to=side,
                heading_vec=(-ux, -uy),
                start_pos=start,
                end_pos=end,
                length=dist,
                lanes=self.lanes_per_direction,
                is_entry=True,
            )
        )

    def _add_external_exit(self, inst: IntersectionState, side: Direction, box_h: float) -> None:
        ux, uy = self._dir_unit(side)
        start = (inst.x + ux * box_h, inst.y + uy * box_h)
        if side == Direction.NORTH:
            end = (inst.x, 0.0)
        elif side == Direction.SOUTH:
            end = (inst.x, WORLD_SIZE)
        elif side == Direction.WEST:
            end = (0.0, inst.y)
        else:
            end = (WORLD_SIZE, inst.y)
        dist = ((end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2) ** 0.5
        self._register_link(
            RoadLink(
                id=f"{inst.id}_to_EXT_{side.value}",
                from_node=inst.id,
                to_node=f"EXT_{inst.id}_{side.value}",
                direction_at_to=None,
                heading_vec=(ux, uy),
                start_pos=start,
                end_pos=end,
                length=dist,
                lanes=self.lanes_per_direction,
                is_exit=True,
            )
        )

    def next_link_for_turn(
        self, intersection_id: str, entry_dir: Direction, turn: TurnIntent
    ) -> Optional[RoadLink]:
        if turn == TurnIntent.STRAIGHT:
            exit_side = entry_dir.opposite()
        elif turn == TurnIntent.LEFT:
            exit_side = entry_dir.left_turn_exit()
        else:
            exit_side = entry_dir.right_turn_exit()
        return self.outgoing_by_node_dir.get((intersection_id, exit_side))

    def turn_between_links(self, in_link: RoadLink, out_link: RoadLink) -> TurnIntent:
        if in_link.to_node != out_link.from_node or in_link.direction_at_to is None:
            return TurnIntent.STRAIGHT
        entry_dir = in_link.direction_at_to
        for turn in (TurnIntent.STRAIGHT, TurnIntent.LEFT, TurnIntent.RIGHT):
            candidate = self.next_link_for_turn(in_link.to_node, entry_dir, turn)
            if candidate and candidate.id == out_link.id:
                return turn
        return TurnIntent.STRAIGHT

    def lane_world_point(
        self, link: RoadLink, lane_index: int, distance_along: float
    ) -> Tuple[float, float]:
        """Compute exact world (x, y) honoring RHT or LHT lane side and 1..3 lanes."""
        hx, hy = link.heading_vec
        # Right-hand normal (-hy, hx); Left-hand normal (hy, -hx)
        if self.traffic_side == TrafficSide.LHT:
            nx, ny = hy, -hx
        else:
            nx, ny = -hy, hx

        # Lane (lanes-1) is closest to median centerline (0.5 * LANE_WIDTH)
        # Lane 0 is outermost curb lane ((lanes - 0.5) * LANE_WIDTH)
        clamped_lane = max(0, min(link.lanes - 1, lane_index))
        lateral_offset = (link.lanes - clamped_lane - 0.5) * LANE_WIDTH
        base_x = link.start_pos[0] + hx * distance_along
        base_y = link.start_pos[1] + hy * distance_along
        return (base_x + nx * lateral_offset, base_y + ny * lateral_offset)

    def shortest_intersection_path(
        self, start_intersection: str, end_intersection: str
    ) -> List[str]:
        if start_intersection == end_intersection:
            return [start_intersection]
        if self.nx_graph is not None:
            try:
                return list(
                    nx.shortest_path(
                        self.nx_graph,
                        source=start_intersection,
                        target=end_intersection,
                        weight="weight",
                    )
                )
            except Exception:
                pass
        dist: Dict[str, float] = {start_intersection: 0.0}
        prev: Dict[str, Optional[str]] = {start_intersection: None}
        pq: List[Tuple[float, str]] = [(0.0, start_intersection)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == end_intersection:
                break
            if d > dist.get(u, float("inf")):
                continue
            for v, _lid, w in self.adjacency.get(u, []):
                nd = d + w
                if nd < dist.get(v, float("inf")):
                    dist[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        if end_intersection not in prev:
            return [start_intersection]
        path: List[str] = []
        cur: Optional[str] = end_intersection
        while cur is not None:
            path.append(cur)
            cur = prev[cur]
        path.reverse()
        return path
