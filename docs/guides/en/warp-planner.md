# Warp Planner

## Settings

### Jades / Passes

Enter your current jade and pass counts. 160 jades = 1 warp. Passes convert 1:1.

### Banner

- New: Planning for a banner where you have no existing copies.
- Rerun: Planning for a character you already have copies of. Lets you set your current Eidolon / Superimposition levels as a starting point.

### Strategy

Choose which goal to target first. After the primary goal, the assumed order is E0 -> S1 -> E6 -> S5.

```
E0 first:  E0 -> S1 -> E6 -> S5
E1 first:  E1 -> S1 -> E6 -> S5
E2 first:  E2 -> S1 -> E6 -> S5
E3 first:  E3 -> S1 -> E6 -> S5
E4 first:  E4 -> S1 -> E6 -> S5
E5 first:  E5 -> S1 -> E6 -> S5
E6 first:  E6 -> S1 -> S5
S1 first:  S1 -> E6 -> S5
```

### Starlight

4★ pulls earn starlight, which converts back into passes (20 starlight = 1 pass). Refunds will compound.

Assumptions:

- 4★ pity always hits at 10 pulls (worst-case timing)
- Owned 4★ characters are maxed (E6). Character dupes refund 20 starlight, Light Cones refund 8.
- 5★ contribution ignored

The estimated refunds reflect the character / Light Cone split on 4★ pulls:

- **4% — Unlucky.** Every 4★ is a Light Cone.
- **7.5% — Average (default).** 50/50 split between characters and Light Cones.
- **11% — Lucky.** Every 4★ is a character.

The actual refund rate varies by account based on collection and actual pulls.

### Additional resources

Add estimated warp income from upcoming patch phases. Options cover F2P, Express Pass, and Battle Pass variants, split by patch version and half-patch.

- F2P: Regular login income and events
- Express: Monthly express pass + events
- BP & Express: Battle pass + Monthly express pass + events

Source: Nivskisl on Telegram

### Character / Light Cone

- Pity counter: The number of pulls since your last 5★ on that banner
- Current: Your existing eidolon or superimposition level (rerun only)
- Guaranteed: Whether the next successful warp is guaranteed to be rate-up

## Results

### Success chance

The probability of reaching that milestone given your available warps.

### Average

The expected number of warps needed to reach that milestone.

## Advanced Mode

Advanced Mode plans several banner steps in order using Monte Carlo simulation. Simple and Multi Target compute exact probabilities for single goals; Advanced Mode instead simulates the whole plan — including lost 50/50s — and reports how often the plan succeeds.

### Steps

The plan is a flat, ordered list of steps. Drag a step's handle to reorder it.

- **Pull step** — target a character **or** a light cone. Use the row's Character / Light Cone
  toggle to switch (switching clears the chosen target).
  - *Max pulls* (optional): stop trying after this many pulls. Leave empty for no limit.
  - *Required*: ✓ keeps trying through lost 50/50s until the target is obtained. ✗ (optional) gives up after one loss — warps already spent still count.
- **Income step** — adds warps partway through the plan (e.g. income from a future patch). The label is free text; the warp amount is added to your remaining balance when the step is reached.

### Simulation rules

- Your pity counter and guarantee carry across steps, and reset / get gained after each 5★ as on the real banner.
- Character and light cone banners are **independent**: each tracks its own pity counter and guarantee (from the settings panel), and pulling one never affects the other.
- Rate-up chance is 56.25% on the character banner and 78.125% on the light cone banner — the real rates, not a flat 50%.
- Optional steps are skipped entirely when you already hold a guarantee on that banner (the guarantee is kept for later steps).
- Running out of warps or hitting a step's max pulls fails that step; the plan continues with the remaining steps (pity is kept).
- Pull steps without a chosen target are skipped.

### Runs & distribution

- *Runs*: how many plans are simulated (default 100,000, max 1,000,000). More runs give smoother results.
- *Distribution*: the 5★ pull distributions used.
  - **Empirical** (default): real player pull data (characters and light cones separately).
  - **Calculated**: theoretical distributions from the pity formula (character: 0.6% base, soft pity from 73, hard pity at 90; light cone: hard pity at 80).

Results are deterministic: the same plan and settings always produce the same numbers.

### Advanced results

- One row per pull step: the chance of obtaining that target (character or light cone) within the step's rules, and the average warps spent on runs where it was obtained.
- **All steps obtained**: the chance of obtaining every pull step, and the average total warps spent.
- **Required steps only**: the chance of obtaining every *required* pull step (optional steps may be skipped or abandoned), and the average total warps spent.

## Calculations

Simple and Multi Target results are computed using exact probability math, not simulations. Pull probabilities are derived directly from the pity formula and summed across all milestones to produce fully accurate results. Advanced Mode is the exception: it runs seeded Monte Carlo simulations (see above) because it must model lost 50/50s across multiple steps.

- Base character pull rate: 0.6%
- Base light cone pull rate: 0.8%
- Character rate-up chance: 50% + (1/8 * 50%) = 56.25%
- Light Cone rate-up chance: 75% + (1/8 * 25%) = 78.125%

[More info on the rate-up system](https://www.reddit.com/r/HonkaiStarRail/comments/1cib3kb/the_pity_system_of_honkai_star_rail_is_actually/)

## FAQ

- Q: Why are my numbers different from other warp calculators?
- A: Most tools run Monte Carlo simulations and use 50/50 and 75/25 rate-up odds. This calculator uses exact probability math and the correct rates of 56.25% and 78.125%. Advanced Mode does use simulations, but with the same correct rates. [More info](https://www.reddit.com/r/HonkaiStarRail/comments/1cib3kb/the_pity_system_of_honkai_star_rail_is_actually/)
