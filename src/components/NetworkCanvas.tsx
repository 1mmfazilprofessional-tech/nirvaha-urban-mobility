import React, { useEffect, useRef } from 'react';
import { Box } from 'lucide-react';
import type { SimulationSnapshot } from '../types';

interface NetworkCanvasProps {
  snapshot: SimulationSnapshot;
  selectedIntersectionId: string;
  onSelectIntersection: (id: string) => void;
  showHeatmap: boolean;
  onSwitchTo3D?: () => void;
}

const WORLD_SIZE = 700;

function signalHex(color: 'RED' | 'YELLOW' | 'GREEN'): string {
  if (color === 'GREEN') return '#22C55E';
  if (color === 'YELLOW') return '#F59E0B';
  return '#EF4444';
}

function heatColor(density: number): string {
  if (density < 0.25) return 'rgba(56, 189, 248, 0.22)';
  if (density < 0.55) return 'rgba(245, 158, 11, 0.45)';
  return 'rgba(239, 68, 68, 0.65)';
}

export const NetworkCanvas: React.FC<NetworkCanvasProps> = ({
  snapshot,
  selectedIntersectionId,
  onSelectIntersection,
  showHeatmap,
  onSwitchTo3D,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.max(320, Math.min(rect.width, rect.height));
    if (canvas.width !== Math.round(cssSize * dpr) || canvas.height !== Math.round(cssSize * dpr)) {
      canvas.width = Math.round(cssSize * dpr);
      canvas.height = Math.round(cssSize * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const scale = cssSize / WORLD_SIZE;
    const lanes = snapshot.geography.lanes_per_direction;
    const isLHT = snapshot.geography.traffic_side === 'LHT';
    const roadHalfWidth = lanes * 3.6 + 1.4;
    const boxHalf = snapshot.intersections[0]?.box_half_size ?? 18;

    // 1. Urban City Block Backdrop
    ctx.fillStyle = '#0D131F';
    ctx.fillRect(0, 0, cssSize, cssSize);

    // Subtle 50m survey grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    for (let m = 50; m < WORLD_SIZE; m += 50) {
      const p = m * scale;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, cssSize);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(cssSize, p);
      ctx.stroke();
    }

    // 2. Dynamic Road Corridors from intersection coordinates
    const uniqueXs = Array.from(new Set(snapshot.intersections.map((i) => i.x)));
    const uniqueYs = Array.from(new Set(snapshot.intersections.map((i) => i.y)));
    const roadFullW = roadHalfWidth * 2 * scale;

    ctx.fillStyle = '#1B2434';
    for (const ry of uniqueYs) {
      ctx.fillRect(0, (ry - roadHalfWidth) * scale, cssSize, roadFullW);
    }
    for (const rx of uniqueXs) {
      ctx.fillRect((rx - roadHalfWidth) * scale, 0, roadFullW, cssSize);
    }

    // Sidewalk curb borders
    ctx.strokeStyle = '#2B3648';
    ctx.lineWidth = 1.2;
    for (const ry of uniqueYs) {
      ctx.strokeRect(0, (ry - roadHalfWidth) * scale, cssSize, roadFullW);
    }
    for (const rx of uniqueXs) {
      ctx.strokeRect((rx - roadHalfWidth) * scale, 0, roadFullW, cssSize);
    }

    // 3. Center Median & Lane Dividers
    for (const ry of uniqueYs) {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(0, ry * scale);
      ctx.lineTo(cssSize, ry * scale);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6 * scale, 6 * scale]);
      for (let l = 1; l < lanes; l++) {
        for (const sgn of [-1, 1]) {
          const offset = sgn * l * 3.6;
          ctx.beginPath();
          ctx.moveTo(0, (ry + offset) * scale);
          ctx.lineTo(cssSize, (ry + offset) * scale);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    for (const rx of uniqueXs) {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(rx * scale, 0);
      ctx.lineTo(rx * scale, cssSize);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6 * scale, 6 * scale]);
      for (let l = 1; l < lanes; l++) {
        for (const sgn of [-1, 1]) {
          const offset = sgn * l * 3.6;
          ctx.beginPath();
          ctx.moveTo((rx + offset) * scale, 0);
          ctx.lineTo((rx + offset) * scale, cssSize);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    // 4. Congestion Heatmap Overlay
    if (showHeatmap) {
      const corridorSet = new Set(snapshot.emergency_corridor.links);
      for (const link of snapshot.links) {
        const [x1, y1] = link.start_pos;
        const [x2, y2] = link.end_pos;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const nx = isLHT ? uy : -uy;
        const ny = isLHT ? -ux : ux;
        const midOff = lanes * 3.6 * 0.5;
        ctx.strokeStyle = corridorSet.has(link.id) ? 'rgba(56, 189, 248, 0.35)' : heatColor(link.density);
        ctx.lineWidth = Math.max(4, lanes * 3.1) * scale;
        ctx.beginPath();
        ctx.moveTo((x1 + nx * midOff) * scale, (y1 + ny * midOff) * scale);
        ctx.lineTo((x2 + nx * midOff) * scale, (y2 + ny * midOff) * scale);
        ctx.stroke();
      }
    }

    // 5. Emergency Corridor Highlight
    if (snapshot.emergency_corridor.active && snapshot.emergency_corridor.links.length > 0) {
      const corridorLinks = new Set(snapshot.emergency_corridor.links);
      for (const link of snapshot.links) {
        if (!corridorLinks.has(link.id)) continue;
        const [x1, y1] = link.start_pos;
        const [x2, y2] = link.end_pos;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const nx = isLHT ? uy : -uy;
        const ny = isLHT ? -ux : ux;
        const midOff = lanes * 3.6 * 0.5;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
        ctx.lineWidth = 2.4 * scale;
        ctx.setLineDash([8 * scale, 5 * scale]);
        ctx.beginPath();
        ctx.moveTo((x1 + nx * midOff) * scale, (y1 + ny * midOff) * scale);
        ctx.lineTo((x2 + nx * midOff) * scale, (y2 + ny * midOff) * scale);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 6. Active Incident Markers
    for (const link of snapshot.links) {
      if (!link.incident_active) continue;
      const [x1, y1] = link.start_pos;
      const [x2, y2] = link.end_pos;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = isLHT ? uy : -uy;
      const ny = isLHT ? -ux : ux;
      const laneIdx = link.incident_lane ?? 0;
      const lat = (link.lanes - laneIdx - 0.5) * 3.6;
      const ix = (x1 + ux * link.incident_pos + nx * lat) * scale;
      const iy = (y1 + uy * link.incident_pos + ny * lat) * scale;

      ctx.fillStyle = '#DC2626';
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ix, iy, 5.5 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FCA5A5';
      ctx.font = `600 ${Math.max(9, Math.round(9 * scale))}px "JetBrains Mono", monospace`;
      ctx.fillText(link.incident_kind || 'BLOCK', ix + 8 * scale, iy + 3 * scale);
    }

    // 7. Intersections, Crosswalks & Traffic Signals
    const sideSign = isLHT ? -1 : 1;
    for (const inst of snapshot.intersections) {
      const ix = inst.x * scale;
      const iy = inst.y * scale;
      const bh = inst.box_half_size || boxHalf;
      const boxS = bh * 2 * scale;
      const isSelected = inst.id === selectedIntersectionId;

      ctx.fillStyle = '#202B3D';
      ctx.fillRect(ix - bh * scale, iy - bh * scale, boxS, boxS);

      if (inst.emergency_preempt || isSelected || inst.signal_fault_flash) {
        ctx.strokeStyle = inst.emergency_preempt
          ? '#EF4444'
          : inst.signal_fault_flash
            ? '#F59E0B'
            : '#38BDF8';
        ctx.lineWidth = inst.emergency_preempt ? 2.2 : 1.6;
        ctx.strokeRect(
          ix - (bh + 2.5) * scale,
          iy - (bh + 2.5) * scale,
          (bh * 2 + 5) * scale,
          (bh * 2 + 5) * scale
        );
      }

      const drawCrosswalk = (side: 'N' | 'E' | 'S' | 'W', active: boolean) => {
        ctx.fillStyle = active ? 'rgba(56, 189, 248, 0.85)' : 'rgba(203, 213, 225, 0.28)';
        for (let i = -2; i <= 2; i++) {
          const offset = i * 3.1 * scale;
          if (side === 'N') {
            ctx.fillRect(ix + offset - 1 * scale, iy - (bh + 3.5) * scale, 2 * scale, 3 * scale);
          } else if (side === 'S') {
            ctx.fillRect(ix + offset - 1 * scale, iy + (bh + 0.5) * scale, 2 * scale, 3 * scale);
          } else if (side === 'W') {
            ctx.fillRect(ix - (bh + 3.5) * scale, iy + offset - 1 * scale, 3 * scale, 2 * scale);
          } else {
            ctx.fillRect(ix + (bh + 0.5) * scale, iy + offset - 1 * scale, 3 * scale, 2 * scale);
          }
        }
      };

      drawCrosswalk('N', inst.signals.N.ped_walk);
      drawCrosswalk('S', inst.signals.S.ped_walk);
      drawCrosswalk('E', inst.signals.E.ped_walk);
      drawCrosswalk('W', inst.signals.W.ped_walk);

      const drawSignalHead = (
        sx: number,
        sy: number,
        thruColor: 'RED' | 'YELLOW' | 'GREEN',
        leftColor: 'RED' | 'YELLOW' | 'GREEN'
      ) => {
        ctx.fillStyle = '#0B0F17';
        ctx.strokeStyle = inst.signal_fault_flash ? '#F59E0B' : '#334155';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(sx - 6 * scale, sy - 3.5 * scale, 12 * scale, 7 * scale, 2 * scale);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = inst.signal_fault_flash ? '#F59E0B' : signalHex(thruColor);
        ctx.beginPath();
        ctx.arc(sx - 2.4 * scale, sy, 2.2 * scale, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = inst.signal_fault_flash ? '#F59E0B' : signalHex(leftColor);
        ctx.beginPath();
        ctx.arc(sx + 2.4 * scale, sy, 2.0 * scale, 0, Math.PI * 2);
        ctx.fill();
      };

      const sigOff = roadHalfWidth + 3.5;
      const stopDist = bh + 5;
      drawSignalHead((inst.x - sideSign * sigOff) * scale, (inst.y - stopDist) * scale, inst.signals.N.through, inst.signals.N.left);
      drawSignalHead((inst.x + sideSign * sigOff) * scale, (inst.y + stopDist) * scale, inst.signals.S.through, inst.signals.S.left);
      drawSignalHead((inst.x - stopDist) * scale, (inst.y + sideSign * sigOff) * scale, inst.signals.W.through, inst.signals.W.left);
      drawSignalHead((inst.x + stopDist) * scale, (inst.y - sideSign * sigOff) * scale, inst.signals.E.through, inst.signals.E.left);

      ctx.fillStyle = '#E2E8F0';
      ctx.font = `600 ${Math.max(10, Math.round(11 * scale))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(inst.id, ix, iy - 3.5 * scale);

      ctx.fillStyle = inst.signal_fault_flash
        ? '#F59E0B'
        : inst.in_all_red
          ? '#EF4444'
          : inst.in_yellow
            ? '#F59E0B'
            : '#94A3B8';
      ctx.font = `500 ${Math.max(8, Math.round(8.5 * scale))}px "JetBrains Mono", monospace`;
      const phaseCode = inst.signal_fault_flash
        ? 'FAULT'
        : inst.in_all_red
          ? 'ALL-RED'
          : inst.in_yellow
            ? 'YELLOW'
            : inst.active_phase === 'PEDESTRIAN_ALL'
              ? 'PED'
              : inst.active_phase.replace('_THROUGH', '').replace('_LEFT', '-L');
      ctx.fillText(`${phaseCode} ${inst.phase_elapsed.toFixed(0)}s`, ix, iy + 5.5 * scale);
    }

    // 8. Multi-Class Vehicles
    for (const v of snapshot.vehicles) {
      const vx = v.x * scale;
      const vy = v.y * scale;
      const lenPx = Math.max(4, v.length * scale);
      const widPx = Math.max(2.4, v.width * scale);

      ctx.save();
      ctx.translate(vx, vy);
      ctx.rotate(v.heading);

      if (v.v_class === 'AMBULANCE' || v.v_class === 'FIRE_ENGINE' || v.v_class === 'POLICE' || v.v_class === 'EMERGENCY') {
        ctx.fillStyle = v.v_class === 'POLICE' ? '#0F172A' : v.v_class === 'FIRE_ENGINE' ? '#DC2626' : '#F8FAFC';
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 1.4;
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
        ctx.strokeRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(-1.0 * scale, -widPx * 0.4, 2.0 * scale, widPx * 0.8);
      } else if (v.v_class === 'SCHOOL_BUS') {
        ctx.fillStyle = '#EAB308';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      } else if (v.v_class === 'CITY_BUS' || v.v_class === 'BUS') {
        ctx.fillStyle = '#0284C7';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      } else if (v.v_class === 'TRUCK') {
        ctx.fillStyle = '#64748B';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(lenPx * 0.15, -widPx * 0.45, lenPx * 0.35, widPx * 0.9);
      } else if (v.v_class === 'AUTONOMOUS_VEHICLE') {
        ctx.fillStyle = '#22D3EE';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      } else if (v.v_class === 'ELECTRIC_VEHICLE') {
        ctx.fillStyle = '#34D399';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      } else if (v.v_class === 'MOTORCYCLE' || v.v_class === 'CYCLIST') {
        ctx.fillStyle = v.v_class === 'CYCLIST' ? '#10B981' : '#38BDF8';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      } else {
        ctx.fillStyle = v.stopped ? '#94A3B8' : '#E2E8F0';
        ctx.fillRect(-lenPx * 0.5, -widPx * 0.5, lenPx, widPx);
      }
      ctx.restore();
    }

    ctx.restore();
  }, [snapshot, selectedIntersectionId, showHeatmap]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.max(320, Math.min(rect.width, rect.height));
    const scale = cssSize / WORLD_SIZE;
    const mx = (e.clientX - rect.left) / scale;
    const my = (e.clientY - rect.top) / scale;

    let closestId = selectedIntersectionId;
    let bestDist = 45;
    for (const inst of snapshot.intersections) {
      const d = Math.hypot(mx - inst.x, my - inst.y);
      if (d < bestDist) {
        bestDist = d;
        closestId = inst.id;
      }
    }
    if (closestId !== selectedIntersectionId) {
      onSelectIntersection(closestId);
    }
  };

  return (
    <div className="relative flex flex-col items-center justify-center w-full bg-[#0D131F] border border-slate-800/90 rounded-lg p-3">
      <div className="w-full flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400 pb-2.5 mb-2.5 border-b border-slate-800/70">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-200">{snapshot.geography.region_name} (2D Engineering Plan)</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{snapshot.geography.traffic_side} · {snapshot.geography.lanes_per_direction}L</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
            White: Car · Emerald: EV · Cyan: AV · Gold: School Bus · Blue: Transit · Red: EMS
          </span>
          {onSwitchTo3D && (
            <button
              onClick={onSwitchTo3D}
              className="px-2.5 py-1 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Box className="w-3.5 h-3.5" />
              3D Spatial
            </button>
          )}
        </div>
      </div>

      <div className="w-full flex justify-center">
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          className="w-full max-w-[540px] aspect-square cursor-pointer rounded"
          aria-label="2D multi-intersection engineering plan"
        />
      </div>
    </div>
  );
};
