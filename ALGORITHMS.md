# Mathematical Algorithms — NIRVĀHA

All signal optimization decisions, vehicle kinematics, stopping-distance warnings, and classical computer vision measurements are deterministic.

## 1. Signal Phase Utility (`optimizer.py`)

For each candidate vehicular phase $p \in \{\text{NS\_THROUGH}, \text{NS\_LEFT}, \text{EW\_THROUGH}, \text{EW\_LEFT}\}$:

$$U(p, t) = P(p, t) + \beta \cdot W_{\text{acc}}(p, t) + \kappa \cdot C_{\text{coord}}(p, t) + \eta \cdot V_{\text{v2i}}(p, t)$$

- **Max-Pressure Term $P(p, t)$:**
  $$P(p, t) = \sum_{(l_{\text{in}}, l_{\text{out}}) \in \mathcal{M}(p)} \left( Q_{\text{pcu}}(l_{\text{in}}, t) - 0.35 \cdot \gamma \cdot S_{\text{down}}(l_{\text{out}}, t) \right)$$
  with $\gamma = 0.65$ and spillback attenuation when downstream occupancy $S_{\text{down}} > 0.85$.
- **Passenger Car Unit (PCU) Weights:** Motorcycle `0.5`, Cyclist `0.55`, Car/EV/AV `1.0`, SUV `1.1`, Police `1.4`, Ambulance `1.5`, Fire Engine `1.8`, City Bus/School Bus `2.2`, Truck `2.5`.
- **Weighted Fair Waiting-Time Accumulation $W_{\text{acc}}(p, t)$:**
  $$W_{\text{acc}}(p, t) = \sum_{v \in Q(p)} w_{\text{class}}(v) \cdot \left(1 + \frac{\tau_{\text{wait}}(v)}{25.0}\right) \cdot \frac{\tau_{\text{wait}}(v)}{5.0}, \quad \beta = 0.35$$
- **Upstream Green-Wave Coordination $C_{\text{coord}}(p, t)$:**
  Schedules deterministic arrival windows at $t_{\text{arr}} = t + L_{\text{link}} / (13.2 \cdot \alpha_{\text{weather}})$ with bonus $\kappa = 1.8$.
- **V2I Predictive Platoon Horizon $V_{\text{v2i}}(p, t)$ (`NIRVAHA_V2I_PREDICTIVE` only):**
  Connected `ELECTRIC_VEHICLE`, `AUTONOMOUS_VEHICLE`, and emergency units within a `12.0s` arrival horizon add bounded platoon-continuity weight ($\eta = 1.15$) without ever violating minimum green, yellow, all-red, or conflict-matrix invariants.

## 2. Weather-Adjusted IDM Kinematics & Stopping Physics (`simulation.py`, `models.py`)

$$a(t) = a_{\max} \left[ 1 - \left(\frac{v}{v_0 \cdot \alpha_{\text{weather}}}\right)^4 - \left(\frac{s^*(v, \Delta v)}{s}\right)^2 \right], \quad s^* = s_0 + v T_{\text{eff}} + \frac{v \Delta v}{2\sqrt{a_{\max} b_{\text{eff}}}}$$

where weather condition modulates surface friction factor $\mu_{\text{rel}}$ (`CLEAR`: `1.0`, `HEAVY_RAIN`: `0.68`, `DENSE_FOG`: `0.85`, `FLOODED_ROAD`: `0.48`), target speed factor (`1.0`, `0.82`, `0.68`, `0.55`), effective braking deceleration $b_{\text{eff}} = b \cdot \mu_{\text{rel}}$, and time headway $T_{\text{eff}} = T / \sqrt{\mu_{\text{rel}}}$.

The interactive Awareness Lab stopping-distance equation uses:

$$d_{\text{stop}}(v, t_r, \mu) = v \cdot t_r + \frac{v^2}{2 \mu g}$$

with $g = 9.81\text{ m/s}^2$.

## 3. Time-to-Collision (TTC) Risk Indicator (`safety.py`)

$$\text{TTC} = \frac{s_{\text{lead}} - L_{\text{lead}} - s_{\text{follow}}}{v_{\text{follow}} - v_{\text{lead}}} \quad (\text{for } v_{\text{follow}} > v_{\text{lead}})$$

Triggers `SIMULATED_RISK_INDICATOR` warnings at $\text{TTC} < 2.2\text{s}$ and critical alerts at $\text{TTC} < 1.3\text{s}$, explicitly distinguished from `VERIFIED_INCIDENT` events.

## 4. Modular Perception & Classical CV (`perception.py`, `vision.py`)

- **Classical CV Baseline (`classical_cv`):** $L_1$ background subtraction ($|I_t - B|_1 > 45$), $3\times 3$ dilation, 4-connected BFS contours ($A \ge 10\text{ px}^2$), centroid optical flow ($d_{\max} = 18\text{ px}$), and N/E/S/W ROI counting.
- **External REST Adapters (`local_yolo_rest`, `cloud_vision_rest`):** Configured endpoints accept redacted synthetic frames; timeouts, HTTP errors, or missing endpoints fall back deterministically to `classical_cv` (`fallback_used: true`).
- **Privacy Policy:** `plate_redaction_enforced: true`, SHA-256 track pseudonymization (`TRK_...`), `retention_hours: 24`.
