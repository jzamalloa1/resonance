# Demo script

A 20-minute walk through Resonance for a brand team audience: from a raw data
drop to an approved, cited outreach plan, with the agent's work visible the
whole way. Each beat says what to do, what appears, and what to say. The
prompts are the app's own buttons where it has one, so you can click instead
of type.

## Before the room

1. `make dev`, then open **http://localhost:3000** (localhost, not 127.0.0.1:
   passkeys are bound to the host). Keep the terminal out of sight.
2. Sign in with a **fresh account** (Create an account, add a passkey when
   asked). A new account starts with no memories, datasets or reports, so
   every beat happens live. To rehearse again, make another account.
3. Warm the public-data cache once, the day before: run beats 1–2 on a
   rehearsal account. The first Texas pull of Part D prescribers takes a
   minute or two; after that `data/cache/` makes it instant.
4. Pick the mode in the top bar: **Quick** (Claude Sonnet 5.5) for a live
   room, **Deep** (Claude Opus 5.5, with its reasoning shown) when you have
   time. Timings below are Quick.
5. Dark theme reads best on a projector (sun/moon button, top bar). Turn on
   the **demo mask** (eye button) if doctor names shouldn't be on screen: they
   become NPI-only labels everywhere, exports included.

Measured in Quick on the bundled pack: the Texas map ~30 s, three background
state scans ~40 s, a formulary check in the browser ~55 s, a brand dashboard
~70 s, the report ~50 s. A conversation with the map, three background scans,
two more state maps and a formulary check came to about $1 (the cost meter is
in the top bar).

## The run

### 1. The drop lands (Data room)

- **Do:** Data room → **Load the Velarin demo pack**.
- **You'll see:** seven files arrive; each passes the **PHI shield** first.
  `pharmacy_followups.csv` is **blocked** (it carries patient-level rows, a
  trap on purpose); `call_notes.csv` is redacted; small cells (under 11) are
  flagged.
- **Say:** "Raw files go in, but patient identifiers never get past this
  point. The agents only ever see aggregates."

### 2. Where it resonates today (Explore)

- **Do:** **Analyze in Explore**, or on an empty map press **Map Velarin in
  Texas with the demo pack**.
- **You'll see:** the data steward profiles the files and asks, in the chat,
  to approve each file's **schema mapping** (its columns as geography, time,
  metric or entity; editable: approve as is). Then the
  map paints Texas ZIP areas by **Velarin resonance** (NBRx per diabetic
  adult, state = 100) with prescriber dots, and Mission Control shows the
  run: Graph, Lanes, Plan, Workspace, Console.
- **Say:** "Every step is on screen: which specialist is working, the files it
  writes in its sandbox, the commands it runs."
- **Show off:** a layer's **How this was made** link: the question, the file,
  the call that drew it.

### 3. Why it resonates

- **Do:** on the Focus tab, **Explain why it resonates (driver model)**.
- **You'll see:** the outcomes analyst fits the **driver model** (gradient
  boosting + SHAP) in the sandbox; the **weights sliders** move to the model's
  values and the Opportunity layer re-scores. The need-vs-resonance
  **quadrant** chart appears in the chat.
- **Do:** drag a weight slider: the map re-scores instantly, in the browser.
  Brush the quadrant's "high need, low resonance" corner: those areas light up
  on the map.
- **Say:** "Resonance tracks diabetes at 45–64, endocrinologist access and
  GLP-1 class openness. The model says how sure it is: cross-validated R²."

### 4. Drill into one area

- **Do:** click a bright ZIP area on the map.
- **You'll see:** the **Area** tab: its opportunity and resonance, need
  (diabetes, obesity, ages 45–64), people (Spanish at home, income,
  uninsured, Medicaid), access with real drive times to the nearest
  endocrinologists (drawn on the map), and the GLP-1 prescribers within
  10 miles.
- **Then ask:** "Give me a brief on this area."
- **You'll see:** the brief lands above the inspector, in the same tab, while
  the chat answers in a few lines with a link to it: the area card (it follows
  your weights), what drives its expected resonance, the label scope and the
  sources. Ask for another area and its brief replaces this one.

### 5. The rules (Memories)

- **Do:** type *"Remember: our label is adults 18+ with type 2 diabetes, and
  never plan patient outreach where there's no endocrinologist within 45
  minutes."*
- **You'll see:** a memory card for each rule, saved on the spot because your
  own message said "remember". Areas beyond 45 minutes are hatched and leave
  every ranking; LabelGuard now checks replies and drafts against the label.
- **Say:** "These aren't suggestions in a prompt. The app enforces them in the
  scoring, and they're editable on the Memories page."

### 6. Where to focus, and the plan

- **Do:** Focus tab → **Propose focus areas**.
- **You'll see:** the **Focus board** with each proposed area and its
  prescribers, outlined on the map. Approve them (drop one to show the
  choice is yours).
- **Do:** **Plan channels and budget** (a $750k year), then **Export the
  prescriber target list**.
- **You'll see:** the channel mix with fitted response curves and a **budget
  slider** that reallocates with diminishing returns; saturation warnings;
  an XLSX target list.

### 7. A dashboard on the fly

- **Do:** *"Build a brand performance dashboard for Velarin in Texas."*
- **You'll see:** tiles stream onto a grid: NBRx trend with a forecast band,
  the hub funnel Sankey, share by specialty, the quadrant, a mini-map. Drag
  and resize a tile; the agent sees your edit. Every version is kept
  (Dashboards page).

### 8. Other states, in the background

- **Do:** ⌘K → **Scan other states in the background**.
- **You'll see:** three jobs in the **jobs tray** (top bar) running while you
  keep talking; a toast as each finishes, then a cross-state comparison.
- **Do, meanwhile:** ⌘K → **Check formulary access in a browser**.
- **You'll see:** the access inspector drives a real browser on the Texas
  Medicaid formulary: live screenshots in the chat, then a filmstrip and a
  recording you can play. If a page needs a sign-in, it hands you the window.
- **Say:** "That's real public data, read the way an analyst would, with the
  evidence recorded."

### 9. The plan, written

- **Do:** *"Write the outreach focus plan for the brand team."*
- **You'll see:** the report streams onto the stage section by section: the
  map, the driver model, the channel plan and the approved areas as figures,
  every number cited to its dataset and vintage. Edit a sentence; rate a
  section; export **PDF** and **PowerPoint**.

### 10. Close: how it works

- **Do:** Mission Control → **History**: replay the last turn step by step.
  Then the rail: **How it works** (the live architecture diagrams) and
  **Skills** (the method the agent follows, with how often it read each).
- **Say:** "Nothing here is a mock-up: the diagrams are the ones the code is
  checked against, and the skills are the files the agent reads."

## If something goes wrong

| What | Do |
|---|---|
| The agent server restarted mid-demo | Background jobs show **lost** in the tray; ask again. Conversations themselves survive. |
| The formulary site is slow or down | Skip it; the scans in beat 8 carry the beat. |
| A reply shows "Part of this UI couldn't be shown." | Regenerate the reply. |
| The first map build is slow | The public-data cache is cold: see "Before the room", step 3. |
| PDF export fails | It needs Google Chrome installed; the PowerPoint export doesn't. |
| A passkey prompt doesn't appear | You're on 127.0.0.1: use localhost. |

Synthetic brand data built from real public data (CMS, CDC, Census). Not
medical advice.
