// Deterministic offline "Demo writer". It is NOT an AI model.
// It exists so every screen and the complete pipeline can be exercised without API keys.
// Output is intentionally shorter than a live model: about 800–1,000 words per chapter.

import type {
  BlueprintPayload,
  ChapterBeatSheet,
  ChapterContext,
  Character,
  CharacterRole,
  DemoInlineAction,
  LoreCategory,
  MemoryExtraction,
  PlotThread,
  SceneBeat,
  CharacterUpdate,
  NewLore,
} from '@/lib/types';
import { capitalizeFirst, lowerFirst, titleCase, clampWords, wordCount } from './demo-utils';

// ---------------------------------------------------------------------------
// Genre kits
// ---------------------------------------------------------------------------

interface GenreKit {
  locNames: [string, string, string];
  locDescs: [string, string, string];
  sights: string[];
  sounds: string[];
  smells: string[];
  objects: string[];
  nouns: string[];
  adjs: string[];
  factions: string;
  system: string;
  rules: string;
  themes: string;
  deadline: string;
}

const KITS: Record<string, GenreKit> = {
  fantasy: {
    locNames: ['Lanternfall', 'The Glass Archive', 'The Hollow Court'],
    locDescs: [
      'a river city of crooked bridges and guild bells, where every streetlamp is lit under contract',
      'a vault of stacked glass tablets beneath the old library, guarded by keepers who answer only to the past',
      'a ruined hilltop court where the old council once settled disputes with oaths and iron',
    ],
    sights: [
      'lantern light pooling on wet cobbles',
      'banners snapping above the guild roofs',
      'mist curling through the market arcades',
      'candle flames bending in a draft from the crypt',
    ],
    sounds: [
      'a bell tolling behind the roofs',
      'a cart rattling over worn stone',
      'a distant horn answering another',
      'water ticking through a broken gutter',
    ],
    smells: ['woodsmoke and wet stone', 'tallow and old parchment', 'rain on hot iron', 'spice and river mud'],
    objects: ['brass token', 'sealed ledger', 'iron key', 'silver compass', 'black candle', 'coded letter', 'broken signet', 'glass vial', 'map fragment', 'bone whistle'],
    nouns: ['Archive', 'Covenant', 'Lantern', 'Reckoning', 'Threshold', 'Oath', 'Ember', 'Tide', 'Crown', 'Passage', 'Vigil', 'Debt'],
    adjs: ['Hidden', 'Broken', 'Borrowed', 'Last', 'Quiet', 'Crooked', 'Gilded', 'Unwritten', 'Cold', 'Burning'],
    factions: 'The Lampswrights’ Guild controls light and trade, the Archive Keepers guard the written past, and the Hollow Court’s exiled heirs trade in old claims and older grudges.',
    system: 'A magic of bounded pacts: every spell is written as a contract, sealed in glass, and paid for with a memory or a measurable hour of the caster’s life. No pact can be broken silently.',
    rules: 'No one can read a sealed tablet without first giving up something they remember. Iron breaks glass-magic. Oaths spoken aloud bind only while a witness lives.',
    themes: 'Truth versus stability; the cost of inherited power; trust as a discipline rather than a feeling.',
    deadline: 'the winter assizes close the record for good',
  },
  'sci-fi': {
    locNames: ['Helix Station', 'The Undercroft Market', 'The Signal Garden'],
    locDescs: [
      'a ring-shaped habitat where air, water, and silence are all rationed by the same authority',
      'a crowded bazaar in the station’s oldest spoke, where unlicensed tech changes hands under flickering signs',
      'a sealed arboretum of antenna-trees that listen to the stars and remember every signal they hear',
    ],
    sights: [
      'coolant mist curling from the floor vents',
      'signal lights blinking along the transit spine',
      'a cracked observation pane holding back the dark',
      'drone shadows sliding across the corridor wall',
    ],
    sounds: [
      'a low hum vibrating through the deck plates',
      'an alert chime repeating three decks away',
      'boots ringing on the metal walkway',
      'the soft click of a relay switching over',
    ],
    smells: ['ozone and hot circuitry', 'recycled air and citrus cleaner', 'oil and cold coffee', 'hydroponic green and rust'],
    objects: ['data shard', 'access key', 'black box', 'memory wafer', 'signal map', 'sealed drive', 'calibration chip', 'optic lens', 'pulse beacon', 'cipher slate'],
    nouns: ['Protocol', 'Signal', 'Orbit', 'Cascade', 'Archive', 'Relay', 'Horizon', 'Corridor', 'Vector', 'Lattice', 'Beacon', 'Fault'],
    adjs: ['Silent', 'Broken', 'Last', 'Unlogged', 'Cold', 'Borrowed', 'Ghost', 'Locked', 'Distant', 'Bright'],
    factions: 'Helix Authority owns the air and the official record; the Undercroft brokers keep the station running off-ledger; the Signal Garden’s listeners answer to no one but the static.',
    system: 'A neural lattice called the Weft links every station system, but access is physical: a person must touch a terminal and spend a calibrated pulse of their own attention. Deep sync is possible, never free.',
    rules: 'No system can be edited without leaving an audit ghost. Vacuum kills within ninety seconds. The Weft cannot tell a lie from a belief the user sincerely holds.',
    themes: 'Memory as infrastructure; who owns the story of a community; the human cost of efficiency.',
    deadline: 'the next launch window closes and the station seals its records',
  },
  thriller: {
    locNames: ['Blackwater Docks', 'The Meridian Building', 'Canton Street'],
    locDescs: [
      'a fog-bound harbor of locked warehouses and men who are paid not to remember faces',
      'a glass office tower whose forty-first floor holds records that officially do not exist',
      'a narrow street of shuttered shops and cameras that all seem to point the wrong way',
    ],
    sights: [
      'a security camera sweeping its red eye across the lobby',
      'rain needling the harbor lights',
      'a black car idling with its headlights off',
      'a reflection moving behind the frosted glass',
    ],
    sounds: [
      'a siren climbing and fading across the river',
      'a phone buzzing once against a tabletop',
      'footsteps matching pace two corners back',
      'a lock clicking open in another room',
    ],
    smells: ['diesel and wet asphalt', 'burnt coffee and copier toner', 'rain on cold brick', 'disinfectant and old carpet'],
    objects: ['encrypted phone', 'hotel keycard', 'brass token', 'sealed envelope', 'burner receipt', 'memory card', 'security badge', 'banker’s cheque', 'folded map', 'voice recorder'],
    nouns: ['Leverage', 'Alibi', 'Exposure', 'Witness', 'Deadline', 'Liability', 'Cover', 'Asset', 'Ransom', 'Silence', 'Trace', 'Margin'],
    adjs: ['Silent', 'Burnt', 'Last', 'Wrong', 'Clean', 'Crooked', 'Missing', 'Cold', 'Narrow', 'Final'],
    factions: 'Meridian Capital launders reputations, Blackwater’s dockmasters move anything for a fee, and a small unit inside the prosecutor’s office has learned to look the other way.',
    system: 'No speculative technology. The machinery of the plot is tradecraft, surveillance, money, and institutional leverage, all with limits that real people face.',
    rules: 'Every move leaves a record somewhere: a camera, a receipt, a witness, a timestamp. Nobody is omniscient; information moves at the speed of a phone call and can be traced.',
    themes: 'Complicity as a system; the price of a clean conscience; how ordinary people become leverage.',
    deadline: 'the grand jury convenes at dawn and the file disappears into the vault',
  },
  romance: {
    locNames: ['Saltmere Bay', 'The Moth & Marigold', 'The Cliffwalk'],
    locDescs: [
      'a windswept harbor town where everyone knows your business before you do',
      'a second-hand bookshop and café with crooked shelves, burnt sugar, and a bell over the door',
      'a narrow path along the cliffs where the sea erases footprints by morning',
    ],
    sights: [
      'late sun spilling honey across the bookshop floor',
      'rain tracing silver lines down the café window',
      'gulls turning above the harbor wall',
      'a sweater left over the back of a chair',
    ],
    sounds: [
      'waves folding over the shingle below',
      'the bell above the shop door ringing once',
      'a kettle building toward a whistle',
      'laughter drifting in from the street',
    ],
    smells: ['salt and rain', 'vanilla and old paper', 'coffee and cinnamon', 'seaweed and sun-warmed wood'],
    objects: ['annotated paperback', 'pressed flower', 'old photograph', 'borrowed umbrella', 'brass token', 'unsent letter', 'paper boat', 'seaside postcard', 'recipe card', 'silver ring'],
    nouns: ['Second Chance', 'Threshold', 'Harbor', 'Letter', 'Margin', 'Promise', 'Tide', 'Window', 'Postcard', 'Summer', 'Distance', 'Return'],
    adjs: ['Borrowed', 'Last', 'Quiet', 'Long', 'Salt', 'Unsent', 'Warm', 'Slow', 'Bright', 'Familiar'],
    factions: 'The Harbor Society plans the summer festival, the shopkeepers of Saltmere guard their routines, and the Deverell family owns most of the waterfront and expects to be thanked for it.',
    system: 'No magic. The forces that bend the plot are honesty, timing, old loyalties, and the courage to be known.',
    rules: 'No dramatic misunderstanding survives a direct question. People have jobs, bills, and obligations. Attraction never erases a real incompatibility; it only makes it harder to name.',
    themes: 'Being chosen on purpose; repairing trust after failure; the difference between safety and closeness.',
    deadline: 'the festival closes the season and the shop changes hands at the end of the month',
  },
  mystery: {
    locNames: ['Ashby Manor', 'The Bellwether Library', 'Fenwick Lane'],
    locDescs: [
      'a country house of locked doors and carefully arranged alibis',
      'a reading room of brass ladders and ledgers where the town keeps its secrets catalogued',
      'a narrow lane of solicitors’ offices where every deed has two versions',
    ],
    sights: [
      'dust turning slowly in a shaft of window light',
      'a chair pulled a hand’s width out of place',
      'fresh mud tracked across a polished floor',
      'a key hanging empty on its hook',
    ],
    sounds: [
      'a clock ticking in an empty hall',
      'a library cart rolling on a loose wheel',
      'a floorboard giving under careful weight',
      'a pen scratching to a stop',
    ],
    smells: ['wax polish and old paper', 'damp wool and tea', 'ink and leather bindings', 'bread cooling somewhere below'],
    objects: ['brass token', 'second ledger', 'torn photograph', 'anonymous letter', 'missing key', 'silver locket', 'torn will', 'room key', 'pressed glove', 'coded receipt'],
    nouns: ['Alibi', 'Inheritance', 'Testimony', 'Ledger', 'Witness', 'Motive', 'Confession', 'Codicil', 'Window', 'Visitor', 'Invitation', 'Debt'],
    adjs: ['Locked', 'Missing', 'Second', 'Quiet', 'Crooked', 'Unclaimed', 'Final', 'Withheld', 'Late', 'Careful'],
    factions: 'The Ashby family holds the village’s land and its version of events; the Bellwether Library trustees guard access to the records; Fenwick Lane’s solicitors profit from keeping both sides uncertain.',
    system: 'No magic. Detection runs on evidence, opportunity, and the gaps between what witnesses believe they saw.',
    rules: 'Every clue must be shown before the detective names the culprit. No twin, secret passage, or new suspect appears in the final act. A witness may be mistaken but never lies without a cost.',
    themes: 'The stories families tell to survive; who is believed and who is dismissed; the moral weight of a buried fact.',
    deadline: 'the inquest opens at noon and the estate passes to its heirs at midnight',
  },
  horror: {
    locNames: ['Marrow Hollow', 'The Drowned Chapel', 'The Ostrander House'],
    locDescs: [
      'a foggy village that keeps its doors shut and its curtains open a finger’s width',
      'a half-sunken chapel whose bell rings underwater on still nights',
      'a leaning house at the end of the lane that has more rooms inside than the walls can hold',
    ],
    sights: [
      'candlelight failing to reach the corners of the room',
      'wet footprints leading toward a locked door',
      'a curtain hanging perfectly still in a draft',
      'a shape at the window that is gone when you look again',
    ],
    sounds: [
      'something dragging across the floor above',
      'a hymn hummed off-key from below the floorboards',
      'water dripping where there is no pipe',
      'knocking from inside the wall, always three times',
    ],
    smells: ['cold mud and candle tallow', 'wet wool and copper', 'incense gone stale', 'river water and rot'],
    objects: ['brass token', 'wooden saint', 'salt tin', 'torn psalm page', 'black candle', 'iron nail', 'wax-sealed jar', 'child’s shoe', 'hand mirror', 'pocket watch'],
    nouns: ['Vigil', 'Drowning', 'Threshold', 'Hollow', 'Visitor', 'Tide', 'Relic', 'Silence', 'Debt', 'Passage', 'Bell', 'Namesake'],
    adjs: ['Drowned', 'Quiet', 'Unlit', 'Last', 'Patient', 'Borrowed', 'Hollow', 'Cold', 'Waiting', 'Unburied'],
    factions: 'Marrow Hollow’s church wardens decide which names are spoken aloud; the Fenwick family has kept the chapel’s accounts and its secrets for generations; the villagers obey a rule no one will explain.',
    system: 'The supernatural obeys a strict grammar. It can cross a threshold only when invited by word or gift. It always leaves a mark, always takes something in exchange, and can be named but never fully explained away.',
    rules: 'Salt holds until it is disturbed. A counted thing can be finished. The dead do not lie, but they edit. Saying a name aloud draws attention that cannot be uninvited.',
    themes: 'Inherited guilt; the stories a community tells to keep fear at bay; what we owe the forgotten.',
    deadline: 'the spring tide floods the chapel at midnight and the water gives back what it took',
  },
  historical: {
    locNames: ['Port Cadence', 'The Weavers’ Quarter', 'Aldergate Hall'],
    locDescs: [
      'a busy harbor town of shipyards, counting-houses, and letters that cross the sea for weeks',
      'a cramped district of looms and coffee-houses where news moves faster than the law',
      'the magistrate’s residence on the hill, where justice is negotiated over sherry',
    ],
    sights: [
      'lamplight catching on the brass fittings of a counting-house desk',
      'coal smoke hanging low over the rooftops',
      'bolts of indigo cloth stacked to the ceiling',
      'a carriage waiting with its lamps lit',
    ],
    sounds: [
      'gulls crying over the masts',
      'a loom clattering to a stop below',
      'horses shifting on the cobbles',
      'church bells counting the hour',
    ],
    smells: ['coal smoke and tar', 'indigo dye and damp wool', 'beeswax and old timber', 'tea and sealing wax'],
    objects: ['brass token', 'sealed letter', 'ledger page', 'ivory miniature', 'bill of lading', 'pressed flower', 'silver locket', 'torn will', 'room key', 'ship’s manifest'],
    nouns: ['Ledger', 'Passage', 'Inheritance', 'Testimony', 'Bargain', 'Scandal', 'Letter', 'Voyage', 'Hunger', 'Reputation', 'Debt', 'Witness'],
    adjs: ['Unsent', 'Broken', 'Borrowed', 'Last', 'Quiet', 'Gilded', 'Unspoken', 'Cold', 'Distant', 'Stubborn'],
    factions: 'The merchant houses control the docks and credit, the weavers’ guild controls the streets, and the magistrate’s court controls which version of events is written down.',
    system: 'No magic. The constraints belong to the period: letters travel at horse-speed, reputations are currency, and power belongs to those who control the written record.',
    rules: 'Every letter takes days or weeks to arrive. No character knows anything faster than a messenger can carry it. Class and reputation limit what each person can safely say or do in public.',
    themes: 'Who gets to write history; freedom measured against security; the courage of small, documented acts.',
    deadline: 'the assizes sit in ten days and the ship sails for the colonies on the tide',
  },
  'literary fiction': {
    locNames: ['Bellweather', 'The Old Cannery', 'Rook Street'],
    locDescs: [
      'a manufacturing town on a slow river, where families measure time in shifts and baptisms',
      'a disused cannery on the waterfront, half museum and half confession booth',
      'a terraced street of narrow gardens where every window keeps a different account',
    ],
    sights: [
      'light the color of weak tea falling across a kitchen table',
      'a chair kept empty at the head of the table',
      'laundry lifting on a line between two brick walls',
      'river water carrying the reflection of the bridge',
    ],
    sounds: [
      'a radio murmuring in another room',
      'a train crossing the bridge toward the city',
      'the river worrying at the retaining wall',
      'a kettle ticking as it cools',
    ],
    smells: ['rain on warm pavement', 'bread and furniture polish', 'river water and cut grass', 'soap and old coats'],
    objects: ['brass token', 'unsent letter', 'family photograph', 'school exercise book', 'sealed ledger', 'wedding ring', 'bus timetable', 'recipe card', 'taped cassette', 'spare key'],
    nouns: ['Return', 'Inheritance', 'Window', 'Silence', 'Supper', 'Margin', 'Season', 'House', 'River', 'Debt', 'Neighbor', 'Room'],
    adjs: ['Quiet', 'Long', 'Borrowed', 'Ordinary', 'Unsigned', 'Late', 'Small', 'Bright', 'Unspoken', 'Familiar'],
    factions: 'The town council, the church, and the old families share a language of politeness that decides what can be said aloud; the river decides what gets washed away.',
    system: 'No magic. Events turn on character, memory, class, and the small compromises people make to keep a family upright.',
    rules: 'Nothing is explained by coincidence or villainy alone. People act from coherent inner lives. Time passes honestly, and every choice has a domestic consequence.',
    themes: 'What families inherit beyond money; the stories that hold a community together; the quiet work of forgiveness.',
    deadline: 'the town meeting decides what happens to the old cannery at the end of the month',
  },
  'young adult': {
    locNames: ['Northgate High', 'The Quarry Ponds', 'Marlowe Row'],
    locDescs: [
      'a high school of scuffed lockers and teachers who mean well on good days',
      'a chain of flooded quarries just outside town where everyone goes to be unseen',
      'a strip of shops and bus stops where the whole town seems to pass through after school',
    ],
    sights: [
      'fluorescent light humming over a row of lockers',
      'sunlight breaking into sparks on green quarry water',
      'a backpack dropped by the door with its zipper half open',
      'headlights sweeping across a parking lot at dusk',
    ],
    sounds: [
      'the warning bell ringing over a crowded hallway',
      'bass from a car stereo two streets away',
      'gravel skidding under bicycle tires',
      'a group chat chiming again and again',
    ],
    smells: ['floor wax and cheap deodorant', 'lake water and sunscreen', 'fries and rain', 'pencil shavings and gum'],
    objects: ['brass token', 'burner phone', 'torn notebook page', 'library card', 'mix CD', 'borrowed hoodie', 'photo booth strip', 'key on a red lanyard', 'report card', 'playlist printout'],
    nouns: ['First', 'Mistake', 'Promise', 'Table', 'Hallway', 'Summer', 'Secret', 'Choice', 'Window', 'Locker', 'Return', 'Clock'],
    adjs: ['Quiet', 'Last', 'Borrowed', 'Wrong', 'Unsaid', 'Bright', 'Half', 'Late', 'Brave', 'Small'],
    factions: 'Northgate’s student council controls the school’s official story; the Quarry crowd keeps its own rules; Marlowe Row’s shop owners see everything and owe favors to everyone.',
    system: 'No magic. The stakes are social, academic, and familial: reputation, college applications, friendships, curfews, and the first real weight of consequences.',
    rules: 'Adults are not automatically useless, and teenagers are not automatically right. No problem is solved by a single grand gesture; trust is rebuilt in small, visible actions.',
    themes: 'Identity under pressure; the courage to name a mistake; choosing who you want to become.',
    deadline: 'the school board votes on the future of the quarry at Friday’s assembly',
  },
  'non-fiction': {
    locNames: ['The County Archive', 'The Old Courthouse', 'The Night Market'],
    locDescs: [
      'a basement reading room of motion-shelves, carbon paper, and clerks who guard access like a border',
      'a limestone courthouse where the official story was tested and carefully edited',
      'a Thursday-night market where the people absent from the record can still be found',
    ],
    sights: [
      'a banker’s box open on a steel table',
      'a index card with one line crossed out in red',
      'a microfilm reader scrolling too fast to read',
      'a row of folding chairs set up for a hearing',
    ],
    sounds: [
      'a printer warming up behind the desk',
      'a page turning in a silent reading room',
      'a gavel striking once for order',
      'vendors calling prices over each other',
    ],
    smells: ['dust and toner', 'old paper and coffee', 'floor wax and wet umbrellas', 'fried dough and diesel'],
    objects: ['brass token', 'sealed deposition', 'unpublished letter', 'carbon copy', 'tape recording', 'index card', 'meeting minutes', 'shipping receipt', 'redacted memo', 'photo contact sheet'],
    nouns: ['Record', 'Testimony', 'Archive', 'Witness', 'Verdict', 'Ledger', 'Gap', 'Margin', 'Inheritance', 'Debt', 'Paper Trail', 'Silence'],
    adjs: ['Missing', 'Sealed', 'Unpublished', 'Quiet', 'Contested', 'Official', 'Buried', 'Late', 'Unredacted', 'Stubborn'],
    factions: 'The county archive controls access to the paper trail, the courthouse controls what becomes precedent, and the market’s families hold the memory that never made it into a file.',
    system: 'No invented facts inside the story world. Evidence is documented, testimony is attributed, and every claim about the past is tied to a source the reader can weigh.',
    rules: 'The narrator never claims access to another person’s private thoughts. Every scene is reconstructed from documents, interviews, or clearly labeled inference. Uncertainty is stated, not hidden.',
    themes: 'Who is remembered by the official record; how institutions protect themselves; what ordinary people preserve when no one else will.',
    deadline: 'the county board votes on whether to open the sealed files at the end of the month',
  },
};

const GENRE_ALIASES: Array<[string, string]> = [
  ['fantasy', 'fantasy'],
  ['sci-fi', 'sci-fi'],
  ['science', 'sci-fi'],
  ['thriller', 'thriller'],
  ['romance', 'romance'],
  ['mystery', 'mystery'],
  ['horror', 'horror'],
  ['historical', 'historical'],
  ['literary', 'literary fiction'],
  ['young adult', 'young adult'],
  ['non-fiction', 'non-fiction'],
  ['nonfiction', 'non-fiction'],
];

function getKit(genre: string): GenreKit {
  const g = (genre || '').toLowerCase();
  const match = GENRE_ALIASES.find(([needle]) => g.includes(needle));
  return KITS[match?.[1] || 'literary fiction'] || KITS['literary fiction'];
}

// ---------------------------------------------------------------------------
// Random helpers (deterministic per project/chapter)
// ---------------------------------------------------------------------------

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

function first(name: string): string {
  return (name || '').trim().split(/\s+/)[0] || name;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripEnd(text: string): string {
  return (text || '').trim().replace(/[.!?]+$/, '');
}

function sentence(text: string): string {
  const t = (text || '').trim();
  if (!t) return '';
  return /[.!?…]["”']?$/.test(t) ? t : t + '.';
}

function shortPhrase(text: string, maxWords = 12): string {
  const words = (text || '').replace(/\s+/g, ' ').trim().split(' ');
  const slice = words.slice(0, maxWords).join(' ');
  return stripEnd(slice) + (words.length > maxWords ? '…' : '');
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function timeSlot(chapterNumber: number, total: number): string {
  const slots = ['Dawn', 'Morning', 'Afternoon', 'Dusk', 'Night'];
  return slots[(chapterNumber - 1 + Math.floor((chapterNumber - 1) / 3)) % slots.length];
}

function timelineFor(chapterNumber: number, total: number): string {
  const totalDays = Math.max(1, Math.round(total * 0.8));
  const day = 1 + Math.floor(((chapterNumber - 1) * Math.max(0, totalDays - 1)) / Math.max(1, total - 1));
  return `Day ${day} — ${timeSlot(chapterNumber, total)}`;
}

// ---------------------------------------------------------------------------
// Structure helpers
// ---------------------------------------------------------------------------

type DemoPhase =
  | 'inciting'
  | 'setup'
  | 'rising'
  | 'midpoint'
  | 'complication'
  | 'darknight'
  | 'climax'
  | 'resolution';

function midpointOf(total: number): number | null {
  if (total < 5) return null;
  return clampInt(Math.round(total * 0.5), 2, total - 2);
}

function darkNightOf(total: number): number | null {
  const mid = midpointOf(total);
  if (mid === null) return null;
  return clampInt(Math.round(total * 0.75), mid + 1, total - 1);
}

function phaseForChapter(n: number, total: number): DemoPhase {
  if (total === 1) return 'resolution';
  if (n === 1) return 'inciting';
  if (n === total) return 'resolution';
  const mid = midpointOf(total);
  const dark = darkNightOf(total);
  if (mid !== null && n === mid) return 'midpoint';
  if (dark !== null && n === dark) return 'darknight';
  if (mid !== null) {
    if (n < mid) return n <= Math.max(2, Math.ceil(total * 0.12)) ? 'setup' : 'rising';
    if (dark !== null && n < dark) return 'complication';
    return 'climax';
  }
  return 'rising';
}

function phaseGroup(phase: DemoPhase): 'early' | 'middle' | 'late' | 'final' {
  if (phase === 'setup' || phase === 'inciting' || phase === 'rising') return 'early';
  if (phase === 'midpoint' || phase === 'complication') return 'middle';
  if (phase === 'darknight' || phase === 'climax') return 'late';
  return 'final';
}

interface BeatVars {
  p: string;
  a: string;
  y: string;
  s: string;
  loc1: string;
  loc2: string;
  loc3: string;
  obj1: string;
  obj2: string;
  obj3: string;
}

function climaxBeats(v: BeatVars): SceneBeat[] {
  const { p, a, y, s, obj1, obj2, obj3 } = v;
  return [
    {
      goal: `reach the heart of ${a}'s stronghold while the guard changes`,
      conflict: `a locked hall, a patrol arriving ten minutes early, and the ${obj2} needed to open the way`,
      outcome: `${s} waiting inside where no one expected, and the last door finally open`,
    },
    {
      goal: `force ${a} to answer in front of the people ${a} claims to protect`,
      conflict: `${a}'s offer of peace in exchange for silence and the ${obj1} turning cold in ${p}'s hand`,
      outcome: `${a}'s lie spoken aloud, the crowd turning, and ${a} reaching for the ${obj3}`,
    },
    {
      goal: `stop ${a} before the lie can be buried a second time`,
      conflict: `a struggle in the record hall and ${y} holding the door against ${a}'s guards`,
      outcome: `${a} disarmed, the proof intact, and ${s} reading the truth aloud to every witness`,
    },
  ];
}

function beatsForPhase(phase: DemoPhase, v: BeatVars): SceneBeat[] {
  const { p, a, y, s, loc1, loc2, loc3, obj1, obj2 } = v;
  switch (phase) {
    case 'inciting':
      return [
        {
          goal: `finish one last errand in ${loc1} before curfew`,
          conflict: `a spilled satchel and the ${obj1} tumbling into plain sight`,
          outcome: `the ${obj1} hidden in ${p}'s coat and ${a}'s watchers suddenly alert`,
        },
        {
          goal: `find ${y} and learn why the ${obj1} frightens everyone who sees it`,
          conflict: `${y}'s warning to leave the ${obj1} untouched and boots sounding in the alley`,
          outcome: `${y}'s advice to try ${loc2} and a hard choice to go there tonight`,
        },
        {
          goal: `reach ${loc2} before ${a}'s couriers close it off`,
          conflict: `a courier waiting in the doorway and a blade shown just long enough to be a promise`,
          outcome: `a narrow escape, a scraped forearm, and the first clear sign that ${a} fears the ${obj1}`,
        },
      ];
    case 'setup':
      return [
        {
          goal: `keep ${p}'s head down while the city watches for anyone asking about the ${obj1}`,
          conflict: `a routine errand in ${loc1} turning into a public argument with a stranger`,
          outcome: `${s}'s attention on ${p}'s questions and a story that does not add up`,
        },
        {
          goal: `earn a private word with ${s} before the day ends`,
          conflict: `${s}'s refusal to speak plainly and ${a}'s name surfacing in every answer`,
          outcome: `a torn note in ${p}'s hand leading toward ${loc2}`,
        },
        {
          goal: `follow the note to ${loc2} without being seen`,
          conflict: `a patrol of ${a}'s loyalists closing the street`,
          outcome: `a silent retreat through the back lanes with ${y} and a clearer view of ${a}'s reach`,
        },
      ];
    case 'rising':
      return [
        {
          goal: `trace the mark on the ${obj1} through the markets of ${loc1}`,
          conflict: `every seller recognizing the mark and refusing to speak above a whisper`,
          outcome: `a name spoken only once — ${s}, keeper of ${loc2}'s oldest records`,
        },
        {
          goal: `persuade ${s} to open the sealed archive`,
          conflict: `${s}'s loyalty to the old rules and ${a}'s shadow over the conversation`,
          outcome: `half a page of a record that should not exist and ${p}'s certainty cracking open`,
        },
        {
          goal: `test the record's claim against what ${y} remembers`,
          conflict: `${y} denying the memory until cornered by the evidence`,
          outcome: `${y}'s confession that someone inside ${a}'s circle helped hide the truth`,
        },
      ];
    case 'midpoint':
      return [
        {
          goal: `meet ${a}'s go-between and learn what ${a} fears`,
          conflict: `the go-between turning out to be someone ${p} trusted since childhood`,
          outcome: `a confession that reframes every clue the group has followed`,
        },
        {
          goal: `confirm the betrayal without walking into a trap`,
          conflict: `${s} denying the evidence while ${y} spots the go-between's lie`,
          outcome: `proof that ${a}'s power rests on a lie and that ${p}'s own family helped build it`,
        },
        {
          goal: `escape the meeting with the proof intact`,
          conflict: `${a}'s guards sealing the exits and the go-between demanding protection`,
          outcome: `the group scattered, the proof split in two, and ${p} no longer sure who can be trusted`,
        },
      ];
    case 'complication':
      return [
        {
          goal: `reach ${loc3} before ${a}'s people can destroy the evidence`,
          conflict: `a locked gate, a bribed guard, and ${s} arriving with a different plan`,
          outcome: `the three of them inside ${loc3} with only minutes before the patrol returns`,
        },
        {
          goal: `copy the evidence before the patrol arrives`,
          conflict: `a missing page and the ${obj2} revealing a second lock no one expected`,
          outcome: `a partial copy in ${y}'s hands and ${p} trapped on the far side of the gate`,
        },
        {
          goal: `get ${p} out without losing the copy`,
          conflict: `${a} offering a clean trade: the copy for ${p}'s freedom`,
          outcome: `a bargain struck in bad faith and a hidden second copy that ${a} knows nothing about`,
        },
      ];
    case 'darknight':
      return [
        {
          goal: `keep the group together after the proof is torn apart`,
          conflict: `${y} blaming ${p} for the trap and ${s} disappearing with the only key`,
          outcome: `${p} alone in ${loc1} with the watch closing in`,
        },
        {
          goal: `decide whether to surrender the ${obj1} in exchange for ${y}'s safety`,
          conflict: `${a}'s offer expiring at dawn and every route out compromised`,
          outcome: `${p} choosing to walk into ${a}'s stronghold with a plan no one else understands`,
        },
        {
          goal: `reach ${y} before sunrise`,
          conflict: `a burned safehouse, a wounded ally, and no sign of ${s}`,
          outcome: `${y} alive, the plan rebuilt from one overlooked detail, and a message from ${s} naming where ${a} keeps the truth`,
        },
      ];
    case 'climax':
      return climaxBeats(v);
    case 'resolution':
      return [
        ...climaxBeats(v),
        {
          goal: `decide what the truth should change now that ${a} has fallen`,
          conflict: `fear of the unknown against the comfort of the old rules`,
          outcome: `${p} and ${y} opening ${loc2} to the city and ${s} writing the first new record`,
        },
      ];
  }
}

function hookForPhase(phase: DemoPhase, v: BeatVars & { suppFull: string }): string {
  const { obj1, suppFull } = v;
  switch (phase) {
    case 'inciting':
      return `Somewhere beyond the lamplight, someone had already begun to search for the ${obj1} — and for whoever carried it.`;
    case 'setup':
      return `The note was not a warning. It was an invitation.`;
    case 'rising':
      return `If the record was true, then the person closest to the truth had been lying from the start.`;
    case 'midpoint':
      return `The proof lay in plain sight now, and for the first time the truth felt heavier than the lie.`;
    case 'complication':
      return `${suppFull} had vanished — and had taken the only key that could finish what they had started.`;
    case 'darknight':
      return `By dawn, there would be either a rescue or a surrender — and no way to choose both.`;
    case 'climax':
      return `The doors of the record hall opened — and every face inside turned toward the entrance.`;
    case 'resolution':
      return `The truth was finally free. Now the only question left was what kind of life could be built on top of it.`;
  }
}

function arcLine(
  phase: DemoPhase,
  c: { first: string; flaw: string; arcBeginning: string; arcTurningPoint: string; arcClimax: string; arcResolution: string },
): string {
  switch (phase) {
    case 'inciting':
      return `${c.first} begins in ${shortPhrase(c.arcBeginning, 14)}; the discovery forces a first, reluctant choice.`;
    case 'setup':
      return `${c.first} still leans on the old armor — ${lowerFirst(shortPhrase(c.flaw, 12))} — while the new problem takes shape.`;
    case 'rising':
      return `${c.first} tests the habit of working alone and finds it wanting.`;
    case 'midpoint':
      return `The midpoint breaks ${c.first}'s assumptions and turns ${lowerFirst(shortPhrase(c.arcBeginning, 9))} into ${shortPhrase(c.arcTurningPoint, 12)}.`;
    case 'complication':
      return `${c.first} starts acting from ${shortPhrase(c.arcTurningPoint, 13)}, though the old fear still pulls.`;
    case 'darknight':
      return `${c.first} reaches the lowest point and has to choose whether to become the person described here: ${shortPhrase(c.arcClimax, 14)}.`;
    case 'climax':
      return `${c.first} embodies ${shortPhrase(c.arcClimax, 14)} under pressure.`;
    case 'resolution':
      return `${c.first} steps into ${shortPhrase(c.arcResolution, 14)}; the arc closes in a deliberate new choice.`;
  }
}

// ---------------------------------------------------------------------------
// Blueprint
// ---------------------------------------------------------------------------

const NAME_SETS: Array<[string, string, string, string]> = [
  ['Mira Vance', 'Lucian Thorne', 'Tomas Reed', 'Ilse Marrow'],
  ['Sera Quill', 'Dax Holloway', 'Liora Fen', 'Bram Tulley'],
  ['Nadia Sol', 'Ewan Pike', 'Kael Orin', 'Orla Voss'],
];

export interface DemoProjectInput {
  id?: string;
  title: string;
  genre: string;
  subGenre: string;
  tone: string;
  pov?: string;
  tense?: string;
  premise: string;
  targetChapters: number;
  wordsPerChapter: number;
}

function locationNamesFromText(text: string, fallback: [string, string, string]): [string, string, string] {
  const names = (text || '')
    .split('\n')
    .map((line) => line.split(/\s+—\s+|\s+-\s+|:\s+/)[0].trim())
    .filter((name) => name.length > 1 && name.length < 70);
  if (names.length >= 3) return [names[0], names[1], names[2]];
  if (names.length === 2) return [names[0], names[1], fallback[2]];
  if (names.length === 1) return [names[0], fallback[1], fallback[2]];
  return fallback;
}

function locationLinesFromText(text: string): Array<{ name: string; details: string }> {
  return (text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s+—\s+|\s+-\s+|:\s+/);
      return { name: parts[0].trim(), details: (parts.slice(1).join(' — ') || parts[0]).trim() };
    })
    .filter((item) => item.name.length > 0);
}

export function demoBrainstorm(input: {
  genre: string;
  subGenre: string;
  tone: string;
  title?: string;
  seed?: number;
}): string {
  const kit = getKit(input.genre);
  const rng = mulberry32((input.seed ?? Date.now()) >>> 0);
  const names = pick(rng, NAME_SETS);
  const [prot, ant] = names;
  const p = first(prot);
  const obj1 = pick(rng, kit.objects);
  const isNonFiction = input.genre.toLowerCase().includes('non-fiction') || input.genre.toLowerCase().includes('nonfiction');
  if (isNonFiction) {
    return `A century after the official account was sealed, a patient researcher begins asking who benefited from the lie at the heart of ${kit.locNames[0]}. What starts as a paper trail through ${kit.locNames[1]} becomes a confrontation with the keeper of the accepted story — and with the cost of telling the truth in public.`;
  }
  return `In ${kit.locNames[0]}, ${prot} makes a living by noticing what other people need kept quiet. When the ${obj1} surfaces where it should never be, ${prot} must follow its trail through ${kit.locNames[1]} before ${kit.deadline}. The closer ${p} gets to ${kit.locNames[2]}, the clearer it becomes that someone trusted has been guarding the lie all along.`;
}

export function demoBlueprint(input: DemoProjectInput): BlueprintPayload {
  const kit = getKit(input.genre);
  const total = Math.max(1, Math.round(input.targetChapters));
  const rng = mulberry32(hashString(`${input.id || input.title}|${input.premise}|${input.genre}|blueprint`));
  // If the premise (for example, a brainstormed one) already names a cast from the demo
  // roster, keep that cast so the story bible and characters agree.
  const premiseCast = NAME_SETS.find(
    (set) => input.premise.includes(set[0]) || new RegExp(`\\b${escapeRegExp(first(set[0]))}\\b`).test(input.premise),
  );
  const [protName, antName, allyName, suppName] = premiseCast ?? pick(rng, NAME_SETS);
  const p = first(protName);
  const a = first(antName);
  const y = first(allyName);
  const s = first(suppName);

  // Rotate the object starting point so different projects get different motifs,
  // and follow the premise when it already names one of the demo objects.
  const rolledStart = Math.floor(rng() * kit.objects.length);
  const premiseObject = kit.objects.findIndex((o) => input.premise.toLowerCase().includes(o.toLowerCase()));
  const start = premiseObject >= 0 ? premiseObject : rolledStart;
  const obj1 = kit.objects[start % kit.objects.length];
  const obj2 = kit.objects[(start + 1) % kit.objects.length];
  const obj3 = kit.objects[(start + 2) % kit.objects.length];

  const [loc1, loc2, loc3] = kit.locNames;
  const storyBible = {
    world_rules: `${kit.rules} The story begins from this premise: ${input.premise}`,
    magic_or_tech_system: kit.system,
    geography_and_locations: kit.locNames.map((name, i) => `${name} — ${kit.locDescs[i]}`).join('\n'),
    factions_and_culture: kit.factions,
    core_themes: kit.themes,
    style_guidelines: `${input.tone || 'Atmospheric'} tone. ${input.pov || '3rd limited'} point of view, ${input.tense || 'past'} tense. Show through concrete sensory detail and subtext; never summarize a scene that the reader could watch. Every chapter ends on a turn or a question. Characters speak with distinct rhythms, and no character knows more than they have earned.`,
  };

  const arcResolutionMira = `chooses to build a life shaped by purpose rather than fear, and learns to let others share the weight`;
  const characters: BlueprintPayload['characters'] = [
    {
      name: protName,
      role: 'protagonist',
      personality: `Practical, watchful, and dryly funny under pressure. ${p} notices what others overlook and trusts slowly because trust has cost ${p} before.`,
      core_desire: `to learn who benefited when the ${obj1} was hidden — and to make sure the truth cannot be buried again`,
      fatal_flaw: `believes they must carry every burden alone, and mistakes asking for help for weakness`,
      secret: `someone in ${p}'s own family helped build the lie at the heart of the story, and ${p} has suspected it for years`,
      voice_and_speech_pattern: 'short, concrete sentences; deflects with dry humor; asks one sharp question when others ramble',
      arc_beginning: `guarded and self-reliant, convinced that needing anyone is a risk ${p} cannot afford`,
      arc_turning_point: `accepts that trusting ${y} is stronger than hiding the truth, even when the truth implicates ${p}'s own family`,
      arc_climax: `faces ${a} without using the secret as a shield and tells the truth in front of everyone it costs ${p} most to lose`,
      arc_resolution: arcResolutionMira,
      relationships: [
        { name: antName, relationship: `adversary; ${a} represents everything ${p} fears about power without accountability` },
        { name: allyName, relationship: `trusted ally; ${y} makes ${p} laugh and keeps ${p} honest` },
        { name: suppName, relationship: `uneasy ally; ${s} knows more than ${p} and answers slowly, but never lies` },
      ],
    },
    {
      name: antName,
      role: 'antagonist',
      personality: 'Controlled, courteous, and never cruel without purpose. Believes the world is held together by people willing to make the ugly choices others avoid.',
      core_desire: `to keep the system stable and the ${obj1} buried, even at the cost of the truth`,
      fatal_flaw: 'confuses control with safety, and cannot imagine a stable world that does not need someone like them at the center',
      secret: `knows the official story is a lie because ${a} helped write it`,
      voice_and_speech_pattern: 'measured and formal; asks questions like doors closing; never raises their voice when a quieter threat will do',
      arc_beginning: `certain that control is the only real safety`,
      arc_turning_point: `sees their own fear reflected in ${p}'s defiance and begins to misjudge what ${p} will risk`,
      arc_climax: `forces a final choice between victory and the truth, and discovers the truth is already loose`,
      arc_resolution: `loses the thing ${a} built to protect, and the loss is partly a relief`,
      relationships: [
        { name: protName, relationship: `adversary; ${a} underestimates ${p} at first and grows to fear ${p}'s persistence` },
        { name: suppName, relationship: `old ally; ${a} trusts ${s}'s discretion and mistakes it for loyalty` },
      ],
    },
    {
      name: allyName,
      role: 'supporting',
      personality: `Warm, quick, and harder to rattle than ${y} looks. Uses humor as a door and loyalty as a load-bearing wall.`,
      core_desire: `to keep the people ${y} loves out of the fire, and to be believed when it matters`,
      fatal_flaw: `jokes past guilt instead of naming it, and volunteers for risks that should be shared`,
      secret: `once did a small job for ${a} and has been ashamed of it ever since`,
      voice_and_speech_pattern: 'quick, warm, uses nicknames and gallows humor; goes quiet when sincerely angry',
      arc_beginning: `keeps the mood light and their loyalty unspoken`,
      arc_turning_point: `admits that an old mistake put ${p} in danger and stops treating honesty as a betrayal of charm`,
      arc_climax: `holds the line while ${p} finishes what they started, trusting the plan even without knowing its end`,
      arc_resolution: `takes their place as an equal partner and keeper of the record, with nothing left unsaid`,
      relationships: [
        { name: protName, relationship: `ally and friend; ${y} would follow ${p} anywhere and has learned to say so plainly` },
        { name: suppName, relationship: `wary friend; ${y} teases ${s} for being serious and trusts ${s} completely in a crisis` },
      ],
    },
    {
      name: suppName,
      role: 'supporting',
      personality: `Precise, patient, and privately furious. ${s} has spent years protecting rules and is only now asking who those rules serve.`,
      core_desire: `to protect the record until ${s} knows who it serves, then to put it where no one can bury it again`,
      fatal_flaw: `trusts rules more than people, and hesitates when the right action is technically forbidden`,
      secret: `has already found one page that proves the official story is false and lacked the courage to publish it`,
      voice_and_speech_pattern: 'quiet, exact, chooses words like tools; answers sideways unless asked plainly; never raises their voice',
      arc_beginning: `protects the old rules without asking who they serve`,
      arc_turning_point: `finds proof that the rules were built on a lie and chooses to break them for the sake of the record`,
      arc_climax: `brings the proof into the open, at the risk of their position and their safety`,
      arc_resolution: `helps write the new rules and becomes the keeper of a record that belongs to everyone`,
      relationships: [
        { name: protName, relationship: `uneasy ally; ${s} respects ${p}'s persistence and is disturbed by how much it demands` },
        { name: antName, relationship: `estranged ally; ${s} once believed in ${a}'s order and now sees its cost` },
      ],
    },
  ];

  const objTitle = titleCase(obj1);
  const threads: BlueprintPayload['plot_threads'] = [];
  threads.push({
    title: `The ${objTitle} Conspiracy`,
    description: `Who hid the ${obj1}, why the official story depends on it staying hidden, and what ${a} will do to keep it buried.`,
    introduced_in_chapter: 1,
    target_resolution_chapter: total,
  });
  const hiddenIntro = clampInt(Math.round(total * 0.2), 1, total);
  const hiddenTarget = total === 1 ? 1 : clampInt(Math.max(hiddenIntro + 1, Math.round(total * 0.6)), hiddenIntro, total);
  threads.push({
    title: 'The Buried Record',
    description: `The missing page that proves the lie at the heart of ${loc2}'s archive — and the family complicity ${p} has never wanted to name.`,
    introduced_in_chapter: hiddenIntro,
    target_resolution_chapter: hiddenTarget,
  });
  const allianceIntro = clampInt(Math.round(total * 0.15), 1, total);
  threads.push({
    title: 'The Fracturing Alliance',
    description: `${p}, ${y}, and ${s} learn whether they can trust each other with the truth before it is used against them.`,
    introduced_in_chapter: allianceIntro,
    target_resolution_chapter: total,
  });
  if (total >= 6) {
    threads.push({
      title: `The Price of the Pact`,
      description: `The bargain ${a} offers in the dark middle of the story, and the hidden cost ${p} must refuse without losing ${y}.`,
      introduced_in_chapter: clampInt(Math.round(total * 0.45), 2, total),
      target_resolution_chapter: total,
    });
  }

  const vars: BeatVars = { p, a, y, s, loc1, loc2, loc3, obj1, obj2, obj3 };
  const coreTitle = threads[0].title;
  const mist = {
    first: p,
    flaw: characters[0].fatal_flaw,
    arcBeginning: characters[0].arc_beginning,
    arcTurningPoint: characters[0].arc_turning_point,
    arcClimax: characters[0].arc_climax,
    arcResolution: characters[0].arc_resolution,
  };

  const usedTitles = new Set<string>();
  const chapterBeats: ChapterBeatSheet[] = [];

  for (let n = 1; n <= total; n++) {
    const phase = phaseForChapter(n, total);
    const title = makeChapterTitle(phase, rng, kit, obj1, loc1, usedTitles);
    const beats = beatsForPhase(phase, vars);
    const active = threads.filter((t) => t.introduced_in_chapter <= n);
    const resolved = active.filter((t) => t.target_resolution_chapter === n).map((t) => t.title);
    const candidates = active.filter((t) => !resolved.includes(t.title));
    const advancedSet = new Set<string>();
    for (const t of candidates) {
      if (t.introduced_in_chapter === n && advancedSet.size < 2) advancedSet.add(t.title);
    }
    if (candidates.length > 0 && advancedSet.size === 0) {
      const core = candidates.find((t) => t.title === coreTitle);
      advancedSet.add(core ? core.title : candidates[(n - 1) % candidates.length].title);
    }
    if (candidates.length > 1 && advancedSet.size === 1) {
      const other = candidates.find((t) => !advancedSet.has(t.title) && t.title !== coreTitle);
      if (other) advancedSet.add(other.title);
    }

    chapterBeats.push({
      chapter_number: n,
      title,
      pov_character: protName,
      timeline_marker: timelineFor(n, total),
      beats,
      character_arc_progression: arcLine(phase, mist),
      plot_threads_advanced: Array.from(advancedSet),
      plot_threads_resolved: resolved,
      ending_hook: hookForPhase(phase, { ...vars, suppFull: suppName }),
    });
  }

  const plotOutline: BlueprintPayload['plot_outline'] = {
    setup: `In ${loc1}, ${p} lives by a private code: notice everything, owe no one, and never be surprised. The official story of ${loc2} is simply the water ${p} swims in.`,
    inciting_incident: `When the ${obj1} surfaces where it should never be, ${p} recognizes a mark that officially does not exist. ${a}'s watchers notice at the same moment, and neutrality stops being an option.`,
    rising_action: `${p} and ${y} follow the ${obj1}'s trail to ${s}, the keeper of ${loc2}'s sealed archive. Each answer reveals a larger lie, and each step forward gives ${a} more reason to treat them as a threat.`,
    midpoint_twist: `The proof points inward: ${p}'s own family helped build the lie, and the person who warned ${p} away was trying to protect ${p} from that knowledge, not from ${a}.`,
    dark_night_of_the_soul: `The group splinters. ${s} vanishes with the key, ${y} is taken, and ${p} must decide whether to trade the ${obj1} for a life ${y} would never forgive.`,
    climax: `${p} walks into ${a}'s stronghold with an unfinished plan. In the record hall, the lie is spoken aloud before the people it was built to control, and ${s} returns to read the buried page into the record.`,
    resolution: `The truth does not fix everything. It opens ${loc2} to the city, ends ${a}'s authority, and leaves ${p}, ${y}, and ${s} to write new rules for what comes next.`,
    subplots: [
      {
        title: `The Keeper's Doubt`,
        description: `${s} must choose between the rules that gave their life meaning and the record they swore to protect.`,
      },
      {
        title: `A Partnership Tested`,
        description: `${p} and ${y} move from easy banter to costly honesty, learning that trust is built by what people do when it is dangerous.`,
      },
    ],
    chekhovs_guns: [
      {
        item: obj1,
        setup: `The ${obj1} is dismissed as a curio in the opening chapter and hidden for safekeeping.`,
        payoff: `At the climax it proves the lie in public and buys ${p} the seconds needed to reach the record.`,
      },
      {
        item: `the second copy`,
        setup: `${y} makes an extra copy against ${p}'s wishes during the complication.`,
        payoff: `When ${a} takes the first copy in the dark night, the second copy survives to be read aloud.`,
      },
      {
        item: `the keeper's key`,
        setup: `${s} wears a key that ${y} jokes looks too plain to open anything important.`,
        payoff: `It opens the record hall in the final act, and only after ${s} chooses to break the old rules.`,
      },
    ],
  };

  return { story_bible: storyBible, characters, plot_outline: plotOutline, plot_threads: threads, chapter_beats: chapterBeats };
}

function makeChapterTitle(
  phase: DemoPhase,
  rng: () => number,
  kit: GenreKit,
  obj1: string,
  loc1: string,
  used: Set<string>,
): string {
  const locShort = loc1.replace(/^The\s+/i, '');
  const candidates: string[] = [];
  if (phase === 'inciting') candidates.push(`The ${titleCase(obj1)}`);
  for (let i = 0; i < 24; i++) {
    const adj = pick(rng, kit.adjs);
    const noun = pick(rng, kit.nouns);
    switch (phase) {
      case 'setup':
      case 'complication':
        candidates.push(`${adj} ${noun}`);
        break;
      case 'rising':
        candidates.push(`The ${noun} at ${locShort}`);
        break;
      case 'midpoint':
        candidates.push(`What the ${noun} Kept`);
        break;
      case 'darknight':
        candidates.push(`The ${adj} Hour`);
        break;
      case 'climax':
        candidates.push(`The ${adj} ${noun}`);
        break;
      case 'resolution':
        candidates.push(`After the ${noun}`);
        break;
      default:
        candidates.push(`${adj} ${noun}`);
    }
  }
  for (const title of candidates) {
    if (!used.has(title.toLowerCase())) {
      used.add(title.toLowerCase());
      return title;
    }
  }
  // Extremely long books can exhaust the short pools; fall back to a numbered variant.
  const base = candidates[candidates.length - 1] || `Chapter ${used.size + 1}`;
  let n = 2;
  let title = `${base} (${n})`;
  while (used.has(title.toLowerCase())) {
    n += 1;
    title = `${base} (${n})`;
  }
  used.add(title.toLowerCase());
  return title;
}

// ---------------------------------------------------------------------------
// Demo chapter prose
// ---------------------------------------------------------------------------

export function parseDemoLocations(text: string): Array<{ name: string; details: string }> {
  return locationLinesFromText(text);
}

function locationForChapter(locationCount: number, chapterNumber: number, total: number): number {
  if (locationCount <= 1) return 0;
  if (chapterNumber <= 1) return 0;
  if (chapterNumber >= total) return Math.min(1, locationCount - 1);
  const progress = (chapterNumber - 1) / Math.max(1, total - 1);
  return Math.min(locationCount - 1, Math.floor(progress * locationCount));
}

function lastSentenceOf(text: string): string {
  const cleaned = (text || '').trim();
  if (!cleaned) return '';
  const paragraphs = cleaned.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const lastParagraph = paragraphs[paragraphs.length - 1] || cleaned;
  const sentences = lastParagraph.match(/[^.!?…]+[.!?…]+["”']?/g);
  let last = (sentences && sentences.length ? sentences[sentences.length - 1] : lastParagraph).trim();
  if (last.length > 190) last = last.slice(0, 187).trimEnd() + '…';
  return last;
}

function physicalStateFor(n: number, total: number, phase: DemoPhase): string {
  if (n === 1) return 'shaken but steady, with a scraped forearm from the alley';
  if (n >= total) return 'exhausted but standing, with a fresh cut above one eyebrow';
  const group = phaseGroup(phase);
  if (group === 'early') return 'tired but upright, with a dull ache in one shoulder';
  if (group === 'middle') return 'worn thin, with bruised knuckles and a racing pulse';
  return 'aching all over, with a split lip and stubborn balance';
}

function emotionalStateFor(phase: DemoPhase): string {
  const group = phaseGroup(phase);
  if (group === 'early') return 'guarded and restless';
  if (group === 'middle') return 'shaken and suspicious';
  if (group === 'late') return 'frightened but resolute';
  return 'raw but steady';
}

function companionLines(role: CharacterRole, kit: GenreKit, rng: () => number): { line: string; gesture: string } {
  if (role === 'antagonist') {
    return {
      line: pick(rng, [
        'You mistake patience for weakness.',
        'I can afford to wait. Can you?',
        'Every door you open was built by someone like me.',
        'You think the truth is on your side. It is only on the side of whoever survives to tell it.',
      ]),
      gesture: pick(rng, ['folding both hands behind their back', 'tilting their head as if studying a ledger', 'smiling without warmth']),
    };
  }
  if (role === 'supporting') {
    return {
      line: pick(rng, [
        'The record does not care what we hope is true.',
        'Sound carries farther than sense in this place.',
        'There is a difference between knowing and being able to prove it.',
        'Do not touch anything you cannot name.',
      ]),
      gesture: pick(rng, ['lowering their voice to barely a breath', 'straightening a cuff that did not need straightening', 'glancing toward the nearest exit']),
    };
  }
  return {
    line: pick(rng, [
      'You know this ends with us running.',
      'I counted two exits and did not like either of them.',
      'If we are wrong about this, I am blaming you.',
      'Tell me the plan again, but this time pretend we survive it.',
    ]),
    gesture: pick(rng, ['bouncing once on their heels', 'checking the street over one shoulder', 'grinning as if the danger were a shared joke']),
  };
}

export function generateDemoChapter(context: ChapterContext): string {
  const kit = getKit(context.project.genre);
  const bs = context.chapter.beatSheet;
  const pov =
    context.activeCharacters.find((c) => c.name === context.chapter.povCharacter) ||
    context.activeCharacters.find((c) => c.role === 'protagonist') ||
    context.activeCharacters[0];
  if (!bs || !pov) return '';

  const rng = mulberry32(hashString(`${context.project.title}|${context.chapter.number}|prose|${context.project.pov}|${context.project.tense}`));
  const firstPerson = context.project.pov === '1st';
  const past = context.project.tense === 'past';

  const pFirst = first(pov.name);
  // Use the first name in narration; the full name still appears in memory and prompts.
  const P = firstPerson ? 'I' : pFirst;
  const Pobj = firstPerson ? 'me' : 'them';
  const Pposs = firstPerson ? 'my' : 'their';

  // Beat sheets are written with the protagonist's name. Localize it for first person.
  const localize = (text: string): string => {
    if (!firstPerson) return text;
    const name = escapeRegExp(pFirst);
    return text
      .replace(new RegExp(`\\b${name}'s\\b`, 'g'), 'my')
      .replace(new RegExp(`\\b${name}\\b`, 'g'), 'me');
  };

  const had = past ? 'had' : firstPerson ? 'have' : 'has';
  // Verbs with the viewpoint character as subject, and with any other singular subject.
  const was = past ? 'was' : firstPerson ? 'am' : 'is';
  const wasIt = past ? 'was' : 'is';
  const held = past ? 'held' : 'holds';
  const settled = past ? 'settled' : 'settles';
  const passed = past ? 'passed' : 'passes';
  const ended = past ? 'ended' : 'ends';
  const shifted = past ? 'had shifted' : 'has shifted';
  const fixed = past ? 'fixed' : firstPerson ? 'fix' : 'fixes';
  const took = past ? 'took' : firstPerson ? 'take' : 'takes';
  const steadied = past ? 'steadied' : firstPerson ? 'steady' : 'steadies';
  const feltVerb = past ? 'felt' : firstPerson ? 'feel' : 'feels';
  const letOut = past ? 'let out' : firstPerson ? 'let out' : 'lets out';
  const hadBeen = past ? 'had been' : 'has been';
  const said = past ? 'said' : firstPerson ? 'say' : 'says';
  const saidComp = past ? 'said' : 'says';
  const did = past ? 'did' : firstPerson ? 'do' : 'does';
  const went = past ? 'went' : 'goes';
  const looked = past ? 'looked' : 'looks';
  const breathed = past ? 'breathed' : firstPerson ? 'breathe' : 'breathes';
  const satVerb = past ? 'sat' : 'sits';

  const locations = parseDemoLocations(context.storyBible.geographyAndLocations).map((l) => l.name);
  const locPool = locations.length ? locations : [...kit.locNames];
  const location = locPool[locationForChapter(locPool.length, context.chapter.number, context.chapter.totalChapters)] || locPool[0];
  const loc2 = locPool[1] || locPool[0];

  const companions = context.activeCharacters.filter((c) => c.id !== pov.id && c.isAlive);
  const companionFirsts = new Set(companions.map((c) => first(c.name).toLowerCase()));
  const paragraphs: string[] = [];

  // 1. Seamless handoff from the previous chapter's final line.
  const previousTail = context.previousChapter?.final_600_words?.trim();
  if (previousTail) {
    const lastLine = lastSentenceOf(previousTail);
    paragraphs.push(
      `The moment before still clung to ${Pobj}: ${lastLine} Now ${location} pressed in around ${Pobj}. The air carried ${pick(rng, kit.smells)}. Somewhere close, ${pick(rng, kit.sounds)}.`,
    );
  } else {
    paragraphs.push(
      `${location} had a way of making a stranger feel watched. The air carried ${pick(rng, kit.smells)}. Somewhere close, ${pick(rng, kit.sounds)}.`,
    );
  }

  // 2. Ground the POV character in their latest persisted state.
  const physical = pov.currentPhysicalState || 'alert and a little worn from the day';
  const emotional = pov.currentEmotionalState || 'guarded and restless';
  let stateParagraph = `${P} ${was} ${lowerFirst(physical)}. ${P} ${was} also ${lowerFirst(emotional)}.`;
  const knowledge = pov.currentKnowledge.length ? localize(pov.currentKnowledge[pov.currentKnowledge.length - 1]) : '';
  if (knowledge) {
    stateParagraph += ` One fact ${satVerb} heavy in ${Pposs} mind: ${sentence(lowerFirst(knowledge))}`;
  }
  if (pov.inventory.length) {
    const item = pov.inventory[pov.inventory.length - 1];
    stateParagraph += ` The ${lowerFirst(localize(item))} ${past ? 'stayed' : 'stays'} close, a reminder of how much ${P} ${had} changed.`;
  }
  paragraphs.push(stateParagraph);

  // 3. Dramatize every scene beat.
  bs.beats.forEach((beat, index) => {
    const comp = companions.length ? companions[index % companions.length] : null;
    const compFirst = comp ? first(comp.name) : '';
    const goal = lowerFirst(stripEnd(localize(beat.goal)));
    const conflict = lowerFirst(stripEnd(localize(beat.conflict)));
    const outcome = lowerFirst(stripEnd(localize(beat.outcome)));

    const goalFrames = [
      `${P} ${had} one clear aim: ${goal}. ${capitalizeFirst(pick(rng, kit.sights))}.`,
      `The next move ${wasIt} simple enough on its face: ${goal}. ${capitalizeFirst(pick(rng, kit.sights))}.`,
      `${P} ${fixed} ${Pposs} attention on a single task: ${goal}. ${capitalizeFirst(pick(rng, kit.sights))}.`,
    ];
    let goalParagraph = goalFrames[index % goalFrames.length];
    if (comp) {
      goalParagraph += ` ${compFirst} ${wasIt} already there, ${pick(rng, ['keeping pace without being asked', 'watching the street with open suspicion', 'checking the exits before saying a word'])}.`;
    }
    paragraphs.push(goalParagraph);

    // Dialogue and subtext, using each character's distinct voice.
    if (comp) {
      const spoken = companionLines(comp.role, kit, rng);
      let reply = '';
      if (comp.role === 'antagonist') {
        reply = `${P} ${did} not look away. "I am not here to be patient," ${P} ${said}.`;
      } else if (comp.role === 'supporting') {
        reply = `"Then help me name it," ${P} ${said}.`;
      } else {
        reply = `"Then keep up," ${P} ${said}.`;
      }
      const spokenLine = spoken.line.replace(/\.$/, ',');
      paragraphs.push(`"${spokenLine}" ${compFirst} ${saidComp}, ${spoken.gesture}. ${reply}`);
    } else {
      paragraphs.push(`"I know what I saw," ${P} ${said} to the empty ${location}. The words ${past ? 'came back' : 'come back'} without an answer.`);
    }

    const conflictFrames = [
      `The plan ${held} for only a breath. Then everything narrowed to one obstacle: ${conflict}. ${capitalizeFirst(pick(rng, kit.sounds))}.`,
      `For a moment, it ${past ? 'worked' : 'works'}. Then the day ${past ? 'turned' : 'turns'} on a single fact: ${conflict}. ${capitalizeFirst(pick(rng, kit.sights))}.`,
    ];
    let conflictParagraph = conflictFrames[index % conflictFrames.length];
    conflictParagraph += ` ${P} ${feltVerb} something old stir in ${Pobj}: the habit of someone who ${lowerFirst(stripEnd(pov.fatalFlaw))}.`;
    if (comp) {
      conflictParagraph += ` Beside ${Pobj}, ${compFirst} ${went} still, ${pick(rng, ['one hand closing around nothing', 'eyes fixed on the nearest way out', 'breathing carefully through the nose'])}.`;
    }
    paragraphs.push(conflictParagraph);

    const outcomeFrames = [
      `When the dust ${settled}, the balance ${shifted}: ${outcome}. ${capitalizeFirst(pick(rng, kit.sounds))}. ${P} ${letOut} a breath that ${hadBeen} trapped behind ${Pposs} ribs.`,
      `After the moment ${passed}, there ${wasIt} no undoing it: ${outcome}. ${capitalizeFirst(pick(rng, kit.sights))}. ${P} ${took} stock of what ${P} ${had} left.`,
    ];
    paragraphs.push(outcomeFrames[index % outcomeFrames.length]);
  });

  // 4. Close on the planned hook so the next chapter can pick it up cleanly.
  paragraphs.push(`${P} ${took} one slow breath and ${steadied} ${Pposs} nerve. ${bs.ending_hook}`);

  // Avoid unused warnings for helpers kept for future templates.
  void companionFirsts;
  void loc2;
  void ended;

  return paragraphs.join('\n\n');
}

// ---------------------------------------------------------------------------
// Demo continuity audit
// ---------------------------------------------------------------------------

export interface DemoAuditInput {
  content: string;
  povCharacter: string;
  povMode: string;
  targetWords: number;
}

export function demoAudit(input: DemoAuditInput): {
  passed: boolean;
  issues: Array<{
    severity: 'critical' | 'minor';
    category: 'plot_hole' | 'character_knowledge' | 'timeline' | 'world_rule' | 'tone';
    quote: string;
    explanation: string;
    suggested_fix: string;
  }>;
} {
  const issues: Array<{
    severity: 'critical' | 'minor';
    category: 'plot_hole' | 'character_knowledge' | 'timeline' | 'world_rule' | 'tone';
    quote: string;
    explanation: string;
    suggested_fix: string;
  }> = [];
  const content = (input.content || '').trim();
  const words = wordCount(content);
  const povFirst = first(input.povCharacter);
  if (!content) {
    issues.push({
      severity: 'critical',
      category: 'plot_hole',
      quote: '',
      explanation: 'The chapter is empty, so no story events take place.',
      suggested_fix: 'Draft the chapter from the beat sheet before finalizing.',
    });
  } else {
    const firstPerson = input.povMode === '1st';
    if (!firstPerson && povFirst && !content.toLowerCase().includes(povFirst.toLowerCase())) {
      issues.push({
        severity: 'critical',
        category: 'character_knowledge',
        quote: content.slice(0, 120),
        explanation: `The viewpoint character ${input.povCharacter} never appears on the page, so the chapter loses its point of view.`,
        suggested_fix: `Anchor the opening and closing in ${povFirst}'s senses and choices.`,
      });
    }
    if (words < 450) {
      issues.push({
        severity: 'minor',
        category: 'tone',
        quote: content.slice(0, 120),
        explanation: `At ${words} words, the draft is far below the ${input.targetWords}-word target and may feel compressed.`,
        suggested_fix: 'Expand the scene beats with sensory detail and dialogue.',
      });
    }
  }
  return { passed: !issues.some((i) => i.severity === 'critical'), issues };
}

// ---------------------------------------------------------------------------
// Demo memory extraction
// ---------------------------------------------------------------------------

export interface DemoMemoryInput {
  project: { title: string; genre: string; subGenre: string; tone: string; pov: string; tense: string };
  storyBible: { geographyAndLocations: string };
  beatSheet: ChapterBeatSheet;
  chapterNumber: number;
  totalChapters: number;
  characters: Character[];
  threads: PlotThread[];
  loreTitles: string[];
  content: string;
  nextBeatSheet?: ChapterBeatSheet | null;
}

export function demoMemoryExtraction(input: DemoMemoryInput): MemoryExtraction {
  const kit = getKit(input.project.genre);
  const bs = input.beatSheet;
  const n = input.chapterNumber;
  const total = input.totalChapters;
  const phase = phaseForChapter(n, total);
  const group = phaseGroup(phase);
  const pFirst = first(bs.pov_character);
  const pov = input.characters.find((c) => c.name === bs.pov_character) || input.characters.find((c) => c.role === 'protagonist');
  const ant = input.characters.find((c) => c.role === 'antagonist');
  const lowContent = input.content.toLowerCase();
  // Follow the object the chapter prose actually uses, rather than the kit's first motif.
  const objIdx = kit.objects.findIndex((o) => lowContent.includes(o.toLowerCase()));
  const objBase = objIdx >= 0 ? objIdx : 0;
  const storyObj = kit.objects[objBase];
  const secondObj = kit.objects[(objBase + 1) % kit.objects.length];

  const locations = parseDemoLocations(input.storyBible.geographyAndLocations).map((l) => l.name);
  const locPool = locations.length ? locations : [...kit.locNames];
  const location = locPool[locationForChapter(locPool.length, n, total)] || locPool[0];

  const characterUpdates: CharacterUpdate[] = [];
  const updatesById = new Map<string, CharacterUpdate>();
  const addUpdate = (u: CharacterUpdate) => {
    characterUpdates.push(u);
    if (u.character_id) updatesById.set(u.character_id, u);
  };

  if (pov) {
    const addItems: string[] = [];
    if (n === 1) addItems.push(storyObj);
    const mid = midpointOf(total);
    if (mid !== null && n === mid) addItems.push(secondObj);

    const relationships = input.characters
      .filter((c) => c.id !== pov.id)
      .map((c) => {
        let relationship: string;
        if (c.role === 'antagonist') {
          relationship =
            group === 'early'
              ? 'adversary — a name that makes every room go quiet'
              : group === 'middle'
                ? 'adversary — fear now mixed with a strange respect'
                : group === 'late'
                  ? 'adversary — the gap between them is closing'
                  : 'defeated rival — the threat is over, the lesson is not';
        } else if (c.role === 'supporting') {
          relationship =
            group === 'early'
              ? 'uneasy ally — growing trust'
              : group === 'final'
                ? 'ally — the keeper who chose the truth'
                : 'ally — a steady hand in the archive';
        } else {
          relationship =
            group === 'early'
              ? 'trusted ally — the one person who keeps showing up'
              : group === 'final'
                ? 'partner — trust built in the open, not in the dark'
                : 'ally and fellow conspirator — trust tested by the secret';
        }
        return { name: c.name, relationship };
      });

    const lastOutcome = bs.beats[bs.beats.length - 1]?.outcome || bs.ending_hook;
    addUpdate({
      character_id: pov.id,
      name: pov.name,
      location,
      physical_state: physicalStateFor(n, total, phase),
      emotional_state: emotionalStateFor(phase),
      inventory: { add: addItems, remove: [] },
      relationships,
      new_knowledge_gained: [sentence(lastOutcome)],
      is_alive: true,
    });
  }

  for (const character of input.characters) {
    if (pov && character.id === pov.id) continue;
    const cf = first(character.name).toLowerCase();
    const mentioned = lowContent.includes(cf);
    if (!mentioned) continue;
    addUpdate({
      character_id: character.id,
      name: character.name,
      location,
      physical_state: character.currentPhysicalState || 'alert and unhurt',
      emotional_state: emotionalStateFor(phase),
      relationships: [],
      new_knowledge_gained: [],
      is_alive: true,
    });
  }

  // Lore entries: locations and an event milestone.
  const newLore: NewLore[] = [];
  const existingTitles = new Set(input.loreTitles.map((t) => t.toLowerCase()));
  const addLore = (category: LoreCategory, title: string, details: string) => {
    if (existingTitles.has(title.toLowerCase())) return;
    existingTitles.add(title.toLowerCase());
    newLore.push({ category, title, details });
  };

  if (n === 1) {
    for (const item of locationLinesFromText(input.storyBible.geographyAndLocations)) {
      addLore('location', item.name, item.details);
    }
    addLore(
      'object',
      titleCase(storyObj),
      `The object that draws ${pFirst} into the story's central conspiracy. It appears harmless and is treated as a serious threat by everyone who recognizes it.`,
    );
    addLore(
      'event',
      `The Discovery at ${location}`,
      `${pFirst} finds the ${storyObj} and takes the first irreversible step into the story.`,
    );
  }
  const mid = midpointOf(total);
  if (mid !== null && n === mid) {
    addLore('event', `The Turning at ${location}`, sentence(bs.beats[bs.beats.length - 1]?.outcome || bs.ending_hook));
  }
  if (n === total) {
    addLore(
      'event',
      ant ? `The Fall of ${ant.name}` : `The Last Record`,
      ant
        ? `${ant.name}'s authority ends when the buried truth is read aloud. The record passes into public hands.`
        : `The buried truth is read aloud, and the old order loses its hold on the record.`,
    );
  }

  // Resolve open threads that finish in this chapter, by title or planned target.
  const resolvedIds: string[] = [];
  for (const thread of input.threads) {
    const named = bs.plot_threads_resolved.some(
      (title) => title.trim().toLowerCase() === thread.title.trim().toLowerCase() || title === thread.id,
    );
    const due = thread.targetResolutionChapter === n && thread.status !== 'resolved';
    if ((named || due) && !resolvedIds.includes(thread.id)) resolvedIds.push(thread.id);
  }

  const summaryParts: string[] = [];
  bs.beats.forEach((beat, i) => {
    const lead = i === 0 ? `${pFirst}'s aim` : 'Next aim';
    summaryParts.push(`${lead}: ${beat.goal}. Obstacle: ${beat.conflict}. Result: ${beat.outcome}.`);
  });
  const chapterSummary = clampWords(summaryParts.join(' '), 150);

  const lastOutcome = bs.beats[bs.beats.length - 1]?.outcome || bs.ending_hook;
  const guideAdditions = [sentence(lastOutcome), sentence(bs.ending_hook)]
    .map((line) => line.trim().slice(0, 300))
    .filter((line, index, list) => line && list.indexOf(line) === index)
    .slice(0, 5);
  const nextSeed = input.nextBeatSheet
    ? sentence(
        `At the end of Chapter ${n}, ${pFirst}'s last step was this: ${stripEnd(lastOutcome)}. Chapter ${n + 1} ("${input.nextBeatSheet.title}") must open with: ${input.nextBeatSheet.beats[0]?.goal || input.nextBeatSheet.ending_hook}.`,
      ).slice(0, 600)
    : '';

  return {
    chapter_summary: chapterSummary,
    timeline_marker: bs.timeline_marker,
    character_updates: characterUpdates,
    new_lore: newLore,
    plot_threads_opened: [],
    plot_threads_resolved: resolvedIds,
    guide_additions: guideAdditions,
    next_chapter_seed: nextSeed,
  };
}

// ---------------------------------------------------------------------------
// Demo inline edit commands
// ---------------------------------------------------------------------------

const SYNONYMS: Array<[RegExp, string]> = [
  [/\bwalked\b/gi, 'moved'],
  [/\blooked\b/gi, 'glanced'],
  [/\bsaid quietly\b/gi, 'murmured'],
  [/\bsuddenly\b/gi, ''],
  [/\bvery\b/gi, ''],
  [/\bbegan to\b/gi, ''],
  [/\bseemed to\b/gi, ''],
  [/\ba little bit\b/gi, ''],
  [/\bin order to\b/gi, 'to'],
  [/\bjust then\b/gi, 'then'],
];

const TONE_FLAVOR: Array<[string, string]> = [
  ['dark', 'The dark did not care who deserved better.'],
  ['gritt', 'The dark did not care who deserved better.'],
  ['suspens', 'Every small sound arrived a half-second too late, and none of them felt safe.'],
  ['tense', 'Every small sound arrived a half-second too late, and none of them felt safe.'],
  ['lyric', 'The light moved like something remembering how to be gentle.'],
  ['atmos', 'The light moved like something remembering how to be gentle.'],
  ['witty', 'It was, all things considered, a spectacularly bad time to be right.'],
  ['fast', 'There was no time to dress the moment up; it had to be survived.'],
  ['epic', 'The moment felt older than any of them, as if history had been waiting in the doorway.'],
  ['sweep', 'The moment felt older than any of them, as if history had been waiting in the doorway.'],
  ['cozy', 'For one warm breath, the world felt small enough to hold.'],
  ['warm', 'For one warm breath, the world felt small enough to hold.'],
  ['hope', 'Somewhere under the fear, something stubborn and bright refused to go out.'],
  ['melanch', 'The silence after the words held all the shape of what could not be said.'],
  ['sad', 'The silence after the words held all the shape of what could not be said.'],
];

export function demoInlineEdit(input: {
  action: DemoInlineAction;
  selectedText: string;
  tone?: string;
  genre?: string;
}): string {
  const selected = (input.selectedText || '').trim();
  const kit = getKit(input.genre || 'Literary Fiction');
  const rng = mulberry32(hashString(`${input.action}|${selected}|${input.tone || ''}`));
  const sight = pick(rng, kit.sights);
  const sound = pick(rng, kit.sounds);
  const smell = pick(rng, kit.smells);

  if (input.action === 'rewrite') {
    let text = selected;
    for (const [pattern, replacement] of SYNONYMS) {
      text = text.replace(pattern, replacement);
    }
    text = text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim();
    return `${text}\n\n${capitalizeFirst(sight)}. ${capitalizeFirst(sound)}.`;
  }

  if (input.action === 'expand') {
    return `${selected}\n\n${capitalizeFirst(sight)}. The air carried ${smell}, and somewhere close ${sound}. A long moment passed in which nobody spoke; then the smallest sound seemed to fill the whole space. Every choice in the room grew heavier by a breath.`;
  }

  if (input.action === 'deepen-dialogue') {
    return `${selected}\n\nA pause moved between them, longer than the words deserved. When the answer came, it was quieter than before — and far more dangerous. ${capitalizeFirst(sight)}. Neither of them looked away first.`;
  }

  if (input.action === 'fix-pacing') {
    const sentences = selected.match(/[^.!?…]+[.!?…]+["”']?/g) || [selected];
    const rebuilt: string[] = [];
    let changed = false;
    for (const raw of sentences) {
      const s = raw.trim();
      const words = s.split(/\s+/).length;
      if (words > 24 && /, (and|but|yet|so) /i.test(s)) {
        const parts = s.split(/, (and|but|yet|so) /i);
        let out = parts[0].trim();
        for (let i = 1; i + 1 < parts.length; i += 2) {
          const conj = parts[i].toLowerCase();
          const rest = parts[i + 1].trim();
          changed = true;
          if (conj === 'and' || conj === 'so') out += `. ${capitalizeFirst(rest)}`;
          else out += `. ${capitalizeFirst(conj)} ${rest}`;
        }
        rebuilt.push(out);
      } else if (words > 24 && s.includes('; ')) {
        changed = true;
        const [a, b] = s.split('; ');
        rebuilt.push(`${a.trim()}. ${capitalizeFirst(b.trim())}`);
      } else {
        rebuilt.push(s);
      }
    }
    let result = rebuilt.join(' ');
    if (!changed) {
      const m = result.match(/^([^.!?…]+[.!?…]+["”']?)\s+(.+)$/);
      if (m) result = `${m[1].trim()}\n\n${m[2].trim()}`;
      else result = `${result.trim()} ${capitalizeFirst(pick(rng, ['Then the moment broke.', 'Nothing stayed still for long.', 'The next breath changed the room.']))}`;
    }
    return result.trim();
  }

  // change-tone
  const tone = (input.tone || 'more suspenseful').toLowerCase();
  const flavor = (TONE_FLAVOR.find(([needle]) => tone.includes(needle)) || [
    '',
    'The air in the room changed, and everyone felt it.',
  ])[1];
  let text = selected;
  for (const [pattern, replacement] of SYNONYMS) text = text.replace(pattern, replacement);
  text = text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim();
  return `${text}\n\n${flavor}`;
}

export function demoRevision(input: { content: string; issues: Array<{ quote: string }> }): {
  revised_passages: Array<{ quote: string; replacement: string; reason: string }>;
} {
  const content = (input.content || '').trim();
  const quote = (input.issues[0]?.quote || content.slice(0, 60)).trim();
  const safeQuote = quote.length >= 3 ? quote : content.slice(0, 60);
  const replacement = safeQuote.length >= 3 ? safeQuote : 'The scene resumed with a steadier hand.';
  return { revised_passages: [{ quote: safeQuote, replacement, reason: 'Demo pass: passage retained for review.' }] };
}
