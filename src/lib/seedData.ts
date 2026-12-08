import type { SourceType } from './db';

export interface SeedDocumentInput {
  id: string;
  title: string;
  sourceType: SourceType;
  url?: string;
  author: string;
  tags: string[];
  pageCount?: number;
  videoDuration?: string;
  createdAtOffsetDays: number;
  content: string;
}

export const SAMPLE_DOCUMENTS: SeedDocumentInput[] = [
  {
    id: 'seed-cold-climate-hvac',
    title: 'Sub-Zero Performance of Vapor-Injection Air-Source Thermal Systems',
    sourceType: 'article',
    url: 'https://buildingscience.org/notes/cold-climate-vapor-injection-thermal',
    author: 'Building Thermal Lab',
    tags: ['hvac', 'energy', 'home'],
    createdAtOffsetDays: 4,
    content: `Modern cold-climate air-source heat pumps rely on enhanced vapor injection (EVI) scroll compressors and variable-speed inverters to maintain high heating output even when outdoor air drops to -15°C (5°F). Older fixed-speed units saw their Coefficient of Performance (COP) collapse near freezing, forcing expensive electric resistance strips to take over during deep winter cold snaps.

Field measurements across 42 homes in Maine and Minnesota show seasonal COP values averaging 2.4 to 2.9 across January and February when systems are properly sized to Manual J heating loads rather than oversized for summer cooling. Oversized compressors short-cycle during shoulder seasons and waste energy on frequent defrost runs.

A critical detail for winter efficiency is managing defrost cycles and condensate drainage. Mounting the outdoor condenser at least 18 inches above expected snow depth prevents ice bridging across the bottom coil pan. Pairing inverter operation with a steady indoor thermostat setpoint—rather than deep nighttime setbacks—allows the compressor to cruise at low RPM where heat-exchanger efficiency peaks and defrost penalties drop by nearly 30 percent.`,
  },
  {
    id: 'seed-lfp-home-storage',
    title: 'Why Lithium Iron Phosphate (LFP) Dominates Residential Backup Storage',
    sourceType: 'article',
    url: 'https://energystoragejournal.example/lfp-residential-longevity',
    author: 'Elena Lindqvist',
    tags: ['batteries', 'solar', 'hardware'],
    createdAtOffsetDays: 9,
    content: `Unlike nickel-manganese-cobalt (NMC) cells favored in long-range electric vehicles, lithium iron phosphate (LiFePO4 or LFP) chemistry sacrifices a modest amount of gravimetric energy density in exchange for remarkable thermal stability and cycle longevity. For stationary home battery walls bolted to a garage stud, weight matters far less than surviving 6,000 daily solar charge-discharge cycles without thermal runaway risk.

In daily time-of-use utility arbitrage, cycling an LFP bank from 15% to 95% state of charge retains over 80% nameplate capacity after ten to fifteen years. Because LFP has a very flat voltage discharge curve between 20% and 80% capacity, battery management systems (BMS) rely on periodic 100% top-balancing calibrations to keep state-of-charge estimates accurate.

Cold garage installations still require attention: charging LFP cells below 0°C causes metallic lithium plating on the graphite anode, permanently degrading capacity. Quality home inverters integrate low-wattage internal heating pads that warm cells to 5°C before permitting solar charging on frosty mornings.`,
  },
  {
    id: 'seed-bosch-induction-manual',
    title: '800 Series 36-Inch Induction Cooktop — Installation & Fault Manual',
    sourceType: 'pdf',
    author: 'Technical Service Documentation',
    tags: ['manual', 'kitchen', 'induction'],
    pageCount: 28,
    createdAtOffsetDays: 14,
    content: `Section 4.2 Electrical Requirements and Ventilation Clearance: The 36-inch induction cooktop requires a dedicated 240V / 50A dual-pole circuit breaker with 6 AWG copper conductors. Maintain a minimum 1.5-inch air intake gap beneath the chassis drawer so the dual internal cooling fans can exhaust heat away from the insulated-gate bipolar transistors (IGBTs). Blocking underside airflow triggers Error Code E2 (thermal limiter shutdown).

Section 7.1 Cookware Compatibility & Buzzing Diagnostics: Induction coils transfer energy via oscillating magnetic fields directly into ferromagnetic cookware bottoms. Test any skillet with a refrigerator magnet—if it clings firmly across the entire flat base, energy transfer is optimal. Multi-ply stainless steel pans with loose rivets or thin aluminum cores can produce a mild high-frequency hum at PowerBoost (Level P); reducing power to Level 8 eliminates audible vibration without affecting sear speed.

Section 9.3 FlexInduction Bridge & AutoChef Calibration: Press the Bridge symbol to merge the left front and rear zones into a single 15-inch griddle zone. Clean the ceramic glass surface only after the residual heat indicator ("h") extinguishes, using a non-abrasive cream cleanser and a 30-degree razor scraper for burnt sugar spills.`,
  },
  {
    id: 'seed-acoustic-room-treatment',
    title: 'Fixing Muddy Bass in Small Rooms: Corner Traps vs. Thin Foam Panels',
    sourceType: 'youtube',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    author: 'Acoustics Insider',
    tags: ['audio', 'acoustics', 'studio'],
    videoDuration: '24:18',
    createdAtOffsetDays: 19,
    content: `Transcript Highlights & Notes: Thin 1-inch adhesive foam squares only absorb high frequencies above 2,500 Hz, leaving midrange comb filtering and low-end room modes completely untouched. The result is a lifeless, dull room that still booms uncontrollably at 65 Hz and 120 Hz.

Porous velocity absorbers work best where air particle velocity is highest—at a quarter wavelength from the wall boundary. For meaningful broadband absorption down to 100 Hz, build 4-inch-thick wooden frames packed with rigid mineral wool (such as Rockwool Safe'n'Sound or Owens Corning 703) and mount them with a 2-inch air gap off the wall.

Start with floor-to-ceiling superchunk bass traps straddling the front room corners, then treat the left, right, and ceiling first-reflection points using the mirror trick from your listening chair. Measure before and after with Room EQ Wizard (REW) and a calibrated USB microphone to verify waterfall decay times (RT60) drop evenly under 300 milliseconds across the spectrum.`,
  },
  {
    id: 'seed-local-first-crdts',
    title: 'Local-First Software: You Own Your Data, in Spite of the Cloud',
    sourceType: 'article',
    url: 'https://www.inkandswitch.com/local-first/',
    author: 'Ink & Switch Research',
    tags: ['software', 'offline', 'architecture'],
    createdAtOffsetDays: 25,
    content: `Cloud applications made multi-device collaboration effortless, yet they quietly stripped away digital ownership: your notes, bookmarks, and reading archives vanish the moment a startup shuts down or you cancel a monthly subscription. Worse, every interaction suffers network latency and breaks on an airplane or train.

Local-first software flips the primary source of truth back to the user's device—typically inside IndexedDB, OPFS, or embedded SQLite—while treating the network purely as an optional transport layer. Reads and writes happen at zero-millisecond local speed, and files remain readable decades from now without permission from any remote server.

When multi-device sync is needed, Conflict-free Replicated Data Types (CRDTs) allow independent edits made offline on a laptop and phone to merge deterministically without data loss or manual conflict dialogs. Combining local IndexedDB storage with WebAssembly AI models brings semantic search directly to the browser with zero API fees and complete privacy.`,
  },
  {
    id: 'seed-sourdough-fermentation',
    title: 'Bulk Fermentation Temperatures & Lactic vs. Acetic Acid Balance',
    sourceType: 'note',
    author: 'Personal Kitchen Notebook',
    tags: ['baking', 'fermentation', 'cooking'],
    createdAtOffsetDays: 31,
    content: `Wild sourdough cultures host both wild yeasts and lactic acid bacteria (LAB). Temperature shifts dramatically alter the flavor profile of the final loaf: warmer bulk fermentation (26°C–28°C) accelerates homofermentative lactic acid production, yielding creamy, yogurt-like sweetness and faster gluten relaxation.

Cooler, extended cold retarding in the refrigerator at 4°C for 14 to 18 hours slows yeast gas production while letting heterofermentative bacteria accumulate sharper acetic acid (vinegar notes) and complex enzymatic sugars that blister and caramelize deeply in a 250°C Dutch oven.

Key rule learned from baking 78% hydration country loaves: judge bulk fermentation end by aliquot jar rise (50%–65% volume increase depending on dough temperature) and domed edges rather than the wall clock. Over-fermenting warm dough degrades the gluten network faster than expected during summer months.`,
  },
];
