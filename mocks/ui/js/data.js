/* Fake data for the UI mock. Nothing here is real; no backend is called.
   3 bundles, 40 pages (32 + 8 + 0), nested folders, one long page with rich
   frontmatter, one raw/ source, a viewer-only bundle and an empty personal bundle. */
(function () {
  "use strict";

  const ME = { name: "Jordan Blake", email: "jordan@northwind.example", initials: "JB", installAdmin: true };

  const BUNDLES = [
    {
      id: "leadership", name: "Leadership", role: "admin", personal: false,
      description: "Decisions, people, projects and processes for the leadership team.",
      audience: "The leadership team (9 people)",
    },
    {
      id: "sales", name: "Sales playbook", role: "viewer", personal: false,
      description: "How we sell: the playbook, call scripts, objections and key accounts.",
      audience: "Everyone in sales and customer success",
    },
    {
      id: "my-notes", name: "My notes", role: "admin", personal: true,
      description: "Your personal bundle. It's company property and private like a work inbox: an install admin can give someone access or export it, and each time is recorded in the install's audit log.",
      audience: "Only you",
    },
  ];

  // ── Page builders ────────────────────────────────────────────────────────
  const fmBasic = (type, title, description, extra) => [
    ["type", type],
    ["title", title],
    ["description", description],
    ["tags", extra.tags || [type]],
    ...(extra.aliases ? [["aliases", extra.aliases]] : []),
    ["sources", extra.sources || [{ resource: "session:" + (extra.at || "2026-11-20") }]],
    ["generated", { by: extra.by || "claude", at: extra.at || "2026-11-20" }],
  ];

  const link = (path, text) => `<a href="${path}">${text}</a>`;

  function personBody(p) {
    return `<p>${p.intro}</p>
<h2>Role</h2><p>${p.role}</p>
<h2>Works on</h2><ul>${p.works.map((w) => `<li>${w}</li>`).join("")}</ul>
<h2>How to work with ${p.first}</h2><ul>${p.tips.map((t) => `<li>${t}</li>`).join("")}</ul>`;
  }
  function decisionBody(d) {
    return `<h2>Decision</h2><p>${d.decision}</p>
<h2>Why</h2><ul>${d.why.map((w) => `<li>${w}</li>`).join("")}</ul>
<h2>What changes</h2><p>${d.change}</p>
<p class="small">Decided ${d.when}. ${d.who}</p>`;
  }
  function meetingBody(m) {
    return `<p>Weekly leadership meeting, ${m.date}. Filed from the recording by the scheduled task.</p>
<h2>Decisions</h2><ul>${m.decisions.map((x) => `<li>${x}</li>`).join("")}</ul>
<h2>Actions</h2><ul>${m.actions.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  }
  function processBody(p) {
    return `<p>${p.intro}</p><h2>Steps</h2><ol>${p.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
${p.note ? `<blockquote><p>${p.note}</p></blockquote>` : ""}`;
  }
  function refBody(r) {
    return r.paras.map((x) => (x.startsWith("<") ? x : `<p>${x}</p>`)).join("\n");
  }

  const L = []; // Leadership pages
  const add = (arr, path, kind, title, description, body, extra) =>
    arr.push({ path, title, description, kind, body, fm: (extra && extra.fm) || fmBasic(kind, title, description, extra || {}), needsFix: !!(extra && extra.needsFix) });

  // Root pages
  add(L, "memory/company-overview.md", "reference", "Company overview", "What Northwind does, who we sell to and how we're organised.",
    refBody({ paras: [
      "Northwind makes scheduling software for clinics and small hospitals. We sell to practice managers, and the product is used every day by front-desk staff.",
      "<h2>Teams</h2><ul><li>Product and engineering, led by " + link("memory/people/sam-lee.md", "Sam Lee") + "</li><li>Sales, led by " + link("memory/people/ana-ruiz.md", "Ana Ruiz") + "</li><li>Operations, led by " + link("memory/people/priya-shah.md", "Priya Shah") + "</li></ul>",
      "<h2>Where we are</h2><p>Two offices (Lisbon and Berlin), 84 people, about 1,900 paying clinics.</p>",
    ] }), { at: "2026-10-02" });
  add(L, "memory/pricing.md", "reference", "Pricing", "Current plans, prices and the discount rules sales may use without asking.",
    refBody({ paras: [
      "We have three plans. Prices are per clinic location, per month, billed annually since " + link("memory/decisions/2025/move-to-annual-billing.md", "the move to annual billing") + ".",
      "<div class=\"table-wrap\"><table><thead><tr><th>Plan</th><th>Price</th><th>Seats</th></tr></thead><tbody><tr><td>Starter</td><td>€59</td><td>3</td></tr><tr><td>Practice</td><td>€149</td><td>15</td></tr><tr><td>Group</td><td>Quoted</td><td>Unlimited</td></tr></tbody></table></div>",
      "<h2>Discounts</h2><p>Up to 10% for a two-year term without approval. Anything more goes to Ana.</p>",
    ] }), { at: "2026-11-30", aliases: ["Price list"] });
  add(L, "memory/glossary.md", "reference", "Glossary", "Words we use internally and what they mean.",
    refBody({ paras: [
      "<ul><li><strong>Location</strong>: one physical clinic site. The unit we price on.</li><li><strong>Front desk</strong>: the people who book patients. Our daily users.</li><li><strong>Atlas</strong>: the self-serve tier, launching Q1 2027.</li><li><strong>Harbor</strong>: the move of our hosting to the EU region.</li></ul>",
    ] }), { at: "2026-09-14" });

  // decisions/2025, decisions/2026
  const decisions = [
    ["2025/move-to-annual-billing", "Move to annual billing", "From April 2025 new customers pay yearly; monthly stays for existing ones.", "New customers are billed annually. Existing monthly customers keep monthly billing until they change plan.", ["Cash flow: churn on monthly plans was 3× annual.", "Most competitors bill annually."], "Sales quotes annual prices first. Finance sends a reminder 30 days before renewal.", "on 12 March 2025", "Ana and Priya proposed it; agreed at the leadership offsite."],
    ["2025/open-berlin-office", "Open a Berlin office", "We open a small office in Berlin for the DACH sales team.", "Lease a 20-desk office in Berlin from September 2025.", ["Six of our ten largest prospects are in Germany.", "Hiring German-speaking sales staff in Lisbon was slow."], "DACH sales moves to Berlin. Travel budget for Lisbon–Berlin is set in the expense policy.", "on 3 June 2025", "Agreed by the leadership team."],
    ["2025/drop-legacy-plan", "Drop the Legacy plan", "The Legacy plan closes to new customers and existing ones move by mid-2026.", "Stop selling Legacy. Move the remaining 140 clinics to Practice at their Legacy price for one year.", ["Legacy needs a separate code path.", "Support load per Legacy clinic is twice the average."], "Customer success contacts every Legacy clinic by March 2026.", "on 20 October 2025", "Sam proposed it."],
    ["2026/q1-hiring-freeze", "Q1 hiring freeze", "No new roles opened in Q1 2026 except two support hires already approved.", "Freeze new hiring from January to March 2026.", ["The Harbor migration ran over budget.", "We want a clean quarter before the Atlas launch."], "Open roles stay open; no new ones. Revisit at the April board meeting.", "on 8 December 2025", "Agreed at the leadership weekly."],
    ["2026/adopt-10x-wiki", "Adopt 10x Wiki", "Leadership keeps its shared knowledge in 10x Wiki instead of a shared drive folder.", "Use 10x Wiki for leadership notes, decisions and meeting records.", ["Our AI assistants can read and file into it.", "Every change is visible and can be undone."], "Meeting recordings are filed by the scheduled task. Drive keeps raw documents.", "on 2 December 2026", "Jordan proposed it."],
    ["2026/raise-starter-price", "Raise the Starter price", "Starter goes from €49 to €59 per location for new customers.", "Raise Starter to €59 for new customers from 1 November 2026.", ["Starter costs us more to support than Practice.", "Win rate held at €59 in the September test."], "The " + link("memory/pricing.md", "pricing page") + " is updated. Existing Starter customers keep €49 for 12 months.", "on 15 October 2026", "Ana proposed it."],
    ["2026/partner-program", "Start a partner program", "Resellers in Spain and Italy get 20% on the first year.", "Launch a reseller program with two partners in Spain and Italy.", ["We have no local sales in either country.", "Partners already sell to clinics."], "Ana owns the program. Review after two quarters.", "on 1 November 2026", "Ana and Jordan."],
  ];
  decisions.forEach(([p, title, desc, decision, why, change, when, who]) =>
    add(L, `memory/decisions/${p}.md`, "decision", title, desc, decisionBody({ decision, why, change, when, who }), { at: p.startsWith("2025") ? "2025-12-01" : "2026-11-28" }));

  // people/
  const people = [
    ["ana-ruiz", "Ana Ruiz", "Head of sales, joined 2025.", "Ana leads sales for Spain, Portugal and the DACH region from Lisbon.", "Owns pricing, discounts and the partner program. Reports to Jordan.", [link("memory/projects/atlas/atlas-launch-plan.md", "Atlas launch plan"), link("memory/decisions/2026/partner-program.md", "Partner program"), link("memory/pricing.md", "Pricing")], ["Prefers a short written proposal before a meeting.", "Approves discounts above 10% the same day if you send the deal size."]],
    ["sam-lee", "Sam Lee", "VP product and engineering.", "Sam runs product and engineering, about 40 people across both offices.", "Owns the roadmap and the Harbor migration.", [link("memory/projects/harbor/harbor-overview.md", "Harbor"), link("memory/projects/atlas/atlas-launch-plan.md", "Atlas")], ["Roadmap questions go in the Monday product review.", "Sam's AI files most of the product decisions here."]],
    ["priya-shah", "Priya Shah", "Head of operations and finance.", "Priya runs finance, people operations and the office in Berlin.", "Owns the budget, hiring approvals and the expense policy.", [link("memory/processes/expense-policy.md", "Expense policy"), link("memory/processes/hiring/offer-approval.md", "Offer approval")], ["Budget changes need a one-line reason.", "Out on Fridays."]],
    ["tom-becker", "Tom Becker", "Sales lead, DACH.", "Tom leads the Berlin sales team.", "Runs DACH pipeline and the German-language demo.", ["DACH pipeline", link("memory/decisions/2025/open-berlin-office.md", "Berlin office")], ["Best reached in the morning."]],
    ["lena-okafor", "Lena Okafor", "Head of customer success.", "Lena leads onboarding and support.", "Owns renewals, the Legacy migration and support quality.", [link("memory/decisions/2025/drop-legacy-plan.md", "Legacy migration"), link("memory/processes/onboarding.md", "Onboarding")], ["Ask before promising a customer a date."]],
    ["marco-vidal", "Marco Vidal", "Engineering manager, platform.", "Marco leads the platform team.", "Day-to-day lead on Harbor.", [link("memory/projects/harbor/harbor-migration.md", "Harbor migration plan")], ["Posts a migration update every Thursday."]],
    ["nina-park", "Nina Park", "Product marketing lead.", "Nina owns positioning and launch messaging.", "Writes the Atlas launch messaging.", [link("memory/projects/atlas/atlas-launch-plan.md", "Atlas launch plan"), link("memory/projects/atlas/research/competitor-scan.md", "Competitor scan")], ["Send her customer quotes; she collects them."]],
  ];
  people.forEach(([slug, name, desc, intro, role, works, tips]) =>
    add(L, `memory/people/${slug}.md`, "person", name, desc, personBody({ first: name.split(" ")[0], intro, role, works, tips }),
      { at: slug === "ana-ruiz" ? "2026-12-04" : "2026-11-12", sources: slug === "ana-ruiz" ? [{ resource: "raw/2026-12-02-atlas-kickoff-call.md" }, { resource: "session:2026-12-04" }] : undefined }));

  // projects/atlas (+ research/), projects/harbor
  add(L, "memory/projects/atlas/atlas-risks.md", "project", "Atlas risks", "What could delay or hurt the Atlas launch, and who is watching each risk.",
    refBody({ paras: [
      "<ul><li>Payment provider approval for self-serve takes longer than six weeks. Owner: Priya.</li><li>Starter customers move down to Atlas. Owner: Ana.</li><li>Support load from self-serve sign-ups. Owner: Lena.</li></ul>",
      "See also the " + link("memory/projects/atlas/old-risk-register.md", "old risk register") + ".",
    ] }), { at: "2026-12-01", needsFix: true });
  add(L, "memory/projects/atlas/atlas-weekly-notes.md", "meeting", "Atlas weekly notes", "Running notes from the Atlas launch stand-up.",
    refBody({ paras: ["<h2>2 December</h2><ul><li>Checkout flow is in review.</li><li>Pricing page copy due Friday.</li></ul>", "<h2>25 November</h2><ul><li>Agreed a soft launch in Portugal first.</li></ul>"] }), { at: "2026-12-02", by: "scheduled" });
  add(L, "memory/projects/atlas/research/customer-interviews.md", "reference", "Customer interviews", "What twelve small clinics told us about buying software on their own.",
    refBody({ paras: ["We spoke to twelve clinics with one or two locations in October 2026.", "<ul><li>Nine would buy with a card if they could try it first.</li><li>Price under €60 per month was \"no meeting needed\" for most.</li><li>All wanted the patient reminder feature in the cheapest plan.</li></ul>", "<blockquote><p>If I have to talk to a salesperson I'll put it off for a month.</p></blockquote>"] }), { at: "2026-10-30" });
  add(L, "memory/projects/atlas/research/competitor-scan.md", "reference", "Competitor scan", "How four competitors sell self-serve plans to small clinics.",
    refBody({ paras: ["Three of four offer a free trial; one offers a free plan with two seats.", "Typical entry price is €39 to €69 per location."] }), { at: "2026-10-18" });
  add(L, "memory/projects/harbor/harbor-overview.md", "project", "Harbor overview", "Moving our hosting to the EU region: why, scope and status.",
    refBody({ paras: ["Harbor moves all customer data to EU-only hosting by March 2027.", "Status: 60% of clinics moved. On track, over budget by 18%."] }), { at: "2026-11-21" });
  add(L, "memory/projects/harbor/harbor-migration.md", "process", "Harbor migration plan", "The order in which clinics move and how we tell them.",
    processBody({ intro: "Clinics move in waves of about 200, on Sunday nights.", steps: ["Email the practice manager 14 days ahead.", "Freeze configuration changes 24 hours ahead.", "Move the data and check bookings for the next 7 days.", "Send the done email on Monday morning."] }), { at: "2026-11-21" });

  // processes/ (+ hiring/)
  add(L, "memory/processes/hiring/interview-loop.md", "process", "Interview loop", "The four interviews every hire goes through and who runs them.",
    processBody({ intro: "Every role uses the same loop. The hiring manager picks the panel.", steps: ["Screen call (30 minutes, recruiter).", "Skills interview (60 minutes, team).", "Case or work sample (90 minutes).", "Values conversation (45 minutes, a leader from another team)."] }), { at: "2026-08-02" });
  add(L, "memory/processes/hiring/offer-approval.md", "process", "Offer approval", "Who approves an offer and how fast.",
    processBody({ intro: "Offers within the band need the hiring manager and Priya.", steps: ["Hiring manager drafts the offer in the HR system.", "Priya approves within two working days.", "Above the band: Jordan approves as well."], note: "During the Q1 freeze, only already-approved roles get offers." }), { at: "2026-08-02" });
  add(L, "memory/processes/onboarding.md", "process", "Customer onboarding", "The first 30 days of a new clinic, step by step.",
    processBody({ intro: "Onboarding is led by customer success.", steps: ["Kick-off call within 2 working days of signing.", "Import patients and calendars.", "Front-desk training (two sessions).", "Check-in call at day 30."] }), { at: "2026-09-10" });
  add(L, "memory/processes/expense-policy.md", "process", "Expense policy", "What you can spend without asking, and how to claim it.",
    processBody({ intro: "Spend company money as if it were your own.", steps: ["Up to €100: just keep the receipt.", "€100 to €1,000: ask your manager first.", "Above €1,000: ask Priya first.", "Claim within 30 days in the expenses app."] }), { at: "2026-07-01" });
  add(L, "memory/processes/board-meeting-prep.md", "process", "Board meeting prep", "How we prepare the quarterly board pack.",
    processBody({ intro: "The pack goes to the board seven days before the meeting.", steps: ["Each leader sends their page 14 days ahead.", "Priya builds the numbers.", "Jordan writes the letter.", "Review together 9 days ahead."] }), { at: "2026-09-30" });

  // meetings/
  add(L, "memory/meetings/2026-12-01-leadership-weekly.md", "meeting", "Leadership weekly, 1 December", "Atlas pricing, Berlin office lease, Q1 plans.",
    meetingBody({ date: "1 December 2026", decisions: ["Atlas launches at €39 per location, monthly.", "Renew the Berlin lease for two years."], actions: ["Ana: final Atlas pricing page by 8 December.", "Priya: sign the Berlin lease."] }), { at: "2026-12-01", by: "scheduled" });
  add(L, "memory/meetings/2026-11-24-leadership-weekly.md", "meeting", "Leadership weekly, 24 November", "Harbor budget, partner program, hiring.",
    meetingBody({ date: "24 November 2026", decisions: ["Accept the Harbor overrun up to 20%."], actions: ["Sam: weekly Harbor cost report.", "Ana: sign the second partner."] }), { at: "2026-11-24", by: "scheduled" });
  add(L, "memory/meetings/2026-11-17-leadership-weekly.md", "meeting", "Leadership weekly, 17 November", "Board pack, Legacy migration status.",
    meetingBody({ date: "17 November 2026", decisions: ["Board pack goes out on 4 December."], actions: ["Lena: Legacy migration numbers for the pack."] }), { at: "2026-11-17", by: "scheduled" });

  // The long page with rich frontmatter.
  const LONG_PATH = "memory/projects/atlas/atlas-launch-plan.md";
  L.push({
    path: LONG_PATH, kind: "project", title: "Atlas launch plan",
    description: "How and when we launch Atlas, the self-serve tier: dates, owners, pricing, risks and what we decided along the way.",
    fm: [
      ["type", "project"],
      ["title", "Atlas launch plan"],
      ["description", "How and when we launch Atlas, the self-serve tier: dates, owners, pricing, risks and what we decided along the way."],
      ["tags", ["project", "active", "launch", "atlas"]],
      ["aliases", ["Atlas GTM plan", "Self-serve launch"]],
      ["status", "active"],
      ["owner", "Ana Ruiz"],
      ["review_by", "2026-12-15"],
      ["sources", [
        { resource: "raw/2026-12-02-atlas-kickoff-call.md" },
        { resource: "memory/projects/atlas/research/customer-interviews.md" },
        { resource: "session:2026-12-03" },
      ]],
      ["origin", { kind: "sync", by: "Claude", on_behalf_of: "ana@northwind.example" }],
      ["generated", { by: "claude", at: "2026-12-03" }],
    ],
    body: `<p>Atlas is our self-serve plan for clinics with one or two locations. People sign up, pay by card and set up without talking to sales. This page is the single plan for the launch. Ask your AI to update it after each Atlas meeting.</p>
<h2>Summary</h2>
<ul><li><strong>Soft launch:</strong> Portugal, 19 January 2027.</li><li><strong>Full launch:</strong> Portugal, Spain and Germany, 2 March 2027.</li><li><strong>Price:</strong> €39 per location per month, billed monthly, 14-day trial.</li><li><strong>Owner:</strong> ${link("memory/people/ana-ruiz.md", "Ana Ruiz")}, with ${link("memory/people/nina-park.md", "Nina Park")} on messaging and ${link("memory/people/sam-lee.md", "Sam Lee")} on product.</li></ul>
<h2>Why we're doing this</h2>
<p>Small clinics make up 70% of our market by count and 12% of our revenue. Our sales team can't reach them profitably: a Starter deal takes three calls and two weeks. The ${link("memory/projects/atlas/research/customer-interviews.md", "customer interviews")} showed most of them would rather buy on their own, with a card, after a trial.</p>
<p>We also see two competitors winning these clinics with free trials (${link("memory/projects/atlas/research/competitor-scan.md", "competitor scan")}). If we don't offer a self-serve path, we lose the segment entirely within two years.</p>
<h2>Goals</h2>
<ol><li>1,000 paying Atlas locations by the end of June 2027.</li><li>Trial-to-paid conversion of at least 18%.</li><li>No more than one support ticket per new location in its first month.</li><li>Fewer than 5% of Starter customers move down to Atlas.</li></ol>
<h2>Timeline</h2>
<div class="table-wrap"><table><thead><tr><th>Milestone</th><th>Date</th><th>Owner</th><th>Status</th></tr></thead><tbody>
<tr><td>Checkout flow done</td><td>18 December 2026</td><td>Sam</td><td>In review</td></tr>
<tr><td>Pricing page copy</td><td>8 December 2026</td><td>Nina</td><td>Drafting</td></tr>
<tr><td>Payment provider approval</td><td>5 January 2027</td><td>Priya</td><td>Submitted</td></tr>
<tr><td>Support macros and help centre</td><td>12 January 2027</td><td>Lena</td><td>Not started</td></tr>
<tr><td>Soft launch, Portugal</td><td>19 January 2027</td><td>Ana</td><td>Planned</td></tr>
<tr><td>Full launch</td><td>2 March 2027</td><td>Ana</td><td>Planned</td></tr>
</tbody></table></div>
<h2>Pricing</h2>
<p>Agreed at the ${link("memory/meetings/2026-12-01-leadership-weekly.md", "leadership weekly on 1 December")}: €39 per location per month, monthly billing, no annual option at launch. The 14-day trial needs no card.</p>
<p>Atlas leaves out the things that need a person to set up: calendar sync with hospital systems, custom reminder templates and more than five seats. Patient reminders by SMS are included, because every clinic we interviewed asked for them.</p>
<h3>What happens to Starter</h3>
<p>Starter stays at €59 (${link("memory/decisions/2026/raise-starter-price.md", "raised in October")}) and is sold by the sales team. It keeps the setup call and phone support. We'll watch for Starter customers moving down; that's goal 4.</p>
<h2>Channels</h2>
<ul><li>Search ads in Portuguese, Spanish and German, from the soft launch.</li><li>The partner resellers (${link("memory/decisions/2026/partner-program.md", "partner program")}) can refer clinics but earn nothing on Atlas in year one.</li><li>A "Start free" button on every page of the website.</li><li>Webinars for practice managers, monthly from February.</li></ul>
<h2>Messaging</h2>
<blockquote><p>Set up your clinic's bookings in an afternoon. No sales call, no contract.</p><p>Draft headline from Nina, 2 December. Not final.</p></blockquote>
<p>Nina's full messaging draft is on the shared drive. See also the ${link("https://www.example.com/clinic-software-buying-survey", "public survey on how clinics buy software")}.</p>
<h2>Launch checklist</h2>
<ul><li>Product<ul><li>Checkout with card and SEPA</li><li>Trial expiry emails (day 10, 13, 14)</li><li>In-app setup guide</li></ul></li><li>Support<ul><li>Help centre in three languages</li><li>Ticket tagging for Atlas</li></ul></li><li>Finance<ul><li>Payment provider approval</li><li>VAT handling for three countries</li></ul></li><li>Legal<ul><li>Click-through terms</li><li>Data processing agreement without signature</li></ul></li></ul>
<h2>Feature flag</h2>
<p>The launch is controlled by one flag per country. Sam's team changes it; nobody else should.</p>
<pre><code>atlas:
  enabled_countries: [PT]   # add ES, DE on 2 March
  trial_days: 14
  price_eur: 39</code></pre>
<h2>Signup flow</h2>
<div class="blocked-img">Image not loaded: atlas-signup-flow.png</div>
<p>The flow has four steps: email, clinic details, first calendar, invite colleagues. Payment comes at the end of the trial, not at the start.</p>
<h2>Risks</h2>
<p>The full list is in ${link("memory/projects/atlas/atlas-risks.md", "Atlas risks")}. The two that matter most:</p>
<ol><li><strong>Payment approval slips.</strong> If it's not in by 5 January, the soft launch moves a week per week of delay. Priya is chasing.</li><li><strong>Support load.</strong> If tickets run above one per location, Lena pauses ads in that country until the help centre catches up.</li></ol>
<h2>Open questions</h2>
<ul><li>Do we offer annual billing for Atlas after launch? Ana to propose by February.</li><li>Should partners get a referral fee on Atlas in year two?</li><li>Do we need a phone number on the Atlas pricing page, or only chat?</li></ul>
<h2>Decision log</h2>
<div class="table-wrap"><table><thead><tr><th>Date</th><th>Decision</th></tr></thead><tbody>
<tr><td>3 December 2026</td><td>Payment at the end of the trial, not at sign-up.</td></tr>
<tr><td>1 December 2026</td><td>€39 per location, monthly only.</td></tr>
<tr><td>25 November 2026</td><td>Soft launch in Portugal first.</td></tr>
<tr><td>2 November 2026</td><td>Atlas includes SMS reminders.</td></tr>
</tbody></table></div>
<h2>Appendix: interview numbers</h2>
<p>From twelve interviews: nine would buy with a card after a trial; seven said under €60 needs no approval; twelve of twelve want SMS reminders; four already use a competitor's free plan.</p>`,
  });

  if (L.length !== 32) console.warn("Leadership should have 32 pages, has", L.length);

  // Sales: viewer only.
  const S = [];
  add(S, "memory/playbook.md", "process", "Sales playbook", "Our sales process from first call to signed contract.",
    processBody({ intro: "Every deal follows the same five stages.", steps: ["Discovery call: understand the clinic.", "Demo with the practice manager.", "Trial or pilot (Practice and Group only).", "Proposal and pricing.", "Contract and handover to customer success."] }), { at: "2026-10-05" });
  add(S, "memory/objection-handling.md", "reference", "Objection handling", "What to say when a clinic pushes back.",
    refBody({ paras: ["<h2>\"It's too expensive\"</h2><p>Compare to one missed appointment a day.</p>", "<h2>\"We already have a system\"</h2><p>Offer the import; most switches take one afternoon.</p>"] }), { at: "2026-10-05" });
  add(S, "memory/pricing-faq.md", "reference", "Pricing FAQ", "Answers to the pricing questions clinics ask most.",
    refBody({ paras: ["Prices are per location, per month, billed annually.", "Discounts above 10% need Ana's approval."] }), { at: "2026-11-02" });
  add(S, "memory/accounts/acme-corp.md", "reference", "Acme Clinics", "12-location group in Porto. Renewal in March.",
    refBody({ paras: ["Group plan, 12 locations, renews 1 March 2027.", "Champion: the operations director."] }), { at: "2026-11-15" });
  add(S, "memory/accounts/globex.md", "reference", "Globex Health", "Prospect in Munich, 6 locations, demo booked.",
    refBody({ paras: ["Demo on 10 December with Tom."] }), { at: "2026-12-01" });
  add(S, "memory/accounts/initech.md", "reference", "Initech Dental", "Lost in October to a competitor on price.",
    refBody({ paras: ["Lost on price. Revisit when Atlas launches."] }), { at: "2026-10-28" });
  add(S, "memory/scripts/discovery-call.md", "process", "Discovery call script", "Questions to ask on the first call.",
    processBody({ intro: "Aim for 20 minutes. Listen more than you talk.", steps: ["How do patients book today?", "How many no-shows a week?", "Who else would use the system?", "What would make you switch this quarter?"] }), { at: "2026-09-20" });
  add(S, "memory/scripts/demo-flow.md", "process", "Demo flow", "The order we show the product in a 30-minute demo.",
    processBody({ intro: "Show the front desk first; it's where the value is.", steps: ["Today's bookings.", "Booking a patient in three clicks.", "Reminders and no-show tracking.", "Reports for the practice manager."] }), { at: "2026-09-20" });

  const PAGES = { leadership: L, sales: S, "my-notes": [] };

  const RAW = {
    leadership: [{
      path: "raw/2026-12-02-atlas-kickoff-call.md",
      title: "Atlas kickoff call, 2 December 2026",
      filed: "2 December 2026 by the scheduled task (Ana's runner)",
      text: `Atlas kickoff call, 2 December 2026, 10:00 to 10:48
Attendees: Ana Ruiz, Sam Lee, Nina Park, Priya Shah, Lena Okafor
Recorded and transcribed by the meeting recorder. Filed as written.

[10:00] Ana: Thanks everyone. The goal today is to agree the launch dates and who owns what. I've got a draft plan, I'll share it after.
[10:02] Sam: Checkout is in review. We think the 18th for done-done, assuming no surprises from the payment provider.
[10:03] Priya: On that, the approval was submitted Monday. They say four to six weeks. I'd plan for six.
[10:04] Ana: Six weeks puts us at the 5th of January. So soft launch on the 19th still works if nothing slips.
[10:06] Nina: For messaging, I've got a draft headline. "Set up your clinic's bookings in an afternoon. No sales call, no contract." Happy to hear thoughts.
[10:07] Lena: I like it. My worry is support. If a thousand clinics set up on their own, some of them will get stuck on calendars.
[10:08] Sam: The setup guide should cover the first calendar. We tested it with five clinics.
[10:09] Lena: Then I'd like a rule: if tickets go above one per location in the first month, we pause ads in that country.
[10:10] Ana: Agreed. Let's write that down as a risk with Lena as owner.
[10:14] Priya: Pricing. Are we still at 39?
[10:14] Ana: Yes, 39 a location, monthly. No annual at launch. We can add it later.
[10:15] Sam: And payment at the end of the trial, not the start. That came out of the interviews.
[10:16] Ana: Yes. Let's decide that now. Payment at the end of the trial.
[10:20] Nina: Channels: search ads in three languages, the website button, and monthly webinars from February.
[10:22] Ana: Partners can refer but earn nothing on Atlas in year one. I'll tell them this week.
[10:30] Lena: Help centre in three languages by the 12th of January. That's tight but doable.
[10:41] Ana: Okay. Soft launch Portugal on the 19th of January, full launch on the 2nd of March. I'll put it all in the plan.
[10:48] End of recording.`,
      citedBy: [LONG_PATH, "memory/people/ana-ruiz.md"],
    }],
    sales: [],
    "my-notes": [],
  };

  // ── Change history (newest first) ───────────────────────────────────────
  const CHANGES = [
    { id: "c41", bundle: "leadership", at: "2026-12-06T10:40", who: "Sam Lee", via: "Sam's AI (Claude)", trigger: "ai", summary: "Updated the Ana Ruiz page with her new reporting line", pages: ["memory/people/ana-ruiz.md"] },
    { id: "c40", bundle: "leadership", at: "2026-12-05T16:12", who: "Ana Ruiz", via: "Claude", trigger: "ai", summary: "Filed decisions from the Atlas pricing discussion", pages: [LONG_PATH, "memory/pricing.md"] },
    { id: "c39", bundle: "leadership", at: "2026-12-04T09:31", who: "Jordan Blake", via: "web app", trigger: "web", summary: "Fixed Ana's job title", pages: ["memory/people/ana-ruiz.md"] },
    { id: "c38", bundle: "leadership", at: "2026-12-03T14:05", who: "Ana Ruiz", via: "Claude", trigger: "ai", summary: "Created the Atlas launch plan from the kickoff call", pages: [LONG_PATH] },
    { id: "c37", bundle: "leadership", at: "2026-12-02T11:02", who: "Ana Ruiz", via: "scheduled task", trigger: "scheduled", summary: "Filed the Atlas kickoff call", pages: ["raw/2026-12-02-atlas-kickoff-call.md", "memory/projects/atlas/atlas-weekly-notes.md"] },
    { id: "c36", bundle: "leadership", at: "2026-12-02T08:15", who: "Jordan Blake", via: "web app", trigger: "members", summary: "Gave Priya Shah the viewer role", pages: [] },
    { id: "c35", bundle: "leadership", at: "2026-12-01T18:30", who: "Ana Ruiz", via: "scheduled task", trigger: "scheduled", summary: "Filed the leadership weekly, 1 December", pages: ["memory/meetings/2026-12-01-leadership-weekly.md"] },
    { id: "c34", bundle: "leadership", at: "2026-11-30T10:00", who: "Ana Ruiz", via: "Claude", trigger: "ai", summary: "Updated the price list", pages: ["memory/pricing.md"], undone: true },
    { id: "c33", bundle: "leadership", at: "2026-11-28T15:45", who: "Sam Lee", via: "ChatGPT", trigger: "ai", summary: "Filed the 2026 decisions from the board pack", pages: ["memory/decisions/2026/adopt-10x-wiki.md", "memory/decisions/2026/partner-program.md"] },
    { id: "c32", bundle: "leadership", at: "2026-11-24T18:30", who: "Ana Ruiz", via: "scheduled task", trigger: "scheduled", summary: "Filed the leadership weekly, 24 November", pages: ["memory/meetings/2026-11-24-leadership-weekly.md"] },
    { id: "c31", bundle: "leadership", at: "2026-11-20T09:12", who: "Jordan Blake", via: "Claude", trigger: "ai", summary: "Added Ana Ruiz", pages: ["memory/people/ana-ruiz.md"] },
    { id: "s12", bundle: "sales", at: "2026-12-01T12:20", who: "Tom Becker", via: "Claude", trigger: "ai", summary: "Added Globex Health", pages: ["memory/accounts/globex.md"] },
    { id: "s11", bundle: "sales", at: "2026-11-15T10:05", who: "Ana Ruiz", via: "web app", trigger: "web", summary: "Updated Acme renewal date", pages: ["memory/accounts/acme-corp.md"] },
  ];

  const MEMBERS = {
    leadership: [
      { name: "Jordan Blake", email: "jordan@northwind.example", role: "admin", you: true },
      { name: "Ana Ruiz", email: "ana@northwind.example", role: "contributor" },
      { name: "Sam Lee", email: "sam@northwind.example", role: "contributor" },
      { name: "Priya Shah", email: "priya@northwind.example", role: "viewer" },
      { name: "Lena Okafor", email: "lena@northwind.example", role: "contributor" },
    ],
    sales: [], "my-notes": [],
  };

  const STALE_THEIRS = {
    // What "Sam's AI" saved to Ana's page at 10:40, shown after a stale refusal.
    "memory/people/ana-ruiz.md": `<p>Ana leads sales for Spain, Portugal and the DACH region from Lisbon. From January she also leads the partner program full time.</p>
<h2>Role</h2><p>Owns pricing, discounts and the partner program. <mark>Reports to Jordan; from January, Tom Becker reports to her.</mark></p>
<h2>Works on</h2><ul><li>Atlas launch plan</li><li>Partner program</li><li>Pricing</li></ul>`,
  };

  window.MOCK = { ME, BUNDLES, PAGES, RAW, CHANGES, MEMBERS, STALE_THEIRS, LONG_PATH,
    MCP_URL: "https://wiki.northwind.example/mcp", VERSION: "0.8.0" };
})();
